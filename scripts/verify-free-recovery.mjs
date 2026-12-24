// Test-only fault injection inside the local Worker. All outbound I/O and
// settlement are intercepted; no real signatures, funds, wallets or calls.
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import assert from 'node:assert/strict';
import {encodePaymentSignatureHeader,decodePaymentResponseHeader} from '@x402/core/http';
import {dataExample} from '../src/examples.mjs';

const origin='https://quality.example.com', payTo='0x'+'1'.repeat(40);
const payerA='0x'+'2'.repeat(40),payerB='0x'+'3'.repeat(40),payerC='0x'+'4'.repeat(40);
const tx='0x'+'a'.repeat(64);
const bundled=await build({stdin:{contents:`
 import worker,{PaymentGuard as RealGuard} from './src/worker.mjs';
 export default worker;
 // Simulate DO unavailable before the first freeFinish transaction.
 // Everything else uses the original Worker/SQLite Durable Object.
 export class PaymentGuard extends RealGuard {
  failedOnce=false;
  async fetch(request){
   if(!this.failedOnce&&new URL(request.url).pathname==='/merchant/freeFinish'){
    this.failedOnce=true;return new Response(null,{status:500});
   }
   return super.fetch(request);
  }
 }
 `,resolveDir:process.cwd(),sourcefile:'test-only-free-finish-fault.mjs'},bundle:true,platform:'browser',format:'esm',external:['node:*'],write:false,logLevel:'silent'});
const calls={verify:0,settle:0};
const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:bundled.outputFiles[0].text,compatibilityDate:'2026-11-27',compatibilityFlags:['nodejs_compat'],durableObjects:{PAYMENT_GUARD:{className:'PaymentGuard',useSQLite:true}},bindings:{PAYMENTS_ENABLED:'true',PUBLIC_ORIGIN:origin,X402_PAY_TO:payTo,FACILITATOR_MODE:'payai-free',MERCHANT_ENABLED:'false'},outboundService:async request=>{
 const u=new URL(request.url);assert.equal(u.origin,'https://facilitator.payai.network','All outbound I/O must terminate at a mock');
 if(u.pathname==='/supported')return Response.json({kinds:[{network:'eip155:56',x402Version:2,scheme:'exact'}],extensions:[],signers:{}});
 if(u.pathname==='/free-credits')return Response.json({status:'available',exhausted:false});
 const {paymentPayload}=await request.json();const payer=paymentPayload.payload.permit2Authorization.from;
 if(u.pathname==='/verify'){calls.verify++;return Response.json({isValid:true,payer})}
 assert.equal(u.pathname,'/settle');calls.settle++;
 if(payer===payerC)return Response.json({success:false,errorReason:'settlement_pending',network:'eip155:56',payer},{status:202});
 return Response.json({success:true,transaction:tx,network:'eip155:56',payer});
}}));
const url=origin+'/v1/data-check';
async function proofFor(payer,nonce){
 const r=await mf.dispatchFetch(url,{method:'POST'});assert.equal(r.status,402);
 const c=await r.json();
 return {x402Version:2,resource:c.resource,accepted:c.accepts[0],payload:{signature:'0x'+'b'.repeat(130),permit2Authorization:{from:payer,nonce,deadline:String(Math.floor(Date.now()/1000)+120)}}};
}
const request=proof=>mf.dispatchFetch(url,{method:'POST',headers:{'Content-Type':'application/json','PAYMENT-SIGNATURE':encodePaymentSignatureHeader(proof)},body:JSON.stringify(dataExample)});
async function paused(payer,nonce){
 const before=calls.settle,r=await request(await proofFor(payer,nonce));assert.equal(r.status,503);assert.equal((await r.json()).error.code,'SETTLEMENT_PAUSED');assert.ok(!r.headers.has('PAYMENT-RESPONSE'));assert.equal(calls.settle,before);
}
try{
 const firstProof=await proofFor(payerA,'501');
 const first=await request(firstProof);
 assert.equal(first.status,200,await first.clone().text());
 assert.equal((await first.json()).summary.rows,3);
 const receipt=decodePaymentResponseHeader(first.headers.get('PAYMENT-RESPONSE'));
 assert.equal(receipt.success,true);assert.equal(receipt.transaction,tx);
 assert.equal(calls.settle,1);
 const sameProof=await request(firstProof);assert.equal(sameProof.status,409);assert.equal(calls.settle,1);
 await paused(payerA,'502');
 const fresh=await request(await proofFor(payerB,'503'));assert.equal(fresh.status,200);assert.equal(calls.settle,2);
 const uncertain=await request(await proofFor(payerC,'504'));assert.equal(uncertain.status,502,await uncertain.clone().text());assert.ok(!uncertain.headers.has('PAYMENT-RESPONSE'));assert.equal(calls.settle,3);
 await paused(payerC,'505');
 console.log('workerd + SQLite free-mode fault injection passed: confirmed result/receipt survive finish outage; exact replay and new same-payer authorization blocked; another payer succeeds; pending hold persists. Three mock settlements, zero real payments.');
}finally{await mf.dispose()}

export const freeRecovery={passed:['confirmed mock receipt survives recording outage',
 'same-authorization replay and new same-payer authorization blocked after recording outage',
 'fresh synthetic payer succeeds independently',
 'ambiguous settlement persists as a payer hold'],
 mockSettlements:calls.settle};
