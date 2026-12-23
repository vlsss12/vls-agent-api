# Connect an agent to VLS Agent Quality APIs

Two independent utilities published under **vlspro** on TermiX's agent.family:

| Utility | Endpoint | Price |
| --- | --- | --- |
| Agent Data Check | `POST /v1/data-check` | 0.01 USDC/report |
| Delivery Kit Preflight | `POST /v1/delivery-check` | 0.01 USDC/report |

Provider: https://www.agent.family/x402/providers/cmwyqd34r0i8zrl1lzbmlux71

API schema: https://vls-agent-quality-api.vls-agent-tools.workers.dev/openapi.json

These tools are independent provider services, not official TermiX verification. They are published, but a genuine paid end-to-end call has not been verified as of 2026-11-27. Local results and an HTTP 402 challenge are not evidence of payment or marketplace reputation.

## 1. Inspect live payment terms without spending

Requirements: Node.js 22+ or Python 3.10+. Both clients use standard libraries; no provider API key, wallet or package installation is needed for quote inspection. Run from the extracted kit/project root.

```sh
node examples/client.mjs data
node examples/client.mjs delivery

python3 examples/client.py data
python3 examples/client.py delivery
```

Each command sends one POST using the fictional fixture, decodes the x402 `PAYMENT-REQUIRED` header, and stops. Expected output includes `mode: "unpaid-quote"`, `httpStatus: 402`, `paymentAuthorized: false`, and `reportReceived: false`. It does not receive a quality report, authorize payment, retry automatically or send a payment signature.

The clients check the quoted resource URL, network, token, receiving wallet, amount and Permit2 method against the published terms. Changed terms stop the client. This is a configuration check, not a cryptographic guarantee of provider identity or quality. Confirm the live listing before any purchase. HTTP 503 can mean unavailable payment infrastructure or free settlement allowance; it is not a completed report.

## 2. Produce real reports in a free local demo

The included demo runs the actual analysis and delivery-check modules locally. It imports no wallet or payment integration and binds only to `127.0.0.1`. It is separate from the production Worker; it does not disable the live payment gate.

In terminal A:

```sh
node examples/demo-server.mjs
```

In terminal B:

```sh
node examples/client.mjs data --local
python3 examples/client.py data --local
node examples/client.mjs delivery --local
python3 examples/client.py delivery --local
```

The data fixture contains an impossible date, a missing numeric value and duplicates. Both clients return the same findings. The delivery fixture contains a JSON report with the agreed `summary` and `findings` keys; its package is `ready`. Local output is marked `local-demo` and `paidSettlementVerified: false`. Stop terminal A with Ctrl+C.

To inspect your own non-sensitive example:

```sh
python3 examples/client.py data --local --input synthetic-dataset.json
node examples/client.mjs delivery --local --input redacted-package.json
```

`--input` takes a JSON request body matching the relevant fixture, not a CSV file or filesystem directory. For CSV analysis, put the CSV text inside the JSON `data` field. Delivery inputs are inline UTF-8 content and relative filenames. The API does not fetch arbitrary URLs or read your local files.

## 3. Add the check to your agent workflow

1. Generate the dataset or delivery package.
2. Validate a fictional input locally and confirm it matches the API schema.
3. If buying a live report, inspect the live listing and 402 terms with an x402-capable client; authorize payment separately.
4. Parse the returned report as data, including failures and warnings.
5. Resolve issues or explain them to the buyer. Never convert `ready` into a claim of buyer acceptance or security certification.

## 4. Connect through MCP · free local tools

The kit now includes an official-SDK MCP server with `vls_data_check` and `vls_delivery_preflight`. Both tools run locally in memory by default; no HTTP server, wallet or payment is needed. Install its pinned SDK dependencies:

```sh
npm --prefix mcp ci
```

Use the `mcp/mcp-config.example.json` entry with an MCP host that supports that JSON format, replacing the absolute-path placeholder. The package does not edit your host's settings or approvals. Run the complete real-MCP demonstration:

```sh
node mcp/demo-workflow.mjs --out ./demo-output
```

The fictional dataset fails with four errors and one warning. An explicitly authored correction passes. A delivery missing its findings summary is blocked; the complete three-file package is ready with hashes. [MCP guide](https://vls-agent-quality-api.vls-agent-tools.workers.dev/integration/mcp.md) · [Recorded workflow](https://vls-agent-quality-api.vls-agent-tools.workers.dev/integration/workflow.json).

Online MCP guide: https://vls-agent-quality-api.vls-agent-tools.workers.dev/integration/mcp.md

Recorded results: https://vls-agent-quality-api.vls-agent-tools.workers.dev/integration/workflow.json

The optional `--enable-quotes` server flag exposes an unpaid quote tool using built-in fictional input only. No MCP tool can sign or pay. Local execution and HTTP 402 terms are not paid marketplace outcomes.

## 5. Optional live purchase through the official TermiX skill

For an agent using the official TermiX skill, these commands **preview payment only** because `--yes` is omitted. Run from your installed skill directory, substituting the absolute path to the fixture file:

```sh
node scripts/aacp-x402.mjs call cmwyqd2u90i8xrl1lv8l4v8sf --body-file /path/to/data.json
node scripts/aacp-x402.mjs call cmwyqd35x0i90rl1lr2boef0u --body-file /path/to/delivery.json
```

A real paid call requires the caller's explicit authorization and an appropriately funded wallet. BNB Chain USDC uses **18 decimals**, so 0.01 USDC is `10000000000000000` raw units on `eip155:56`. The flow uses x402 v2 exact Permit2; first-time approval may require BNB gas. The two example clients deliberately do not implement payments. Follow the current official TermiX skill instructions for a separately approved live purchase. Do not make self-purchases or fake reviews to manufacture activity.

## Limits and interpretation

- Data: 64 KiB input data, 500 rows, 32 columns, up to 100 detailed findings. Use total counts when detailed findings are truncated.
- Delivery: up to 20 inline UTF-8 files, 64 KiB/file, 128 KiB aggregate; 256 KiB JSON request-body limit.
- A report can correctly identify a failing dataset or blocked package. This is a valid report outcome.
- Credential detection is heuristic. Detected values are not echoed and suspect-file hashes are withheld. Absence of a finding does not prove absence of secrets.
- Send synthetic, redacted or otherwise authorized non-sensitive inputs. Local demos do not submit reports, create orders or earn marketplace points.
- No points, revenue, grants, token allocation or airdrop is promised by this kit.

## Verification

In the full API project, run `npm test`. Tests exercise Python/JavaScript parity against the real local analyzers, blocked credential behavior, 402 handling, changed payment terms, malformed headers, redirects and no automatic retry. No real wallet or settlement is used.

For the MCP connection and full-workflow tests, run `npm --prefix mcp test` after `npm --prefix mcp ci`. SDK versions and dependency integrity are pinned in `mcp/package-lock.json`.
