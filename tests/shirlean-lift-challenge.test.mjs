// Independent numerical interpretation of SM120.22–35. The model retains two
// different boundary maps even at the bottom. Test inputs are self contained.
import test from 'node:test';
import assert from 'node:assert/strict';
import {searchMarkedHeight} from '../src/shiros/apps/web/shirlean/marked-height.mjs';
import {proveLiftRule,readLiftPath,liftPathSource} from '../src/shiros/apps/web/shirlean/lift-path.mjs';
import {verifyLiftPath,verifyLiftRule} from '../src/shiros/apps/web/shirlean/lift-path-verify.mjs';

const one={source:'let a = cell()\nassume identity(a) == compose(identity(a), identity(a), axis=1)\n'};
const ok=x=>{ assert.equal(x.ok,true,JSON.stringify(x.issue)); return x; };
const cp=x=>JSON.parse(JSON.stringify(x));
const pathTo=n=>Array.from({length:n},(_,i)=>({dir:i%2?'L':'R',slot:0}));
const arm=(dir,r,b=0)=>({dir,r,next:Array.isArray(b)?b:Array(6).fill(b)});
function question(marks,h,L,states) {
  const e=i=>i?'identity(a, '+i+')':'a', rows=['let a = cell()'];
  for(const i of marks) rows.push('assume compose('+e(i)+', '+e(i)+', axis=1) == '+e(i));
  rows.push('let z = cell()');
  for(let d=1;d<=h-L;d++)rows.push('assume source(z, '+d+') == target(z, '+d+')');
  rows.push('assume '+(h===L?'z':'source(z, '+(h-L)+')')+' == '+e(L));
  return {source:rows.join('\n')+'\n',marks,h,L,states};
}

// Two distinct parallel 0-boundaries 0 and 1, then a primitive arrow 2:0→1.
// Other cells are fresh except at the declared first-axis products.
// This is a lazy fragment of a total model on all composable pairs.
function model(q,mode) {
  const st=[[0,0],[0,0],[0,1]],seen=new Map(),marked=new Set();
  function enter(key,s,t) {
    assert.deepEqual(st[s],st[t]); // globularity
    if(!seen.has(key)) seen.set(key,st.push([s,t])-1);
    const v=seen.get(key);
    assert.equal(st[v][0],s);assert.equal(st[v][1],t);
    return v;
  }
  function F(x,sign,n=1) {
    for(let i=0;i<n;i++)x=st[x][sign];
    return x;
  }
  function I(x,n=1) {
    for(let i=0;i<n;i++)x=enter('I'+x,x,x);
    return x;
  }
  function M(y,k,x) {
    assert.equal(F(y,0,k),F(x,1,k),'unproved seam in the interpreted term');
    if(k===1 && x===y && marked.has(x))return x;
    const key=[k,y,x].join('.');
    if(seen.has(key))return seen.get(key);
    const [s,t]=k===1 ? [F(x,0),F(y,1)] : [0,1].map(e=>M(F(y,e),k-1,F(x,e)));
    return enter(key,s,t);
  }
  const a=mode===0?2:mode===1?M(I(1),1,2):M(2,1,I(0));
  assert.notEqual(F(a,0),F(a,1));
  const E=n=>I(a,n);
  for(const i of q.marks??[1])marked.add(E(i));
  for(let i=1;i<=6;i++)assert.equal(M(E(i),1,E(i))===E(i),marked.has(E(i)));
  const h=q.h??1,L=q.L??1;
  let z=E(L);
  for(let j=L+1;j<=h;j++) {
    if(mode===0)z=enter('z'+j,z,z);
    else if(mode===1)z=I(z);
    else { const b=enter('b'+j,z,z); z=M(I(z),1,b); }
  }
  // With fresh z, R holds at every lower level, and nowhere above L.
  function floor(x,u) {
    for(let i=u;i>=0;i--) {
      if(x===E(i))return i;
      assert.equal(F(x,0),F(x,1));
      x=F(x,0);
    }
    assert.fail('no admissible lower bound');
  }
  function checkR(x,u,l) {
    assert.ok(l<=u && u>=0);
    if(mode===0)assert.equal(floor(x,u),l);
    for(let j=0;j<u;j++) {
      if(u-j===l)assert.equal(x,E(l));
      assert.equal(F(x,0),F(x,1));
      x=F(x,1);
    }
    assert.equal(x,a);assert.notEqual(F(x,0),F(x,1));
  }
  checkR(z,h,L);
  return {a,z,E,F,I,M,checkR};
}

// Visit every word over the two face operators, not just s^j,t^j. At depth
// d the last letter chooses the local top. All deeper positions are shared.
function replayInModel(q,c,mode) {
  const {a,z,E,F,I,M,checkR}=model(q,mode);
  const values=[];
  for(const [op,i,k,j] of c.terms) {
    const val=op==='a'?a:op==='z'?z:op==='I'?I(values[i],k):
      op==='s'?F(values[i],0,k):M(values[i],k,values[j]);
    assert.ok(Number.isInteger(val));values.push(val);
  }
  let main=z,h=q.h??1,L=q.L??1,state=0,words=0;
  assert.equal(c.heads.length,c.address.length+1);
  for(const [d,row] of c.heads.entries()) {
    assert.deepEqual([values[row.main],row.h,row.L,row.state],[main,h,L,state]);
    checkR(main,h,L);
    // The independent fixtures deliberately have exactly one choice per state.
    const rule=q.marks?q.states[state][0]:{same:true,sides:[arm('L',1),arm('R',1)]};
    assert.equal(row.same,rule.same);assert.equal(row.sides.length,rule.sides.length);
    for(const [i,side] of row.sides.entries()) {
      const {dir,r,next}=rule.sides[i], {k,slots}=side;
      assert.ok(r<=L);assert.equal(k,h-r+1);
      assert.equal(side.dir,dir);assert.equal(side.candidate,row.main);
      const y=values[side.candidate];
      assert.equal(F(y,0,k),F(main,1,k));assert.equal(F(y,1,k),F(main,0,k));
      const u=dir==='L'?M(y,k,main):M(main,k,y),v=I(F(main,Number(dir==='R'),k),k);
      assert.equal(values[side.u],u);assert.equal(values[side.v],v);
      assert.equal(v,E(h));assert.equal(slots.length,2*k-1);
      const H=slots.map(s=>values[s.cell]);
      function visit(U,V,n,idx) {
        words++;
        const depth=k-n,s=slots[idx],height=h+1-depth;
        const floor=k===1||idx===H.length-1?r+1:r;
        const code=!idx?(n===1?0:1):n===1?(idx%2?4:5):(idx%2?2:3);
        assert.deepEqual([s.h,s.L,s.state],[height,floor,next[code]]);
        checkR(H[idx],height,floor);
        if(n>1)for(const e of [0,1])visit(F(U,e),F(V,e),n-1,2*depth+1+e);
        for(const e of [0,1])assert.equal(F(U,e,n),F(V,e,n));
        for(let deeper=k-1;deeper>depth;--deeper) {
          const axis=deeper-depth;
          U=M(I(H[2*deeper],axis-1),axis,U);
          V=M(V,axis,I(H[2*deeper-1],axis-1));
        }
        assert.equal(F(H[idx],0),U);assert.equal(F(H[idx],1),V);
        if(!idx)assert.equal(H[0],I(U));
      }
      visit(u,v,k,0);
    }
    if(d===c.address.length)break;
    const {dir,slot}=c.address[d],s=row.sides.find(b=>b.dir===dir).slots[slot];
    main=values[s.cell];({h,L,state}=s);
    assert.equal(c.heads[d+1].main,s.cell);
  }
  return words;
}
function inspect(q,p,path) {
  const c=ok(readLiftPath(q,p,path)).certificate;
  ok(verifyLiftPath(cp(q),cp(p),cp(path),cp(c)));
  const totals=[0,1,2].map(mode=>replayInModel(q,c,mode));
  assert.equal(totals[0],totals[1]);assert.equal(totals[1],totals[2]);
  return c;
}

test('SM120.29–30 · unequal source and target below every finite address, three assignments for a',()=>{
  const p=ok(proveLiftRule(one)).certificate;
  for(let depth=0;depth<5;depth++) {
    const prefix=pathTo(depth),root=inspect(one,p,prefix);
    for(const dir of ['L','R'])for(let slot=0;slot<=2*depth;slot++) {
      const full=inspect(one,p,[...prefix,{dir,slot}]);
      assert.deepEqual(full.terms.slice(0,root.terms.length),root.terms);
      assert.deepEqual(full.heads.slice(0,-1),root.heads);
    }
  }
});
test('SM120.22–27 · every nonempty set of marks through 4, either side, all admissible pairs',()=>{
  let count=0,refuted=0;
  for(let mask=1;mask<16;mask++) {
    const marks=[1,2,3,4].filter(r=>mask&(1<<(r-1)));
    for(let h=1;h<=5;h++)for(let L=0;L<=h;L++) {
      for(const r of marks)for(const s of marks) {
        const q=question(marks,h,L,[[{same:Boolean((h+r+s)%2),sides:[arm('L',r,1),arm('R',s,1)]}],
          [{same:false,sides:[arm('R',marks[0],1)]}]]);
        const b=ok(searchMarkedHeight(q));
        if(r>L || s>L) {
          assert.equal(b.status,'insufficient');assert.equal(b.depth,1);
          assert.equal(readLiftPath(q,b.certificate,[]).status,'invalid');refuted++;
          continue;
        }
        assert.equal(b.status,'proved');
        inspect(q,b.certificate,[]);count++;
      }
    }
  }
  assert.deepEqual([count,refuted],[520,1080]);
});
test('SM120.28,35 · six different successors, each face word and same-position substitution',()=>{
  const next=[1,2,3,4,5,6],states=[[{same:true,sides:[arm('L',1,next),arm('R',5,next)]}]];
  for(let t=1;t<=6;t++)states.push([{same:false,sides:[arm(t%2?'L':'R',t===6?2:1,t===6?1:t)]}]);
  const q=question([1,2,5],5,5,states),p=ok(searchMarkedHeight(q)).certificate;
  const first=inspect(q,p,[]);
  const covered=new Set();
  for(const {dir,slots} of first.heads[0].sides)for(const [slot,s] of slots.entries()) {
    const prefix=[{dir,slot}],c=inspect(q,p,prefix);
    assert.deepEqual(first.heads[0],c.heads[0]);covered.add(s.state);
    const sub=c.heads[1].sides[0];
    inspect(q,p,[...prefix,{dir:sub.dir,slot:sub.slots.length-1}]);
  }
  assert.deepEqual([...covered].sort(),next);
  const swapped=cp(q);
  swapped.states[0][0].sides[0].next.splice(4,2,6,5);
  const no=ok(searchMarkedHeight(swapped));
  assert.equal(no.status,'insufficient');assert.equal(no.depth,2);
  assert.equal(verifyLiftPath(swapped,p,[],first).ok,false);
});
test('SM120.23–24 · reject reusing a parallel term, swapped face, extra hypothesis or substituted parent',()=>{
  const q=question([1,3,4],6,4,[[{same:false,sides:[arm('L',1,1),arm('R',3,1)]}],
    [{same:false,sides:[arm('R',1,1)]}]]);
  const p=ok(searchMarkedHeight(q)).certificate,path=[{dir:'L',slot:7},{dir:'R',slot:0}];
  const c=inspect(q,p,path);
  const bad=f=>{const a=cp(c);f(a);assert.equal(verifyLiftPath(q,p,path,a).status,'invalid',String(f));};
  for(const [i,s] of c.heads[0].sides.entries()) {
    for(let j=1;j<s.slots.length;j+=2) {
      bad(a=>{const slots=a.heads[0].sides[i].slots;[slots[j].cell,slots[j+1].cell]=[slots[j+1].cell,slots[j].cell];});
      bad(a=>a.heads[0].sides[i].slots[j].L++);
    }
  }
  bad(a=>a.heads[1].main=a.heads[0].sides[0].slots[8].cell);
  bad(a=>a.heads[0].sides[1].candidate=a.heads[0].sides[1].v);
  bad(a=>{const t=a.terms.find(t=>t[0]==='s');t[1]=0;});
  bad(a=>a.terms.push(['s',0,1]));
  bad(a=>a.terms.push(['M',0,1,0]));
  bad(a=>a.terms.push(['assume',1,1]));
  bad(a=>{const t=a.terms.find(t=>t[0]==='M'&&t[1]!==t[3]);[t[1],t[3]]=[t[3],t[1]];});
  bad(a=>{const t=a.terms.find(t=>t[0]==='s');t[0]='t';});
  // h=L makes z provably equal to e_h. Its name still binds the candidate.
  const eq=question([2],2,2,[[{same:false,sides:[arm('R',2)]}]]),rule=ok(searchMarkedHeight(eq)).certificate;
  const w=inspect(eq,rule,[]),b=w.heads[0].sides[0];b.candidate=b.v;
  assert.equal(verifyLiftPath(eq,rule,[],w).status,'invalid');
});
test('SM120.22 · malformed data never reads getters or raises a dispatch exception',()=>{
  const p=ok(proveLiftRule(one)).certificate,c=ok(readLiftPath(one,p,[])).certificate;
  let reads=0;
  const getter=()=>{reads++;throw new Error('an accessor ran');};
  const values=[undefined,null,[],{get marks(){return getter();}},{get source(){return getter();}},
    new Proxy({},{getOwnPropertyDescriptor(){throw new Error('descriptor');},ownKeys(){throw new Error('keys');}})];
  for(const q of values)for(const x of [verifyLiftRule(q,p),readLiftPath(q,p,[]),
    verifyLiftPath(q,p,[],c),liftPathSource(q,p,[],c)])assert.equal(x.status,'invalid');
  assert.equal(reads,0);
  for(const source of [one.source+'assume source(a) == target(a)\n',
    one.source+'assume compose(identity(a, 2), identity(a, 2)) == identity(a, 2)\n',
    one.source.replace('axis=1','axis=2')])assert.equal(proveLiftRule({source}).status,'invalid');
  for(const opt of [{maxDepth:0},{maxAxis:1},{maxWork:2}])
    assert.equal(readLiftPath(one,p,pathTo(2),opt).status,'limit');
});
