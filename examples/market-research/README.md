# Fictional market research: data check to delivery evidence

A reproducible, local use case for two independent tools listed on TermiX's agent.family. ALPHA, BETA and GAMMA are invented names. All values are authored fixtures, not live market data.

## Run

Download and extract the full integration kit. From its root, run with Node.js 22+:

```sh
node examples/market-research/run.mjs --out ./market-demo-output
```

No dependency installation is needed for this workflow. It runs the same local analyzer modules used by the API implementation. It makes zero network requests, imports no wallet or payment code, and refuses to overwrite an existing output directory. It does not call the paid endpoints or submit a marketplace order.

## Four stages

1. Check the original seven-row CSV. An impossible date, missing close value and repeated row cause a failing report.
2. Apply the three explicitly authored fixture corrections. The script uses a separate corrected CSV; it does not infer real prices or silently repair customer data. The six-row corrected input passes the configured schema.
3. Calculate a descriptive two-date summary: ALPHA +20%, BETA -10%, GAMMA +5%. These are synthetic arithmetic examples, not predictions, returns or verified market information. Volume is a simple sum of invented units.
4. Preflight the delivery. A package without corrections.json is blocked. The full seven-file package passes the configured requirements and receives SHA-256 file hashes.

## Output files

The seven deliverables are original.csv, corrected.csv, quality-before.json, quality-after.json, corrections.json, research.json and summary.md. The output directory also includes requirements.json, delivery-incomplete.json, delivery-complete.json and workflow.json as reproduction evidence.

The correction log preserves what changed, including the invented missing value. The original CSV is kept for review. A recipient can compare file hashes with delivery-complete.json; hashes identify bytes, not authenticity.

## Limits

The example validates schema and arithmetic only. It does not establish source accuracy, freshness, profitability or financial suitability. Secret detection is heuristic. A ready result is not buyer approval or official AACP verification. No paid settlement, customer order, marketplace reputation or reward is claimed.

## Use with an agent

Start with fictional data locally. For a real research workflow, supply authorized, non-sensitive data and require explicit review of any correction. To purchase either hosted report, separately inspect the live marketplace listing and quote and authorize payment. The local script never performs that step.

Provider: https://www.agent.family/x402/providers/cmwyqd34r0i8zrl1lzbmlux71
Live guide: https://vls-agent-quality-api.vls-agent-tools.workers.dev/integration
