import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildForestProof, verifyForestProof, proveForestRoutes, verifyForestRoutes,
  forestShirSource, forestShirRow, forestShirRows
} from '../src/shiros/apps/web/shirlean/forest-proof.mjs';
import {check,replay} from '../src/shiros/apps/web/shirlean/index.mjs';

const copy=x=>JSON.parse(JSON.stringify(x));
const graph=(n,arcs)=>({
  vertices:Array.from({length:n},(_,i)=>'v'+i),
  edges:arcs.map(([a,b],i)=>({id:'e'+(i+1),from:'v'+a,to:'v'+b}))
});
const cycle=n=>graph(n,Array.from({length:n},(_,i)=>[i,(i+1)%n]));
function reject(result,pattern=/./){
  assert.equal(result.ok,false);
  assert.match(result.error,pattern);
}
function checkSource(source) {
  assert.doesNotMatch(source,/^assume /m);
  const result=check(source);
  assert.equal(result.ok,true,JSON.stringify(result.issue));
  const back=replay(source,copy(result.certificate));
  assert.equal(back.ok,true,JSON.stringify(back.issue));
  assert.deepEqual(back.stats,result.stats);
  return result;
}
function pairProof(g,c,a,b) {
  const proof=copy(proveForestRoutes(g,c,a,b));
  const replayed=verifyForestRoutes(g,c,a,b,proof);
  assert.equal(replayed.ok,true,replayed.error);
  return proof;
}

function rotations(n) {
  function words(i,j) {
    if(i===j) return [i];
    const rows=[];
    for(let k=i;k<j;k++)for(const a of words(i,k))for(const b of words(k+1,j))rows.push([a,b]);
    return rows;
  }
  function at(t) {
    if(!Array.isArray(t))return [];
    const [a,b]=t;
    return [
      ...(Array.isArray(a)?[[a[0],[a[1],b]]]:[]),
      ...at(a).map(x=>[x,b]),
      ...at(b).map(x=>[a,x])
    ];
  }
  const trees=words(1,n);
  const ids=new Map(trees.map((t,i)=>[JSON.stringify(t),i]));
  return graph(trees.length,trees.flatMap((t,i)=>at(t).map(x=>[i,ids.get(JSON.stringify(x))])));
}

test('A single loop uses just one new pair, including the back direction from the earlier product row',()=>{
  const g=cycle(1), c=buildForestProof(g);
  assert.deepEqual(verifyForestProof(g,copy(c)),{
    ok:true,vertices:1,edges:1,components:1,rank:1,representatives:1,
    products:1,leaves:3,structuralPairs:4,steps:8
  });
  assert.deepEqual(c.basis.filter(row=>row[0]===5),[[5,1,[0]]]);
  assert.equal(c.leaves[2][1].length,6);
  assert.deepEqual(c.leaves[2][1][1],[3,-(c.basis.length+1)]);
  const inspection=pairProof(g,c,[[1,1],-1],[[0],[1,-1]]);
  assert.equal(inspection.calls.length,10);
  checkSource(forestShirSource(g,c,inspection));
  checkSource(forestShirRow(g,c,'leaf',3));
});

test('Empty steps, opposite edge orientations, parallel edges and isolated vertices',()=>{
  const g=graph(5,[[1,0],[0,1],[1,1],[2,3]]),c=buildForestProof(g);
  const summary=verifyForestProof(g,c);
  assert.equal(summary.ok,true,summary.error);
  assert.equal(summary.rank,2);
  assert.equal(summary.components,3);
  assert.equal(summary.leaves,13);
  assert.equal(summary.products,17);
  assert.equal(summary.representatives,9);
  pairProof(g,c,[4],[[4],[4]]);
  pairProof(g,c,[[-1,3],1],[2,-2]);
  pairProof(g,c,[-4,4],[3]);
  assert.throws(()=>proveForestRoutes(g,c,[0],[4]),/同起讫/);
  assert.throws(()=>proveForestRoutes(g,c,[1,2],4),/同起讫/);
  assert.throws(()=>proveForestRoutes(g,c,[1,4],[1]),/不相接/);
  const loops=graph(1,Array.from({length:5},()=>[0,0]));
  assert.equal(verifyForestProof(loops,buildForestProof(loops)).rank,5);
});

test('No edges still requires every empty step and every empty product',()=>{
  const g=graph(4,[]), c=buildForestProof(g), r=verifyForestProof(g,c);
  assert.equal(r.rank,0);
  assert.equal(r.components,4);
  assert.equal(r.leaves,4);
  assert.equal(r.products,4);
  assert.equal(r.structuralPairs,4);
  pairProof(g,c,[2],[[[2],[2]],[2]]);
});

test('Five-cycle: every root of arbitrarily placed parentheses is reused from a fixed table',()=>{
  const g=cycle(5),c=buildForestProof(g),previous=JSON.stringify(c);
  const v=verifyForestProof(g,c);
  assert.equal(v.rank,1);
  assert.equal(v.products,125);
  const L=[[[1,2],3],[4,5]], R=[-5,[-4,[-3,[-2,-1]]]];
  const proof=pairProof(g,c,L,R);
  assert.equal(proof.calls.length,18);
  assert.equal(JSON.stringify(c),previous);
  const nonTree=c.basis.find(row=>row[0]===5)[1];
  checkSource(forestShirRow(g,c,'leaf',5+2*nonTree));
  const longest=c.products.reduce((k,row,i)=>row[3].length>c.products[k][3].length?i:k,0);
  checkSource(forestShirRow(g,c,'product',longest+1));
  assert.throws(()=>forestShirSource(g,c),/单稿范围/);
  const local=pairProof(g,c,[1,[2,3]],[[1,2],3]);
  assert.equal(local.calls.length,10);
});

test('All rotations on five leaves give 14 vertices, 21 edges, 8 extra pairs and 2744 products',()=>{
  const g=rotations(5),c=buildForestProof(g);
  const summary=verifyForestProof(g,copy(c));
  assert.equal(summary.ok,true,summary.error);
  assert.equal(summary.vertices,14);
  assert.equal(summary.edges,21);
  assert.equal(summary.rank,8);
  assert.equal(summary.components,1);
  assert.equal(summary.products,2744);
  assert.equal(summary.leaves,56);
  assert.equal(summary.representatives,196);
  assert.equal(c.forest.length,13);
  assert.ok(JSON.stringify(c).length<2000000);
  const [,e,R]=c.basis.find(b=>b[0]===5);
  pairProof(g,c,e,R);
  checkSource(forestShirRow(g,c,'leaf',g.vertices.length+2*e));
  const longest=c.products.reduce((k,row,i)=>row[3].length>c.products[k][3].length?i:k,0);
  checkSource(forestShirRow(g,c,'product',longest+1));
});

test('The checker accepts a different proof and basis numbering, independently of the builder',()=>{
  const g=cycle(3),c=buildForestProof(g), k=c.basis.length;
  const ops=c.products[0][3];
  const [pos,ref]=ops[0];
  ops.push([pos,-ref],[pos,ref]);
  c.basis.reverse();
  for(const row of [...c.products,...c.leaves]) for(const op of row.at(-1)){
    const i=Math.abs(op[1]);
    if(i<=k) op[1]=Math.sign(op[1])*(k+1-i);
  }
  assert.equal(verifyForestProof(g,c).ok,true);
  const q=pairProof(g,c,[1,2],-3);
  checkSource(forestShirSource(g,c,q));

  // Switch between the two parallel edges without changing the fixed problem graph.
  // The second edge is a valid spanning tree, although BFS always picks the first.
  const h=graph(2,[[0,1],[0,1]]), d=buildForestProof(h);
  const flip=t=>Array.isArray(t)?(t.length===1?t:t.map(flip)):Math.sign(t)*(3-Math.abs(t));
  assert.deepEqual(d.forest,[1]);
  d.forest=[2];
  d.representatives=d.representatives.map(([u,v,t])=>[u,v,flip(t)]);
  d.basis=d.basis.map(([k,A,B])=>[k,flip(A),flip(B)]);
  d.leaves=[0,1,4,5,2,3].map(i=>[flip(d.leaves[i][0]),d.leaves[i][1]]);
  assert.equal(verifyForestProof(h,d).ok,true);
  checkSource(forestShirSource(h,d,pairProof(h,d,1,2)));
});

test('Reject missing, reordered and copied rows even when no target happens to use them',()=>{
  const g=cycle(3),orig=buildForestProof(g);
  for(const change of [
    c=>c.forest.pop(),c=>c.forest.push(1),c=>c.forest[1]=c.forest[0],
    c=>c.representatives.pop(),c=>c.representatives[0][2]=[1,-1],
    c=>c.representatives[1][2]=[0],c=>c.representatives[1][2]=[1,[-1,1]],
    c=>c.leaves.pop(),c=>c.leaves.reverse(),c=>c.leaves[1]=c.leaves[0],
    c=>c.products.pop(),c=>c.products[0]=c.products[1],c=>c.products[1][1]=2,
    c=>c.products[1][3]=[],c=>c.products.push(c.products[0]),c=>c.basis.pop(),
    c=>c.basis.push(c.basis[0]),c=>c.basis.push([2,[[0],[1,-1]],[1,-1]]),
    c=>c.graph[0][0]='different',c=>c.format='shirmath/forest/99',c=>c.claim=true
  ]) {
    const c=copy(orig);change(c);reject(verifyForestProof(g,c));
  }
  const changed=copy(g);changed.edges[0].id='different';
  reject(verifyForestProof(changed,orig),/图与题目/);
});

test('Reject wrong turns, cancellation at a wrong position and unauthorized new pairs',()=>{
  const g=cycle(5), orig=buildForestProof(g);
  const bad=edit=>{const c=copy(orig); edit(c);reject(verifyForestProof(g,c))};
  bad(c=>{const rule=c.basis.find(r=>r[0]===1);rule[2]=rule[1]});
  bad(c=>{const rule=c.basis.find(r=>r[0]===4);rule[1]=[rule[1][0],rule[1][0]]});
  bad(c=>{const rule=c.basis.find(r=>r[0]===5);rule[1]=-rule[1]});
  bad(c=>{const rule=c.basis.find(r=>r[0]===5);rule[2]=rule[1]});
  bad(c=>{c.basis.push([5,1,1])});
  bad(c=>{c.basis[0][0]=42});
  bad(c=>{c.basis[0][0]=3.5});
  bad(c=>{c.basis[0][1]=0});
  bad(c=>{c.basis[0][1]=999});
  bad(c=>{c.basis[0][1]='1'});
  bad(c=>{c.basis[0][1]=[5]});
  bad(c=>{c.leaves.at(-1)[0]=99});
  bad(c=>{c.products[0][3][0][0]=0});
  bad(c=>{c.products[0][3][0][0]=2});
  bad(c=>{c.products[0][3][0][1]=0});
  bad(c=>{c.products[0][3][0][1]*=-1});
  bad(c=>{const i=c.basis.findIndex(r=>r[0]===4)+1;
    const op=c.products.flatMap(row=>row[3]).find(([,ref])=>ref===i);op[0]*=2});
  bad(c=>{const i=c.basis.findIndex(r=>r[0]===5)+1;
    c.products[0][3].unshift([1,i])});
  bad(c=>{const row=c.leaves.find(([x,ops])=>x<0&&ops.length);row[1].splice(1,1)});
});

test('A product cannot cite itself or a later product, and leaves cannot invent references',()=>{
  const g=cycle(3),c=buildForestProof(g);
  for(const ref of [1,2,c.products.length,c.products.length+1]){
    const bad=copy(c);bad.products[0][3]=[[1,c.basis.length+ref]];
    reject(verifyForestProof(g,bad),/未证乘法行/);
  }
  const bad=copy(c);
  bad.leaves[0][1]=[[1,c.basis.length+c.products.length+1]];
  reject(verifyForestProof(g,bad),/越界引用/);
  assert.throws(()=>forestShirRow(g,bad,'product',1),/越界引用/);
});

test('Goal replay checks strictly earlier child calls and both actual endpoint trees',()=>{
  const g=cycle(3),c=buildForestProof(g);
  const L=[1,2],R=[-3,[2]];
  const orig=pairProof(g,c,L,R);
  for(const change of [
    q=>q.calls.pop(),q=>q.calls.push([0,1]),q=>q.calls[0][1]=999,
    q=>q.calls[2][1]=3,q=>q.calls[2][1]=6,q=>q.calls[2][2]=q.calls[2][1],
    q=>q.calls[2][3]=1,q=>q.calls[2][3]=0,q=>q.forward.reverse(),
    q=>q.backward.reverse(),q=>q.backward[0]*=-1,q=>q.left=-3,q=>q.right=[0],
    q=>q.calls[0].push(9),q=>q.format='wrong',q=>q.extra=[]
  ]) {
    const bad=copy(orig);change(bad);reject(verifyForestRoutes(g,c,L,R,bad));
  }
  reject(verifyForestRoutes(g,c,-3,R,orig));
  reject(verifyForestRoutes(g,c,R,L,orig));
  const fake=copy(orig);fake.left=R;fake.right=L;
  reject(verifyForestRoutes(g,c,R,L,fake));
});

test('Both full tables and all actual query arrows pass the frozen kernel on small graphs',()=>{
  for(const g of [cycle(1),graph(2,[[0,1]]),graph(2,[[0,1],[0,1]]),cycle(3)]){
    const c=buildForestProof(g),q=pairProof(g,c,[0],[1,-1]);
    const full=forestShirSource(g,c,q);
    assert.equal((full.match(/^\/\/ 乘法行 /gm)??[]).length,c.products.length);
    assert.equal((full.match(/^\/\/ 单步行 /gm)??[]).length,c.leaves.length);
    const result=checkSource(full);
    assert.ok(result.stats.goals>=2*(c.products.length+c.leaves.length+1));
    assert.equal(result.stats.conditions,2*(g.vertices.length-1+2*g.edges.length+2*c.basis.length));
    const bad=copy(q); bad.calls[0][1]=999;
    assert.throws(()=>forestShirSource(g,c,bad),/行号/);
  }
});

test('Reject malformed graphs, sparse arrays, accessors, excessive nesting and invalid selections',()=>{
  const g=cycle(2),c=buildForestProof(g);
  for(const bad of [
    graph(0,[]),graph(25,[]),graph(1,Array.from({length:129},()=>[0,0])),
    {vertices:['a','a'],edges:[]},{vertices:['a'],edges:[{id:'e',from:'a',to:'b'}]},
    {vertices:['a'],edges:Array(2).fill({id:'e',from:'a',to:'a'})},null,false,{},[],
    {vertices:['a'],edges:new Array(5)}
  ]){assert.throws(()=>buildForestProof(bad));reject(verifyForestProof(bad,c))}
  const cyclic=[];cyclic.push(cyclic);
  for(const t of [0,-0,-99,'1',[],[-1],[0,0,0],cyclic,1.5,null,undefined])
    assert.throws(()=>proveForestRoutes(g,c,t,[0]));
  let read=0;
  const wrong=copy(c);Object.defineProperty(wrong,'leaves',{get(){read++;return c.leaves}});
  reject(verifyForestProof(g,wrong));assert.equal(read,0);
  const q=proveForestRoutes(g,c,[0],[0]);
  Object.defineProperty(q,'left',{get(){read++;return [0]}});
  assert.throws(()=>forestShirSource(g,c,q));assert.equal(read,0);
  assert.throws(()=>forestShirRow(g,c,'leaf',0));
  assert.throws(()=>forestShirRow(g,c,'product',999));
  assert.throws(()=>forestShirRow(g,c,'bad',1));
});

test('A reproducible family of mixed graphs and nested walks, including two disconnected blocks',()=>{
  let seed=29;
  const draw=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0; return (seed>>>8)%n};
  for(let round=0;round<36;round++){
    const n=1+draw(8), cut=1+draw(n), arcs=[];
    const same=u=>u<cut ? draw(cut) : cut+draw(n-cut);
    for(let v=1;v<n;v++) if(v!==cut) arcs.push(draw(2)?[v,v-1]:[v-1,v]);
    const k=1+draw(9);
    for(let j=0;j<k;j++){const u=draw(n);arcs.push([u,same(u)])}
    const g=graph(n,arcs), c=copy(buildForestProof(g));
    const r=verifyForestProof(g,c);
    assert.equal(r.ok,true,r.error);
    assert.equal(r.components,cut<n?2:1);
    assert.equal(r.rank,k);
    assert.equal(r.products,cut**3+(n-cut)**3);
    const start=draw(n);let v=start,t=[start];
    for(let j=0;j<17;j++) {
      const step=[[v,[v]]];
      arcs.forEach(([a,b],i)=>{if(v===a)step.push([b,i+1]);if(v===b)step.push([a,-i-1])});
      const [w,e]=step[draw(step.length)];
      t=draw(2)?[t,e]:[[t,[v]],[e,[w]]];v=w;
    }
    const [, ,R]=c.representatives.find(([x,y])=>x===start&&y===v);
    pairProof(g,c,t,R);
  }
});

test('The stream verifies the whole table once and emits every product then every leaf',()=>{
  const g=cycle(3), c=buildForestProof(g), rows=forestShirRows(g,c);
  const first=rows.next().value;
  assert.deepEqual(first,{kind:'product',index:1,source:forestShirRow(g,c,'product',1)});
  const loss=copy(c);loss.leaves.pop();
  assert.throws(()=>forestShirRows(g,loss).next());
  const count=c.products.length, leaves=c.leaves.length;
  c.products.length=0;
  const all=[first,...rows];
  assert.equal(all.length,count+leaves);
  for(const [i,r] of all.entries()){
    assert.equal(r.kind,i<count?'product':'leaf');
    assert.equal(r.index,i<count?i+1:i+1-count);
    assert.equal(r.error,undefined);
    checkSource(r.source);
  }
});

test('The route limit applies separately to each input and is checked before accepting a call tree',()=>{
  const g=cycle(1), c=buildForestProof(g);
  let t=1;
  for(let i=0;i<10;i++) t=[t,t];
  const pinned=pairProof(g,c,t,t);
  assert.equal(pinned.calls.length,4094);
  assert.throws(()=>proveForestRoutes(g,c,[t,1],t),/叶位/);
  let chain=1;
  for(let i=0;i<96;i++) chain=[chain,1];
  pairProof(g,c,chain,[0]);
  assert.throws(()=>proveForestRoutes(g,c,[chain,1],[0]),/树过深/);
  pinned.calls.push([0,1]);
  reject(verifyForestRoutes(g,c,t,t,pinned),/调用表/);
});

// The full 2,940-source audit is optional in the fast suite. Run it offline with
// SHIRLEAN_FOREST_ALL=1. Every result is serialized before replay by checkSource.
if(process.env.SHIRLEAN_FOREST_ALL==='1'){
  test('Every row of the five-cycle and the five-leaf rotation graph survives check and replay',t=>{
    for(const g of [cycle(5),rotations(5)]){
      const c=buildForestProof(g);
      assert.equal(verifyForestProof(g,c).ok,true);
      let count=0,goals=0,steps=0;
      for(const row of forestShirRows(g,c)){
        assert.ok(row.source,row.kind+' '+row.index+' '+row.error);
        const r=checkSource(row.source);
        count++;goals+=r.stats.goals;steps+=r.stats.steps;
      }
      assert.equal(count,c.leaves.length+c.products.length);
      assert.equal(count,g.vertices.length===5?140:2800);
      t.diagnostic(JSON.stringify({vertices:g.vertices.length,rows:count,goals,steps}));
    }
  });
}
