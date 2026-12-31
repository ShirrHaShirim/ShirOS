import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {check,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';
import {replay} from '../src/shiros/apps/web/shirlean/replay.mjs';
import {describeBasis} from '../src/shiros/apps/web/shirlean/basis.mjs';
import {parseFiniteAxisSource} from '../src/shiros/apps/web/shirlean/finite-axis-source.mjs';
import {finiteAxisFailure} from '../src/shiros/apps/web/shirlean/finite-axis-program.mjs';
import {substitutionDraft as path,exponentDraft as mixed} from '../src/shiros/apps/web/shirlean/finite-axis-drafts.mjs';

function result(s,expected) {
  const p=check(s);
  assert.equal(p.ok,true,JSON.stringify(p.issue));
  assert.equal(p.mode,'check');
  assert.equal(p.status,expected);
  assert.equal(p.judgment,'finite-axis');
  assert.equal(p.answer,expected==='proved'?'yes':'no');
  const verdict=expected==='proved'?'存在':'不存在';
  assert.equal(p.claim,p.rows[0].scope+(p.finiteAxis.mode.startsWith('exponent-')?' ':'')+verdict);
  assert.equal(p.summary,(expected==='proved'?'已证明':'存在性已证伪')+' · '+p.claim);
  assert.ok(p.basis[0].result.startsWith(p.summary+'。'));
  assert.equal(p.rows[0].state,expected);
  assert.equal(p.rows[0].line,parseFiniteAxisSource(s).line);
  const auth=p.certificate;
  assert.equal(auth.source,s);
  assert.equal(auth.format,'shirlean/1');
  assert.equal(auth.answers.length,1);
  const [a]=auth.answers;
  assert.equal(a.kind,p.judgment);
  assert.equal(a.source,s);
  assert.equal(a.syntax,'shirlean.finite-axis-source/1');
  assert.deepEqual(a.proof.question,parseFiniteAxisSource(s).question);
  const data=JSON.parse(JSON.stringify(auth));
  const r=replay(s,data);
  assert.deepEqual(r,{...p,mode:'replay'});
  assert.notEqual(r.certificate,data);
  assert.notEqual(r.certificate.answers[0].proof,data.answers[0].proof);
  const formatted=formatSource(s);
  assert.equal(formatSource(formatted),formatted);
  assert.deepEqual(parseFiniteAxisSource(formatted).question,a.proof.question);
  assert.equal(check(formatted).status,expected);
  return p;
}
function reject(r,status='invalid',code='certificate') {
  assert.equal(r.ok,false);
  assert.equal(r.status,status,JSON.stringify(r.issue));
  assert.equal(r.issue.code,code);
  for(const k of ['claim','summary','bounds','answer','components','finiteAxis','certificate','stats','basis'])
    assert.ok(!(k in r),k);
  assert.equal(r.rows[0].state,'failed');
  assert.equal(r.rows[0].line,r.issue.line);
  assert.equal(r.rows[0].column,r.issue.column);
}
const restricted=path.replace('axes all','axes 0');
const impossible='decide substitution Free -> Fixed axes all\nsource Free {\nname x\n}\ntarget Fixed {\nname b\nassume s(b) == b\n}';
const exp=impossible.replace('substitution Free -> Fixed axes all','exponent Fixed ^ Free in basic');

test('同一对呈示在无复合、第一轴和全轴限制下分别复放',()=>{
  const r=result(restricted,'refuted');
  assert.equal(r.claim,'Path → Goal 的代换（名字像不含复合）不存在');
  assert.match(r.rows[0].note,/所求代换不存在/u);
  assert.equal(r.finiteAxis.evidence.exclusions[0].kind,'first');
  assert.equal(r.bounds.representativeAxis,0);
  assert.equal(r.stats.sourceConditions,8);
  assert.equal(r.stats.targetConditions,4);
  const first=result(path.replace('axes all','axes 1'),'proved');
  assert.equal(first.bounds.heights[0].kind,'F7');
  const full=result(path,'proved');
  assert.equal(full.bounds.heights[0].kind,'U7');
  assert.equal(full.bounds.sourceAxis,0);
  assert.equal(full.bounds.representativeAxis,1);
  assert.equal(full.finiteAxis.limit,null);
  assert.equal(full.stats.images,2);
  assert.deepEqual(full.components,[['a','f']]);
  assert.match(describeBasis(full.basis),/source Path[\s\S]*assume s\(g\) == o[\s\S]*target Goal[\s\S]*assume s\(a\) == a/u);
  const capped=result(path.replace('axes all','axes 987654321'),'proved');
  assert.equal(capped.finiteAxis.limit,987654321);
  assert.equal(capped.bounds.representativeAxis,1);
  assert.deepEqual(capped.finiteAxis.evidence.rows,full.finiteAxis.evidence.rows);
  assert.equal(result(restricted.replace('target Goal {','target Goal unary {'),'refuted').finiteAxis.evidence.exclusions[0].kind,'unary');
});

test('否定指数只需目标中一支，缺少全表代换并不确立指数',()=>{
  const p=result(mixed,'refuted');
  assert.equal(p.claim,'第一轴呈示范畴中的指数 Mixed ^ Free 不存在');
  assert.deepEqual(p.components,[['a'],['b']]);
  assert.equal(p.finiteAxis.evidence.component,0);
  assert.equal(p.stats.images,1);
  assert.match(p.rows[0].note,/指数不存在/u);
  const q=result(mixed.replace('name a, b','name b, a'),'refuted');
  assert.equal(q.finiteAxis.evidence.component,1);
  assert.match(q.rows[0].note,/第 2 个连通分支/u);
  const all=mixed.replace('exponent Mixed ^ Free in first','substitution Free -> Mixed axes 1');
  result(all,'refuted');
  const yes=result(exp,'proved');
  assert.equal(yes.claim,'全轴基本呈示范畴中的指数 Fixed ^ Free 存在');
  assert.equal(yes.finiteAxis.evidence.exclusions[0].kind,'unary');
  assert.match(yes.rows[0].note,/指数对象可取 Fixed/u);
  assert.equal(result(exp.replace('in basic','in first'),'proved').bounds.heights[0].kind,'F7');
});

test('空表、空目标的指数和单侧空源',()=>{
  const empty='decide substitution X -> Y axes 1\nsource X {}\ntarget Y {}';
  const free=empty.replace('Y {}','Y {\n name x\n}');
  assert.equal(result(empty,'proved').stats.images,0);
  assert.equal(result(free,'refuted').finiteAxis.evidence.exclusions[0].kind,'empty');
  for(const category of ['basic','first']) {
    const s=empty.replace('substitution X -> Y axes 1','exponent Y ^ X in '+category);
    assert.deepEqual(result(s,'proved').components,[]);
    assert.equal(result(s.replace('Y {}','Y {\n name x\n}'),'proved').components.length,1);
  }
});

test('深迭代、跨行原式、两张表的同名变量和原始行号',()=>{
  const s=['# First','', 'decide substitution X -> Y axes 0','source X {','  name x',
    '  assume s(x, 120) == s(','    x, times=120)','}','target Y {','  name x','}'].join('\r\n');
  const p=result(s,'proved');
  assert.equal(p.rows[0].line,3);
  const r=p.rows.find(row=>row.kind==='assume');
  assert.equal(r.line,6);
  assert.equal(r.last,7);
  assert.equal(r.raw,'  assume s(x, 120) == s(\n    x, times=120)');
  assert.equal(p.finiteAxis.evidence.rows[0],'x');
  assert.equal(p.stats.names,2);
});

test('合法高轴条件原样保留。超范围、前缀缺缝和未声明的名字均定位到原文',()=>{
  const high='decide substitution X -> Y axes 0\nsource X {\n  name o\n  assume s(o,2) == t(o,2)\n  assume compose(o, o, axis=2) == compose(o,o,2)\n}\ntarget Y {\n  name a\n}';
  const r=result(high,'proved');
  assert.equal(r.bounds.sourceAxis,2);
  assert.equal(r.bounds.representativeAxis,0);
  reject(check(high.replace('substitution X -> Y axes 0','exponent Y ^ X in first')),'unsupported','unsupported');
  const bad=high.replace('  assume s(o,2) == t(o,2)\n','').replace('\n}\ntarget','\n  assume s(o,2) == t(o,2)\n}\ntarget');
  const tooShallow=check(high.replace('s(o,2) == t(o,2)','s(o) == t(o)'));
  reject(tooShallow,'invalid','presentation');
  assert.equal(tooShallow.issue.line,5);
  const r1=check(bad);
  reject(r1,'invalid','presentation');
  assert.deepEqual([r1.issue.line,r1.issue.column],[4,3]);
  const r2=check(high.replace('s(o,2)','s(undef,2)'));
  reject(r2,'invalid','syntax');
  assert.equal(r2.issue.line,4);
  const expanded=high.replace('axes 0','axes all').replace('name a','name a\n  assume compose(identity(a), identity(a)) == identity(a)');
  const r3=check(expanded);
  reject(r3,'unsupported','unsupported');
  assert.deepEqual([r3.issue.line,r3.issue.column],[9,3]);
});

test('区分计算超限、未完成、呈示不足以推出和有证据的否定',()=>{
  const huge='decide substitution A -> B axes 1\nsource A {\nname x\nassume compose(x,x,100000000)==x\n}\ntarget B {}';
  reject(check(huge),'limit','limit');
  reject(finiteAxisFailure(path,parseFiniteAxisSource(path),{status:'error'},'check'),'unknown','unknown');
  // CoDeleted.shir verbatim, including the final LF. No catalogue import.
  const deleted="let a = cell()\nlet z = identity(a)\nassume compose(z, z) == z\nspectrum Standard {\n    q = same(L(1, [q]), R(1, [q]))\n}\nsearchTree(z, Standard)\n";
  const old=check(deleted);
  assert.equal(old.status,'insufficient');
  assert.equal(replay(deleted,old.certificate).status,'insufficient');
  result(impossible,'refuted');
});

test('原文、语法版本、问题、预算、范围和每种证据分别绑定',()=>{
  const c=check(path).certificate;
  for(const text of [path+'\n',path.replaceAll('\n','\r\n'),'// 改\n'+path,path.replace('name','  name')]) {
    reject(replay(text,c));
    reject(replay(text,{...c,source:text}));
  }
  for(const alter of [
    x=>x.format='other', x=>x.claim='proved', x=>x.answers.push(x.answers[0]),
    x=>x.answers[0].syntax+='?', x=>x.answers[0].kind='other', x=>x.answers[0].source+=' ',
    (_,p)=>p.format+='?', (_,p)=>p.work++, (_,p)=>p.answer='no', (_,p)=>p.question.limit=0,
    (_,p)=>p.question.X.eqs.reverse(), (_,p)=>p.bounds.heights[0].height+='0',
    (_,p)=>p.bounds.representativeAxis++, (_,p)=>p.proof.roots.pop(),
    (_,p)=>p.proof.rows.push('o'), (_,p)=>p.proof.rows[0]=['s',0]
  ]){
    const copy=structuredClone(c);
    alter(copy,copy.answers[0].proof);
    reject(replay(path,copy));
  }
  const transplanted=structuredClone(c);
  transplanted.source=transplanted.answers[0].source=restricted;
  reject(replay(restricted,transplanted));
  for(const [s,edit] of [[exp,p=>p.all.pop()],[mixed,p=>p.component=1],
    [restricted,p=>p.trace.pop()],[impossible,p=>p.rejected.pop()]]) {
    const bad=check(s).certificate;
    edit(bad.answers[0].proof.proof);
    reject(replay(s,bad));
  }
});
test('完整 JSON 副本拒绝多余字段、访问器、循环、自定义原型与稀疏数组',()=>{
  const c=check(path).certificate;
  let called=false;
  const getter={...c};
  Object.defineProperty(getter,'source',{get(){called=true;return path},enumerable:true});
  const cycle={...c};cycle.answers=[cycle];
  for(const copy of [null,{},[c],Object.create(c),getter,cycle,{...c,answers:new Array(1)}])reject(replay(path,copy));
  assert.equal(called,false);
});
test('独立核验过程禁止加载求解器、搜索器和统一检查入口',()=>{
  const packets=[path,mixed,restricted,exp,impossible].map(s=>[s,check(s).certificate]);
  const base=new URL('../src/shiros/apps/web/shirlean/',import.meta.url);
  const script=[
    'import {registerHooks} from "node:module";import {readFileSync} from "node:fs";',
    'const blocked=new Set("index finite-axis finite-axis-search finite-axis-check record-check record-index ground-check program-check search arrow-search tree-search corule-build tree-transform lift-path lazy-axis marked-height".split(" ").map(k=>k+".mjs"));',
    'registerHooks({resolve(s,c,next){if(blocked.has(s.split("/").at(-1)))throw Error("blocked "+s);return next(s,c)}});',
    'const base='+JSON.stringify(base.href)+';',
    'const {replay}=await import(base+"replay.mjs");',
    'const {formatSource}=await import(base+"printing.mjs");',
    'for(const [s,c] of JSON.parse(readFileSync(0,"utf8"))){if(!replay(s,c).ok||!formatSource(s))throw Error("replay");c.answers[0].proof.work++;if(replay(s,c).ok)throw Error("budget")}',
    'await import(base+"index.mjs").then(()=>{throw Error("missing hook")},e=>{if(!e.message.startsWith("blocked "))throw e});'
  ].join('\n');
  const r=spawnSync(process.execPath,['--input-type=module','-e',script],{input:JSON.stringify(packets),encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
});

test('基本演算函数名及结构比较消去入口继续使用原有语法',()=>{
  for(const s of ['def decide(x) {\n return x\n}\nlet a = cell()\nprove decide(a) == a',
    'eliminate graded to 0\nname a: 0\nhave A = name(a)\nshow formed(a)']){
    const r=check(s);
    assert.equal(r.ok,true,JSON.stringify(r.issue));
    assert.notEqual(r.judgment,'finite-axis');
    assert.ok(replay(s,r.certificate).ok);
    assert.ok(check(formatSource(s)).ok);
    assert.ok(!replay(path,r.certificate).ok);
    assert.ok(!replay(s,check(path).certificate).ok);
  }
});
