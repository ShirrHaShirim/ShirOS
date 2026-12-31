import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInverseTower, verifyInverseTower, inverseTowerExample,
  inverseTowerSource, inverseTowerText, INVERSE_TOWER_FORMAT, INVERSE_TOWER_LIMITS
} from '../src/shiros/apps/web/shirlean/inverse-tower.mjs';
import {check,replay} from '../src/shiros/apps/web/shirlean/index.mjs';

const clone = x => JSON.parse(JSON.stringify(x));
const star = (mode='all',depth=2) => ({...inverseTowerExample(),mode,depth});
const single = (mode='all',depth=2) => ({vertices:['甲','乙'],edges:[['甲','乙']],mode,depth});
const modes = ['direct','shared','all','early'];
function reject(x,re=/./u) {
  assert.deepEqual(Object.keys(x),['ok','error']);
  assert.equal(x.ok,false);
  assert.equal(typeof x.error,'string');
  assert.match(x.error,re);
}
function validated(spec) {
  const result = buildInverseTower(spec);
  assert.ok(result.ok,result.error);
  const incoming = clone(result.certificate);
  const proof = verifyInverseTower(spec,incoming);
  assert.deepEqual(proof,{ok:true,summary:result.summary});
  assert.deepEqual(incoming,result.certificate);
  return result;
}

test('SM89.24–25. Cost of the two-edge star depends on the auxiliary obligations',()=>{
  assert.deepEqual(inverseTowerExample(),{
    vertices:['P','Q','R'],edges:[['P','Q'],['P','R']],depth:2,mode:'all'
  });
  for (const [mode,amounts,extra,open] of [
    ['direct',[8,16],[0,0],8],
    ['shared',[7,15],[0,0],8],
    ['all',[8,15],[0,1],9],
    ['early',[7,17],[1,3],13]
  ]) {
    const {summary:s,certificate:c} = validated(star(mode));
    assert.equal(c.format,INVERSE_TOWER_FORMAT);
    assert.equal(c.scope,'finite-prefix');
    assert.equal(c.total,amounts[0]+amounts[1]);
    assert.equal(s.total,c.total);
    assert.equal(s.frontier,open);
    assert.equal(c.frontier,open);
    assert.deepEqual(s.counts,{direct:24,shared:22,all:23});
    assert.deepEqual(s.rounds.map(r=>r.names),amounts);
    assert.deepEqual(s.rounds.map(r=>r.auxiliary),extra);
    assert.deepEqual(s.rounds.map(r=>r.cumulative),[amounts[0],s.total]);
    assert.deepEqual(c.rounds.map(r=>r.pairs.length),[4+extra[0],open]);
    assert.deepEqual(c.rounds[0].groups[0],{
      base:'p1',lift:'i1_1',returns:[
        {seam:'p2',first:'f0_1',second:'g0_1',loop:'k1_1'},
        {seam:'p3',first:'f0_2',second:'g0_2',loop:'k1_2'}
      ]
    });
  }
});

test('One shared opposite candidate on both sides, and the actual order around the cycle',()=>{
  const {certificate:c} = validated(star('early'));
  const [one,two] = c.rounds;
  assert.deepEqual(one.groups[1].returns[0],{loop:'k1_3',seam:'p1',first:'g0_1',second:'f0_1'});
  assert.deepEqual(one.pairs.slice(0,3),[
    {kind:'contraction',from:'k1_1',to:'i1_1',forward:['h1_2','h1_3'],backward:['h1_1']},
    {kind:'contraction',from:'k1_2',to:'i1_1',forward:['h1_3'],backward:['h1_1','h1_2']},
    {kind:'auxiliary',from:'k1_1',to:'k1_2',forward:['h1_2'],backward:['h1_3','h1_1']}
  ]);
  const extra = two.groups.flatMap(group=>group.returns)
    .filter(q=>q.first==='f1_3'||q.first==='g1_3');
  assert.deepEqual(extra.map(q=>[q.seam,q.first,q.second]),[
    ['k1_2','f1_3','g1_3'],['k1_1','g1_3','f1_3']
  ]);
  // Reversing the order of the first two steps cannot be hidden by a true total.
  one.pairs[0].forward.reverse();
  reject(verifyInverseTower(star('early'),c),/途中断开/);
});

test('A single edge has no extra pair. Depth nine still has an explicit frontier',()=>{
  for (const mode of modes) {
    const {summary} = validated(single(mode,9));
    assert.equal(summary.total,2044);
    assert.equal(summary.frontier,512);
    assert.deepEqual(summary.counts,{direct:2044,shared:2044,all:2044});
    assert.deepEqual(summary.rounds.map(r=>r.names),[4,8,16,32,64,128,256,512,1024]);
    assert.ok(summary.rounds.every(r=>r.auxiliary===0));
  }
});

test('Every record is bound to the given graph, ordered pairs, finite depth and method',()=>{
  const spec = star(), {certificate:c} = validated(spec);
  for (const edit of [
    x=>x.vertices.reverse(), x=>x.edges.reverse(), x=>x.edges[0].reverse(),
    x=>x.edges[1]=['R','Q'], x=>x.depth++, x=>x.mode='shared',
    x=>{x.vertices[0]='S';x.edges[0][0]='S';x.edges[1][0]='S'}
  ]) {
    const other=clone(spec);
    edit(other);
    reject(verifyInverseTower(other,c),/与题目不符/);
  }
  const a = validated(single('all',1)).certificate;
  reject(verifyInverseTower(single('early',1),a),/与题目不符/);
  c.input.mode='early';
  reject(verifyInverseTower(spec,c),/与题目不符/);
  assert.deepEqual(spec,star());
  assert.deepEqual(inverseTowerExample(),star());
});

test('Reject omissions, reordered sweeps, false scopes, counts, seams and forged walks',()=>{
  const spec=star('early'), {certificate:original}=validated(spec);
  for (const change of [
    c=>c.scope='complete',
    c=>c.format='shirlean/inverse-tower/0',
    c=>c.complete=true,
    c=>c.total--,
    c=>c.frontier=0,
    c=>delete c.input,
    c=>c.rounds.reverse(),
    c=>c.rounds.pop(),
    c=>c.rounds.push(c.rounds[0]),
    c=>c.rounds[0].policy='direct',
    c=>c.rounds[0].groups.pop(),
    c=>c.rounds[0].groups[0].base='p2',
    c=>c.rounds[0].groups[0].lift='k1_1',
    c=>c.rounds[0].groups[0].returns.reverse(),
    c=>c.rounds[0].groups[0].returns[1].seam='p2',
    c=>c.rounds[0].groups[0].returns[0].second='g0_2',
    c=>c.rounds[0].groups[1].returns[0].first='f0_1',
    c=>c.rounds[0].names.reverse(),
    c=>c.rounds[0].names[0].from='k1_1',
    c=>c.rounds[0].names[1].id='h1_1',
    c=>c.rounds[0].names[1].to='i1_1',
    c=>c.rounds[0].pairs[0].backward=[],
    c=>c.rounds[0].pairs[0].backward=['h1_3'],
    c=>c.rounds[0].pairs[0].backward.push('h1_2','h1_3','h1_1'),
    c=>c.rounds[0].pairs[2].kind='contraction',
    c=>c.rounds[0].pairs.splice(2,1),
    c=>c.rounds[0].pairs[2].forward=['f0_1'],
    c=>c.rounds[1].groups[1].returns[0].loop='k2_999',
    c=>c.rounds[1].pairs[0].forward[0]='h1_1',
    c=>c.rounds[1].pairs.at(-1).backward.pop(),
    c=>c.rounds[1].names.length--,
    c=>delete c.rounds[1].names[0],
    c=>c.rounds[1].names.extra='free',
    c=>c.rounds[1].names[0].new=true,
    c=>c.rounds[1].pairs=Array(2**32-1)
  ]) {
    const bad=clone(original);
    change(bad);
    reject(verifyInverseTower(spec,bad));
    reject(inverseTowerSource(spec,bad));
    reject(inverseTowerText(spec,bad));
  }
});

test('Reject unsupported graphs, invalid inputs, hidden fields and excessive requested work',()=>{
  for (const edit of [
    s=>s.vertices.push('R'),
    s=>s.vertices.push('isolated'),
    s=>s.vertices.push(''),
    s=>s.vertices[0]=' P',
    s=>s.vertices[0]='P\nQ',
    s=>s.vertices[0]='\u202eP',
    s=>s.vertices[0]='\ud800',
    s=>s.vertices[0]='A'.repeat(65),
    s=>s.vertices[0]=null,
    s=>s.vertices[1]=['Q'],
    s=>s.vertices.extra='P',
    s=>s.vertices=Array(2**32-1),
    s=>s.vertices=Array(49).fill('a'),
    s=>s.edges=Array(97).fill(['P','Q']),
    s=>s.edges=[],
    s=>s.edges.push(['P','P']),
    s=>s.edges.push(['Q','P']),
    s=>s.edges.push(['P','R']),
    s=>s.edges.push(['Q','other']),
    s=>s.edges.push(['Q']),
    s=>s.edges[0].push('R'),
    s=>s.edges[0]=null,
    s=>delete s.edges[1][0],
    s=>s.mode='free',
    s=>s.mode=['all'],
    s=>s.extra=true,
    s=>s.names=[],
    s=>s[Symbol()]=5,
    s=>delete s.depth,
    s=>s.depth='2',
    s=>s.depth=10,
    s=>s.depth=0,
    s=>s.depth=-1,
    s=>s.depth=1.25,
    s=>s.depth=NaN,
    s=>s.depth=Infinity,
    s=>s.depth=Number.MAX_SAFE_INTEGER
  ]) {
    const spec=star();
    edit(spec);
    reject(buildInverseTower(spec));
  }
  for (const invalid of [null,undefined,0,true,Symbol(),1n,'hello',[],new Date(),new Map(),Object.create(star())]) {
    reject(buildInverseTower(invalid));
    reject(verifyInverseTower(star(),invalid));
  }
  reject(buildInverseTower(star('early',9)),/4096/);
  const big=star('direct',9);
  big.edges.push(['Q','R']);
  reject(buildInverseTower(big),/4096/);
  assert.equal(INVERSE_TOWER_LIMITS.depth,9);
  assert.ok(Object.isFrozen(INVERSE_TOWER_LIMITS));
});

test('Neither input nor certificate can run accessors or supply an inherited proof',()=>{
  let calls=0;
  const trap = (o,k) => Object.defineProperty(o,k,{
    get(){calls++;throw Error('unexpected evaluation')},enumerable:true
  });
  const original=validated(star()).certificate;
  for (const pick of [
    s=>[s,'vertices'],s=>[s.edges,1],s=>[s.edges[1],0],
    s=>[s.vertices,0],s=>[s,'mode'],s=>[s,'depth']
  ]) {
    const obj=star();
    trap(...pick(obj));
    reject(buildInverseTower(obj));
    reject(verifyInverseTower(obj,original));
  }
  for (const pick of [
    c=>[c,'rounds'],c=>[c.input,'mode'],c=>[c.rounds[0].names[0],'from'],
    c=>[c.rounds[0].pairs[0].forward,0],c=>[c.rounds[1].groups[1].returns,0]
  ]) {
    const bad=clone(original);
    trap(...pick(bad));
    reject(verifyInverseTower(star(),bad));
  }
  const cyclic = clone(original);
  cyclic.rounds[0].groups[0].returns[0]=cyclic;
  reject(verifyInverseTower(star(),cyclic));
  const inherited=clone(original);
  inherited.rounds[1].names[0]=Object.create(inherited.rounds[1].names[0]);
  reject(verifyInverseTower(star(),inherited));
  const revoked=Proxy.revocable({},{});
  revoked.revoke();
  reject(buildInverseTower(revoked.proxy));
  reject(verifyInverseTower(star(),new Proxy({},{ownKeys(){throw revoked.proxy}})));
  assert.equal(calls,0);
});

test('Labels are data only, and accepted records never share references with input or output',()=>{
  const s={vertices:['__proto__','constructor','// let X = cell()'],edges:[
    ['__proto__','constructor'],['constructor','// let X = cell()']],mode:'all',depth:2};
  const snapshot=clone(s);
  const b=validated(Object.freeze(s));
  const v=verifyInverseTower(s,b.certificate);
  assert.deepEqual(s,snapshot);
  s.vertices[0]='P';
  b.summary.rounds[0].names=123;
  assert.equal(v.summary.rounds[0].names,8);
  assert.deepEqual(b.certificate.input,snapshot);
  assert.ok(verifyInverseTower(snapshot,b.certificate).ok);
  const source=inverseTowerSource(snapshot,b.certificate).source;
  assert.doesNotMatch(source,/__proto__|constructor|let X/);
  const t=inverseTowerText(snapshot,b.certificate);
  assert.ok(t.ok);
  assert.match(t.text,/末轮 9 对仍待继续/);
  assert.match(t.text,/合计 23 个/);
  assert.match(t.text,/k1_1 = C₁\(g0_1, f0_1\)/);
});

// This oracle counts incidences by inspecting the resulting graph itself, without
// using either the certificate writer's construction or its closed count formula.
function independent(spec,cert) {
  let points=spec.vertices.map((_,i)=>'p'+(i+1));
  const p = name=>points[spec.vertices.indexOf(name)];
  let edges=spec.edges.map(([a,b])=>[p(a),p(b)]);
  let total=0;
  for (const [j,row] of cert.rounds.entries()) {
    const direct=spec.mode==='direct'||(spec.mode==='all' && j+1<spec.depth);
    const degree=new Map(points.map(x=>[x,0]));
    for (const [x,y] of edges) {
      assert.notEqual(x,y);
      degree.set(x,degree.get(x)+1);
      degree.set(y,degree.get(y)+1);
    }
    let expectedNames=0, nextPairs=0;
    for (const n of degree.values()) {
      assert.ok(n>0);
      expectedNames+=direct ? 2*n : n+1;
      nextPairs+=n+(!direct&&spec.mode!=='shared'?n-1:0);
    }
    assert.equal(row.names.length,expectedNames);
    assert.equal(row.pairs.length,nextPairs);
    total+=expectedNames;
    const available=new Map(row.names.map(x=>[x.id,x]));
    const used=new Set();
    function walk(path,x,y) {
      for (const id of path) {
        const step=available.get(id);
        assert.equal(step.from,x);
        used.add(id);
        x=step.to;
      }
      assert.equal(x,y);
    }
    edges=row.pairs.map(({from,to,forward,backward})=>{
      walk(forward,from,to);
      walk(backward,to,from);
      return [from,to];
    });
    assert.equal(used.size,expectedNames);
    assert.equal(new Set(edges.map(([x,y])=>[x,y].sort().join('/'))).size,edges.length);
    points=[...new Set(edges.flat())];
  }
  assert.equal(cert.total,total);
  assert.equal(cert.frontier,edges.length);
}

test('Independent walks on every labelled simple graph through four vertices without isolates',()=>{
  let graphs=0;
  for (let size=2;size<=4;size++) {
    const vertices=['a','b','c','d'].slice(0,size);
    const choices=vertices.flatMap((x,i)=>vertices.slice(i+1).map(y=>[x,y]));
    for (let mask=1;mask<2**choices.length;mask++) {
      const edges=choices.filter((_,i)=>mask&(1<<i));
      if (new Set(edges.flat()).size!==size) continue;
      graphs++;
      for (const mode of modes) {
        const spec={vertices,edges,mode,depth:3};
        const built=validated(spec);
        independent(spec,built.certificate);
      }
    }
  }
  assert.equal(graphs,46);
});

test('Generated finite tower source checks and replays in the actual kernel for every policy',()=>{
  for (const mode of modes) {
    const spec=star(mode), cert=validated(spec).certificate;
    const out=inverseTowerSource(spec,cert);
    assert.ok(out.ok,out.error);
    const result=check(out.source);
    assert.ok(result.ok,JSON.stringify(result.issue));
    assert.equal(result.stats.trees,0);
    const exact=clone(result.certificate);
    assert.ok(replay(out.source,exact).ok);
    exact.answers.pop();
    assert.equal(replay(out.source,exact).ok,false);
    const reversed=out.source.replace('compose(g0_1, f0_1)','compose(f0_1, g0_1)');
    assert.notEqual(reversed,out.source);
    assert.equal(check(reversed).ok,false);
    assert.equal(replay(reversed,result.certificate).ok,false);
  }
});

test('The source export budget is distinct from finite certificate verification',()=>{
  for (const spec of [star('all',3),single('shared',4),{
    vertices:['a','b','c','d','e','f'],edges:['b','c','d','e','f'].map(y=>['a',y]),
    depth:1,mode:'early'
  }]) {
    const cert=validated(spec).certificate;
    reject(inverseTowerSource(spec,cert),/导出原稿/);
    assert.ok(inverseTowerText(spec,cert).ok);
  }
});

// Exhaustively search the local graph of l returns and one lift. Only the zero
// vertex denotes the lift. An edge between two returns costs a future obligation
// for its unordered endpoint pair, even if the reverse is supplied as a walk.
test('An independent two-round minimum from all directed local graphs through degree three',()=>{
  for (let l=1;l<=3;l++) {
    const n=l+1, arcs=[];
    for(let a=0;a<n;a++) for(let b=0;b<n;b++) if(a!==b) arcs.push([a,b]);
    let minFirst=Infinity, minBoth=Infinity, minIfEarly=Infinity;
    const all=(1<<n)-1;
    for(let mask=1;mask<2**arcs.length;mask++) {
      const reach=Array.from({length:n},(_,i)=>1<<i), auxiliary=new Set();
      let count=0;
      arcs.forEach(([a,b],j)=>{
        if(!(mask&(1<<j))) return;
        count++;
        reach[a]|=1<<b;
        if(a&&b) auxiliary.add(n*Math.min(a,b)+Math.max(a,b));
      });
      for(let j=0;j<n;j++) for(let i=0;i<n;i++) if(reach[i]&(1<<j)) reach[i]|=reach[j];
      if(!reach.every(x=>x===all)) continue;
      const next=n+2*(l+auxiliary.size);
      minBoth=Math.min(minBoth,count+next);
      if(count<minFirst) {
        minFirst=count;
        minIfEarly=next;
      } else if(count===minFirst) minIfEarly=Math.min(minIfEarly,next);
    }
    // The l leaves of a star have degree one and contribute 2+4 each.
    const vertices=['P','Q','R','S'].slice(0,n);
    const spec={vertices,edges:vertices.slice(1).map(x=>['P',x]),depth:2,mode:'all'};
    const best=validated(spec).summary, greedy=validated({...spec,mode:'early'}).summary;
    assert.equal(greedy.rounds[0].names,minFirst+2*l);
    assert.equal(greedy.rounds[1].names,minIfEarly+4*l);
    assert.equal(best.total,minBoth+6*l);
    if(l>1) assert.ok(greedy.total>best.total);
  }
});

test('Source budgets include depth three, a 32-name batch, and a complete five-point graph',()=>{
  const vs=['a','b','c','d','e'];
  const examples=[
    single('direct',3),
    {vertices:vs.slice(0,4),edges:vs.slice(1,4).map(x=>['a',x]),depth:2,mode:'shared'},
    {vertices:vs,edges:vs.flatMap((x,i)=>vs.slice(i+1).map(y=>[x,y])),depth:1,mode:'all'}
  ];
  for(const spec of examples) {
    const {certificate}=validated(spec);
    const out=inverseTowerSource(spec,certificate);
    assert.ok(out.ok,out.error);
    const checked=check(out.source);
    assert.ok(checked.ok,JSON.stringify(checked.issue));
    assert.ok(replay(out.source,clone(checked.certificate)).ok);
    assert.equal(checked.stats.trees,0);
  }
});
