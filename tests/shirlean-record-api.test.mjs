import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

const lib = new URL(import.meta.url.includes('/studio-tests/')
  ? '../src/shiros/apps/web/shirlean/' : '../src/shiros/apps/web/shirlean/', import.meta.url);
const {eliminate,shiftGrading} = await import(new URL('record-index.mjs',lib));
const {replayElimination,replayShift} = await import(new URL('record-replay.mjs',lib));
const {replay} = await import(new URL('elaborate.mjs',lib));

const a='a',b='b';
const s=x=>['s',x],t=x=>['t',x],I=x=>['I',x],M=(k,y,x)=>['M',k,y,x];
const K=(n,...args)=>['K',n,args];
const diagonal=(d=1)=>({arity:1,dims:[d],conditions:[],u:0,v:0,strict:'basic'});
const empty=()=>({mode:'graded',names:[],dims:[],assumptions:[],symbols:[],lines:[],goal:['ok']});
const basic=(d=1)=>({...empty(),names:[a,b],dims:[d,d],lines:[['name',a],['refl',0]],goal:['eq',a,a]});
const json=x=>JSON.parse(JSON.stringify(x));
function change(x,fn){const y=structuredClone(x);fn(y);return y}
function erase(p){
  return change(p,q=>{
    q.mode='bottomless';
    delete q.dims;
    for(const symbol of q.symbols)delete symbol.dims;
  });
}
function reject(r,expected=['invalid','unsupported']){
  assert.equal(r.ok,false);
  assert.ok([expected].flat().includes(r.status),JSON.stringify(r.issue));
  assert.ok(r.issue?.code && r.issue.message);
  assert.ok(!Object.hasOwn(r,'certificate'));
}
function prove(p){
  const input=json(p),r=eliminate(input);
  assert.equal(r.status,'proved',JSON.stringify(r.issue));
  assert.deepEqual(input,p);
  assert.deepEqual(r.goal,p.goal);
  const c=r.certificate;
  assert.equal(c.format,'shirlean-record/'+p.mode+'/3');
  assert.deepEqual(c.problem,p);
  assert.equal(c.trace.length,p.lines.length);
  assert.equal(c.admissions.length,p.symbols.length);
  assert.equal(Object.hasOwn(c,'grading'),p.mode==='graded');
  const copy=json(c),rr=replayElimination(json(p),copy);
  assert.equal(rr.status,'proved',JSON.stringify(rr.issue));
  assert.deepEqual(rr.certificate,c);
  assert.deepEqual(copy,c);
  assert.notEqual(rr.certificate,copy);
  return c;
}

// The main proof supplies a == b. Its second comparison needs congruence
// of the first one, established inside the admission, never as a new axiom.
function relative(){
  const second={arity:2,dims:[1,1],conditions:[[0,1]],
    u:I(K(0,0)),v:I(K(0,1)),strict:'basic',admit:{
      lines:[['name','p0'],['name','p1'],['base','p0','p1'],
        ['K',0,[0],[],0,0],['K',0,[1],[],1,1],['cong',3,4,[2]],
        ['I',3],['I',4],['cong',6,7,[5]],
        ['s',6],['s',7],['cong',9,10,[8]],['t',6],['t',7],['cong',12,13,[8]]],
      refs:[6,7,11,14]}};
  return {...basic(),target:1,assumptions:[[a,b]],symbols:[diagonal(),second],
    lines:[['name',a],['name',b],['base',a,b],['K',0,[0],[],0,0],['K',0,[1],[],1,1],
      ['I',3],['I',4],['K',1,[0,1],[2],5,6],['edge','s',7],['sym',8],['trans',9,8]],
    goal:['eq',I(K(0,a)),I(K(0,a))]};
}

test('record API checks the empty presentation separately from a closed term',()=>{
  const p=empty(),q=erase(p),g=prove(p),h=prove(q);
  assert.equal(g.grading.goal,null);
  assert.deepEqual(g.ground,{format:g.format+'/empty',source:'',answers:[]});
  reject(replayElimination(p,{...g,ground:h.ground}));
  reject(eliminate({...p,goal:['formed',a]}));
  reject(eliminate({...p,names:[a],dims:[0],lines:[['name',a]]}));
  reject(eliminate({...q,dims:[]}));
  reject(eliminate(change(p,x=>delete x.mode)));
  reject(eliminate({...p,symbols:[diagonal(0)]}));
  prove({...p,symbols:[{...diagonal(0),u:I(0),v:I(0)}]});
});

test('forming an assumption uses only the earlier presentation',()=>{
  const term=M(1,b,a),p={...basic(),assumptions:[[s(b),t(a)],[term,a]],
    lines:[['base',term,a]],goal:['eq',term,a]};
  const c=prove(p);
  assert.equal(replay(c.ground.source,c.ground).ok,true);
  reject(eliminate({...p,assumptions:p.assumptions.toReversed()}));
  reject(eliminate({...p,dims:[1,2]}));
  const zero={...basic(0),lines:[['name',a],['s',0]],goal:['formed',s(a)]};
  reject(eliminate(zero));
  prove(erase(zero));
  const glob={...basic(),lines:[['name',a],['glob','t',0]],goal:['eq',t(t(a)),t(s(a))]};
  reject(eliminate(glob));
  assert.deepEqual(prove({...glob,dims:[2,2]}).grading.rows,[2,0]);
});

for(const k of [1,2,8,128])test('record API checks both boundaries and grading at axis '+k,()=>{
  const sy=['s',b,k],tx=['t',a,k];
  const p={...basic(k),assumptions:[[sy,tx]],lines:[
    ['name',a],['name',b],['base',sy,tx],['M',k,1,0,2]]};
  const grades=[k,k,0,k];
  for(const d of ['s','t'])for(const j of new Set([1,Math.max(1,k-1),k])){
    p.lines.push(['boundary',d,3,j]);
    grades.push(k-j);
  }
  p.lines.push(['refl',0]);
  assert.deepEqual(prove(p).grading.rows,[...grades,k]);
  prove(erase(p));
  reject(eliminate({...p,dims:[k-1,k-1]}));
  reject(eliminate(change(p,x=>x.lines[3][1]=0)));
  reject(eliminate(change(p,x=>x.lines[4][3]=0)));
  reject(eliminate(change(p,x=>x.lines[3][4]=3)));
});

test('strict axioms need weak parallelism and do not change the base theory',()=>{
  const left=M(2,['I',['t',0,2],2],0);
  const raw={...diagonal(2),u:left,strict:[['leftUnit',2,0]]};
  reject(eliminate({...basic(),symbols:[raw]}));
  const q={...raw,u:s(left),v:s(0),strict:[...raw.strict,['map','s',0]]};
  const p={...basic(),symbols:[q]},c=prove(p);
  assert.match(c.admissions[0].strict.source,/^assume /m);
  assert.doesNotMatch(c.admissions[0].weak.source,/^assume /m);
  assert.doesNotMatch(c.ground.source,/^assume /m);
  reject(eliminate(change(p,x=>x.symbols[0].strict[1]=['map','t',0])));
  reject(eliminate(change(p,x=>x.symbols[0].strict.unshift(['sym',0]))));
  reject(eliminate({...p,lines:[['base',M(1,I(t(a)),a),a]],goal:['eq',M(1,I(t(a)),a),a]}));
});

test('interchange requires both lower joins and a derivable higher join',()=>{
  const index={arity:4,dims:[2,2,2,2],conditions:[[s(3),t(2)],[s(1),t(0)],[s(s(3)),t(t(1))],[s(s(2)),t(t(0))]],
    u:M(2,M(1,3,2),M(1,1,0)),v:M(1,M(2,3,1),M(2,2,0)),strict:[['interchange',1,2,3,2,1,0]]};
  const p={...basic(),symbols:[index]};
  prove(p);
  for(const i of [2,3])prove(change(p,x=>x.symbols[0].conditions.splice(i,1)));
  for(const i of [0,1])reject(eliminate(change(p,x=>x.symbols[0].conditions.splice(i,1))));
  reject(eliminate(change(p,x=>x.symbols[0].conditions.splice(2,2))));
  reject(eliminate(change(p,x=>x.symbols[0].strict[0]=['interchange',2,1,3,1,2,0])));
});

test('argument positions, admission order, symbol rank and transported congruence',()=>{
  const p=relative(),c=prove(p);
  assert.deepEqual(c.admissions.map(x=>x.level),[1,2]);
  assert.deepEqual(c.grading.symbols.map(x=>x.output),[2,4]);
  assert.equal(c.grading.goal,3);
  assert.ok(c.relative.actions.some(x=>x[0]==='cong'&&x[1]===0));
  assert.equal(c.records[c.trace[7][1]][0],'pair');
  const keep=prove({...p,target:2});
  assert.equal(keep.records[keep.trace[7][1]][0],'leaf');
  prove(erase(p));
  for(const f of [
    x=>x.target=0,x=>x.symbols[1].level=3,x=>delete x.symbols[1].admit,
    x=>x.symbols[1].admit.refs.reverse(),x=>x.symbols[1].admit.lines[5]=['cong',4,3,[2]],
    x=>x.symbols[1].admit.lines.push(['K',1,[0,1],[2],6,7]),
    x=>x.symbols[1].u=I(K(1,0,1)),x=>x.symbols[1].u=I(K(0,1)),
    x=>x.lines[7][2].reverse(),x=>x.lines[7][4]=6,x=>x.lines[7][3]=[],
    x=>x.assumptions.push([K(0,a),I(b)]),x=>x.symbols[1].dims[0]=0
  ])reject(eliminate(change(p,f)));
});

test('literal intermediate terms cannot be replaced by identical records',()=>{
  const p={...basic(),symbols:[diagonal(),{...diagonal(),arity:2,dims:[1,1]}],
    lines:[['name',a],['K',0,[0],[],0,0],['K',1,[0,0],[],0,0],
      ['edge','s',1],['sym',3],['edge','s',2],['trans',4,3]]};
  const c=prove(p);
  assert.deepEqual(c.trace[1],c.trace[2]);
  reject(eliminate(change(p,x=>x.lines[6]=['trans',4,5])));
  reject(eliminate(change(p,x=>x.lines.push(['cong',1,2,[6]],['refl',0]))));
});

test('replay reconstructs grades, admissions and the ordered substitution script',()=>{
  const p=relative(),c=prove(p);
  for(const f of [
    x=>x.grading.names[0]++,x=>x.grading.records[0]++,x=>x.grading.comparisons[0]++,
    x=>x.grading.rows[7]++,x=>x.grading.symbols[1].endpoint++,x=>x.grading.goal++,
    x=>x.admissions[1].level++,x=>x.admissions[1].weak.answers=[],
    x=>x.admissions[0].strict.answers=[],x=>x.sourceCheck.answers=[],
    x=>x.relative.script.source+='\nassume a == b',x=>x.relative.actions.reverse(),
    x=>x.relative.actions.splice(x.relative.actions.findIndex(y=>y[0]==='cong'),1),
    x=>x.records.pop(),x=>x.comparisons.pop(),x=>x.trace.pop()
  ])reject(replayElimination(p,change(c,f)));
  const forged=change(c,x=>x.problem.lines[7][2].reverse());
  reject(replayElimination(forged.problem,forged));
  const bottomless=prove(erase(p));
  reject(replayElimination(p,{...bottomless,problem:p,grading:c.grading,format:c.format}));
});

test('grade shifts recheck the original derivation and every symbol',()=>{
  const p=relative(),c=prove(p);
  const r=shiftGrading(p,c,3);
  assert.equal(r.status,'proved',JSON.stringify(r.issue));
  assert.deepEqual(r.problem.dims,[4,4]);
  assert.deepEqual(r.problem.symbols[1].dims,[4,4]);
  assert.deepEqual(r.certificate.target.grading.rows,c.grading.rows.map(d=>d+3));
  assert.equal(replayShift(p,3,json(r.certificate)).status,'proved');
  reject(shiftGrading(p,c,-1));
  reject(replayShift(p,2,r.certificate));
  reject(replayShift(p,3,change(r.certificate,x=>x.target.grading.symbols[0].inputs[0]++)));
  reject(shiftGrading(erase(p),prove(erase(p)),1));
});

test('resource exhaustion, sparse or cyclic data and property accessors fail closed',()=>{
  const p=relative(),c=prove(p);
  reject(eliminate(p,{work:1}),'limit');
  reject(replayElimination(p,c,{work:1}),'limit');
  reject(eliminate(p,{work:0}));
  reject(eliminate(change(p,x=>x.lines.push(x))),'limit');
  reject(replayElimination(p,change(c,x=>delete x.records[0])));
  reject(eliminate(change(p,x=>x.symbols[0].u=-0)));
  let invoked=false;
  const altered=change(c,x=>Object.defineProperty(x,'relative',{enumerable:true,get(){invoked=true;return c.relative}}));
  reject(replayElimination(p,altered));assert.equal(invoked,false);
});

test('isolated replay works with search and production modules forbidden',()=>{
  const p=relative(),c=prove(p),h=shiftGrading(p,c,2).certificate;
  const script=[
    "import {registerHooks} from 'node:module';",
    "import {readFileSync} from 'node:fs';",
    "registerHooks({load(url,ctx,next){",
    "  if (['index.mjs','ground-check.mjs','program-check.mjs','record-index.mjs','record-check.mjs','search.mjs','arrow-search.mjs','tree-search.mjs','corule-build.mjs','tree-transform.mjs'].some(f=>url.endsWith('/'+f))) throw Error(url);",
    "  return next(url,ctx);",
    "}});",
    "const {replayElimination,replayShift}=await import("+JSON.stringify(new URL('record-replay.mjs',lib).href)+");",
    "const [p,c,h]=JSON.parse(readFileSync(0,'utf8'));",
    "if(!replayElimination(p,c).ok||!replayShift(p,2,h).ok)throw Error('valid proof rejected');",
    "c.admissions[0].weak.answers=[];",
    "if(replayElimination(p,c).ok)throw Error('missing proof accepted');"
  ].join('\n');
  const child=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',input:JSON.stringify([p,c,h])});
  assert.equal(child.status,0,child.stderr);
});

