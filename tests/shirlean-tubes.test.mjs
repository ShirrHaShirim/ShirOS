import test from 'node:test';
import assert from 'node:assert/strict';
import {tubeReport,tubeSource,plainCost} from '../src/shiros/apps/web/shirlean/axis-tubes.mjs';
import {auditExtension} from '../src/shiros/apps/web/shirlean/axis-extension.mjs';
import {axisDiamond} from '../src/shiros/apps/web/shirlean/axis-rules.mjs';
import {check,replay} from '../src/shiros/apps/web/shirlean/index.mjs';
import {parse} from '../src/shiros/apps/web/shirlean/syntax.mjs';
const I=a=>['I',a],C=(k,a,b=a)=>[k,a,b],e=I('z'),E=I(e),D=C(1,E);
const p=C(2,E,C(1,E,D)),q=C(2,D);
function go(x,y,kind,order,rungs=0){
  const a=tubeSource(x,y,{kind,order,rungs});
  const r=check(a.source);
  assert.ok(r.ok,JSON.stringify({kind,order,rungs,issue:r.issue}));
  assert.equal(r.stats.conditions,2*a.count);
  const log=auditExtension(parse(a.source),kind);
  assert.equal(log.count,a.count);
  assert.deepEqual(log.names.map(t=>[t.line,t.name]),a.plan.map(t=>[t.line,t.name]));
  assert.equal(a.slots.length,2*order-1);
  assert.ok(replay(a.source,JSON.parse(JSON.stringify(r.certificate))).ok);
  assert.ok(!replay(a.source+' ',r.certificate).ok);
  if(kind==='M'||kind==='N'){
    assert.equal(log.highest,a.report.height+1+rungs);
    if(rungs){
      const f=3*(2**rungs)-2;
      const expected=order===a.report.spill?order*f-2:
        order===a.report.rho?order*f:(order-1)*f+f/2;
      assert.equal(a.count,expected);
    }
  }else assert.equal(a.count,plainCost(a.report,order));
  assert.ok(!a.source.includes('assume '));
  return a;
}
test('两列四叶，普通二阶筒与两种带逆的扩表',()=>{
  assert.deepEqual(tubeReport(p,q),{height:2,rho:1,raw:[2,3],M:[],N:[1,2,3],spill:4});
  assert.equal(go(p,q,'raw',2).count,0);
  assert.equal(go(p,q,'free',1).count,1);
  assert.equal(go(p,q,'N',2,2).count,15);
  for(const k of ['M','N'])go(p,q,k,4,1);
  assert.throws(()=>go(p,q,'M',2,1),{code:'class'});
  assert.throws(()=>go(p,q,'N',5,1),{code:'absent'});
  const a=axisDiamond(p,D),b=axisDiamond(q,D);
  assert.equal(tubeReport(a,b).rho,1);
  go(a,b,'M',1,2);
  assert.deepEqual(tubeReport(a,b).M,[1,2,3]);
});
test('一阶面先不相合。第二阶共用同一箭，第三阶不用添名',()=>{
  const F=I(C(1,e)),A=C(2,E,F),B=C(2,F,E);
  const a=tubeReport(A,B);
  assert.deepEqual(a,{height:2,rho:2,raw:[3],M:[2,3],N:[2,3],spill:4});
  assert.deepEqual([1,2,3,4,5].map(n=>plainCost(a,n)),[null,2,0,3,4]);
  for(const k of ['M','N','free','raw'])assert.throws(()=>go(A,B,k,1),{code:'faces'});
  assert.deepEqual(go(A,B,'free',2).slots,['h0','h1','h1']);
  for(const k of ['M','N'])for(const l of [0,1,2,3])go(A,B,k,2,l);
  go(A,B,'raw',3);
  go(A,B,'free',6);
});
test('独立名字以下的两面仍然分开，零层提升在扩表里能有逆',()=>{
  for(const n of [1,2,3,4,5,6,7])assert.equal(go('z','z','free',n).count,n-1);
  assert.equal(go('z','z','M',2,2).count,18);
  assert.equal(go('z','z','N',1,2).count,5);
  assert.throws(()=>go('z','z','raw',2),{code:'absent'});
  for(const k of ['M','N']){
    assert.throws(()=>go(e,C(1,e),k,2,1),{code:'class'});
    assert.equal(go(e,C(1,e),k,3,1).count,10);
  }
});
test('真实检查器与扩表读数分开。换成较弱的表、未先证平行或擅入等式均会被发现',()=>{
  const doc=go(p,q,'N',2,1),s=doc.source;
  assert.throws(()=>auditExtension(parse(s),'M'),{code:'value'});
  assert.throws(()=>auditExtension(parse(s),'raw'),{code:'extension'});
  const bypass=s.split('\n').filter((_,i)=>i!==doc.plan[0].line-2).join('\n');
  assert.ok(check(bypass).ok);
  assert.throws(()=>auditExtension(parse(bypass),'N'),{code:'guard'});
  const inject=s+'assume z == z\n';
  assert.ok(check(inject).ok);
  assert.throws(()=>auditExtension(parse(inject),'N'),{code:'extension'});
  assert.ok(!check(s.replace('[h0, h1, h1]','[h1, h0, h1]')).ok);
  assert.ok(!check(s.replace('let h0 = arrow(P1, Q1)','let h0 = arrow(Q1, P1)')).ok);
  const forbidden='let z = cell()\nprove parallel(source(z), target(z))\nlet w = arrow(source(z), target(z))\n';
  assert.ok(check(forbidden).ok);
  assert.throws(()=>auditExtension(parse(forbidden),'M'),{code:'extension'});
});
test('不合型、伪造模式、超限和读数的边界分开处理',()=>{
  assert.throws(()=>tubeReport(C(1,E,C(2,E)),E),{code:'faces'});
  assert.throws(()=>tubeReport(I(q),p),{code:'depth'});
  assert.throws(()=>tubeSource(p,q,{kind:'bad'}),{code:'mode'});
  assert.throws(()=>tubeSource(p,q,{kind:'free',rungs:1}),{code:'mode'});
  assert.throws(()=>tubeSource(p,q,{kind:'N',order:2,rungs:4}),{code:'limit'});
  assert.throws(()=>tubeSource(p,q,{kind:'free',order:13}),{code:'limit'});
  assert.throws(()=>tubeSource(p,q,{order:0}),{code:'order'});
});
test('不调用读数程序，以直接取面的递推重算最早相合阶',()=>{
  const f=t=>t[0]==='I'?t[1]:t[0]===1?f(t[2]):C(t[0]-1,f(t[1]),f(t[2]));
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  let previous=['z'],cases=0,proofs=0;
  for(let h=1;h<=4;h++){
    const xs=previous.slice(0,6).map(I);
    const pool=xs.slice();
    for(let j=1;j<=h;j++)for(const a of xs)for(const b of xs){
      let x=a,y=b;
      for(let k=0;k<j;k++){x=f(x);y=f(y)}
      if(same(x,y))pool.push(C(j,a,b));
    }
    for(const a of pool)for(const b of pool){
      let x=a,y=b,r=0;
      while(!same(x,y)){x=f(x);y=f(y);r++}
      const log=tubeReport(a,b);
      assert.equal(log.rho,r);cases++;
      if(cases%137===3&&proofs<35){
        go(a,b,'raw',r+1);
        go(a,b,'free',Math.max(1,r));
        if(log.N.length)go(a,b,'N',log.N[0],1);
        proofs++;
      }
    }
    previous=pool;
  }
  assert.ok(cases>=3500&&proofs>=25,JSON.stringify({cases,proofs}));
});
