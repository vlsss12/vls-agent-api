import { catalog, intelligence, Invalid } from "./intel.mjs";
import { HTTPFacilitatorClient, x402ResourceServer } from "@x402/core/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import {
  encodePaymentRequiredHeader,
  decodePaymentSignatureHeader,
  encodePaymentResponseHeader,
} from "@x402/core/http";
import { NETWORK, FACILITATOR_ORIGIN, ASSET, AMOUNT } from "./config.mjs";
import { retryRead, createAllowanceCheck } from "./dependency-read.mjs";
import { logFailure } from "./diagnostics.mjs";

export async function createPayments(config, facilitatorOverride) {
  const facilitator =
    facilitatorOverride ??
    new HTTPFacilitatorClient({
      url: FACILITATOR_ORIGIN,
      timeoutMs: 15000,
    });
  if (!facilitatorOverride) {
    const readClient = new HTTPFacilitatorClient({
      url: FACILITATOR_ORIGIN,
      timeoutMs: 3000,
    });
    facilitator.getSupported = () => readClient.getSupported();
    // Free traffic stays anonymous. Never follow a settlement redirect or treat HTTP 202 as final.
    facilitator.settle=async (paymentPayload,paymentRequirements)=>{
      const r=await fetch(FACILITATOR_ORIGIN+'/settle',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(30000),headers:{'Content-Type':'application/json'},body:JSON.stringify({x402Version:2,paymentPayload,paymentRequirements})})
      const v=await r.json()
      if(r.status!==200||v.pending||v.errorReason||v.error||v.success!==true||(v.status&&!['success','settled'].includes(v.status)))return {success:false,network:NETWORK,transaction:v.transaction??''}
      return {success:true,network:v.network,transaction:v.transaction,payer:v.payer}
    }
  }
  const server = new x402ResourceServer(facilitator).register(
    NETWORK,
    new ExactEvmScheme(),
  );
  try {
    await retryRead(
      () => server.initialize(),
      undefined,
      (fields) => logFailure({ stage: "supported", ...fields }),
    );
  } catch (error) {
    console.warn("vls_dependency:supported:init-failed");
    throw error;
  }
  const requirements = await server.buildPaymentRequirements({
    scheme: "exact",
    network: NETWORK,
    payTo: config.payTo,
    price: {
      asset: ASSET,
      amount: AMOUNT,
      extra: { assetTransferMethod: "permit2" },
    },
    maxTimeoutSeconds: 120,
  });
  if (
    requirements.length !== 1 ||
    requirements[0].extra?.assetTransferMethod !== "permit2"
  )
    throw new Error("Unsupported settlement terms");
  const terms = requirements[0];
  const checkFreeAllowance = facilitatorOverride
    ? async () => true
    : createAllowanceCheck({
        onFailure: (fields) => logFailure({ stage: "allowance", ...fields }),
        read: async () => {
          const url = new URL("/free-credits", FACILITATOR_ORIGIN);
          url.searchParams.set("payTo", config.payTo);
          url.searchParams.set("network", NETWORK);
          const response = await fetch(url, {
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(3000),
            redirect: "manual",
          });
          if ([429, 502, 503, 504].includes(response.status)) {
            const error = new Error("Temporary allowance dependency failure");
            Object.assign(error,{upstreamStatus:response.status});
            throw error;
          }
          if (!response.ok) {
            logFailure({ stage: "allowance", status: response.status });
            return null;
          }
          return response.json();
        },
      });
  return {
    checkFreeAllowance,
    async challenge(path, error = "Payment required") {
      const challenge = await server.createPaymentRequiredResponse(
        requirements,
        {
          url: `${config.origin}${path}`,
          mimeType: "application/json",
          description:
            catalog[path]?.[1] ??
            (path.endsWith("data-check")
              ? "CSV and JSON data quality report"
              : "Inline delivery package preflight report"),
        },
        error,
      );
      return {
        body: challenge,
        header: encodePaymentRequiredHeader(challenge),
      };
    },
    decode(header, path) {
      if (header.length > 16384 || !/^[A-Za-z0-9+/=_-]+$/.test(header))
        throw new Error("Invalid payment");
      const proof = decodePaymentSignatureHeader(header);
      const a = proof.accepted;
      if (
        proof.x402Version !== 2 ||
        !a ||
        proof.resource?.url !== `${config.origin}${path}` ||
        a.scheme !== terms.scheme ||
        a.network !== terms.network ||
        a.amount !== terms.amount ||
        a.asset?.toLowerCase() !== terms.asset.toLowerCase() ||
        a.payTo?.toLowerCase() !== terms.payTo.toLowerCase() ||
        a.extra?.assetTransferMethod !== terms.extra.assetTransferMethod ||
        a.maxTimeoutSeconds !== terms.maxTimeoutSeconds
      )
        throw new Error("Payment terms differ");
      return proof;
    },
    verify: (proof) => server.verifyPayment(proof, terms),
    settle: (proof) => server.settlePayment(proof, terms),
    responseHeader: (result) => encodePaymentResponseHeader(result),
    terms,
  };
}
