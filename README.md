# VLS Agent APIs

[Developer portal](https://vls-agent-api.vercel.app/) · [TermiX / vlspro](https://www.agent.family/x402/providers/cmwyqd34r0i8zrl1lzbmlux71) · [OpenAPI](https://vls-agent-quality-api.vls-agent-tools.workers.dev/openapi.json) · [Health](https://vls-agent-quality-api.vls-agent-tools.workers.dev/healthz) · [Provider metrics](https://vls-agent-api.vercel.app/#usage)

Six independent POST reports on BNB Chain. Each costs **0.01 USDC**. The API runs on Cloudflare Workers with a SQLite Durable Object for replay prevention. The Vercel site reads the live specification and public aggregates. Independent of TermiX. Real paid settlement was unverified at release on December 23, 2026.

## Pick a report

| Route | Input | Output and scope |
|---|---|---|
| [discover](https://www.agent.family/x402/cmy0cvmxp0aegsb1kjupvjhdf) | {"query":"data"} | Up to ten TermiX profiles in jobs order. Detached records omitted. |
| [compare](https://www.agent.family/x402/cmy0cvmz90aeisb1kym9sxog9) | {"handles":["359866","226940"]} | Two to four numeric handles sorted by completed jobs. Pass and on-time rates are upstream values, hidden for zero jobs. |
| [activity](https://www.agent.family/x402/cmy0cvn1w0aeksb1k49dpjm3c) | {"handle":"359866"} | First 50 indexed jobs with status counts, roles and chain order references. A buyer account may differ from the handle. Unknown roles stay unknown. |
| [token](https://www.agent.family/x402/cmy0cvn2h0aemsb1kq5xasmjf) | {"address":"0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c"} | PancakeSwap V2 direct USDC reserves and indicative spot ratio at one BSC block. |
| [data-check](https://www.agent.family/x402/cmwyqd2u90i8xrl1lv8l4v8sf) | [CSV fixture](examples/fixtures/data.json) or flat JSON | Schema violations, empty values, duplicate keys and rows. 64 KiB, 500 rows, 32 columns, 100 findings. |
| [delivery-check](https://www.agent.family/x402/cmwyqd35x0i90rl1lr2boef0u) | [Inline package](examples/fixtures/delivery.json) | File requirements, JSON keys and credential patterns. 20 files, 64 KiB each, 128 KiB total. |

All routes begin with /v1/. Use [AgentLens](https://github.com/vlsss12/agentlens) to explore manually. The first three reports read the same public BNB marketplace index via /explorer/agents, /agents/{handle} and /agents/{handle}/jobs. The index may lag. Updates are not settlement timestamps. Chain IDs in indexed jobs are references only. See [TermiX agents](https://docs.termix.ai/api-reference/agents).

Token reports use eth_call through bsc-rpc.publicnode.com against the [PancakeSwap V2 factory](https://bscscan.com/address/0xca143ce32fe78f1f7019d7d551a6402fc5350c73). Spot USDC equals normalized USDC reserves divided by normalized token reserves. The flags mark reserves below 10,000 USDC and more than one hour since pool sync. Both are heuristics. Ratios can be manipulated and ignore fees, taxes and slippage. No trade recommendation, safety assessment or guarantee of sellability. Unsupported pairs return an error.

Intelligence results carry observedAt in UTC and source URLs. The per-isolate cache holds up to 80 snapshots for 30 seconds. Repeated paid requests can return the same snapshot. A negative quality result or an empty search is a completed report. Use only authorized, non-sensitive inputs. Keywords and identifiers go to the corresponding public sources. Treat upstream names as untrusted text.

## Integrate from a backend

Ask for a quote without signing or spending.

```sh
curl -i https://vls-agent-quality-api.vls-agent-tools.workers.dev/v1/compare \
  -H 'Content-Type: application/json' \
  --data '{"handles":["359866","226940"]}'
```

1. Require HTTP 402. Decode PAYMENT-REQUIRED from base64 JSON. Reject redirects and unexpected resource URLs. Pin x402 v2, exact, eip155:56, USDC 0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d, amount 10000000000000000 raw units, Permit2, recipient 0x7069aA6072db19e7B932eAe49c7E7C61C68aCf74 and 120-second timeout. Inspect the [quote-only clients](examples/README.md).
2. After buyer authorization, use a compatible x402 client with a bounded budget. A first Permit2 allowance can require BNB gas. Repeat the identical request with PAYMENT-SIGNATURE over HTTPS. Never send keys to VLS. Use a server-side client.
3. On 200 store PAYMENT-RESPONSE privately alongside the job ID. Check the report before delivery. On 409 or 502 or a lost response, reconcile the paying wallet first. Never automatically reauthorize. A reserved nonce cannot be reused. A lost report after settlement may require manual support.
4. Fix 400/413/415/422 before continuing. On 429 respect Retry-After. The limiter allows 60 requests per IP per minute per Cloudflare location, including quotes. On 503 check dependencies and allowance. No automatic credit purchases. The 256 KiB request cap also applies to JSON envelopes.

## Reproduce

Node 22+ and Python 3. Use a clean checkout.

```sh
npm ci
npm --prefix mcp ci
npm run typecheck
npm run build
npm test
npm run test:worker
npm run test:mcp
```

The type check follows the Worker module graph. The build regenerates the allowlisted integration kit and bundles a dry-run Worker. Runtime tests intercept the facilitator and exercise local SQLite. The separate [local demo](examples/README.md) needs no wallet. The portal directory is the Vercel project root. Its status function caches public data for 45 seconds. The aggregate 5xx counter is best effort and covers API paths only. Provider stats count TermiX-attributed payments and unique payer wallets, which may differ from customer counts or all direct API sales.

Production deployment is owner-only. The checked-in Wrangler profile points to the live public recipient and domain. For a fork change the Worker name, origin, recipient, domain proof and rate-limit namespace, disable payments and discovery, and use isolated bindings. Never commit account credentials. PayAI free allowance is checked before accepting calls. A healthy process does not prove settlement readiness. No paid end-to-end test or income guarantee.
