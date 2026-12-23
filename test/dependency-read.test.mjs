import test from 'node:test';import assert from 'node:assert/strict';
import{createAllowanceCheck,retryRead}from'../src/dependency-read.mjs';
const available={status:'available',exhausted:false};const noWait=async()=>{};
test('parallel endpoint probes share one external allowance read',async()=>{
 let calls=0,release;const gate=new Promise(r=>release=r);
 const check=createAllowanceCheck({read:async()=>{calls++;await gate;return available;}});
 const requests=Array.from({length:8},()=>check());release();assert.deepEqual(await Promise.all(requests),Array(8).fill(true));assert.equal(calls,1);
});
test('transient dependency failure retries once and recovers',async()=>{
 let calls=0;const check=createAllowanceCheck({pause:noWait,read:async()=>{if(++calls===1)throw Error('temporary');return available;}});
 assert.equal(await check(),true);assert.equal(calls,2);
});
test('exhausted or unknown allowance stays unavailable and is not cached',async()=>{
 for(const credit of [{status:'available',exhausted:true},{status:'exhausted',exhausted:true},null]){
 let calls=0;const check=createAllowanceCheck({pause:noWait,read:async()=>{calls++;return credit;}});assert.equal(await check(),false);assert.equal(await check(),false);assert.equal(calls,2);
 }
});
test('cached allowance expires; dependency outage never uses stale success',async()=>{
 let now=100,calls=0;const check=createAllowanceCheck({now:()=>now,pause:noWait,read:async()=>{calls++;if(calls>1)throw Error('down');return available;}});
 assert.equal(await check(),true);now=200;assert.equal(await check(),true);assert.equal(calls,1);now=20101;await assert.rejects(check(),/down/);assert.equal(calls,3);await assert.rejects(check(),/down/);assert.equal(calls,5);
});
test('read retries are bounded to two attempts',async()=>{let calls=0;await assert.rejects(retryRead(async()=>{calls++;throw Error('offline');},noWait));assert.equal(calls,2);});
