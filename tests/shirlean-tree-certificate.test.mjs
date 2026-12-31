import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {check} from '../src/shiros/apps/web/shirlean/index.mjs';
import {verifyTree} from '../src/shiros/apps/web/shirlean/tree-certificate.mjs';

const format = 'shirlean-tree/1';
const source = 'let e = cell()\nassume identity(e) == e\nassume compose(e,e) == e';
const high = source+'\nassume compose(e,e,axis=2) == e';
const full = 'tree W0 {\n W0 = node(e, same=e, left=[W0], right=[W0])\n}';
const side = (dir='L',k=1,next=Array(2*k-1).fill(0)) => ({dir,k,next});
const both = (k=1) => ({same:true,sides:[side('L',k),side('R',k)]});
const one = (...args) => ({same:false,sides:[side(...args)]});
const baseSource = q => q.source + '\nprove ' + q.root + ' == ' + q.root + '\n';
const clone = data => JSON.parse(JSON.stringify(data));

function proof(program) {
  const r = check(program);
  assert.ok(r.ok,r.issue?.message);
  return r.certificate;
}
function positive(q={source,root:'e',spectrum:[both()]}, tree=full) {
  return {format,question:q,kind:'tree',baseProof:proof(baseSource(q)),tree,proof:proof(q.source+'\n'+tree)};
}
function negative(q={source,root:'e',spectrum:[both(2)]},model,ranks=[[1]]) {
  model ??= {faces:[[0,0]],names:[0],lifts:[[0,0]],products:[[1,0,0,0]]};
  return {format,question:q,kind:'deletion',proof:proof(baseSource(q)),model,ranks};
}
function verify(c, expected='invalid',q=c.question,opts={}) {
  const r = verifyTree(q,c,opts);
  assert.equal(r.status,expected,r.issue?.message);
  assert.equal(r.ok,['proved','insufficient'].includes(expected));
  if (r.ok) assert.deepEqual(r.certificate,clone(c));
  else assert.ok(r.issue?.message && !r.certificate);
  return r;
}

test('重放模块的传递导入不含求解器',()=>{
  const imported = new Set();
  function inspect(file) {
    if (imported.has(file.href)) return;
    imported.add(file.href);
    assert.doesNotMatch(file.pathname,/\/(?:index|(?:[^/]+-)?search)\.mjs$/);
    const text = readFileSync(file,'utf8');
    for (const m of text.matchAll(/^\s*(?:import|export)\b[^;]*?\sfrom\s*['"](\.\/[^'"]+)['"]/gm))
      inspect(new URL(m[1],file));
  }
  inspect(new URL('../src/shiros/apps/web/shirlean/tree-certificate.mjs',import.meta.url));
  assert.ok([...imported].some(x=>x.endsWith('/kernel.mjs')));
});

test('正负证据完整跨 JSON 重放，记录字段次序任意，原文和编号不得改写',()=>{
  for (const cert of [positive(),negative()]) {
    const expected = cert.kind === 'tree' ? 'proved' : 'insufficient';
    const q = clone(cert.question);
    verify(clone(cert),expected,{root:q.root,spectrum:q.spectrum,source:q.source});
    verify(cert,'invalid',{...q,source:q.source+'\n# 另稿'});
    verify(cert,'invalid',{...q,root:'identity(e)'});
    const copy = clone(cert);
    copy.question.spectrum.push(one());
    if (copy.ranks) copy.ranks.push([0]);
    verify(copy,'invalid',q);
    verify(copy,expected);
    copy.question.spectrum[1].sides[0].next[0] = 2;
    verify(copy);
    verify({...cert,ok:true});
    verify({...cert,format:'shirlean-tree/2'});
    verify({...cert,proof:{...cert.proof,source:cert.proof.source+'\n'}});
  }
});

test('已获原核证明的不同根、同余代表、额外声明及第二个树块均不能移作正证',()=>{
  const q = {source,root:'e',spectrum:[both()]};
  verify(positive({...q,root:'identity(e)'}));
  verify(positive({...q,source:source+'\nlet a = e',root:'a'}),'proved');
  verify(positive({...q,root:'compose(e,e,axis=0)'}),'proved');
  for (const tree of ['assume e == e\n'+full,full+'\nassume e == e',full+'\n'+full,
    'let other = e\n'+full,full+'\nprove e == e',full.replaceAll('W0','Other')])
    verify(positive(q,tree));
  const c = positive(q);
  c.tree = c.tree.replace('\n}','\n W1 = node(e, same=e, left=[W1], right=[W1])\n}');
  c.proof.source = c.question.source+'\n'+c.tree;
  verify(c);
});

test('原核证明不能为不同谱、方向顺序或同一节点上的冲突相位背书',()=>{
  const tree = 'tree W0 {\n W0: e | same e | R 2 [W1,W2,W0] | L 1 [W2]\n W1: e | L 1 e [W2]\n W2: e | R 1 e [W1]\n}';
  const q = {source:high,root:'e',spectrum:[
    {same:true,sides:[side('R',2,[1,2,0]),side('L',1,[2])]},one('L',1,[2]),one('R',1,[1])]};
  const cert = positive(q,tree);
  assert.equal(verify(cert,'proved').edges,6);
  for (const change of [
    s=>s[0].sides.reverse(),
    s=>s[0].same=false,
    s=>s[0].sides[0].next=[2,1,0],
    s=>s[0].sides[0].next=[1,2,2],
    s=>s[2].sides[0].dir='L',
    s=>s[1]=one('L',2,[2,2,2])
  ]) {
    const c = clone(cert);
    change(c.question.spectrum);
    verify(c);
  }
  const c = positive();
  c.question.spectrum.push(both());
  c.question.spectrum[0].sides[1].next[0] = 1;
  verify(c);
});

test('重放原核全部判断，拒绝缺证、未使用的步骤和挪到前面的 formed',()=>{
  for (const cert of [positive(),negative()]) {
    for (const prop of cert.kind === 'tree' ? ['proof','baseProof'] : ['proof']) {
      for (const change of [
        a=>a.pop(),
        a=>a.push(a[0]),
        a=>a[0].proof=[['formed',0]],
        a=>a.at(-1).proof.unshift(['refl',0]),
        a=>a[0].trusted=true
      ]) {
        const c = clone(cert);
        change(c[prop].answers);
        verify(c);
      }
    }
  }
  for (const clause of ['let bad = compose(a,b)','assume compose(a,b) == compose(a,b)',
      'let bad = bridge(a,b)','let bad = compose(a,b,axis=0)']) {
    const c = negative();
    c.question.source = 'let a = cell()\nlet b = cell()\n'+clause+'\nassume a == b\n'+source;
    c.proof.source = baseSource(c.question);
    c.proof.answers.unshift({proof:[['formed',0]]});
    c.model.names = [0,0,0];
    verify(c);
  }
});


test('部分模型须解释根、全部等式、提升和浅层复合，并满足球状律',()=>{
  for (const change of [
    m=>m.names=[],
    m=>m.lifts=[],
    m=>m.products=[],
    m=>m.faces[0][1]=4,
    m=>m.lifts.push([0,0]),
    m=>m.products.push([1,0,0,0]),
    m=>m.products.push([3,0,0,0]),
    m=>m.faces.push([0,2],[2,2]),
    m=>{m.faces.push([0,0]);m.lifts[0][1]=1;},
    m=>{m.faces.push([0,0]);m.products[0][3]=1;},
    m=>m.trusted=true
  ]) {
    const c = negative();
    change(c.model);
    c.ranks[0] = c.model.faces.map((_,i)=>i===0?1:0);
    verify(c);
  }
  const c = negative({source:'let e = cell()',root:'identity(e)',spectrum:[both(2)]});
  c.model.products = [];
  verify(c,'insufficient');
  c.model.lifts = [];
  verify(c);
  const b = negative({source:high,root:'e',spectrum:[both(3)]});
  verify(b);
  b.model.products.push([2,0,0,0]);
  verify(b,'insufficient');
});

test('同一候选要先于两侧固定，分选则可各取一个',()=>{
  const q = {
    source:source+'\nlet x = arrow(e,e)\nlet y = arrow(e,e)\nlet z = arrow(e,e)'+
      '\nassume compose(y,x) == e\nassume compose(x,z) == e',
    root:'x',spectrum:[both()]
  };
  const model = {faces:Array.from({length:4},()=>[0,0]),names:[0,1,2,3],lifts:[[0,0]],
    products:[[1,0,0,0],[1,2,1,0],[1,1,3,0]]};
  const c = negative(q,model,[[0,1,0,0]]);
  verify(c,'insufficient');
  q.spectrum[0].same = false;
  verify(c);
  q.spectrum[0] = one('R');
  verify(c);
  q.spectrum[0] = one('L');
  verify(c);
  q.spectrum[0] = both();
  model.products.push([1,1,2,0]);
  verify(c);
});

test('逐项验证严格递降，禁止同轮支持，不遗漏根不可达项',()=>{
  const q = {source,root:'e',spectrum:[one('L',1,[1]),both(2),one('L',1,[2])]};
  const c = negative(q,undefined,[[2],[1],[0]]);
  verify(c,'insufficient');
  for (const ranks of [
    [[1],[1],[0]], [[2],[0],[0]], [[0],[1],[0]], [[2],[1],[1]],
    [[2],[1]], [[2],[1],[]], [[4],[1],[0]], [[2],[-1],[0]]
  ]) verify({...c,ranks});
  c.question.spectrum[1] = one('R',1,[0]);
  verify(c);
});

// In this model the sole second-axis head at x=1 has (top,minus,plus)=(5,0,3).
// The two corrected endpoints are M1(3,2)=4 and M1(0,0)=0. Distinct successor
// rows deliberately have the same shape so only the exact slot can justify a cut.
function mixedSlot(j) {
  const next = [1,1,1];
  next[j] = 2;
  const q = {source:'let x = cell()',root:'x',spectrum:[one('L',2,next),one('L',3),one('L',3)]};
  const model = {faces:[[0,0],[0,0],[0,0],[0,0],[0,0],[4,0]],lifts:[[0,0]],
    products:[[1,0,0,0],[2,1,1,2],[1,3,2,4]],names:[1]};
  const ranks = q.spectrum.map(()=>Array(6).fill(0));
  ranks[0][1] = 2;
  ranks[2][[5,0,3][j]] = 1;
  return negative(q,model,ranks);
}

test('二阶筒的顶、源面、靶面三项各有独立的删除依据',()=>{
  for (const j of [0,1,2]) {
    const c = mixedSlot(j);
    verify(c,'insufficient');
    for (const wrong of [0,1,2]) if (wrong !== j) {
      const d = clone(c);
      d.question.spectrum[0].sides[0].next = [0,1,2].map(i=>i===wrong ? 2 : 1);
      verify(d);
    }
    c.ranks[0][1] = 1;
    verify(c);
  }
});

test('穷尽同一对边界上的每个填法，不能用首个失败的填法排除全部头部',()=>{
  const c = mixedSlot(0);
  c.model.faces.push([4,0]);
  for (const r of c.ranks) r.push(0);
  verify(c);
  c.ranks[2][6] = 1;
  verify(c,'insufficient');
  // With an extra possible positive face, the formerly unique positive face
  // also ceases to be compulsory. The top register must be recomputed.
  const d = mixedSlot(2);
  d.model.products.push([1,1,2,0]);
  verify(d);
});

test('十二阶及以内逐阶核验，缺一层的反证与已补齐各层的伪反证',()=>{
  for (let k=2; k<=12; k++) {
    const c = negative({source,root:'e',spectrum:[both(k)]});
    for (let i=2; i<k; i++) c.model.products.push([i,0,0,0]);
    verify(c,'insufficient');
    c.model.products.push([k,0,0,0]);
    verify(c);
  }
});

test('拒绝额外字段、隐藏键、稀疏数组、动态读取及非 JSON 数据',()=>{
  const cert = negative();
  let calls = 0;
  for (const change of [
    c=>c.question.spectrum[0].sides[0].next.extra=1,
    c=>delete c.ranks[0][0],
    c=>c.ranks[0].push(undefined),
    c=>c.proof.toJSON=()=>{calls++;return cert.proof;},
    c=>Object.defineProperty(c,'pass',{value:true}),
    c=>Object.defineProperty(c.ranks[0],'0',{get(){calls++;return 1;}}),
    c=>c[Symbol('skip')]=1,
    c=>c.model.names[0]=-0,
    c=>c.ranks[0][0]=NaN,
    c=>c.ranks=c,
    c=>c.question.root='e # 另一项',
    c=>c.question.root='e\nassume e == e',
    c=>c.kind='refuted'
  ]) {
    const c = clone(cert);
    change(c);
    verify(c);
  }
  assert.equal(calls,0);
  for (const o of [{work:0},{work:1.1},{work:Infinity},null,{allowUnsafe:true}]) verify(cert,'invalid',cert.question,o);
});

test('输入和预算受限时均无数学结论，枚举中断也不能通过删除表',()=>{
  const c = mixedSlot(0);
  for (const work of [1,35,60]) verify(c,'limit',c.question,{work});
  verify(c,'insufficient',c.question,{work:Number.MAX_SAFE_INTEGER});
  verify({...c,format:'x'.repeat(8*1024*1024)},'limit');
  verify(c,'limit',{...c.question,spectrum:Array(65).fill(one())});
  verify(c,'limit',{...c.question,spectrum:[both(13)]});
  verify(c,'limit',{...c.question,root:'e'.repeat(4097)});
  verify(c,'unsupported',{...c.question,source:'let x = cell()\nprove x == x'});
});
