import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { requestReport, inspectQuote } from '../examples/client.mjs';
import { createDemoServer } from '../examples/demo-server.mjs';
import { dataExample, deliveryExample } from '../src/examples.mjs';

const run = promisify(execFile);
const pythonModule = fileURLToPath(new URL('../examples/client.py', import.meta.url));
async function listen(server, fn) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { return await fn(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
}
async function pythonCall(origin, service, input) {
  const code = `import importlib.util,sys,json
s=importlib.util.spec_from_file_location('client',sys.argv[1]); m=importlib.util.module_from_spec(s); s.loader.exec_module(m)
m.LOCAL_ORIGIN=sys.argv[2]
print(json.dumps(m.request_report(sys.argv[3],json.loads(sys.argv[4]),local=True)))`;
  const { stdout } = await run('python3', ['-c', code, pythonModule, origin, service, JSON.stringify(input)], { timeout: 25000 });
  return JSON.parse(stdout);
}
const quote = url => ({ x402Version: 2, resource: { url }, accepts: [{ scheme: 'exact', maxTimeoutSeconds: 120, network: 'eip155:56',
  asset: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', amount: '10000000000000000',
  payTo: '0x7069aA6072db19e7B932eAe49c7E7C61C68aCf74', extra: { assetTransferMethod: 'permit2' } }] });

test('Python and JavaScript return the same real local data findings and ready delivery', async () => {
  await listen(createDemoServer(), async origin => {
    for (const [service, input] of [['data', dataExample], ['delivery', deliveryExample]]) {
      const js = await requestReport(service, input, { local: true, origin });
      const py = await pythonCall(origin, service, input);
      assert.deepEqual(py, js);
      assert.equal(js.paymentAuthorized, false);
      assert.equal(js.paidSettlementVerified, false);
      if (service === 'delivery') assert.equal(js.report.status, 'ready');
      else assert.ok(js.report.summary.errors > 0);
    }
  });
});
test('both clients preserve blocked status and do not expose a synthetic credential or its hash', async () => {
  const secret = 'ghp_' + 'z'.repeat(36);
  const input = { ...deliveryExample, files: [{ path: 'report.json', content: JSON.stringify({ summary: secret, findings: [] }) }] };
  await listen(createDemoServer(), async origin => {
    for (const result of [await requestReport('delivery', input, { local: true, origin }), await pythonCall(origin, 'delivery', input)]) {
      assert.equal(result.report.status, 'blocked'); assert.equal(result.report.files[0].sha256, null);
      assert.ok(!JSON.stringify(result).includes(secret));
    }
  });
});
test('an unpaid 402 is a quote, not a report; neither client authorizes or retries', async () => {
  let calls = 0;
  await listen(http.createServer((req, res) => {
    calls++; assert.equal(req.headers['payment-signature'], undefined); assert.equal(req.headers.authorization, undefined);
    const value = quote(`http://${req.headers.host}${req.url}`);
    res.writeHead(402, { 'PAYMENT-REQUIRED': Buffer.from(JSON.stringify(value)).toString('base64') }); res.end('{}');
  }), async origin => {
    for (const result of [await requestReport('data', dataExample, { local: true, origin }), await pythonCall(origin, 'data', dataExample)]) {
      assert.equal(result.mode, 'unpaid-quote'); assert.equal(result.reportReceived, false);
      assert.equal(result.paymentAuthorized, false); assert.equal(result.terms.price, '0.01 USDC');
    }
  });
  assert.equal(calls, 2);
});
test('both clients reject changed recipient, amount, network, token, resource and transfer method', async () => {
  const url = 'https://vls-agent-quality-api.vls-agent-tools.workers.dev/v1/data-check';
  const cases = [
    x => { x.accepts[0].maxTimeoutSeconds = 600; },
    x => { delete x.accepts[0].maxTimeoutSeconds; },
    x => { x.accepts[0].amount = 10000000000000000; },
    x => { x.accepts[0].payTo = '0x' + '1'.repeat(40); },
    x => { x.accepts[0].amount = '20000000000000000'; },
    x => { x.accepts[0].network = 'eip155:8453'; },
    x => { x.accepts[0].asset = '0x' + '2'.repeat(40); },
    x => { x.resource.url += '?changed=1'; },
    x => { x.accepts[0].extra.assetTransferMethod = 'eip3009'; },
  ];
  for (const change of cases) {
    const value = quote(url); change(value); assert.throws(() => inspectQuote(value, url));
    const code = `import importlib.util,sys,json
s=importlib.util.spec_from_file_location('client',sys.argv[1]); m=importlib.util.module_from_spec(s); s.loader.exec_module(m)
m.inspect_quote(json.loads(sys.argv[2]),sys.argv[3])`;
    await assert.rejects(run('python3', ['-c', code, pythonModule, JSON.stringify(value), url]));
  }
});
test('redirects, malformed quotes and service failures never cause a paid retry', async () => {
  for (const status of [307, 402, 503]) {
    let calls = 0;
    await listen(http.createServer((_req, res) => {
      calls++; res.writeHead(status, { Location: '/elsewhere', 'PAYMENT-REQUIRED': 'invalid' }); res.end('{}');
    }), async origin => {
      await assert.rejects(requestReport('data', dataExample, { local: true, origin }));
      await assert.rejects(pythonCall(origin, 'data', dataExample));
    });
    assert.equal(calls, 2);
  }
});
test('local demo rejects browser-origin requests and payment authorizations', async () => {
  await listen(createDemoServer(), async origin => {
    for (const header of [{ Origin: 'https://example.com' }, { 'PAYMENT-SIGNATURE': 'not-a-real-signature' }]) {
      const result = await fetch(origin + '/v1/data-check', { method: 'POST', headers: { 'Content-Type': 'application/json', ...header }, body: JSON.stringify(dataExample) });
      assert.equal(result.status, 403);
    }
  });
});

test('both clients inspect all six advertised paths without signing', async () => {
  const seen = [];
  await listen(http.createServer((req,res) => {
    seen.push(req.url);
    assert.equal(req.headers['payment-signature'],undefined);
    res.writeHead(402, {'PAYMENT-REQUIRED':Buffer.from(JSON.stringify(
      quote('http://'+req.headers.host+req.url))).toString('base64')});
    res.end('{}');
  }), async origin => {
    for (const service of ['data','delivery','discover','compare','activity','token']) {
      const expected = '/v1/'+service+(['data','delivery'].includes(service)?'-check':'');
      const js = await requestReport(service,{}, {local:true,origin});
      assert.deepEqual(await pythonCall(origin,service,{}),js);
      assert.equal(js.paymentAuthorized,false);
      assert.deepEqual(seen.slice(-2),[expected,expected]);
    }
  });
  assert.equal(seen.length,12);
});

test('offline intelligence demo flags stale thin pools and keeps ambiguous jobs separate', async () => {
  const {stdout}=await run(process.execPath,[
    fileURLToPath(new URL('../examples/decision-demo.mjs', import.meta.url))]);
  const result=JSON.parse(stdout);
  assert.equal(result.poolReview.reserveUSDC,5000);
  assert.equal(result.poolReview.withholdSpotFromDigest,true);
  assert.equal(result.procurementReview.shortlist[0].completedJobs,12);
  assert.equal(result.procurementReview.unassignedJobs,1);
});
