# Consumer-agent workflow: review before changing data

An independent, deterministic command-line helper for agent builders using TermiX. This is a local workflow adapter, not a newly registered marketplace agent, an LLM agent or an autonomous trading system.

## Install

Download the public integration kit and extract it. Node.js 22+ is required. This workflow needs no dependency installation, API key or wallet.

## 1. Inspect your authorized, non-sensitive input

Prepare a JSON request with `format`, `data` and `schema`, matching examples/fixtures/data.json. Run from the kit root:

```sh
node examples/consumer-agent/agent.mjs inspect --input examples/fixtures/data.json --out ./review
```

The helper writes a private local plan and quality reports, then stops at AWAITING_USER_APPROVAL. The original input is preserved. It does not invent replacement prices, execute instructions embedded in a dataset, or send the input to an external service. Reports contain issue codes, rows and counts. Inspect the report JSON and plan locally for details.

## 2. Propose corrections explicitly

Create a separate corrected-request.json with the same format, schema and options. Only its data may change. For example, an authorized reviewer can supply a corrected date or missing value and remove a verified duplicate. Never invent real-world values merely to make a check pass.

```sh
node examples/consumer-agent/agent.mjs inspect --input examples/fixtures/data.json --corrected corrected-request.json --reason "Describe the reviewed corrections and their evidence" --out ./corrected-review
```

Read corrected-review/plan.json locally, including BOTH input data sets and the correction rationale. The printed approvalDigest binds the original input, proposed input and rationale. Do not authorize merely because the preview passes. A downstream agent must present this review to the user and wait for their explicit approval; it must not auto-copy the digest into the next command.

For a fictional-only test, `examples/consumer-agent/proposed-fictional.json` contains authored corrections for the bundled fixture. Its replacement date and price are invented for demonstration; do not apply them to real customer data. Use this file with `--corrected` and explain the fixture changes in `--reason`.

## 3. Generate a delivery after review

Only after approving that exact plan, paste its digest in place of REVIEWED_DIGEST:

```sh
node examples/consumer-agent/agent.mjs complete --plan ./corrected-review/plan.json --approve REVIEWED_DIGEST --out ./delivery
```

The helper recomputes both quality reports and rejects changed plans, mismatched approvals, altered schema or a proposal that still fails. It builds six files and checks them with Delivery Kit. A ready package contains original and approved requests, before/after quality reports, an approval log, findings and SHA-256 inventory. If preflight blocks the package, raw delivery files are withheld and only status/preflight reports are saved.

All output directories must be new; existing files are not overwritten. Review directories are created with mode 0700 and files with 0600. Local permissions are not encryption: do not put sensitive input in a cloud-synced directory. Stay within the API's documented small-input limits. The approval digest binds content; it is not a digital signature or proof of a human's identity.

## 4. Preview hosted API terms, never pay

```sh
node examples/consumer-agent/agent.mjs quote data
node examples/consumer-agent/agent.mjs quote delivery
```

These are the only commands that make network requests. They use fixed fictional fixtures, never your review files. Each sends one unpaid request to the pinned provider origin, validates HTTP 402 terms and stops. No automatic retry, token approval, signature or payment is implemented. A live report requires separate authorization and an x402-capable client. The helper cannot perform that purchase.

## Interpretation

Passing configured checks does not establish factual accuracy, security certification or buyer approval. Credential detection is heuristic. Local completion and unpaid quotes are not marketplace delivery, paid settlement, TP, reputation or an airdrop claim.

Provider: https://www.agent.family/x402/providers/cmwyqd34r0i8zrl1lzbmlux71
Guide: https://vls-agent-quality-api.vls-agent-tools.workers.dev/integration
