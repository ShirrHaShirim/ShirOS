import {check,replay} from '../src/shiros/apps/web/shirlean/index.mjs';
import {parse} from '../src/shiros/apps/web/shirlean/syntax.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {circleRecord} from '../src/shiros/apps/web/shirlean/circle-matrices.mjs';
import {circleSource,replayCircleSource} from '../src/shiros/apps/web/shirlean/circle-source.mjs';

const same=assert.deepStrictEqual;
const clone=x=>JSON.parse(JSON.stringify(x));
const e=[[0,1],[1,0],[0,2],[2,0]],T=[1,0,3,2];
const U=[[1,1],[0,1]],V=[[1,0],[1,1]],I=[[1,0],[0,1]];
const P=[[0,1],[0,0]],Q=[[0,0],[1,0]];
const direct=()=>circleRecord(e,5,T,U,V);
const translated=()=>circleRecord(e,5,T,P,Q,true);
const trial=()=>circleRecord(e,5,[1,2,3,0]);
const comb=w=>w.reduce((x,y)=>[x,y]);
const flat=t=>[t].flat(Infinity);

function kernel(d) {
  const checked=check(d.source);
  assert.ok(checked.ok,JSON.stringify(checked.issue));
  const replayed=replay(d.source,clone(checked.certificate));
  assert.ok(replayed.ok,JSON.stringify(replayed.issue));
  for(const s of [checked.stats,replayed.stats]) {
    same(s.conditions,d.conditions);
    same(s.conditions,2*d.count+d.localConditions);
    same(s.separated,Number(!!d.separation));
  }
  return checked;
}

// Build nested travel-order trees independently, then read the actual
// parsed .shir terms. A flat word check alone would not see reassociation.
function inspect(record,d) {
  const {graph:g,calculation:k,proof}=record;
  const x=k?k.x.words:proof.left.words,y=k?k.y.words:proof.trials[1].joined.words;
  const expected={x:x.map(comb),y:y.map(comb)};
  expected.xy=x.map(w=>comb(w.map(i=>expected.y[i])));
  expected.yx=y.map(w=>comb(w.map(i=>expected.x[i])));
  same(expected.xy.map(flat),k?k.xy.words:proof.trials[1].lhs.words);
  if(k) same(expected.yx.map(flat),k.yx.words);
  if(k?.offset) {
    expected.zxy=k.forward.solution.words.map(comb);
    expected.zyx=k.reverse.solution.words.map(comb);
  }
  const original=g.edges.map((_,i)=>i);
  function read(a,prefix) {
    if(a.kind==='name') {
      assert.ok(a.name.startsWith(prefix));
      return Number(a.name.slice(prefix.length));
    }
    same([a.kind,a.k],['M',1]);
    return [read(a.x,prefix),read(a.y,prefix)];
  }
  const stmts=[...parse(d.source)];
  const defs=new Map(),arrows=new Map(),seen=new Set(),uses=new Map();
  const rowByName=new Map(d.rows.map(r=>[r.name,r]));
  let active=null,conditions=0;
  function faces(j,name,i) {
    const f=stmts[j+1],b=stmts[j+2];
    same([f.kind,f.goal.op,f.goal.a.name],['prove','formed',name]);
    same([b.kind,b.goal.op,b.goal.a.name,b.goal.b.name,b.goal.c.name],
      ['prove','type',name,...g.edges[i].map(v=>'a'+v)]);
  }
  for(const [j,s] of stmts.entries()) {
    if(s.kind==='arrow') {
      const p=stmts[j-1],r=d.plan[arrows.size];
      same([s.line,s.name,s.s.name,s.t.name],[r.line,r.name,r.a,r.b]);
      same([p.kind,p.goal.op,p.goal.a.name,p.goal.b.name],['prove','parallel',r.a,r.b]);
      arrows.set(s.name,[s.s.name,s.t.name]);
      if(s.name.startsWith('f')) faces(j,s.name,Number(s.name.slice(1)));
    }
    if(s.kind==='def') {
      same(active,null);
      same(s.params,original.map(i=>'u'+i));
      const {tag,index,name,line}=d.definitions[defs.size];
      same([s.name,s.line],[name,line]);
      active={tag,index,name,seams:new Set()};
      defs.set(name,active);
    }
    if(s.kind==='assume') {
      assert.ok(active,'No ambient equations');
      same([s.a.kind,s.a.count,s.b.kind,s.b.count],['s',1,'t',1]);
      active.seams.add([s.b.arg.name,s.a.arg.name].join('>'));
      conditions++;
    }
    if(s.kind==='return') {
      const {tag,index,seams}=active,w=expected[tag][index],letters=flat(w);
      same(read(s.a,'u'),w);
      same(seams,new Set(letters.slice(1).map((i,n)=>'u'+letters[n]+'>u'+i)));
    }
    if(s.kind==='end') active=null;
    if(s.kind!=='let') continue;
    const r=rowByName.get(s.name);
    assert.ok(r,s.name);
    const {tag,index,definition}=r,t=expected[tag][index];
    same([s.name,s.line,r.word],[tag+index,r.line,flat(t)]);
    assert.ok(!seen.has(s.name)); seen.add(s.name);
    faces(j,s.name,index);
    if(definition===null) {
      assert.ok(['zxy','zyx'].includes(tag)); same(read(s.a,'f'),t); continue;
    }
    const prefix=tag.length===1?'f':tag[1];
    same([s.a.kind,s.a.name,s.a.args.map(a=>a.name)],['call','put'+tag[0].toUpperCase()+index,original.map(i=>prefix+i)]);
    same(s.a.name,definition);
    uses.set(definition,(uses.get(definition)||0)+1);
    const eq=stmts[j+3].goal;
    same([eq.op,eq.a.name],['equal',s.name]);
    same(read(eq.b,'f'),t);
  }
  same(arrows.size,g.p+g.q); same(arrows.size,d.count);
  for(const v of new Set(g.edges.flat())) same(arrows.get('a'+v),['b','b']);
  for(const i of original) same(arrows.get('f'+i),g.edges[i].map(v=>'a'+v));
  same(conditions,d.localConditions); same(defs.size,2*g.q);
  for(const name of defs.keys()) same(uses.get(name),2);
  same(seen.size,Object.keys(expected).length*g.q);
  same(seen.size,d.rows.length);
  const eq=original.filter(i=>JSON.stringify(expected.xy[i])===JSON.stringify(expected.yx[i]));
  same(d.sameRows,eq);
  if(d.separation) {
    const {left,right,line}=d.separation,separate=stmts.find(r=>r.line===line);
    same([separate.kind,separate.a.name,separate.b.name],['separate',left,right]);
    assert.notEqual(rowByName.get(left).term,rowByName.get(right).term);
  }
}
function exercise(record,options={}) {
  const d=circleSource(record,options);
  same(replayCircleSource(clone(record),d.source,options),d);
  inspect(record,d);
  kernel(d);
  return d;
}

test('SM62.11–12 · U followed by V and V followed by U',()=>{
  const r=direct(),d=exercise(r);
  same([d.mode,d.count,d.localConditions,d.conditions,d.rows.length],['direct',7,4,18,16]);
  same(d.sameRows,[1,3]);
  same([d.separation.left,d.separation.right],['xy0','yx0']);
  same(r.calculation.xy.matrix,[[2,1],[1,1]]);
  same(r.calculation.yx.matrix,[[1,1],[1,2]]);
  same(exercise(r,{separate:false}).separation,null);
});

test('SM63.6 · actual substituted words and the positive solutions are distinct data',()=>{
  const r=translated(),d=exercise(r);
  same([d.mode,d.conditions,d.rows.length],['offset',24,24]);
  const k=r.calculation;
  same(k.xy.matrix,[[5,3],[3,2]]); same(k.yx.matrix,[[2,3],[3,5]]);
  same(k.forward.solution.matrix,[[2,1],[1,1]]);
  same(k.reverse.solution.matrix,[[1,1],[1,2]]);
  same(k.pq,[[1,0],[0,0]]); same(k.qp,[[0,0],[0,1]]);
  assert.notDeepEqual(d.rows.find(r=>r.name==='xy0').word,d.rows.find(r=>r.name==='zxy0').word);
});

test('SM62–64 · single-class quotient and attached loops',()=>{
  const r=trial(),d=exercise(r);
  same([r.calculation,d.mode,d.conditions],[null,'trial',34]);
  same(d.separation.kind,'products');
  const t=circleRecord([[0,0],[0,1],[1,0],[1,1]],3,[0,2,1,3],
    [[0,1,2],[3,1,1],[2,1,0]],[[0,1,0],[0,1,0],[0,0,1]]);
  same(exercise(t).conditions,22);
});

test('raw brackets, raw words and quotient classes distinguish different cases',()=>{
  const r=circleRecord([[17,17]],2,[0],[[2]],[[3]]);
  same(r.calculation.commute,true);
  const d=exercise(r);
  same(d.separation.differentWords,false);
  same(d.separation.kind,'products');
  // The kernel must not silently flatten a substituted two-level tree.
  same(check(d.source+'prove xy0 == yx0\n').ok,false);
  const a=circleRecord(e,5,T,[[1,1],[1,1]],[[2,1],[1,2]]);
  same(a.calculation.commute,true);
  same(exercise(a).separation.differentWords,true);
  const b=exercise(circleRecord(e,5,T,U,I));
  same(b.sameRows,[0,1,2,3]); same(b.separation.kind,'inputs');
  same(exercise(circleRecord(e,5,T,I,I)).separation,null);
});

test('actual call sites recheck seams, preserve direction and fail with corrupt evidence',()=>{
  const r=direct(),d=circleSource(r);
  const bad=d.source.replace('putX0(y0, y1, y2, y3)','putX0(y0, y1, y3, y2)');
  const wrong=d.source.replace('putX0(y0, y1, y2, y3)','putX0(x0, x1, x2, x3)');
  for(const source of [bad,wrong]) {
    same(check(source).ok,false);
    assert.throws(()=>replayCircleSource(r,source),{code:'certificate'});
  }
  const fewer=d.source.replace('prove formed(xy0)\n','');
  assert.ok(check(fewer).ok);
  assert.throws(()=>replayCircleSource(r,fewer),{code:'certificate'});
  const c=clone(check(d.source).certificate);
  c.answers.at(-1).proof=[];
  assert.equal(replay(d.source,c).ok,false);
});

test('validate graph, matrix calculations and trial evidence before reading any rows',()=>{
  for(const mutate of [
    r=>r.calculation.x.words[0].reverse(),
    r=>r.calculation.yx.words[2].push(3),
    r=>r.calculation.xy.matrix[0][1]++,
    r=>r.calculation.forward.solution.words[0].shift(),
    r=>r.calculation.pq[0][0]++,
    r=>r.proof.trials[0].lhs.counts[0][1]++,
    r=>r.graph.orbits[0].reverse(),
    r=>r.graph.bad=NaN,
    r=>delete r.graph.edges[0],
    r=>r.unused=true
  ]) {
    const r=clone(translated()); mutate(r);
    assert.throws(()=>circleSource(r),{code:'record'});
  }
  const r=trial(); r.proof.mismatch.value*=-1;
  assert.throws(()=>circleSource(r),{code:'record'});
  const good=direct(),plain=clone(good),words=plain.calculation.x.words;
  let reads=0;
  Object.defineProperty(plain.calculation.x,'words',{enumerable:true,get(){return ++reads===1?words:[];}});
  same(circleSource(plain),circleSource(good)); same(reads,1);
});

test('word and total budgets fail explicitly before a partial source can escape',()=>{
  const loops=[[0,0],[0,0]],a=[[9,0],[0,9]];
  same(exercise(circleRecord(loops,2,[0,1],a,a)).letters,360);
  const many=[[9,0,0],[0,9,0],[0,0,9]];
  assert.throws(()=>circleSource(circleRecord([[0,0],[0,0],[0,0]],2,[0,1,2],many,many)),{code:'limit'});
  const b=[[9,9],[9,9]];
  assert.throws(()=>circleSource(circleRecord(loops,2,[0,1],b,b)),{code:'limit'});
  assert.throws(()=>circleSource(direct(),{separate:1}),{code:'input'});
});

if(process.env.CIRCLE_DEEP==='1') {
  test('all binary pairs on the translated two-petal table and realizable binary pairs on two loops',()=>{
    const binary=i=>[[i&1,(i>>1)&1],[(i>>2)&1,(i>>3)&1]];
    let count=0,commute=0,apart=0;
    for(let i=0;i<16;i++) for(let j=0;j<16;j++) {
      const a=binary(i),b=binary(j),r=circleRecord(e,5,T,a,b,true);
      const d=exercise(r);
      count++;
      if(r.calculation.commute) {
        commute++;
        if(d.separation?.kind==='products') apart++;
      }
      if(a.every(w=>w.some(Boolean))&&b.every(w=>w.some(Boolean))) {
        exercise(circleRecord([[0,0],[0,0]],2,[0,1],a,b));
        count++;
      }
    }
    same([count,commute,apart],[337,82,66]);
  });
}
