// Executes the actual Worker and SQLite Durable Object in Cloudflare's local
// runtime. All facilitator traffic is intercepted; no payment can reach a chain.
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { encodePaymentSignatureHeader } from '@x402/core/http';
import { dataExample, deliveryExample } from '../src/examples.mjs';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

const origin = 'https://quality.example.com', payTo = `0x${'1'.repeat(40)}`;
const bundled = await build({ entryPoints: ['src/worker.mjs'], bundle: true, platform: 'browser', format: 'esm', external: ['node:*'], write: false, logLevel: 'silent' });
const calls = { verify: 0, settle: 0 };
let allowance = 'available';
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: bundled.outputFiles[0].text, compatibilityDate: '2026-11-27', compatibilityFlags: ['nodejs_compat'],
  durableObjects: { PAYMENT_GUARD: { className: 'PaymentGuard', useSQLite: true } },
  bindings: { PAYMENTS_ENABLED: 'true', PUBLIC_ORIGIN: origin, X402_PAY_TO: payTo, FACILITATOR_MODE: 'payai-free' },
  outboundService: async request => {
    const url = new URL(request.url);
    assert.equal(url.origin, 'https://facilitator.payai.network', 'All external traffic must target the mock facilitator');
    if (url.pathname === '/supported') return Response.json({ kinds: [{ x402Version: 2, scheme: 'exact', network: 'eip155:56' }], extensions: [], signers: {} });
    if (url.pathname === '/free-credits') return Response.json({ status: allowance, exhausted: allowance === 'exhausted' });
    if (url.pathname === '/verify') { calls.verify++; return Response.json({ isValid: true, payer: `0x${'2'.repeat(40)}` }); }
    if (url.pathname === '/settle') { calls.settle++; return Response.json({ success: true, transaction: `0x${'a'.repeat(64)}`, network: 'eip155:56', payer: `0x${'2'.repeat(40)}` }); }
    throw new Error('Unexpected mock route');
  },
}));
const proofFor = async (path, nonce) => {
  const r = await mf.dispatchFetch(origin + path, { method: 'POST' });
  assert.equal(r.status, 402, await r.clone().text());
  const c = await r.json();
  return { x402Version: 2, accepted: c.accepts[0], resource: c.resource, payload: { signature: `0x${'b'.repeat(130)}`, permit2Authorization: { from: `0x${'2'.repeat(40)}`, nonce, deadline: String(Math.floor(Date.now() / 1000) + 120) } } };
};
const call = (path, proof, input) => mf.dispatchFetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'PAYMENT-SIGNATURE': encodePaymentSignatureHeader(proof) }, body: JSON.stringify(input) });
try {
  const dataProof = await proofFor('/v1/data-check', '101');
  const dataResponse = await call('/v1/data-check', dataProof, dataExample);
  assert.equal(dataResponse.status, 200, await dataResponse.clone().text());
  assert.equal((await dataResponse.json()).summary.rows, 3);
  const replay = await call('/v1/data-check', dataProof, dataExample);
  assert.equal(replay.status, 409, await replay.clone().text());
  const deliveryProof = await proofFor('/v1/delivery-check', '102');
  const deliveryResponse = await call('/v1/delivery-check', deliveryProof, deliveryExample);
  assert.equal(deliveryResponse.status, 200, await deliveryResponse.clone().text());
  assert.equal((await deliveryResponse.json()).status, 'ready');
  assert.equal(calls.settle, 2);
  const record = { checkedAt: new Date().toISOString(), runtime: 'Cloudflare workerd / Miniflare', facilitator: 'fully mocked; no real verification or settlement', realSqliteDurableGuard: true, passed: ['data-check response', 'delivery-check response', 'persisted replay rejection'], mockSettlements: calls.settle, realPayments: 0 };
  await writeFile('marketplace/evidence/worker-runtime-test.json', JSON.stringify(record, null, 2) + '\n');
  console.log(JSON.stringify(record, null, 2));
} finally { await mf.dispose(); }
