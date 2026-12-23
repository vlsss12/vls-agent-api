// Local example only. No wallet, HTTP, paid calls or marketplace submissions.
import{runDataCheck}from'../../src/data-check.mjs';import{preparePackage,checkPackage}from'../../src/delivery.mjs';
export function customerDemo(){
 const schema={required:['id','price'],columns:{id:{type:'integer'},price:{type:'number',min:0}}};
 const bad=runDataCheck({format:'csv',data:'id,price\n1,\n',schema});
 const good=runDataCheck({format:'csv',data:'id,price\n1,12\n',schema});
 const files=[{path:'report.json',content:JSON.stringify(good)},{path:'findings.md',content:'Fictional reviewer supplied price 12. Configured checks pass; this is not buyer approval or evidence of real market accuracy.'}];
 const requirements={version:1,allowExtraFiles:false,files:[{path:'report.json',type:'json',requiredKeys:['outcome','summary']},{path:'findings.md',type:'text'}]};
 const blocked=checkPackage(preparePackage({files:files.slice(0,1),requirements}));const ready=checkPackage(preparePackage({files,requirements}));
 return{mode:'local-fictional-demo',paymentAuthorized:false,results:[{case:'Missing price',execution:'report completed',outcome:bad.outcome,errors:bad.summary.errors},{case:'Explicit fictional correction',execution:'report completed',outcome:good.outcome,errors:good.summary.errors},{case:'Missing delivery file',execution:'report completed',outcome:blocked.status,errors:blocked.summary.errors},{case:'Complete package',execution:'report completed',outcome:ready.status,errors:ready.summary.errors}],note:'Input fails and package blocked are valid report outcomes. They are different from an unavailable service. No paid customer order is demonstrated.'};
}
console.log(JSON.stringify(customerDemo(),null,2));
