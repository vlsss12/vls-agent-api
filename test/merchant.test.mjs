import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,verify,randomUUID} from 'node:crypto'
import {approval,authorized,eligible,mutate,rate,balance,monitor,paymentPost,CAP,MAX_FEE,FLOOR} from '../src/merchant.mjs'
import {createAllowanceCheck} from '../src/dependency-read.mjs'
import {createApp} from '../src/app.mjs'
import {NETWORK} from '../src/config.mjs'

const payee='0x7069aa6072db19e7b932eae49c7e7c61c68acf74'
function fixture(){
 const {publicKey,privateKey}=generateKeyPairSync('ed25519')
 const env={PUBLIC_ORIGIN:'https://example.org',X402_PAY_TO:payee,PAYAI_API_KEY_ID:randomUUID(),PAYAI_API_KEY_SECRET:privateKey.export({format:'der',type:'pkcs8'}).toString('base64'),MERCHANT_ENABLED:'true'}
 env.MERCHANT_OWNER_APPROVAL=approval(env)
 return {env,publicKey}
}
function store(initial={}){
 const values=new Map(Object.entries(initial))
 let done=Promise.resolve()
 const tx={get:async k=>structuredClone(values.get(k)),put:async(k,v)=>values.set(k,structuredClone(v)),delete:async k=>values.delete(k),list:async({prefix})=>new Map([...values].filter(([k])=>k.startsWith(prefix)))}
 return {values, transaction:cb=>done=done.then(()=>cb(tx))}
}
const row={network:NETWORK,scheme:'exact',transferMethod:'permit2',published:true,credits:'2.69',usd:'0.00269',effectiveAt:new Date(Date.now()-60000).toISOString()}
const pricing=()=>({rates:[row],creditUsd:'0.001',asOf:new Date().toISOString(),upcoming:[]})
const entry=()=>({id:randomUUID(),payer:randomUUID(),key:randomUUID(),fee:2690,credit:CAP})
const tx='0x'+'f'.repeat(64)
test('two gates, bound to VLS receiver and unique merchant key',()=>{
 const {env}=fixture()
 assert.ok(authorized(env))
 for(const x of [{MERCHANT_ENABLED:'false'},{MERCHANT_OWNER_APPROVAL:''},{PAYAI_API_KEY_ID:randomUUID()},{X402_PAY_TO:'0x0'},{PAYAI_API_KEY_SECRET:''}])assert.equal(authorized({...env,...x}),false)
})
test('merchant account uses short lived Ed25519 JWT with unique jti and no redirects',async t=>{
 const {env,publicKey}=fixture(),ids=new Set()
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
 assert.equal(url,'https://merchant.payai.network/api/v1/account')
 assert.equal(opts.redirect,'manual')
 const [h,p,s]=opts.headers.get('Authorization').slice(7).split('.')
 assert.ok(verify(null,Buffer.from(h+'.'+p),publicKey,Buffer.from(s,'base64url')))
 const claims=JSON.parse(Buffer.from(p,'base64url').toString())
 assert.equal(claims.exp-claims.iat,120);assert.equal(claims.iss,'payai-merchant');ids.add(claims.jti)
 return Response.json({wallet:payee,creditBalance:'450.75'})
 })
 assert.equal(await balance(env),450750);await balance(env);assert.equal(ids.size,2)
})
test('deny invalid credentials, portal restrictions, wrong owner, unknown units and postpaid',async t=>{
 const {env}=fixture();let response
 t.mock.method(globalThis,'fetch',async()=>response)
 for(const status of [401,409,429,503]){
 response=Response.json({}, {status});await assert.rejects(balance(env))
 }
 for(const changes of [{wallet:'wrong'},{credits:undefined},{credits:-10},{postpaid:true},{autoTopUp:true},{creditBalance:300}]){
 response=Response.json({wallet:payee,credits:1000,...changes});await assert.rejects(balance(env))
 }
})
test('no anonymous settlement when free balance is low, exhausted or missing',async()=>{
 for(const status of ['low','exhausted','unknown'])assert.equal(await createAllowanceCheck({read:async()=>({status,exhausted:false})})(),false)
})
test('hard budget, floor, balance drift and fee ceilings fail closed',()=>{
 assert.equal(CAP,10000000)
 for(const [used,credit,fee] of [[0,0,2690],[0,FLOOR+MAX_FEE-1,2690],[0,CAP+1,2690],[CAP-1,200000,1],[0,500000,5001],[0,null,1],[0,CAP,0],[0,NaN,2690]])assert.equal(eligible({used},credit,fee),false)
 assert.equal(eligible({used:1,remaining:500000},500001,2690),false)
 assert.ok(eligible({used:CAP-FLOOR-MAX_FEE},FLOOR+MAX_FEE,MAX_FEE))
})
test('32 concurrent reservations around final safe debit admit one and retain nonce after rollback',async()=>{
 const credit=FLOOR+MAX_FEE,db=store({book:{used:CAP-credit,count:0}})
 const a=Array.from({length:32},()=>({...entry(),credit,fee:MAX_FEE}))
 const replies=await Promise.all(a.map(x=>mutate(db,'reserve',x)))
 assert.equal(replies.filter(x=>x.ok).length,1)
 const winner=a[replies.findIndex(x=>x.ok)]
 await mutate(db,'finish',{...winner,confirmed:true,after:FLOOR,tx})
 assert.equal((await mutate(db,'status',{})).used,CAP-FLOOR)
 assert.equal((await mutate(db,'reserve',{...entry(),credit:FLOOR})).ok,false)
 assert.equal((await mutate(db,'free',entry())).ok,true)
 assert.equal((await mutate(db,'reserve',winner)).ok,false)
})
test('pending, crash and uncertain credit debit survive rollback and block new signatures',async()=>{
 const x=entry(),db=store()
 await mutate(db,'reserve',x)
 await mutate(db,'finish',{...x,tx,after:CAP,confirmed:true})
 assert.equal((await mutate(db,'reserve',entry())).ok,false)
 assert.equal((await mutate(db,'free',{...entry(),payer:x.payer})).ok,false)
 assert.equal((await mutate(db,'reviewed',{id:x.id,credit:CAP})).ok,false)
 db.values.get('review:'+x.id).at-=700000
 assert.equal((await mutate(db,'reviewed',{id:x.id,credit:CAP+5})).ok,false)
 assert.equal((await mutate(db,'reviewed',{id:x.id,credit:CAP-x.fee})).ok,true)
 assert.equal((await mutate(db,'reserve',{...x,credit:CAP-x.fee})).ok,false)
 assert.equal((await mutate(db,'reserve',{...entry(),credit:CAP-x.fee})).ok,true)
})
test('no settlement retry on 202, 409, 500, denial, inconsistency or timeout',async t=>{
 const {env}=fixture(),proof={payload:{permit2Authorization:{from:payee}}}
 let count=0,status=200
 t.mock.method(globalThis,'fetch',async(url,o)=>{
 count++;assert.equal(o.redirect,'manual');assert.ok(o.headers.Authorization.startsWith('Bearer '))
 if(!status)throw Error()
 return Response.json({network:NETWORK,success:true,errorReason:'settlement_pending',transaction:tx},{status})
 })
 for(const s of [202,409,500,403,200,0]){
 status=s;const before=count
 const out=await paymentPost(env,'settle',proof,{}).catch(()=>null)
 assert.equal(count,before+1);assert.ok(!out?.success)
 }
})
test('reject stale, inconsistent, duplicate, imminent and absent rates',async t=>{
 let p
 t.mock.method(globalThis,'fetch',async()=>Response.json(p))
 p=pricing();assert.equal(await rate(),2690)
 for(const bad of [{asOf:'invalid'},{asOf:new Date(0).toISOString()},{rates:[]},{rates:[row,row]},{rates:[{...row,credits:1}]},{upcoming:[row]}]){
 p={...pricing(),...bad};await assert.rejects(rate())
 }
})
test('hourly low credit alert, fee history and private dashboard without raw account data',async t=>{
 const {env}=fixture(),db=store()
 env.MERCHANT_DASHBOARD_PASSWORD=randomUUID()
 env.PAYMENT_GUARD={idFromName:x=>x,get:()=>({fetch:async(url,o)=>Response.json(await mutate(db,url.split('/').pop(),JSON.parse(o.body)))})}
 t.mock.method(globalThis,'fetch',async url=>Response.json(String(url).includes('pricing')?pricing():String(url).includes('free-credits')?{network:NETWORK,payTo:payee,status:'low',exhausted:false}:{wallet:payee,credits:98,other:'private details'}))
 const warnings=[];t.mock.method(console,'warn',x=>warnings.push(x))
 const m=await monitor(env,true)
 assert.equal(m.ready,false);assert.ok(warnings[0].includes('low_merchant_credit'));assert.equal(m.book.history.length,1)
 const app=createApp(env),url=env.PUBLIC_ORIGIN+'/owner/credits'
 assert.equal((await app.request(url)).status,401)
 const response=await app.request(url,{headers:{authorization:'Basic '+Buffer.from('owner:'+env.MERCHANT_DASHBOARD_PASSWORD).toString('base64')}})
 assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/)
 const html=await response.text()
 for(const secret of [env.PAYAI_API_KEY_ID,env.PAYAI_API_KEY_SECRET,env.MERCHANT_DASHBOARD_PASSWORD,'private details'])assert.ok(!html.includes(secret)&&!warnings.join('').includes(secret))
 assert.match(html,/98 credits/)
})

test('free settlement start distinguishes a verified hold, ledger outage and malformed replies',async()=>{
 const {start, SettlementStartError}=await import('../src/merchant.mjs');
 const proof={payload:{permit2Authorization:{from:'0x'+'5'.repeat(40),nonce:'42'}}};
 const env=respond=>({MERCHANT_ENABLED:'false', PAYMENT_GUARD:{idFromName:()=>1,get:()=>({fetch:respond})}});
 const cases=[
  [async()=>Response.json({ok:false}),'PAYER_RECONCILIATION_REQUIRED'],
  [async()=>new Response(null,{status:500}),'SETTLEMENT_LEDGER_UNAVAILABLE'],
  [async()=>Response.json({ok:'yes'}),'SETTLEMENT_LEDGER_UNAVAILABLE'],
  [async()=>Response.json(null),'SETTLEMENT_LEDGER_UNAVAILABLE'],
  [async()=>{throw Error('private upstream error')},'SETTLEMENT_LEDGER_UNAVAILABLE'],
 ];
 for(const [respond,reason] of cases)
  await assert.rejects(start(env(respond),proof,'synthetic'), e=>e instanceof SettlementStartError&&e.reason===reason);
 const r=await start(env(async()=>Response.json({ok:true})),proof,'synthetic');
 assert.equal(r.merchant,false);
});
