import {check,replay} from '../src/shiros/apps/web/shirlean/index.mjs';
import {parse} from '../src/shiros/apps/web/shirlean/syntax.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {domainSamples} from '../src/shiros/apps/web/shirlean/domain-code.mjs';
import {domainWitness} from '../src/shiros/apps/web/shirlean/axis-domains.mjs';
import {bracketGraph,bracketRecord,bracketRoute,bracketSource,verifyBrackets} from '../src/shiros/apps/web/shirlean/axis-brackets.mjs';
import {auditExtension} from '../src/shiros/apps/web/shirlean/axis-extension.mjs';
import {verifyPasting} from '../src/shiros/apps/web/shirlean/axis-pasting.mjs';
const example=i=>domainSamples[i][1];
function data(source,key='base'){
  const witness=domainWitness(source,key,true);
  return {graph:bracketGraph(source,witness),witness};
}
function replayBoth(i){
  const src=example(i);
  const {graph}=data(src);
  const r=bracketRecord(src,'base',true,...graph.pair);
  assert.deepEqual(verifyBrackets(JSON.parse(JSON.stringify(r))),r);
  for(const k of [0,1]){
    const doc=bracketSource(r,k);
    const proof=check(doc.source);
    assert.ok(proof.ok,JSON.stringify(proof.issue));
    assert.ok(replay(doc.source,proof.certificate).ok);
    assert.equal(auditExtension(parse(doc.source),'M').count,doc.count);
    assert.equal(2*doc.count,proof.stats.conditions);
  }
  return r;
}
test('SM74.6. Three available bracketings, two skeletons',()=>{
  const {graph:g,witness:w}=data(example(3));
  assert.deepEqual(g.vertices,[1,2,3]);
  assert.deepEqual(g.components,[[1,3],[2]]);
  assert.equal(g.total,1);
  assert.equal(bracketRoute(g,w,1,2).connected,false);
  const r=bracketRecord(example(3),'base',true,1,2);
  assert.throws(()=>bracketSource(r),{code:'separate'});
  assert.equal(replayBoth(3).path.width,1);
});

test('SM74.20. The six-input minimum simultaneous step, both directions',()=>{
  const {graph:g,witness:w}=data(example(8));
  assert.deepEqual([g.vertices.length,g.total,g.maxWidth,g.singles.length,g.components.length],[18,23,2,4,3]);
  const r=replayBoth(8),p=r.path;
  assert.deepEqual(g.pair,[19,22]);
  assert.deepEqual([p.width,p.places,p.rounds,p.rho],[2,2,1,2]);
  assert.deepEqual(p.steps[0].turns.map(t=>t[0]),['l','r']);
  assert.equal(p.certificate.nodes[2][0],'pair');
  assert.equal(bracketRoute(g,w,22,19).width,2);
  assert.equal(bracketRoute(g,w,22,22).width,0);
  const fake=structuredClone(r);fake.path.width=1;
  assert.throws(()=>verifyBrackets(fake),{code:'mismatch'});
  const copy=structuredClone(p.certificate);copy.nodes[1][0]='same';
  assert.throws(()=>verifyPasting(...copy.input,'M',copy));
});
test('SM74.25. The five directed choices after dropping orientations make a pentagon',()=>{
  const {graph:g}=data(example(9));
  assert.equal(g.vertices.length,5);assert.equal(g.total,5);
  assert.ok(g.edges.every(t=>t.length===2));
  assert.equal(g.components.length,1);
  assert.equal(replayBoth(9).path.places,2);
});
test('SM74.26. Width and total costs by an independent all-pairs closure',()=>{
  let tried=0;
  for(let m=2;m<=6;m++)for(let j=0;j<2**(m-1);j++){
    const a=Array.from({length:m-1},(_,i)=>1+((j>>i)&1));
    const src='word = chain(e(2),'+a.map(x=>x+',e(2)').join(',')+')';
    const {graph:g,witness:w}=data(src);
    const count=g.vertices.length;
    if(!count)continue;
    const costs=[];
    for(let q=1;q<=Math.max(1,g.maxWidth);q++){
      const c=g.vertices.map(u=>g.vertices.map(v=>u===v?0:
        Math.min(Infinity,...g.edges[u].filter(e=>e.to===v&&e.width<=q).map(e=>e.width))));
      for(let k=0;k<count;k++)for(let u=0;u<count;u++)for(let v=0;v<count;v++)
        c[u][v]=Math.min(c[u][v],c[u][k]+c[k][v]);
      costs.push(c);
    }
    for(let i=0;i<count;i++)for(let k=i+1;k<count;k++){
      const z=bracketRoute(g,w,g.vertices[i],g.vertices[k]);
      const bound=costs.findIndex(c=>Number.isFinite(c[i][k]));
      assert.equal(z.connected,bound>=0);
      if(z.connected){
        assert.equal(z.width,bound+1);assert.equal(z.places,costs.at(-1)[i][k]);
        assert.equal(z.rho,Math.max(...z.steps.flatMap(t=>t.turns.map(a=>a[2]))));
        assert.ok(z.certificate);
      }
      tried++;
    }
  }
  assert.ok(tried>1300);
});
test('Slots remain whole even when the supplied terms have internal roots',()=>{
  const s='height=2\nE=c(1,e(2),e(2))\nword=chain(E,1,E,1,E)';
  const {graph:g,witness:w}=data(s);
  assert.equal(g.total,1);
  assert.deepEqual(bracketRoute(g,w,0,1).steps[0].turns,[['','back',1]]);
  assert.throws(()=>bracketGraph('A=e(2)',w),{code:'input'});
  assert.throws(()=>bracketRoute(g,w,0,3),{code:'input'});
});
