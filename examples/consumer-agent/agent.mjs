// Independent deterministic consumer workflow. No LLM, wallet or payment signing.
import {readFile,mkdir,writeFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runDataCheck} from '../../src/data-check.mjs';
import {preparePackage,checkPackage} from '../../src/delivery.mjs';
import {requestReport} from '../client.mjs';
const encode=x=>JSON.stringify(x,null,2)+'\n';
const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x!==null&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
export const digest=x=>createHash('sha256').update(canonical(x)).digest('hex');
const clone=x=>JSON.parse(JSON.stringify(x));
const keys=(value,allowed)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>allowed.includes(k));
const policy=x=>({format:x.format,schema:x.schema??{},options:x.options??{}});
export function createPlan(original,proposed=original,reason='No data changes requested.'){
 const before=runDataCheck(original),preview=runDataCheck(proposed);
 if(digest(policy(original))!==digest(policy(proposed)))throw new Error('Corrections may change data only. Schema, format and options must stay the same.');
 if(typeof reason!=='string'||!reason.trim()||reason.length>2000)throw new Error('Provide a short correction rationale (1–2000 characters).');
 const changed=digest(original)!==digest(proposed);
 const payload={version:1,original:clone(original),proposed:clone(proposed),reason:reason.trim()};
 return{...payload,approvalDigest:digest(payload),changed,before,preview,state:'AWAITING_USER_APPROVAL',networkRequests:0,paymentAuthorized:false};
}
export function completePlan(plan,approval){
 if(!keys(plan,['version','original','proposed','reason','approvalDigest','changed','before','preview','state','networkRequests','paymentAuthorized'])||plan.version!==1)throw new Error('Unsupported plan.');
 const fresh=createPlan(plan.original,plan.proposed,plan.reason);
 if(typeof approval!=='string'||!/^[a-f0-9]{64}$/.test(approval)||approval!==fresh.approvalDigest||plan.approvalDigest!==fresh.approvalDigest)throw new Error('Approval does not match this exact plan. Review the current original, proposal and rationale again.');
 if(fresh.preview.outcome!=='pass')throw new Error('Proposed data still fails the configured checks; no delivery generated.');
 const audit={version:1,approvalDigest:approval,originalDigest:digest(plan.original),approvedDigest:digest(plan.proposed),changed:fresh.changed,rationale:plan.reason,approvalMechanism:'Operator explicitly supplied the exact reviewed plan digest; no cryptographic identity proof.',paidSettlementVerified:false,buyerApproval:false};
 const summary='# Data quality review\n\nLocal checks completed. Original outcome: '+fresh.before.outcome+'. Approved proposal outcome: '+fresh.preview.outcome+'.\n\nOriginal errors: '+fresh.before.summary.errors+'; warnings: '+fresh.before.summary.warnings+'.\nApproved proposal errors: '+fresh.preview.summary.errors+'; warnings: '+fresh.preview.summary.warnings+'.\n\nCorrection rationale: '+plan.reason+'\n\nSchema checks do not establish factual accuracy. This is a local report, not an API purchase, a customer delivery or official TermiX verification. Review original and approved inputs against the approval log.\n';
 const files=[['original-request.json',plan.original],['approved-request.json',plan.proposed],['quality-before.json',fresh.before],['quality-after.json',fresh.preview],['approval-log.json',audit]].map(([path,value])=>({path,content:encode(value)}));files.push({path:'findings.md',content:summary});
 const requirements={version:1,allowExtraFiles:false,files:files.map(f=>({path:f.path,type:f.path.endsWith('.json')?'json':'text',minBytes:20}))};
 const preflight=checkPackage(preparePackage({files,requirements}));
 return{state:preflight.status==='ready'?'LOCAL_DELIVERY_READY':'DELIVERY_BLOCKED',mode:'local',paymentAuthorized:false,paidSettlementVerified:false,marketplaceSubmission:false,requirements,preflight,files:preflight.status==='ready'?files:[]};
}
async function readJson(path,maxBytes=262144){const s=await stat(path);if(!s.isFile()||s.size>maxBytes)throw new Error('Input JSON file exceeds its size limit.');const bytes=await readFile(path);if(bytes.length>maxBytes)throw new Error('Input exceeds its size limit.');return JSON.parse(bytes.toString('utf8'));}
async function freshDirectory(path){const out=resolve(path);await mkdir(out,{recursive:false,mode:0o700});return out;}
async function save(out,name,value){await writeFile(join(out,name),typeof value==='string'?value:encode(value),{flag:'wx',mode:0o600});}
function flags(args,allowed){const out={};while(args.length){const flag=args.shift();if(!allowed.includes(flag)||out[flag]!==undefined||!args.length)throw new Error('Unsupported, duplicate or incomplete option.');out[flag]=args.shift();}return out;}
async function main(){
 const [command,...args]=process.argv.slice(2);
 if(command==='inspect'){
  const f=flags(args,['--input','--corrected','--reason','--out']);if(!f['--input']||!f['--out'])throw new Error('inspect requires --input request.json --out new-review-directory; optional --corrected proposed.json --reason "review rationale".');
  if(f['--corrected']&&!f['--reason'])throw new Error('A correction requires an explicit --reason.');
  const original=await readJson(f['--input']),proposed=f['--corrected']?await readJson(f['--corrected']):original;
  const plan=createPlan(original,proposed,f['--reason']??'No data changes requested.');const out=await freshDirectory(f['--out']);await save(out,'plan.json',plan);await save(out,'quality-before.json',plan.before);await save(out,'quality-preview.json',plan.preview);
  console.log(encode({state:plan.state,original:plan.before.summary,proposed:plan.preview.summary,changed:plan.changed,approvalDigest:plan.approvalDigest,note:'Review plan.json locally, including both input data sets and the rationale. Only then supply this digest to complete. No correction or approval is inferred from the data.'}));return;
 }
 if(command==='complete'){
  const f=flags(args,['--plan','--approve','--out']);if(!f['--plan']||!f['--approve']||!f['--out'])throw new Error('complete requires --plan review/plan.json --approve REVIEWED_DIGEST --out new-delivery-directory.');
  const result=completePlan(await readJson(f['--plan'],1048576),f['--approve']);const out=await freshDirectory(f['--out']);await save(out,'preflight.json',result.preflight);await save(out,'status.json',{...result,files:undefined});for(const file of result.files)await save(out,file.path,file.content);
  console.log(encode({state:result.state,preflight:result.preflight.summary,paymentAuthorized:false,paidSettlementVerified:false}));if(result.state!=='LOCAL_DELIVERY_READY')process.exitCode=2;return;
 }
 if(command==='quote'){
  const [service,...rest]=args;if(rest.length||!['data','delivery'].includes(service))throw new Error('Usage: quote data|delivery (built-in fictional input only).');
  const fixture=JSON.parse(await readFile(new URL(`../fixtures/${service}.json`,import.meta.url),'utf8'));console.log(encode(await requestReport(service,fixture)));return;
 }
 throw new Error('Choose inspect, complete or quote. See examples/consumer-agent/README.md.');
}
if(process.argv[1]===fileURLToPath(import.meta.url))main().catch(()=>{console.error('Operation stopped. Check command options, file sizes, schema, correction rationale, reviewed approval digest and a new output directory. No payment was attempted.');process.exitCode=1;});
