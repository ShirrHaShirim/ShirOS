import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {check,replay,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';
import {commonCandidateDrafts,gradedCommonCandidateDrafts} from '../src/shiros/apps/web/shirlean/common-candidate-drafts.mjs';

const [whole,left,right,transport,compare]=gradedCommonCandidateDrafts.map(d=>d.source);
const old=commonCandidateDrafts[0].source;
const bare=old.replace('commonCandidate ','commonCandidate graded ').replace('cells()','cells(0)');
function reject(r,status='invalid') {
  assert.equal(r.ok,false);assert.equal(r.status,status,JSON.stringify(r.issue));
  assert.equal('certificate'in r,false);assert.equal('commonCandidate'in r,false);
}
function verified(s) {
  const r=check(s);assert.equal(r.ok,true,JSON.stringify(r.issue));
  assert.equal(r.judgment,'common-candidate');assert.equal(r.status,'proved');
  const a=r.certificate.answers[0],p=a.proof,cc=r.commonCandidate;
  assert.equal(r.certificate.source,s);assert.equal(a.source,s);
  assert.equal(p.format,'shirlean/common-candidate/graded/1');
  assert.equal(p.seedCertificate.format,'shirlean-record/graded/3');
  assert.equal(cc.graded,true);
  assert.equal(cc.rootDimension,cc.sourceDimension+Number(cc.operation==='compare'));
  const {dims,terms,symbols}=cc.dag;
  assert.equal(dims.length,terms.length);
  for(const [i,[kind,a,b,c]] of terms.entries()){
    if(kind==='name')continue;
    if(kind==='K') {
      assert.equal(symbols[a].length,3);
      for(const arg of b)assert.equal(dims[arg],symbols[a][2]);
    } else if(kind==='M') {
      assert.equal(dims[i],dims[b]);assert.equal(dims[i],dims[c]);
      assert.ok(a>0&&a<=dims[i]);
    } else assert.equal(dims[i],dims[a]+(kind==='I'?1:-1));
  }
  for(const v of cc.readings){
    const d=cc.rootDimension+v.address.length;
    assert.equal(dims[v.main],d);
    if(v.address.length===cc.depth)assert.deepEqual(Object.keys(v),['address','main']);
    else {
      assert.equal(dims[v.candidate],d);assert.equal(dims[v.left],d+1);assert.equal(dims[v.right],d+1);
    }
  }
  for(const [i,ad]of cc.admissions.entries()){
    assert.equal(ad.level,p.seedCertificate.admissions[i].level);
    assert.equal(ad.output,p.seedCertificate.grading.symbols[i].output);
    assert.deepEqual(ad.inputs,p.seedCertificate.grading.symbols[i].inputs);
  }
  assert.deepEqual(replay(s,structuredClone(r.certificate)),{...r,mode:'replay'});
  const formatted=formatSource(s);assert.equal(formatSource(formatted),formatted);
  assert.match(formatted,/commonCandidate graded /u);
  assert.deepEqual(check(formatted).commonCandidate,cc);
  return r;
}
test('分层五种操作，截断深度与项的绝对层号各自保留',()=>{
  for(const s of [whole,left,right,transport,compare]){
    const r=verified(s),c=r.commonCandidate;
    assert.equal(c.sourceDimension,1);
    assert.equal(c.rootDimension,s===compare?2:1);
    assert.match(r.claim,/分层演算/u);
    assert.ok(r.claim.includes('第 '+c.rootDimension+' 层'));
  }
  const q=verified(whole).commonCandidate;
  assert.deepEqual(q.readings.map(v=>q.dag.dims[v.main]),[1,2,2,3,3,3,3]);
  assert.ok(q.admissions.some(v=>v.level!==v.output));
  const root=verified(compare).commonCandidate;
  assert.equal(root.depth,0);assert.equal(root.readings.length,1);
});
test('等长主胞和重复头部按原地址核验。树深与起始层号独立变化',()=>{
  const h=verified(whole.replace('cut 2','heads [R, root, R]')).commonCandidate;
  assert.deepEqual(h.readings[0],h.readings[2]);assert.equal(h.dag.dims[h.readings[0].main],2);
  const m=verified(whole.replace('cells(0)','cells(3)').replace('cut 2','mains [LR, RL]')).commonCandidate;
  assert.equal(m.rootDimension,4);
  for(const v of m.readings)assert.equal(m.dag.dims[v.main],6);
  const z=verified(bare.replace('cut 1','cut 0')).commonCandidate;
  assert.deepEqual(z.dag.dims,[1]);assert.deepEqual(z.admissions,[]);
});
test('零层端点的桥、零胞的取面、越轴、循环和缺少后继',()=>{
  verified(bare.replaceAll('arrow(','bridge('));
  const face=check(bare.replace('let x =','let unused = s(A)\nlet x ='));reject(face);assert.equal(face.issue.line,4);
  const axis=check(bare.replace('compose(y, x)','compose(y, x, axis=2)'));reject(axis);assert.equal(axis.issue.line,7);
  reject(check(whole.replace('left=[b], right=[c]','left=[a], right=[c]')));
  reject(check(bare.replace('cut 1','cut 2')),'insufficient');
  reject(check(bare.replace('cells(0)','cells(9007199254740991)')),'limit');
  reject(check(bare.replace('cells(0)','cells()')));
  reject(check(bare.replace('graded ','')));
});

test('按原文选择模式，禁止交换旧证、新证或只篡改局部层号',()=>{
  const u=check(old);assert.ok(u.ok);
  const c=u.certificate,a=c.answers[0].proof;
  assert.equal(a.format,'shirlean/common-candidate/1');
  assert.equal(a.seedCertificate.format,'shirlean-record/bottomless/3');
  assert.equal('dims'in a.output.dag,false);assert.deepEqual(replay(old,c),{...u,mode:'replay'});
  const g=verified(bare).certificate;
  for(const [s,b]of [[old,g],[bare,c],[bare.replace('cells(0)','cells(3)'),g]]) {
    const x=structuredClone(b);x.source=x.answers[0].source=s;reject(replay(s,x));
  }
  const mutations=[
    p=>p.format=a.format,p=>p.inputCertificate=a.inputCertificate,p=>p.seedCertificate=a.seedCertificate,
    p=>delete p.output.dag.dims,p=>p.output.dag.dims[0]++,p=>p.output.dag.symbols[0][2]++,
    p=>p.output.dag.symbols[0].pop(),p=>p.seedCertificate.grading.symbols[0].output++,
    p=>p.seedCertificate.admissions[0].level++,p=>p.seedCertificate.problem.symbols[0].dims[0]++
  ];
  for(const mutate of mutations){const x=structuredClone(g);mutate(x.answers[0].proof);reject(replay(bare,x));}
  const x=structuredClone(c);x.answers[0].proof.output.dag.dims=[];reject(replay(old,x));
});

test('独立回放分层证书不加载输入生成、共用候选构造或记录求解器',()=>{
  const base=new URL('../src/shiros/apps/web/shirlean/',import.meta.url).href;
  const code=[
    'import {registerHooks}from"node:module";import{readFileSync}from"node:fs";',
    'const base='+JSON.stringify(base)+';',
    'const stop=new Set("index ground-check search arrow-search tree-search program-check record-index record-check common-candidate-check common-candidate-build common-produce".split(" ").map(k=>k+".mjs"));',
    'registerHooks({load(u,c,n){if(stop.has(u.split("/").at(-1)))throw Error("blocked "+u);return n(u,c)}});',
    'const {replay}=await import(base+"replay.mjs"),{formatSource}=await import(base+"printing.mjs");',
    'for(const [s,c] of JSON.parse(readFileSync(0,"utf8"))){if(!replay(s,c).ok||!formatSource(s))throw Error("replay");c.answers[0].proof.output.dag.dims[0]++;if(replay(s,c).ok)throw Error("dimensions");}',
    'await import(base+"common-produce.mjs").then(()=>{throw Error("hook missing")},e=>{if(!e.message.startsWith("blocked "))throw e});'
  ].join('\n');
  const r=spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',
    input:JSON.stringify(gradedCommonCandidateDrafts.map(({source:s})=>[s,check(s).certificate]))});
  assert.equal(r.status,0,r.stderr);
});
