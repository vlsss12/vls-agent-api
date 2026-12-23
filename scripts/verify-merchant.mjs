// workerd exercise with volatile keys. Every outbound request terminates here.
import {build} from 'esbuild'
import {Miniflare,convertV4MiniflareOptions} from 'miniflare'
import {generateKeyPairSync,randomUUID,verify} from 'node:crypto'
import assert from 'node:assert/strict'
import {encodePaymentSignatureHeader} from '@x402/core/http'
import {approval} from '../src/merchant.mjs'
import {dataExample} from '../src/examples.mjs'
const origin='https://quality.example.com'
const key=generateKeyPairSync('ed25519')
const env={PAYMENTS_ENABLED:'true',PUBLIC_ORIGIN:origin,X402_PAY_TO:'0x7069aa6072db19e7b932eae49c7e7c61c68acf74',FACILITATOR_MODE:'payai-free',MERCHANT_DASHBOARD_PASSWORD:randomUUID(),PAYAI_API_KEY_ID:randomUUID(),PAYAI_API_KEY_SECRET:key.privateKey.export({format:'der',type:'pkcs8'}).toString('base64'),MERCHANT_ENABLED:'true'}
env.MERCHANT_OWNER_APPROVAL=approval(env)
const bundle=await build({entryPoints:['src/worker.mjs'],bundle:true,platform:'browser',format:'esm',external:['node:*'],write:false})
let credits=500000,settles=0,fail=false,accountCode=200
const auth=request=>{
 const [h,p,s]=(request.headers.get('authorization')??'').slice(7).split('.')
 assert.ok(verify(null,Buffer.from(h+'.'+p),key.publicKey,Buffer.from(s,'base64url')))
}
const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-11-27',compatibilityFlags:['nodejs_compat'],durableObjects:{PAYMENT_GUARD:{className:'PaymentGuard',useSQLite:true}},bindings:env,outboundService:async request=>{
 const {origin:host,pathname}=new URL(request.url)
 if(host==='https://merchant.payai.network'&&pathname==='/api/v1/account'){
 auth(request);return Response.json({wallet:env.X402_PAY_TO,creditBalance:credits/1000},{status:accountCode})
 }
 assert.equal(host,'https://facilitator.payai.network')
 const network='eip155:56'
 if(pathname==='/supported')return Response.json({kinds:[{network,x402Version:2,scheme:'exact'}],extensions:[],signers:{}})
 if(pathname==='/pricing')return Response.json({creditUsd:'0.001',asOf:new Date().toISOString(),upcoming:[],rates:[{network,scheme:'exact',transferMethod:'permit2',published:true,usd:'0.00269',credits:'2.69',effectiveAt:new Date(Date.now()-1000).toISOString()}]})
 if(pathname==='/free-credits')return Response.json({payTo:env.X402_PAY_TO,network,status:'available',exhausted:false})
 auth(request)
 const {paymentPayload,paymentRequirements}=await request.json()
 assert.equal(paymentRequirements.network,network)
 const payer=paymentPayload.payload.permit2Authorization.from
 if(pathname==='/verify')return Response.json({isValid:true,payer})
 assert.equal(pathname,'/settle')
 settles++
 if(fail)return Response.json({success:false,errorReason:'settlement_pending',transaction:'0x'+'a'.repeat(64),network,payer},{status:202})
 credits-=2690
 return Response.json({success:true,transaction:'0x'+'b'.repeat(64),network,payer})
}}))
const post=(headers={})=>mf.dispatchFetch(origin+'/v1/data-check',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(dataExample)})
try{
 accountCode=401;assert.equal((await post()).status,503)
 accountCode=200;credits=100000;assert.equal((await post()).status,503)
 credits=500000
 const response=await post()
 assert.equal(response.status,402,await response.clone().text())
 const c=await response.json()
 function signed(i){
 const proof={x402Version:2,resource:c.resource,accepted:c.accepts[0],payload:{signature:'0x'+'c'.repeat(130),permit2Authorization:{from:'0x'+String(i).padStart(40,'0'),nonce:String(i),deadline:String(Math.floor(Date.now()/1000)+110)}}}
 return post({'PAYMENT-SIGNATURE':encodePaymentSignatureHeader(proof)})
 }
 const results=await Promise.all([signed(1),signed(1)])
 assert.ok(results.some(r=>r.status===200))
 assert.equal(settles,1)
 assert.equal((await signed(1)).status,409)
 fail=true
 assert.equal((await signed(2)).status,502)
 assert.equal((await signed(3)).status,503)
 assert.equal(settles,2)
 const dashboard=await mf.dispatchFetch(origin+'/owner/credits',{headers:{Authorization:'Basic '+Buffer.from('owner:'+env.MERCHANT_DASHBOARD_PASSWORD).toString('base64')}})
 assert.equal(dashboard.status,200)
 const html=await dashboard.text()
 assert.match(html,/reconciliation_required/);assert.match(html,/\$0\.002690/);assert.match(html,/0xaaaaaaaa/)
 console.log('workerd + SQLite merchant simulation passed: bad key, low credit, signed JWT, concurrency, replay, confirmed debit, pending freeze and dashboard. No network payments.')
}finally{await mf.dispose()}
