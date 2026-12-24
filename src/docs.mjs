import { catalog, intelligence, Invalid } from "./intel.mjs";
import { dataExample, deliveryExample } from "./examples.mjs";
import { dataSchemas } from "./data-schema.mjs";
export function openapi(origin) {
  const operation = (id, summary, description, example) => ({
    operationId: id,
    summary,
    description,
    tags: ["utilities"],
    requestBody: {
      required: true,
      content: {
        "application/json": {
          schema: /** @type {Record<string,unknown>} */ ({
            $ref: `#/components/schemas/${id === "dataCheck" ? "DataInput" : "DeliveryInput"}`,
          }),
          example,
        },
      },
    },
    responses: {
      200: {
        description: "Settled payment and completed deterministic report",
        headers: { "PAYMENT-RESPONSE": { schema: { type: "string" }, description: "Base64 x402 receipt. Store privately." } },
      },
      400: { description: "Invalid JSON" },
      413: { description: "Request exceeds 256 KiB" },
      415: { description: "Use uncompressed application/json" },
      429: { description: "Rate limited. Respect Retry-After.",
        headers: { "Retry-After": { schema: { type: "integer" }, description: "Seconds to wait" } } },
      502: { description: "Settlement uncertain. Reconcile using X-VLS-Request-ID before any new authorization." },
      402: {
        description: "x402 v2 payment requirements; no result released",
        headers: {
          "PAYMENT-REQUIRED": {
            schema: { type: "string" },
            description: "Base64 x402 v2 payment-required object",
          },
        },
      },
      409: {
        description:
          "Payment authorization already reserved; do not pay twice blindly",
      },
      422: { description: "Invalid input; no settlement attempted" },
      503: { description: "Payments disabled or temporarily unavailable" },
    },
  });
  return {
    openapi: "3.1.0",
    info: {
      title: "VLS Agent Quality APIs",
      version: "0.3.0",
      description:
        "0.01 USDC per report via x402 v2 exact Permit2 on BNB Chain. Send PAYMENT-SIGNATURE after 402. HTTP 429 rate limited, 502 settlement uncertain. Independent builder utilities. Not affiliated with TermiX. Small inline, non-sensitive inputs only.",
    },
    ...(origin ? { servers: [{ url: origin }] } : {}),
    components: {
      schemas: {
        ...dataSchemas,
        DataInput: {
          type: "object",
          additionalProperties: false,
          required: ["format", "data"],
          properties: {
            format: { type: "string", enum: ["csv", "json"] },
            data: {
              oneOf: [
                { type: "string", maxLength: 65536 },
                {
                  type: "array",
                  maxItems: 500,
                  items: {
                    type: "object",
                    maxProperties: 32,
                    additionalProperties: {
                      type: ["string", "number", "boolean", "null"],
                    },
                  },
                },
              ],
            },
            schema: { $ref: "#/components/schemas/QualitySchema" },
            options: {
              type: "object",
              additionalProperties: false,
              properties: {
                maxIssues: { type: "integer", minimum: 1, maximum: 100 },
              },
            },
          },
        },
        DeliveryInput: {
          type: "object",
          additionalProperties: false,
          required: ["files", "requirements"],
          properties: {
            files: {
              type: "array",
              maxItems: 20,
              items: {
                type: "object",
                additionalProperties: false,
                required: ["path", "content"],
                properties: {
                  path: {
                    type: "string",
                    minLength: 1,
                    maxLength: 500,
                    description:
                      "Unique relative path; no traversal, absolute paths or backslashes.",
                  },
                  content: {
                    type: "string",
                    maxLength: 65536,
                    description:
                      "Inline UTF-8 text; 64 KiB per file, 128 KiB aggregate.",
                  },
                },
              },
            },
            requirements: {
              type: "object",
              additionalProperties: false,
              required: ["version", "files"],
              properties: {
                version: { const: 1 },
                allowExtraFiles: { type: "boolean" },
                files: {
                  type: "array",
                  minItems: 1,
                  maxItems: 100,
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: ["path", "type"],
                    properties: {
                      path: { type: "string", maxLength: 500 },
                      type: {
                        type: "string",
                        enum: ["text", "json", "binary"],
                      },
                      required: { type: "boolean" },
                      minBytes: {
                        type: "integer",
                        minimum: 0,
                        maximum: 2097152,
                      },
                      maxBytes: {
                        type: "integer",
                        minimum: 0,
                        maximum: 2097152,
                      },
                      sha256: { type: "string", pattern: "^[a-fA-F0-9]{64}$" },
                      requiredKeys: {
                        type: "array",
                        maxItems: 100,
                        items: { type: "string", minLength: 1, maxLength: 120 },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    paths: {
      ...Object.fromEntries(
        Object.entries(catalog).map(
          ([path, [name, summary, example, properties]]) => {
            const post = operation(path.slice(4), name, summary, example);
            post.tags = ["intelligence"];
            post.requestBody.content["application/json"].schema = {
              type: "object",
              properties,
              required: Object.keys(properties),
              additionalProperties: false,
            };
            post.responses["200"].description =
              "Settled JSON snapshot with observedAt, network and source or sources";
            return [path, { post }];
          },
        ),
      ),
      "/v1/data-check": {
        post: operation(
          "dataCheck",
          "Agent Data Check",
          "Check small CSV or flat JSON datasets for missing values, duplicates, schema types and bounds. A failing dataset is a valid paid report.",
          dataExample,
        ),
      },
      "/v1/delivery-check": {
        post: operation(
          "deliveryCheck",
          "Delivery Kit Preflight",
          "Check inline UTF-8 deliverables against file requirements. Secret candidates block the package; matched content is not echoed. Not a security certification or buyer approval.",
          deliveryExample,
        ),
      },
    },
  };
}
export const docsHtml = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>VLS Agent Quality APIs</title><style>body{font:17px/1.7 system-ui;max-width:860px;margin:64px auto;padding:0 24px;background:#0b161b;color:#e8f4f3}h1{line-height:1.15;font-size:42px}h2{margin-top:40px;color:#7ef1c3}a{color:#7ef1c3}code{background:#203039;padding:3px 8px;border-radius:4px}small{color:#b9cccf}li{margin:12px 0}</style><small>VLS · Independent agent tooling</small><h1>Check the data.<br>Inspect the delivery.</h1><p>Six APIs for agent builders. See <a href="/openapi.json">OpenAPI</a> for /v1/discover, /v1/compare, /v1/activity and /v1/token. Designed for discovery through TermiX's x402 API Marketplace on BNB Chain.</p><h2>Agent Data Check</h2><p><code>POST /v1/data-check</code> — CSV/JSON quality reports: missing fields, duplicate rows, schema types, numeric bounds and unique keys. API scope: 64 KiB input data, 500 rows, 32 columns.</p><h2>Delivery Kit Preflight</h2><p><code>POST /v1/delivery-check</code> — up to 20 inline UTF-8 files, 64 KiB each and 128 KiB total. Checks expected files, byte limits, JSON keys and credential patterns. Reports withhold matched values and suspect-file hashes.</p><h2>Payment &amp; limits</h2><p>Configured price: 0.01 USDC per successful report on BNB Chain (chain 56; USDC has 18 decimals here), through x402 v2 exact Permit2. A first-time buyer may need an on-chain Permit2 allowance and BNB gas in their own wallet. No account or provider API key is required by the caller.</p><p>Read <a href="/healthz">live service readiness</a> before calling. When payments are disabled, APIs return 503 and accept no payment. A 402 challenge or marketplace listing alone does not prove a successful paid call.</p><h2>Privacy</h2><p>Send only synthetic, redacted or otherwise non-sensitive inputs you are authorized to share. Input files are processed in memory, without request-body logging, filesystem access or LLM calls. The payment facilitator receives payment proofs and fixed payment requirements, not your data files. Cloudflare and the facilitator retain their own infrastructure/payment records. A hashed payment-nonce reservation is stored temporarily to prevent replay; file contents are not stored in it.</p><h2>Boundaries</h2><p>Bad data and blocked packages are useful report outcomes. A passed check is not buyer acceptance, a quality guarantee, a full secret scan, an on-chain attestation or official AACP verification. This is an independent provider, not an official TermiX product.</p><p><a href="/integration">Python + JavaScript integration guide and free local demo</a></p><p><a href="/openapi.json">OpenAPI + fictional examples</a> · <a href="https://www.agent.family/x402">TermiX x402 Marketplace</a></p></html>`;
