import test from 'node:test';
import assert from 'node:assert/strict';
import {
  verifyOrbitInput as verify,ORBIT_INPUT_DEFAULT_WORK as work,ORBIT_INPUT_MAX_WORK as maxWork
} from '../src/shiros/apps/web/shirlean/orbit-input-verify.mjs';

// All proof packets below are written directly. This suite runs in a directory
// containing only the two verifiers and the common bounded JSON primitives.
const Name=i=>['name',i],M=(k,y,x=y)=>['compose',k,y,x],I=x=>['I',x],d=x=>['s',x],t=x=>['t',x];
const sq=(k,x=0)=>[k,x,x,x];
const unit=(terms=[Name(0)],compositions=[])=>({names:['a'],I:[0],s:[0],t:[0],terms,compositions});
const tri={names:['a','b','c'],s:[2,0,1],t:[2,0,1],I:[1,2,0],compositions:[sq(2,1),sq(1)],terms:[Name(1),M(3,0)]};
const t3={cycle:[0,1,2],trace:[[1,0],[1,3]]};
const empty={cycle:[0],trace:[[0,0]]};
const single=(rows,phase=0,rank=0)=>({rows,phase,rank});
function pack(question,extraction,reduced,answer,proof) {
  return structuredClone({format:'shirlean.orbit-input/1',question,work,extraction,
    orbit:{format:'shirlean.orbit/1',question:reduced,work,answer,proof}});
}
function minimum(A,extraction,reduced,axis) {
  return pack({mode:'minimum',A},{A:extraction},{mode:'minimum',A:reduced},
    axis?'yes':'no',axis?{kind:'minimum',axis:String(axis)}:{kind:'empty'});
}
function ok(c) {
  const r=verify(c.question,c);
  assert.equal(r.ok,true,JSON.stringify(r));
  assert.equal(r.status,'verified');
  assert.equal(r.answer,c.orbit.answer);
  assert.deepEqual(r.reduced,c.orbit.question);
  assert.deepEqual(r.extraction,c.extraction);
  return r;
}
function reject(r,status='invalid') {
  assert.equal(r.ok,false);
  assert.equal(r.status,status,JSON.stringify(r).slice(0,200));
  assert.equal(typeof r.reason,'string');
  for(const k of ['answer','certificate','summary','reduced','extraction'])assert.ok(!(k in r),k);
  return r;
}
function invalidTerm(A,index) {
  const r=reject(verify({mode:'minimum',A},null));
  assert.equal(r.location.table,'A');
  assert.equal(r.location.field,'terms');
  assert.equal(r.location.index,index);
}

test('实表独立核验 · 四类原生查询和非唯一的合法包含界',()=>{
  assert.equal(work,2_000_000);
  assert.equal(maxWork,100_000_000);
  const A=single([[1],[2],[]],1,3),B=single([[]]);
  assert.equal(ok(minimum(tri,t3,A,5)).summary.A.minimum,'5');
  const origin={A:tri,B:unit()},reduced={A,B},proof={A:t3,B:empty};
  for(const [mode,answer,evidence] of [['full','no',{kind:'tree',root:'5',top:'6'}],
      ['ordinary','yes',{kind:'empty'}]]) {
    const c=pack({mode,...origin},proof,{mode,...reduced},answer,evidence);
    const r=ok(c);
    assert.equal(r.summary.A.fullEmpty,false);
    assert.equal(r.summary.A.ordinaryEmpty,true);
  }
  const seq={mode:'member',prefix:[4],block:[4],step:1};
  const dense=unit([Name(0)],[sq(2),sq(1)]);
  const c=pack({...seq,A:dense},{A:empty},{...seq,A:single([[1,2]])},'yes',{kind:'growing',start:1,rank:'3'});
  ok(c);
  c.orbit.proof.rank='2';
  reject(verify(c.question,c));
  const inclusion=pack({mode:'full',A:unit([Name(0)],[sq(1)]),B:dense},{A:empty,B:empty},
    {mode:'full',A:single([[1]]),B:single([[1,2]])},'yes',{kind:'bounds',cuts:[2]});
  ok(inclusion);
  inclusion.orbit.proof.cuts[0]=1;ok(inclusion);
  inclusion.orbit.proof.cuts[0]=0;reject(verify(inclusion.question,inclusion));
});

test('实表独立核验 · 多圈、重名项、相位的原表下标和根圈相对下标',()=>{
  const A={
    names:['zero','X','x','three','four'],s:[2,4,0,1,3],t:[2,4,0,1,3],I:[2,3,0,4,1],
    compositions:[sq(2,3),sq(1,1),sq(1,2)],
    terms:[Name(2),Name(1),I(1),M(2,2),M(0,3,2),d(4),t(4),Name(4),M(4,7)]
  };
  const e={cycle:[1,3,4],trace:[[2,0],[1,0],[3,0],[3,0],[3,0],[1,0],[1,0],[4,0],[4,4]]};
  const c=minimum(A,e,single([[1],[2],[]],2,4),6);
  ok(c);
  // Even a valid added fact in a disjoint orbit changes the question.
  const a=structuredClone(c.question);
  a.A.compositions.push(sq(1));
  reject(verify(a,c));
  for(const modify of [
    q=>q.A.names[0]='ZERO',q=>q.A.compositions.reverse(),q=>q.A.terms[0]=Name(0),
    q=>q.A.terms[6]=d(4),q=>q.A.terms[8]=M(7,7)
  ]) {
    const q=structuredClone(c.question);modify(q);reject(verify(q,c));
  }
  const u=structuredClone(c.question);
  u.A.compositions.push(sq(4));
  const r=reject(verify(u,c));
  assert.equal(r.location.field,'compositions');
  assert.equal(r.location.index,3);
});

test('实表独立核验 · 同相同返回次数仍不可接，复合轴加一后可以接合',()=>{
  const terms=[Name(0),M(1,0),M(1,1,0),I(1),I(2)];
  invalidTerm(unit([...terms,M(1,3,4)]),5);
  invalidTerm(unit([...terms,M(0,1,2)]),5);
  invalidTerm(unit([...terms,M(1,3,4),Name(0)]),5);
  const A=unit([...terms,M(2,3,4),d(5),M(1,1,2),M(0,6,7),t(5),M(0,9,8)]);
  const trace=[0,1,1,2,2,2,1,1,1,1,1].map(r=>[0,r]);
  ok(minimum(A,{cycle:[0],trace},single([[]],0,1)));
  // Reversing two fresh operands keeps every phase and rank. The equality
  // assertion using the old order must nevertheless fail.
  const rev=structuredClone(A);
  rev.terms[7]=M(1,2,1);
  invalidTerm(rev,8);
  const distinct=unit([Name(0),M(1,0),I(1),M(2,0),M(0,2,3)]);
  invalidTerm(distinct,4);
  invalidTerm({...tri,terms:[Name(0),Name(1),M(3,0,1)]},2);
});

test('实表独立核验 · 巨大轴、超过安全整数的派生结果、返回晚于主面',()=>{
  const K=Number.MAX_SAFE_INTEGER;
  const A=unit([Name(0),M(K,0),M(1,1),d(2),t(1),M(0,3,4)]);
  const trace=[0,K,K,K-1,K-1,K-1].map(r=>[0,r]);
  ok(minimum(A,{cycle:[0],trace},single([[]],0,K-1)));
  const bad=unit([Name(0),M(K,0),I(1)]);
  const err=reject(verify({mode:'minimum',A:bad},null),'exhausted');
  assert.equal(err.location.index,2);
  const T=unit([Name(0),M(K,0),I(1)],[sq(1)]);
  ok(minimum(T,{cycle:[0],trace:[[0,0],[0,K-1],[0,K]]},single([[1]],0,K),'9007199254740992'));
  // Consecutive k can straddle the start of a diagonal, even near 2^53.
  const Z={...tri,terms:[Name(1),M(K,0),M(K-2,0),M(K-1,0)]};
  const ranks=[0,K,K-4,K-1];
  ok(minimum(Z,{cycle:[0,1,2],trace:ranks.map(v=>[1,v])},single([[1],[2],[]],1,K-1),'9007199254740992'));
});

test('实表独立核验 · 明确拒绝未闭合或非法的表和项',()=>{
  for(const [k,edit] of [
    ['names',x=>x.names=[]],['names',x=>x.names[0]='b'],['s',x=>x.s[2]=0],['t',x=>x.t[0]=1],
    ['I',x=>x.I[2]=5],['compositions',x=>x.compositions.pop()],['compositions',x=>x.compositions.push(sq(1))],
    ['compositions',x=>x.compositions.push(sq(0))],['compositions',x=>x.compositions[1]=[1,0,1,0]],
    ['compositions',x=>x.compositions[0][3]=2],['terms',x=>x.terms=[]],['terms',x=>x.terms[0]=d(0)],
    ['terms',x=>x.terms[0]=Name(3)],['terms',x=>x.terms[0]=['extra',0]],['terms',x=>x.terms[1]=M(1,5,0)]
  ]) {
    const B=structuredClone(tri); edit(B);
    const r=reject(verify({mode:'ordinary',A:unit(),B},null));
    assert.equal(r.location.table,'B');
    assert.equal(r.location.field,k);
  }
  reject(verify({mode:'unknown'},{}),'unsupported');
  reject(verify({mode:'minimum',A:{...tri,names:['a'.repeat(97),'b','c']}},null),'exhausted');
});

test('实表独立核验 · 拒绝篡改的圈、轨迹、完整原题、预算和内层断言',()=>{
  const c=minimum(tri,t3,single([[1],[2],[]],1,3),5);
  for(const alter of [
    a=>a.format+='x',a=>a.x=1,a=>a.work--,a=>a.orbit.work--,a=>a.orbit.question.A.rows[1]=[],
    a=>a.orbit.answer='no',a=>a.orbit.proof.axis='6',a=>a.extraction.B=empty,
    a=>a.extraction.A.cycle.reverse(),a=>a.extraction.A.cycle.push(0),a=>a.extraction.A.trace[0][0]=2,
    a=>a.extraction.A.trace[1][1]=0,a=>a.extraction.A.trace.shift(),a=>a.question.A.terms[0]=Name(0)
  ]) {
    const a=structuredClone(c);alter(a);reject(verify(c.question,a));
  }
  reject(verify(c.question,c,{work:0}),'exhausted');
  reject(verify(c.question,c,{work:maxWork+1}));
  reject(verify(c.question,c,{work:-0}));
  reject(verify(c.question,c,{work:work+1}));
  const r=ok(c);
  c.extraction.A.trace[0][0]=8;c.orbit.question.A.rows[1]=[];
  assert.deepEqual(r.extraction.A,t3);
  assert.deepEqual(r.reduced.A.rows[1],[2]);
});

test('实表独立核验 · 快照拒绝动态字段、循环和稀疏数组',()=>{
  const c=minimum(tri,t3,single([[1],[2],[]],1,3),5);
  let accessed=false;
  const bad=structuredClone(c);
  Object.defineProperty(bad.extraction,'A',{enumerable:true,get(){accessed=true;return t3}});
  const cycle=structuredClone(c);cycle.extraction=cycle;
  for(const x of [bad,cycle,Object.create(c),{...c,extraction:new Array(2)}])reject(verify(c.question,x));
  const input=structuredClone(c.question);
  Object.defineProperty(input.A.terms,'1',{enumerable:true,get(){accessed=true;return M(3,0)}});
  reject(verify(input,c));
  assert.equal(accessed,false);
  reject(verify(c.question,{...c,extraction:{trace:Array(500001).fill(0)}}),'exhausted');
});

test('实表独立核验 · 六千个共享输入的复合取面无需递归调用栈',()=>{
  const N=6000;
  const terms=[Name(0)],trace=[[0,0]];
  for(let i=0;i<N;i++) {terms.push(M(2,i));trace.push([0,2]);}
  terms.push(d(N));trace.push([0,1]);
  const c=minimum(unit(terms),{cycle:[0],trace},single([[]],0,1));
  ok(c);
  reject(verify(c.question,c,{work:1000}),'exhausted');
});
