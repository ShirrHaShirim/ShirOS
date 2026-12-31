// Construct evidence directly. This test also runs with all three solvers,
// the ground search and the source parser physically absent.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ORBIT_PRESENTATION_DEFAULT_WORK as work,ORBIT_PRESENTATION_MAX_WORK as limit,
  verifyOrbitPresentation as verify
} from '../src/shiros/apps/web/shirlean/orbit-presentation-verify.mjs';

const N=i=>['name',i],S=i=>['s',i],T=i=>['t',i],I=i=>['I',i];
const M=(k,y,x=y)=>['compose',k,y,x],eq=(a,b)=>['eq',a,b],letRow=i=>['let',i];
const success=(...order)=>({kind:'replace',order});
const missing=vertex=>({kind:'missing',vertex});
function data(names,terms,eqs,root=null) {
  return {names,terms,declarations:[...names.map((_,i)=>N(i)),...eqs],root};
}
const one=data(['e'],[N(0),I(0)],[eq(1,0)]);
const isolated=data(['e','x'],one.terms,[eq(1,0)]);
const ex105=data(['e','x'],[...one.terms,N(1),M(1,0)],[eq(1,0),eq(2,3)]);
const ex106=data(['e','x'],[...ex105.terms,M(1,2,0),M(1,0,2)],[eq(1,0),eq(2,3),eq(4,0),eq(5,0)]);
const ex107=data(['e','x','u'],[...ex105.terms,M(1,2,0),M(1,0,2),N(2)],
  [eq(1,0),eq(2,3),eq(6,4),eq(6,5)]);
const ex108=data(['e','x'],[...one.terms,N(1),S(2),T(2),M(1,2,0)],
  [eq(1,0),eq(3,0),eq(4,0),eq(5,2)]);
const oneProof=side([0,0],success());
const badProof=side([0,1,0],missing(1));
function side(E,proof,W=[0],P=E) {return {E,P,W,proof};}
function packet(question,replacements,input=null) {
  return JSON.parse(JSON.stringify({format:'shirlean.orbit-presentation/1',work,question,replacements,input}));
}
const replace=(A,f)=>packet({mode:'replace',A},{A:f});
function check(c,answer) {
  const r=verify(c.question,c);
  assert.equal(r.ok,true,JSON.stringify(r));
  assert.equal(r.answer,answer);
  assert.equal(r.status,answer?'verified':'blocked');
  if(!answer)assert.ok(!Object.hasOwn(r,'answer'));
  return r;
}
function reject(r,status='invalid') {
  assert.equal(r.status,status,JSON.stringify(r).slice(0,300));
  assert.equal(r.ok,false);
  for(const key of ['answer','certificate','replacements','compiled','extraction','summary'])assert.ok(!(key in r));
  return r;
}
function wrong(c,...mutations) {
  for(const edit of mutations) {
    const v=structuredClone(c); edit(v,v.replacements.A);
    reject(verify(c.question,v));
  }
}

test('SM114a.105 · 圈内输入的平方可输出圈外顶点，圈内表不增添这条平方',()=>{
  assert.equal(work,2000000);assert.equal(limit,100000000);
  const c=replace(ex105,side([0,1,0,1,0,0],success(1)));
  const r=check(c,'yes');
  const {operations,stats,table,indices,vertices}=r.replacements.A;
  assert.deepEqual(operations,[['I',0,0],[1,0,0,1]]);
  assert.deepEqual(stats,{names:2,terms:4,equations:2,vertices:2,records:2,periodic:1,cycles:1});
  assert.deepEqual(indices,[0,1]);assert.deepEqual(vertices,[0,1]);
  assert.deepEqual(table,{names:['v0'],I:[0],s:[0],t:[0],compositions:[],terms:[N(0),M(1,0)]});
  assert.equal(r.compiled,null);
  wrong(c,(_,v)=>v.E[3]=0,(_,v)=>v.P[5]=1,(_,v)=>v.W.push(1),
    (_,v)=>v.proof=missing(1),(_,v)=>v.proof=success(0),(_,v)=>v.proof=success());
});

test('SM114a.106–109 · 四类阻碍，检查顶点、运算、方向、圈闭合和选择自由',()=>{
  for(const record of [[1,1,0,0],[1,0,1,0]]) {
    const c=replace(ex106,side([0,1,0,1,0,0,0,0,0,0],{kind:'inflow',record}));
    check(c,'no');
    wrong(c,(_,v)=>v.proof.record=[1,0,0,1],(_,v)=>v.proof.record=['I',0,0],
      (_,v)=>v.proof.record=[2,1,0,0],(_,v)=>v.proof=success(1));
  }
  const records=[[1,1,0,2],[1,0,1,2]];
  const two=replace(ex107,side([0,1,2,0,1,2,2,0,0,0,0],{kind:'multiple',records}));
  check(two,'no');
  two.replacements.A.proof.records.reverse();
  check(two,'no');
  wrong(two,(_,v)=>v.proof.records[1]=v.proof.records[0],(_,v)=>v.proof.records[0]=[1,0,0,1],
    (_,v)=>v.proof=success(1,2));
  const cyc=replace(ex108,side([0,1,0,0,0,1,0,0],{kind:'cycle',path:[1]}));
  check(cyc,'no');
  wrong(cyc,(_,v)=>v.proof.path=[],(_,v)=>v.proof.path=[1,1],(_,v)=>v.proof.path=[0],
    (_,v)=>v.proof=success(1));
  const unused=replace(isolated,badProof);
  const r=check(unused,'no');
  assert.equal(r.replacements.A.table,null);
  assert.equal(r.replacements.A.stats.vertices,2);
  wrong(unused,(_,v)=>v.proof=missing(0),(_,v)=>v.proof=missing(3),(_,v)=>v.proof=success(1));
});

test('SM114a.99 · 只按 E 取商，P 使相应的面同余而不合并两输入',()=>{
  const A=data(['a','b','c'],[N(0),N(1),N(2),S(2),T(2),S(0),S(1),M(0,5,6)],
    [eq(3,0),eq(4,1),letRow(7)]);
  const c=replace(A,side([0,1,2,0,1],missing(0),[],[0,0,1,0,0]));
  const r=check(c,'no');
  assert.deepEqual(r.replacements.A.vertices,[0,1,2]);
  assert.equal(r.replacements.A.stats.records,0);
  wrong(c,(_,v)=>v.P=v.E,(_,v)=>v.E=v.P);
  const B=structuredClone(A);
  B.terms.push(M(0,0,1));B.declarations.push(letRow(8));
  const bad=reject(verify({mode:'replace',A:B},null));
  assert.equal(bad.location.field,'terms');assert.equal(bad.location.index,8);
});

test('提升周期可含未命名顶点，未用别名不增加 D，拓扑序不唯一',()=>{
  const ring=data(['a'],[N(0),I(0),I(1),M(3,0)],[eq(2,0),letRow(3)]);
  const r=check(replace(ring,side([0,1,0],success(),[0,1])),'yes');
  assert.deepEqual(r.replacements.A.table.I,[1,0]);
  assert.equal(r.replacements.A.stats.cycles,1);
  assert.equal(r.replacements.A.operations.length,2);
  const t=data(['e','x','y'],[...ex105.terms,N(2),M(2,0)],[eq(1,0),eq(2,3),eq(4,5)]);
  const c=replace(t,side([0,1,2,0,1,2,0,0,0,0,1,1],success(1,2)));
  const first=check(c,'yes').replacements.A;
  assert.deepEqual(first.table.terms,[N(0),M(1,0),M(2,0)]);
  assert.equal(first.stats.records,3);
  c.replacements.A.proof=success(2,1);
  const second=check(c,'yes').replacements.A;
  assert.deepEqual(second.indices,[0,2,1]);
  assert.deepEqual(second.table.terms,[N(0),M(2,0),M(1,0)]);
  wrong(c,(_,v)=>v.proof=success(1,1),(_,v)=>v.proof=success(2,3));
});

test('指定根未判定与根谱族为空严格区分，失败侧也必须核对完整原题',()=>{
  const A={...isolated,root:0},B={...one,root:0};
  const blocked=packet({mode:'full',A,B},{A:badProof,B:oneProof});
  const r=check(blocked);
  for(const k of ['summary','reduced','extraction','compiled'])assert.equal(r[k],null);
  assert.ok(r.replacements.B.table);
  wrong(blocked,c=>c.input={},c=>c.answer='no',c=>delete c.replacements.B);
  const invalid=structuredClone(blocked);
  invalid.question.B.root=17;
  const bad=reject(verify(invalid.question,invalid));
  assert.equal(bad.location.table,'B');
  const member={mode:'member',A,prefix:[],block:[],step:0};
  reject(verify(member,packet(member,{A:badProof})));
  const minimum=packet({mode:'minimum',A},{A:badProof});
  check(minimum);
  const compiled={mode:'minimum',A:{
    names:['v0'],I:[0],s:[0],t:[0],compositions:[],terms:[N(0),N(0),I(1),N(0)]
  }};
  const input={format:'shirlean.orbit-input/1',work,question:compiled,
    extraction:{A:{cycle:[0],trace:Array.from({length:4},()=>[0,0])}},
    orbit:{format:'shirlean.orbit/1',work,question:{mode:'minimum',A:{rows:[[]],phase:0,rank:0}},
      answer:'no',proof:{kind:'empty'}}};
  const c=packet({mode:'minimum',A:B},{A:oneProof},input);
  const ok=check(c,'no');
  assert.deepEqual(ok.compiled,compiled);
  assert.equal(ok.summary.A.fullEmpty,true);
  wrong(c,x=>x.input=null,x=>x.input.work++,x=>x.input.question.A.terms.pop(),
    x=>x.input.extraction.A.trace[3][1]++,x=>x.input.orbit.answer='yes');
});

test('有序呈示 · 孤立名字、空呈示、前提顺序和零轴条件',()=>{
  check(replace(data(['a'],[],[]),side([0],missing(0),[])),'no');
  const later=data(['a'],[N(0),M(1,0),I(0)],[letRow(1),eq(2,0)]);
  const self=data(['a'],[N(0),M(1,0)],[eq(1,0)]);
  const future=data(['a','b'],[N(1)],[]);future.declarations.splice(1,0,letRow(0));
  for(const A of [data([],[],[]),later,self,future,{...one,root:0},{...one,terms:[...one.terms,I(0)]},
    data(['a'],[N(0),I(1)],[eq(1,0)]),data(['a','b'],[N(0),N(1),M(0,0,1)],[eq(2,0),eq(0,1)])])
    assert.ok(reject(verify({mode:'replace',A},null)).location);
  later.declarations=[N(0),eq(2,0),letRow(1)];
  check(replace(later,oneProof),'yes');
  const ordered={...ex105,declarations:[N(0),eq(1,0),N(1),eq(2,3)]};
  check(replace(ordered,side([0,1,0,1,0,0],success(1))),'yes');
});

test('预算、快照和绑定 · 无答案的失败与数学否定分开',()=>{
  const c=replace(one,oneProof);
  const {question}=c;
  reject(verify(question,c,{work:0}),'exhausted');
  reject(verify(question,c,{work:limit+1}));
  reject(verify(question,c,{work:work-1}));
  reject(verify({mode:'other',A:one},c),'unsupported');
  const large={...one,terms:[...one.terms,M(8193,0)]};
  reject(verify({mode:'replace',A:large},null),'exhausted');
  const deep=data(['x'],[N(0),...Array.from({length:512},(_,i)=>I(i))],[letRow(512)]);
  reject(verify({mode:'replace',A:deep},null),'exhausted');
  wrong(c,x=>x.format+='/2',x=>x.work++,x=>x.question.A.names[0]='E',
    x=>x.replacements.B=oneProof,x=>x.input=[],(_,v)=>v.proof.extra=1);
  const getter=structuredClone(c);
  let called=false;
  Object.defineProperty(getter.replacements.A,'proof',{get(){called=true;return success()},enumerable:true});
  const cyc=structuredClone(c);cyc.replacements=cyc;
  for(const v of [getter,cyc,Object.create(c),{...c,extra:true},{...c,replacements:new Array(2)}])
    reject(verify(question,v));
  assert.equal(called,false);
  const result=check(c,'yes');
  c.replacements.A.proof.order.push(0);
  assert.deepEqual(result.replacements.A.proof.order,[]);
});
