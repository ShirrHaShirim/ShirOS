import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {check,replay,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';
import {commonCandidateDrafts,gradedCommonCandidateDrafts} from '../src/shiros/apps/web/shirlean/common-candidate-drafts.mjs';
import {lazyCommonCandidateDrafts} from '../src/shiros/apps/web/shirlean/lazy-common-drafts.mjs';

const samples=lazyCommonCandidateDrafts.map(d=>d.source),whole=samples[0];
function reject(r,status='invalid'){
  assert.equal(r.ok,false);assert.equal(r.status,status,JSON.stringify(r.issue));
  for(const key of ['certificate','commonCandidate','claim'])assert.equal(key in r,false);
}
function verify(s){
  const r=check(s);
  assert.equal(r.ok,true,JSON.stringify(r.issue));
  const {commonCandidate:c,certificate,stats}=r,p=certificate.answers[0].proof;
  assert.equal(r.status,'proved');assert.equal(r.judgment,'common-candidate');
  assert.equal(c.lazy,true);assert.equal(stats.completeInputs,2);
  assert.match(r.claim,/两份完整输入见证已核验/u);
  assert.equal(p.format,'shirlean/common-candidate/lazy/1');
  assert.equal(p.inputCertificate.rules.length,2);
  assert.ok(p.inputCertificate.rules.every(Boolean));
  assert.deepEqual(c.bindings,p.bindings);
  assert.equal(c.readings.length,stats.heads+stats.mainOnly);
  assert.equal(stats.inputHeads+stats.ruleCalls,c.bindings.rows.length);
  for(const [i,t] of c.inputs.entries()){
    assert.ok(t.complete);assert.ok(t.heads>=1);assert.ok(t.calls>=1);
    const rows=c.bindings.rows.filter(v=>v.input===i);
    for(const stage of ['input','corule']){
      const root=rows.find(v=>v.stage===stage&&v.address==='');
      assert.ok(root);assert.equal(root.rule,stage==='input'?null:'Spin');
      assert.equal(root.params.length,stage==='input'?1:2);
    }
    for(const v of rows)for(const id of [...v.params,v.main,v.candidate,v.left,v.right])
      assert.ok(c.bindings.dag.terms[id]);
  }
  assert.deepEqual(replay(s,JSON.parse(JSON.stringify(certificate))),{...r,mode:'replay'});
  return r;
}

test('无底规则给出完整输入，五个变换各自核验所列输出',()=>{
  const names=['common','keepLeft','keepRight','transport','compare'];
  for(const [i,s] of samples.slice(0,5).entries()){
    assert.equal(formatSource(s),s);
    const {commonCandidate:c}=verify(s);
    assert.equal(c.operation,names[i]);
    if(i===0){assert.equal(c.readings.length,7);assert.equal(c.depth,2);}
    if(i===4){assert.equal(c.depth,0);assert.equal(c.readings[0].candidate,undefined);}
  }
});

test('空地址、零深度和重复读取，与根调用完整性分别核验',()=>{
  const query=tail=>whole.replace('cut 2',tail);
  const z=verify(query('cut 0')).commonCandidate;
  assert.deepEqual(z.readings.map(v=>Object.keys(v).sort()),[['address','main']]);
  assert.equal(z.readings[0].address,'');
  assert.deepEqual(z.bindings.rows.map(v=>v.address),['','','','']);
  assert.deepEqual(verify(query('mains [root]')).commonCandidate.readings,z.readings);
  const heads=verify(query('heads [root, L, L]')).commonCandidate.readings;
  assert.deepEqual(heads.map(v=>v.address),['','L','L']);assert.deepEqual(heads[1],heads[2]);
  reject(check(query('heads []')));
  reject(check(query('heads ['+'L'.repeat(129)+']')),'limit');
  const s=query('cut 0');
  reject(check(s.slice(0,s.indexOf('witness Right'))),'insufficient');
  reject(check(s.replace('Spin(identity(w), identity(v))','Spin(identity(w))')));
  reject(check(s.replace('assume compose(x, z) == A','')));
});

test('同余的实参仍按规则逐次代入，输入输出各有项号',()=>{
  const r=verify(whole.replace('cut 2','heads [LR, RL]'));
  const {rows,dag}=r.commonCandidate.bindings;
  const later=rows.filter(v=>v.stage==='corule'&&v.address.length===1);
  assert.ok(later.length);
  for(const v of later)for(const i of v.params){
    assert.equal(dag.terms[i][0],'I');
    assert.deepEqual(dag.terms[dag.terms[i][1]],['name','A']);
  }
});

test('回放拒绝更换原文、证明模式、规则、地址、实参、输入或输出项表',()=>{
  const certificate=verify(whole).certificate;
  for(const change of [
    p=>p.format='shirlean/common-candidate/1',p=>p.format='shirlean/common-candidate/graded/lazy/1',
    p=>delete p.bindings,p=>p.bindings.rows.pop(),p=>p.bindings.rows.reverse(),
    p=>p.bindings.rows[0].extra=1,p=>p.bindings.rows[0].input=1,p=>p.bindings.rows[0].address='R',
    p=>p.bindings.rows[0].rule='Other',p=>p.bindings.rows[0].params[0]++,p=>p.bindings.rows[0].main++,
    p=>p.bindings.rows[0].candidate++,p=>p.bindings.rows[0].left++,p=>p.bindings.rows[0].right++,
    p=>p.bindings.dag.terms.pop(),p=>p.bindings.dag.roots.reverse(),p=>p.bindings.dag.symbols.push([]),
    p=>p.inputCertificate.rules[0]=null,p=>p.inputCertificate.rules.pop(),p=>p.inputCertificate.extra=1,
    p=>p.inputCertificate.ground=null,p=>p.output.readings[0].candidate++,p=>p.seedCertificate=null
  ]){
    const c=structuredClone(certificate);change(c.answers[0].proof);
    assert.notDeepEqual(c,certificate);reject(replay(whole,c));
  }
  reject(replay(whole+'\n',certificate));
  const wrong=structuredClone(certificate);wrong.answers[0].source+='\n';reject(replay(whole,wrong));
  const s=whole.replace('cut 2','cut 0'),c=structuredClone(certificate);
  c.source=c.answers[0].source=s;reject(replay(s,c));
});

test('旧有限输入证书不接受新字段，分层与无底旧读数保留',()=>{
  for(const d of [commonCandidateDrafts[0],gradedCommonCandidateDrafts[0]]){
    const r=check(d.source);assert.equal(r.ok,true);assert.equal('lazy'in r.commonCandidate,false);
    const p=r.certificate.answers[0].proof;
    assert.equal('bindings'in p,false);assert.equal(replay(d.source,r.certificate).ok,true);
    p.bindings={};reject(replay(d.source,r.certificate));
  }
});

test('独立回放完整输入见证不加载输入生成、共用候选构造或记录求解器',()=>{
  const base=new URL('../src/shiros/apps/web/shirlean/',import.meta.url).href;
  const code=[
    'import {registerHooks}from"node:module";import{readFileSync}from"node:fs";',
    'const base='+JSON.stringify(base)+';',
    'const stop=new Set("index ground-check search arrow-search tree-search program-check record-index record-check common-candidate-check common-candidate-build common-produce lazy-common-build lazy-common-produce lazy-admission-build corule-build".split(" ").map(k=>k+".mjs"));',
    'registerHooks({load(u,c,n){if(stop.has(u.split("/").at(-1)))throw Error("blocked "+u);return n(u,c)}});',
    'const {replay}=await import(base+"replay.mjs"),{formatSource}=await import(base+"printing.mjs");',
    'for(const [s,c] of JSON.parse(readFileSync(0,"utf8"))){if(!replay(s,c).ok||!formatSource(s))throw Error("replay");c.answers[0].proof.bindings.rows[0].main++;if(replay(s,c).ok)throw Error("dimensions");}',
    'await import(base+"common-produce.mjs").then(()=>{throw Error("hook missing")},e=>{if(!e.message.startsWith("blocked "))throw e});'
  ].join('\n');
  const r=spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',
    input:JSON.stringify(lazyCommonCandidateDrafts.map(({source:s})=>[s,check(s).certificate]))});
  assert.equal(r.status,0,r.stderr);
});

test('分层指定见证与原规则的输入证书分别核对，级号和层号分列',()=>{
  const s=samples[6],r=check(s);
  assert.equal(r.ok,true,JSON.stringify(r.issue));
  const {commonCandidate:c,certificate}=r;
  assert.equal(c.graded,true);assert.equal(c.lazy,true);
  assert.equal(c.rootDimension,1);assert.equal(r.stats.ruleCalls,0);
  assert.equal(certificate.answers[0].proof.format,'shirlean/common-candidate/graded/lazy/1');
  assert.deepEqual(certificate.answers[0].proof.inputCertificate.rules,[null,null]);
  assert.deepEqual(c.inputs.map(i=>i.kind),['omegaH','omegaJ']);
  assert.deepEqual(c.readings.map(v=>c.dag.dims[v.main]),[1,3]);
  assert.ok(c.admissions.length);
  const seed=certificate.answers[0].proof.seedCertificate;
  assert.equal(seed.format,'shirlean/common-candidate/lazy-graded-admission/1');
  assert.equal(seed.trace.length,seed.admissions.length);
  assert.ok(seed.blocks.length>1);
  assert.deepEqual(replay(s,structuredClone(certificate)),{...r,mode:'replay'});
  for(const alter of [
    p=>p.format='shirlean/common-candidate/lazy/1',
    p=>p.inputCertificate.rules[0]={},
    p=>p.bindings.dag.dims[0]++,
    p=>p.bindings.dag.symbols[0][2]++,
    p=>p.output.dag.dims[0]++,
    p=>p.seedCertificate.format='shirlean/common-candidate/1',
    p=>p.seedCertificate.trace.pop(),p=>p.seedCertificate.trace[0][1]++,
    p=>p.seedCertificate.trace.at(-1)[5].pop(),p=>p.seedCertificate.blocks.pop(),
    p=>p.seedCertificate.blocks.reverse(),p=>p.seedCertificate.blocks[0].fake=true,
    p=>p.seedCertificate.admissions[0].level++
  ]){
    const bad=structuredClone(certificate);alter(bad.answers[0].proof);reject(replay(s,bad));
  }
  reject(check(s.replace('omegaH(x, x, x)','omegaH(x, x, A)')));
});

test('生产变换按实际读取列出内外调用，未访问分支的方向也须核验',()=>{
  const s=samples[5],r=check(s);
  assert.equal(r.ok,true,JSON.stringify(r.issue));
  const {bindings,producers}=r.commonCandidate;
  assert.equal(producers.length,2);
  assert.ok(bindings.rows.some(v=>v.rule==='G'&&v.stage==='input'));
  assert.ok(bindings.rows.some(v=>v.rule==='Spin'&&v.stage==='corule'));
  assert.deepEqual(replay(s,structuredClone(r.certificate)),{...r,mode:'replay'});
  const q=s.replace('heads [RL, LR]','cut 0');
  assert.ok(check(q).ok);
  reject(check(q.replace('left = F(left(w))','left = F(flip(left(w)))')));
  const c=structuredClone(r.certificate);
  c.answers[0].proof.bindings.rows.find(v=>v.rule==='G').rule='F';
  reject(replay(s,c));
});
