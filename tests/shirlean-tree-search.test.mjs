import test from 'node:test';
import assert from 'node:assert/strict';
import {searchTree} from '../src/shiros/apps/web/shirlean/tree-search.mjs';
import {verifyTree} from '../src/shiros/apps/web/shirlean/tree-certificate.mjs';
import {elaborate, replay} from '../src/shiros/apps/web/shirlean/elaborate.mjs';
import {solve} from '../src/shiros/apps/web/shirlean/search.mjs';
import {LIMITS} from '../src/shiros/apps/web/shirlean/core.mjs';

const clone = x => JSON.parse(JSON.stringify(x));
const side = (dir,k,q=0) => ({dir,k,next:Array.isArray(q) ? q : Array(2*k-1).fill(q)});
const pair = (k,q=0) => ({same:true,sides:[side('L',k,q),side('R',k,q)]});
const single = (dir,k=1,q=0) => ({same:false,sides:[side(dir,k,q)]});
const standard = [pair(1)];
const periodic = [pair(1,1),pair(2,2),pair(3)];
const question = (source,root='a',spectrum=standard) => ({source,root,spectrum});
const fixed = 'let a = cell()\nassume identity(a) == a\nassume compose(a,a) == a';
const split = [
  'let o = cell()', 'assume identity(o) == o', 'assume compose(o,o) == o',
  'let x = arrow(o,o)', 'let y = arrow(o,o)', 'let z = arrow(o,o)',
  'assume compose(y,x) == o', 'assume compose(x,z) == o'
].join('\n');

// Only original declarations, without a single supplied witness node.
const two = [
  'let o = cell()', 'assume identity(o) == o', 'let x = arrow(o, o)', 'let y = arrow(o, o)',
  'let p = compose(y, x)', 'let q = compose(x, y)', 'let alpha = arrow(p, o)', 'let beta = arrow(q, o)',
  'assume compose(alpha, alpha, axis=2) == o', 'assume compose(beta, beta, axis=2) == o'
].join('\n');
const gamma = two + '\nassume compose(o, o, axis=3) == o';
const separateAxes = [
  'let o = cell()', 'assume identity(o) == o', 'let x = arrow(o, o)', 'let y = arrow(o, o)',
  'let p = compose(y, x)', 'assume compose(x, y) == o', 'let alpha = arrow(p, o)', 'let beta = y',
  'assume compose(alpha, alpha, axis=2) == o', 'assume compose(y, y) == o'
].join('\n');
const abc = [
  'let a, b, c = cells()',
  'assume source(a) == c', 'assume target(a) == c', 'assume source(b) == a',
  'assume target(b) == a', 'assume source(c) == b', 'assume target(c) == b',
  'assume identity(a) == b', 'assume identity(b) == c', 'assume identity(c) == a',
  ...[1,2,3].flatMap(k => ['a','b','c'].map(x =>
    'assume compose(' + x + ', ' + x + (k === 1 ? '' : ', axis=' + k) + ') == ' + x))
].join('\n');

function answer(q,expected) {
  const result = searchTree(q);
  assert.equal(result.ok,true,JSON.stringify(result.issue));
  assert.equal(result.status,expected ? 'proved' : 'insufficient',JSON.stringify(q));
  assert.equal(result.certificate.kind,expected ? 'tree' : 'deletion');
  assert.deepEqual(result.certificate.question,q);
  assert.equal(result.N,result.m*q.spectrum.length);
  assert.equal(result.depth,result.N+result.K);
  assert.equal(result.counts[0],result.N);
  const back = verifyTree(clone(q),clone(result.certificate));
  assert.equal(back.ok,true,JSON.stringify(back.issue));
  assert.equal(back.status,result.status);
  if (expected) {
    assert.equal(result.counts.at(-1),result.counts.at(-2));
    assert.equal(result.size,back.graph.length);
    assert.equal(result.program,q.source+'\n'+result.tree);
    assert.ok(replay(result.program,clone(result.certificate.proof)).ok);
  } else {
    assert.equal(back.rank,result.rejectedAt);
    assert.equal(result.failureDepthBound,result.rejectedAt+result.K);
    assert.equal(result.counts.length,1+result.rejectedAt);
    assert.ok(result.counts.at(-1)<result.counts.at(-2));
  }
  return result;
}
function period(p) {
  const rows = [];
  for (let i=0; i<p; i++) rows.push('let a'+i+' = cell()');
  for (let i=0; i<p; i++) rows.push('assume identity(a'+i+') == a'+((i+1)%p));
  for (let i=0; i<p; i++) {
    const b = 'a'+((i+1)%p);
    rows.push('let x'+i+' = arrow(a'+i+', a'+i+')', 'let y'+i+' = arrow(a'+i+', a'+i+')',
      'assume compose(y'+i+', x'+i+') == '+b, 'assume compose(x'+i+', y'+i+') == '+b);
  }
  return rows;
}

test('原 39 题逐一重建并重放，正 20、负 19，断开周期的删除轮次恰为周期长', () => {
  let yes = 0, no = 0;
  function run(source,root,q,expected) {
    const r = answer(question(source,root,q),expected);
    if (r.status === 'proved') yes++;
    else no++;
    return r;
  }
  assert.equal(run(gamma,'x',periodic,true).size,6);
  for (const root of ['x','alpha','beta']) run(gamma,root,standard,false);
  run(abc,'a',periodic,true);
  run(abc,'a',standard,true);
  run(abc,'a',[single('R',3)],true);
  run(abc,'a',[{same:true,sides:[side('L',2),side('R',3)]}],true);
  run(two,'x',[pair(1,1),pair(2,2),pair(1,2)],true);
  run(two,'x',standard,false);
  const both = {same:true,sides:[side('L',1,1),side('R',1,2)]};
  run(separateAxes,'x',[both,pair(2,2),pair(1,2)],true);
  run(separateAxes,'x',[both,pair(1,1),pair(2,1)],false);
  run(split,'x',[{...pair(1),same:false}],true);
  run(split,'x',standard,false);
  run('let a = cell()\nlet z = identity(a)\nassume compose(z,z) == z','z',standard,false);
  for (let p=1; p<=12; p++) {
    const rows = period(p);
    assert.equal(run(rows.join('\n'),'x0',standard,true).size,p);
    assert.equal(run(rows.slice(0,-1).join('\n'),'x0',standard,false).rejectedAt,p);
  }
  assert.deepEqual([yes,no],[20,19]);
});

// The independent oracle uses no terms, equality closure, candidate table,
// cylinder implementation, or quotient deletion. On the cyclic presentation
// s=t=phase-1 and I=phase+1. The face d of a k-square supplies (k-d) at i-d.
// Slot d then visits phase i+1-d, and the top requires all squares 1 through k.
const systems = [
  standard, periodic, [pair(2)], [single('R',3)],
  [{same:true,sides:[side('L',1),side('R',2)]}],
  [{same:false,sides:[side('R',2,[1,2,0]),side('L',1,1)]},pair(1,1),pair(2,1)],
  [{same:true,sides:[side('L',3,[0,1,2,2,0]),side('R',2,[2,1,1])]},pair(2,1),pair(1,2)]
];
function phaseExample(n,mask) {
  const names = Array.from({length:n},(_,i) => 'a'+i);
  const phase = i => (i%n+n)%n;
  const rows = ['let '+names.join(', ')+' = cells()'];
  const axes = Array.from({length:n},() => new Set());
  for (const [i,x] of names.entries()) rows.push('assume identity('+x+') == '+names[phase(i+1)]);
  for (const [i,x] of names.entries()) for (let j=1; j<=3; j++) {
    if (!(mask & (1 << (3*i+j-1)))) continue;
    rows.push('assume compose('+x+', '+x+', axis='+j+') == '+x);
    for (let d=0; d<j; d++) axes[phase(i-d)].add(j-d);
  }
  function predicted(Q) {
    const seen = new Set([0]);
    for (const value of seen) {
      const i = value%n;
      for (const s of Q[Math.floor(value/n)].sides) {
        for (let j=1; j<=s.k; j++) if (!axes[i].has(j)) return 0;
        s.next.forEach((q,j) => seen.add(q*n+phase(i+1-Math.ceil(j/2))));
      }
    }
    return seen.size;
  }
  return {source:rows.join('\n'),predicted};
}
function sweep(n,masks) {
  let yes = 0, no = 0;
  for (const mask of masks) {
    const {source,predicted} = phaseExample(n,mask);
    for (const Q of systems) {
      const size = predicted(Q);
      const result = answer(question(source,'a0',Q),size>0);
      if (size>0) { assert.equal(result.size,size); yes++; }
      else no++;
    }
  }
  return [yes,no];
}
test('两相位的 64 种记录与七种谱共 448 题，逐题用相位算式独立核对', () => {
  assert.deepEqual(sweep(2,Array.from({length:64},(_,i)=>i)),[211,237]);
});
const tripleMasks = process.env.SHIRLEAN_EXHAUSTIVE === '1' ? Array.from({length:512},(_,i)=>i)
  : [0,1,4,7,8,28,58,79,85,121,135,195,218,257,273,292,321,345,400,435,479,493,510,511];
test('三相位区分前进与后退，逐题核对 ' + tripleMasks.length + ' 种记录与七种谱', () => {
  const [yes,no] = sweep(3,tripleMasks);
  assert.equal(yes+no,tripleMasks.length*7);
  assert.ok(yes && no);
});

function reject(result,status='invalid') {
  assert.equal(result.ok,false,JSON.stringify(result).slice(0,500));
  assert.equal(result.status,status,JSON.stringify(result.issue));
  assert.ok(result.issue?.message);
  assert.ok(!Object.hasOwn(result,'certificate'));
  assert.ok(!Object.hasOwn(result,'rejectedAt'));
}
test('同一胞在不同状态可各有记录，顺序可为右后左，深面局部可填仍须回溯', () => {
  // z has the same boundary as a and survives at axis 1 but neither z*a
  // nor a*z was recorded. The deeper slots must both backtrack to a.
  const source = ['let z,a = cells()', 'assume identity(a)==a', 'assume source(z)==a',
    'assume target(z)==a', 'assume compose(a,a,axis=2)==a', 'assume compose(z,z)==a'].join('\n');
  const Q = [pair(2,1),pair(1,1)];
  Q.forEach(q=>q.sides.reverse());
  const q = question(source,'a',Q);
  const r = answer(q,true);
  const {graph} = verifyTree(q,r.certificate);
  assert.deepEqual(graph.map(node=>node.x),['a','z','a']);
  assert.deepEqual(graph[0].sides.map(s=>s.side),['R','L']);
  assert.deepEqual(graph[0].sides[0].targets,['W1','W2','W2']);
  // The first available right candidate z has no matching left product.
  const q2 = question(split+'\nassume compose(x,y) == o','x',[{same:true,sides:[side('R',1),side('L',1)]}]);
  assert.match(answer(q2,true).tree,/node\(x, same=y,/);
});
test('保持原根的语法，自身等式不能改变根，零轴只能在两项同余时消去', () => {
  const source = fixed + '\nlet b = cell()\nassume b == a\nlet c = identity(b)';
  assert.match(answer(question(source,'b'),true).tree,/W0 = node\(b,/);
  assert.match(answer(question(source,'c'),true).tree,/W0 = node\(identity\(b\),/);
  assert.match(answer(question(source,'compose(a,b,axis=0)'),true).tree,/W0 = node\(b,/);
  assert.match(answer(question(source,'compose(a,a)'),true).tree,/W0 = node\(compose\(a, a\),/);
  answer(question(source+'\nlet d = bridge(a, b) # 无关但须形成','a'),true);
  answer(question('let a,b = cells()\nlet z = arrow(a,b)','z'),false);
  answer(question('let a = cell()\nlet f = identity(a)','a'),false);
  answer(question('let a = cell()\nlet f = identity(a)','f'),false);
  for (const q of [
    question('let a,b = cells()','compose(a,b,axis=0)'),
    question('let a,b = cells()','compose(a,b)'),
    question('let a,b = cells()\nlet f = compose(a,b)\nassume source(a) == target(b)'),
    question('let a,b = cells()\nlet f = compose(a,b,axis=0)\nassume a == b'),
    question('let a,b = cells()\nlet f = bridge(a,b)\nassume a == b'),
    question('let a = cell()\nassume compose(a,a) == a'),
    question('let a = cell()\nlet bad = absent'),
    question('let a = cell()\nlet a = cell()'),
    question(''), question(' # 注释'), question('let a = cell()','b'),
    ...['','   ','a;','a\nassume a == a','a\r','a\u2028','a//','a--','a#','a == a','a by refl(a)']
      .map(root=>question(fixed,root))
  ]) reject(searchTree(q));
  for (const tail of ['prove a == a','check a','tree T {\nT = node(a, same=a, left=[T], right=[T])\n}'])
    reject(searchTree(question(fixed+'\n'+tail)),'unsupported');
});
test('完整绑定原文、分支、位置与不可达状态，拒绝证书中偷加的可核验假设', () => {
  const q = question(gamma,'x',[...periodic,pair(2,3)]);
  const r = answer(q,true);
  const cert = r.certificate;
  const wrong = (change,old=cert) => {
    const z = clone(old);
    change(z);
    reject(verifyTree(q,z));
  };
  wrong(z=>{ z.question.source += '\n'; });
  wrong(z=>{ z.question.root = 'y'; });
  wrong(z=>{ z.question.spectrum[3].sides[1].next[0] = 1; });
  wrong(z=>{ z.baseProof.answers.pop(); });
  wrong(z=>{ z.proof.answers.pop(); });
  wrong(z=>{ z.proof.answers.push({proof:[]}); });
  wrong(z=>{ z.status = 'proved'; });
  wrong(z=>{ z.proof.library = {format:'shirlean/1',source:'',answers:[]}; });
  wrong(z=>{ z.tree = 'assume x == y\n'+z.tree; z.proof = elaborate(q.source+'\n'+z.tree,solve).certificate; });
  wrong(z=>{ z.tree += 'assume x == y\n'; z.proof = elaborate(q.source+'\n'+z.tree,solve).certificate; });
  for (const change of [
    z=>{ z.spectrum[0].sides.reverse(); },
    z=>{ z.spectrum[0].same=false; },
    z=>{ z.spectrum[1].sides[0].next[1]=0; },
    z=>{ z.spectrum[2].sides[1].next[3]=3; }
  ]) {
    const z = clone(cert);
    change(z.question);
    reject(verifyTree(z.question,z));
  }
  // Retargeting to an equal but syntactically different term is forbidden,
  // even when the baseline and the original tree separately check out.
  const x = question(fixed+'\nlet b = cell()\nassume a == b','b');
  const z = answer(x,true).certificate;
  z.tree = z.tree.replace('node(b,','node(a,');
  const old = elaborate(x.source+'\n'+z.tree,solve);
  assert.ok(old.ok);
  z.proof = old.certificate;
  reject(verifyTree(x,z));
});
test('部分模型须解释全部子项，排根必须有证，不能在同轮借用删除结论', () => {
  const q = question(split,'x');
  const r = answer(q,false);
  for (const change of [
    z=>{ z.model.products = []; },
    z=>{ z.model.lifts = []; },
    z=>{ z.model.names.pop(); },
    z=>{ z.model.faces[0][0] = 999; },
    z=>{ z.ranks[0].fill(0); },
    z=>{ z.ranks[0].pop(); },
    z=>{ z.ranks[0][0] = -1; },
    z=>{ z.proof.answers.pop(); },
    z=>{ z.model.products.push(z.model.products[0]); },
    z=>{ z.question.spectrum[0].same = false; },
    z=>{ z.question.source += '\nassume x == y'; }
  ]) {
    const z = clone(r.certificate);
    change(z);
    reject(verifyTree(q,z));
  }
  const z = clone(r.certificate);
  z.question.spectrum[0].same = false;
  reject(verifyTree(z.question,z));
  const p = question(period(3).slice(0,-1).join('\n'),'x0');
  const cut = answer(p,false).certificate;
  cut.ranks[0] = cut.ranks[0].map(rank => Math.min(2,rank));
  reject(verifyTree(p,cut));
});

test('非法谱、稀疏或动态字段、状态越界及未使用的错误行均无判定', () => {
  const q = question(fixed);
  for (const bad of [
    null,0,q.source,[q],{...q,tag:1},{...q,source:1},{...q,root:''},{...q,spectrum:undefined},
    ...[null,{},[],[{}],[null],new Array(1),[single('x')],[single('L',-1,[])],[single('R',1,1)],
      [{same:true,sides:[side('L',1)]}],[{same:1,sides:[]}],[{same:false,sides:[]}],
      [{same:false,sides:[side('L',1),side('L',2)]}],[{...pair(1),other:true}],
      [pair(1),single('R',2,[0,0])],[pair(1),single('R',2,[0,0,2])],
      [single('L',1,[false])],[single('L',1,[-0])],[single('R',2,[0,0,NaN])],
      [single('L',2,[0,0,0,0])],[single('L',1,new Array(1))],
      [single('L',1,Object.assign([0],{extra:1}))],
      [{same:false,sides:[{dir:'R',k:1,next:[0],side:'L'}]}],
      [{same:false,sides:[{dir:'L',k:0,next:[]}]}],
      [{same:false,sides:[{dir:'L',k:2.5,next:[0,0,0,0]}]}]
    ].map(spectrum=>({...q,spectrum}))
  ]) reject(searchTree(bad));
  let visits = 0;
  const accessor = Object.defineProperty({...q},'root',{get(){visits++;return 'a';}});
  reject(searchTree(accessor));
  assert.equal(visits,0);
  const {proxy,revoke} = Proxy.revocable(q,{});
  revoke();
  reject(searchTree(proxy));
  for (const opt of [null,{other:true},{work:0},{work:undefined},{work:Infinity},{work:NaN},{work:-1},{work:1.5}])
    reject(searchTree(q,opt));
});
test('状态、轴、程序、搜索工作量或重放工作量超限均不返回结论', () => {
  const q = question(fixed);
  for (const bad of [
    question(' '.repeat(LIMITS.source+1)), question(fixed,'a'.repeat(LIMITS.width+1)),
    question(fixed,'a',new Array(0xffffffff)), question(fixed,'a',[pair(LIMITS.cylinder+1)]),
    question(fixed,'a',Array.from({length:LIMITS.states+1},()=>pair(1))),
    question(fixed+'\n'+' '.repeat(LIMITS.source-fixed.length-1))
  ]) reject(searchTree(bad),'limit');
  answer(question('let a = cell()','a',[pair(LIMITS.cylinder)]),false);
  answer(question(fixed,'a',Array.from({length:LIMITS.states},()=>pair(1))),true);
  for (const problem of [q,question('let a = cell()'),question(gamma,'x',periodic)]) {
    const result = searchTree(problem);
    assert.ok(result.ok);
    reject(searchTree(problem,{work:1}),'limit');
    reject(verifyTree(problem,result.certificate,{work:1}),'limit');
    reject(searchTree(problem,{work:problem.source.length + problem.root.length + 8}),'limit');
  }
  const a = searchTree(q,{work:Number.MAX_SAFE_INTEGER});
  assert.equal(a.status,'proved');
  assert.deepEqual(a.certificate,searchTree(clone(q)).certificate);
});
