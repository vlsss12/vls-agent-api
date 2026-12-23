import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import{createPlan,completePlan}from'../examples/consumer-agent/agent.mjs';
const schema={required:['id','price'],columns:{id:{type:'integer'},price:{type:'number',min:0}},uniqueBy:['id']};
const bad={format:'csv',data:'id,price\n1,\n',schema},good={...bad,data:'id,price\n1,12\n'};
test('completion requires approval of the exact data and rationale; stale approval fails',()=>{
 const plan=createPlan(bad,good,'Fictional reviewer supplied price 12.');assert.equal(plan.state,'AWAITING_USER_APPROVAL');
 assert.throws(()=>completePlan(plan,''),/Approval/);
 assert.throws(()=>completePlan({...plan,reason:'Changed rationale'},plan.approvalDigest),/Approval/);
 assert.throws(()=>completePlan({...plan,proposed:{...good,data:'id,price\n1,13\n'}},plan.approvalDigest),/Approval/);
 const result=completePlan(plan,plan.approvalDigest);assert.equal(result.state,'LOCAL_DELIVERY_READY');assert.equal(result.paymentAuthorized,false);
 for(const f of result.files)assert.equal(result.preflight.files.find(x=>x.path===f.path).sha256,createHash('sha256').update(f.content).digest('hex'));
 assert.equal(JSON.parse(result.files[0].content).data,bad.data);
});
test('cannot weaken schema to clean data or deliver a still-failing proposal',()=>{
 assert.throws(()=>createPlan(bad,{...good,schema:{}}),/Schema/);
 const plan=createPlan(bad,bad);assert.throws(()=>completePlan(plan,plan.approvalDigest),/still fails/);
});
test('credential candidate blocks export of raw delivery files',()=>{
 const plan=createPlan(good,good,'Fictional credential candidate: AKIA'+'QWERTYUIOPASDFGH');
 const result=completePlan(plan,plan.approvalDigest);assert.equal(result.state,'DELIVERY_BLOCKED');assert.deepEqual(result.files,[]);assert.ok(result.preflight.summary.errors>0);
});
