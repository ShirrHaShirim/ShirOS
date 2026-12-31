import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog} from '../src/shiros/apps/web/shirlean/book-index.mjs';
import {check, replay, formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';
import {describeBasis} from '../src/shiros/apps/web/shirlean/basis.mjs';
import {inspect} from '../src/shiros/apps/web/shirlean/inspection.mjs';

function valid(source) {
  const r=check(source);
  assert.equal(r.ok,true,JSON.stringify(r.issue));
  const q=replay(source,JSON.parse(JSON.stringify(r.certificate)));
  assert.equal(q.ok,true,JSON.stringify(q.issue));
  assert.deepEqual(q.rows,r.rows);
  assert.deepEqual(q.basis,r.basis);
  assert.deepEqual(q.stats,r.stats);
  return r;
}
function rejected(s,code,line) {
  const r=check(s);
  assert.equal(r.ok,false);
  assert.equal(r.issue.code,code,JSON.stringify(r.issue));
  if(line!==undefined)assert.equal(r.issue.line,line);
  return r;
}
function broken(source,certificate,mutate,code='certificate') {
  const copy=structuredClone(certificate);
  mutate(copy);
  const r=replay(source,copy);
  assert.equal(r.ok,false);
  assert.equal(r.issue.code,code,JSON.stringify(r.issue));
}
const head=[
  'theorem Parameters(a) {',
  ' let b = cell()',
  ' let f = arrow(a,b)',
  ' let g = bridge(a,b)',
  ' let w = findArrow(a,b)',
  ' let copy = f',
  ' have p = refl(f)',
  ' show copy == f by p',
  '}',
  'let X,Y=cells()',
  'let u=arrow(X,Y)',
  'let v=arrow(X,Y)',
].join('\n')+'\n';
const app='apply Parameters(a=X, b=Y, f=u, g=v)';

test('theorem · displayed parameters equal the primitive domain of substitution',()=>{
  const source=head+app,r=valid(source);
  const row=r.rows[0], sec=r.basis[0];
  assert.equal(row.line,1);
  assert.equal(row.raw,'theorem Parameters(a) {');
  assert.equal(row.declaration.header,'theorem Parameters(a)');
  assert.equal(row.declaration.signature,'theorem Parameters(a, b, f, g)');
  assert.equal(sec.line,1);
  assert.equal(sec.declaredHeader,row.declaration.header);
  assert.equal(sec.header,row.declaration.signature);
  assert.deepEqual(sec.conditions.map(x=>x.line),[3,3,4,4]);
  assert.ok(describeBasis(r.basis).includes('L1  theorem Parameters(a, b, f, g)'));
  assert.equal(r.rows.at(-1).note,'u == u');
  assert.equal(r.rows.at(-1).checks.length,5);
  for(const args of ['a=X','a=X,b=Y,f=u','a=X,b=Y,f=u,g=v,w=u',
    'a=X,b=Y,f=u,g=v,copy=u','a=X,b=Y,f=u,g=v,p=u','a=X,a=Y,b=Y,f=u,g=v'])
    rejected(head+'apply Parameters('+args+')','presentation',13);
  rejected(head+app.replace('b=Y','b=X'),'distinct',13);
  const plain=valid('theorem T(x) {\n show x==x\n}');
  assert.equal(plain.basis[0].header,'theorem T(x)');
  assert.equal(Object.hasOwn(plain.basis[0],'declaredHeader'),false);
});

test('basis tab · show the mandatory arguments and link the original header to its own line',()=>{
  const r=valid('\n'+head+app);
  const saved=Object.getOwnPropertyDescriptor(globalThis,'document');
  const nodes=[],jumps=[];
  const node=tag=>{
    const entry={tag,children:[],dataset:{},append(...xs){this.children.push(...xs)},
      replaceChildren(...xs){this.children=xs},setAttribute(){},addEventListener(k,f){this[k]=f}};
    nodes.push(entry);return entry;
  };
  try {
    globalThis.document={createElement:node};
    inspect(node('section'),r,n=>jumps.push(n),3);
    assert.ok(nodes.some(n=>n.textContent==='theorem Parameters(a, b, f, g)'));
    assert.ok(nodes.some(n=>n.textContent==='theorem Parameters(a)'));
    nodes.find(n=>n.tag==='button'&&n.textContent==='L2').click();
    assert.deepEqual(jumps,[2]);
  } finally {
    if(saved)Object.defineProperty(globalThis,'document',saved);
    else delete globalThis.document;
  }
});

test('assume · both terms must form before either becomes available',()=>{
  for(const eq of ['compose(g,f)==f','f==compose(g,f)','compose(g,f)==compose(g,f)'])
    rejected('let f,g=cells()\nassume '+eq,'unformed',2);
  const s='let f,g=cells()\nassume source(g)==target(f)\nassume compose(g,f)==f';
  const r=valid(s+'\nprove target(g)==target(f)');
  assert.equal(r.stats.conditions,2);
  assert.equal(r.rows[2].checks[0].steps[0].line,2);
  rejected('let a,b=cells()\nassume compose(a,b,0)==b','unformed',2);
  rejected('let a,b=cells()\nprove a==b\nassume a==b','distinct',2);
  rejected('let a,b=cells()\nlet u=bridge(a,b)','distinct',2);
  valid('let a,b=cells()\nlet u=arrow(a,b)\nprove parallel(a,b)\nseparate(a,b)');
});

test('theorem · no capture, premature or circular references, proof escape, or substitution by a later assumption',()=>{
  rejected('let z=cell()\ntheorem T(x) {\n show z==z\n}','presentation',3);
  rejected('let x,y=cells()\nassume x==y\ntheorem T(x,y) {\n show x==y\n}','distinct',4);
  rejected('theorem T(x) {\n show x==x by T(x=x)\n}','proof',2);
  rejected('theorem T(x) {\n apply T(x=x)\n show x==x\n}','presentation',2);
  rejected('theorem T(x) {\n show x==x\n assume x==x\n}','presentation',3);
  rejected('theorem T(x) {\n have p=refl(x)\n show x==x by p\n}\nlet x=cell()\nprove x==x by p','proof',6);
  rejected('theorem T(x,y) {\n assume x==y\n show identity(x)==identity(y)\n}\nlet x,y=cells()\napply T(x=x,y=y)\nassume x==y','distinct',6);
  const src='def P(a,b) {\n assume a==b\n return compose(a,b,axis=0)\n}\nlet x,y=cells()\n';
  rejected(src+'prove P(x,y)==y','distinct',6);
  valid(src+'assume x==y\nprove P(x,y)==y by refl(y)');
});

test('explicit proofs · orientation and the relation of every premise are checked again',()=>{
  const s='let x,y=cells()\nassume x==y\nprove y==x by symm(given(x,y))';
  const r=valid(s);
  assert.deepEqual(r.certificate.answers,[]);
  const wrong=s.replace('symm(given(x,y))','given(x,y)');
  rejected(wrong,'proof',3);
  broken(wrong,r.certificate,c=>{c.source=wrong},'proof');
  rejected(s.replace('symm(given(x,y))','given(y,x)'),'proof',3);
  const t='let f,g=cells()\nassume source(g)==target(f)\nprove source(compose(g,f))==source(f) by sourceCompose(g,f)';
  valid(t);
  rejected(t.replace('sourceCompose(g,f)','targetCompose(g,f)'),'proof',3);
  const q=valid('let a,b=cells()\nlet z=arrow(a,b)\nprove source(a)==source(b)');
  broken(q.certificate.source,q.certificate,c=>{c.answers[0]={proof:[['globe',0]]}});
});

test('findArrow · a verified witness is a chosen term; it never identifies distinct parallel arrows',()=>{
  const prefix='let a,b=cells()\nlet f=arrow(a,b)\nlet g=arrow(a,b)\nlet h=findArrow(a,b)\n';
  const source=prefix+'compare h,g';
  const r=valid(source);
  assert.equal(r.rows[3].arrowProof.witness,'f');
  assert.equal(r.rows[4].note,'separate(f, g)');
  const picked={...r.certificate,answers:[
    {arrow:[['face',2]]},...([2,3,2,3].map(i=>({proof:[['hyp',i]]}))),{proof:[['refl',3]]}
  ]};
  const q=replay(source,picked);
  assert.equal(q.ok,true);
  assert.equal(q.rows[3].arrowProof.witness,'g');
  assert.equal(q.rows[4].note,'g == g');
  const explicit=prefix+'prove f==g';
  rejected(explicit,'distinct',5);
  broken(explicit,picked,c=>{c.source=explicit});
  rejected('def Select(a,b) {\n let k=findArrow(a,b)\n return k\n}','presentation',2);
  const thm='theorem Pick(a,b) {\nlet f=arrow(a,b)\nlet g=arrow(a,b)\nlet h=findArrow(a,b)\nshow h==f\n}\n';
  const called=thm+prefix+'apply Pick(a=a,b=b,f=g,g=f)';
  const applied=valid(called);
  assert.equal(applied.basis[0].result,'f == f');
  assert.equal(applied.basis[0].header,'theorem Pick(a, b, f, g)');
  assert.equal(applied.rows.at(-1).note,'g == g');
  rejected(called.replace('f=g,g=f','f=g,g=f,h=f'),'presentation');
});

const cyclic=[
  'let o=cell()',
  'assume identity(o)==o',
  'assume compose(o,o,2)==o',
  'standard root(axis=2) {',
  ' root=node(o,same=o,axis=2,left=[w,w,w],right=[w,w,w])',
  ' w=node(o,same=o,left=[w],right=[w])',
  '}'
].join('\n');
test('cyclic tower · check every return edge and distinguish standard and constant high axes',()=>{
  const r=valid(cyclic);
  assert.equal(r.rows.at(-1).tree.edges,8);
  assert.match(r.rows.at(-1).tree.spectrum,/2, 1, 1/);
  rejected(cyclic.replace('[w,w,w]','[w,w,root]'),'tree',5);
  rejected(cyclic.replace('[w,w,w]','[w,w,z]'),'tree',5);
  rejected(cyclic.replace('[w,w,w]','[w,w]'),'syntax',5);
  rejected(cyclic.replace(' w=node(o,same=o,left=[w],right=[w])',' w=node(o,left=side(o,[w]))'),'tree',6);
  rejected(cyclic.replace('\n}', '\n z=node(o,same=o,left=[z],right=[z])\n}'),'tree',7);
  rejected(cyclic.replace('assume compose(o,o,2)==o','assume compose(o,o)==o'),'distinct',5);
  const constHigh=cyclic.split('\n').slice(0,3).join('\n')+'\ntree z {\n z=node(o,same=o,axis=2,left=[z,z,z],right=[z,z,z])\n}';
  assert.match(valid(constHigh).rows.at(-1).tree.spectrum,/常值轴列/);
  rejected(constHigh.replace('tree z','standard z(axis=2)'),'tree',5);
  const {certificate}=r;
  for(const mutate of [c=>c.answers.pop(),c=>c.answers.push(c.answers[0]),
    c=>{c.answers.at(-1).proof=[['hyp',9900]]},c=>{c.answers[0]={proof:[['trans',0,0]]}},
    c=>{c.source+=' '},c=>{c.valid=true}])broken(cyclic,certificate,mutate);
  for(let i=0;i<certificate.answers.length;i++)
    broken(cyclic,certificate,c=>{c.answers[i]={proof:[['unknown',i]]}});
});

test('cylinder · the signed face positions are ordered, not an unordered list',()=>{
  const src=['let u,v=cells()','assume source(u,2)==source(v,2)','assume target(u,2)==target(v,2)',
    'let r=bridge(source(u),source(v))','let q=bridge(target(u),target(v))',
    'let h=bridge(compose(q,u),compose(v,r))','cylinder(u,v,[h,r,q],axis=2)'].join('\n');
  valid(src);
  rejected(src.replace('[h,r,q]','[h,q,r]'),'distinct',7);
  rejected(src.replace('[h,r,q]','[r,h,q]'),'distinct',7);
});

test('import · replay checks the dependent library source and evidence independently',()=>{
  const src='import ArrowCells\nlet x=cell()\nprove source(identity(x))==x by liftSource(x=x)';
  const r=valid(src);
  assert.ok(r.stats.imported>0);
  for(const change of [c=>{c.library.source+=' '},c=>{c.library.answers.pop()},
    c=>{delete c.library},c=>{c.library.extra=true}])broken(src,r.certificate,change);
});

test('SM106 · the five general directions check and replay; no target is assumed verbatim',()=>{
  for(const [file,count] of [['NativeStrictInverse',2],['NativeSharedAxes',1],['NativeRaise',2]]) {
    const src=catalog.find(entry=>entry.id===file).source;
    const r=valid(src);
    assert.equal(r.stats.families,count);
    assert.equal(valid(formatSource(src)).stats.families,count);
    for(const b of r.basis.filter(x=>x.kind==='family')) {
      assert.deepEqual(b.ruler.axes,['d','m']);
      assert.ok(!b.conditions.some(x=>x.text===b.result));
    }
    broken(src+' ',r.certificate,()=>{});
    broken(src,r.certificate,c=>{c.answers[0]={proof:[['hyp',99999]]}});
    const mutation=src.replace(/    assume compose\([^\n]+\) == compose\(\n        [^\n]+\n/,'');
    assert.notEqual(src,mutation);
    rejected(mutation,'distinct');
  }
});
