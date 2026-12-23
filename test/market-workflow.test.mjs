import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildWorkflow} from '../examples/market-research/run.mjs';

test('fictional research preserves source and correction evidence through delivery',()=>{
 const r=buildWorkflow();
 assert.equal(r.networkRequests,0);assert.equal(r.paymentAuthorized,false);assert.equal(r.paidSettlementVerified,false);
 assert.equal(r.before.summary.rows,7);assert.equal(r.after.summary.rows,6);
 assert.deepEqual(r.findings.observations.map(x=>[x.asset,x.changePercent,x.totalSyntheticVolume]),[['ALPHA',20,220],['BETA',-10,420],['GAMMA',5,310]]);
 assert.match(r.files.find(x=>x.path==='original.csv').content,/2026-11-31/);
 assert.equal(r.corrections.find(x=>x.id===3).after,'50');
 assert.ok(r.incomplete.issues.some(x=>x.code==='REQUIRED_FILE_MISSING'&&x.file==='corrections.json'));
 assert.equal(r.complete.files.length,7);
 for(const file of r.files){const expected=createHash('sha256').update(file.content).digest('hex');assert.equal(r.complete.files.find(x=>x.path===file.path).sha256,expected);}
 assert.deepEqual(buildWorkflow(),r);
});
