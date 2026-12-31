import {check,replay} from '../src/shiros/apps/web/shirlean/index.mjs';
import {parse} from '../src/shiros/apps/web/shirlean/syntax.mjs';
// Run with node --test CycleSource_test.mjs.  The generator itself
// has no Node or ShirLean dependency. This suite uses the actual kernel.
import assert from 'node:assert/strict';
import test from 'node:test';
import {cycleSource,replayCycleSource,CYCLE_LIMITS} from '../src/shiros/apps/web/shirlean/cycle-source.mjs';

const clone=x=>JSON.parse(JSON.stringify(x));
const same=assert.deepStrictEqual;

function kernel(source,expected) {
  const checked=check(source);
  assert.equal(checked.ok,true,JSON.stringify(checked.issue));
  if(expected!==undefined) assert.equal(checked.stats.conditions,2*expected);
  const played=replay(source,clone(checked.certificate));
  assert.equal(played.ok,true,JSON.stringify(played.issue));
  same(played.stats.conditions,checked.stats.conditions);
  return checked;
}
function trees(m,offset=0) {
  if(m===1) return [offset];
  const result=[];
  for(let j=1;j<m;j++) for(const p of trees(j,offset))
    for(const q of trees(m-j,offset+j)) result.push([p,q]);
  return result;
}

// Independently inspect the actual parsed terms. A lifted compound word
// would have the right first face, so checking only boundary() misses it.
function inspect(d) {
  const {source,g,m,k,levels,start,end,letters,plan,rotations,left,right}=d;
  same(letters,Array.from({length:m},(_,i)=>(i+start)%g));
  same(end,(start+m)%g);
  const ast=[...parse(source)],aliases=new Map(),arrows=new Map();
  for(const [index,s] of ast.entries()) {
    assert.ok(['cell','arrow','let','prove','cylinder'].includes(s.kind),s.raw);
    if(s.kind==='let') aliases.set(s.name,s.a);
    if(s.kind!=='arrow') continue;
    const q=ast[index-1];
    same([q.kind,q.goal.op,q.goal.k,q.goal.a.name,q.goal.b.name],['prove','parallel',1,s.s.name,s.t.name]);
    const a=plan[arrows.size];
    same([a.name,a.a,a.b,a.line],[s.name,s.s.name,s.t.name,s.line]);
    arrows.set(s.name,[a.a,a.b]);
  }
  same(arrows.size,plan.length); same(plan.length,d.count);
  same(d.count,2*g+new Set(rotations.map(x=>x.local)).size+k-1);
  for(let i=0;i<g;i++) {
    same(arrows.get('a'+i),['b','b']);
    same(arrows.get('f'+i),['a'+i,'a'+((i+1)%g)]);
  }
  function expectWord(name,t,n) {
    if(Array.isArray(t)) {
      const root=aliases.get(name);
      same([root.kind,root.k],['M',n]);
      expectWord(root.x.name,t[0],n);
      expectWord(root.y.name,t[1],n);
    } else if(n===1) {
      same(name,'f'+letters[t]);
    } else {
      const leaf=aliases.get(name);
      same([leaf.kind,leaf.count,leaf.arg.name],['I',n-1,'f'+letters[t]]);
    }
  }
  const cylinders=ast.filter(s=>s.kind==='cylinder');
  same(cylinders.length,k); same(levels.length,k);
  for(let n=1;n<=k;n++) {
    const s=cylinders[n-1],l=levels[n-1];
    same([s.k,s.a.name,s.b.name,s.line],[l.order,l.P,l.Q,l.line]);
    same(s.k,n);
    expectWord(l.P,left,n); expectWord(l.Q,right,n);
    const slots=[l.top];
    for(const prior of levels.slice(0,n-1).reverse()) slots.push(prior.top,prior.top);
    same(s.cells.map(x=>x.name),slots); same(l.slots,slots);
    if(n===1) continue;
    // Read both corrected ends from the outside inward. The outer root
    // uses the preceding top, the innermost one uses I^(n-2) of H_1.
    let [a,b]=arrows.get(l.top);
    for(let i=1;i<n;i++) {
      const u=aliases.get(a),v=aliases.get(b);
      same([u.kind,u.k,v.kind,v.k],['M',i,'M',i]);
      const side=u.y.name;
      same(v.x.name,side);
      const h=levels[n-1-i].top;
      if(i===1) same(side,h);
      else {
        const e=aliases.get(side);
        same([e.kind,e.count,e.arg.name],['I',i-1,h]);
      }
      a=u.x.name; b=v.y.name;
    }
    same([a,b],[l.P,l.Q]);
  }
  // Every added comparison must be one rotation, transported only by
  // composing with identities of unchanged neighbours on the second axis.
  let previous=left;
  for(const step of rotations) {
    same(step.before,previous);
    let u=step.before,v=step.after,name=step.arrow;
    for(const ch of step.path) {
      const i=Number(ch),root=aliases.get(name);
      assert.ok(i===0||i===1); same(u[1-i],v[1-i]);
      same([root.kind,root.k],['M',2]);
      const still=aliases.get((i===0?root.y:root.x).name);
      same([still.kind,still.count],['I',1]); expectWord(still.arg.name,u[1-i],1);
      name=(i===0?root.x:root.y).name;
      u=u[i]; v=v[i];
    }
    same(name,step.local);
    const [a,b]=arrows.get(name);
    expectWord(a,u,1); expectWord(b,v,1);
    if(step.direction==='right') same(v,[u[0][0],[u[0][1],u[1]]]);
    else {same(step.direction,'left'); same(v,[[u[0],u[1][0]],u[1][1]])}
    previous=step.after;
  }
  same(previous,right);
  let top=levels[0].top;
  if(!rotations.length) {
    const id=aliases.get(top);
    same([id.kind,id.arg.name,id.count],['I',levels[0].P,1]);
  } else {
    for(let j=rotations.length-1;j>0;j--) {
      const h=aliases.get(top);
      same([h.kind,h.k,h.y.name],['M',1,rotations[j].arrow]);
      top=h.x.name;
    }
    same(top,rotations[0].arrow);
  }
}

function exercise(g,m,k,opts={}) {
  const d=cycleSource(g,m,k,opts);
  same(replayCycleSource(g,m,k,d.source,opts),d);
  inspect(d);
  kernel(d.source,d.count);
  return d;
}

test('SM53.11 · wrapping, nonclosed word of five letters and a six-level singleton',()=>{
  const d=exercise(3,5,3,{start:2});
  same(d.letters,[2,0,1,2,0]); same(d.end,1); same(d.count,11);
  same(exercise(1,1,6).count,7);
  same(exercise(4,2,3,{start:3}).rotations,[]);
  same(exercise(2,4,2,{left:'right',right:'right'}).rotations,[]);
});

test('SM53.12 · both contexts, both directions, repeated local names',()=>{
  const left=[[[0,1],2],[[3,4],5]],right=[[0,[1,2]],[3,[4,5]]];
  const a=exercise(3,6,4,{left,right,start:1});
  same(a.rotations.map(r=>r.path),['0','1']);
  same(a.rotations[0].local,a.rotations[1].local);
  same(a.count,10);
  const b=exercise(3,6,2,{left:right,right:left,start:1});
  same(b.rotations.map(r=>r.direction),['left','left']);
  const c=exercise(4,6,2,{left,right:[[[0,1],2],[3,[4,5]]],start:3});
  same(c.rotations.length,1); same(c.rotations[0].path,'1');
});

test('SM53.12–13 · all ordered bracket pairs through four letters, checked and replayed',()=>{
  let pairs=0;
  for(let m=1;m<=4;m++) for(const left of trees(m)) for(const right of trees(m)) {
    exercise(3,m,2,{left,right,start:2});
    pairs++;
  }
  same(pairs,31);
});

test('SM53.12 · independent syntax audit of all five-letter bracket pairs',()=>{
  const family=trees(5); same(family.length,14);
  for(const left of family) for(const right of family) inspect(cycleSource(2,5,3,{left,right,start:1}));
});

test('SM53.13 · word formation does not grant strict associativity or preservation by I',()=>{
  const d=cycleSource(3,4,3,{start:2});
  const [x,y]=d.levels;
  for(const [p,q] of [[x.P,x.Q],[y.P,y.Q],['identity('+x.P+')',y.P]]) {
    assert.equal(check(d.source+'prove '+p+' == '+q+'\n').ok,false);
    same(kernel(d.source+'separate('+p+', '+q+')\n',d.count).stats.separated,1);
  }
});

test('input, shape and budget are separate failures',()=>{
  for(const args of [[0,1,1],[1,0,1],[1,1,0],[1,2.5,1],[1,'3',2],[1,1,NaN],[2,1,1,{start:2}],[2,1,1,{start:-1}],[1,1,1,null]])
    assert.throws(()=>cycleSource(...args),{code:'input'});
  const loop=[]; loop.push(loop,0);
  for(const left of [null,'l',loop,[0,1,2],[0,1],[[0,0],2],[0,[2,1]],[[0,1],'2'],[[0,1],3]])
    assert.throws(()=>cycleSource(1,3,2,{left}),{code:'shape'});
  for(const args of [[CYCLE_LIMITS.g+1,1,1],[1,CYCLE_LIMITS.m+1,1],[1,1,CYCLE_LIMITS.k+1],[24,16,6]])
    assert.throws(()=>cycleSource(...args),{code:'limit'});
});

test('omit, reverse, rebind or alter evidence',()=>{
  const d=cycleSource(3,4,3,{start:2}),{source,levels,plan}=d;
  const strict=s=>assert.throws(()=>replayCycleSource(3,4,3,s,{start:2}),{code:'certificate'});
  const [x,y,z]=levels;
  const fewer=source.split('\n').filter((_,i)=>i+1!==y.line).join('\n');
  assert.ok(check(fewer).ok); strict(fewer);
  const noParallel=source.replace('prove parallel(b, b)\n','');
  assert.ok(check(noParallel).ok); strict(noParallel);
  const r=plan.find(t=>t.role==='association');
  const reverse=source.replace('arrow('+r.a+', '+r.b+')','arrow('+r.b+', '+r.a+')');
  const swap=source.replace('['+z.slots.join(', ')+']','['+[z.top,x.top,x.top,y.top,y.top].join(', ')+']');
  for(const s of [reverse,swap]) {
    strict(s); assert.equal(check(s).ok,false);
  }
  strict(source+'# changed\n'); strict(undefined);
  assert.throws(()=>replayCycleSource(3,4,3,source,{start:1}),{code:'certificate'});
  const c=clone(check(source).certificate);
  c.answers.at(-1).proof=[];
  assert.equal(replay(source,c).ok,false);
});

test('large admissible combs, real kernel and replay',()=>{
  for(const [m,k] of [[16,4],[13,5],[8,6]]) exercise(24,m,k,{start:19});
});

// Set CYCLE_DEEP=1 to repeat the longer audit outside the short test run.
if(process.env.CYCLE_DEEP==='1') {
  test('all five- and six-letter bracket pairs, kernel and replay',()=>{
    for(const [m,k,count] of [[5,3,196],[6,1,1764]]) {
      let i=0;
      const family=trees(m);
      for(const left of family) for(const right of family) {
        const g=1+i%5;
        exercise(g,m,k,{start:i%g,left,right});
        i++;
      }
      same(i,count);
    }
  });
  test('24 vertices, near-budget bracket pairs',()=>{
    let seed=875832;
    function shape(m,offset=0) {
      if(m===1) return offset;
      seed=(1664525*seed+1013904223)>>>0;
      const j=1+Math.floor((m-1)*seed/4294967296);
      return [shape(j,offset),shape(m-j,offset+j)];
    }
    for(const [m,k] of [[8,6],[13,5],[16,4],[16,3],[16,1],[12,5],[10,5],[7,6],[14,4]]) {
      const docs=[];
      for(let j=0;j<320;j++) {
        try {docs.push(cycleSource(24,m,k,{left:shape(m),right:shape(m),start:13}))}
        catch(error) {if(error.code!=='limit') throw error}
      }
      docs.sort((a,b)=>b.source.length-a.source.length);
      assert.ok(docs.length>=2);
      exercise(24,m,k,{start:13});
      for(const {left,right} of docs.slice(0,2)) exercise(24,m,k,{start:13,left,right});
    }
  });
}
