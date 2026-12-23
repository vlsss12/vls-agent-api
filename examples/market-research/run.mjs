// Fictional research workflow. Local analyzers only: no network, wallet or paid calls.
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runDataCheck} from '../../src/data-check.mjs';
import {preparePackage,checkPackage} from '../../src/delivery.mjs';
import {parseCsv} from '../../vendor/data-check/analyze.mjs';

const schema={required:['id','date','asset','close','volume'],columns:{id:{type:'integer'},date:{type:'date'},asset:{type:'string',enum:['ALPHA','BETA','GAMMA']},close:{type:'number',min:0.000001},volume:{type:'integer',min:0}},uniqueBy:['date','asset'],allowExtraColumns:false};
const original='id,date,asset,close,volume\n1,2026-11-31,ALPHA,10,100\n2,2026-11-27,ALPHA,12,120\n3,2026-11-26,BETA,,200\n4,2026-11-27,BETA,45,220\n5,2026-11-26,GAMMA,20,150\n6,2026-11-27,GAMMA,21,160\n6,2026-11-27,GAMMA,21,160\n';
// Authored fixture corrections, not inferred prices or automatic data cleaning.
const corrected='id,date,asset,close,volume\n1,2026-11-26,ALPHA,10,100\n2,2026-11-27,ALPHA,12,120\n3,2026-11-26,BETA,50,200\n4,2026-11-27,BETA,45,220\n5,2026-11-26,GAMMA,20,150\n6,2026-11-27,GAMMA,21,160\n';
const corrections=[{operation:'replace',id:1,field:'date',before:'2026-11-31',after:'2026-11-26',basis:'Explicit fictional fixture decision, not a recovered source date.'},{operation:'replace',id:3,field:'close',before:'',after:'50',basis:'Explicit fictional fixture value, not a market quote or estimated price.'},{operation:'remove_exact_duplicate',id:6,sourceLine:8,basis:'Remove only the repeated synthetic row; retain the first occurrence.'}];
const json=x=>JSON.stringify(x,null,2)+'\n';
export function buildWorkflow(){
 const before=runDataCheck({format:'csv',data:original,schema});
 const after=runDataCheck({format:'csv',data:corrected,schema});
 if(before.outcome!=='fail'||after.outcome!=='pass')throw new Error('Unexpected fixture quality results.');
 const rows=parseCsv(corrected).rows;
 const assets=['ALPHA','BETA','GAMMA'].map(asset=>{const series=rows.filter(r=>r.asset===asset).sort((a,b)=>a.date.localeCompare(b.date));const start=Number(series[0].close),end=Number(series[1].close);return{asset,startDate:series[0].date,endDate:series[1].date,startClose:start,endClose:end,changePercent:Number(((end/start-1)*100).toFixed(2)),totalSyntheticVolume:series.reduce((sum,r)=>sum+Number(r.volume),0)};});
 const findings={reportVersion:'1.0',input:'fictional',source:'Authored synthetic fixtures; no live market feed',validation:{before:before.summary,after:after.summary},observations:assets,methodology:'Two-date close change = (end/start - 1) * 100. Volume is a simple sum of fictional units, not trading value.',limitations:['Passing schema checks does not establish source accuracy or financial usefulness.','No investment recommendation, forecast, external market validation, paid settlement or buyer approval.']};
 const summary='# Fictional market research sample\n\nThe ALPHA, BETA and GAMMA names, prices and volumes are invented. They are not live assets or market observations.\n\n'+assets.map(a=>`- ${a.asset}: ${a.startClose} to ${a.endClose}; ${a.changePercent}% change; ${a.totalSyntheticVolume} fictional volume units.`).join('\n')+'\n\nCalculated only after explicit fixture corrections and a passing schema check. These calculations are descriptive arithmetic, not investment advice or a forecast. Schema validity does not prove truth.\n';
 const files=[{path:'original.csv',content:original},{path:'corrected.csv',content:corrected},{path:'quality-before.json',content:json(before)},{path:'quality-after.json',content:json(after)},{path:'corrections.json',content:json(corrections)},{path:'research.json',content:json(findings)},{path:'summary.md',content:summary}];
 const requirements={version:1,allowExtraFiles:false,files:files.map(f=>({path:f.path,type:f.path.endsWith('.json')?'json':'text',minBytes:20,...(f.path==='research.json'?{requiredKeys:['reportVersion','input','validation','observations','methodology','limitations']}: {})}))};
 const incomplete=checkPackage(preparePackage({requirements,files:files.filter(f=>f.path!=='corrections.json')}));
 const complete=checkPackage(preparePackage({requirements,files}));
 if(incomplete.status!=='blocked'||complete.status!=='ready')throw new Error('Unexpected delivery fixture results.');
 return{mode:'local-fictional-demo',networkRequests:0,paymentAuthorized:false,paidSettlementVerified:false,marketplaceSubmission:false,before,after,corrections,findings,requirements,files,incomplete,complete};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);if(args.length!==2||args[0]!=='--out'||!args[1])throw new Error('Usage: node examples/market-research/run.mjs --out ./new-output-directory');
 const out=resolve(args[1]);await mkdir(out,{recursive:false}); // Never overwrite an existing delivery.
 const result=buildWorkflow();
 for(const f of result.files)await writeFile(join(out,f.path),f.content,{flag:'wx'});
 for(const [name,value]of Object.entries({'requirements.json':result.requirements,'delivery-incomplete.json':result.incomplete,'delivery-complete.json':result.complete,'workflow.json':result}))await writeFile(join(out,name),json(value),{flag:'wx'});
 console.log(json({mode:result.mode,paymentAuthorized:false,stages:{before:result.before.outcome,after:result.after.outcome,incomplete:result.incomplete.status,complete:result.complete.status},files:result.complete.summary.files,observations:result.findings.observations}));
}
