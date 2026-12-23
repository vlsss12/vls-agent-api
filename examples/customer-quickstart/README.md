# VLS Agent Quality APIs — Customer Quickstart

Independent tools listed on TermiX's agent.family. Not official TermiX verification.

## Preview both quotes without paying

Requires Node.js 20+. Run `node quote-preview.mjs` from this folder.
The script sends two small fictional examples, checks HTTP 402 and the advertised payment terms, and writes quote-evidence.json. It does not use a wallet, sign, approve tokens, send payment headers or obtain paid reports. No packages or API keys are required. A quote mismatch fails closed for manual review.

Expected terms: BNB Chain (eip155:56), 0.01 USDC per report, USDC contract 0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d. USDC uses 18 decimals on this deployment: the base-unit amount is 10000000000000000. Check the receiving wallet against the public provider listing before a real purchase.

## What each example does

- data-check.json: a synthetic CSV with an invalid calendar date, missing prices and duplicates. A completed report can correctly conclude that input data fails quality checks.
- delivery-check.json: a small inline JSON report with required keys. Passing configured checks is not buyer acceptance, a security certification or a guarantee of quality.

## Make a real call only after reviewing payment terms

Open the provider page, select an endpoint and copy its official agent prompt:
https://www.agent.family/x402/providers/cmwyqd34r0i8zrl1lzbmlux71

Use TermiX Skills to review the live quote before authorizing payment. A first-time Permit2 buyer may require token approval and BNB gas. Payment is separate from this free preview. Never send wallet keys or sensitive customer data to these APIs. Do not retry a signed payment blindly after an ambiguous failure.

Provider documentation and limits: https://vls-agent-quality-api.vls-agent-tools.workers.dev/

These examples are not paid customer orders, proof of settlement, TP eligibility or an airdrop guarantee.
