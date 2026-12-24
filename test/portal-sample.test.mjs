import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runDataCheck} from '../src/data-check.mjs';
import {dataExample} from '../src/examples.mjs';
import vm from 'node:vm';
const read = path => readFileSync(new URL('../'+path, import.meta.url),'utf8');
const html=read('portal/index.html');
test('public wallet-free sample is the analyzer result for the displayed CSV',()=>{
  assert.ok(html.includes('id="sample"'));
  assert.ok(html.includes('href="#sample"'));
  assert.ok(html.includes(dataExample.data));
  const actual=runDataCheck(dataExample);
  assert.deepEqual(JSON.parse(read('portal/samples/data-check-report.json')),JSON.parse(JSON.stringify(actual)));
  assert.ok(html.includes(actual.summary.issuesTotal + ' findings'));
  assert.equal(actual.summary.issuesTotal,5);
  assert.match(html,/href="\/samples\/data-check-report\.json"/);
  assert.match(html,/not a customer purchase/);
});
test('explorer points each known report to the matching TermiX listing; unknown routes do not inherit a link',async()=>{
  const known=[...read('README.md').matchAll(/^\| \[([^\]]+)\]\((https:\/\/www\.agent\.family\/x402\/[a-z0-9]+)\)/gm)].map(([,route,link])=>['/v1/'+route,link]);
  assert.equal(known.length,6);
  class El{
    children=[]; classList={add(){},remove(){}};
    append(...els){this.children.push(...els)} setAttribute(){}
    removeAttribute(attr){delete this[attr]} replaceChildren(...els){this.children=els}
    click(){this.onclick()}
  }
  const bySel=new Map();
  function sel(s){if(s==='aside button')return sel('aside').children[0];if(!bySel.has(s))bySel.set(s,new El());return bySel.get(s)}
  const paths=Object.fromEntries([...known,['/v1/future','']].map(([route])=>[route,{post:{summary:route,description:'example',requestBody:{content:{'application/json':{example:{}}}}}}]));
  vm.runInNewContext(read('portal/app.js'),{document:{querySelector:sel,createElement:()=>new El(),createElementNS:()=>new El()},fetch:async url=>({json:async()=>url.endsWith('/openapi.json')?{paths}:{}}),setInterval(){}});
  await new Promise(resolve=>setImmediate(resolve));
  for(const [i,[route,url]] of known.entries()){
    sel('aside').children[i].click();
    assert.equal(sel('#route').textContent,'POST '+route);
    assert.equal(sel('#listing').hidden,false);
    assert.equal(sel('#listing').href,url);
  }
  sel('aside').children.at(-1).click();
  assert.equal(sel('#listing').hidden,true);
  assert.equal(sel('#listing').href,undefined);
});
