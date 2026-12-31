import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {check,replay,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';
import {commonCandidateDrafts} from '../src/shiros/apps/web/shirlean/common-candidate-drafts.mjs';

const [common,closed,left,right,transport,compare]=commonCandidateDrafts.map(d=>d.source);
function verify(source){
  const r=check(source);
  assert.equal(r.ok,true,JSON.stringify(r.issue));
  assert.equal(r.judgment,'common-candidate');assert.equal(r.status,'proved');
  const [a]=r.certificate.answers;assert.equal(a.kind,r.judgment);assert.equal(a.source,source);
  assert.equal(a.proof.format,'shirlean/common-candidate/1');
  const {depth,readings,dag}=r.commonCandidate;
  assert.deepEqual(a.proof.output,{depth,readings,dag});
  assert.deepEqual(replay(source,structuredClone(r.certificate)),{...r,mode:'replay'});
  const s=formatSource(source);assert.equal(formatSource(s),s);
  assert.deepEqual(check(s).commonCandidate,r.commonCandidate);
  return r;
}
function reject(r,status='invalid'){
  assert.equal(r.ok,false);assert.equal(r.status,status,JSON.stringify(r.issue));
  for(const k of ['certificate','answer','commonCandidate'])assert.equal(k in r,false);
}
function at(s,query){return s.replace(/cut \d+/,query)}
test('深度零和空地址。没有指标时仍复验空表证书',()=>{
  const cut=at(common,'cut 0'),r=verify(cut),c=r.certificate;
  assert.deepEqual(r.commonCandidate.readings,[{address:'',main:0}]);
  assert.deepEqual(r.commonCandidate.dag,{roots:[0],terms:[['name','x']],symbols:[]});
  assert.deepEqual(verify(at(common,'mains [root]')).commonCandidate.readings,r.commonCandidate.readings);
  assert.equal(verify(at(common,'heads [root]')).stats.heads,1);
  reject(check(at(common,'heads []')));reject(check(at(common,'mains []')));
  assert.equal(r.stats.admissions,0);
  for(const mutate of [p=>delete p.seedCertificate,p=>p.seedCertificate.format='',p=>p.seedCertificate.trace.push([]),
    p=>p.output.readings[0].candidate=0,p=>p.output.readings[0].address='root']){
    const n=structuredClone(c);mutate(n.answers[0].proof);reject(replay(cut,n));
  }
});

test('共用候选保留括号、原指标和实参，主胞与后继逐地址一致',()=>{
  const {readings,dag}=verify(common).commonCandidate;
  const [root,l,r]=readings;
  assert.deepEqual(readings.map(x=>x.address),['','L','R']);
  assert.equal(root.left,l.main);assert.equal(root.right,r.main);
  const [op,k,y,xz]=dag.terms[root.candidate];assert.equal(op,'M');assert.equal(k,1);
  assert.deepEqual(dag.terms[y],['name','y']);
  const [,axis,x,z]=dag.terms[xz];assert.equal(axis,1);assert.equal(x,root.main);assert.deepEqual(dag.terms[z],['name','z']);
  const used=[];
  for(const [type,i,args] of dag.terms)if(type==='K'){
    used.push(dag.symbols[i][0]);assert.deepEqual(args,[x,y,z]);
  }
  assert.deepEqual(used.sort(),['omegaH','omegaJ','omegaK']);
  const all=verify(closed).commonCandidate;
  for(const p of all.readings.slice(0,3))for(const [s,f]of [['L','left'],['R','right']])
    assert.equal(all.readings.find(v=>v.address===p.address+s).main,p[f]);
});

test('保留候选、变换和反向构造读取所给的见证',()=>{
  for(const [source,name,side,term]of [[left,'y','left','l'],[right,'z','right','r'],[transport,'z']]){
    const {readings,dag}=verify(source).commonCandidate;
    assert.deepEqual(dag.terms[readings[0].candidate],['name',name]);
    if(side)assert.deepEqual(dag.terms[readings[0][side]],['name',term]);
  }
  const r=verify(compare);assert.match(r.rows[0].note,/从 z 指向 y/u);
  const m=verify(at(compare,'cut 0')).commonCandidate;
  assert.equal(m.readings.length,1);assert.equal('candidate'in m.readings[0],false);
  assert.equal(m.dag.terms[m.readings[0].main][0],'M');
});

test('给定次序、重复地址和只读主胞',()=>{
  const h=verify(at(closed,'heads [R, root, R, L]')).commonCandidate;
  assert.deepEqual(h.readings.map(x=>x.address),['R','','R','L']);
  assert.deepEqual(h.readings[0],h.readings[2]);assert.equal(h.depth,2);
  const m=verify(at(closed,'mains [RL, LR, RL]')).commonCandidate;
  assert.deepEqual(m.readings.map(x=>Object.keys(x)),Array(3).fill(['address','main']));
  reject(check(at(closed,'mains [L, LR]')));
  reject(check(at(closed,'cut 9')),'limit');
  reject(check(at(closed,'heads ['+'R'.repeat(129)+']')),'limit');
  reject(check(at(closed,'heads ['+Array(513).fill('root').join(',')+']')),'limit');
});

test('给定资料缺失、贴错根和复合未形成分别定位，深度零仍验原边界',()=>{
  for(const s of [at(common,'cut 2'),common.replace('common(','keepLeft('),common.split('tree Right')[0],
    common.replace('    a = leaf(l)','')]){
    const r=check(s);reject(r,'insufficient');assert.equal(r.issue.code,'insufficient');
  }
  for(const [source,type,line] of [[at(common,'cut 0').replace('leaf(r)','leaf(l)'),'presentation',15],
    [common.replace('leaf(r)','leaf(compose(x, x))'),'unformed',15],
    [compare.replace('b = node(x, same=z','b = node(x, same=y'),'presentation',23]]){
    const r=check(source);reject(r);assert.equal(r.issue.code,type);assert.equal(r.issue.line,line);
  }
});

test('原文、地址、结构比较的指标和实参须独立复算，拒绝伪造证明与特殊对象',()=>{
  const c=check(common).certificate;
  reject(replay(common+' ',c));
  for(const mutate of [v=>v.extra=true,v=>v.source=' ',v=>v.answers[0].source+=' ',v=>v.answers.push(v.answers[0]),
    v=>v.answers[0].kind='eliminate',v=>v.answers[0].proof.extra=0]){
    const n=structuredClone(c);mutate(n);reject(replay(common,n));
  }
  for(const change of [p=>p.format='',p=>p.inputCertificate.answers.pop(),p=>p.output.depth++,
    p=>p.output.readings[1].address='R',p=>p.output.readings.pop(),p=>p.output.dag.roots.reverse(),
    p=>p.output.dag.symbols.reverse(),p=>p.output.dag.terms.find(t=>t[0]==='K')[2].reverse(),
    p=>p.output.dag.terms.push(['name','x']),p=>p.seedCertificate.admissions.pop(),
    p=>p.seedCertificate.admissions[0].strict.answers.pop()]){
    const n=structuredClone(c);change(n.answers[0].proof);reject(replay(common,n));
  }
  let seen=0;
  const obj=structuredClone(c);Object.defineProperty(obj,'answers',{get(){seen++;return c.answers}});
  reject(replay(common,obj));assert.equal(seen,0);
  const cyc=structuredClone(c);cyc.answers[0].proof=cyc;assert.equal(replay(common,cyc).ok,false);
  const n=structuredClone(c),s=at(common,'heads [root]');n.source=n.answers[0].source=s;
  reject(replay(s,n));
});

test('主胞相同、原候选不同的两支闭图在两后继中保留各自的候选',()=>{
const source=[
 'commonCandidate common(x, y, z, Left, Right) cut 2',
 'let A = cells()', 'assume identity(A) == A','assume compose(A, A) == A',
 ...['x','y','z','p','q'].map(name=>'let '+name+' = arrow(A, A)'),
 ...['y, x','x, z','p, A','A, p','q, A','A, q'].map(pair=>'assume compose('+pair+') == A'),
 'tree Left {','l = node(A, same=p, left=[l], right=[l])','}',
 'tree Right {','r = node(A, same=q, left=[r], right=[r])','}'
].join('\n');
const both=verify(source).commonCandidate;
const names=row=>{
  const collect=i=>{
    const [op,a,b,c]=both.dag.terms[i];
    if (op==='name')return [a];
    if (op==='M')return [...collect(b),...collect(c)];
    if (op==='K')return b.flatMap(collect);
    return collect(a);
  };
  return collect(row.candidate).filter(x=>['p','q'].includes(x));
};
assert.deepEqual(names(both.readings[1]),['q','p']);
assert.deepEqual(names(both.readings[2]),['p','q']);
});

test('独立回放与格式化不加载新旧求解器或统一检查入口',()=>{
  const base=new URL('../src/shiros/apps/web/shirlean/',import.meta.url).href;
  const code=[
    'import {registerHooks}from"node:module";import{readFileSync}from"node:fs";',
    'const base='+JSON.stringify(base)+';',
    'const stop=new Set("index ground-check search arrow-search tree-search program-check record-index record-check finite-axis finite-axis-search finite-axis-check orbit orbit-check orbit-input orbit-input-check orbit-presentation orbit-presentation-check common-candidate-check common-candidate-build common-produce".split(" ").map(k=>k+".mjs"));',
    'registerHooks({load(u,c,n){if(stop.has(u.split("/").at(-1)))throw Error("blocked "+u);return n(u,c)}});',
    'const {replay}=await import(base+"replay.mjs"),{formatSource}=await import(base+"printing.mjs");',
    'for(const [s,c] of JSON.parse(readFileSync(0,"utf8"))){if(!replay(s,c).ok||!formatSource(s))throw Error("replay");c.answers[0].proof.output.depth++;if(replay(s,c).ok)throw Error("trace");}',
    'await import(base+"common-produce.mjs").then(()=>{throw Error("hook missing")},e=>{if(!e.message.startsWith("blocked "))throw e});'
  ].join('\n');
  const r=spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',
    input:JSON.stringify(commonCandidateDrafts.map(({source:s})=>[s,check(s).certificate]))});
  assert.equal(r.status,0,r.stderr);
});
