import test from 'node:test';
import assert from 'node:assert/strict';
import {cycleArithmetic,cycleNumbers,replayCycleArithmetic} from '../src/shiros/apps/web/shirlean/cycle-arithmetic.mjs';

test('SM54.8 逐字可见换序和左分配均失败',()=>{
  const c=cycleArithmetic([1,0],[0,1]);
  assert.deepEqual(c.words.f,[[0,1,0],[1]]);
  assert.deepEqual(c.words.fg,[[0,1,0,1,0],[1,0,1]]);
  assert.deepEqual(c.turns.fg,[2,1]);
  assert.deepEqual(c.turns.gf,[1,2]);
  assert.deepEqual(c.left.after,[4,1]);
  assert.deepEqual(c.left.before,[3,2]);
  assert.deepEqual(c.right.after,c.right.before);
  assert.equal(c.commute,false);
  assert.deepEqual(c.equations.hsum,[4,4]);
  assert.deepEqual(c.equations.w,[3,0]);
});
test('SM54.6 对每个起点检查两个次序的分配',()=>{
  for(let g=2;g<=8;g++) for(let t=0;t<12;t++) {
    const v=Array.from({length:g},(_,i)=>(t+7*i)%4);
    const u=t%2===0?Array(g).fill(2):[0,...Array(g-1).fill(t%4)];
    const choices=Array.from({length:g+1},(_,i)=>'GOF'[(i+t)%3]);
    const c=cycleArithmetic(u,v,choices);
    assert.equal(c.left.uniform,t%2===0);
    assert.deepEqual(c.equations.rotate,[...u.slice(1),u[0]]);
    assert.deepEqual(c.equations.sum,u.map((x,i)=>x+v[i]));
    assert.deepEqual(c.right.after,c.right.before);
    assert.equal(c.turns.s.reduce((a,b)=>a+b,1),c.values.s);
    assert.equal(c.values.fg,c.D[0]*c.D[1]);
    assert.deepEqual(c.words.s[0],choices.flatMap((x,i)=>x==='O'?[i%g]:(x==='G'?c.words.h:c.words.f)[i%g]));
  }
});
test('SM54.10 常列上的新积与代入积分别计算',()=>{
  for(let g=2;g<=8;g++) for(let a=0;a<=9;a++) for(let b=0;b<=9;b++){
    const r=cycleNumbers(g,a,b);
    assert.deepEqual(r.lhs,r.rhs);
    assert.equal(r.sum[0],a+b);
    assert.equal(r.c,a*b);
    assert.equal(r.uv[0],a+b+g*r.c);
    assert.equal(r.hu*r.hv,r.huv);
    assert.equal(r.hsum[0],r.hu+r.hv);
    assert.deepEqual(r.one,Array(g).fill(1));
  }
});
test('最宽输入保留每个实际接缝',()=>{
  const out=cycleArithmetic(Array(8).fill(9),Array(8).fill(9),Array(9).fill('F'));
  assert.equal(out.words.fg[0].length,73*73);
  assert.equal(out.left.after[0]*8+1,73*73*9);
});
test('拒绝非法周数、槽位和被改动的复算记录',()=>{
  const c=cycleArithmetic([1,2,0],[0,0,0]);
  assert.deepEqual(replayCycleArithmetic(JSON.parse(JSON.stringify(c))),c);
  for (const mutate of [x=>x.words.f[0].pop(),x=>x.turns.fg[0]++,x=>x.D[0]=1,x=>x.more=1]){
    const t=structuredClone(c);
    mutate(t);
    assert.throws(()=>replayCycleArithmetic(t),{code:'record'});
  }
  for (const u of [[],Array(10).fill(0),[0],[-1,0],[0,1.5],[0,NaN],[1,10],[1,,2]])
    assert.throws(()=>cycleArithmetic(u,u),{code:'input'});
  for (const s of [null,[],['F','G',''],['O','O',1],['O',,'G']])
    assert.throws(()=>cycleArithmetic([1,0],[0,1],s),{code:'input'});
  assert.throws(()=>cycleNumbers(1,1,1),{code:'input'});
});
