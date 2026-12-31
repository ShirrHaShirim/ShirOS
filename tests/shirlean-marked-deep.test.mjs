import test from 'node:test';
import assert from 'node:assert/strict';
import {periodicSpectrum,periodicRead,gateSpectrum,gateRanges,provePeriodCost,verifyPeriodCost,
  proveControlledSpectrum,verifyControlledSpectrum}
  from '../src/shiros/apps/web/shirlean/marked-spectrum.mjs';
import {proveSpectrum,verifySpectrum,SPECTRUM_LIMITS} from '../src/shiros/apps/web/shirlean/spectrum-proof.mjs';
import {proveBranchSpectrum,verifyBranchSpectrum,BRANCH_LIMITS} from '../src/shiros/apps/web/shirlean/branch-spectrum.mjs';

function success(result) {
  assert.equal(result.ok,true,result.error);
  return result;
}
function reject(result) {
  assert.equal(result.ok,false);
  assert.equal(typeof result.error,'string');
  assert.ok(result.error.length>0);
  assert.deepEqual(Object.keys(result).sort(),['error','ok']);
}
function replay(prove,verify,input) {
  const p=success(prove(input));
  const result=success(verify(JSON.stringify(input),JSON.stringify(p.certificate)));
  assert.deepEqual(result.summary,p.summary);
  return p;
}
function tamper(verify,input,certificate,changes) {
  for (const change of changes) {
    const bad=structuredClone(certificate);
    change(bad);
    assert.notDeepEqual(bad,certificate);
    reject(verify(input,bad));
  }
}

test('SM97.18 checks every lead and nonempty period through total length five',()=>{
  let trials=0;
  for(let n=1;n<=5;n++) for(let code=0;code<3**n;code++) {
    const word=Array.from({length:n},(_,i)=>1+Math.floor(code/3**i)%3);
    for(let a=0;a<n;a++) {
      const lead=word.slice(0,a), loop=word.slice(a);
      const full=[...lead,...loop,...loop,...loop];
      const clash=full.findIndex((x,j)=>j>0 && x===1 && full[j-1]===1);
      const r=periodicRead(lead,loop);
      assert.equal(r.failure,clash<0 ? null : clash+1);
      assert.equal(r.answers.A,clash<0);
      assert.equal(r.answers.B,clash<0&&word[0]>1);
      assert.equal(r.answers.N,true);
      let count=1n;
      for(const [i,k] of word.entries()) {
        const slots=4*k-2, next=i===n-1?a:i+1;
        const row=Array(2*k-1).fill(next);
        assert.deepEqual(r.spec.states[i],{left:row,right:row});
        assert.notEqual(r.spec.states[i].left,r.spec.states[i].right);
        assert.deepEqual(r.levels[i],{axis:k,index:i,next,slots,enter:String(count),exit:String(count*BigInt(slots))});
        count*=BigInt(slots);
      }
      trials++;
    }
  }
  assert.equal(trials,1641);
  assert.equal(periodicRead([],[1]).failure,2);
  assert.equal(periodicRead([2,2],[1,2,1]).failure,6);
  assert.equal(periodicRead([1],[1,2]).failure,2);
  const {states,axis}=SPECTRUM_LIMITS;
  const max=periodicRead(Array(states-1).fill(axis),[axis]);
  assert.equal(max.levels.at(-1).exit,String(BigInt(4*axis-2)**BigInt(states)));
  for (const args of [[[],[]],[[1],[]],[null,[1]],[[],['2']],[[],[0]],[[],[1.5]],
    [[],[axis+1]],[Array(states).fill(1),[1]],[[],Array(2)]])
    assert.throws(()=>periodicSpectrum(...args));
});

test('SM97 fixed spectra bind period seams, neutral slots and rows outside the root',()=>{
  const spec=periodicSpectrum([2],[1,2]);
  const {certificate:c}=replay(proveSpectrum,verifySpectrum,spec);
  tamper(verifySpectrum,spec,c,[
    a=>a.spec.states[2].left[0]=0, a=>a.spec.states[2].right[2]=2,
    a=>a.choices[1].left='A', a=>a.depths[1][1]=null,
    a=>a.failures[1][1]=null, a=>a.spec.root=1
  ]);
  reject(verifySpectrum(periodicSpectrum([],[2,1,2]),c));
  const nodes=[['input','a'],['always'],['input','unused'],['or',0,1]];
  const off=gateSpectrum(nodes,3,[]), on=gateSpectrum(nodes,3,['unused']);
  const proof=replay(proveSpectrum,verifySpectrum,off);
  assert.equal(proof.summary.A,true);
  reject(verifySpectrum(on,proof.certificate));
});

// Independent semantics for a recursive monotone gate system. A true root
// requires a postfixed subset containing it. Do not iterate the equations.
function direct(nodes,root,active) {
  for(let set=0;set<2**nodes.length;set++) {
    const inside=k=>Boolean(set&(1<<k));
    if(!inside(root)) continue;
    if(nodes.every(([op,x,y],i)=>!inside(i) || op==='always' ||
      op==='input'&&active.includes(x) || op==='or'&&(inside(x)||inside(y)) ||
      op==='and'&&inside(x)&&inside(y))) return true;
  }
  return false;
}
function subsets(xs) {
  return Array.from({length:2**xs.length},(_,i)=>xs.filter((_,j)=>i&(1<<j)));
}
const subset=(a,b)=>a.every(x=>b.includes(x));
const minimal=xs=>xs.filter(x=>!xs.some(y=>y.length<x.length&&subset(y,x)));
const blocker=(all,U)=>minimal(all.filter(h=>U.every(u=>u.some(x=>h.includes(x)))));
function checkRanges(nodes,root,predicate) {
  const r=gateRanges(nodes,root);
  const all=subsets(r.names), U=minimal(all.filter(predicate));
  assert.deepEqual(r.minimal,U);
  assert.deepEqual(r.blocking,blocker(all,U));
  assert.deepEqual(blocker(all,r.blocking),U);
  assert.deepEqual(r.cases.map(({high,yes})=>[high,yes]),all.map(a=>[a,predicate(a)]));
  assert.ok(r.rounds>=1&&r.rounds<=nodes.length+1);
  for (const {yes,first} of r.cases)
    assert.ok(yes ? first===null : first>=1&&first<=nodes.length+3);
  return r;
}
test('SM97.13–16 all 288 rooted two-gate systems agree with direct postfixed witnesses',()=>{
  const ops=[['always'],['never'],['input','a'],['input','b']];
  for(const op of ['and','or']) for(const a of [0,1]) for(const b of [0,1]) ops.push([op,a,b]);
  let count=0;
  for(const x of ops) for(const y of ops) for(const root of [0,1]) {
    const nodes=[x,y];
    checkRanges(nodes,root,active=>direct(nodes,root,active));
    count++;
  }
  assert.equal(count,288);
  const cyclic=[['input','a'],['input','b'],['and',1,3],['or',0,2]];
  assert.deepEqual(checkRanges(cyclic,3,active=>direct(cyclic,3,active)).minimal,[['a'],['b']]);
  const delayed=[['never'],...Array.from({length:63},(_,i)=>['or',i,i])];
  assert.equal(gateRanges(delayed,63).rounds,65);
});

function realize(names,U) {
  const nodes=names.map(x=>['input',x]);
  function combine(ids,op,empty) {
    if (!ids.length) return nodes.push([empty])-1;
    return ids.reduce((a,b)=>nodes.push([op,a,b])-1);
  }
  const clauses=U.map(group=>combine(group.map(x=>names.indexOf(x)),'and','always'));
  const root=combine(clauses,'or','never');
  return checkRanges(nodes,root,S=>U.some(x=>subset(x,S)));
}
test('SM97.14–17 all 31 antichains on zero to three names and sharp middle layers',()=>{
  let count=0;
  for(let m=0;m<=3;m++) {
    const D=Array.from('abc').slice(0,m);
    for(const U of subsets(subsets(D))) {
      if(minimal(U).length!==U.length) continue;
      const result=realize(D,U);
      assert.deepEqual(result.minimal,U);
      count++;
    }
  }
  assert.equal(count,31);
  const four=Array.from('abcd');
  assert.equal(realize(four,subsets(four).filter(X=>X.length===2)).minimal.length,6);
  const case16=[['input','a'],['input','b'],['input','c'],['or',0,1],['or',1,2],['and',3,4]];
  const r=checkRanges(case16,5,S=>S.includes('b')||S.includes('a')&&S.includes('c'));
  assert.deepEqual(r.minimal,[['b'],['a','c']]);
  assert.deepEqual(r.blocking,[['a','b'],['b','c']]);
  const split=[['input','a'],['input','b'],['input','c'],['input','d'],['or',0,1],['or',2,3],['and',4,5]];
  assert.equal(gateRanges(split,6).minimal.length,4);
  const repeated=[['input','a'],['input','a'],['and',0,1]];
  const off=gateSpectrum(repeated,2), on=gateSpectrum(repeated,2,new Set(['a']));
  for(const i of [2,3]) for(const side of ['left','right']) {
    assert.deepEqual(off.states[i][side],[0]);
    assert.deepEqual(on.states[i][side],[0,1,0]);
  }
  assert.deepEqual(on.states[4],{left:[0,2,0],right:[0,3,0]});
  assert.deepEqual(gateRanges(repeated,2).minimal,[['a']]);
});

test('gate inputs enforce bounds and reject undeclared names, malformed rows and bad references',()=>{
  for (const nodes of [[],[['unknown']],[[1]],['input'],[['input','']],[[ 'input','2x']],
    [['input','a','extra']],[['or',0]],[['and',-1,0]],[['or',0,1]],[['or',-0,0]],[['always',0]],
    [['never'],['or',0.5,0]],Array(1),Array(SPECTRUM_LIMITS.states-1).fill(['always'])])
    assert.throws(()=>gateSpectrum(nodes,0,[]));
  const nodes=[['input','a']];
  for(const root of [-1,-0,1,0.1,'0']) assert.throws(()=>gateSpectrum(nodes,root));
  for(const active of ['a',null,{},['b'],[1]]) assert.throws(()=>gateSpectrum(nodes,0,active));
  const names=Array.from('abcdefghi',x=>['input',x]);
  assert.throws(()=>gateRanges(names,0));
  assert.equal(gateRanges(names.slice(0,8),0).cases.length,256);
  assert.throws(()=>gateRanges(Array(65).fill(['always']),0));
});

test('SM97.19 every signed cost tuple over three values through eight positions, by full enumeration',()=>{
  let count=0;
  for(let n=1;n<=8;n++) {
    const feasible=subsets(Array.from({length:n},(_,j)=>j)).filter(S=>
      Array.from({length:n},(_,i)=>i).every(i=>S.includes(i)||S.includes((i+1)%n)));
    const size=Math.min(...feasible.map(S=>S.length));
    for(let i=0;i<3**n;i++) {
      const costs=Array.from({length:n},(_,j)=>[-2,0,3][Math.floor(i/3**j)%3]);
      const best=Math.min(...feasible.map(S=>S.reduce((a,j)=>a+costs[j],0)));
      const {summary:s}=success(provePeriodCost(costs));
      assert.equal(s.total,String(best));
      assert.equal(s.leastCount,size);
      assert.equal(s.changed.reduce((a,j)=>a+costs[j-1],0),best);
      assert.ok(s.word.every((k,i)=>k===2||s.word[(i+1)%n]===2));
      count++;
    }
  }
  assert.equal(count,9840);
});
test('SM97.19 distinct optima, negative and very large costs, infeasibility and cost proof binding',()=>{
  const single=replay(provePeriodCost,verifyPeriodCost,[1]);
  assert.deepEqual(single.summary,{word:[2],total:'1',changed:[1],leastCount:1});
  assert.deepEqual(single.certificate.levels,[[['0',null]],[[null,'1']]]);
  const zero=[0,0,0], tie=replay(provePeriodCost,verifyPeriodCost,zero);
  tie.certificate.word=[2,2,2];
  success(verifyPeriodCost(zero,tie.certificate));
  const max='9'.repeat(40);
  const costs=Array(SPECTRUM_LIMITS.states).fill('-'+max);
  const wide=replay(provePeriodCost,verifyPeriodCost,costs);
  assert.equal(wide.summary.changed.length,costs.length);
  assert.equal(BigInt(wide.summary.total),-BigInt(max)*BigInt(costs.length));
  assert.equal(periodicRead([],wide.summary.word).answers.A,true);
  const base=[7,-3,5], {certificate:c}=replay(provePeriodCost,verifyPeriodCost,base);
  tamper(verifyPeriodCost,base,c,[
    a=>a.levels[0][0].reverse(),a=>a.levels[1][0].reverse(),a=>a.levels[1].pop(),
    a=>a.levels[0][2][1]='0',a=>a.levels[0][0][1]='0',
    a=>a.total='0', a=>a.costs[2]='6',a=>a.word=[1,2,1],a=>a.word[2]=3,
    a=>{a.word=[2,2,2];a.total='9';},a=>a.format='fake',a=>a.extra=1
  ]);
  reject(verifyPeriodCost([8,-3,5],c));
  for (const bad of [[],[null],['1.25'],[-0],['-0'],['007'],[max+'9'],[1n],[Infinity],
    [Number.MAX_SAFE_INTEGER+1],Array(1),[...costs,0],'[1.0]','[1e0]','[0.00000000000001]'])
    reject(provePeriodCost(bad));
});

const shared=(left,right)=>({left,right,mode:'same'});
const solo=(k,t)=>Array(2*k-1).fill(t);
const fork=()=>({root:0,start:[0,1],table:[[[null],[0],[null]],[[null],[null],[1]]],
  rows:[shared([1],[2]),shared(solo(2,1),solo(2,1)),shared(solo(3,2),solo(3,2))]});
const clipping=()=>({root:0,start:[0,0],table:[[[0],[0],[0]]],rows:[
  {left:[1]},{left:[2,5,5,5,5]},{left:[3]},{right:[5,5,5,4,5]},shared([5],solo(3,5)),{left:[5]}
]});
function branch(input) {
  return replay(proveBranchSpectrum,verifyBranchSpectrum,input);
}

test('SM98.19–20 keep the root separate, write states only at tops, and bind shared choices',()=>{
  const base=fork();
  assert.equal(branch(base).summary.yes,true);
  const onlyLeft=fork();
  onlyLeft.rows[0]={left:[1]};
  onlyLeft.rows[2]=shared([2],solo(3,2));
  assert.equal(branch(onlyLeft).summary.yes,true);
  onlyLeft.rows[0]={right:[1]};
  const refused=branch(onlyLeft).summary;
  assert.equal(refused.yes,false);
  assert.deepEqual(refused.denied,[{side:'right',row:1,state:1,depth:1}]);
  const badRoot=fork();
  badRoot.rows[0].left=solo(2,1);
  assert.equal(branch(badRoot).summary.rootOK,false);
  assert.equal(branch(badRoot).summary.stateOK,null);
  const neutral=fork();
  neutral.rows[1].left[2]=2;
  assert.equal(branch(neutral).summary.yes,true);
  neutral.rows[1].left[0]=2;
  assert.equal(branch(neutral).summary.yes,false);

  // Reusing the same graph row at different addresses does not identify
  // the states. One branch can carry 0 while the other carries 1.
  const joined={root:0,start:[0,1],table:[[[0,null]],[[null,1]]],
    rows:[shared([1],[1]),shared([1],[1])]};
  assert.equal(branch(joined).summary.yes,true);
  const mismatch={root:0,start:[0,0],table:[[[0,null],[null,0]]],
    rows:[{left:[1]},shared([2],solo(2,2)),{left:[2]}]};
  const c=branch(mismatch);
  assert.deepEqual(c.summary.denied,[{side:'left',row:1,state:0,depth:1}]);
  assert.equal(c.summary.maskOK,true);
  mismatch.rows[1].mode='sep';
  assert.equal(branch(mismatch).summary.yes,true);
  reject(verifyBranchSpectrum(mismatch,c.certificate));
});

test('SM98.21 bit four survives above the largest axis and returns to obstruct bit three',()=>{
  const spec=clipping();
  let delta=[];
  for(const [k,i,want] of [[1,0,[1]],[3,0,[1,2,3]],[1,0,[1,3,4]],[3,2,[1,3]]]) {
    delta=[...Array.from({length:k-i},(_,j)=>j+1),...delta.filter(j=>j>k).map(j=>j+1-i)];
    assert.deepEqual(delta,want);
  }
  const fail=branch(spec).summary;
  assert.equal(fail.rootOK&&fail.stateOK,true);
  assert.equal(fail.maskOK,false);
  assert.equal(fail.yes,false);
  assert.deepEqual(fail.conflict,{row:1,side:'left',slot:0,to:2,bit:3});
  spec.rows[4].mode='sep';
  assert.equal(branch(spec).summary.yes,true);
  spec.rows[4].mode='same';
  spec.rows[3].right=[5,5,4,5,5];
  assert.equal(branch(spec).summary.yes,true);
});

// Direct binary automaton from SM98.21, independent of the production unary
// construction. Each edge gets a private chain and each letter is explicit.
function binaryOracle({rows,root}) {
  const final=rows.length, go=Array.from({length:rows.length+1},()=>[new Set(),new Set()]);
  function any(a,b) { go[a][0].add(b); go[a][1].add(b); }
  function prefix(a,n) {
    while(n--) {
      const b=go.push([new Set(),new Set()])-1;
      any(a,b);
      a=b;
    }
    return a;
  }
  any(final,final);
  const transfers=[];
  for(const [u,row] of rows.entries()) {
    const sides=[row.left,row.right].filter(Boolean);
    if(row.mode==='same' && row.left.length!==row.right.length)
      go[prefix(u,(Math.max(row.left.length,row.right.length)-1)/2)][1].add(final);
    for(const slots of sides) {
      const k=(slots.length+1)/2;
      for(const [i,v] of slots.entries()) {
        const letters=Array(k-Math.ceil(i/2)).fill(1);
        transfers.push([prefix(u,k-1),v,[...letters,0]]);
      }
    }
  }
  for(;;) {
    let changed=false;
    for(const [at,v,letters] of transfers) {
      let current=new Set([v]);
      for(const ch of letters) {
        const next=new Set();
        for(const u of current) for(const dest of go[u][ch]) next.add(dest);
        current=next;
      }
      for(const c of current) if(!go[at][0].has(c)||!go[at][1].has(c)) {
        any(at,c);
        changed=true;
      }
    }
    if(!changed) break;
  }
  const reached=new Set([root]);
  for(const a of reached) for(const b of go[a][0]) reached.add(b);
  return !reached.has(final);
}

// Union over all postfixed sets of pairs (row,state), enumerating both
// candidates separately. Only the top at each side carries a state.
function stateOracle({rows,table,start,root}) {
  const Q=table.length, J=table[0][0].length, pos=(u,q)=>1<<(u*Q+q);
  let good=0;
  for(let S=1;S<2**(rows.length*Q);S++) {
    let ok=true;
    outer: for(const [u,row] of rows.entries()) for(let q=0;q<Q;q++) {
      if (!(S&pos(u,q))) continue;
      function allowed(slots,j) {
        if(!slots) return true;
        const p=table[q][(slots.length-1)/2][j];
        return p!==null && Boolean(S&pos(slots[0],p));
      }
      let exists=false;
      for(let a=0;a<J;a++) for(let b=0;b<J;b++)
        if((row.mode!=='same'||a===b)&&allowed(row.left,a)&&allowed(row.right,b)) exists=true;
      if(!exists) { ok=false;break outer; }
    }
    if(ok) good|=S;
  }
  const R=rows[root];
  return (!R.left||Boolean(good&pos(R.left[0],start[0]))) &&
    (!R.right||Boolean(good&pos(R.right[0],start[1])));
}

test('SM98.20–21 unary replay agrees with binary saturation and exhaustive state witnesses',t=>{
  let seed=0x219820;
  const random=n=>{
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    return Math.floor(n*seed/4294967296);
  };
  const trials=process.env.MARKED_STRESS==='1'?4500:400;
  let rejectedMask=0,rejectedState=0,accepted=0;
  for(let i=0;i<trials;i++) {
    const n=1+random(5), root=random(n), Q=1+random(2), J=1+random(3), bound=2+random(3);
    let K=1;
    const rows=Array.from({length:n},(_,u)=>{
      const side=()=>{
        const k=u===root?1:1+random(bound);
        K=Math.max(K,k);
        return Array.from({length:2*k-1},()=>random(n));
      };
      const kind=random(5);
      return kind===0 ? {left:side()} : kind===1 ? {right:side()} :
        {left:side(),right:side(),mode:kind===2?'sep':'same'};
    });
    const table=Array.from({length:Q},()=>Array.from({length:K},()=>
      Array.from({length:J},()=>random(4)?random(Q):null)));
    const data={root,rows,table,start:[random(Q),random(Q)]};
    const {summary:s}=branch(data);
    const mask=binaryOracle(data), states=stateOracle(data);
    assert.deepEqual([s.maskOK,s.stateOK,s.yes],[mask,states,mask&&states],JSON.stringify(data));
    rejectedMask+=Number(!mask);
    rejectedState+=Number(!states);
    accepted+=Number(mask&&states);
  }
  t.diagnostic(JSON.stringify({trials,rejectedMask,rejectedState,accepted}));
  assert.ok(rejectedMask>0&&rejectedState>0&&accepted>0);
});

test('SM98 certificates bind ranks, full problem and every new edge without fixing arbitrary order',()=>{
  const s=clipping(), {certificate:c}=branch(s);
  tamper(verifyBranchSpectrum,s,c,[
    a=>a.format='wrong',a=>a.yes=true,a=>a.note='wrong',a=>a.problem.start[1]=1,
    a=>a.problem.rows[4].mode='sep',a=>a.ranks[1][0]=2,a=>a.ranks[2][0]=0,
    a=>a.ranks[0][0]=7,a=>a.ranks[0].push(null),a=>a.ranks.pop(),a=>a.rounds=[],
    a=>a.rounds[0].pop(),a=>a.rounds[0][0]=[0,0],a=>a.rounds[0].push(a.rounds[0][0]),
    a=>a.rounds[0].push([0,1000]),a=>a.rounds.push([])
  ]);
  c.rounds[0].reverse();
  success(verifyBranchSpectrum(s,c));
  const changed=clipping();
  changed.rows[3].right[4]=4;
  reject(verifyBranchSpectrum(changed,c));
  const serialized=JSON.stringify(c);
  for (const bad of [
    serialized.replace('"yes":','"y\\u0065s":true,"yes":'),
    serialized.replace('"root":0','"root":0.0'),
    serialized.replace('"root":0','"root":0e0'),
    serialized.slice(0,-1)
  ]) reject(verifyBranchSpectrum(s,bad));
  let reads=0;
  reject(verifyBranchSpectrum(s,{...c,get ranks(){reads++; return c.ranks;}}));
  assert.equal(reads,0);
  const wrong=clipping();
  wrong.table[0][2]=[null];
  const noMove=branch(wrong);
  assert.equal(noMove.summary.stateOK,false);
  noMove.certificate.ranks[1][0]=null;
  reject(verifyBranchSpectrum(wrong,noMove.certificate));
});

test('SM98 finite formats refuse malformed or excessive data without claiming impossibility',()=>{
  const spec=fork(), {certificate}=branch(spec);
  for(const mutate of [
    a=>a.root=-0, a=>a.root=3, a=>a.start=[0], a=>a.start[0]='0',
    a=>a.rows[0].mode='other',a=>delete a.rows[0].mode,a=>a.rows[1]={},
    a=>a.rows[0]={left:[1],mode:'same'},a=>a.rows[1].left[2]=4,
    a=>a.rows[2].right.pop(),a=>a.rows[1].left=solo(BRANCH_LIMITS.axis+1,1),
    a=>a.rows=Array(BRANCH_LIMITS.rows+1).fill({left:[0]}), a=>a.table=[],
    a=>a.table[0][0]=[],a=>a.table[0][0]=[0,0],a=>a.table[0][0]=[-1],
    a=>a.table[0][1]=[2],a=>a.table[1].pop(),a=>a.table[1].push([1]),
    a=>a.table[0][0]=Array(BRANCH_LIMITS.choices+1).fill(null),
    a=>a.table=Array(BRANCH_LIMITS.states+1).fill(a.table[0]),a=>a.rows[0].hidden=0,
    a=>a.rows[1].right=Array(3),a=>a.rows[1].right.meta=1,a=>a.rows[1].left=a
  ]) {
    const bad=fork(); mutate(bad);
    reject(proveBranchSpectrum(bad));
    reject(verifyBranchSpectrum(bad,certificate));
  }
  for(const bad of [null,[],Object.create(spec),'{', ' '.repeat(1048577),
    '[[[[[[[[[[[[[]]]]]]]]]]]]]','{"root":0,"root":1}'])
    reject(proveBranchSpectrum(bad));
});

// Test the general SM97.9 input, without compiling it to gates. Enumerate
// consistent postfixed sets of (row,mark), allowing different marks at
// distinct addresses even when both refer to the same graph row.
function markedOracle({root,mark,rows},high) {
  if(mark==='N') return true;
  const bit=(u,b)=>1<<(2*u+b);
  for(let S=1;S<4**rows.length;S++) {
    if(!(S&bit(root,Number(mark==='B')))) continue;
    let ok=true;
    outer: for(const [u,row] of rows.entries()) for(const b of [0,1]) if(S&bit(u,b)) {
      for(const x of [row.left,row.right].filter(Boolean)) {
        const slots=Array.isArray(x)?x:high.includes(x.name)?[x.top,x.source,x.target]:[x.top];
        if(b===1&&slots.length===1) { ok=false;break outer; }
        if(S&bit(slots[0],1)) continue;
        if(slots.length>1&&S&bit(slots[1],0)) continue;
        ok=false;break outer;
      }
    }
    if(ok) return true;
  }
  return false;
}
function controlled(problem) {
  const {summary:s,certificate}=replay(proveControlledSpectrum,verifyControlledSpectrum,problem);
  const all=subsets(problem.names), answers=all.filter(S=>markedOracle(problem,S));
  assert.deepEqual(s.minimal,minimal(answers));
  assert.deepEqual(s.blocking,blocker(all,answers));
  assert.deepEqual(s.cases.filter(x=>x.yes).map(x=>x.high),answers);
  for(const x of s.cases) {
    assert.equal(x.yes,x.first===null);
    if(!x.yes) assert.ok(x.first>=1&&x.first<=problem.rows.length+1);
    if(x.yes) assert.ok(all.every(T=>!subset(x.high,T)||answers.includes(T)));
  }
  return {summary:s,certificate};
}
test('SM97.9–14 arbitrary controlled sides, shared names, arbitrary roots and three kinds of marks',()=>{
  const names=['a','b','unused'];
  const row={name:'a',top:1,source:2,target:1};
  const spec={root:0,mark:'A',names,rows:[shared(row,{...row,name:'b'}),{right:[1]},{left:solo(3,2)}]};
  assert.deepEqual(controlled(spec).summary.minimal,[['a','b']]);
  spec.rows[0].right.name='a';
  assert.deepEqual(controlled(spec).summary.minimal,[['a']]);
  spec.rows[0].left.top=2;
  spec.rows[0].right.top=2;
  assert.deepEqual(controlled(spec).summary.minimal,[[]]);
  spec.mark='B';
  assert.deepEqual(controlled(spec).summary.minimal,[['a']]);
  spec.mark='N';
  assert.deepEqual(controlled(spec).summary.blocking,[]);
  spec.mark='A';
  spec.root=1;
  assert.deepEqual(controlled(spec).summary.blocking,[[]]);
  let seed=9709;
  const random=n=>{
    seed=(Math.imul(seed,1103515245)+12345)>>>0;
    return Math.floor(n*seed/4294967296);
  };
  for(let trial=0;trial<144;trial++) {
    const n=1+random(4), root=random(n), mark=['A','B','N'][trial%3];
    const names=Array.from('abc').slice(0,random(4));
    const side=()=>names.length&&random(2)?
      {name:names[random(names.length)],top:random(n),source:random(n),target:random(n)}:
      Array.from({length:2*random(4)+1},()=>random(n));
    const rows=Array.from({length:n},()=>[
      {left:side()},{right:side()},shared(side(),side()),{left:side(),right:side(),mode:'sep'}
    ][random(4)]);
    controlled({root,mark,names,rows});
  }
});
test('SM97.9–14 the whole control table and case list are bound, including target slots and mode',()=>{
  const row={name:'d',top:1,source:0,target:1};
  const spec={root:0,mark:'B',names:['d'],rows:[shared(row,row),{left:[1]}]};
  const {certificate:c}=controlled(spec);
  tamper(verifyControlledSpectrum,spec,c,[
    x=>x.problem.rows[0].mode='sep',x=>x.problem.rows[0].right.target=0,
    x=>x.problem.names[0]='x',x=>x.problem.mark='N',x=>x.proofs.reverse(),
    x=>x.proofs.pop(),x=>x.proofs.push(x.proofs[0]),x=>x.proofs[0].depths[0][1]=null,
    x=>x.proofs[1].choices[0].left='B',x=>x.proofs[0].options=[]
  ]);
  for(const mutate of [
    x=>x.names=['d','d'],x=>x.names=[],x=>x.mark='wrong',
    x=>x.rows[0].left.target=2,x=>x.rows[0].left.source=-1,
    x=>x.rows[0].left.extra=1,x=>x.rows[0].mode='bad',x=>x.rows[1].left=[],
    x=>x.rows[1].left=[1,1],x=>x.rows[1].left=solo(9,1),
    x=>x.names=Array.from('abcdefg'),x=>x.rows=Array(33).fill({left:[0]})
  ]) {
    const bad=structuredClone(spec);mutate(bad);
    reject(proveControlledSpectrum(bad));
    reject(verifyControlledSpectrum(bad,c));
  }
  const full={root:0,mark:'A',names:Array.from('abcdef'),rows:Array(32).fill(shared(solo(8,0),solo(8,0)))};
  assert.equal(replay(proveControlledSpectrum,verifyControlledSpectrum,full).summary.cases.length,64);
});
