import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {check,replay,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';
import {finiteExpDrafts} from '../src/shiros/apps/web/shirlean/finite-exp-drafts.mjs';
import {orbitPresentationDrafts} from '../src/shiros/apps/web/shirlean/orbit-presentation-drafts.mjs';
import {imageText} from '../src/shiros/apps/web/shirlean/finite-exp-report.mjs';

const samples=finiteExpDrafts.map(d=>d.source);
function statement(body='') {
  return 'basicRepresentatives Y\npresentation Y {\n'+body+'}\n';
}
function failure(r,code,line) {
  assert.equal(r.ok,false);
  assert.equal(r.status,code==='limit'?'limit':'invalid');
  assert.equal(r.issue.code,code);
  if(line!==undefined)assert.equal(r.issue.line,line);
  assert.ok(!('certificate'in r)&&!('answer'in r));
}

test('有序有限呈示判定第 2 项。检查、格式化和原文回放保留两种结论',()=>{
  const outcomes=[['refuted',4,2,2],['proved',6,6,0],['proved',4,4,0],['refuted',4,1,3]];
  assert.equal(samples.length,outcomes.length);
  samples.forEach((s,i)=>{
    const r=check(s),{certificate:c,stats:t}=r;
    assert.ok(r.ok,JSON.stringify(r.issue));
    assert.deepEqual([r.status,t.vertices,t.merges,t.nonzeroClasses],outcomes[i]);
    assert.equal(c.answers[0].syntax,'shirlean.finite-exp-source/1');
    assert.equal(c.answers[0].proof.format,'shirlean.finite-exp/2');
    assert.equal(r.judgment,'finite-exp');
    assert.match(r.basis[0].result,/第 2 项/u);
    assert.equal(formatSource(s),s);
    assert.deepEqual(replay(s,JSON.parse(JSON.stringify(c))),{...r,mode:'replay'});
  });
  const first=check(samples[0]).finiteExp.proof;
  assert.deepEqual(first.merges.map(x=>x[2]),['H','face']);
  assert.equal(imageText(first.witness.dag,first.witness.images[0]),'identity(K(e))');
  assert.ok(check(samples[1]).finiteExp.proof.merges.some(x=>x[2]==='clash'));
  assert.ok(check(samples[2]).finiteExp.proof.merges.some(x=>x[2]==='cycle'));
  const d=check(samples[3]).finiteExp;
  assert.notEqual(d.proof.groups[d.graph.J[0][1]],d.proof.groups[d.graph.J[1][1]]);
  assert.deepEqual(d.proof.witness.images,[1,1]);
});

test('空表与孤立顶点。非零类也能在实际代换中取基本值',()=>{
  const e=check(statement());
  assert.equal(e.status,'proved');
  assert.equal(e.finiteExp.graph.size,0);
  assert.deepEqual(e.finiteExp.proof,{kind:'eliminated',merges:[]});
  assert.deepEqual(replay(statement(),e.certificate),{...e,mode:'replay'});
  const r=check(statement('name x, y\n'));
  assert.deepEqual(r.finiteExp.proof.active,[1,1]);
  assert.deepEqual(r.finiteExp.proof.witness.images,[1,0]);
  const named=check(statement('name e\n').replaceAll(' Y',' E_0'));
  assert.match(named.claim,/单名源呈示 E_0 到给定靶呈示「E_0」/u);
  const dag=[['e'],['K',0]];
  for(let i=1;i<=80;i++)dag.push([1,i,i]);
  assert.equal(imageText(dag,81),'项 #81');
});

test('中文说明、声明前缀和多行位置。资源耗尽与非法呈示均无判定',()=>{
  const body='name a // 名字\nassume s(a) == t(a) -- 接合\nlet b = compose(\n a, a\n)\nassume b == a\n';
  const s='# 先检验声明\n'+statement(body),r=check(s);
  assert.equal(r.status,'proved');
  assert.equal(r.rows.find(x=>x.kind==='presentationLet').last,8);
  assert.equal(r.stats.conditions,2);
  assert.match(formatSource(s),/接合/u);
  assert.deepEqual(check(formatSource(s)).finiteExp.proof,r.finiteExp.proof);
  failure(check(statement('name a\nlet z = compose(a,a)\nassume s(a) == t(a)\n')),'presentation',4);
  failure(check(statement('name a\nroot a\n')),'syntax',4);
  failure(check(statement('name a, a\n')),'syntax',3);
  failure(check(statement('name a\nlet z = compose(a,a,axis=8193)\n')),'limit',4);
  const old=orbitPresentationDrafts[0].source;
  assert.equal(check(old).judgment,'orbit-presentation');
  assert.equal(check(statement().replace('basicRepresentatives','orbitPresentation replace')).ok,false);
  failure(replay(s,check(old).certificate),'certificate');
});

test('核对总证书、原文、声明次序、记录、零类、闭路与一级代换',()=>{
  const s=samples[0],c=check(s).certificate;
  failure(replay(s.replace('提升','恒等提升'),c),'certificate');
  for(const mutate of [
    x=>x.extra=0,x=>x.answers.push(x.answers[0]),x=>x.source+=' ',
    x=>x.answers[0].syntax='shirlean.finite-exp-source/0',x=>x.answers[0].kind='orbit-presentation',
    x=>x.answers[0].source+=' ',x=>x.answers[0].proof.question.names[0]='X',
    x=>x.answers[0].proof.graph.B[0][1]++,x=>x.answers[0].proof.proof.groups[0]++,
    x=>x.answers[0].proof.proof.merges.reverse(),x=>x.answers[0].proof.proof.witness.images[0]=0,
    x=>x.answers[0].proof.proof.witness.dag[2][1]=0,
  ]) {
    const bad=structuredClone(c);mutate(bad);failure(replay(s,bad),'certificate');
  }
  for(const t of [samples[1],samples[2]]){
    const d=check(t).certificate;d.answers[0].proof.proof.merges.pop();failure(replay(t,d),'certificate');
  }
  const broken=statement('name a\nlet unused = compose(a,a)\n');
  const wrong=structuredClone(c);wrong.source=wrong.answers[0].source=broken;
  failure(replay(broken,wrong),'presentation',4);
});

test('独立回放有限代表判据的证书时禁止加载生成器和搜索器',()=>{
  const base=new URL('../src/shiros/apps/web/shirlean/',import.meta.url).href;
  const code=[
    'import {registerHooks}from"node:module";import{readFileSync}from"node:fs";',
    'const base='+JSON.stringify(base)+';',
    'const stop=new Set("index ground-check search arrow-search tree-search program-check record-index record-check orbit-presentation finite-exp-check finite-exp-source-check finite-exp-search finite-exp-graph".split(" ").map(k=>k+".mjs"));',
    'registerHooks({load(u,c,n){if(stop.has(u.split("/").at(-1)))throw Error("blocked "+u);return n(u,c)}});',
    'const {replay}=await import(base+"replay.mjs"),{formatSource}=await import(base+"printing.mjs");',
    'for(const [s,c] of JSON.parse(readFileSync(0,"utf8"))){if(!replay(s,c).ok||!formatSource(s))throw Error("replay");c.answers[0].proof.proof.merges.pop();if(replay(s,c).ok)throw Error("accepted");}',
    'await import(base+"finite-exp-search.mjs").then(()=>{throw Error("hook missing")},e=>{if(!e.message.startsWith("blocked "))throw e});'
  ].join('\n');
  const r=spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',
    input:JSON.stringify(samples.map(s=>[s,check(s).certificate]))});
  assert.equal(r.status,0,r.stderr);
});
