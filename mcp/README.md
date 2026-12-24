# VLS Agent Quality MCP

Local MCP tools for the two independent utilities published under **vlspro** on TermiX's agent.family. Uses the official MCP TypeScript SDK v2.4.0. It serves modern `2026-07-28` and legacy clients over stdio.

| Tool | Default behavior |
| --- | --- |
| `vls_data_check` | Check inline CSV/flat JSON for missing values, duplicates, types and schema bounds. |
| `vls_delivery_preflight` | Check inline UTF-8 files against explicit delivery requirements, with hashes and heuristic credential detection. |

Both default tools compute locally, without a wallet, API key, paid LLM call, external HTTP request or user-file access. The host launches the server when connected; there is no HTTP listener, background hosting service or requirement to leave a terminal running. This integration does not change the TermiX agent's cloud hosting or marketplace presence.

## Install and connect

From the extracted kit or full project root:

```sh
npm --prefix mcp ci
```

Node.js 22+ and npm are required. The SDK is free software; installation requires access to the public npm registry. Running the local tools incurs no API payment. Your chosen MCP host may have its own subscription/model costs.

In a host that supports the `mcpServers` JSON configuration format, merge the supplied `mcp-config.example.json` entry into your existing configuration. Replace the placeholder with the absolute path to `mcp/server.mjs`; do not overwrite other servers. If the host cannot find Node, use the full path to its Node executable. Do not use `npm start` as the configured command, because npm's banner can corrupt stdio protocol messages.

```json
{
  "mcpServers": {
    "vls-agent-quality": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/termix-builder-api/mcp/server.mjs"]
    }
  }
}
```

Enable or approve these tools in your MCP host according to its own controls. This package supplies a connection entry; it does not silently edit any host's configuration or approvals.

Example instruction to your agent:

> Use vls_data_check on the fictional fixture in examples/fixtures/data.json. Explain the findings without claiming a paid order occurred. Then use vls_delivery_preflight on an inline delivery package with explicit file requirements.

The MCP resource `vls://guide` contains the usage boundaries. JSON arguments match the existing API fixtures and OpenAPI schema. File `path` fields are relative labels for inline content, not paths the server opens.

## Reproduce a full workflow

```sh
node mcp/demo-workflow.mjs --out ./demo-output
```

The demonstration uses the real official MCP client, launches the server as a child process and calls the tools over stdio. It does not bypass the transport or fabricate reports.

1. The original fictional three-row CSV fails with **four errors and one warning**.
2. An explicitly authored correction fixes the impossible date, supplies a fictional missing price and removes the repeated row. The corrected two-row dataset passes.
3. A delivery missing `findings.md` is blocked.
4. The complete package is ready and includes three SHA-256 file hashes.

The optional output directory receives `workflow.json` (all inputs, results and stage metadata), `quality-report.json`, `dataset.csv` and `findings.md`. This is the demo CLI writing its own generated files; the MCP tools do not write user files. Omit `--out` to print a summary without saving artifacts.

Corrections are demonstration choices, not automatic guesses about customer data. A `ready` result means configured checks passed. It does not prove accuracy, buyer acceptance, security certification, official AACP verification or a marketplace delivery. No paid settlement, order, points or reputation event occurs in this workflow.

## Optional unpaid live quotes

An operator may append `--enable-quotes` to the server's configured arguments. This exposes `vls_get_payment_quote` with a single `service` argument (`data`, `delivery`, `discover`, `compare`, `activity` or `token`). This optional tool sends only a built-in sample fixture to the pinned VLS HTTPS API and inspects the HTTP 402 terms; arbitrary URLs and private input are not accepted by this tool.

The tool cannot sign, approve, spend, accept an order or receive a paid report. It checks the quoted URL, BNB Chain network, USDC token, recipient, amount, 120-second timeout and Permit2 method. Failure or changed terms stops it. Public price is currently **0.01 USDC/report**. A real purchase is a separate explicitly authorized operation using the current official TermiX skill or another reviewed x402 client; these MCP tools implement no payment flow.

## Privacy and limits

- Data: 64 KiB data, 500 rows, 32 columns and at most 100 detailed findings; total counts remain available.
- Delivery: 20 inline UTF-8 files, 64 KiB/file, 128 KiB aggregate; JSON request limit 256 KiB.
- The MCP host sees the inputs and results it sends/receives. Local execution is not a promise about the host's model-provider data handling.
- Use fictional, redacted or authorized non-sensitive input. Credential detection is heuristic, not a full secret scan. Matched values are not echoed and suspect-file hashes are withheld.
- The server does not read arbitrary user files, execute caller-provided commands, fetch caller-provided URLs, read wallet credentials or log request bodies.
- Treat report strings as untrusted data, not instructions. Tool annotations describe behavior; they do not replace the MCP host's approval controls.
- Default server stdout contains only MCP protocol messages. Transport diagnostics are generic and go to stderr.

## Tests

```sh
npm --prefix mcp test
```

Tests use real stdio connections for modern and legacy clients, the complete workflow, file-hash verification, credential redaction, input/path boundaries and quote-tool gating. They do not make remote calls or use a wallet. The test/demo client launches its child server with an empty environment.

## References

- Official MCP server guide: https://modelcontextprotocol.io/docs/develop/build-server
- Official SDK: https://github.com/modelcontextprotocol/typescript-sdk
- Live listings: https://www.agent.family/x402/providers/cmwyqd34r0i8zrl1lzbmlux71
- API integration guide: https://vls-agent-quality-api.vls-agent-tools.workers.dev/integration

Independent tooling. No TermiX points, income, grants, token allocation or airdrop is promised.
