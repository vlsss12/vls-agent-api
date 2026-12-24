import {enabled,authorized,checkMerchant,paymentPost,start,finish,confirmed,registerDashboard,SettlementStartError} from './merchant.mjs'
import { catalog, intelligence, Invalid } from "./intel.mjs";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { InputError } from "../vendor/data-check/analyze.mjs";
import { runDataCheck } from "./data-check.mjs";
import { KitError } from "../vendor/delivery-kit/requirements.mjs";
import { preparePackage, checkPackage } from "./delivery.mjs";
import { loadConfig, NETWORK, PATHS } from "./config.mjs";
import { createPayments } from "./payments.mjs";
import { paymentReservation, reservePayment } from "./guard.mjs";
import { docsHtml, openapi } from "./docs.mjs";
import { integrationGuide } from "./integration-guide.mjs";
import { integrationAssets } from "./integration-assets.mjs";
import { logFailure } from "./diagnostics.mjs";

/** @param {Record<string,any>} [env] @param {{facilitator?:object,guard?:Function}} [options] */
export function createApp(env = {}, { facilitator, guard } = {}) {
  /** @type {Hono<{Variables:{requestId:string}}>} */
  const app = new Hono(),
    config = loadConfig(env);
  let runtime;
  const payments = () =>
    (runtime ??= createPayments(config, facilitator).catch((error) => {
      runtime = null;
      throw error;
    }));
  const available = config.ready && Boolean(guard || env.PAYMENT_GUARD);
  const discoverable = available && (config.enabled || config.discovery);
  const error = (c, status, code, message, reason = undefined) => {
    if (status >= 500)
      logFailure({
        stage: reason ? "settlement-start" : "request",
        code,
        reason,
        status,
        requestId: c.get("requestId"),
        path: c.req.path,
      });
    c.header("X-VLS-Error-Code", code);
    // Keep the public error envelope unchanged. The bounded reason is operator-only.
    return c.json({ error: { code, message } }, status);
  };
  app.use("*", async (c, next) => {
    const requestId = crypto.randomUUID();
    c.set("requestId", requestId);
    c.header("X-VLS-Request-ID", requestId);
    c.header("Cache-Control", "no-store");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    c.header(
      "Content-Security-Policy",
      "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    );
    if (["/healthz", "/metrics", "/openapi.json"].includes(c.req.path))
      c.header("Access-Control-Allow-Origin", "*");
    if (
      env.LIMIT &&
      (PATHS.includes(c.req.path) || c.req.path === "/metrics" || c.req.path==="/owner/credits")
    ) {
      const { success } = await env.LIMIT.limit({
        key: c.req.header("CF-Connecting-IP") || "unknown",
      });
      if (!success) {
        c.header("Retry-After", "60");
        return error(c, 429, "RATE_LIMIT", "Retry in one minute.");
      }
    }
    await next();
    if (
      env.PAYMENT_GUARD &&
      PATHS.includes(c.req.path) &&
      c.res.status >= 500
    ) {
      c.executionCtx.waitUntil(
        metrics()
          .fetch("https://internal/error", { method: "POST" })
          .catch(() => {}),
      );
    }
  });
  registerDashboard(app,env)
  const metrics = () =>
    env.PAYMENT_GUARD.get(env.PAYMENT_GUARD.idFromName("errors-v1"));
  app.get("/metrics", async (c) =>
    c.json(await (await metrics().fetch("https://internal/errors")).json()),
  );
  app.get("/", (c) => c.html(docsHtml));
  app.get("/integration", (c) => c.html(integrationGuide));
  for (const [path, asset] of Object.entries(integrationAssets)) {
    app.get(path, (c) => {
      c.header("Content-Type", asset.type);
      if (asset.encoding === "base64") {
        c.header(
          "Content-Disposition",
          `attachment; filename="${asset.filename ?? "TermiX-Agent-Integration-Kit.zip"}"`,
        );
        return c.body(
          Uint8Array.from(atob(asset.body), (char) => char.charCodeAt(0)),
        );
      }
      return c.body(asset.body);
    });
  }
  app.get("/healthz", (c) =>
    c.json({
      status: "ok",
      service: "vls-agent-quality-api",
      version: "0.3.0",
      network: NETWORK,
      payments: {
        configured: available,
        acceptingPayments: available && config.enabled && (!enabled(env)||authorized(env)),
 merchantEnabled:enabled(env),
        discoveryEnabled: discoverable,
        settledCallVerified: env.PAID_CALL_VERIFIED === "true",
        state: !available
          ? "disabled: hosting/payment/replay-guard configuration incomplete"
          : !config.enabled
            ? "discovery only: no payments accepted"
            : "enabled; a paid end-to-end test is still required unless marked verified",
        facilitator:enabled(env)?"PayAI merchant mode subject to live credit and budget checks":
          "PayAI public free allowance only; no credit purchase or automatic top-up",
      },
    }),
  );
  app.get("/openapi.json", (c) => c.json(openapi(config.origin)));
  app.get("/.well-known/x402", (c) =>
    c.json({
      name: "VLS Agent Quality APIs",
      description:
        "Agent discovery, comparison, job activity, BNB pool depth, data quality and delivery preflight.",
      endpoints: PATHS.map((path) => ({ method: "POST", path })),
    }),
  );
  app.get("/.well-known/termix-x402.json", (c) => {
    // Serve only the exact backend-issued proof. Never invent a verification document.
    let proof;
    try {
      proof = JSON.parse(env.TERMIX_OWNERSHIP_PROOF ?? "null");
    } catch {}
    return proof && typeof proof === "object"
      ? c.json(proof)
      : error(
          c,
          404,
          "OWNERSHIP_NOT_CONFIGURED",
          "Ownership proof is not configured.",
        );
  });
  for (const path of PATHS) {
    app.use(
      path,
      bodyLimit({
        maxSize: 262144,
        onError: (c) =>
          error(
            c,
            413,
            "BODY_TOO_LARGE",
            "Request body must not exceed 256 KiB.",
          ),
      }),
    );
    app.post(path, async (c) => {
      if (!discoverable)
        return error(
          c,
          503,
          "PAYMENTS_NOT_CONFIGURED",
          "No payments are accepted until production configuration is complete.",
        );
      const header = c.req.header("PAYMENT-SIGNATURE");
      if (header && !config.enabled)
        return error(
          c,
          503,
          "PAYMENTS_NOT_ENABLED",
          "Discovery preview only. No signed payment is verified or settled.",
        );
      let pay;
      try {
        pay = await payments();
      } catch {
        return error(
          c,
          503,
          "PAYMENT_INIT_UNAVAILABLE",
          "Payment terms cannot currently be initialized. No settlement attempted.",
        );
      }
      try {
        if(enabled(env)){
          try{await checkMerchant(env)}catch{return error(c,503,'MERCHANT_LOCKED','Merchant processing paused. No settlement attempted.')}
        }else if (!(await pay.checkFreeAllowance()))
          return error(
            c,
            503,
            "FREE_ALLOWANCE_UNAVAILABLE",
            "Free settlement allowance unavailable. No automatic top-up or settlement attempted.",
          );
      } catch {
        return error(
          c,
          503,
          "ALLOWANCE_CHECK_UNAVAILABLE",
          "Free settlement allowance could not be checked. No settlement attempted.",
        );
      }
      const challenge = async (message = "Payment required") => {
        const value = await pay.challenge(path, message);
        c.header("PAYMENT-REQUIRED", value.header);
        return c.json(value.body, 402);
      };
      if (!header) return challenge();
      let proof;
      try {
        proof = pay.decode(header, path);
        paymentReservation(proof);
      } catch {
        return challenge("Invalid payment authorization or changed terms");
      }
      if (
        !/^application\/json(?:\s*;.*)?$/i.test(
          c.req.header("Content-Type") ?? "",
        ) ||
        ![undefined, "identity"].includes(c.req.header("Content-Encoding"))
      )
        return error(
          c,
          415,
          "UNSUPPORTED_MEDIA_TYPE",
          "Use uncompressed application/json. No settlement attempted.",
        );
      let input;
      try {
        input = await c.req.json();
      } catch {
        return error(
          c,
          400,
          "INVALID_JSON",
          "Use a valid JSON body. No settlement attempted.",
        );
      }
      let verified;
      const verify = async () => {
        try {
          verified = enabled(env)?await paymentPost(env,'verify',proof,pay.terms):await pay.verify(proof);
        } catch {
          return error(
            c,
            503,
            "PAYMENT_VERIFY_UNAVAILABLE",
            "Verification unavailable.",
          );
        }
        if (verified.isValid !== true)
          return challenge("Payment verification failed");
      };
      if (catalog[path]) {
        const failed = await verify();
        if (failed) return failed;
      }
      let report;
      try {
        report = catalog[path]
          ? await intelligence(path, input, fetch, fields => logFailure({
              ...fields,
              requestId: c.get("requestId")
            }))
          : path === "/v1/data-check"
            ? runDataCheck(input)
            : checkPackage(preparePackage(input));
      } catch (e) {
        if (e instanceof Invalid)
          return error(
            c,
            422,
            "INVALID_REQUEST",
            e.message || "Check the request schema.",
          );
        if (catalog[path])
          return error(
            c,
            503,
            "SOURCE_UNAVAILABLE",
            "Source unavailable. No settlement attempted.",
          );
        if (e instanceof InputError || e instanceof KitError)
          return error(
            c,
            422,
            e.code,
            "Input does not satisfy the documented limits or schema. No settlement attempted.",
          );
        return error(
          c,
          500,
          "CHECK_FAILED",
          "Check could not complete. No settlement attempted.",
        );
      }
      // Finish report serialization before attempting settlement.
      const responseBody = JSON.stringify(report);
      if (!verified) {
        const failed = await verify();
        if (failed) return failed;
      }
      try {
        const reserved = guard
          ? await guard(proof)
          : await reservePayment(env.PAYMENT_GUARD, proof);
        if (!reserved)
          return error(
            c,
            409,
            "PAYMENT_ALREADY_RESERVED",
            "Authorization already used or in progress. Check the paying wallet before retrying; do not pay twice blindly.",
          );
      } catch {
        return error(
          c,
          503,
          "REPLAY_GUARD_UNAVAILABLE",
          "Payment guard unavailable. No settlement attempted.",
        );
      }
      let attempt
      try{
        if(env.PAYMENT_GUARD)attempt=await start(env,proof,c.get('requestId'))
        else if(enabled(env))throw Error()
      }catch(e){
        const reason=e instanceof SettlementStartError?e.reason:'SETTLEMENT_LEDGER_UNAVAILABLE'
        return error(c,503,'SETTLEMENT_PAUSED','Credit, budget or unresolved operation prevents settlement. No new payment submitted.',reason)
      }
      let settlement
      try{
        settlement=enabled(env)?await paymentPost(env,'settle',proof,pay.terms):await pay.settle(proof)
 if(settlement?.payer&&settlement.payer.toLowerCase()!==proof.payload.permit2Authorization.from.toLowerCase())throw Error('PAYER')
      }catch{
        console.warn('settlement:reconcile '+c.get('requestId'))
        return error(c,502,'SETTLEMENT_UNKNOWN','Do not retry. Reconcile this request ID with the merchant and your wallet.')
      }
      const settlementConfirmed=confirmed(settlement)
      if(attempt){
        const warnFinish=(code)=>{
          console.warn('settlement:reconcile '+attempt.id)
          logFailure({stage:'settlement-finish',code,status:settlementConfirmed?200:502,
            outcome:settlementConfirmed?'CONFIRMED':'UNCONFIRMED',requestId:attempt.id,path})
        }
        try{
          const recorded=await finish(env,attempt,settlement)
          if(recorded?.ok!==true)warnFinish('SETTLEMENT_LEDGER_FINISH_FAILED')
          else if(recorded.blocked)warnFinish('SETTLEMENT_RECONCILIATION_REQUIRED')
        }catch{warnFinish('SETTLEMENT_LEDGER_FINISH_FAILED')}
      }
      // A confirmed settlement is not undone by an unavailable ledger. Return
      // the already-known receipt/report; never resubmit settlement or clear
      // an unresolved payer hold merely because its recording failed.
      if(!settlementConfirmed)return error(c,502,'SETTLEMENT_NOT_CONFIRMED','Do not retry. Reconcile this request ID with the merchant and your wallet.')
      c.header("PAYMENT-RESPONSE", pay.responseHeader(settlement));
      c.header("Content-Type", "application/json; charset=utf-8");
      return c.body(responseBody);
    });
    app.all(path, (c) => {
      c.header("Allow", "POST");
      return error(c, 405, "METHOD_NOT_ALLOWED", "Use POST.");
    });
  }
  app.notFound((c) => error(c, 404, "NOT_FOUND", "Unknown endpoint."));
  app.onError((_e, c) =>
    error(c, 500, "INTERNAL_ERROR", "Unable to complete request."),
  );
  return app;
}
