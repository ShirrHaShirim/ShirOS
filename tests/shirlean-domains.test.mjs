import {check,replay} from '../src/shiros/apps/web/shirlean/index.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseDomains,domainCode,domainSamples} from '../src/shiros/apps/web/shirlean/domain-code.mjs';
import {domainWitness,readDomains,domainRecord,verifyDomains} from '../src/shiros/apps/web/shirlean/axis-domains.mjs';
const text=JSON.stringify;
const equal=(x,y)=>text(x)===text(y);
const id=x=>['I',x];
const E=n=>n?id(E(n-1)):'z';
const pair=(k,a,b)=>[k,a,b];
const form=(k,a,b)=>a&&b&&equal(face(a,k),face(b,k))?pair(k,a,b):null;
function face(t,k){
  if(!k)return t;
  assert.ok(t&&t!=='z');
  if(t[0]==='I')return face(t[1],k-1);
  return t[0]>k?pair(t[0]-k,face(t[1],k),face(t[2],k)):face(t[2],k);
}
function evaluate(x,values){
  if(typeof x==='string')return x==='z'?x:values[x];
  if(x[0]==='e')return E(x[1]);
  if(x[0]==='f'){const a=evaluate(x[2],values);return a?face(a,x[1]):null}
  if(x[0]==='I'){const a=evaluate(x[1],values);return a?id(a):null}
  return form(x[0],evaluate(x[1],values),evaluate(x[2],values));
}
function actually(d,values){
  for(const {left,right} of d.given){
    const t=evaluate(left,values);
    if(!t||(right&&!equal(t,evaluate(right,values))))return null;
  }
  return d.reads.map(x=>evaluate(x,values));
}
function verifySample(d,record,certificate=false){
  const w=record.witness;
  if(!w.ok)return;
  const values=Object.fromEntries(w.vars.map(({name,tree})=>[name,tree]));
  for(const x of Object.values(values))assert.ok(x);
  const seen=actually(d,values);
  assert.ok(seen);
  assert.deepEqual(w.rows.map(r=>r.ok),seen.map(Boolean));
  for(const [i,r] of w.rows.entries()){
    if(r.ok)assert.deepEqual(r.tree,seen[i]);
    else assert.notEqual(text(r.first),text(r.second));
  }
  if(certificate){
    const result=check(w.source);
    assert.ok(result.ok,JSON.stringify(result.issue));
    assert.ok(replay(w.source,JSON.parse(text(result.certificate))).ok);
    assert.equal(result.stats.conditions,0);
  }
}

test('SM72.1–6. Downward constraints catch occurs checks, clashes and wrong heights',()=>{
  assert.equal(readDomains(domainSamples[0][1]).rows[0].reason.code,'occurs');
  assert.equal(readDomains(domainSamples[6][1]).rows[0].reason.height,1);
  const raw='mode = raw\nheight = 1\nsame(lift(x0),lift(c(1,x1,x1)))\nA=x0';
  const w=domainWitness(raw,0,false);
  assert.deepEqual(w.vars[0].tree,pair(1,E(1),E(1)));
  assert.equal(readDomains('same(x0,e(1))\nA=x0').base.reason.code,'depth');
  assert.equal(readDomains('mode=raw\nA=lift(c(2,x0,x0))\nB=c(3,lift(x0),lift(x0))').equal.reason.code,'root');
  assert.equal(readDomains('A = face(1,c(1,e(2),c(2,e(2),e(2))))').rows[0].ok,false);
  assert.equal(readDomains('height=0\nA=x0\nB=z').both.equal,true);
});

test('SM72.7–12. Minimum versus separating fillings, including raw lifts',()=>{
  const s=domainSamples[5][1];
  const small=domainWitness(s,0,false),large=domainWitness(s,0,true);
  assert.deepEqual(small.rows.map(t=>t.ok),[true,true]);
  assert.deepEqual(large.rows.map(t=>t.ok),[true,false]);
  assert.deepEqual(large.vars[0].tree,pair(2,E(2),E(2)));
  assert.equal(large.marked,true);
  const typed=readDomains('mode = raw\nheight = 3\nx0=input(1)\nx1=input(2)\nA=c(1,lift(x0),x1)\nB=x1');
  assert.ok(typed.both.ok&&!typed.equal.ok);
  assert.equal(typed.equal.reason.code,'occurs');
  const sameRoot=readDomains('mode = raw\nheight = 1\nx1=input(2)\nA=lift(x0)\nB=x1');
  assert.ok(sameRoot.equal.ok&&!sameRoot.both.equal);
  assert.equal(typed.both.equal,false);
  assert.equal(readDomains('mode=raw\nA=face(1,lift(x1))\nB=x1').both.equal,true);
  const raw=domainRecord('mode=raw\nheight=2\nsame(face(1,x0),face(1,x1))\nA=x0\nB=x1','both');
  assert.notDeepEqual(raw.witness.rows[0].tree,raw.witness.rows[1].tree);
  verifySample(parseDomains(raw.source),raw,true);
});

test('SM68 and SM71. A typed nonadjacent self-insertion has both domains equal',()=>{
  const adjacent=readDomains(domainSamples[1][1]),far=readDomains(domainSamples[2][1]);
  assert.deepEqual(adjacent.rows.map(x=>x.forces),[[0],[1]]);
  assert.deepEqual(far.rows.map(x=>x.forces),[[0,1],[0,1]]);
  assert.ok(far.both.ok&&!far.both.equal&&!far.equal.ok);
  assert.equal(adjacent.both.ok,false);
  const two=readDomains('W=c(1,x0,x1)\nA=put(W,0)\nB=put(W,1)');
  assert.equal(two.groups.length,1);
});

test('SM72.13–17. Empty covers, distinct results, five bracketings and 132 bracketings',()=>{
  const s=domainSamples[3][1],p=readDomains(s);
  assert.equal(p.rows.length,5);
  assert.deepEqual(p.base.forces,[1,2,3]);
  assert.deepEqual(p.maximal,[1]);
  const valid=domainWitness(s).rows.filter(t=>t.ok);
  assert.equal(new Set(valid.map(x=>x.id)).size,3);
  assert.equal(new Set(valid.map(x=>x.face)).size,3);
  const u=domainSamples[4][1];
  assert.deepEqual(readDomains(u).base.forces,[]);
  assert.deepEqual(domainWitness(u).rows.map(t=>t.ok),[false,false]);
  const all='height = 3\nword = chain(x0,1,x1,2,x2,3,x3,1,x4,2,x5,3,x6)';
  assert.equal(readDomains(all).rows.length,132);
  assert.equal(readDomains('word=chain(e(2),1,c(2,e(2),e(2)))').maximal.length,0);
});

test('SM72.19–22. Free counts are independent of order; a repeated doubling stays shared',()=>{
  const s='height=2\nneed(c(1,x0,x1))\nsame(x1,x2)\nA=x2';
  const t='height=2\nsame(x2,x1)\nneed(c(1,x1,x0))\nA=x2';
  assert.equal(readDomains(s).base.dimension,3);
  assert.equal(readDomains(t).base.dimension,3);
  const data=['height=1'];
  for(let j=0;j<30;j++)data.push('same(x'+j+',c(1,x'+(j+1)+',x'+(j+1)+'))');
  data.push('A=x0');
  const g=readDomains(data.join('\n'));
  assert.equal(g.rows[0].dimension,1);
  const w=domainWitness(g.source,0,false);
  assert.equal(w.ok,true);
  assert.equal(w.rows[0].tree,null);
  assert.match(w.omitted,/原稿/);
});

test('Every small example in every selection is reevaluated directly, checked and replayed',()=>{
  for(const [,s] of domainSamples){
    const d=parseDomains(s),q=readDomains(s);
    for(const key of ['base',...q.rows.keys(),...(q.both?['both','equal']:[])]){
      const record=domainRecord(s,key);
      assert.deepEqual(verifyDomains(JSON.parse(text(record))),record);
      verifySample(d,record,true);
    }
    const forged=domainRecord(s);
    forged.report.base.ok=!forged.report.base.ok;
    assert.throws(()=>verifyDomains(forged),{code:'mismatch'});
  }
});

test('Exhaustive independent check on small closed fillings and mixed repeated symbols',()=>{
  let seed=92861,pairs=0,fillings=0;
  const next=n=>(seed=(seed*16807)%2147483647)%n;
  function term(n){
    if(n===1)return ['x0','x1','e(2)','x0'][next(4)];
    const k=next(n-1)+1;
    return pair(next(2)+1,term(k),term(n-k));
  }
  const e=E(2),dots=[e,pair(1,e,e),pair(2,e,e)];
  const trees=[...dots];
  for(const d of dots.slice(1))for(const t of [form(1,d,e),form(2,e,d),form(2,d,e),form(1,d,d)])if(t)trees.push(t);
  for(let i=0;i<160;i++){
    const a=term(1+next(5)),b=term(1+next(5));
    const s=(i%5===0?'need(c(1,x0,x1))\n':'')+'A='+domainCode(a)+'\nB='+domainCode(b);
    const d=parseDomains(s),r=readDomains(s);
    for(const key of ['base',0,1,'both','equal']){
      const w=domainWitness(s,key,true);
      const plan=Number.isInteger(key)?r.rows[key]:r[key];
      assert.equal(w.ok,plan.ok);
      if(!w.ok)continue;
      verifySample(d,{witness:w});
      assert.deepEqual(w.rows.flatMap((q,k)=>q.ok?[k]:[]),plan.forces);
    }
    for(const x0 of trees)for(const x1 of trees){
      const act=actually(d,{x0,x1});if(!act)continue;
      fillings++;
      for(const [j,t] of act.entries())if(t){
        assert.ok(r.rows[j].ok);
        for(const k of r.rows[j].forces)assert.ok(act[k]);
      }
      if(act[0]&&act[1]){
        assert.ok(r.both.ok);
        if(equal(...act))assert.ok(r.equal.ok);
        else assert.equal(r.both.equal,false);
      }
    }
    pairs++;
  }
  assert.ok(pairs===160&&fillings>10000);
});

test('Malformed input, resource limits and record tampering stay separate from impossibility',()=>{
  for(const s of ['','A=x0;eval(1)','A=c(1,x0,x0)\nB = B','A = e(-1)','A = c(3,x0,x1)',
    'A = c(1,x0,e(1))','word=chain(x0,1,x1)\nB=x0','A=put(c(2,x0,x2),0)','A=lift(x0)']){
    assert.throws(()=>readDomains(s),{code:'syntax'});
  }
  assert.throws(()=>readDomains('height=13\nA=x0'),{code:'limit'});
  assert.throws(()=>readDomains('word=chain(x0,1,x0,1,x0,1,x0,1,x0,1,x0,1,x0,1,x0)'),{code:'limit'});
  const rec=domainRecord('A=x0\nB=x1','both');
  rec.witness.vars[0].value='forged';
  assert.throws(()=>verifyDomains(rec),{code:'mismatch'});
});
