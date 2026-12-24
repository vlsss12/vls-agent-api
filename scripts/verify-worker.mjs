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
const calls = { verify: 0, settle: 0, indexReads: 0 };
let record;
const word = n => BigInt(n).toString(16).padStart(64, '0');
const now = Math.floor(Date.now() / 1000);
let indexMode = 'recover';
let allowance = 'available';
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: bundled.outputFiles[0].text, compatibilityDate: '2026-11-27', compatibilityFlags: ['nodejs_compat'],
  durableObjects: { PAYMENT_GUARD: { className: 'PaymentGuard', useSQLite: true } },
  bindings: { PAYMENTS_ENABLED: 'true', PUBLIC_ORIGIN: origin, X402_PAY_TO: payTo, FACILITATOR_MODE: 'payai-free' },
  outboundService: async request => {
    const url = new URL(request.url);
    // All upstream reads and all payment operations are mocked by this isolated workerd.
    if (url.origin === 'https://platform-backend.prod.agent.family') {
      calls.indexReads++;
      if (url.pathname.endsWith('/explorer/agents')) {
        if (indexMode === 'outage' || (indexMode === 'recover' && calls.indexReads === 1))
          return new Response(null, { status: 503 });
        if (indexMode === 'redirect')
          return new Response(null, { status: 302, headers: { Location: 'https://redirect.example.invalid/private' } });
        return Response.json({ items: [{ agent: { id: 'demo' }, completedJobs: 1 }] });
      }
      if (url.pathname.endsWith('/jobs')) return Response.json({items:[{status:'SETTLED'}]});
      const handle = url.pathname.split('/').at(-1);
      return Response.json({seller:{id:'demo-'+handle,handle,completedJobs:1}});
    }
    if (url.origin === 'https://bsc-rpc.publicnode.com') {
      const {method,params}=await request.json();
      let result;
      if(method==='eth_chainId')result='0x38';
      else if(method==='eth_getBlockByNumber')result={number:'0x11',timestamp:'0x'+now.toString(16)};
      else if(method==='eth_call'){
        assert.equal(params[1],'0x11');
        if(params[0].data.startsWith('0xe6a43905'))result='0x'+word(1);
        else if(params[0].data==='0x0902f1ac')result='0x'+word(6n*10n**18n)+word(2n*10n**18n)+word(now);
        else if(params[0].data==='0x313ce567')result='0x'+word(18);
      }
      assert.ok(result,'All RPC methods must be expected read-only methods');
      return Response.json({result});
    }
    assert.equal(url.origin, 'https://facilitator.payai.network', 'All external traffic must target a known mock source');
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
  // Regress the real Workers fetch implementation: redirect:"error" used to throw
  // here before egress, while Node's unit-test fetch accepted it.
  const source = await proofFor('/v1/discover', '103');
  const recovered = await call('/v1/discover', source, {query:'synthetic rescue'});
  assert.equal(recovered.status, 200, await recovered.clone().text());
  assert.equal((await recovered.json()).agents[0].completedJobs, 1);
  assert.equal(calls.indexReads, 2); assert.equal(calls.settle, 3);
  indexMode = 'outage';
  const failing = await call('/v1/discover', await proofFor('/v1/discover','104'), {query:'synthetic outage'});
  assert.equal(failing.status,503);
  assert.equal((await failing.json()).error.code,'SOURCE_UNAVAILABLE');
  assert.equal(calls.indexReads,4); assert.equal(calls.settle,3);
  assert.ok(!failing.headers.has('PAYMENT-RESPONSE'));
  indexMode = 'redirect';
  const redirect = await call('/v1/discover', await proofFor('/v1/discover','105'), {query:'synthetic redirect'});
  assert.equal(redirect.status,503);
  assert.equal(calls.indexReads,5); assert.equal(calls.settle,3);
  indexMode = 'ok';
  for (const [path, nonce, input] of [
    ['/v1/compare','106',{handles:['11','12']}],
    ['/v1/activity','107',{handle:'11'}],
    ['/v1/token','108',{address:'0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c'}],
  ]) {
    const r=await call(path, await proofFor(path,nonce),input);
    assert.equal(r.status,200,await r.clone().text());
  }
  assert.equal(calls.settle,6);
  record = { checkedAt: new Date().toISOString(), runtime: 'Cloudflare workerd / Miniflare', facilitator: 'fully mocked; no real verification or settlement', realSqliteDurableGuard: true, passed: ['data-check response', 'delivery-check response', 'persisted replay rejection', 'Worker intelligence routes x4 with mocked public sources', 'transient source recovery with one retry', 'persistent source failure without settlement', 'redirect rejected without following or settling'], mockSettlements: calls.settle, realPayments: 0 };
} finally { await mf.dispose(); }

// Also exercise a test-only DO outage after a confirmed mock settlement.
const { freeRecovery }=await import("./verify-free-recovery.mjs");
record.passed.push(...freeRecovery.passed);
record.mockSettlements+=freeRecovery.mockSettlements;
await writeFile('marketplace/evidence/worker-runtime-test.json', JSON.stringify(record, null, 2) + '\n');
console.log(JSON.stringify(record, null, 2));
