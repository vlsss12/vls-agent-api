import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePaymentSignatureHeader, decodePaymentRequiredHeader } from '@x402/core/http';
import { createApp } from '../src/app.mjs';
import { dataExample, deliveryExample } from '../src/examples.mjs';
import { paymentReservation, PaymentGuard } from '../src/guard.mjs';
import { preparePackage, checkPackage } from '../src/delivery.mjs';
import { runDataCheck } from '../src/data-check.mjs';

const origin = 'https://quality.example.com';
const env = { PAYMENTS_ENABLED: 'true', PUBLIC_ORIGIN: origin, X402_PAY_TO: `0x${'1'.repeat(40)}`, FACILITATOR_MODE: 'payai-free' };
function fixture({ verify = true, settle = true, verifyThrows = false, settleThrows = false, guardThrows = false } = {}) {
  const calls = { verify: 0, settle: 0, reserved: 0 }, seen = new Set();
  const facilitator = {
    getSupported: async () => ({ kinds: [{ x402Version: 2, scheme: 'exact', network: 'eip155:56' }], extensions: [], signers: {} }),
    verify: async () => { calls.verify++; if (verifyThrows) throw new Error('private backend diagnostic'); return { isValid: verify, payer: `0x${'2'.repeat(40)}` }; },
    settle: async () => { calls.settle++; if (settleThrows) throw new Error('private payment payload'); return { success: settle, transaction: `0x${'a'.repeat(64)}`, network: 'eip155:56', payer: `0x${'2'.repeat(40)}` }; },
  };
  const guard = async proof => { calls.reserved++; if (guardThrows) throw new Error('private guard diagnostic'); const { key } = paymentReservation(proof); if (seen.has(key)) return false; seen.add(key); return true; };
  return { app: createApp(env, { facilitator, guard }), calls };
}
async function proofFor(app, path = '/v1/data-check', patch = {}) {
  const response = await app.request(origin + path, { method: 'POST' });
  assert.equal(response.status, 402);
  const challenge = decodePaymentRequiredHeader(response.headers.get('PAYMENT-REQUIRED'));
  const accepted = { ...challenge.accepts[0], ...patch };
  return { x402Version: 2, resource: challenge.resource, accepted, payload: { signature: `0x${'b'.repeat(130)}`, permit2Authorization: { from: `0x${'2'.repeat(40)}`, nonce: '123', deadline: String(Math.floor(Date.now() / 1000) + 120), permitted: { token: accepted.asset, amount: accepted.amount }, spender: '0x402085c248EeA27D92E8b30b2C58ed07f9E20001', witness: { to: accepted.payTo, validAfter: '0' } } } };
}
const call = (app, path, proof, input) => app.request(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'PAYMENT-SIGNATURE': encodePaymentSignatureHeader(proof) }, body: JSON.stringify(input) });

test('public integration guide and allowlisted downloads work without payment configuration', async () => {
  const app = createApp();
  const page = await app.request('/integration');
  assert.equal(page.status, 200); assert.ok((await page.text()).includes('no payment'));
  for (const path of ['/integration/guide.md', '/integration/client.mjs', '/integration/client.py', '/integration/fixtures/data.json', '/integration/fixtures/delivery.json']) {
    const response = await app.request(path); assert.equal(response.status, 200);
    const text = await response.text(); assert.ok(!/mehdipiran|\/Users\//i.test(text));
  }
  const kit = await app.request('/integration/kit.zip');
  assert.equal(kit.status, 200); assert.equal(kit.headers.get('Content-Type'), 'application/zip');
  assert.equal(Buffer.from(await kit.arrayBuffer()).subarray(0, 2).toString(), 'PK');
  assert.equal((await app.request('/integration/.env')).status, 404);
  const mcpGuide = await app.request('/integration/mcp.md');
  assert.equal(mcpGuide.status, 200); assert.ok((await mcpGuide.text()).includes('vls_data_check'));
  const config = await (await app.request('/integration/mcp-config.json')).json();
  assert.deepEqual(config.mcpServers['vls-agent-quality'].args, ['/ABSOLUTE/PATH/TO/termix-builder-api/mcp/server.mjs']);
  const workflow = await (await app.request('/integration/workflow.json')).json();
  assert.equal(workflow.before.report.summary.errors, 4);
  assert.equal(workflow.after.report.outcome, 'pass');
  assert.equal(workflow.complete.report.status, 'ready');
  assert.equal(workflow.summary.marketplaceSubmission, false);
  assert.equal((await app.request('/v1/data-check', { method: 'POST' })).status, 503);
});

test('default server accepts no payments and exposes honest readiness', async () => {
  const app = createApp();
  const health = await (await app.request('/healthz')).json();
  assert.equal(health.payments.configured, false);
  assert.equal((await app.request('/v1/data-check', { method: 'POST' })).status, 503);
  assert.equal((await app.request('/.well-known/termix-x402.json')).status, 404);
});
test('production configuration requires a durable replay guard', async () => {
  assert.equal((await createApp(env).request('/v1/data-check', { method: 'POST' })).status, 503);
});
test('discovery-only preview never accepts even a signed payment', async () => {
  const app = createApp({ ...env, PAYMENTS_ENABLED: 'false', DISCOVERY_ENABLED: 'true' }, { guard: async () => true });
  const r = await app.request('/v1/data-check', { method: 'POST', headers: { 'PAYMENT-SIGNATURE': 'anything' } });
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error.code, 'PAYMENTS_NOT_ENABLED');
  const health = await (await app.request('/healthz')).json();
  assert.equal(health.payments.acceptingPayments, false);
  assert.equal(health.payments.discoveryEnabled, true);
});
test('unpaid discovery returns real SDK v2 terms with correct BNB USDC decimals', async () => {
  const { app, calls } = fixture(); const proof = await proofFor(app);
  assert.equal(proof.accepted.amount, '10000000000000000');
  assert.equal(proof.accepted.network, 'eip155:56');
  assert.equal(proof.accepted.extra.assetTransferMethod, 'permit2');
  assert.deepEqual(calls, { verify: 0, settle: 0, reserved: 0 });
});
test('settled data check returns actual findings and receipt header', async () => {
  const { app, calls } = fixture(); const proof = await proofFor(app);
  const response = await call(app, '/v1/data-check', proof, dataExample);
  assert.equal(response.status, 200); assert.ok(response.headers.get('PAYMENT-RESPONSE'));
  const report = await response.json();
  assert.ok(report.summary.errors > 0); assert.equal(report.summary.rows, 3);
  assert.deepEqual(calls, { verify: 1, settle: 1, reserved: 1 });
});
test('changed price or recipient is refused before verification', async () => {
  for (const patch of [{ amount: '1' }, { payTo: `0x${'3'.repeat(40)}` }, { network: 'eip155:8453' }]) {
    const { app, calls } = fixture(); const proof = await proofFor(app, undefined, patch);
    assert.equal((await call(app, '/v1/data-check', proof, dataExample)).status, 402);
    assert.equal(calls.verify, 0); assert.equal(calls.settle, 0);
  }
});
test('proof for another endpoint cannot be used', async () => {
  const { app, calls } = fixture(); const proof = await proofFor(app);
  assert.equal((await call(app, '/v1/delivery-check', proof, deliveryExample)).status, 402);
  assert.equal(calls.verify, 0);
});
test('invalid input is not settled', async () => {
  const { app, calls } = fixture(); const proof = await proofFor(app);
  assert.equal((await call(app, '/v1/data-check', proof, { format: 'csv', data: 123 })).status, 422);
  assert.equal(calls.settle, 0);
});

test('transport data limits are enforced before any payment verification or settlement', async () => {
  const truncated = runDataCheck({ format: 'json', data: Array.from({ length: 500 }, () => ({ value: '' })), schema: { required: ['value'] } });
  assert.equal(truncated.issues.length, 100);
  assert.equal(truncated.summary.issuesReturned, 100);
  assert.equal(truncated.summary.issuesTruncated, true);
  assert.ok(truncated.summary.issuesTotal >= 500);
  const samples = [
    { format: 'json', data: Array.from({ length: 501 }, (_, id) => ({ id })) },
    { format: 'json', data: [Object.fromEntries(Array.from({ length: 33 }, (_, n) => [`c${n}`, n]))] },
    { format: 'csv', data: 'value\n' + 'x'.repeat(65536) },
    { ...dataExample, options: { maxIssues: 101 } },
  ];
  for (const input of samples) {
    assert.throws(() => runDataCheck(input));
    const { app, calls } = fixture(); const proof = await proofFor(app);
    assert.equal((await call(app, '/v1/data-check', proof, input)).status, 422);
    assert.deepEqual(calls, { verify: 0, settle: 0, reserved: 0 });
  }
});
test('invalid payment or unavailable verifier never releases a report', async () => {
  for (const options of [{ verify: false }, { verifyThrows: true }]) {
    const { app, calls } = fixture(options); const proof = await proofFor(app);
    const r = await call(app, '/v1/data-check', proof, dataExample);
    assert.ok([402, 503].includes(r.status)); assert.equal(calls.settle, 0);
    assert.ok(!(await r.text()).includes('private'));
  }
});
test('settlement failure or uncertain outcome never releases results', async () => {
  for (const options of [{ settle: false }, { settleThrows: true }]) {
    const { app } = fixture(options); const proof = await proofFor(app);
    const r = await call(app, '/v1/data-check', proof, dataExample);
    assert.equal(r.status, 502); assert.equal(r.headers.get('PAYMENT-RESPONSE'), null);
    assert.ok(!(await r.text()).includes('private'));
  }
});
test('one authorization cannot buy two requests, including simultaneous calls', async () => {
  const { app, calls } = fixture(); const proof = await proofFor(app);
  const results = await Promise.all([call(app, '/v1/data-check', proof, dataExample), call(app, '/v1/data-check', proof, dataExample)]);
  assert.deepEqual(results.map(x => x.status).sort(), [200, 409]); assert.equal(calls.settle, 1);
});
test('unavailable replay guard fails before settlement', async () => {
  const { app, calls } = fixture({ guardThrows: true }); const proof = await proofFor(app);
  assert.equal((await call(app, '/v1/data-check', proof, dataExample)).status, 503);
  assert.equal(calls.settle, 0);
});
test('ready and synthetic credential package have distinct paid outcomes', async () => {
  const { app } = fixture(); const proof = await proofFor(app, '/v1/delivery-check');
  const r = await call(app, '/v1/delivery-check', proof, deliveryExample);
  assert.equal(r.status, 200); assert.equal((await r.json()).status, 'ready');
  const secret = 'ghp_' + 'z'.repeat(36);
  const blocked = checkPackage(preparePackage({ ...deliveryExample, files: [{ path: 'report.json', content: JSON.stringify({ summary: secret, findings: [] }) }] }));
  assert.equal(blocked.status, 'blocked'); assert.equal(blocked.files[0].sha256, null);
  assert.ok(!JSON.stringify(blocked).includes(secret));
});
test('paths, duplicate files, URL inputs and excessive sizes are rejected', () => {
  for (const files of [[{ path: '../secret', content: 'x' }], [{ path: '/etc/passwd', content: 'x' }], [{ path: 'a', url: 'https://example.com' }], [{ path: 'a', content: 'x' }, { path: 'a', content: 'y' }], [{ path: 'a', content: 'x'.repeat(65537) }]]) {
    assert.throws(() => preparePackage({ files, requirements: deliveryExample.requirements }));
  }
});
test('expired/far-future authorizations are rejected; equivalent nonces share a key', async () => {
  const { app } = fixture(); const proof = await proofFor(app), now = Date.now();
  const other = structuredClone(proof); other.payload.permit2Authorization.nonce = '000123';
  assert.equal(paymentReservation(proof).key, paymentReservation(other).key);
  proof.payload.permit2Authorization.deadline = String(Math.floor(now / 1000) - 1);
  assert.throws(() => paymentReservation(proof));
  proof.payload.permit2Authorization.deadline = String(Math.floor(now / 1000) + 10000);
  assert.throws(() => paymentReservation(proof));
});
test('durable guard reserves once and expires only after payment deadline', async () => {
  const store = new Map(); let alarm;
  const storage = { get: async k => store.get(k), put: async (k, v) => store.set(k, v), setAlarm: async t => { alarm = t; }, deleteAll: async () => store.clear() };
  storage.transaction = async callback => callback(storage);
  const g = new PaymentGuard({ storage }), expiry = Date.now() + 120000;
  const req = () => new Request('https://internal/reserve', { method: 'POST', body: JSON.stringify({ expiry }) });
  assert.equal((await g.fetch(req())).status, 201);
  assert.equal((await g.fetch(req())).status, 409);
  assert.equal(alarm, expiry + 60000);
  await g.alarm(); assert.equal(store.size, 0);
});
test('oversized body rejected and unsupported method is explicit', async () => {
  const { app } = fixture();
  assert.equal((await app.request('/v1/data-check', { method: 'POST', body: 'x'.repeat(262145) })).status, 413);
  assert.equal((await app.request('/v1/data-check')).status, 405);
});
test('intelligence endpoints require payment and fail closed on malformed input',async()=>{
 for(const path of ['/v1/compare','/v1/discover','/v1/activity','/v1/token']){
 const {app,calls}=fixture()
 const proof=await proofFor(app,path)
 assert.equal((await call(app,path,proof,{})).status,422)
 assert.equal(calls.settle,0)
 }
})
test('rate limit before payment',async()=>{
const app=createApp({...env,LIMIT:{limit:async()=>({success:false})}})
assert.equal((await app.request('/v1/token',{method:'POST'})).status,429)
})
test('authorized discovery releases a sourced report once with mock settlement',async t=>{
const {app,calls}=fixture(),path='/v1/discover',proof=await proofFor(app,path)
t.mock.method(globalThis,'fetch',async()=>Response.json({items:[{agent:{id:'mock'},completedJobs:2}]}))
const res=await call(app,path,proof,{query:'example'})
assert.equal(res.status,200)
assert.equal((await res.json()).agents[0].id,'mock')
assert.equal((await call(app,path,proof,{query:'example'})).status,409)
assert.equal(calls.settle,1)
})
test('source outage skips settlement',async t=>{
const {app,calls}=fixture(),path='/v1/activity',proof=await proofFor(app,path)
t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:503}))
assert.equal((await call(app,path,proof,{handle:'123'})).status,503)
assert.equal(calls.settle,0)
})

for (const [path, input, bad] of [
  ['/v1/activity', {handle:'904'}, {items:[{chainOrderId:'22'}]}],
  ['/v1/compare', {handles:['905','906']}, {seller:{id:'abc',handle:'907',completedJobs:3}}],
  ['/v1/discover', {query:'snapshot'}, {items:[{agent:{id:'bad'},completedJobs:-1}]}],
]) {
  test(path+' rejects malformed upstream results before charging', async t => {
    const {app,calls}=fixture(), proof=await proofFor(app,path);
    t.mock.method(globalThis,'fetch',async()=>Response.json(bad));
    const r=await call(app,path,proof,input);
    assert.equal(r.status,503);
    assert.deepEqual(calls,{verify:1,reserved:0,settle:0});
  });
}

test('every OpenAPI example has a downloadable fixture and recovery instructions', async () => {
  const app=createApp();
  const {paths}=await (await app.request('/openapi.json')).json();
  assert.equal(Object.keys(paths).length,6);
  for(const [path,{post}] of Object.entries(paths)){
    const name=path.slice(4).replace(/-check$/,'');
    const fixture=await app.request('/integration/fixtures/'+name+'.json');
    assert.deepEqual(await fixture.json(),post.requestBody.content['application/json'].example);
    assert.ok(post.responses[200].headers['PAYMENT-RESPONSE']);
    assert.ok(post.responses[429].headers['Retry-After']);
    assert.match(post.responses[502].description,/Reconcile/);
  }
});

test('inconsistent pool timestamps stop before payment reservation', async t => {
  const path='/v1/token', {app,calls}=fixture(), proof=await proofFor(app,path);
  const word=n=>BigInt(n).toString(16).padStart(64,'0');
  const now=Math.floor(Date.now()/1000);
  const replies=['0x38',{number:'0x10',timestamp:now},'0x'+word(1),
    '0x'+word(1)+word(2)+word(now+1),'0x'+word(18)];
  t.mock.method(globalThis,'fetch',async()=>Response.json({result:replies.shift()}));
  const result=await call(app,path,proof,{address:'0x'+'3'.repeat(40)});
  assert.equal(result.status,503);
  assert.deepEqual(calls,{verify:1,reserved:0,settle:0});
});

test('recoverable source read retry verifies and settles only once (all mocked)',async t=>{
  const path='/v1/discover', {app,calls}=fixture(), proof=await proofFor(app,path);
  let reads=0;
  t.mock.method(globalThis,'fetch',async()=>++reads===1?new Response(null,{status:503}):Response.json({items:[{agent:{id:'sample'},completedJobs:1}]}));
  const r=await call(app,path,proof,{query:'synthetic retry source'});
  assert.equal(r.status,200);
  assert.equal(reads,2);
  assert.deepEqual(calls,{verify:1,reserved:1,settle:1});
});

test('settlement start outage and payer hold are distinct, no settlement called on either',async t=>{
 const warnings=[];t.mock.method(console,'warn',v=>warnings.push(v));
 for(const [response,reason] of [
  [()=>Response.json({ok:false}),'PAYER_RECONCILIATION_REQUIRED'],
  [()=>new Response(null,{status:500}),'SETTLEMENT_LEDGER_UNAVAILABLE'],
  [()=>Response.json({ok:'unexpected'}),'SETTLEMENT_LEDGER_UNAVAILABLE'],
 ]){
  let verify=0,settle=0;
  const withGuard={...env,PAYMENT_GUARD:{idFromName:x=>x,get:()=>({fetch:async u=>String(u).endsWith('/merchant/free')?response():Response.json({ok:true})})}};
  const app=createApp(withGuard,{guard:async()=>true,facilitator:{
   getSupported:async()=>({kinds:[{x402Version:2,scheme:'exact',network:'eip155:56'}],extensions:[],signers:{}}),
   verify:async()=>{verify++;return {isValid:true,payer:'0x'+'2'.repeat(40)}},
   settle:async()=>{settle++;throw Error('must not settle')},
  }});
  const proof=await proofFor(app,'/v1/data-check');
  const r=await app.fetch(new Request(origin+'/v1/data-check',{method:'POST',headers:{'Content-Type':'application/json','PAYMENT-SIGNATURE':encodePaymentSignatureHeader(proof)},body:JSON.stringify(dataExample)}),withGuard,{waitUntil:()=>{}});
  assert.equal(r.status,503);const body=await r.json();
  assert.equal(body.error.code,'SETTLEMENT_PAUSED');assert.equal(body.error.reason,undefined);
  const last=JSON.parse(warnings.at(-1));
  assert.equal(last.code,'SETTLEMENT_PAUSED');assert.equal(last.reason,reason);
  assert.equal(last.path,'/v1/data-check');assert.equal(last.requestId,r.headers.get('X-VLS-Request-ID'));
  assert.match(body.error.message,/No new payment submitted/);
  assert.equal(verify,1);assert.equal(settle,0);
  assert.ok(!r.headers.has('PAYMENT-RESPONSE'));
 }
});
