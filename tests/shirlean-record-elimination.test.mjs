import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {eliminate,shiftGrading} from '../src/shiros/apps/web/shirlean/record-index.mjs';
import {FORMAT,replayElimination,replayShift} from '../src/shiros/apps/web/shirlean/record-replay.mjs';
import {replayLocal} from '../src/shiros/apps/web/shirlean/record-grades.mjs';
import {budget} from '../src/shiros/apps/web/shirlean/record-native.mjs';
import {LIMITS} from '../src/shiros/apps/web/shirlean/core.mjs';
import {check} from '../src/shiros/apps/web/shirlean/ground-check.mjs';

const diagonal={arity:1,conditions:[],u:0,v:0,strict:'basic'};
const leftUnit={arity:1,conditions:[],u:['M',1,['I',['t',0]],0],v:0,strict:'leftUnit'};

// Source of I(ta) ∘ a. The derivation passes through K and both its faces.
const unitExample={
  names:['a'], assumptions:[], symbols:[leftUnit],
  lines:[
    ['name','a'],['t',0],['I',1],['unit','s',1],['M',1,2,0,3],['K',0,[0],[],4,0],
    ['edge','s',5],['edge','t',5],['s',5],['t',5],['s',8],['s',9],['s',4],['s',0],
    ['cong',10,12,[6]],['sym',14],['glob','s',5],['cong',11,13,[7]],
    ['trans',15,16],['trans',18,17]
  ],
  goal:['eq',['s',['M',1,['I',['t','a']],'a']],['s','a']]
};

// Both formal arguments are themselves comparisons. The second symbol
// requires the congruence of the two actual arguments, not just their faces.
const nestedExample={
  names:['a','b'],assumptions:[['a','b']],
  symbols:[diagonal,{arity:2,conditions:[[0,1]],u:0,v:1,strict:'basic'}],
  lines:[
    ['name','a'],['name','b'],['base','a','b'],['K',0,[0],[],0,0],['K',0,[1],[],1,1],
    ['cong',3,4,[2]],['K',1,[3,4],[5],3,4],['s',6],['t',6],['edge','s',6],['edge','t',6],
    ['s',3],['s',4],['s',7],['s',8],['cong',13,11,[9]],['cong',14,12,[10]],
    ['glob','s',6],['sym',15],['trans',18,17],['trans',19,16],
    ['edge','s',3],['edge','s',4],['sym',21],['trans',23,20],['trans',24,22]
  ],
  goal:['eq','a','b']
};

// Formation of b ∘ a uses s(b) == t(a) obtained via a comparison.
const formationExample={
  names:['a','b'],assumptions:[[['s','b'],['t','a']]],symbols:[diagonal],
  lines:[
    ['name','a'],['name','b'],['s',1],['t',0],['K',0,[2],[],2,2],
    ['edge','s',4],['sym',5],['base',['s','b'],['t','a']],['trans',5,7],
    ['trans',6,8],['M',1,1,0,9]
  ],
  goal:['formed',['M',1,'b','a']]
};

const bridge={
  arity:1, conditions:[], u:['K',0,[0]], v:['I',0], strict:'basic',
  admit:{
    lines:[
      ['name','p0'],['K',0,[0],[],0,0],['I',0],['edge','s',1],['edge','t',1],
      ['unit','s',0],['unit','t',0],['sym',5],['sym',6],['trans',3,7],['trans',4,8]
    ],
    refs:[1,2,9,10]
  }
};

// Every new symbol above the bridge has the preceding application as both
// endpoints. The top application is then used as an argument at level one.
function tower(n,target=0) {
  if(!Number.isInteger(n) || n<2)throw RangeError('示例从第二级开始');
  const symbols=[diagonal,bridge];
  const lines=[['name','a'],['K',0,[0],[],0,0],['I',0],['K',1,[0],[],1,2]];
  for(let i=2;i<n;i++) {
    const x=lines.length-1, endpoint=['K',i-1,[0]];
    const proof=[['name','p0'],...lines.slice(1),['s',x],['t',x],['refl',x+1],['refl',x+2]];
    symbols.push({arity:1,conditions:[],u:endpoint,v:endpoint,strict:'basic',
      admit:{lines:proof,refs:[x,x,x+3,x+4]}});
    lines.push(['K',i,[0],[],x,x]);
  }
  const x=lines.length-1;
  lines.push(['K',0,[x],[],x,x],['edge','s',x+1],['glob','t',x+1]);
  const i=Math.min(target,n)-1, stop=i<0?0:i===0?1:i+2;
  let left=x;
  const add=(...row)=>lines.push(row)-1;
  let proof=add('trans',add('sym',x+2),x+2);
  while(left>stop) {
    const child=lines[left][4], face=add('s',left);
    const mapped=add('cong',face,face,[proof]);
    const edge=add('edge','s',left);
    proof=add('trans',add('trans',add('sym',edge),mapped),edge);
    left=child;
  }
  const z=stop?['K',i,['a']]:'a',goal=['eq',z,z];
  return {names:['a'],assumptions:[],symbols,lines,goal,target};
}

// The congruence of the two old comparisons is used only in the admission
// proof. It must be transported even when absent from the main derivation.
const implicit={
  names:['a','b'],assumptions:[['a','b']],target:1,
  symbols:[diagonal,{
    arity:2,conditions:[[0,1]],u:['I',['K',0,[0]]],v:['I',['K',0,[1]]],strict:'basic',
    admit:{lines:[
      ['name','p0'],['name','p1'],['K',0,[0],[],0,0],['K',0,[1],[],1,1],
      ['I',2],['I',3],['base','p0','p1'],['cong',2,3,[6]],['unit','s',2],['unit','s',3],
      ['unit','t',2],['unit','t',3],['sym',9],['sym',11],['trans',8,7],
      ['trans',14,12],['trans',10,7],['trans',16,13]
    ],refs:[4,5,15,17]}
  }],
  lines:[
    ['name','a'],['name','b'],['K',0,[0],[],0,0],['K',0,[1],[],1,1],
    ['I',2],['I',3],['base','a','b'],['K',1,[0,1],[6],4,5],
    ['edge','s',7],['edge','t',7],['s',7],['t',7],['s',10],['s',11],['s',4],['s',5],
    ['cong',12,14,[8]],['cong',13,15,[9]],['glob','s',7],['unit','s',2],['unit','s',3],
    ['sym',19],['sym',16],['trans',21,22],['trans',23,18],['trans',24,17],['trans',25,20]
  ],
  goal:['eq',['K',0,['a']],['K',0,['b']]]
};

const empty={mode:'graded',names:[],dims:[],assumptions:[],symbols:[],lines:[],goal:['ok']};

function graded(p,dims,symbolDims) {
  return {...structuredClone(p),mode:'graded',dims,
    symbols:p.symbols.map((s,i)=>({...structuredClone(s),dims:symbolDims[i]}))};
}
const firstAxis=graded(unitExample,[1],[[1]]);
const formation=graded(formationExample,[2,2],[[1]]);
const congruence=graded(implicit,[1,1],[[1],[1,1]]);
const object={
  mode:'graded',names:['a'],dims:[0],assumptions:[],
  symbols:[{...diagonal,dims:[0],u:['I',0],v:['I',0]}],
  lines:[['name','a'],['I',0],['K',0,[0],[],1,1],['edge','s',2],['s',2],
    ['s',4],['s',1],['cong',5,6,[3]],['sym',7],['trans',8,7],['unit','s',0],['trans',9,10]],
  goal:['eq',['s',['I','a']],'a']
};
function gradedTower(n,target=0) {
  const p=tower(n,target);
  // The last, external diagonal needs the dimension of the highest value.
  const top=p.lines.find(r=>r[0]==='K' && r[1]===0 && r[2][0]!==0);
  top[1]=p.symbols.length;
  p.symbols.push(diagonal);
  return graded(p,[1],p.symbols.map((_,i)=>[i===n?n+1:1]));
}
function axisCase(k) {
  const join=[['s','y',k],['t','x',k]];
  return {mode:'graded',names:['y','x'],dims:[k,k],assumptions:[join],symbols:[],
    lines:[['name','y'],['name','x'],['base',...join],['M',k,0,1,2],['boundary','s',3,k]],
    goal:['eq',['s',['M',k,'y','x'],k],['s','x',k]]};
}

const bare={...unitExample,mode:'bottomless'};
function good(r) {
  assert.equal(r.status,'proved',r.issue?.message);
  assert.equal(r.ok,true);
  return r.certificate;
}
function no(r,status='invalid') {
  assert.equal(r.ok,false);
  assert.equal(r.status,status,r.issue?.message);
  assert.equal(Object.hasOwn(r,'certificate'),false);
}
function verify(p) {
  const c=good(eliminate(p));
  assert.equal(c.format,FORMAT[p.mode]);
  const read=good(replayElimination(p,JSON.parse(JSON.stringify(c))));
  assert.deepEqual(read,c);
  if(p.mode==='graded') {
    assert.equal(c.grading.records.length,c.records.length);
    assert.equal(c.grading.comparisons.length,c.comparisons.length);
    assert.equal(c.grading.rows.length,p.lines.length);
    assert.equal(c.grading.goal,c.grading.rows.at(-1)??null);
    for(const [i,g] of c.grading.symbols.entries()) {
      assert.deepEqual(g.inputs,p.symbols[i].dims);
      assert.equal(g.endpoint+1,g.output);
      assert.ok(g.endpoint>0);
      assert.equal(g.records.length,c.admissions[i].records.length);
      assert.equal(g.comparisons.length,c.admissions[i].comparisons.length);
      assert.equal(g.rows.length,c.admissions[i].trace.length);
    }
  }
  return c;
}
function badCopy(p,c,edit) {
  const fake=structuredClone(c);
  edit(fake);
  no(replayElimination(p,fake));
}
for(const mode of ['graded','bottomless'])for(const target of [0,2])test('空呈示 '+mode+' → '+target,()=>{
  const p={...empty,mode,target};
  if(mode==='bottomless')delete p.dims;
  const c=verify(p);
  assert.deepEqual(c.records,[]);
  assert.deepEqual(c.comparisons,[]);
  const proof=target?c.relative.script:c.ground;
  assert.equal(proof.source,'');
  badCopy(p,c,q=>(target?q.relative.script:q.ground).format='shirlean/1');
  no(eliminate({...p,lines:[['name','a']],goal:['formed','a']}));
  no(eliminate({...p,goal:['ok','a']}));
});
test('零层可引用、可提升，比较输出在第二层',()=>{
  const g=verify(object).grading;
  assert.deepEqual(g.rows.slice(0,6),[0,1,2,1,1,0]);
  assert.equal(g.goal,0);
  assert.equal(verify({...empty,names:['a'],dims:[0]}).grading.goal,null);
  assert.equal(verify({...empty,symbols:object.symbols}).admissions.length,1);
  for(const d of ['s','t']) {
    no(eliminate({...empty,names:['a'],dims:[0],lines:[['name','a'],[d,0]],goal:['formed',[d,'a']]}));
    no(eliminate({...empty,names:['a'],dims:[1],lines:[['name','a'],['glob',d,0]],
      goal:['eq',[d,[d,'a']],[d,[d==='s'?'t':'s','a']]]}));
  }
});
test('零层不能成为比较端点，未使用位置也须同层',()=>{
  no(eliminate({...empty,symbols:[{...diagonal,dims:[0]}]}));
  const symbol={...diagonal,arity:2,dims:[1,0]};
  const p={...empty,names:['a','b'],dims:[1,0],symbols:[symbol],
    lines:[['name','a'],['name','b'],['K',0,[0,1],[],0,0],['edge','t',2]],
    target:1,goal:['eq',['t',['K',0,['a','b']]],'a']};
  verify(p);
  no(eliminate({...p,dims:[1,1]}));
  no(eliminate({...p,symbols:[{...symbol,conditions:[[0,1]]}]}));
  no(eliminate({...p,symbols:[{...symbol,dims:[1,2],v:1}]}));
});
test('分层相对消去在保留旧指标时重放隐含相容性',()=>{
  const c=verify(congruence);
  assert.deepEqual(c.relative.actions.map(a=>a[0]),['name','name','cong']);
  assert.equal(c.grading.goal,2);
  badCopy(congruence,c,q=>q.relative.actions.pop());
  badCopy(congruence,c,q=>q.relative.script.source=q.sourceCheck.source);
  badCopy(congruence,c,q=>q.admissions[1].level++);
});
test('主推导和低级准入推导的全部层号均绑定到证书',()=>{
  const c=verify(congruence);
  for(const x of ['names','records','comparisons','rows'])badCopy(congruence,c,q=>q.grading[x][0]++);
  for(const x of ['inputs','records','comparisons','rows'])badCopy(congruence,c,q=>q.grading.symbols[1][x][0]++);
  for(const x of ['output','endpoint'])badCopy(congruence,c,q=>q.grading.symbols[1][x]++);
  badCopy(congruence,c,q=>q.grading.goal++);
  badCopy(congruence,c,q=>q.admissions[0].strict.source=q.admissions[0].strict.source.replace('dims 1','dims 2'));
  badCopy(congruence,c,q=>q.sourceCheck.source=q.sourceCheck.source.replace('dims 1','dims 2'));
});
test('同级实参嵌套、弱单位比较与复合形成',()=>{
  assert.equal(verify(graded(nestedExample,[1,1],[[1],[2,2]])).grading.goal,1);
  assert.equal(verify(firstAxis).grading.goal,0);
  assert.equal(verify(formation).grading.goal,2);
});
test('八级比较向每个目标级消去，级号独立于层号',()=>{
  for(let r=0;r<=8;r++) {
    const c=verify(gradedTower(8,r));
    assert.equal(c.grading.goal,r+1);
    assert.deepEqual(c.admissions.map(a=>a.level),[1,2,3,4,5,6,7,8,1]);
  }
});
test('本机所有正轴的主层均在零层，输入低一层时拒绝',()=>{
  for(let k=1;k<=LIMITS.axis;k++) {
    const p=axisCase(k);
    assert.equal(verify(p).grading.goal,0);
    no(eliminate({...p,dims:[k-1,k-1]}));
  }
});
test('来源模式隔离，改换外层标签也不能换用另一演算的程序',()=>{
  const b=verify(bare), g=verify(firstAxis);
  no(eliminate(unitExample));
  no(eliminate({...firstAxis,mode:'bottomless'}));
  no(eliminate({...bare,mode:'graded'}));
  no(replayElimination(bare,g));
  no(replayElimination(firstAxis,b));
  badCopy(bare,b,q=>q.ground=g.ground);
  badCopy(firstAxis,g,q=>q.ground=b.ground);
  badCopy(firstAxis,g,q=>q.admissions=b.admissions);
  badCopy(bare,b,q=>q.grading=g.grading);
  no(shiftGrading(bare,b,0));
});
test('层号安全整数与资源界',()=>{
  for(const d of [-1,0.5,-0,null,'1',Number.MAX_SAFE_INTEGER+1])no(eliminate({...firstAxis,dims:[d]}));
  const max=Number.MAX_SAFE_INTEGER;
  const top={...empty,names:['a'],dims:[max],lines:[['name','a']],goal:['formed','a']};
  no(shiftGrading(top,verify(top),1),'limit');
  no(eliminate({...top,lines:[['name','a'],['I',0]],goal:['formed',['I','a']]}),'limit');
  no(eliminate(object,{work:2}),'limit');
  no(replayElimination(object,verify(object),{work:2}),'limit');
  no(eliminate({...firstAxis,lines:[['extra']]}),'unsupported');
});
test('平移双向回放，禁止下穿零层或把正层比较端点移到零层',()=>{
  for(const p of [empty,object,congruence,gradedTower(4,2)]) {
    const c=verify(p), after=shiftGrading(p,c,3), s=good(after);
    good(replayShift(p,3,structuredClone(s)));
    const back=shiftGrading(after.problem,s.target,-3);
    assert.deepEqual(back.problem,p);
    good(replayShift(after.problem,-3,good(back)));
    no(replayShift(p,2,s));
    if(p===empty)good(replayShift(p,3,{...s,target:c}));
    else no(replayShift(p,3,{...s,target:c}));
    no(shiftGrading(p,c,1.5));
  }
  no(shiftGrading(object,verify(object),-1));
  no(shiftGrading(congruence,verify(congruence),-1));
  const p=axisCase(4);
  no(shiftGrading(p,verify(p),-1));
});
test('擦去层号后合法的局部程序在零层可能不合法',()=>{
  for(const tail of ['prove source(a) == source(a)','let b = target(a)','assume source(a) == target(a)']) {
    const src='let a = cell()\n'+tail;
    const r=check(src);
    assert.ok(r.ok,r.issue?.message);
    assert.throws(()=>replayLocal(src,r.certificate,new Map([['a',0]]),budget({}),'局部'));
    assert.equal(replayLocal(src,r.certificate,new Map([['a',1]]),budget({}),'局部').ok,true);
  }
});

test('结合、两侧单位、提升与互换逐行核对，严格投影的末行不能覆盖错误前提',()=>{
  const e=['I',0];
  const strict=[['assoc',1,e,e,e],['leftUnit',2,e],['rightUnit',2,e],
    ['lift',1,e,e],['interchange',1,2,e,e,e,e],['refl',0]];
  const p={...empty,symbols:[{...diagonal,dims:[1],conditions:[[['s',0],['t',0]]],strict}]};
  const a=verify(p).admissions[0];
  assert.equal(a.weak.source.split('\n').filter(s=>s.startsWith('assume ')).length,1);
  assert.equal(a.strict.source.split('\n').filter(s=>s.startsWith('assume ')).length,6);
  for(let i=0;i<5;i++) {
    const q=structuredClone(p);
    q.symbols[0].strict[i][1]=3;
    const result=eliminate(q);
    no(result);
    assert.equal(result.issue.scope,'strict');
    assert.equal(result.issue.rowIndex,i);
  }
});
test('严格投影及低级准入共用整个阶段的工作量预算',()=>{
  const symbol=d=>({...diagonal,dims:[d],strict:[['leftUnit',8,0],['refl',0]]});
  const p={...empty,symbols:[8,9,10,11,12].map(symbol)};
  const c=verify(p);
  const options={work:5000};
  for(const s of p.symbols)good(eliminate({...p,symbols:[s]},options));
  const a=eliminate(p,options);
  no(a,'limit');
  assert.equal(a.issue.scope,'strict');
  no(replayElimination(p,c,options),'limit');
});
test('提交问题的位置与局部程序的行号分离',()=>{
  for(const [scope,symbolIndex,rowIndex,mutate] of [
    ['main',undefined,1,p=>p.lines[1]=['name','foreign']],
    ['admit',1,3,p=>p.symbols[1].admit.lines[3][2]=[3]],
    ['return',1,undefined,p=>p.symbols[1].admit.refs=[4,5,17,15]],
    ['return',1,undefined,p=>p.symbols[1].admit.refs=[5,4,15,17]],
    ['return',1,undefined,p=>p.symbols[1].admit.refs.pop()],
    ['strict',0,1,p=>p.symbols[0].strict=[['refl',0],['sym',1]]],
    ['symbol',0,undefined,p=>p.symbols[0].dims=[0]]
  ]) {
    const p=structuredClone(congruence);
    mutate(p);
    const r=eliminate(p);
    no(r);
    assert.deepEqual([r.issue.scope,r.issue.symbolIndex,r.issue.rowIndex],[scope,symbolIndex,rowIndex]);
  }
  const p=structuredClone(firstAxis);
  p.symbols[0].strict='basic';
  const r=eliminate(p);
  no(r);
  assert.equal(r.issue.scope,'strict');
  assert.equal(r.issue.rowIndex,undefined);
});
test('局部严格方程不进入原呈示',()=>{
  const p=structuredClone(firstAxis);
  p.goal=['eq',['M',1,['I',['t','a']],'a'],'a'];
  p.lines=[['base',...p.goal.slice(1)]];
  no(eliminate(p));
  verify({...p,assumptions:[p.goal.slice(1)]});
});
test('静态模块满足离线打包的同级无环依赖要求，回放与搜索分离',()=>{
  function graph(entry) {
    const all=new Set(), active=new Set();
    function link(name) {
      assert.ok(!active.has(name),name);
      if(all.has(name))return;
      active.add(name);
      const src=readFileSync(new URL(import.meta.resolve('../src/shiros/apps/web/shirlean/'+name)),'utf8');
      if(name.startsWith('record-')) {
        assert.doesNotMatch(src,/\b(?:process|await)\b|\bimport\s*\(|\bnode:/);
        for(const m of src.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g))
          assert.match(m[1],/^\.\/[\w-]+\.mjs$/);
      }
      if(name!=='library.mjs')for(const m of src.matchAll(/['"]\.\/([\w-]+\.mjs)['"]/g))link(m[1]);
      active.delete(name);
      all.add(name);
    }
    link(entry);
    return all;
  }
  const check=graph('record-index.mjs'), verify=graph('record-replay.mjs');
  assert.ok(check.has('search.mjs'));
  for(const n of ['record-index.mjs','search.mjs','arrow-search.mjs','ground-check.mjs'])
    assert.equal(verify.has(n),false,n);
  assert.ok(verify.has('kernel.mjs'));
});
