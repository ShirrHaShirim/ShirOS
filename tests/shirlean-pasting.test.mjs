import {check,replay} from '../src/shiros/apps/web/shirlean/index.mjs';
import {parse} from '../src/shiros/apps/web/shirlean/syntax.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { planPasting, verifyPasting, pastingSource, replayPastingSource } from '../src/shiros/apps/web/shirlean/axis-pasting.mjs';
import { auditExtension } from '../src/shiros/apps/web/shirlean/axis-extension.mjs';

const Z = 'z', I = t => ['I', t], C = (k, a, b = a) => [k, a, b];
const e = I(Z), E = I(e), f = C(1, e), D = C(1, E);
const X = I(f), Y = C(2, E), locked = C(1, I(X)), moved = C(1, I(Y));
const P = C(2, E, C(1, E, D)), Q = C(2, D);
const json = JSON.stringify, copy = x => JSON.parse(json(x));
const cert = (a, b, mode, nodes) => ({ format: 'shirmath/raw/1', input: [a,b], mode, nodes });
const repeat = (n, f, x) => { while (n-- > 0) x = f(x); return x; };

// Direct j-fold projection. At the main boundary take the right child's
// projection. No dependency on axisTable, the join planner or its rewriter.
function face(t, j) {
  if (!j) return t;
  assert.notEqual(t, Z);
  const [k, a, b] = t;
  if (k === 'I') return face(a, j-1);
  return j >= k ? face(b, j) : C(k-j, face(a,j), face(b,j));
}
function height(t) {
  if (t === Z) return 0;
  if (t[0] === 'I') return 1 + height(t[1]);
  const [k, a, b] = t, d = height(a);
  assert.equal(d, height(b));
  assert.ok(Number.isInteger(k) && k >= 1 && k <= d);
  assert.deepEqual(face(a,k), face(b,k));
  return d;
}
function inspect(r, a, b) {
  const seen = new Set([r.root]);
  let total = 0;
  assert.equal(r.root, r.rows.length-1);
  assert.deepEqual([r.rows.at(-1).left,r.rows.at(-1).right], [a,b]);
  for (let i = r.root; i >= 0; i--) {
    const t = r.rows[i], d = height(t.left);
    assert.ok(seen.has(i));
    assert.equal(t.id, i);
    for (const j of t.refs) { assert.ok(j >= 0 && j < i); seen.add(j); }
    assert.equal(t.height, d);
    assert.equal(height(t.right), d);
    const first = Array.from({length:d+1}, (_,j)=>j).find(j=>
      json(face(t.left,j)) === json(face(t.right,j)));
    assert.equal(t.rho, first);
    assert.equal(t.order, Math.max(1,first));
    total += t.order;
  }
  assert.equal(r.initial, total);
}

function run(a, b, mode, rungs=0, c=planPasting(a,b,mode).certificate) {
  const input = copy(c), options = {rungs};
  const verified = verifyPasting(a,b,mode,input);
  inspect(verified,a,b);
  const doc = pastingSource(a,b,mode,input,options);
  assert.deepEqual(input,c);
  const regenerated = replayPastingSource(a,b,mode,copy(c),doc.source,options);
  assert.deepEqual(regenerated,doc);
  assert.doesNotMatch(doc.source,/^assume /m);
  assert.equal(doc.initial,verified.initial);
  const n = verified.rows.at(-1).order;
  const inverseNodes = n*(2**rungs-1);
  assert.equal(doc.count, doc.initial + 3*inverseNodes);
  assert.equal(doc.plan.length,doc.count);
  assert.equal(doc.tubes.length,verified.rows.length);
  for (const role of ['candidate','left','right'])
    assert.equal(doc.plan.filter(t=>t.role===role).length,inverseNodes);
  const lines = doc.source.split('\n');
  for (const {id,order,A,B,slots,line} of doc.tubes) {
    assert.equal(order,verified.rows[id].order);
    assert.equal(slots.length,2*order-1);
    assert.equal(new Set(slots).size,order);
    for (let j=1;j<order;j++) assert.equal(slots[2*j-1],slots[2*j]);
    assert.equal(lines[line-1],`cylinder(${A}, ${B}, [${slots.join(', ')}], axis=${order})`);
    for (const ref of verified.rows[id].refs) assert.ok(doc.tubes[ref].line < line);
  }
  const steps = [...parse(doc.source)];
  assert.equal(steps.filter(t=>t.kind==='cylinder').length,doc.tubes.length+2*inverseNodes);
  const readings = auditExtension(steps,mode);
  assert.equal(readings.count,doc.count);
  assert.equal(readings.highest,height(a)+1+rungs);
  assert.deepEqual(readings.names.map(x=>[x.line,x.name]),doc.plan.map(x=>[x.line,x.name]));
  const result = check(doc.source);
  assert.ok(result.ok,json(result.issue));
  assert.equal(result.stats.conditions,2*doc.count);
  const log = replay(doc.source,copy(result.certificate));
  assert.ok(log.ok,json(log.issue));
  assert.deepEqual(log.stats,result.stats);
  return doc;
}

test('原表局部比较、反向、续写和两种移根方向均能单独回放', () => {
  const g=C(1,e,f), h=C(1,f,e);
  for (const [tag,a,b,m] of [
    ['swap',g,h,'M'], ['assoc',h,g,'M'], ['back',g,h,'M'],
    ['square',C(1,Y),C(2,D),'M'], ['push',X,Y,'M'],
    ['shift',Q,P,'N'], ['unshift',P,Q,'N']
  ]) {
    run(a,b,m,0,cert(a,b,m,[[tag,a]]));
    run(b,a,m,0,cert(b,a,m,[[tag,a],['flip',0]]));
  }
  const loop=cert(X,X,'M',[['push',X],['flip',0],['chain',0,1]]);
  assert.equal(run(X,X,'M',1,loop).initial,3);
  // The intermediate tree must match literally. The two tube orders need
  // not match: I(g) -> I(h) uses two faces, then the push uses just one.
  const target=C(2,I(f),E);
  const path=[['swap',g],['lift',0],['push',I(h)],['chain',1,2]];
  const mixed=cert(I(g),target,'M',path);
  assert.deepEqual(run(I(g),target,'M',0,mixed).tubes.map(x=>x.order),[1,2,1,2]);
  const nonliteral=copy(mixed);
  nonliteral.nodes[2][1]=I(g);
  assert.throws(()=>verifyPasting(I(g),target,'M',nonliteral),{code:'proof'});
});

test('必须同时换两支。同一个比较可占两处，任一单侧替换都未形成', () => {
  for (const m of ['M','N']) {
    const canonical=cert(locked,moved,m,[['push',X],['lift',0],['pair',1,1,1]]);
    const doc=run(locked,moved,m,1,canonical);
    assert.equal(doc.initial,5);
    assert.equal(doc.count,11);
    assert.deepEqual(doc.rows.map(x=>x.order),[1,2,2]);
    assert.deepEqual(doc.rows.at(-1).refs,[1,1]);
    assert.ok(run(locked,moved,m).rows.some(x=>x.op[0]==='pair'));
    run(moved,locked,m,1);
    for (const [u,v] of [[I(X),I(Y)],[I(Y),I(X)]]) {
      const bad=C(1,u,v);
      assert.throws(()=>planPasting(bad,bad,m), {code:'faces'});
      assert.throws(()=>verifyPasting(bad,bad,m,cert(bad,bad,m,[['same',bad]])), {code:'faces'});
    }
    for (const [i,j] of [[1,2],[2,1]]) {
      const one=cert(locked,moved,m,[['push',X],['lift',0],['same',I(X)],['pair',1,i,j]]);
      assert.throws(()=>verifyPasting(locked,moved,m,one),{code:'faces'});
    }
  }
});

test('四叶例在 M 中不同，在 N 中可移根。同乘后 M 的每个旧根也须形成', () => {
  assert.throws(()=>planPasting(P,Q,'M'),{code:'class'});
  assert.throws(()=>planPasting(Q,P,'M'),{code:'class'});
  const plus=run(P,Q,'N',2);
  run(Q,P,'N',1);
  assert.throws(()=>auditExtension(parse(plus.source),'M'),{code:'value'});
  // Directly substitute for the entire E at each leaf of the given flat tree.
  const timesD=t=>json(t)===json(E)?D:C(t[0],timesD(t[1]),timesD(t[2]));
  const a=timesD(P), b=timesD(Q);
  for (const [l,r] of [[a,b],[b,a]]) {
    const log=run(l,r,'M');
    assert.ok(log.rows.some(n=>n.op[0]==='square'));
    assert.ok(!log.rows.some(n=>['shift','unshift'].includes(n.op[0])));
    run(l,r,'N');
  }
});

test('独叶和相同项的首次相合在零阶，所列筒取第一阶。逐层复算逆的前缀', () => {
  for (const m of ['M','N']) for (const j of [0,1,2,3]) {
    const t=run(Z,Z,m,j);
    assert.equal(t.rows[0].rho,0);
    assert.equal(t.tubes[0].order,1);
    assert.equal(t.count,3*2**j-2);
  }
  run(I(f),I(f),'M',2);
  run(I(I(X)),I(I(Y)),'M',1);
});

test('不合型的移根、方格或轴号不能借条件补齐，错误种类分开', () => {
  for (const [tag,t] of [['shift',C(2,D,Y)],['unshift',C(2,Y,D)]]) {
    assert.equal(height(t),2);
    assert.throws(()=>verifyPasting(t,t,'N',cert(t,t,'N',[[tag,t]])),{code:'faces'});
    assert.throws(()=>verifyPasting(t,t,'M',cert(t,t,'M',[[tag,t]])),{code:'certificate'});
  }
  const bad=C(1,C(2,E,Y),C(2,Y,E));
  for(const m of ['M','N']) {
    assert.throws(()=>planPasting(bad,bad,m),{code:'faces'});
    assert.throws(()=>planPasting(C(2,e),e,m),{code:'faces'});
    assert.throws(()=>planPasting(C(1,e,E),e,m),{code:'faces'});
    assert.throws(()=>planPasting(e,E,m),{code:'depth'});
    assert.throws(()=>planPasting(C(0,e),e,m),{code:'shape'});
    assert.throws(()=>planPasting(repeat(13,I,Z),Z,m),{code:'limit'});
  }
  assert.throws(()=>planPasting(Z,Z,'raw'),{code:'mode'});
  for (const malformed of [null,true,0,'x',['I'],['I',Z,Z],['2',E,E],[1.5,E,E]])
    assert.throws(()=>planPasting(malformed,Z),{code:'shape'});
});

test('原题、方向、引用、公共项、许可的表和原稿与证书逐项绑定', () => {
  const c=cert(X,Y,'M',[['push',X]]);
  for(const patch of [
    {input:[Y,X]}, {mode:'N'}, {format:'wrong'}, {extra:true}, {nodes:[]},
    {nodes:[['push',X],['flip',0]]}, {nodes:[['push',X],['same',X]]},
    {nodes:[['same',Z],['push',X]]}, {nodes:[['flip',0]]},
    {nodes:[['flip',1],['push',X]]}, {nodes:[['push',X,0]]},
    {nodes:[['push',X],['chain',0,0]]}, {nodes:[['given',X,Y]]},
    {nodes:[['same',X],['pair',1,0,-1]]},
  ]) assert.throws(()=>verifyPasting(X,Y,'M',{...c,...patch}),{code:'proof'});
  assert.throws(()=>verifyPasting(Q,P,'M',cert(Q,P,'M',[['shift',Q]])),{code:'certificate'});
  const cycle=copy(c); cycle.nodes.push(cycle);
  assert.throws(()=>verifyPasting(X,Y,'M',cycle),{code:'proof'});
  const transient=copy(c);
  let reads=0;
  Object.defineProperty(transient.nodes[0],0,{get(){return ++reads===1?'push':'swap';}});
  assert.deepEqual(verifyPasting(X,Y,'M',transient).certificate,c);
  assert.equal(reads,1);
  const doc=run(locked,moved,'M',1), src=doc.source, proof=doc.certificate;
  const exact=s=>replayPastingSource(locked,moved,'M',proof,s,{rungs:1});
  assert.throws(()=>replayPastingSource(locked,moved,'M',proof,src,{rungs:0}),{code:'proof'});
  for(const rungs of [-1,0.5,4])
    assert.throws(()=>pastingSource(locked,moved,'M',proof,{rungs}),{code:'limit'});
  const omit=src.split('\n').filter((_,i)=>i!==doc.plan.find(x=>x.role==='face').line-2).join('\n');
  assert.ok(check(omit).ok);
  assert.throws(()=>auditExtension(parse(omit),'M'),{code:'guard'});
  const inject=src+'assume z == z\n';
  assert.ok(check(inject).ok);
  assert.throws(()=>auditExtension(parse(inject),'M'),{code:'extension'});
  const [top,u]=doc.tubes.at(-1).slots;
  const switched=src.replace(`[${top}, ${u}, ${u}]`,`[${u}, ${top}, ${u}]`);
  assert.equal(check(switched).ok,false);
  for (const s of [src+' ',omit,inject,switched]) assert.throws(()=>exact(s),{code:'proof'});
  const forged=copy(check(src).certificate);
  forged.answers.pop();
  assert.equal(replay(src,forged).issue.code,'certificate');
});

test('区分 4096 行的合法长链、超过行数的证明和超过稿件长度的呈示', () => {
  const nodes=[['same',Z], ...Array.from({length:4095},(_,i)=>['flip',i])];
  const c=cert(Z,Z,'M',nodes);
  assert.equal(verifyPasting(Z,Z,'M',c).initial,4096);
  assert.throws(()=>pastingSource(Z,Z,'M',c),{code:'limit'});
  nodes.push(['flip',4095]);
  assert.throws(()=>verifyPasting(Z,Z,'M',c),{code:'limit'});
  assert.throws(()=>verifyPasting(Z,Z,'M',cert(Z,Z,'M',[])),{code:'proof'});
  const full=repeat(6,t=>C(1,t),E);  // exactly 64 leaves and 255 nodes
  assert.equal(planPasting(full,full).initial,1);
  const overSize=repeat(6,t=>C(1,t),I(E));
  const overLeaves=repeat(64,t=>C(1,e,t),e);
  for (const t of [overSize,overLeaves])
    assert.throws(()=>planPasting(t,t),{code:'limit'});
});

// All local rewrites preserve both height and the number of z occurrences.
// Enumerate the COMPLETE corresponding finite component before taking any
// quotient. Joining roots by child components permits a simultaneous
// replacement even when neither single replacement would form.
function allTrees() {
  const memo=new Map();
  function trees(d,n) {
    const key=d+':'+n;
    if (memo.has(key)) return memo.get(key);
    const group=d ? trees(d-1,n).map(I) : n===1 ? [Z] : [];
    if (d) for (let j=1;j<n;j++)
      for (const a of trees(d,j)) for (const b of trees(d,n-j))
        for (let k=1;k<=d;k++)
          if (json(face(a,k))===json(face(b,k))) group.push(C(k,a,b));
    memo.set(key,group);
    return group;
  }
  return trees;
}

// Only one orientation of each axiom is needed. The edges are undirected.
// Lookup in the raw universe rejects a rule whose other end fails to form.
function* neighbors(t, mode) {
  if (t===Z) return;
  const [k,a,b]=t;
  if (k==='I') {
    if (a.length===3) yield C(a[0]+1,I(a[1]),I(a[2]));
    return;
  }
  yield C(k,b,a);
  if (a[0]===k) yield C(k,a[1],C(k,a[2],b));
  if (a.length===3 && b[0]===a[0])
    yield C(a[0],C(k,a[1],b[1]),C(k,a[2],b[2]));
  if (mode==='N' && a.length===3 && a[0]<k &&
      json(face(a[1],a[0]))===json(face(b,a[0])))
    yield C(k,a[1],C(a[0],a[2],b));
}
function components(mode) {
  const trees=allTrees(), classes=new Map(), done=new Set();
  let serial=0;
  function partition(d,n) {
    const group=trees(d,n), key=d+':'+n;
    if (done.has(key)) return group;
    if (d) partition(d-1,n);
    for (let i=1;i<n;i++) partition(d,i);
    const graph=new Map(group.map(t=>[json(t),[]])), shapes=new Map();
    function edge(x,y) {
      if (!graph.has(y)) return;
      graph.get(x).push(y); graph.get(y).push(x);
    }
    for (const t of group) {
      const x=json(t);
      for (const u of neighbors(t,mode)) edge(x,json(u));
      if (t===Z) continue;
      const ids=t.slice(1).map(u=>classes.get(json(u)));
      assert.ok(ids.every(Number.isInteger));
      const shape=json([t[0],...ids]);
      if (shapes.has(shape)) edge(x,shapes.get(shape));
      else shapes.set(shape,x);
    }
    for (const x of graph.keys()) if (!classes.has(x)) {
      const todo=[x]; serial++;
      while (todo.length) {
        const y=todo.pop();
        if (classes.has(y)) continue;
        classes.set(y,serial);
        todo.push(...graph.get(y));
      }
    }
    done.add(key);
    return group;
  }
  return {partition, same:(a,b)=>classes.get(json(a))===classes.get(json(b))};
}

test('直接枚举原树、局部比较和双输入闭包，逐对交叉检查 M 与 N', () => {
  let pairs=0, yes=0, no=0, samples=0;
  for(const m of ['M','N']) {
    const oracle=components(m);
    for (const [d,max] of [[0,1],[1,4],[2,4],[3,3],[4,2]]) {
      for (let n=1;n<=max;n++) {
        const group=oracle.partition(d,n);
        for (const a of group) for (const b of group) {
          const expected=oracle.same(a,b);
          pairs++;
          if (!expected) {
            assert.throws(()=>planPasting(a,b,m),{code:'class'},json([m,a,b]));
            no++;
          } else {
            const r=planPasting(a,b,m);
            assert.deepEqual([r.rows.at(-1).left,r.rows.at(-1).right],[a,b]);
            if (yes%131===0) { run(a,b,m,0,r.certificate); samples++; }
            yes++;
          }
        }
      }
    }
  }
  assert.deepEqual({pairs,yes,no,samples},{pairs:6058,yes:1894,no:4164,samples:15});
  console.log({pairs,yes,no,samples});
});

test('各重面只添名一次，任一被省去的比较都从实际筒中逐位读回', () => {
  const cases = [
    [locked, moved, 'M', 1, 5, 3, 2],
    [repeat(9,I,X), repeat(9,I,Y), 'M', 0, 55, 10, 1],
    [repeat(10,I,X), repeat(10,I,Y), 'M', 0, 66, 11, 1],
    [P, Q, 'N', 1, 2, 2, 2],
    [P, P, 'M', 0, 1, 1, 1]
  ];
  for (const [a,b,mode,rungs,initial,cost,maximal] of cases) {
    const opt={compact:true,rungs}, {certificate}=planPasting(a,b,mode);
    const d=pastingSource(a,b,mode,certificate,opt);
    assert.deepEqual([d.initial,d.written,d.tubes.length],[initial,cost,maximal]);
    const triples=new Map(),names=new Map();
    assert.equal(d.coverage.read.length,d.rows.length);
    for(const row of d.rows) {
      const {id,owner,depth,order}=d.coverage.read[row.id];
      const container=d.rows[owner], tube=d.tubes.find(t=>t.id===owner);
      assert.deepEqual([id,order,depth],[row.id,row.order,container.order-row.order]);
      assert.deepEqual([face(container.left,depth),face(container.right,depth)],[row.left,row.right]);
      assert.ok(tube);
      for(let j=0;j<order;j++) {
        const k=j+depth, label=json([face(row.left,j),face(row.right,j),order-j]);
        const u=tube.slots[k?2*k-1:0];
        if(k)assert.equal(u,tube.slots[2*k]);
        if(triples.has(label))assert.equal(u,triples.get(label));
        if(names.has(u))assert.equal(label,names.get(u));
        triples.set(label,u); names.set(u,label);
      }
    }
    assert.equal(triples.size,cost);
    assert.equal(names.size,cost);
    assert.equal(d.count,cost+3*(2**rungs-1)*d.rows.at(-1).order);
    const c=check(d.source);
    assert.ok(c.ok,json(c.issue));
    assert.equal(c.stats.conditions,2*d.count);
    assert.ok(replay(d.source,copy(c.certificate)).ok);
    assert.equal(auditExtension(parse(d.source),mode).count,d.count);
    const again=replayPastingSource(a,b,mode,copy(certificate),d.source,opt);
    assert.deepEqual(again.coverage,d.coverage);
    assert.throws(()=>replayPastingSource(a,b,mode,certificate,d.source+' ',opt),{code:'proof'});
  }
});
