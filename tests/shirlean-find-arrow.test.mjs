import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {check, replay, formatSource, LIMITS} from '../src/shiros/apps/web/shirlean/index.mjs';

const path = 'let a,b,c,d=cells()\nlet f=arrow(a,b)\nlet g=arrow(b,c)\n';
const pair = [
  'let o=cell()', 'let x=arrow(o,o)', 'let y=arrow(o,o)',
  'let u=arrow(o,o)', 'let v=arrow(o,o)',
  'let f=arrow(x,u)', 'let g=arrow(y,v)',
  'let a=compose(y,x)', 'let b=compose(v,u)', ''
].join('\n');
const axis = k => [
  'let o=cell()', 'let p=identity(o,'+(k-1)+')',
  'let a=arrow(p,p)', 'let b=arrow(p,p)', 'let h=arrow(a,b)',
  'let u=compose(a,a,axis='+k+')', 'let v=compose(b,b,axis='+k+')', ''
].join('\n');
const classify = [
  'family F(x) varying(k,h) {',
  ' classifyArrow(identity(source(x,k),k), identity(source(x,h),h))',
  '}'
].join('\n');
const actual = [
  'theorem Actual(x,y,f) {',
  'assume source(f)==x', 'assume target(f)==y',
  'show hasArrow(x,y)', '}', ''
].join('\n');

const queries = r => r.rows.filter(q => q.arrowProof);
const outcome = r => queries(r).map(q => q.arrowProof.found);
const clone = x => JSON.parse(JSON.stringify(x));
const negative = cert => cert.answers.find(a => a.noArrow).noArrow;
const positive = cert => cert.answers.find(a => a.arrow).arrow;
function verify(source) {
  const r = check(source);
  assert.ok(r.ok, JSON.stringify(r.issue));
  const replayed = replay(source,clone(r.certificate));
  assert.ok(replayed.ok, JSON.stringify(replayed.issue));
  assert.deepEqual(replayed.rows,r.rows);
  return r;
}
function reject(source,code='presentation') {
  const r = check(source);
  assert.equal(r.ok,false,source);
  assert.equal(r.issue.code,code,JSON.stringify(r.issue));
  return r;
}
function mutate(cert,change,code='certificate') {
  const c = clone(cert);
  change(c);
  const r = replay(c.source,c);
  assert.equal(r.ok,false,String(change));
  assert.equal(r.issue.code,code,JSON.stringify(r.issue));
  return r.issue;
}
function removePair(data,a,b) {
  const i = data.relation.findIndex(([u,v]) => a === u && b === v);
  assert.ok(i >= 0,'missing pair '+a+','+b);
  data.relation.splice(i,1);
}

test('SM93 a query decides either direction and a successful let adds only an alias', () => {
  const r = verify(path+[
    'findArrow(a,a)', 'findArrow(a,b)', 'findArrow(a,c)', 'findArrow(c,a)',
    'let h=findArrow(a,c)', 'prove h : a -> c', 'prove h==compose(g,f)',
    'check identity(h)', 'noArrow(c,a)'
  ].join('\n'));
  assert.deepEqual(outcome(r),[true,true,true,false,true,false]);
  assert.deepEqual(queries(r).slice(0,3).map(q => q.arrowProof.witness),
    ['identity(a)','f','compose(g, f)']);
  assert.equal(r.stats.conditions,4);
  assert.equal(r.stats.witnesses,4);
  assert.equal(r.stats.excluded,2);
  const [before,after] = queries(r).filter(q => !q.arrowProof.found);
  assert.deepEqual(before.arrowProof,after.arrowProof);
  assert.deepEqual(after.arrowProof.variables.map(([name]) => name),['a','b','c','d','f','g']);
  assert.deepEqual(after.arrowProof.model.products,[]);
  assert.deepEqual(after.arrowProof.model.lifts,[]);
  assert.deepEqual(queries(r)[4].givens,[]);
  assert.ok(queries(r)[4].checks.every(c => c.equal));
  const same = verify('let a,b=cells()\nassume a==b\nlet h=findArrow(a,b)\nprove h : a -> b');
  assert.ok(queries(same)[0].arrowProof.found);
  assert.equal(same.stats.conditions,1);
});

test('SM93 false conclusions, invalid endpoints and duplicate aliases fail in place', () => {
  const missing = reject(path+'let h=findArrow(c,a)');
  assert.equal(missing.rows.at(-1).arrowProof.found,false);
  const exists = reject(path+'noArrow(a,c)');
  assert.equal(exists.rows.at(-1).arrowProof.witness,'compose(g, f)');
  reject(path+'noArrow(a,a)');
  reject(path+'prove hasArrow(c,a)');
  reject(path+'prove hasArrow(a,c) by refl(a)','syntax');
  reject(path+'findArrow(a,missing)');
  reject(path+'let a=findArrow(a,c)');
  reject(path+'let h=findArrow(a,c)\nlet h=findArrow(a,c)');
  reject(path+'let h=findArrow(a,c)\nprove h : c -> a','distinct');
  for (const op of ['findArrow','noArrow','let h=findArrow','prove hasArrow']) {
    reject(path+op+'(compose(a,a),b)','unformed');
  }
  reject(path+'findArrow(a)','syntax');
  reject(path+'noArrow(a,b,c)','syntax');
  reject(path+'findArrow(a,c)\nprove a==b','distinct');
});

test('SM93 scope follows the ordered presentation and never exports a local absence', () => {
  const source = [
    'let a,b=cells()', 'noArrow(a,b)', 'let f=arrow(a,b)', 'findArrow(a,b)',
    'theorem Local(a,b) {', 'noArrow(a,b)', 'let h=findArrow(a,a)',
    'show h==identity(a)', '}', 'apply Local(a=a,b=b)', 'findArrow(a,b)'
  ].join('\n');
  const r = verify(source);
  assert.deepEqual(outcome(r),[false,true,false,true,true]);
  assert.deepEqual(queries(r).map(q => q.scope),['','','Local','Local','']);
  assert.equal(queries(r)[2].arrowProof.equations,0);
  assert.equal(r.stats.conditions,2);
  reject(source+'\ncheck h');
  reject('theorem T(x) {\nnoArrow(x,x)\nshow x==x\n}');
  reject('theorem T(x,y) {\nshow hasArrow(x,y)\n}');
  // A pre-existing definition with this name keeps its ordinary term-call spelling.
  const old = verify('def findArrow(a,b) {\nreturn a\n}\nlet a,b=cells()\n'+
    'let h=findArrow(a,b)\nprove h==a\nfindArrow(a,b)');
  assert.deepEqual(outcome(old),[false]);
});

test('SM93.11–13 both factors can move together, through an absent product or another decomposition', () => {
  const r = verify(pair+'let w=findArrow(a,b)\nprove w==compose(g,f,axis=2)\nnoArrow(b,a)');
  assert.deepEqual(outcome(r),[true,false]);
  assert.equal(queries(r)[0].arrowProof.witness,'compose(g, f, axis=2)');
  assert.equal(positive(r.certificate).at(-1)[0],'pair');
  const noG = pair.replace('let g=arrow(y,v)\n','');
  assert.deepEqual(outcome(verify(noG+'noArrow(a,b)')),[false]);
  const chain = [
    'let o=cell()', 'let a=arrow(o,o)', 'let b=arrow(o,o)', 'let c=arrow(o,o)',
    'let f=arrow(a,b)', 'let g=arrow(b,c)', 'let u=compose(a,a)', 'let v=compose(c,c)',
    'let w=findArrow(u,v)', 'prove w : u -> v', 'noArrow(v,u)'
  ].join('\n');
  const shared = verify(chain);
  assert.equal(negative(shared.certificate).model.products.length,2);
  const program = positive(shared.certificate);
  assert.deepEqual(program.map(s => s[0]),['face','face','then','pair']);
  assert.equal(program.at(-1)[1],program.at(-1)[2]);
  const other = [
    'let o=cell()', 'let p=arrow(o,o)', 'let q=arrow(o,o)', 'let r=arrow(o,o)',
    'let h=arrow(p,q)', 'assume compose(p,p)==compose(r,r)',
    'let w=findArrow(compose(r,r),compose(q,q))', 'prove w==compose(h,h,axis=2)'
  ].join('\n');
  verify(other);
  reject(other.replace('assume compose(p,p)==compose(r,r)\n',''));
});

test('SM93.10 a negative table must omit the query and contain every face and transitive consequence', () => {
  const {certificate:cert} = verify(path+'noArrow(c,a)');
  const data = negative(cert);
  const [a,b,c,d] = data.model.names;
  assert.deepEqual(data.relation.map(p => p.join(',')).sort(),
    [[a,b],[b,c],[a,c]].map(p => p.join(',')).sort());
  for (const [x,y] of [[a,b],[b,c],[a,c]]) {
    mutate(cert,q => removePair(negative(q),x,y));
  }
  for (const bad of [[c,a],[a,a],[0,0],[a,b],[-1,a],[a,999],[a,1.5],['0',d],[b],[a,b,c]]) {
    mutate(cert,q => { negative(q).relation.push(bad); });
  }
  mutate(cert,q => { negative(q).model.names[0] = d; });
  mutate(cert,q => { negative(q).model.names.pop(); });
  mutate(cert,q => { negative(q).relation = {}; });
  mutate(cert,q => { delete negative(q).model; });
  mutate(cert,q => { delete negative(q).relation; });
  mutate(cert,q => { q.answers[0].arrow = [['identity',0]]; });
  mutate(cert,q => { q.source = q.source.replace('noArrow(c,a)','findArrow(a,c)'); });
  // Overestimates and a different order of strict pairs are legitimate.
  const larger = clone(cert);
  negative(larger).relation.reverse().push([a,d]);
  assert.ok(replay(larger.source,larger).ok);
  const diagonal = verify('let a,b=cells()\nfindArrow(a,b)').certificate;
  mutate(diagonal,q => { q.source = q.source.replace('a,b)','a,a)'); });
  mutate(diagonal,q => { negative(q).model.names[1] = negative(q).model.names[0]; });
});

test('SM93.10 same-axis closure uses both premises, including the implicit diagonal', () => {
  const fixed = pair.replace('let g=arrow(y,v)\n','').replace('compose(v,u)','compose(y,u)');
  for (const source of [pair+'noArrow(b,a)',fixed+'noArrow(b,a)',axis(2)+'noArrow(v,u)']) {
    const r = verify(source);
    const {left,right} = queries(r)[0].arrowProof;
    // The omitted consequence is the reverse of the excluded direction.
    const err = mutate(r.certificate,q => removePair(negative(q),right,left));
    assert.match(err.message,/同轴/);
    mutate(r.certificate,q => { negative(q).model.products.pop(); });
    mutate(r.certificate,q => { negative(q).model.products[0][0] = 0; });
  }
  const higher = verify(axis(2)+'noArrow(v,u)').certificate;
  mutate(higher,q => {
    const {products} = negative(q).model;
    products.splice(products.findIndex(([k]) => k === 1),1);
  });
  mutate(higher,q => { negative(q).model.lifts.length = 0; });
});

test('SM93.10 replay checks even extra cells and products not named in the question', () => {
  const extra = verify('let a,b=cells()\nnoArrow(a,b)').certificate;
  const table = negative(extra);
  const [a,b] = table.model.names;
  // The extra cell is absent from the name assignment. Its faces are not optional.
  table.model.faces[0] = [b,a];
  assert.match(mutate(extra,() => {}).message,/两面/);
  table.relation.push([b,a]);
  assert.ok(replay(extra.source,extra).ok);

  const source = [
    'let o=cell()', 'let x=arrow(o,o)', 'let y=arrow(o,o)', 'let z=arrow(o,o)',
    'let f=arrow(x,y)', 'assume x==z', 'assume compose(x,x)==compose(z,z)', 'noArrow(y,x)'
  ].join('\n');
  const cert = verify(source).certificate;
  const n = negative(cert);
  const [,x,y] = n.model.names;
  assert.equal(n.model.products.length,1);
  const output = n.model.products[0][3];
  // The two written products coalesce. Supply a valid additional product y*x=y.
  n.model.products.push([1,y,x,y]);
  assert.match(mutate(cert,() => {}).message,/同轴/);
  n.relation.push([output,y]);
  assert.ok(replay(source,cert).ok);
});

test('SM93 positive programs reject wrong faces, circular references, unused steps and missing obligations', () => {
  const {certificate:cert} = verify(path+'findArrow(a,c)');
  const code = positive(cert);
  assert.deepEqual(code.map(s => s[0]),['face','face','then']);
  for (const edit of [
    p => { p.length = 0; },
    p => { p[0] = ['face',999]; },
    p => { p[0] = ['identity',-1]; },
    p => { p[0] = ['face','0']; },
    p => { p[0] = ['then',0,1]; },
    p => { p[1] = ['face',p[0][1]]; },
    p => { p[2] = ['then',0,2]; },
    p => { p[2] = ['then',1,0]; },
    p => { p[2] = ['then',0,1,2]; },
    p => { p[2] = ['reverse',1,0]; },
    p => { p.splice(2,0,['identity',0]); }
  ]) mutate(cert,q => edit(positive(q)));
  for (let i=0; i<cert.answers.length; i++) mutate(cert,q => { q.answers.splice(i,1); });
  mutate(cert,q => { q.answers[1].proof = [['refl',0]]; });
  mutate(cert,q => { q.answers.push(q.answers.at(-1)); });
  mutate(cert,q => { q.source = q.source.replace('a,c)','a,b)'); });
  mutate(cert,q => { q.answers[0] = {proof:[['refl',0]]}; });
  mutate(cert,q => { q.answers[0].found = true; });
  const alias = verify(path+'let h=findArrow(a,c)').certificate;
  mutate(alias,q => { q.answers.pop(); });
  mutate(alias,q => { q.source = q.source.replace('let h=',''); });
  assert.equal(replay(cert.source+'\ncheck a',cert).ok,false);
});

test('SM93.23 products on axis two require axis three and reject mismatched product records', () => {
  const r = verify(axis(2)+'let w=findArrow(u,v)\nprove w==compose(h,h,axis=3)\nprove w : u -> v');
  assert.equal(queries(r)[0].arrowProof.witness,'compose(h, h, axis=3)');
  const cert = r.certificate;
  const last = positive(cert).at(-1);
  assert.equal(last[0],'pair');
  assert.equal(last[1],last[2]);
  const wrongAxis = mutate(cert,q => { positive(q).at(-1)[4] = 1; });
  assert.match(wrongAxis.message,/轴号不同/);
  mutate(cert,q => { positive(q).at(-1)[3] = 999; });
  mutate(cert,q => { positive(q).at(-1)[4] = last[3]; });
  mutate(cert,q => { positive(q).at(-1).splice(3,2,last[4],last[3]); });
  const products = verify(pair+'findArrow(a,b)').certificate;
  mutate(products,q => { positive(q).at(-1).splice(1,2,1,0); });
  mutate(products,q => { positive(q).at(-1).pop(); });
});

test('SM93 prove and show hasArrow check the claim and apply searches again in the caller', () => {
  const call = 'apply Actual(x=a,y=c,f=compose(g,f))';
  const direct = verify(actual+path+'prove hasArrow(a,c)\n'+call);
  assert.deepEqual(queries(direct).map(q => q.kind),['show','prove','apply']);
  assert.deepEqual(queries(direct).map(q => q.arrowProof.witness),['f','compose(g, f)','compose(g, f)']);
  // The argument still supplies the two hypotheses, but another old name already gives the arrow.
  const shortcut = verify(actual+path+'let short=arrow(a,c)\n'+call);
  assert.equal(queries(shortcut).at(-1).arrowProof.witness,'short');
  const cert = shortcut.certificate;
  assert.equal(cert.answers.filter(q => q.arrow).length,2);
  mutate(cert,q => {
    const [first,last] = q.answers.filter(e => e.arrow);
    last.arrow = first.arrow;
  });
  reject(actual+path+'let short=arrow(a,c)\napply Actual(x=a,y=c,f=f)','distinct');
  reject(actual+path+'have p=Actual(x=a,y=b,f=f)','proof');
  reject(actual+path+'prove a==b by Actual(x=a,y=b,f=f)','proof');
});

test('SM93 classifyArrow partitions equal and unequal depths and cannot be used as a theorem', () => {
  const source = classify+'\nlet a=cell()\nprove hasArrow(a,a)';
  const r = verify(source);
  const rows = r.rows.filter(q => q.kind === 'classifyArrow');
  assert.equal(rows.length,3);
  assert.equal(r.stats.classified,3);
  assert.deepEqual(rows.map(q => q.branch.conditions[0]).sort(),['k < h','k = h','k > h']);
  for (const row of rows) {
    const {k,h} = Object.fromEntries(row.branch.example);
    assert.equal(row.arrowProof.found,k === h);
    assert.equal(row.classification,k === h ? 'witness' : 'excluded');
  }
  const inputs = [], expected = [];
  for (const k of [1,2,7]) for (const h of [1,2,7]) {
    const cell = n => 'identity(source(a,'+n+'),'+n+')';
    inputs.push('findArrow('+cell(k)+','+cell(h)+')');
    expected.push(k === h);
  }
  assert.deepEqual(outcome(verify('let a=cell()\n'+inputs.join('\n'))),expected);
  for (const [i,a] of r.certificate.answers.entries()) {
    if (a.arrow || a.noArrow) mutate(r.certificate,q => { q.answers.splice(i,1); });
  }
  reject(source+'\napply F(x=a,k=1,h=1)','family');
  reject(source+'\nhave p=F(x=a,k=1,h=1)','proof');
  reject(classify.replace('\n}','\ncheck x\n}'));
  reject('let a,b=cells()\nclassifyArrow(a,b)');
  reject(classify.replace('classifyArrow','noArrow'));
  reject(classify.replace('varying','along'),'family');
  const along = verify('family Same(x) along(k) {\nclassifyArrow(identity(x,k),identity(x,k))\n}');
  assert.deepEqual(outcome(along),[true]);
});

test('SM93 a local noArrow check does not become a hypothesis on substitution', () => {
  for (const ruler of ['along(k)','varying(k)']) {
    const lines = [
      'family Local(x,y) '+ruler+' {',
      'noArrow(identity(x,k),identity(y,k))',
      'prove hasArrow(x,x)',
      'show hasArrow(identity(x,k),identity(x,k))',
      '}',
      'let a=cell()',
      'apply Local(x=a,y=a,k=7)'
    ];
    const r = verify(lines.join('\n'));
    assert.deepEqual(outcome(r),[false,true,true,true]);
    assert.equal(r.stats.conditions,0);
    const applied = queries(r).at(-1).arrowProof;
    assert.equal(applied.from,'identity(a, 7)');
    assert.equal(applied.to,applied.from);
    assert.equal(applied.witness,'identity(identity(a, 7))');
  }
  const varying = [
    'family Lift(x) varying(k,h) {',
    'let a=identity(source(x,k),k)', 'let b=identity(source(x,h),h)',
    'show hasArrow(a,a)', '}', 'let z=cell()', 'apply Lift(x=z,k=7,h=2)'
  ].join('\n');
  const selected = verify(varying).rows.at(-1);
  assert.deepEqual(selected.cases[0].conditions,['k > h']);
  assert.equal(selected.arrowProof.from,'identity(source(z, 7), 7)');
  reject(varying.replace('hasArrow(a,a)','hasArrow(a,b)'));
});

test('SM93.23 the existence proof may use one axis beyond the materialization bound', () => {
  const k = LIMITS.axis;
  const source = axis(k)+'findArrow(u,v)';
  const r = verify(source);
  const proof = queries(r)[0].arrowProof;
  assert.ok(proof.found);
  assert.equal(proof.witness,null);
  assert.equal(proof.program.at(-1)[1],'compose(h1, h1, axis='+(k+1)+')');
  reject(axis(k)+'let w=findArrow(u,v)','limit');
  const within = verify(axis(k-1)+'let w=findArrow(u,v)');
  assert.equal(queries(within)[0].arrowProof.witness,'compose(h, h, axis='+k+')');
});

test('SM93.24 a shared witness is replayed without expanding its exponentially many leaves', () => {
  const n = 11;
  const lines = ['let o=cell()','let a0=arrow(o,o)','let b0=arrow(o,o)','let h=arrow(a0,b0)'];
  for (let i=1; i<=n; i++) {
    lines.push('let a'+i+',b'+i+'=cells()');
    for (const letter of ['a','b']) {
      const prev = letter+(i-1);
      lines.push('assume '+letter+i+'==compose('+prev+','+prev+')');
    }
  }
  const source = lines.join('\n')+'\n';
  const query = 'findArrow(a'+n+',b'+n+')';
  const r = verify(source+query);
  const proof = queries(r)[0].arrowProof;
  assert.ok(proof.found);
  assert.equal(proof.witness,null);
  const code = positive(r.certificate);
  assert.equal(code.length,n+1);
  for (let i=1; i<=n; i++) assert.deepEqual(code[i].slice(0,3),['pair',i-1,i-1]);
  reject(source+'let w='+query,'limit');
  mutate(r.certificate,c => { positive(c).at(-1)[2]--; });
});

test('SM93 all 64 three-vertex digraphs agree with independent paths and two coordinatewise products', () => {
  const vertices = [0,1,2];
  const edges = vertices.flatMap(i => vertices.filter(j => j !== i).map(j => [i,j]));
  for (let mask=0; mask<64; mask++) {
    const lines = ['let o=cell()', 'let p=identity(o)', ...vertices.map(i => 'let x'+i+'=arrow(p,p)')];
    const adj = vertices.map(() => []);
    for (const [bit,[i,j]] of edges.entries()) if (mask & (1<<bit)) {
      lines.push('let f'+i+j+'=arrow(x'+i+',x'+j+')');
      adj[i].push(j);
    }
    const reach = vertices.map(i => {
      const seen = new Set([i]);
      for (const v of seen) for (const w of adj[v]) seen.add(w);
      return seen;
    });
    const expected = [];
    for (const i of vertices) for (const j of vertices) {
      lines.push('findArrow(x'+i+',x'+j+')');
      expected.push(reach[i].has(j));
      const u = (i+1)%3, v = (j+2)%3;
      for (const k of [1,2]) {
        const cell = (a,b) => 'compose(x'+a+',x'+b+',axis='+k+')';
        lines.push('findArrow('+cell(i,u)+','+cell(j,v)+')');
        expected.push(reach[i].has(j) && reach[u].has(v));
      }
    }
    const r = verify(lines.join('\n'));
    assert.deepEqual(outcome(r),expected,'directed edges mask '+mask);
  }
});

test('SM93 formatting preserves all arrow forms and the final claim', () => {
  const source = classify+'\n'+actual+path+[
    'findArrow(a,c)', 'let h=findArrow(a,c)', 'noArrow(c,a)',
    'apply Actual(x=a,y=c,f=h)', 'prove hasArrow(a,c)'
  ].join('\n');
  const formatted = formatSource(source);
  assert.equal(formatSource(formatted),formatted);
  for (const text of [
    'classifyArrow(identity(source(x, k), k), identity(source(x, h), h))',
    'show hasArrow(x, y)', 'findArrow(a, c)', 'let h = findArrow(a, c)',
    'noArrow(c, a)', 'prove hasArrow(a, c)'
  ]) assert.ok(formatted.includes(text),text);
  const summary = r => queries(r).map(q => [q.kind,q.scope,q.arrowProof.from,q.arrowProof.to,q.arrowProof.found]);
  assert.deepEqual(summary(verify(formatted)),summary(verify(source)));
});

test('SM93 replay works in a fresh process where neither search module can load', () => {
  const cases = [
    path+'let h=findArrow(a,c)\nprove h : a -> c\nnoArrow(c,a)',
    axis(2)+'findArrow(u,v)\nnoArrow(v,u)',
    classify+'\n'+actual+path+'apply Actual(x=a,y=c,f=compose(g,f))'
  ].map(s => verify(s).certificate);
  const corrupted = clone(cases[0]);
  negative(corrupted).relation.length = 0;
  const entry = new URL('../src/shiros/apps/web/shirlean/elaborate.mjs',import.meta.url).href;
  const hook = [
    'export async function resolve(name, context, next) {',
    '  const result = await next(name,context);',
    '  const file = new URL(result.url).pathname.split("/").at(-1);',
    '  if (file === "search.mjs" || file === "arrow-search.mjs") throw Error("search disabled");',
    '  return result;',
    '}'
  ].join('\n');
  const script = [
    'import assert from "node:assert/strict";',
    'import {readFileSync} from "node:fs";',
    'import {register} from "node:module";',
    'const {entry,hook,cases,corrupted} = JSON.parse(readFileSync(0,"utf8"));',
    'register("data:text/javascript,"+encodeURIComponent(hook),import.meta.url);',
    'for (const name of ["search.mjs","arrow-search.mjs"])',
    '  await assert.rejects(import(new URL(name,entry)),/search disabled/);',
    'const {replay} = await import(entry);',
    'for (const c of cases) assert.ok(replay(c.source,c).ok);',
    'assert.equal(replay(corrupted.source,corrupted).issue.code,"certificate");'
  ].join('\n');
  const child = spawnSync(process.execPath,['--input-type=module','-e',script],{
    input:JSON.stringify({entry,hook,cases,corrupted}),encoding:'utf8',windowsHide:true,timeout:15000
  });
  assert.ifError(child.error);
  assert.equal(child.status,0,child.stderr);
});

test('SM93 search and replay limits never supply a partial negative answer', () => {
  // A chain gives over 100000 forward pairs, but the requested direction is backward.
  const n = 448;
  const chain = [
    'let '+Array.from({length:n},(_,i) => 'q'+i).join(',')+'=cells()',
    ...Array.from({length:n-1},(_,i) => 'let f'+i+'=arrow(q'+i+',q'+(i+1)+')'),
    'noArrow(q'+(n-1)+',q0)'
  ].join('\n');
  const tooManyPairs = reject(chain,'limit');
  assert.match(tooManyPairs.issue.message,/可达关系/);
  assert.equal(queries(tooManyPairs).length,0);
  assert.ok(!tooManyPairs.certificate);

  // 501 distinct multiplication records in one group need more than 250000 ordered tests.
  const group = ['let a,b,o=cells()', ...Array.from({length:23},(_,i) => 'let q'+i+'=arrow(o,o)')];
  for (let i=0; i<501; i++) {
    const y = 'q'+(i%23), x = 'q'+Math.floor(i/23);
    group.push('assume compose('+y+','+x+')=='+y);
  }
  const tooManyProducts = reject(group.concat('noArrow(a,b)').join('\n'),'limit');
  assert.match(tooManyProducts.issue.message,/同轴/);
  assert.equal(queries(tooManyProducts).length,0);
  assert.ok(!tooManyProducts.certificate);

  const over = Array(LIMITS.instructions+1).fill(null);
  const yes = verify('let a=cell()\nfindArrow(a,a)').certificate;
  const no = verify('let a,b=cells()\nnoArrow(a,b)').certificate;
  mutate(yes,c => { c.answers[0].arrow = over; },'limit');
  mutate(no,c => { negative(c).relation = over; },'limit');
});
