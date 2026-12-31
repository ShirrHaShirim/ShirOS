import {check,replay} from '../src/shiros/apps/web/shirlean/index.mjs';
import {parse} from '../src/shiros/apps/web/shirlean/syntax.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {gridPasting,replayGrid} from '../src/shiros/apps/web/shirlean/grid-pasting.mjs';
import {pathPasting,replayPath} from '../src/shiros/apps/web/shirlean/path-pasting.mjs';
import {squareSource,replaySquareSource,pathSquareSource,replayPathSquareSource,SQUARE_LIMITS} from '../src/shiros/apps/web/shirlean/square-source.mjs';

const same=assert.deepStrictEqual;
const clone=x=>JSON.parse(JSON.stringify(x));
const ids=n=>Array.from({length:n},(_,i)=>i);
const flat=t=>[t].flat(Infinity);
const comb=w=>w.reduceRight((y,x)=>[x,y]);
const labels=[0,1,2,3,4,5,2,7,8];
const sample=()=>gridPasting(3,3,2,{labels});

function kernel(p) {
  const r=check(p.source);
  assert.ok(r.ok,JSON.stringify(r.issue));
  same(r.stats.conditions,2*p.count);
  const u=replay(p.source,clone(r.certificate));
  assert.ok(u.ok,JSON.stringify(u.issue));
  same(u.stats.conditions,r.stats.conditions);
  return r;
}

// Read the actual script to verify that each primitive comparison is
// authorized. The kernel would accept arbitrary parallel arrow endpoints.
function inspectPage(d,p) {
  const rows=[...parse(p.source)],alias=new Map(),arrow=new Map(),cylinders=[];
  for(const [j,row] of rows.entries()) {
    assert.ok(['cell','let','prove','arrow','cylinder'].includes(row.kind),row.raw);
    if(row.kind==='let') alias.set(row.name,row.a);
    if(row.kind==='cylinder') cylinders.push(row);
    if(row.kind!=='arrow') continue;
    const prev=rows[j-1],plan=p.plan[arrow.size],s=row.s.name,t=row.t.name;
    same([plan.name,plan.a,plan.b,plan.line,plan.page],[row.name,s,t,row.line,p.serial]);
    same([prev.kind,prev.goal.op,prev.goal.k,prev.goal.a.name,prev.goal.b.name],['prove','parallel',1,s,t]);
    arrow.set(row.name,[s,t]);
  }
  same(p.count,arrow.size); same(p.count,p.plan.length);
  same(p.baseCount,new Set(d.vertices).size+new Set(d.labels).size);
  for(const v of d.vertices) same(arrow.get('a'+v),['b','b']);
  for(const [j,f] of d.labels.entries()) same(arrow.get('f'+f),['a'+d.vertices[j],'a'+d.vertices[j+1]]);
  function word(name,t,n=1) {
    if(!Array.isArray(t)) {
      const f='f'+d.labels[t];
      if(n===1) same(name,f);
      else {
        const u=alias.get(name);
        same([u.kind,u.count,u.arg.name],['I',n-1,f]);
      }
      return;
    }
    const h=alias.get(name);
    same([h.kind,h.k],['M',n]);
    word(h.x.name,t[0],n); word(h.y.name,t[1],n);
  }
  word(p.start,p.first); word(p.finish,p.last);
  let previous=p.first;
  const used=new Set();
  for(const move of p.moves) {
    same(move.before,previous); previous=move.after;
    word(move.from,move.before); word(move.to,move.after);
    let x=move.before,y=move.after,h=move.forward,r=move.reverse;
    for(const c of move.path) {
      const i=Number(c);
      same(x[1-i],y[1-i]);
      const a=alias.get(h),b=alias.get(r);
      same([a.kind,a.k,b.kind,b.k],['M',2,'M',2]);
      const still=(i?a.x:a.y).name;
      same((i?b.x:b.y).name,still);
      const lift=alias.get(still);
      same([lift.kind,lift.count],['I',1]);
      word(lift.arg.name,x[1-i]);
      h=(i?a.y:a.x).name; r=(i?b.y:b.x).name;
      x=x[i]; y=y[i];
    }
    same([h,r],[move.local,move.opposite]);
    const [a,b]=arrow.get(h);
    same(arrow.get(r),[b,a]); word(a,x); word(b,y);
    used.add(h); used.add(r);
    if(move.kind==='square') {
      same(move.path,'');
      const [[u,v],[w,z]]=x;
      same(y,[[u,w],[v,z]]);
      const [i,j,k]=d.blocks[move.step];
      same([flat(u).length,flat(v).length,flat(w).length],[i,j-i,k-j]);
      const row=d.trace[move.step];
      same(flat(x),row.before); same(flat(y),row.after);
      for(const loop of [v,w]) {
        same(d.vertices[flat(loop)[0]],row.at);
        same(d.vertices[flat(loop).at(-1)+1],row.at);
      }
    } else {
      same(move.kind,'association');
      if(Array.isArray(x[0])&&JSON.stringify(y)===JSON.stringify([x[0][0],[x[0][1],x[1]]])) continue;
      assert.ok(Array.isArray(x[1])); same(y,[[x[0],x[1][0]],x[1][1]]);
    }
  }
  same(previous,p.last);
  same(used,new Set(p.plan.filter(r=>['association','square'].includes(r.role)).map(a=>a.name)));
  same(cylinders.length,2*d.axis);
  for(const [j,side] of ['forward','reverse'].entries()) {
    const list=p.directions[side]; same(list.length,d.axis);
    for(const [k,l] of list.entries()) {
      const c=cylinders[2*k+j];
      same([c.k,c.a.name,c.b.name,c.line],[k+1,l.P,l.Q,l.line]);
      word(l.P,j?p.last:p.first,k+1); word(l.Q,j?p.first:p.last,k+1);
      const slots=[l.top,...list.slice(0,k).reverse().flatMap(r=>[r.top,r.top])];
      same(l.slots,slots); same(c.cells.map(t=>t.name),slots);
    }
    function readChain(h) {
      const t=alias.get(h);
      if(t?.kind==='M'&&t.k===1) return readChain(t.x.name).concat(readChain(t.y.name));
      return [h];
    }
    if(p.moves.length) {
      const expected=(j?p.moves.slice().reverse():p.moves).map(r=>r[side]);
      same(readChain(list[0].top),expected);
    } else {
      const u=alias.get(list[0].top);
      same([u.kind,u.count,u.arg.name],['I',1,p.start]);
    }
  }
}

function inspect(d,run=true) {
  same(d.count,d.pages.reduce((s,p)=>s+p.count,0));
  same(d.repeated,(d.pages.length-1)*d.baseCount);
  same(d.plan,d.pages.flatMap(p=>p.plan));
  same(d.source,d.pages.length===1?d.pages[0].source:null);
  same(d.pages.flatMap(p=>p.moves.filter(t=>t.kind==='square').map(t=>t.step)),ids(d.squares));
  same(d.pages.reduce((s,p)=>s+p.moves.length,0),d.squares+d.associations);
  let tree=comb(d.initial);
  for(const [i,p] of d.pages.entries()) {
    same(p.serial,i+1); same(p.first,tree); tree=p.last;
    inspectPage(d,p);
    if(run) kernel(p);
  }
  same(tree,comb(d.final));
  same(d.target.map(i=>d.labels[i]),d.final.map(i=>d.labels[i]));
  same(d.final[0],0); same(d.final.at(-1),d.labels.length-1);
}

function exercise(report,axis=1) {
  const d=squareSource(report,{axis});
  const raw=d.source??d.pages.map(p=>p.source);
  same(replaySquareSource(report,raw,{axis}),d);
  inspect(d);
  return d;
}

test('SM56.7 · four swaps, two occurrences of the same letter, both directions at orders one and four',()=>{
  const r=sample();
  same(r.steps,[1,2,3,4]);
  const d=exercise(r),h=exercise(r,4);
  same([d.count,d.squares,d.associations,d.pages.length],[70,4,26,1]);
  same([h.count,h.pages.length],[76,1]);
  same(d.final,[0,3,2,1,4,7,6,5,8]);
  same(d.target,[0,3,6,1,4,7,2,5,8]);
  same(d.final,replayGrid(3,3,2,{labels},d.steps));
  const p=d.pages[0];
  assert.equal(check(d.source+'prove '+p.start+' == '+p.finish+'\n').ok,false);
  const sep=check(d.source+'separate('+p.start+', '+p.finish+')\n');
  assert.ok(sep.ok); same(sep.stats.separated,1);
});

test('SM56 · period one, identity, and a genuine multi-page grid',()=>{
  exercise(gridPasting(2,2,1),2);
  const id=exercise(gridPasting(3,3,2,{labels:ids(9).map(x=>x%2)}),2);
  same([id.squares,id.associations],[0,0]);
  const r=gridPasting(3,5,2),d=exercise(r);
  assert.ok(d.pages.length>1); same(d.squares,23);
  const pages=d.pages.map(x=>x.source);
  for(const bad of [pages.slice(1),pages.slice().reverse(),pages[0],pages.concat(pages[0])])
    assert.throws(()=>replaySquareSource(r,bad),{code:'certificate'});
});

test('two different length loops and their inverse use the current positions',()=>{
  const v=[10,20,30,20,40,50,20,60],f=ids(7),a=[1,3,6],b=[1,4,6];
  const t=[0,3,4,5,1,2,6];
  const first=pathSquareSource(v,f,[a],{axis:3,target:t});
  inspect(first); same(first.final,t);
  same(first.final,replayPath(v,f,t,[a]));
  const d=pathSquareSource(v,f,[a,b],{axis:2,target:f});
  inspect(d); same(d.final,f);
  same(replayPathSquareSource(v,f,[a,b],d.source,{axis:2,target:f}),d);
  assert.throws(()=>pathSquareSource(v,f,[a,a]),{code:'seam'});
  assert.throws(()=>pathSquareSource(v,f,[a],{target:f}),{code:'target'});
  inspect(pathSquareSource([15,7],[99],[],{axis:2}));
});

test('pathPasting compatible with two-sided search and repeated labels',()=>{
  const v=[0,1,0,1,0,1,0,1],f=ids(7),t=[0,5,4,3,2,1,6];
  const a=pathPasting(v,f,t);
  same(a.steps,[[1,3,5],[2,4,6],[1,3,5]]);
  exercise(a,2);
  const b=pathPasting(v,[0,1,2,3,4,1,6],[0,3,2,1,4,5,6]);
  same(b.final,[0,3,2,5,4,1,6]);
  exercise(b,2);
  assert.throws(()=>squareSource({...b,targetVertices:v.slice().reverse()}),{code:'certificate'});
  assert.throws(()=>squareSource({...b,targetLabels:ids(7)}),{code:'certificate'});
});

test('seams, parity, labels, nonempty outer pieces and limits have separate checks',()=>{
  for(const j of [2,8]) {
    const f=ids(9); f[j]=0;
    assert.throws(()=>squareSource(gridPasting(3,3,2,{labels:f})),{code:'unreachable'});
  }
  assert.throws(()=>squareSource(gridPasting(2,3,2)),{code:'seam'});
  const r=sample();
  assert.throws(()=>squareSource({...r,final:r.target}),{code:'certificate'});
  assert.throws(()=>squareSource({...r,target:r.final}),{code:'certificate'});
  assert.throws(()=>squareSource({...r,steps:r.steps.slice(1)}),{code:'target'});
  assert.throws(()=>pathSquareSource([0,1,2],[3,3],[]),{code:'labels'});
  assert.throws(()=>pathSquareSource([0,1,2,1,0],ids(4),[[1,2,3]]),{code:'seam'});
  for(const a of [[0,1,2],[1,2,4],[1,2,2],[1,3,2],[1,2],[1,2,3.1]])
    assert.throws(()=>pathSquareSource([0,0,0,0,0],ids(4),[a]),{code:'certificate'});
  assert.throws(()=>pathSquareSource([1,2],[0],[],{axis:0}),{code:'input'});
  assert.throws(()=>pathSquareSource([1,2],[0],[],{axis:5}),{code:'limit'});
  assert.throws(()=>pathSquareSource(ids(14),ids(13),[],{axis:4}),{code:'limit'});
  assert.throws(()=>pathSquareSource(ids(27),ids(26),[]),{code:'limit'});
  assert.throws(()=>pathSquareSource(ids(5),ids(4),Array(SQUARE_LIMITS.steps+1).fill([1,2,3])),{code:'limit'});
});

test('source omissions and corrupt kernel evidence',()=>{
  const report=sample(),d=squareSource(report),p=d.pages[0],s=d.source;
  const drop=s.replace('prove parallel(b, b)\n','');
  assert.ok(check(drop).ok);
  const q=p.plan.find(a=>a.role==='square');
  const wrong=s.replace('let '+q.name+' = arrow('+q.a+', '+q.b+')','let '+q.name+' = arrow('+q.b+', '+q.a+')');
  assert.equal(check(wrong).ok,false);
  for(const changed of [drop,wrong,s+'# edited\n',s.slice(0,s.lastIndexOf('cylinder('))])
    assert.throws(()=>replaySquareSource(report,changed),{code:'certificate'});
  const c=clone(check(s).certificate);
  c.answers.at(-1).proof=[];
  assert.equal(replay(s,c).ok,false);
});

if(process.env.SQUARE_DEEP==='1') {
  test('all triples of internal cuts through thirteen letters, with the inverse cuts recomputed',()=>{
    let audits=0,pages=0;
    for(let n=4;n<=13;n++) for(let i=1;i<n-2;i++) for(let j=i+1;j<n-1;j++) for(let k=j+1;k<n;k++) {
      const v=ids(n+1); v[i]=v[j]=v[k]=99;
      const d=pathSquareSource(v,ids(n),[[i,j,k],[i,i+k-j,k]]);
      same(d.final,ids(n));
      const run=audits%61===0||n<=6;
      inspect(d,run);
      if(run) pages+=d.pages.length;
      audits++;
    }
    same(audits,715); same(pages,32);
  });
}
