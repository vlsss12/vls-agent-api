import test from'node:test';import assert from'node:assert/strict';import{diagnostic}from'../src/diagnostics.mjs';import{retryRead}from'../src/dependency-read.mjs';
test('diagnostics cannot retain arbitrary error text, inputs or credentials',()=>{
 const result=diagnostic({stage:'secret-input',code:'private-message',status:503,attempt:1,elapsedMs:23.4,requestId:'c4f64887-c851-4cd5-b94a-c0e6d58d5fa9',body:'customer data',authorization:'Bearer private',url:'private/query'});
 assert.deepEqual(result,{event:'vls_diagnostic',stage:'request',code:'DEPENDENCY_READ_FAILED',status:503,attempt:1,elapsedMs:23,requestId:'c4f64887-c851-4cd5-b94a-c0e6d58d5fa9'});
});
test('each failed external read records bounded attempt and upstream status',async()=>{
 const logs=[];await assert.rejects(retryRead(async()=>{const e=Error('not logged');e.upstreamStatus=429;throw e;},async()=>{},x=>logs.push(x)));assert.equal(logs.length,2);assert.deepEqual(logs.map(x=>[x.attempt,x.status]),[[1,429],[2,429]]);
});
test('source diagnostics retain only the allowlisted static route and failure fields',()=>{
 const result=diagnostic({stage:'source-read',code:'SOURCE_UNAVAILABLE',path:'/v1/token',status:503,attempt:1,body:'do not log'});
 assert.deepEqual(result,{event:'vls_diagnostic',stage:'source-read',code:'SOURCE_UNAVAILABLE',path:'/v1/token',status:503,attempt:1});
 assert.equal(diagnostic({path:'/v1/token?address=private'}).path,undefined);
});
