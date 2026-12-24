import {Buffer} from 'node:buffer'
import {createHash,createPrivateKey,sign,timingSafeEqual} from 'node:crypto'
import {FACILITATOR_ORIGIN,NETWORK} from './config.mjs'

// Integer USD millionths. The budget is a lifetime limit, not a daily window.
export const CAP=10000000, MAX_FEE=5000, FLOOR=100000
const wallet='0x7069aa6072db19e7b932eae49c7e7c61c68acf74'
const hash=value=>createHash('sha256').update(value).digest('hex')
export const enabled=env=>env.MERCHANT_ENABLED==='true'
export function approval(env){
 if(!env.PAYAI_API_KEY_ID||!env.PAYAI_API_KEY_SECRET||env.X402_PAY_TO?.toLowerCase()!==wallet)return null
 return 'prepaid-only-usd10-'+hash(JSON.stringify([NETWORK,wallet,env.PAYAI_API_KEY_ID,CAP]))
}
export function authorized(env){
 const token=approval(env)
 return !!token&&enabled(env)&&env.MERCHANT_OWNER_APPROVAL===token
}
export function owner(request,env){
 const pw=env.MERCHANT_DASHBOARD_PASSWORD
 if(typeof pw!=='string'||pw.length<32||new URL(request.url).protocol!=='https:')return false
 const expected='Basic '+Buffer.from('owner:'+pw).toString('base64')
 return timingSafeEqual(Buffer.from(hash(request.headers.get('authorization')||'')),Buffer.from(hash(expected)))
}
function bearer(env){
 const kid=env.PAYAI_API_KEY_ID
 const encode=v=>Buffer.from(JSON.stringify(v)).toString('base64url')
 const iat=Math.floor(Date.now()/1000)
 const input=encode({alg:'EdDSA',typ:'JWT',kid})+'.'+encode({sub:kid,iss:'payai-merchant',iat,exp:iat+120,jti:crypto.randomUUID()})
 const key=createPrivateKey({key:Buffer.from(env.PAYAI_API_KEY_SECRET.replace(/^payai_sk_/,''),'base64'),format:'der',type:'pkcs8'})
 if(key.asymmetricKeyType!=='ed25519'||!kid)throw Error('KEY_INVALID')
 return 'Bearer '+input+'.'+sign(null,Buffer.from(input),key).toString('base64url')
}
async function read(url,env=null){
 const headers=new Headers({Accept:'application/json','Cache-Control':'no-cache'})
 if(env)headers.set('Authorization',bearer(env))
 const r=await fetch(url,{headers,redirect:'manual',signal:AbortSignal.timeout(5000)})
 if(r.status!==200)throw Error('READ_FAILED')
 return r.json()
}
function units(value,digits){
 const raw=String(value)
 if(!/^(0|[1-9]\d{0,8})(\.\d+)?$/.test(raw))throw Error('BAD_UNITS')
 const [x,f='']=raw.split('.')
 if(/[1-9]/.test(f.slice(digits)))throw Error('BAD_PRECISION')
 return Number(x+f.slice(0,digits).padEnd(digits,'0'))
}
export async function balance(env){
 if(!approval(env))throw Error('NO_ACCOUNT')
 const data=await read('https://merchant.payai.network/api/v1/account',env)
 // Reject undocumented units and ambiguous representations. Never return the raw account.
 const a=data.account??data
 if(a.wallet?.toLowerCase()!==wallet||a.postpaid===true||a.autoTopUp===true||
 (a.billingMode!=null&&a.billingMode!=='prepaid'))throw Error('UNVERIFIED')
 const amounts=[a.creditBalance,a.balanceCredits,a.credits?.balance,typeof a.credits==='object'?undefined:a.credits].filter(v=>v!==undefined)
 if(amounts.length!==1)throw Error('UNVERIFIED')
 return units(amounts[0],3)
}
export async function rate(){
 const p=await read(FACILITATOR_ORIGIN+'/pricing')
 const match=x=>x.network===NETWORK&&x.scheme==='exact'&&x.transferMethod==='permit2'
 const rows=p.rates.filter(match)
 const r=rows[0],now=Date.now()
 if(rows.length!==1||r.published!==true||units(p.creditUsd,6)!==1000||
 !(Math.abs(now-Date.parse(p.asOf))<300000)||!(Date.parse(r.effectiveAt)<=now)||
 !Array.isArray(p.upcoming)||p.upcoming.some(x=>match(x)&&!(Date.parse(x.effectiveAt)>now+180000)))throw Error('STALE_RATE')
 const fee=units(r.usd,6)
 if(!fee||fee!==units(r.credits,3))throw Error('BAD_RATE')
 return fee
}
async function free(env){
 const url=new URL('/free-credits',FACILITATOR_ORIGIN)
 url.searchParams.set('network',NETWORK);url.searchParams.set('payTo',env.X402_PAY_TO)
 const x=await read(url)
 if(x.network!==NETWORK||x.payTo?.toLowerCase()!==env.X402_PAY_TO.toLowerCase()||!['available','low','exhausted'].includes(x.status)||x.exhausted!==(x.status==='exhausted'))throw Error()
 return x.status
}
// Only these two fixed endpoints can receive the merchant JWT. No redirects or retries.
export async function paymentPost(env,action,proof,terms){
 if(!['verify','settle'].includes(action)||!authorized(env))throw Error('LOCKED')
 const r=await fetch(FACILITATOR_ORIGIN+'/'+action,{method:'POST',headers:{Authorization:bearer(env),'content-type':'application/json'},body:JSON.stringify({x402Version:2,paymentPayload:proof,paymentRequirements:terms}),redirect:'manual',signal:AbortSignal.timeout(30000)})
 const x=await r.json()
 if(r.status!==200||x.errorReason||x.error||x.pending||(x.status&&!['success','settled','verified'].includes(x.status))){
 if(action==='settle')return {success:false,transaction:x.transaction}
 throw Error('UNCONFIRMED')
 }
 if(x.payer?.toLowerCase()!==proof.payload.permit2Authorization.from.toLowerCase())throw Error('PAYER')
 return action==='verify'?{isValid:x.isValid===true,payer:x.payer}:{success:x.success===true,transaction:x.transaction,network:x.network,payer:x.payer}
}
export const confirmed=x=>x?.success===true&&x.network===NETWORK&&/^0x[0-9a-fA-F]{64}$/.test(x.transaction??'')&&!x.errorReason&&!x.error&&!x.pending&& !['pending','settlement_pending'].includes(x.status)

export async function ledger(env,op,body={}){
 const ns=env.PAYMENT_GUARD
 const res=await ns.get(ns.idFromName('merchant-lifetime-v1')).fetch('https://internal/merchant/'+op,{method:'POST',body:JSON.stringify(body)})
 if(res.status!==200)throw Error('LEDGER')
 return res.json()
}
export function eligible(book,credit,fee){
 return !book.pending&&Number.isSafeInteger(credit)&&Number.isSafeInteger(fee)&&fee>0&&fee<=MAX_FEE&&credit>=FLOOR+MAX_FEE&&credit<=CAP-book.used&&book.used+MAX_FEE<=CAP&&
 (book.remaining===undefined||credit===book.remaining)
}
// Global single-flight hold. Storage transactions contain no external side effects.
export async function mutate(storage,op,x){
 return storage.transaction(async tx=>{
 const b=await tx.get('book')??{used:0,count:0}
 if(op==='status'){
 const open=await tx.list({prefix:'review:',limit:20})
 return {...b,reviews:Array.from(open.values(),(v)=>({id:v.id,at:v.at,tx:v.tx}))}
 }
 // Only a Cloudflare operator can attest reconciliation. Never submit another payment.
 if(op==='reviewed'){
 const item=await tx.get('review:'+x.id)
 if(!item||Date.now()-item.at<600000||await tx.get(item.lock)!==x.id)return {ok:false}
 if(item.merchant){
 if(!b.pending||b.pending.id!==x.id||!Number.isSafeInteger(x.credit)||x.credit<0||x.credit>b.pending.before)return {ok:false}
 const debit=b.pending.before-x.credit
 if(debit>MAX_FEE||b.used+debit>CAP)return {ok:false}
 b.used+=debit;b.remaining=x.credit;if(debit)b.count++
 delete b.pending
 await tx.put('book',b)
 }
 await tx.delete(item.lock);await tx.delete('review:'+x.id)
 await tx.put('closed:'+x.id,Date.now())
 return {ok:true}
 }
 const lock='active:'+x.payer
 if(op==='free'||op==='reserve'){
 if(await tx.get(lock))return {ok:false}
 if(op==='free'){
 await tx.put('review:'+x.id,{id:x.id,at:Date.now(),lock,merchant:false})
 await tx.put(lock,x.id);return {ok:true}
 }
 }
 if(op==='freeFinish'||op==='finish'){
 if(await tx.get(lock)!==x.id)return {ok:false}
 if(op==='freeFinish'){
 if(x.confirmed){await tx.delete(lock);await tx.delete('review:'+x.id)}
 else if(/^0x[0-9a-fA-F]{64}$/.test(x.tx??'')){
 const item=await tx.get('review:'+x.id);item.tx=x.tx;await tx.put('review:'+x.id,item)
 }
 return {ok:true}
 }
 }
 if(op==='reserve'){
 if(!eligible(b,x.credit,x.fee)||await tx.get('nonce:'+x.key))return {ok:false}
 await tx.put(lock,x.id)
 await tx.put('review:'+x.id,{id:x.id,at:Date.now(),lock,merchant:true})
 b.pending={id:x.id,before:x.credit,fee:x.fee,at:Date.now()}
 await tx.put('nonce:'+x.key,true)
 }else if(op==='finish'){
 if(!b.pending||b.pending.id!==x.id)return {ok:false}
 if(/^0x[a-fA-F0-9]{64}$/.test(x.tx??''))b.pending.tx=x.tx
 if(x.confirmed===true&&b.pending.tx&&x.after===b.pending.before-b.pending.fee){
 b.used+=b.pending.fee;b.remaining=x.after;b.count++;await tx.delete(lock);await tx.delete('review:'+x.id);delete b.pending
 }
 }else if(op==='observe'){
 const day=new Date().toISOString().slice(0,10)
 const history=b.history??[]
 const previous=history.at(-1)
 if(x.fee&&previous&&previous.fee!==x.fee)console.warn('merchant:rate_changed')
 if(x.fee)b.history=[...history.filter(h=>h.day!==day),{day,fee:x.fee}].slice(-31)
 b.checkedAt=Date.now()
 }else throw Error('UNSUPPORTED')
 await tx.put('book',b)
 return {ok:true,blocked:!!b.pending}
 })
}
export async function monitor(env,scheduled=false){
 const [credit,fee,allowance]=await Promise.all([approval(env)?balance(env).catch(()=>null):null,rate().catch(()=>null),free(env).catch(()=>'unknown')])
 if(scheduled){
 if(/^[0-9a-f-]{36}$/.test(env.RECONCILED_REQUEST_ID??''))await ledger(env,'reviewed',{id:env.RECONCILED_REQUEST_ID,credit})
 await ledger(env,'observe',{fee})
 }
 const book=await ledger(env,'status'),alerts=[]
 if(allowance!=='available')alerts.push('free_'+allowance)
 if(!fee||fee>MAX_FEE)alerts.push('fee_unavailable_or_high')
 if(credit===null&&(approval(env)||enabled(env)))alerts.push('account_unverified')
 if(credit!==null&&credit<=200000)alerts.push('low_merchant_credit')
 if(book.pending||book.reviews.some(v=>Date.now()-v.at>60000))alerts.push('reconciliation_required')
 if(credit!==null&&!eligible(book,credit,fee))alerts.push('settlement_blocked')
 if(enabled(env)&&!authorized(env))alerts.push('authorization_missing')
 if(scheduled&&alerts.length)console.warn('merchant:alert '+alerts.join(','))
 return {credit,fee,allowance,book,alerts,ready:authorized(env)&&eligible(book,credit,fee),approvalCode:credit!==null&&eligible(book,credit,fee)?approval(env):null}
}

export async function checkMerchant(env){
 if(!authorized(env))throw Error('LOCKED')
 const [credit,fee,book]=await Promise.all([balance(env),rate(),ledger(env,'status')])
 if(!eligible(book,credit,fee))throw Error('UNAVAILABLE')
 return {credit,fee}
}

// Only locally determined, bounded reasons. Never pass an upstream error or a
// payer identifier back to a caller or the structured diagnostic.
export class SettlementStartError extends Error {
 constructor(reason){super(reason);this.reason=reason}
}
export async function start(env,proof,id){
 const merchant=enabled(env)
 const p=proof.payload.permit2Authorization
 const payer=hash(p.from.toLowerCase())
 const key=hash(payer+':'+BigInt(p.nonce))
 let budget={}
 if(merchant){
  try{budget=await checkMerchant(env)}
  catch{throw new SettlementStartError('MERCHANT_CHECK_UNAVAILABLE')}
 }
 const op=merchant?'reserve':'free'
 let result
 try{result=await ledger(env,op,{...budget,payer,id,key})}
 catch{throw new SettlementStartError('SETTLEMENT_LEDGER_UNAVAILABLE')}
 if(result?.ok===false)throw new SettlementStartError(merchant?'MERCHANT_GUARD_BLOCKED':'PAYER_RECONCILIATION_REQUIRED')
 if(result?.ok!==true)throw new SettlementStartError('SETTLEMENT_LEDGER_UNAVAILABLE')
 return {payer,id,merchant}
}
export async function finish(env,attempt,result){
 const ok=confirmed(result)
 const after=attempt.merchant&&ok?await balance(env).catch(()=>null):null
 return ledger(env,attempt.merchant?'finish':'freeFinish',{...attempt,confirmed:ok,tx:result?.transaction,after})
}

export function registerDashboard(app,env){
 app.get('/owner/credits',async c=>{
 if(new URL(c.req.url).origin!==env.PUBLIC_ORIGIN||!env.MERCHANT_DASHBOARD_PASSWORD||env.MERCHANT_DASHBOARD_PASSWORD.length<32)return c.body(null,404)
 if(!owner(c.req.raw,env)){
 c.header('WWW-Authenticate','Basic realm="VLS owner", charset="UTF-8"')
 return c.body(null,401)
 }
 c.header('Cache-Control','private, no-store')
 c.header('X-Robots-Tag','noindex, nofollow')
 const {credit,fee,allowance,book,alerts,ready,approvalCode}=await monitor(env)
 const money=x=>x===null?'Unavailable':'$'+(x/1000000).toFixed(6)
 const date=x=>x?new Date(x).toISOString():'Awaiting first scheduled check'
 const rows=[
 ['Merchant switch',enabled(env)?'On':'Off'],['Merchant checks',ready?'Ready':'Locked'],['Public allowance',allowance],
 ['Account balance',credit===null?'Unverified':(credit/1000)+' credits'],['BNB · Permit2 fee',money(fee)],
 ['Confirmed fee spend',money(book.used)],['Budget after holds',money(CAP-book.used-(book.pending?MAX_FEE:0))],
 ['Confirmed merchant debits',book.count],['Last scheduled check',date(book.checkedAt)],
 ['Alerts',alerts.join(' · ')||'None'],['Pending reference',book.pending?.id??'None'],['Pending since',book.pending?date(book.pending.at):'—'],['Transaction',book.pending?.tx??'—'],
 ...book.reviews.map(v=>['Open request',v.id+' · '+date(v.at)+' · '+(v.tx??'No hash')]),
 ['Owner approval code',approvalCode??'Locked']]
 const escape=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
 const table=r=>'<dl>'+r.map(([k,v])=>'<dt>'+escape(k)+'</dt><dd>'+escape(v)+'</dd>').join('')+'</dl>'
 return c.html('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>VLS · Merchant</title><style>body{background:#091417;color:#e2f1ed;font:16px/1.55 system-ui;margin:5vh auto;width:min(92%,760px)}dl{display:grid;grid-template-columns:42% 58%}dt,dd{margin:0;padding:12px 4px;border-bottom:1px solid #254042;overflow-wrap:anywhere}dd{color:#a3efc3}small{color:#aac1bd}</style><small>VLS / OWNER ONLY / BNB CHAIN</small><h1>Merchant credits</h1><p>Lifetime ceiling $10 · minimum reserve 100 credits · no automatic purchases</p>'+table(rows)+'<h2>Daily fee history · UTC</h2>'+table((book.history??[]).map(h=>[h.day,money(h.fee)]).reverse())+'<small>Read only. No balance or settlement data is sent to the public portal.</small></html>')
 })
}
