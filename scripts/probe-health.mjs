import { PATHS } from '../src/config.mjs';
// Bounded owner diagnostic: public endpoints, unsigned requests only, no user inputs.
import{writeFile}from'node:fs/promises';
const args=process.argv.slice(2);let rounds=3,interval=10000,out;
while(args.length){const f=args.shift(),v=args.shift();if(f==='--rounds')rounds=Number(v);else if(f==='--interval-ms')interval=Number(v);else if(f==='--out')out=v;else throw Error('Unknown option');}
if(!Number.isInteger(rounds)||rounds<1||rounds>12||!Number.isInteger(interval)||interval<5000||interval>30000)throw Error('Use 1–12 rounds, interval 5000–30000 ms.');
const rows=[];for(let round=0;round<rounds;round++){
 const batch=await Promise.all(PATHS.map(async path=>{
 const start=Date.now();try{const r=await fetch('https://vls-agent-quality-api.vls-agent-tools.workers.dev'+path,{method:'POST',headers:{'content-type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(15000)});await r.arrayBuffer();const id=r.headers.get('x-vls-request-id'),code=r.headers.get('x-vls-error-code');return{at:new Date().toISOString(),path,status:r.status,ms:Date.now()-start,requestId:/^[a-f0-9-]{36}$/.test(id??'')?id:null,errorCode:/^[A-Z_]{1,64}$/.test(code??'')?code:null};}catch(e){return{at:new Date().toISOString(),path,status:null,ms:Date.now()-start,error:e.name==='TimeoutError'?'TIMEOUT':'NETWORK_ERROR'};}}));rows.push(...batch);console.log(JSON.stringify({round,...{results:batch}}));if(round+1<rounds)await new Promise(r=>setTimeout(r,interval));
}if(out)await writeFile(out,JSON.stringify({paymentAuthorized:false,rows},null,2),{flag:'wx',mode:0o600});
process.exitCode=rows.some(x=>x.status!==402)?2:0;
