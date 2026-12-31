import test from 'node:test';
import assert from 'node:assert/strict';
import { axisLaws } from '../src/shiros/apps/web/shirlean/axis-laws.mjs';
import { axisDiamond,axisStep,replayAxes } from '../src/shiros/apps/web/shirlean/axis-rules.mjs';
import { axisTable,sameMultiple } from '../src/shiros/apps/web/shirlean/AxisTable.mjs';
import {check,replay} from '../src/shiros/apps/web/shirlean/index.mjs';
import {parseAxes,axisSamples} from '../src/shiros/apps/web/shirlean/axis-code.mjs';
const I=a=>['I',a], C=(k,a,b=a)=>[k,a,b], E=n=>n?I(E(n-1)):'z';
const rep=(n,t=E(2),k=1)=>n===1?t:C(k,t,rep(n-1,t,k));
const p=C(2,E(2),rep(3)), q=C(2,rep(2)), r=rep(2);
const copy=x=>JSON.parse(JSON.stringify(x));
const key=JSON.stringify;
function supports(t,bits=0,up=0){
  if(t==='z')return [bits];
  if(t[0]==='I')return supports(t[1],bits,up+1);
  const m=bits|(1<<(t[0]+up-1));
  return [...supports(t[1],m,up),...supports(t[2],m,up)];
}
function run(a,b,mode,kernel=true){
  const d=axisTable(a,b), out=axisLaws(a,b,mode);
  const log=replayAxes(a,b,copy(out.certificate));
  assert.equal(out.source,log.source);
  assert.equal(log.equal,d.equal[mode]);
  assert.equal(log.assumptions,log.source.match(/^assume /gm)?.length||0);
  assert.equal(log.steps.length,out.certificate.left.length+out.certificate.right.length);
  if(log.equal){
    assert.deepEqual(log.normalLeft,log.normalRight);
    const u=supports(a),v=supports(b);
    assert.deepEqual([...log.mapping].sort((i,j)=>i-j),u.map((_,i)=>i+1));
    if(mode==='M')assert.deepEqual(log.mapping.map(i=>v[i-1]),u);
  }
  if(kernel){
    const result=check(out.source);
    assert.ok(result.ok,JSON.stringify(result.issue));
    assert.equal(result.stats.conditions,out.assumptions);
    const again=replay(out.source,copy(result.certificate));
    assert.ok(again.ok,JSON.stringify(again.issue));
    assert.deepEqual(again.stats,result.stats);
    assert.ok(!replay(out.source+'\n',result.certificate).ok);
  }
  return out;
}

test('一次移根与不许移根的同乘各自给出可回放的推导',()=>{
  assert.equal(run(p,q,'M').equal,false);
  const a=run(p,q,'N');
  assert.deepEqual(a.byRule,{shift:1});
  assert.ok(!check(a.source.replace(/^assume .*$/m,'')).ok);
  const b=run(axisDiamond(p,r),axisDiamond(q,r),'M');
  assert.equal(b.equal,true);
  assert.equal(b.steps.length,30);
  assert.equal(b.assumptions,14);
  assert.ok(!b.byRule.shift);
  assert.throws(()=>axisDiamond(E(1),p),{code:'depth'});
  assert.throws(()=>axisDiamond(rep(9),rep(8)),{code:'limit'});
});

test('原有面不同，须先改写内层才能在外侧接合',()=>{
  const x=I(C(1,E(1))), y=C(2,E(2));
  const m=C(1,I(x),I(y)),n=C(1,I(p),I(q));
  assert.equal(run(x,y,'M').equal,true);
  assert.equal(run(m,C(1,I(y)),'M').equal,true);
  assert.equal(run(n,C(1,I(q)),'N').equal,true);
  assert.throws(()=>axisLaws(n,n,'M'),{code:'faces'});
  assert.throws(()=>axisLaws(C(1,E(2),y),E(2),'N'),{code:'faces'});
  assert.throws(()=>axisLaws(p,q,'raw'),{code:'certificate'});
  assert.equal(run('z',E(3),'M').equal,false);
  assert.equal(run('z','z','N').equal,true);
});

test('不读取路径规划的回验会拒绝换题、越界、删步、伪造和未合型的方格',()=>{
  const c=axisLaws(p,q,'N').certificate;
  assert.throws(()=>replayAxes(q,p,c),{code:'certificate'});
  assert.throws(()=>replayAxes(p,q,{...c,mode:'M'}),{code:'certificate'});
  for(const patch of [{source:'assume P == Q'},{left:[['l','invent']]},{left:[['i','push']]},{right:[]},
    {right:[['r','swap'],['l','push']]},{right:Array(2050).fill(['','swap'])}]){
    assert.throws(()=>replayAxes(p,q,{...c,...patch}));
  }
  const E2=E(2), V=C(2,E2), a=C(1,C(2,E2,V),C(2,V,E2));
  assert.ok(axisTable(a,a).left.M);
  assert.equal(axisTable(axisStep(a,['','square'],'M').tree,a).left.M,false);
  const bad={...c,input:[a,a],mode:'M',left:[['','square']],right:[]};
  assert.throws(()=>replayAxes(a,a,bad),{code:'faces'});
  assert.throws(()=>axisLaws(rep(20,E(12)),E(1),'N'),{code:'limit'});
  const x=I(C(1,E(1))), y=C(2,E(2)), z=C(1,I(x),I(y));
  for(const mode of ['M','N']){
    const badOrder=copy(axisLaws(z,z,mode).certificate);
    badOrder.left.unshift(['','swap'],['','swap']);
    assert.throws(()=>replayAxes(z,z,badOrder),{code:'order'});
  }
  const v=rep(52,E(1)); // this line has a legal shape, although its lifted expansion need not fit
  assert.throws(()=>axisLaws(I(I(I(v))),E(1),'M'),{code:'limit'});
});

test('同一底叶轴集内先换整列再搬单叶，不同轴集保持分开',()=>{
  const g=(...ns)=>ns.map(n=>rep(n,E(3))).reduceRight((b,a)=>[2,a,b]);
  let t=run(g(6,1,4,1),g(1,1,2,8),'M');
  assert.ok(t.equal && t.steps.length>50);
  const big=(a,b,c,d)=>[3,rep(a,E(3)),[3,rep(b,E(3)),[2,rep(c,E(3)),rep(d,E(3))]]];
  for(const mode of ['M','N']){
    t=run(big(1,3,2,2),big(2,2,1,3),mode);
    assert.equal(t.equal,mode==='N');
  }
  const s=rep(3,E(2),2);
  const t1=C(1,s,s),t2=rep(3,rep(2),2);
  assert.equal(run(t1,t2,'M').equal,true);
  assert.equal(run(t1,t2,'N').equal,true);
  assert.equal(sameMultiple(t1,t2,p),true);
});

test('有序平树按二分逐层列举，逐表检查代表唯一、逐叶配名与内核样本',()=>{
  const limits=[[1,6],[2,6],[3,5],[4,5]];
  let total=0, actual=0;
  for(const [d,n] of limits){
    for(const mode of ['M','N']){
      const small=[[],[E(d)]], seen=new Map(), forms=new Map();
      for(let k=1;k<=n;k++){
        if(k>1)small[k]=[];
        for(let s=1;s<k;s++)for(const a of small[s])for(const b of small[k-s])for(let j=1;j<=d;j++){
          const t=[j,a,b];
          if(axisTable(t,'z').left[mode])small[k].push(t);
        }
        for(const a of small[k]){
          const info=axisTable(a,'z').left;
          const signature=key(mode==='N'?info.p:info.rows);
          const b=seen.get(signature)||a;
          seen.set(signature,b);
          const kernel=total%31===0;
          const out=run(a,b,mode,kernel);
          const norm=key(out.normalLeft);
          assert.equal(forms.get(signature)||norm,norm);
          forms.set(signature,norm);
          assert.ok(out.equal);total++;if(kernel)actual++;
        }
      }
      assert.equal(forms.size,new Set(forms.values()).size);
    }
  }
  assert.ok(total>1000&&actual>=50);
  console.log({total,kernelReplays:actual});
});

test('回验先冻结 JSON 输入，重复取得同一步不能改变配名',()=>{
  const x=C(1,E(1)), c=axisLaws(x,x,'M').certificate;
  const step=['','swap'];let reads=0;
  Object.defineProperty(step,1,{get(){return ++reads===2?'assoc':'swap'}});
  c.left=[step];
  const out=replayAxes(x,x,c);
  assert.equal(reads,1);assert.deepEqual(out.mapping,[2,1]);assert.equal(out.steps[0].rule,'swap');
  const cycle={};cycle.next=cycle;
  assert.throws(()=>replayAxes(x,x,cycle),{code:'certificate'});
});

test('多轴树试算语法没有任意求值，八份算例均能读入',()=>{
  for(const [name,source] of axisSamples){
    const d=parseAxes(source);
    const info=axisTable(d.left,d.right);
    if(name==='不能接合')assert.equal(info.equal.N,null);
    else assert.notEqual(info.equal.N,null,name);
    assert.deepEqual(parseAxes(JSON.stringify(d)),d);
  }
  const s=parseAxes('let 甲 = e(1); P = copies(1, 2, 甲); Q = row(2,1)');
  assert.equal(axisTable(s.left,s.right).equal.raw,true);
  for(const src of ['','P = P;Q=z','P = e(1);P = z;Q = z','P = c(1,z); Q=z','P = alert(1); Q=z',
    'P = (1+1);Q=z', 'P=row(1,3,1); Q=z', 'P=Q=1','P=e(13) Q=z', 'P=c(0,z,z);Q=z',
    'P = e(1); Q = window.location', 'let z=e(1); P=z; Q=z', '{"right": "z"}'])
      assert.throws(()=>parseAxes(src));
  assert.throws(()=>parseAxes('P = copies(1,64,e(2)); Q = copies(1,2,P)'),{code:'limit'});
  const rec=parseAxes(axisSamples[0][1]);
  const d=axisTable(rec.left,rec.right);
  assert.deepEqual(d.left.mCuts,[]);
  assert.deepEqual(d.right.mCuts,[1]);
});
