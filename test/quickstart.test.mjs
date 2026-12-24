import test from 'node:test';
import assert from 'node:assert/strict';
import {cp,mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

test('standalone preview accepts pinned terms only and never sends payment', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'vls-preview-'));
  await cp(new URL('../examples/customer-quickstart/',import.meta.url),dir,{recursive:true});
  const script=pathToFileURL(join(dir,'quote-preview.mjs'));
  let timeout=600;
  const mock=t.mock.method(globalThis,'fetch',async (url,opts)=>{
    assert.equal(opts.redirect,'error');
    assert.equal(new Headers(opts.headers).has('payment-signature'),false);
    const quote={x402Version:2,resource:{url},accepts:[{
      scheme:'exact',network:'eip155:56',asset:'0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
      amount:'10000000000000000',payTo:'0x7069aa6072db19e7b932eae49c7e7c61c68acf74',
      extra:{assetTransferMethod:'permit2'},maxTimeoutSeconds:timeout
    }]};
    return new Response(null,{status:402,headers:{'payment-required':Buffer.from(JSON.stringify(quote)).toString('base64')}});
  });
  await assert.rejects(import(script+'?changed'),/timeout/);
  assert.equal(mock.mock.callCount(),1);
  timeout=120;
  await import(script+'?valid');
  assert.equal(mock.mock.callCount(),3);
  const record=JSON.parse(await readFile(join(dir,'quote-evidence.json'),'utf8'));
  assert.ok(record.results.every(x=>x.paymentAuthorized===false));
});
