# VLS Agent APIs

[Developer portal](https://vls-agent-api.vercel.app/) · [TermiX / vlspro](https://www.agent.family/x402/providers/cmwyqd34r0i8zrl1lzbmlux71) · [OpenAPI](https://vls-agent-quality-api.vls-agent-tools.workers.dev/openapi.json) · [Health](https://vls-agent-quality-api.vls-agent-tools.workers.dev/healthz) · [Provider metrics](https://vls-agent-api.vercel.app/#usage)

The [live API](https://vls-agent-quality-api.vls-agent-tools.workers.dev/openapi.json) offers seven reports on BNB Chain. **Wallet Monitor costs 0.005 USD1 or 0.005 USDC** per report. **Agent Data Check costs 0.001 USD1 or 0.001 USDC** per report. The remaining five reports cost **0.01 USDC** each. The API runs on Cloudflare Workers with a SQLite Durable Object for replay prevention. The Vercel site reads the live specification and public aggregates. Independent of TermiX. Real paid settlement was unverified at release on December 23, 2026.

## Does the CSV contain the right wallets?

[Try the free 100-wallet demo](https://vls-transfer-demo.vercel.app/100-wallets/) · [Agent Data Check on TermiX](https://www.agent.family/x402/cmwyqd2u90i8xrl1lv8l4v8sf)

Choose “Wrong wallet” and enable “Check against requested wallets”. The last address is unique but falls outside the allowed list. Use `uniqueBy` to catch repeated keys and `schema.columns.wallet.enum` for up to 100 expected addresses. The demo separately compares both lists to identify missing wallets.

For an unsigned quote, send this synthetic example. It stops at HTTP 402 without making a payment.

```sh
curl -i https://vls-agent-quality-api.vls-agent-tools.workers.dev/v1/data-check \
  -H 'Content-Type: application/json' \
  --data '{"format":"csv","data":"id,price\n1,10\n1,20","schema":{"uniqueBy":["id"]}}'
```

Check for 1000000000000000 raw units of one offered token on BNB Chain. USD1 uses EIP-3009 and USDC uses Permit2. A completed report that finds errors is billable. Use only non-sensitive data.

## What changed in a BNB Chain wallet?

[Open Wallet Monitor on TermiX](https://www.agent.family/x402/cmy7qf9nu3lsav11k0enay68u) · [Download the agent kit](https://vls-agent-quality-api.vls-agent-tools.workers.dev/integration/wallet-agent-kit.zip) · [Preview a USD1 quote](https://vls-agent-quality-api.vls-agent-tools.workers.dev/wallet-monitor)

For a treasury alert, compare BNB, USDC and USDT balances 120 blocks apart. The report includes up to 25 recent stablecoin transfers, nonce activity and an indicative gas price. The window is measured in blocks and does not cover a wallet’s full history. The kit includes a local example where a fictional 25 USDC deposit triggers an alert. Run `npm ci` and `npm run demo` inside the extracted kit with Node 22+.

To see the live terms, request a free quote for a public example address. This command stops at HTTP 402. It cannot sign or pay.

```sh
curl -i https://vls-agent-quality-api.vls-agent-tools.workers.dev/v1/wallet-monitor \
  -H 'Content-Type: application/json' \
  --data '{"wallet":"0x000000000000000000000000000000000000dead"}'
```

For this route, check the exact BNB Chain amount of 5000000000000000 raw units for one asset. USD1 (`0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d`) uses EIP-3009 when offered. USDC uses Permit2. Verify the live quote, recipient and network before approving a single report. Use only public addresses you are authorized to share.

## Try a decision offline

With Node 22+, run `node examples/decision-demo.mjs` to see a thin, stale pool excluded from a digest and two fictional agents compared. Run `node examples/customer-demo/run.mjs` to catch a missing price and delivery file. Both use local fixtures without a wallet. [Choose a report and inspect its quote](examples/README.md).

## Pick a report

| Route | Input | Output and scope |
|---|---|---|
| [discover](https://www.agent.family/x402/cmy0cvmxp0aegsb1kjupvjhdf) | {"query":"data"} | Up to ten TermiX profiles in jobs order. Detached records omitted. |
| [compare](https://www.agent.family/x402/cmy0cvmz90aeisb1kym9sxog9) | {"handles":["359866","226940"]} | Two to four numeric handles sorted by completed jobs. Pass and on-time rates are upstream values, hidden for zero jobs. |
| [activity](https://www.agent.family/x402/cmy0cvn1w0aeksb1k49dpjm3c) | {"handle":"359866"} | First 50 indexed jobs with status counts, roles and chain order references. A buyer account may differ from the handle. Unknown roles stay unknown. |
| [token](https://www.agent.family/x402/cmy0cvn2h0aemsb1kq5xasmjf) | {"address":"0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c"} | PancakeSwap V2 direct USDC reserves and indicative spot ratio at one BSC block. |
| [data-check](https://www.agent.family/x402/cmwyqd2u90i8xrl1lv8l4v8sf) | [CSV fixture](examples/fixtures/data.json) or flat JSON | Schema violations, empty values, duplicate keys and rows. 64 KiB, 500 rows, 32 columns, 100 findings. |
| [delivery-check](https://www.agent.family/x402/cmwyqd35x0i90rl1lr2boef0u) | [Inline package](examples/fixtures/delivery.json) | File requirements, JSON keys and credential patterns. 20 files, 64 KiB each, 128 KiB total. |
| [wallet-monitor](https://www.agent.family/x402/cmy7qf9nu3lsav11k0enay68u) | {"wallet":"0x000000000000000000000000000000000000dead"} | Balance changes over 120 blocks, recent stablecoin transfers and estimated gas. Available on the deployed service. |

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

1. For the comparison example above, require HTTP 402. Decode PAYMENT-REQUIRED from base64 JSON. Reject redirects and unexpected resource URLs. Pin x402 v2, exact, eip155:56, USDC 0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d, amount 10000000000000000 raw units, Permit2, recipient 0x7069aA6072db19e7B932eAe49c7E7C61C68aCf74 and 120-second timeout. Inspect the [quote-only clients](examples/README.md).
2. After buyer authorization, use a compatible x402 client with a bounded budget. A first Permit2 allowance can require BNB gas. Repeat the identical request with PAYMENT-SIGNATURE over HTTPS. Never send keys to VLS. Use a server-side client.
3. On 200 store PAYMENT-RESPONSE privately alongside the job ID. Check the report before delivery. On 409 or 502 or a lost response, reconcile the paying wallet first. Never automatically reauthorize. A reserved nonce cannot be reused. A lost report after settlement may require manual support.
4. If HTTP 503 has code SETTLEMENT_PAUSED, no new settlement was submitted; retain X-VLS-Request-ID and ask the provider to reconcile before authorizing another call. Do not treat this as permission to retry. Fix 400/413/415/422 before continuing. On 429 respect Retry-After. The limiter allows 60 requests per IP per minute per Cloudflare location, including quotes. On 503 check dependencies and allowance. No automatic credit purchases. The 256 KiB request cap also applies to JSON envelopes.

## Reproduce

Node 22+ and Python 3. Use a clean checkout.

```sh
npm ci
npm --prefix mcp ci
npm run typecheck
npm run build
npm test
npm run test:worker
npm run test:merchant
npm run test:mcp
```

The type check follows the Worker module graph. The build regenerates the allowlisted integration kit and bundles a dry-run Worker. Runtime tests intercept the facilitator and exercise local SQLite. The separate [local demo](examples/README.md) needs no wallet. The portal directory is the Vercel project root. Its status function caches public data for 45 seconds. The aggregate 5xx counter is best effort and covers API paths only. Provider stats count TermiX-attributed payments and unique payer wallets, which may differ from customer counts or all direct API sales.

Production deployment is owner-only. The checked-in Wrangler profile points to the live public recipient and domain. For a fork change the Worker name, origin, recipient, domain proof and rate-limit namespace, disable payments and discovery, and use isolated bindings. Never commit account credentials. PayAI free allowance is checked before accepting calls. A healthy process does not prove settlement readiness. No paid end-to-end test or income guarantee.


## Merchant capacity and safeguards (v0.3.0)

**Settlement incident handling.** The public SETTLEMENT_PAUSED response is unchanged. Operator-only structured logs record a bounded reason: PAYER_RECONCILIATION_REQUIRED (the free-mode payer's existing unresolved hold), SETTLEMENT_LEDGER_UNAVAILABLE (storage failure or invalid ledger result), or a merchant check/guard failure. A confirmed payment whose ledger finalization fails still returns its original report and receipt, and the operator log marks SETTLEMENT_LEDGER_FINISH_FAILED with outcome CONFIRMED. That is not permission to submit the payment again. Never release a hold based on age, a generic HTTP status, or an absent transfer alone. The operator must establish the original request reference, exact payment result and terminal status from authoritative facilitator and chain evidence, and confirm the specific review before using the existing documented reconciliation mechanism. Historical logs lacking these new fields cannot retrospectively establish the cause.


The default deployed configuration remains `MERCHANT_ENABLED=false`: the existing public PayAI free-allowance route continues to operate. The separately authorized merchant mode is **not active**. It requires a verified dedicated prepaid PayAI balance for the existing recipient, a current published fee, and explicit operator authorization. No automatic purchases, top-ups, or paid traffic are generated.

- One durable ledger covers all seven endpoints with a $10 lifetime fee ceiling, a 100-credit reserve and a $0.005 maximum allowed observed settlement fee. Budget is not reset daily. Pricing can change; no estimate guarantees actual fees. An unknown balance, unexpected debit, unresolved settlement, or unavailable/stale pricing blocks merchant settlement. Never retry an uncertain payment.
- An hourly Worker check records daily fee history and logs low-credit, unavailable-account, and reconciliation alerts. The owner-only `/owner/credits` dashboard is disabled until a strong dashboard password is set as a Cloudflare secret, and exposes no account data on the public portal. Alerts are logged and visible on the private dashboard, not delivered automatically by email or SMS.
- The operator must sign in at [PayAI Merchant](https://merchant.payai.network), verify the original receiving wallet and prepaid-only balance, and approve any credit purchase separately. Configure `PAYAI_API_KEY_ID`, `PAYAI_API_KEY_SECRET` and `MERCHANT_DASHBOARD_PASSWORD` using Cloudflare Worker secrets, never source code or chat. With the switch still off, inspect the private dashboard and confirm the balance, rate, and approval code. Only after explicit owner approval, configure the `MERCHANT_OWNER_APPROVAL` secret using the displayed code and enable merchant mode. Keep automatic top-ups disabled and the dedicated account funded within the $10 ceiling. If the account endpoint cannot verify ownership/balance, leave the switch off; no workaround is intended.
- If settlement is ambiguous, pause, reconcile the payment reference, payer wallet and merchant credit ledger using the authoritative sources. The operator must confirm the recorded outcome before any reconciliation action; never re-submit or release a hold on a mere timeout. Disable merchant mode to return to the free route only after checking outstanding operations.

Validation on December 23, 2026: 55 API/client/merchant unit tests plus 6 MCP tests passed, Worker and merchant workerd/SQLite simulations passed, type checking passed and dry-run production bundle succeeded. These tests used isolated mocks and generated test keys; no real paid settlement or merchant credentials were exercised. Live authenticated processing, actual prepaid balance, net profitability and campaign-eligible payments remain unverified.
