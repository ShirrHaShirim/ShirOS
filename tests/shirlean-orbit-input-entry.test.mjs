import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {check,replay,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';
import {orbitInputDrafts} from '../src/shiros/apps/web/shirlean/orbit-input-drafts.mjs';
import {orbitDrafts} from '../src/shiros/apps/web/shirlean/orbit-drafts.mjs';

const [min,full,ordinary,member]=orbitInputDrafts.map(d=>d.source);
function run(s,answer){
  const r=check(s);
  assert.ok(r.ok,JSON.stringify(r.issue));
  assert.equal(r.judgment,'orbit-input');
  assert.equal(r.answer,answer);
  assert.equal(r.status,answer==='yes'?'proved':'refuted');
  assert.equal(r.certificate.source,s);
  assert.equal(r.certificate.answers[0].source,s);
  assert.deepEqual(replay(s,structuredClone(r.certificate)),{...r,mode:'replay'});
  const pretty=formatSource(s);
  assert.equal(formatSource(pretty),pretty);
  assert.equal(check(pretty).answer,answer);
  return r;
}
function reject(r){
  assert.equal(r.ok,false);
  for(const key of ['answer','certificate','orbit','orbitInput'])assert.equal(Object.hasOwn(r,key),false);
}

test('从表外复合、提升和圈外表值计算根项的相位、首次返回及最小根轴号',()=>{
  const r=run(min,'yes');
  assert.deepEqual(r.orbitInput.extraction.A,{cycle:[0,1],trace:[[1,0],[1,0],[1,1],[0,2]]});
  assert.deepEqual(r.orbit.question.A,{phase:0,rank:2,rows:[[1],[2]]});
  assert.equal(r.orbit.summary.A.minimum,'3');
  assert.match(r.rows[0].note,/取 2 次面首次回到表内，所得表值为 a/);
  assert.ok(r.basis[0].aliases.some(v=>v.text.includes('identity(e)')));
  assert.ok(r.basis[0].refs.some(v=>v.id.includes('SM114.21')));
  const p=run(min.replace('root identity(w)','root e'),'no');
  assert.equal(p.orbit.label,'谱族为空');
  assert.deepEqual(p.orbitInput.extraction.A.cycle,[2]);
  assert.equal(p.orbitInput.extraction.A.trace[2][1],1);
  assert.equal(p.orbit.summary.A.minimum,null);
  const q=run(min.replace('root identity(w)','root s(w)'),'yes');
  assert.equal(q.orbit.question.A.rank,0);
  assert.equal(q.orbit.summary.A.minimum,'1');
});

test('两族的空性与包含方向分开核对，普通轴列的尾段另作检验',()=>{
  const r=run(full,'no'),p=run(ordinary,'yes');
  assert.deepEqual(r.orbit.summary.A,p.orbit.summary.A);
  assert.equal(r.orbit.summary.A.fullEmpty,false);
  assert.equal(r.orbit.summary.A.ordinaryEmpty,true);
  assert.equal(r.orbit.label,'包含不成立');
  assert.equal(r.orbit.summary.witness.kind,'tree');
  assert.equal(p.orbit.label,'包含成立');
  assert.equal(p.orbit.evidence.kind,'empty');
  assert.equal(run(member,'yes').orbit.label,'属于该族');
  assert.equal(run(member.replace('step 1','step 0'),'no').orbit.label,'不属于该族');
});

test('零轴相等与正轴同重面的比较使用实际值，标明未形成项的位置',()=>{
  const base=member.slice(0,member.indexOf('    let')).replace('member','minimum');
  const line='    let u = compose(e, e, axis=2)\n    let v = compose(u, e)\n';
  const prefix=base+line;
  const goal='    root compose(u, v, axis=0)\n}\n';
  const bad=check(prefix+goal);
  reject(bad);
  assert.equal(bad.issue.line,prefix.split('\n').length);
  assert.equal(bad.issue.code,'presentation');
  run(prefix+goal.replace('axis=0','axis=1'),'yes');
  run(prefix+goal.replace('u, v','v, v'),'yes');
  run(base+'    root compose(identity(e), e, axis=0)\n}\n','yes');
});

test('错表、改项、未取面闭合与超限不产生否定答案',()=>{
  for(const s of [min.replace('s(a) = b','s(a) = a'),min.replace('    compose(a, a) = a\n',''),
    min.replace('identity(e) = e','identity(e) = b'),min.replace('root identity(w)','root compose(e, w)')]){
    const r=check(s);reject(r);assert.ok(r.issue.line>1);
  }
  const huge=check(min.replace('let w = compose(b, b)','let w = compose(b, b, axis=9007199254740992)'));
  reject(huge);assert.equal(huge.status,'limit');
});

test('复放逐项绑定原文、完整实表、项表、提升圈、提取记录与内层证据',()=>{
  const p=run(min,'yes'),c=p.certificate;
  for(const s of [min+'\n',min.replaceAll('\n','\r\n'),'# note\n'+min,min.replace('Pair','Other'),ordinary])reject(replay(s,c));
  const attacks=[x=>x.source+=' ',x=>x.answers[0].source+=' ',x=>x.answers[0].syntax+='?',
    x=>x.answers.push(x.answers[0]),x=>x.answers[0].kind='orbit',x=>x.extra=0];
  for(const attack of attacks){const x=structuredClone(c);attack(x);reject(replay(min,x))}
  for(const change of [v=>v.work++,v=>v.question.A.names[2]='u',v=>v.question.A.terms.pop(),
    v=>v.question.A.compositions.reverse(),v=>v.extraction.A.trace[0][1]++,v=>v.extraction.A.cycle.reverse(),
    v=>v.orbit.work++,v=>v.orbit.question.A.phase++,v=>v.orbit.question.A.rows[1].pop(),
    v=>v.orbit.answer='no',v=>delete v.orbit.proof]){
    const x=structuredClone(c);change(x.answers[0].proof);reject(replay(min,x));
  }
  const changed=min.replace('root identity(w)','root w'),x=structuredClone(c);
  x.source=x.answers[0].source=changed;reject(replay(changed,x));
  let seen=0;
  const obj=structuredClone(c);Object.defineProperty(obj,'answers',{get(){seen++;return c.answers}});
  reject(replay(min,obj));assert.equal(seen,0);
  const cyc=structuredClone(c);cyc.answers[0].proof=cyc;reject(replay(min,cyc));
});

test('原周期表入口独立，证书无法混用，原语言保留同名函数',()=>{
  const s=orbitDrafts[0].source,old=check(s),p=check(full);
  assert.ok(old.ok);assert.equal(old.judgment,'orbit');
  assert.ok(replay(s,old.certificate).ok);
  reject(replay(s,p.certificate));reject(replay(full,old.certificate));
  assert.ok(check('def orbitInput(x) {\n return x\n}\nlet a = cell()\nprove orbitInput(a) == a').ok);
});

test('独立回放与格式化不加载新旧求解器或统一检查入口',()=>{
  const base=new URL('../src/shiros/apps/web/shirlean/',import.meta.url).href;
  const code=[
    'import {registerHooks}from"node:module";import{readFileSync}from"node:fs";',
    'const base='+JSON.stringify(base)+';',
    'const stop=new Set("index ground-check search arrow-search tree-search program-check record-index record-check finite-axis finite-axis-search finite-axis-check orbit orbit-check orbit-input orbit-input-check".split(" ").map(k=>k+".mjs"));',
    'registerHooks({load(u,c,n){if(stop.has(u.split("/").at(-1)))throw Error("blocked "+u);return n(u,c)}});',
    'const {replay}=await import(base+"replay.mjs"),{formatSource}=await import(base+"printing.mjs");',
    'for(const [s,c] of JSON.parse(readFileSync(0,"utf8"))){if(!replay(s,c).ok||!formatSource(s))throw Error("replay");c.answers[0].proof.extraction.A.trace.at(-1)[1]++;if(replay(s,c).ok)throw Error("trace");}',
    'await import(base+"orbit-input.mjs").then(()=>{throw Error("hook missing")},e=>{if(!e.message.startsWith("blocked "))throw e});'
  ].join('\n');
  const r=spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',
    input:JSON.stringify(orbitInputDrafts.map(({source:s})=>[s,check(s).certificate]))});
  assert.equal(r.status,0,r.stderr);
});
