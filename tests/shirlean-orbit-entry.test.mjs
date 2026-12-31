import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {check,replay,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';
import {orbitDrafts} from '../src/shiros/apps/web/shirlean/orbit-drafts.mjs';

const {full,ordinary,minimum,member}=Object.fromEntries(orbitDrafts.map(d=>[d.mode,d.source]));
const inclusive='orbit full A <= B\ntable A closed {\nphase 0\nrank 0\nrow 0=[1]\n}\n'+
  'table B closed {\nphase 0\nrank 0\nrow 0=[1,2]\n}';
const packet=s=>check(s).certificate;
function roundtrip(s,answer,kind) {
  const report=check(s);
  assert.equal(report.ok,true,JSON.stringify(report.issue));
  assert.equal(report.answer,answer);
  assert.equal(report.status,answer==='yes'?'proved':'refuted');
  assert.equal(report.judgment,'orbit');
  assert.equal(report.orbit.evidence.kind,kind);
  assert.doesNotMatch(report.claim,/已证伪/u);
  const c=JSON.parse(JSON.stringify(report.certificate));
  assert.equal(c.source,s);
  assert.equal(c.answers.length,1);
  assert.equal(c.answers[0].source,s);
  assert.equal(c.answers[0].syntax,'shirlean.orbit-source/1');
  assert.equal(c.answers[0].proof.format,'shirlean.orbit/1');
  assert.deepEqual(c.answers[0].proof.question,report.orbit.question);
  assert.deepEqual(replay(s,c),{...report,mode:'replay'});
  const pretty=formatSource(s);
  assert.equal(formatSource(pretty),pretty);
  assert.deepEqual(check(pretty).orbit,report.orbit);
  return report;
}
function rejected(r,code='certificate') {
  assert.equal(r.ok,false);
  assert.equal(r.issue.code,code);
  for(const k of ['answer','orbit','certificate'])assert.ok(!(k in r),k);
}

test('四份独立稿件、空族的两种判据及两种分离见证',()=>{
  assert.equal(orbitDrafts.length,4);
  const a=roundtrip(full,'no','tree'),b=roundtrip(ordinary,'yes','empty');
  assert.deepEqual(a.orbit.summary.A,b.orbit.summary.A);
  assert.deepEqual(a.orbit.summary.A.alpha,[1,0,0]);
  assert.equal(a.orbit.summary.A.fullEmpty,false);
  assert.equal(a.orbit.summary.A.ordinaryEmpty,true);
  assert.deepEqual(a.orbit.summary.witness,{kind:'tree',root:'3',top:'4'});
  assert.equal(a.stats.separated,1);
  assert.ok(a.rows.find(r=>r.line===7).note.includes('连续初段长度为 0'));
  assert.deepEqual(a.rows.map(r=>r.line),[1,3,4,5,6,7,8,11,12,13,14]);
  assert.deepEqual(a.basis[0].aliases.map(r=>r.line),a.rows.slice(1).map(r=>r.line));
  assert.equal(roundtrip(minimum,'yes','minimum').orbit.summary.A.minimum,'5');
  const empty=minimum.replace('[1]','[]').replace('[2]','[]');
  assert.equal(roundtrip(empty,'no','empty').orbit.summary.A.minimum,null);
  roundtrip(member,'yes','growing');
  roundtrip(inclusive.replace('full','ordinary').replace('rank 0\nrow 0=[1,2]','rank 1\nrow 0=[1,2]'),'no','sequence');
  roundtrip(inclusive.replace('full','ordinary'),'yes','bounds');
});

test('层号、差分、固定尾部和失效条件各自保留解释',()=>{
  const seq=(prefix,block,step,rank=0)=>member.replace('prefix [4]','prefix '+JSON.stringify(prefix))
    .replace('block [4]','block '+JSON.stringify(block)).replace('step 1','step '+step).replace('rank 0','rank '+rank);
  for(const [s,kind] of [
    [seq([1],[1],1,1),'prefix'],[seq([],[4,5],1),'slope'],[seq([4],[2],0),'bounded-rank'],
    [seq([],[3],0),'bounded-axis'],[seq([4],[3],1),'tail-rank'],[seq([],[1,4],2),'drop'],
    [member.replace('[1, 2]','[]'),'gap']
  ]) {
    const r=roundtrip(s,'no',kind);
    assert.ok(r.orbit.reason && r.rows[0].note.endsWith(r.orbit.reason));
  }
  roundtrip(seq([],[1,2],0),'yes','bounded');
  roundtrip(seq([],[1,3],2),'yes','growing');
  const max=Number.MAX_SAFE_INTEGER;
  const big=roundtrip(minimum.replace('rank 2','rank '+max),'yes','minimum');
  assert.equal(big.orbit.summary.A.minimum,'9007199254740992');
  assert.ok(big.claim.includes('9007199254740992'));
  roundtrip(seq([],[max],max),'yes','growing');
});

test('逐行定位、注释和续行，错误不作数学否定',()=>{
  const s=full.replace('[2]','[ # phase one\n  2\n ]').replaceAll('\n','\r\n');
  const result=roundtrip(s,'no','tree');
  assert.equal(result.rows[5].last,9);
  assert.match(result.rows[5].raw,/phase one/u);
  const malformed=s.replace('  2\r\n','  3\r\n');
  for(const r of [check(malformed),replay(malformed,result.certificate)]) {
    rejected(r,'syntax');
    assert.equal(r.issue.line,8);
    assert.equal(r.issue.column,3);
    assert.match(r.issue.message,/第 0 相位/u);
  }
  const badRank=minimum.replace('rank 2','rank 9007199254740992');
  rejected(check(badRank),'limit');
  assert.equal(check(badRank).status,'limit');
  assert.equal(check(badRank).issue.line,5);
  rejected(check(full+'\nprove x == y'),'syntax');
  rejected(check(full+'\n#'+'x'.repeat(65536)),'limit');
});

test('原文、内层问题、不可见的非初段记录和本机预算均参与核验',()=>{
  const c=packet(full);
  for(const mutate of [
    x=>x.extra=1,x=>x.format='wrong',x=>x.source+='\n',x=>x.answers.push(x.answers[0]),
    (_,a)=>a.kind='apply',(_,a)=>a.source+='\n',(_,a)=>a.syntax='shirlean.orbit-source/2',
    (_,a)=>a.extra=1,(_,a,p)=>p.question.A.rows[1]=[],(_,a,p)=>p.question.A.phase=1,
    (_,a,p)=>p.answer='yes',(_,a,p)=>p.work=100_000_000,(_,a,p)=>p.work=0,
    (_,a,p)=>p.proof.root='4',(_,a,p)=>p.proof.top='5',(_,a,p)=>p.proof.extra=1
  ]) {
    const x=structuredClone(c);
    mutate(x,x.answers[0],x.answers[0].proof);
    rejected(replay(full,x));
  }
  const shifted=full.replace('[2]','[]'),copy=structuredClone(c);
  assert.deepEqual(check(shifted).orbit.summary,check(full).orbit.summary);
  copy.source=copy.answers[0].source=shifted;
  rejected(replay(shifted,copy));
  rejected(replay('# new\n'+full,c));
  const result=replay(full,c);
  c.answers[0].proof.proof.root='77';
  assert.equal(result.orbit.evidence.root,'3');
  assert.equal(result.certificate.answers[0].proof.proof.root,'3');
});

test('候选界不必与求解给出的界相同，核验每个剩余类的实际上下界',()=>{
  const c=packet(inclusive),cuts=c.answers[0].proof.proof.cuts;
  assert.deepEqual(cuts,[1]);
  cuts[0]=2;
  const r=replay(inclusive,c);
  assert.equal(r.ok,true);
  assert.deepEqual(r.orbit.evidence.cuts,[2]);
  for(const i of [0,3,-0]) {
    cuts[0]=i;
    rejected(replay(inclusive,c));
  }
});

test('完整证书拒绝循环、稀疏数组、原型字段和访问器',()=>{
  const c=packet(full);
  const getter={...c},cycle={...c};
  let accessed=false;
  Object.defineProperty(getter,'source',{enumerable:true,get(){accessed=true;return full}});
  cycle.answers=[cycle];
  for(const input of [null,[],Object.create(c),cycle,getter,{...c,answers:new Array(1)}])rejected(replay(full,input));
  assert.equal(accessed,false);
});

test('独立回放及格式化仅加载核验模块，不得回调求解入口',()=>{
  const packets=[full,ordinary,minimum,member,inclusive].map(s=>[s,packet(s)]);
  const base=new URL('../src/shiros/apps/web/shirlean/',import.meta.url);
  const script=[
    'import {registerHooks} from "node:module";import {readFileSync} from "node:fs";',
    'const blocked=new Set("orbit orbit-check index finite-axis finite-axis-search finite-axis-check record-check record-index ground-check program-check search arrow-search tree-search corule-build tree-transform lift-path lazy-axis marked-height".split(" ").map(k=>k+".mjs"));',
    'registerHooks({resolve(s,c,next){if(blocked.has(s.split("/").at(-1)))throw Error("blocked "+s);return next(s,c)}});',
    'const base='+JSON.stringify(base.href)+';',
    'const {replay}=await import(base+"replay.mjs");',
    'const {formatSource}=await import(base+"printing.mjs");',
    'for(const [s,c] of JSON.parse(readFileSync(0,"utf8"))){if(!replay(s,c).ok||!formatSource(s))throw Error("replay");c.answers[0].proof.work++;if(replay(s,c).ok)throw Error("budget")}',
    'await import(base+"orbit.mjs").then(()=>{throw Error("missing hook")},e=>{if(!e.message.startsWith("blocked "))throw e});'
  ].join('\n');
  const r=spawnSync(process.execPath,['--input-type=module','-e',script],{input:JSON.stringify(packets),encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
});

test('原语言仍能使用同名函数，入口不能交叉复用证书',()=>{
  for(const s of ['def orbit(x) {\n return x\n}\nlet a = cell()\nprove orbit(a) == a',
    'eliminate graded to 0\nname a: 0\nhave A = name(a)\nshow formed(a)',
    'decide substitution X -> Y axes 0\nsource X {}\ntarget Y {}']) {
    const r=check(s);
    assert.equal(r.ok,true,JSON.stringify(r.issue));
    assert.notEqual(r.judgment,'orbit');
    assert.ok(replay(s,r.certificate).ok);
    assert.ok(check(formatSource(s)).ok);
    assert.ok(!replay(s,packet(full)).ok);
    rejected(replay(full,r.certificate));
  }
});
