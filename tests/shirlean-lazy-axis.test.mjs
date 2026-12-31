import test from 'node:test';
import assert from 'node:assert/strict';
import {check,replay} from '../src/shiros/apps/web/shirlean/index.mjs';
import {findLazyObstruction,axisSource,makeAxisHead,axisHeadSource,lazyAddressSource,proveLazyAxis,readLazyAxis} from '../src/shiros/apps/web/shirlean/lazy-axis.mjs';
import {verifyLazyObstruction,verifyAxisHead,verifyLazyAxis,verifyLazyAddress} from '../src/shiros/apps/web/shirlean/lazy-axis-verify.mjs';
const copy=x=>JSON.parse(JSON.stringify(x));
const qhead=(m,r,k)=>({source:axisSource(m),m,r,k});
const next=(q=0)=>({top:q,source:q,target:q,lastSource:q,lastTarget:q});
const growth=(m=1,k=[1,1],clock=[1,1])=>({source:axisSource(m),m,rule:{clock,states:[
  {cap:[1,0],same:true,sides:['L','R'].map(dir=>({dir,k,next:next()}))}
]}});
function success(r,status='proved') {
  assert.equal(r.ok,true,JSON.stringify(r.issue));
  assert.equal(r.status,status);
  return copy(r.certificate);
}
function failure(r,status='invalid') {
  assert.equal(r.ok,false);
  assert.equal(r.status,status,JSON.stringify(r.issue));
  assert.ok(r.issue?.code && r.issue?.message && !r.certificate);
}
function core(doc) {
  assert.ok(doc.ok);
  const r=check(doc.source);
  assert.equal(r.ok,true,JSON.stringify(r.issue));
  assert.equal(replay(doc.source,copy(r.certificate)).ok,true);
  return doc.source;
}
function corrupt(cert,f,changes) {
  for (const change of changes) {
    const dirty=copy(cert);
    change(dirty);
    assert.notDeepEqual(dirty,cert);
    failure(f(dirty));
  }
}

test('局部参数全部用旧内核再次核算，单头 C.7 的边界与所有递推实参均为证明目标',()=>{
  for (const m of [1,2,4,7]) for (let k=1;k<=7;k++) {
    for (const r of new Set([0,Math.floor(k/2),k-1])) {
      const q=qhead(m,r,k);
      const c=success(makeAxisHead(q));
      success(verifyAxisHead(copy(q),copy(c)));
      const source=core(axisHeadSource(q,c));
      assert.equal(source.split('\n').filter(l=>l.startsWith('assume ')).length,2+(r?r+1:0));
      assert.equal(source.split('\n').filter(l=>l.includes('cell()')).length,r?2:1);
      if (m===1 && k===3 && r===2) assert.deepEqual(c.side.slots.map(h=>h.r),[3,2,2,1,0]);
    }
  }
  const q=qhead(4,0,5);
  q.source+='assume e == compose(e,e,axis=2)\n';
  const c=success(makeAxisHead(q));
  core(axisHeadSource(q,c));
  assert.deepEqual(c.side.slots.map(p=>p.r),[2,1,0,0,0,0,0,0,0]);
});

test('高阶证书由局部项重放，与原版的字符和整筒上限分开',()=>{
  for (const k of [8,12,23,40,64,100]) {
    const q=qhead(1,k-1,k);
    const c=success(makeAxisHead(q));
    assert.equal(c.side.slots.length,2*k-1);
    assert.ok(c.terms.length<2*k*k);
    success(verifyAxisHead(q,c));
    if (k>12) failure(axisHeadSource(q,c),'limit');
  }
  const q=qhead(1,12,13), c=success(makeAxisHead(q));
  for (const opt of [{maxWork:0},{maxAxis:12}]) {
    failure(makeAxisHead(q,opt),'limit');
    failure(verifyAxisHead(q,c,opt),'limit');
  }
  failure(makeAxisHead(qhead(1,0,300)),'limit');
  failure(makeAxisHead(q,{maxAxis:257}),'limit');
});

test('重放不接受新增假设、缺槽、错源、错阶、自循环、孤立记录或伪造余界',()=>{
  const q=qhead(1,3,4), c=success(makeAxisHead(q));
  corrupt(c,d=>verifyAxisHead(q,d),[
    d=>{d.format='shirlean/1'},d=>{d.question.source+=' '},d=>{d.question.r=1},
    d=>{d.side.slots.splice(2,1)},d=>{d.side.slots.at(-2).cell=0},
    d=>{d.side.slots[1].r++},d=>{d.side.candidate=0},d=>{d.side.u=0},d=>{d.side.v=1},
    d=>{d.terms[2][1]=2},d=>{d.terms.push(['s',1,3])},d=>{d.terms[1]=['name','z']},
    d=>{d.terms[2][2]=2},d=>{d.side.assume=true},
  ]);
  failure(makeAxisHead({...q,source:q.source+'assume e == e\n'}));
  failure(makeAxisHead({...q,source:q.source+'let spare = cell()\n'}));
  failure(makeAxisHead({...q,source:q.source+'prove e == e\n'}));
  failure(makeAxisHead({...q,m:2}));
  failure(makeAxisHead({...q,k:0}));
  failure(makeAxisHead({...q,source:axisSource(1).replace('identity(e)','source(e)')}));
  failure(makeAxisHead({...q,source:'let e = cell()\nassume compose(e,e) == e\nassume identity(e) == e\n'}));
  const cyclic={...q};cyclic.extra=cyclic;
  failure(makeAxisHead(cyclic),'limit');
  const proxy=new Proxy({}, {ownKeys(){throw {lazyIssue:{ok:true,status:'proved'}};}});
  failure(makeAxisHead(proxy));
  const trap={get code(){throw Error('external getter should be ignored')}};
  failure(makeAxisHead(new Proxy({}, {ownKeys(){throw trap}})));
  const accessor={...q};
  Object.defineProperty(accessor,'r',{get(){throw Error('must not be invoked')}});
  failure(makeAxisHead(accessor));
});

test('不能普遍推出与资源超限不同，m=0 及 k≤r 由三元列最深面给出反例',()=>{
  for(const q of [qhead(0,0,3),qhead(1,4,4),qhead(5,7,3)]) {
    const c=success(makeAxisHead(q),'insufficient');
    success(verifyAxisHead(q,c),'insufficient');
    corrupt(c,d=>verifyAxisHead(q,d),[
      d=>{d.witness.rank++},d=>{d.witness.nonzero.push(0)},
      d=>{d.question.k++},d=>{d.witness.reason='empty'},
    ]);
    failure(verifyAxisHead(q,c,{maxWork:1}),'limit');
  }
  const q=growth(0), c=success(proveLazyAxis(q),'insufficient');
  success(verifyLazyAxis(q,c),'insufficient');
  failure(readLazyAxis(q,c,[]));
});

test('通式归纳与有限展开各有独立输入，逐前缀读取两侧且通过旧内核',()=>{
  const q=growth(),c=success(proveLazyAxis(q));
  success(verifyLazyAxis(q,c));
  const path=[{dir:'L',slot:0},{dir:'R',slot:1},{dir:'L',slot:3}];
  let last;
  for (let i=0;i<=path.length;i++) {
    const p=path.slice(0,i);
    const part=success(readLazyAxis(q,c,p));
    assert.equal(part.heads.length,i+1);
    assert.equal(part.heads.at(-1).sides.length,2);
    if (last) {
      assert.deepEqual(part.heads.slice(0,-1),last.heads);
      assert.deepEqual(part.terms.slice(0,last.terms.length),last.terms);
    }
    success(verifyLazyAddress(copy(q),copy(c),copy(p),copy(part)));
    const source=core(lazyAddressSource(q,c,p,part));
    assert.equal(source.split('\n').filter(l=>l.startsWith('assume ')).length,2);
    last=part;
  }
  failure(verifyLazyAxis(q,last));
  failure(verifyLazyAddress(q,c,path,c));
  failure(verifyLazyAddress(q,c,path.slice(1),last));
  failure(readLazyAxis(q,c,[{dir:'R',slot:1}]));
  failure(readLazyAxis(q,c,path,{maxDepth:2}),'limit');
  failure(verifyLazyAddress(q,c,path,last,{maxAxis:3}),'limit');
  corrupt(last,d=>verifyLazyAddress(q,c,path,d),[
    d=>{d.heads[0].sides.pop()}, d=>{d.heads[2].sides[0].slots.at(-1).next++},
    d=>{d.heads[1].state++},d=>{d.heads[2].n++},
    d=>{d.heads.at(-1).sides[1].candidate=0},
    d=>{d.heads[2].sides[1].slots[1].cell=0},
  ]);
  corrupt(c,d=>verifyLazyAxis(q,d),[
    d=>{d.induction[0].pop()},d=>{d.induction[0][1].edges.pop()},
    d=>{d.induction[0][1].edges[0].slacks.pop()},
    d=>{d.induction[0][0].guard[1]++},
    d=>{d.question.rule.states[0].same=false},
    d=>{d.question.source+='// 另一呈示\n'},
  ]);
});

test('分支各自选择状态，第二轴平方令最深源退化，端点同值时也保留两个后继',()=>{
  const q=growth(2,[1,2]);
  q.rule.states[0].sides[0].next.lastSource=1;
  q.rule.states.push({same:false,cap:[0,0],sides:[{dir:'R',k:1,next:[1]}]});
  const c=success(proveLazyAxis(q));
  const left=success(readLazyAxis(q,c,[{dir:'L',slot:1},{dir:'R',slot:0}]));
  const right=success(readLazyAxis(q,c,[{dir:'L',slot:2}]));
  assert.equal(left.heads[1].main,right.heads[1].main);
  assert.equal(left.heads[1].state,1);
  assert.equal(right.heads[1].state,0);
  assert.equal(left.heads[1].sides[0].k,1);
  assert.equal(right.heads[1].sides[0].k,3);
  failure(readLazyAxis(q,c,[{dir:'L',slot:1},{dir:'L',slot:0}]));
  const bad=copy(q);
  bad.m=1;bad.source=axisSource(1);
  failure(proveLazyAxis(bad),'unknown');
  const incomplete=copy(q);
  delete incomplete.rule.states[0].sides[0].next.target;
  failure(proveLazyAxis(incomplete));
});

test('指数增长、常值低轴和错误不变量',()=>{
  const q=growth(1,[1,2],[2,2]),c=success(proveLazyAxis(q));
  const path=Array(4).fill({dir:'R',slot:0});
  const out=success(readLazyAxis(q,c,path));
  assert.deepEqual(out.heads.map(h=>h.sides[1].k),[2,4,8,16,32]);
  failure(readLazyAxis(q,c,Array(7).fill(path[0])),'limit');
  const constant=growth(3);
  constant.rule.states=[{cap:[0,0],same:false,sides:[{dir:'L',k:3,next:[0,0,0,0,0]}]}];
  const cc=success(proveLazyAxis(constant));
  const v=success(readLazyAxis(constant,cc,Array(10).fill({dir:'L',slot:4})));
  assert.ok(v.heads.every(h=>h.main===0 && h.r===0));
  constant.rule.states[0].cap=[0,3];
  failure(proveLazyAxis(constant),'unknown');
  constant.rule.states[0].sides[0].next.pop();
  failure(proveLazyAxis(constant));
});

test('循环轴 1、2、3 的顶位置返回第一轴，实际障碍独立于注解',()=>{
  const q=growth();
  q.rule.states=[1,2,3].map((k,i)=>({cap:[0,0],same:true,
    sides:['L','R'].map(dir=>({dir,k,next:Array(2*k-1).fill((i+1)%3)}))}));
  failure(proveLazyAxis(q),'unknown');
  const result=findLazyObstruction(q);
  assert.equal(result.claim,'forces-spectrum');
  const c=success(result,'refuted');
  assert.deepEqual(c.steps.map(h=>[h.k,h.r,h.slot]),[[1,0,0],[2,0,0],[3,2,0]]);
  assert.deepEqual(c.terminal,{k:1,r:3,state:0,n:3,dir:'L'});
  const replay=verifyLazyObstruction(copy(q),copy(c));
  success(replay,'refuted');
  assert.equal(replay.claim,'forces-spectrum');
  corrupt(c,d=>verifyLazyObstruction(q,d),[
    d=>{d.steps.shift()},d=>{d.steps[1].slot=3},d=>{d.steps[1].n++},
    d=>{d.steps[2].r=0},d=>{d.steps[0].state++},d=>{d.terminal.k++},
    d=>{d.model='other'},d=>{d.question.source+=' '},d=>{d.question.m++},
    d=>{d.terminal.slot=0},d=>{d.question.rule.states[0].cap=[5,5]},
  ]);
  failure(findLazyObstruction(q,{maxDepth:2}),'limit');
  failure(verifyLazyObstruction(q,c,{maxDepth:2}),'limit');
  failure(verifyLazyObstruction(q,c,{maxWork:1}),'limit');
  failure(verifyLazyAxis(q,c));
  const changed=copy(q);
  changed.m=3;changed.source=axisSource(3);
  success(proveLazyAxis(changed));
  failure(findLazyObstruction(changed),'unknown');
  const forged=copy(c);
  forged.question=changed;
  failure(verifyLazyObstruction(changed,forged));
});

test('最深处源与靶具有不同的必要界，地址沿实际供给边传播',()=>{
  const q=growth();
  q.rule.states=[
    {cap:[0,0],same:false,sides:[{dir:'L',k:3,next:[1,1,1,2,1]}]},
    {cap:[1,3],same:false,sides:[{dir:'R',k:[1,4],next:next(1)}]},
    {cap:[0,0],same:false,sides:[{dir:'R',k:1,next:[2]}]},
  ];
  const c=success(findLazyObstruction(q),'refuted');
  assert.deepEqual(c.steps,[{state:0,n:0,r:0,dir:'L',k:3,slot:3}]);
  assert.deepEqual(c.terminal,{state:2,n:1,r:1,dir:'R',k:1});
  success(verifyLazyObstruction(q,c),'refuted');
  corrupt(c,d=>verifyLazyObstruction(q,d),[
    d=>{d.steps[0].slot=4},d=>{d.terminal.dir='L'},d=>{d.steps[0].dir='R'},
    d=>{d.terminal.r++},d=>{d.terminal.state=1},
  ]);
  q.rule.states[0].sides[0].next=[1,1,1,1,2];
  success(proveLazyAxis(q));
  failure(findLazyObstruction(q,{maxDepth:3}),'limit');
  const fake=copy(c);fake.question=q;fake.steps[0].slot=4;
  failure(verifyLazyObstruction(q,fake));
  fake.terminal.r=0;
  failure(verifyLazyObstruction(q,fake));
  const dynamic=copy(q);
  dynamic.rule.states[0].sides[0]={dir:'L',k:[1,3],next:{...next(1),lastSource:2}};
  const actual=success(findLazyObstruction(dynamic),'refuted');
  assert.deepEqual(actual.steps,c.steps);
  success(verifyLazyObstruction(dynamic,actual),'refuted');
  const empty=growth(0), noSquare=success(findLazyObstruction(empty),'refuted');
  assert.equal(noSquare.steps.length,0);
  success(verifyLazyObstruction(empty,noSquare),'refuted');
  failure(verifyLazyObstruction(growth(),noSquare));
});
