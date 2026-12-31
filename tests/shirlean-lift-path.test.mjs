import test from 'node:test';
import assert from 'node:assert/strict';
import {searchMarkedHeight} from '../src/shiros/apps/web/shirlean/marked-height.mjs';
import {markedHeightSource} from '../src/shiros/apps/web/shirlean/marked-height-data.mjs';
import {proveLiftRule,readLiftPath,liftPathSource} from '../src/shiros/apps/web/shirlean/lift-path.mjs';
import {verifyLiftPath,verifyLiftRule} from '../src/shiros/apps/web/shirlean/lift-path-verify.mjs';
import {check,replay} from '../src/shiros/apps/web/shirlean/index.mjs';

const q={source:'let a = cell()\nassume compose(identity(a), identity(a)) == identity(a)\n'};
const ok=r=>{assert.equal(r.ok,true,JSON.stringify(r.issue));return r;};
const cp=x=>JSON.parse(JSON.stringify(x));
const p=ok(proveLiftRule(q)).certificate;
const top=d=>Array.from({length:d},(_,i)=>({dir:i%2?'L':'R',slot:0}));
function agree(q,p,path,old=true) {
  const x=ok(readLiftPath(q,p,path));
  const y=ok(verifyLiftPath(cp(q),cp(p),cp(path),cp(x.certificate)));
  assert.deepEqual(y.head,x.head);
  if(old) {
    const z=ok(liftPathSource(q,p,path,cp(x.certificate)));
    const direct=check(z.source);
    if(direct.ok) ok(replay(z.source,cp(direct.certificate)));
    else {
      assert.equal(direct.issue.code,'limit');
      // Legacy printing expands all aliases. For the separate cross-check
      // give each composite one fresh name, constrained only by its earlier
      // inputs. Each solution extends uniquely. Never used by path replay.
      const seen=new Set();
      const concise=z.source.replace(/^let (lh\d+) = (.+)$/gm,(_,x,y)=>{
        assert(!seen.has(x));
        for(const id of y.match(/lh\d+/g)??[])assert(seen.has(id));
        seen.add(x);
        return 'let '+x+' = cell()\nassume '+x+' == '+y;
      });
      const proof=ok(check(concise));
      ok(replay(concise,cp(proof.certificate)));
    }
  }
  return x;
}
test('SM120.29–30 · lifted square, real asymmetric boundaries below a are not identified',()=>{
  assert.equal(verifyLiftRule(q,cp(p)).status,'proved');
  for(const source of [q.source+'assume source(a) == target(a)\n',q.source.replace('compose','identity'),
    q.source.replace('identity(a))','identity(a, 2))'),q.source.replace('== identity(a)','== a')])
    assert.equal(proveLiftRule({source}).ok,false);
  for(const f of [x=>x.next[2]=0,x=>x.base[0]=0,x=>x.sides.pop(),x=>x.question.source+=' ']) {
    const a=cp(p);f(a);assert.equal(verifyLiftRule(q,a).ok,false);
  }
  assert.equal(check(q.source+'separate(source(a), target(a))').ok,true);
});
test('SM120.30 · read both complete cylinders at every step, check again with old kernel',()=>{
  for(let d=0;d<=5;d++) {
    const x=agree(q,p,top(d),d<=3);
    const rows=x.certificate.heads;
    assert.equal(rows.length,d+1);
    for(const [i,row] of rows.entries()) {
      assert.equal(row.h,i+1);
      assert.equal(row.same,true);
      for(const side of row.sides) {
        assert.equal(side.k,i+1);
        assert.equal(row.main,side.candidate);
        assert.equal(side.slots.length,2*i+1);
        side.slots.forEach(({h},index)=>assert.equal(h,i+2-Math.ceil(index/2)));
      }
    }
  }
  const x=agree(q,p,top(19),false);
  assert.equal(x.head.h,20);
  assert.equal(liftPathSource(q,p,top(19),x.certificate).status,'limit');
});
test('SM120.30 · all independent cardinalities at one depth, both face choices',()=>{
  const d=6;
  const w=agree(q,p,top(d),false);
  for(const dir of ['L','R'])for(let i=0;i<2*d+1;i++) {
    const path=[...top(d),{dir,slot:i}];
    const x=agree(q,p,path,false);
    assert.deepEqual(x.certificate.heads.slice(0,-1),w.certificate.heads);
    assert.deepEqual(x.certificate.terms.slice(0,w.termCount),w.certificate.terms);
    assert.equal(x.head.h,d+2-Math.ceil(i/2));
    assert.equal(x.head.main,w.head.sides[Number(dir==='R')].slots[i].cell);
  }
  assert.equal(readLiftPath(q,p,[{dir:'L',slot:1}]).status,'invalid');
  assert.equal(readLiftPath(q,p,top(4),{maxAxis:3}).status,'limit');
  assert.equal(readLiftPath(q,p,top(4),{maxWork:20}).status,'limit');
});
test('SM120.30 · corrupt premises, never queried branch, actual child and guarded recursion',()=>{
  const path=top(4),c=ok(readLiftPath(q,p,path)).certificate;
  for(const f of [x=>x.terms[0]=['z'],x=>x.terms[1]=['s',0,1],x=>x.terms.push(['s',0,1]),
    x=>x.heads[2].main=x.heads[1].main,x=>x.heads[1].sides[1].candidate=1,
    x=>x.heads[3].sides[0].slots.pop(),x=>x.heads[4].sides[0].slots[2].L++,
    x=>x.heads[2].sides[1].slots.reverse(),x=>x.heads.pop(),x=>x.rule.candidate='new',
    x=>x.heads[3].sides[1].v=x.heads[2].main,x=>x.terms[3]=['M',0,1,0]]) {
    const a=cp(c);f(a);assert.equal(verifyLiftPath(q,p,path,a).ok,false, String(f));
  }
  assert.equal(verifyLiftPath(q,p,[],c).ok,false);
});
test('SM120.35 · unfold the selected row, distinct k on one candidate and a marked bottom',()=>{
  const marks=[1,2],h=2,L=2;
  const side=(dir,r,next=Array(6).fill(0))=>({dir,r,next});
  const z={source:markedHeightSource(marks,h,L),marks,h,L,
    states:[[{same:true,sides:[side('L',1,[1,1,1,1,1,2]),side('R',2,[1,1,1,1,1,1])]}],
      [{same:false,sides:[side('L',1,Array(6).fill(1))]}],
      [{same:false,sides:[side('R',2,Array(6).fill(2))]}]]};
  const proof=ok(searchMarkedHeight(z)).certificate;
  const a=agree(z,proof,[]);
  assert.deepEqual(a.head.sides.map(s=>s.k),[2,1]);
  for(const [dir,slot] of [['L',0],['L',1],['L',2],['R',0]]) {
    const b=agree(z,proof,[{dir,slot}]);
    assert.equal(b.head.state,slot===2?2:1);
  }
  const copy=cp(z);copy.states[0][0].sides[0].next[4]=2;
  const no=ok(searchMarkedHeight(copy));
  assert.equal(no.status,'insufficient');
  assert.equal(readLiftPath(copy,no.certificate,[]).ok,false);
});
test('SM120.24 · nontrivial root parameter and its order of presentation',()=>{
  for(let h=1;h<7;h++) {
    const marks=[1],L=1;
    const z={source:markedHeightSource(marks,h,L),marks,h,L,
      states:[[{same:false,sides:[{dir:'R',r:1,next:Array(6).fill(0)}]}]]};
    const proof=ok(searchMarkedHeight(z)).certificate;
    agree(z,proof,[{dir:'R',slot:0}],h<=4);
  }
});
