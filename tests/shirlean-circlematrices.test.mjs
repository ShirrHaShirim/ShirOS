import test from 'node:test';
import assert from 'node:assert/strict';
import { circleStudy, checkCircleLaws, writeCircleWords, readCircleWords, circleRecord, replayCircles } from '../src/shiros/apps/web/shirlean/circle-matrices.mjs';
import { sumOrbits } from '../src/shiros/apps/web/shirlean/sum-orbits.mjs';

const e=[[0,1],[1,0],[0,2],[2,0]],T=[1,0,3,2],one=[1,2,3,0];
const U=[[1,1],[0,1]],V=[[1,0],[1,1]];
const unit=[[1,0],[0,1]],P=[[0,1],[0,0]],Q=[[0,0],[1,0]];
const pair=(a,b)=>a.map(r=>b[0].map((_,j)=>r.reduce((s,x,i)=>s+x*b[i][j],0)));
const plain=x=>JSON.parse(JSON.stringify(x));
const alt=[[0,1],[1,0],[2,0],[0,2]];

test('SM62.11–12 · same edges, different order of substitution',()=>{
  const raw=circleRecord(e,5,T,U,V);
  assert.deepEqual(raw.calculation.x.words,[[2,3,0],[1],[2],[3]]);
  assert.deepEqual(raw.calculation.y.words,[[0],[1],[0,1,2],[3]]);
  assert.deepEqual(raw.calculation.xy.matrix,[[2,1],[1,1]]);
  assert.deepEqual(raw.calculation.yx.matrix,[[1,1],[1,2]]);
  assert.deepEqual(raw.calculation.sum.answer.matrix,[[2,1],[1,2]]);
  assert.deepEqual(raw.calculation.sum.both,[[9,4],[4,9]]);
  assert.equal(raw.calculation.commute,false);
  assert.equal(replayCircles(plain(raw)),true);
  const other=circleRecord(e,5,one);
  assert.equal(other.graph.c,2);assert.equal(other.graph.r,1);
  assert.equal(Math.abs(other.proof.mismatch.value),1);
  assert.equal(other.calculation,null);
  assert.equal(replayCircles(plain(other)),true);
  assert.throws(()=>circleRecord(e,5,one,U,V),{code:'collapse'});
});

test('SM62.10 · connected does not mean that one sees only the listed simple circuits',()=>{
  const h=checkCircleLaws([[0,1],[1,0],[0,1],[1,0]],5,T);
  assert.equal(h.graph.r,2);assert.equal(h.graph.c,3);
  assert.ok(h.graph.bad);
  // Not a directed successor. Reorder the colored slots before making the word.
  const k=checkCircleLaws(alt,5,one);
  assert.deepEqual(k.graph.slots[0],[0,1,3,2,4]);
  assert.equal(k.graph.good,false);
  assert.equal(Math.abs(k.proof.mismatch.value),1);
  const square=checkCircleLaws([[0,1],[1,2],[2,3],[3,0]],5,[2,3,1,0]);
  assert.ok(square.graph.good);
  assert.deepEqual(square.graph.walks[0],[0,1,2,3]);
});

test('SM62.12 · loops can have a zero diagonal, a disconnected excursion is rejected',()=>{
  const loops=[[0,0],[0,0]],swap=[[0,1],[1,0]];
  assert.deepEqual(writeCircleWords(loops,2,[0,1],swap).words,[[1],[0]]);
  assert.throws(()=>writeCircleWords(e,5,T,swap),{code:'diagonal'});
  const path=[[0,0],[0,1],[1,0],[1,1]],t=[0,2,1,3];
  assert.throws(()=>writeCircleWords(path,3,t,[[1,0,1],[0,1,0],[0,0,1]]),{code:'support'});
  const M=[[0,1,2],[3,1,1],[2,1,0]];
  const y=writeCircleWords(path,3,t,M);
  assert.deepEqual(readCircleWords(path,3,t,y.words).matrix,M);
  const loops3=[[0,0],[1,1],[2,2],[0,1],[1,2],[2,0]],R=[0,1,2,4,5,3];
  const N=[[0,2,1,1],[1,2,3,4],[0,0,1,0],[4,5,3,1]];
  const z=writeCircleWords(loops3,4,R,N);
  assert.deepEqual(z.words.slice(3).map(x=>x.length),[5,6,4]);
  assert.deepEqual(z.matrix,N);
});

test('SM63.6–7 · the translated table recovers both products and zero',()=>{
  const k=circleRecord(e,5,T,P,Q,true);
  assert.deepEqual(k.calculation.pq,[[1,0],[0,0]]);
  assert.deepEqual(k.calculation.qp,[[0,0],[0,1]]);
  assert.notDeepEqual(k.calculation.xy.matrix,k.calculation.pq);
  assert.deepEqual(k.calculation.forward.solution.matrix,[[2,1],[1,1]]);
  assert.deepEqual(k.calculation.sum.offset.matrix,[[1,2],[2,1]]);
  for(let a=0;a<16;a++)for(let b=0;b<16;b++) {
    const binary=n=>[[n&1,n>>1&1],[n>>2&1,n>>3&1]];
    const x=binary(a),y=binary(b),k=circleRecord(e,5,T,x,y,true);
    assert.deepEqual(k.calculation.pq,pair(x,y));
    assert.deepEqual(k.calculation.qp,pair(y,x));
  }
  const six=Array.from({length:6},()=>[0,0]),all=Array.from({length:6},()=>Array(6).fill(9));
  const big=circleRecord(six,7,[0,1,2,3,4,5],all,all,true);
  assert.equal(big.calculation.pq[0][5],486);assert.equal(replayCircles(big),true);
});

test('SM64 · shifts isolate a unit at an actual non-invariant simple cycle',()=>{
  let good=0,bad=0;
  for(let n=1;n<=4;n++)for(let code=0;code<4**n;code++){
    const edges=Array.from({length:n},(_,i)=>[code>>(2*i)&1,code>>(2*i+1)&1]);
    if(edges.every(([a,b])=>a===b)&&new Set(edges.flat()).size>1)continue;
    for(let m=2;m<=7;m++){
      for(const {T:t} of sumOrbits(edges,m).permutations){
        const {graph:g,proof}=checkCircleLaws(edges,m,t);
        const loops=edges.filter(([a,b])=>a===b).length;
        const cross=edges.filter(([a,b])=>a===0&&b===1).length;
        const want=loops+cross*cross;
        assert.equal(g.good,g.r===want);
        for(const trial of proof.trials){
          const re=readCircleWords(edges,m,t,trial.lhs.words);
          assert.deepEqual(re.counts,trial.lhs.counts);
          if(g.good)assert.deepEqual(re.matrix,trial.rhs.matrix);
        }
        if(g.good){good++;continue}
        bad++;
        const z=proof.mismatch;
        assert.equal(Math.abs(z.value),1);
        assert.equal(z.value,g.bad.word.reduce((s,i)=>s+z.column[i],0));
        assert.equal(g.bad.word.includes(g.bad.lost),false);
      }
    }
  }
  assert.ok(good>100&&bad>100);console.log('Connected directed tables on at most two points',{good,bad});
});

test('independent enumeration of all bounded closed walks based at the three slots',()=>{
  const edges=[[0,0],[0,1],[1,0],[1,1]],t=[0,2,1,3];
  // Walks with up to two occurrences of each arrow. Slot 1 must pass point
  // 1 between two nonempty paths. Search actual words, not connected sets.
  for(let i=0;i<3;i++) {
    const start=i===2?1:0,found=new Set(),counts=[0,0,0,0];
    function extend(at,depth,hit){
      if(depth&&at===start&&(i!==1||hit)){
        assert.equal(counts[1],counts[2]);
        found.add([counts[0],counts[1],counts[3]].join());
      }
      edges.forEach(([s,f],j)=>{
        if(s!==at||counts[j]===2)return;
        counts[j]++;extend(f,depth+1,hit||f===1);counts[j]--;
      });
    }
    extend(start,0,false);
    for(let j=0;j<27;j++){
      const row=[j%3,Math.floor(j/3)%3,Math.floor(j/9)];
      const b=[[1,0,0],[0,1,0],[0,0,1]];b[i]=row;
      if(found.has(row.join()))assert.deepEqual(writeCircleWords(edges,3,t,b).matrix,b);
      else assert.throws(()=>writeCircleWords(edges,3,t,b),x=>['empty','support','diagonal'].includes(x.code));
    }
  }
});

test('reject altered routes, missing terms, wrong shapes, large values and disconnected inputs',()=>{
  const r=circleRecord(e,5,T,U,V);
  const reordered=Object.fromEntries(Object.entries(r).reverse());assert.ok(replayCircles(reordered));
  for(const alter of [o=>{o.proof.trials[0].lhs.words[0][0]=3},o=>{delete o.calculation.xy.counts},
    o=>{o.graph.c++},o=>{o.calculation.commute=true},o=>{o.graph.hidden=true}]) {
    const p=plain(r);alter(p);assert.throws(()=>replayCircles(p));
  }
  assert.throws(()=>circleStudy([[1,1],[0,0]],3,[0,1]),{code:'disconnected'});
  assert.throws(()=>circleStudy([[0,1]],2,[0]),{code:'orbit'});
  assert.throws(()=>circleStudy(e,4,T),{code:'period'});
  assert.throws(()=>circleStudy(e,5,[1,1,2,3]),{code:'input'});
  assert.throws(()=>circleStudy(e,8,T),{code:'limit'});
  assert.throws(()=>circleRecord(e,5,T,[[0,0],[0,0]],unit),{code:'empty'});
  assert.throws(()=>circleRecord(e,5,T,[[10,0],[0,1]],unit),{code:'limit'});
  assert.throws(()=>circleRecord(e,5,T,[[1,,],[0,1]],unit),{code:'input'});
  assert.throws(()=>readCircleWords(e,5,T,[[1],[0],[2],[3]]),{code:'seam'});
});
