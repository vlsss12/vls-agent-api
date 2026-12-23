# First example: input problems versus service failures

Download the integration kit, extract it, then run with Node.js 22+:

```
node examples/customer-demo/run.mjs
```

No dependencies, wallet, account, API key or network are needed. This runs the local analyzer implementations with fictional data. It is not a purchase and does not contact a hosted API.

| Case | Result | Meaning |
| --- | --- | --- |
| Missing price | fail | The report completed and found an input problem. |
| Explicit fictional price supplied | pass | The configured data rules passed. |
| Missing findings file | blocked | Preflight completed and found a missing deliverable. |
| Both files present | ready | The package meets the configured file requirements. |

The value 12 is explicitly invented for this fixture; it is not inferred or recommended for customer data. The original and corrected examples are separate inputs. Real changes require review and evidence; use the consumer-agent tutorial for an approval-bound workflow.

## Interpret a hosted response

- HTTP 402: payment quote only; no report has been returned.
- HTTP 200 with outcome fail or status blocked: report execution completed and identified problems. It is not a service outage or automatic refund condition.
- HTTP 422: input rejected before settlement; review schema and limits.
- HTTP 503: temporary service, initialization or free-allowance problem. Record X-VLS-Error-Code and X-VLS-Request-ID. No settlement was attempted by that response.
- HTTP 409 or 502 after a signed payment: inspect wallet and receipt state first. Never automatically retry or sign a second payment when settlement is ambiguous.

Live quote previews: node examples/client.mjs data or node examples/client.mjs delivery. These use fictional inputs and never authorize payment. Hosted reports cost 0.01 USDC each on BNB Chain; review the live listing before a separately authorized purchase.

Passing rules is not source accuracy, security certification, buyer approval or official AACP verification. No reward is promised.
