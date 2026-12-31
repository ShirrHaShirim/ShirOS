import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {check,replay,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';
import {orbitPresentationDrafts} from '../src/shiros/apps/web/shirlean/orbit-presentation-drafts.mjs';
import {orbitInputDrafts} from '../src/shiros/apps/web/shirlean/orbit-input-drafts.mjs';

const [replace,min,full,ordinary,member,blocked]=orbitPresentationDrafts.map(d=>d.source);
const toReplace=s=>s.replace('minimum','replace').replace(/^ *root .*\n/mu,'');
const fixed='presentation H {\n name e\n assume identity(e) == e\n assume compose(e, e) == e\n root e\n}\n';
const isolated=fixed.replace('name e','name e, x');
const left=s=>s.replace('presentation H','presentation G');
const query=(a,b)=>'orbitPresentation full G <= H\n'+left(a)+b;
const single=a=>'orbitPresentation minimum H\n'+a;
const example=s=>'orbitPresentation replace G\npresentation G {\n name e\n assume identity(e) == e\n name x\n '+s+'\n}\n';

function run(source,answer) {
  const r=check(source);
  assert.ok(r.ok,JSON.stringify(r.issue));
  assert.equal(r.judgment,'orbit-presentation');
  assert.equal(r.answer,answer);
  assert.equal(r.status,answer===undefined?'blocked':answer==='yes'?'proved':'refuted');
  assert.equal(r.rows[0].state,r.status);
  assert.equal(r.certificate.source,source);
  const [a]=r.certificate.answers;
  assert.equal(a.kind,r.judgment);assert.equal(a.syntax,'shirlean.orbit-presentation-source/1');
  assert.equal(a.source,source);assert.equal(a.proof.format,'shirlean.orbit-presentation/1');
  assert.deepEqual(replay(source,structuredClone(r.certificate)),{...r,mode:'replay'});
  const pretty=formatSource(source);
  assert.equal(formatSource(pretty),pretty);assert.equal(check(pretty).status,r.status);
  if(answer===undefined){
    assert.equal(Object.hasOwn(r,'answer'),false);assert.equal(Object.hasOwn(r,'orbit'),false);
    assert.equal(a.proof.input,null);assert.equal(r.presentation.compiled,null);
    assert.equal(r.summary,'完整替换不成立，指定根项未判定。');
    assert.doesNotMatch(r.rows[0].note,/空族|谱族为空|不包含|不强制|不属于|最小根轴号/u);
  }
  return r;
}
function reject(r) {
  assert.equal(r.ok,false);
  for(const key of ['answer','certificate','orbit','presentation'])assert.equal(Object.hasOwn(r,key),false);
}

test('完整替换只用名字和条件。表外名字由唯一的记录产生',()=>{
  const r=run(replace,'yes'),a=r.presentation.replacements.A;
  assert.deepEqual(a.W,[0]);assert.deepEqual(a.vertices,[0,1]);
  assert.deepEqual(a.proof,{kind:'replace',order:[1]});
  assert.deepEqual(a.table.terms,[['name',0],['compose',1,0,0]]);
  assert.equal(r.stats.conditions,2);assert.equal(r.basis[0].conditions.length,2);
  assert.equal(r.certificate.answers[0].proof.input,null);assert.equal('orbit'in r,false);
  const alias=replace.replace('    name x\n    assume x == compose(e, e)','    let x = compose(e, e)');
  const b=run(alias,'yes').presentation.replacements.A;
  assert.equal(b.stats.vertices,1);assert.equal(b.stats.records,1);
  assert.equal(run(replace.replace('replace','minimum').replace('}','    root x\n}'),'no').orbit.summary.A.fullEmpty,true);
});

test('四种失败证据只否定完整替换。单点自环也要检出',()=>{
  for(const [source,kind,phrase] of [[toReplace(blocked),'inflow','输出在提升圈上'],
    [toReplace(single(isolated)),'missing','没有产生记录'],
    [example('assume x == compose(e, e)\n name u\n assume u == compose(x, e)\n assume u == compose(e, x)'),'multiple','同一个圈外顶点'],
    [example('assume s(x) == e\n assume t(x) == e\n assume compose(x, e) == x'),'cycle','经 1 条边']]){
    const r=run(source,'no');
    assert.equal(r.presentation.replacements.A.proof.kind,kind);assert.ok(r.rows[0].note.includes(phrase));
    assert.match(r.claim,/完整替换不成立/u);
    assert.equal(r.presentation.replacements.A.table,null);
    assert.equal('orbit'in r,false);
  }
});

test('完整替换失败保留证据。指定根项未判定，即使常值谱已存在',()=>{
  assert.equal(run(single(fixed),'yes').orbit.summary.A.minimum,'1');
  for(const source of [blocked,single(isolated),query(isolated,fixed),query(fixed,isolated),
    query(isolated,isolated),query(isolated,fixed).replace('full','ordinary'),
    member.replace('name x','name x, unused')])run(source);
  const r=run(query(fixed,isolated));
  assert.equal(r.presentation.replacements.A.proof.kind,'replace');
  assert.equal(r.presentation.replacements.B.proof.kind,'missing');
  assert.equal(r.presentation.extraction,null);assert.match(r.rows[0].note,/呈示 H 的圈外顶点/u);
});

test('完整替换后按代表项代换，再独立核验提取记录和周期证书',()=>{
  for(const [s,answer] of [[min,'yes'],[full,'no'],[ordinary,'yes'],[member,'yes'],
    [member.replace('prefix [3]','prefix [2]'),'no']]){
    const r=run(s,answer);
    const input=r.certificate.answers[0].proof.input;
    assert.deepEqual(input.question,r.presentation.compiled);assert.deepEqual(input.extraction,r.presentation.extraction);
    assert.deepEqual(input.orbit.question,r.orbit.question);
    assert.equal(input.orbit.answer,answer);
  }
  const r=run(min,'yes');
  assert.equal(r.orbit.question.A.rank,2);assert.match(r.claim,/最小根轴号为 3/u);
  assert.equal(r.stats.conditions,3);
});

test('声明引入次序、未用别名、根项和双方的形成先于受阻判断',()=>{
  const bad=fixed.replace(' name e',' name e\n let square = compose(e, e)');
  const r=check(single(bad));reject(r);
  assert.equal(r.status,'invalid');assert.equal(r.issue.line,4);assert.equal(r.issue.column,15);
  for(const s of [query(isolated,bad),query(isolated,isolated.replace('root e','root compose(x, e)')),
    single(fixed).replace(' assume identity(e) == e\n',''),replace.replace('}',' root e\n}'),
    min.replace('    root identity(x)\n',''),single(fixed).replace('name e','name e, e')]){
    const r=check(s);reject(r);assert.equal(r.status,'invalid');
  }
  const limited=check(min.replace('axis=2','axis=8193'));reject(limited);assert.equal(limited.status,'limit');
});

test('回放绑定原文、声明次序、预算、替换记录、未判定状态和根项证书',()=>{
  for(const s of [min,replace,blocked,query(fixed,isolated)]){
    const c=check(s).certificate;
    reject(replay('# note\n'+s,c));
    for(const alter of [x=>x.format='',x=>x.source+=' ',x=>x.extra=true,x=>x.answers.push(x.answers[0]),
      x=>x.answers[0].syntax='',x=>x.answers[0].kind='orbit-input',x=>x.answers[0].source+=' ',
      x=>x.answers[0].proof.work++,x=>x.answers[0].proof.question.A.declarations.reverse(),
      x=>x.answers[0].proof.answer='no',x=>x.answers[0].proof.replacements.A.E.pop(),
      x=>x.answers[0].proof.replacements.A.P.pop(),x=>x.answers[0].proof.replacements.A.W.pop(),
      x=>x.answers[0].proof.replacements.A.proof={kind:'missing',vertex:0},
      x=>x.answers[0].proof.input=x.answers[0].proof.input===null?check(min).certificate.answers[0].proof.input:null]){
      const n=structuredClone(c);alter(n);reject(replay(s,n));
    }
    let seen=0;
    const g=structuredClone(c);Object.defineProperty(g,'answers',{get(){seen++;return c.answers}});
    reject(replay(s,g));assert.equal(seen,0);
    const cyc=structuredClone(c);cyc.answers[0].proof=cyc;reject(replay(s,cyc));
  }
  const n=check(min).certificate;
  n.answers[0].proof.input.extraction.A.trace.at(-1)[1]++;reject(replay(min,n));
  const t=check(min).certificate,d=min.replace('root identity(x)','root x');
  t.source=t.answers[0].source=d;reject(replay(d,t));
});

test('保留原有限表入口和普通函数名，禁止跨问题回放',()=>{
  const s=orbitInputDrafts[0].source,r=check(s);
  assert.equal(r.judgment,'orbit-input');assert.ok(replay(s,r.certificate).ok);
  reject(replay(min,r.certificate));reject(replay(s,check(min).certificate));
  assert.ok(check('def orbitPresentation(x) {\n return x\n}\nlet a = cell()\nprove orbitPresentation(a) == a').ok);
});

test('独立回放与格式化不加载新旧求解器或统一检查入口',()=>{
  const base=new URL('../src/shiros/apps/web/shirlean/',import.meta.url).href;
  const code=[
    'import {registerHooks}from"node:module";import{readFileSync}from"node:fs";',
    'const base='+JSON.stringify(base)+';',
    'const stop=new Set("index ground-check search arrow-search tree-search program-check record-index record-check finite-axis finite-axis-search finite-axis-check orbit orbit-check orbit-input orbit-input-check orbit-presentation orbit-presentation-check".split(" ").map(k=>k+".mjs"));',
    'registerHooks({load(u,c,n){if(stop.has(u.split("/").at(-1)))throw Error("blocked "+u);return n(u,c)}});',
    'const {replay}=await import(base+"replay.mjs"),{formatSource}=await import(base+"printing.mjs");',
    'for(const [s,c] of JSON.parse(readFileSync(0,"utf8"))){if(!replay(s,c).ok||!formatSource(s))throw Error("replay");c.answers[0].proof.replacements.A.P.pop();if(replay(s,c).ok)throw Error("trace");}',
    'await import(base+"orbit-presentation.mjs").then(()=>{throw Error("hook missing")},e=>{if(!e.message.startsWith("blocked "))throw e});'
  ].join('\n');
  const r=spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',
    input:JSON.stringify(orbitPresentationDrafts.map(({source:s})=>[s,check(s).certificate]))});
  assert.equal(r.status,0,r.stderr);
});
