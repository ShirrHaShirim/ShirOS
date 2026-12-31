import test from 'node:test';
import assert from 'node:assert/strict';
import {check, replay, formatSource, LIMITS} from '../src/shiros/apps/web/shirlean/index.mjs';

const join = [
  'family FaceOfJoin(x) varying(k, r, d) {',
  '  let a = identity(x, k)',
  '  classify(source(compose(a,a,axis=r), d), source(a,d))',
  '}'
].join('\n');
const tail = '\nlet outer=cell()\nprove outer==outer';
const collapse = [
  'family Collapse(x) varying(k,r,d) {',
  'let a=identity(x,k)',
  'let b=identity(x,r)',
  'let c=identity(x,d)',
  'show source(a,k)==target(c,d)',
  '}'
].join('\n');
const shallow = [
  'family Shallow(x,y) varying(k,r,d) {',
  'assume source(y,k+r)==target(x,k+r)',
  'let z=compose(y,x,axis=k+r)',
  'let m=source(y,d)',
  'let n=source(y,k)',
  'show source(z,r)==compose(source(y,r),source(x,r),axis=k)',
  '}'
].join('\n');

function verify(source) {
  const r = check(source);
  assert.ok(r.ok, JSON.stringify(r.issue));
  const replayed = replay(source, JSON.parse(JSON.stringify(r.certificate)));
  assert.ok(replayed.ok, JSON.stringify(replayed.issue));
  assert.deepEqual(replayed.rows, r.rows);
  return r;
}
function reject(source, code) {
  const r = check(source);
  assert.equal(r.ok, false, source);
  assert.equal(r.issue.code, code, JSON.stringify(r.issue));
  return r;
}
function forgery(source, certificate, edit) {
  const copy = structuredClone(certificate);
  edit(copy);
  const result = replay(source, copy);
  assert.equal(result.ok, false, String(edit));
  assert.equal(result.issue.code, 'certificate', JSON.stringify(result.issue));
}
const select = (result, kind) => result.rows.filter(row => row.kind === kind);
const representative = branch => Object.fromEntries(branch.example.map(([x,n]) => [x,Number(n)]));
const sign = (a,b) => a < b ? '<' : a > b ? '>' : '=';
const order = ({k,r,d}) => ['k '+sign(k,r)+' r','k '+sign(k,d)+' d','r '+sign(r,d)+' d'];
const key = p => order(p).join(',');
const outcome = ({k,r,d}) => r > k ? 'unformed' : d < r ? 'separate' : 'equal';
function* triples(values) {
  for (const k of values) for (const r of values) for (const d of values) yield {k,r,d};
}
function ground({k,r,d}) {
  const s = 'let x=cell()\nlet a=identity(x,'+k+')\n'+
    'compare(source(compose(a,a,axis='+r+'),'+d+'),source(a,'+d+'))';
  const result = check(s);
  if (!result.ok) {
    assert.equal(result.issue.code, 'unformed', s);
    return 'unformed';
  }
  return {proved:'equal',separated:'separate'}[result.rows.at(-1).state];
}

test('SM92 FaceOfJoin covers exactly all 13 orders, including ties and failed seams', () => {
  const r = verify(join);
  const rows = select(r,'classify');
  assert.equal(rows.length, 13);
  assert.equal(r.stats.classified, 13);
  assert.equal(r.stats.sweeps, 1);
  const byOrder = new Map();
  const evidence = {equal:[true,true],separate:[true,false],unformed:[false]};
  for (const [i,row] of rows.entries()) {
    const p = representative(row.branch);
    assert.equal(row.branch.index, i+1);
    assert.equal(row.branch.total, 13);
    assert.deepEqual(Object.keys(p).sort(), ['d','k','r']);
    assert.ok(Object.values(p).every(v => Number.isSafeInteger(v) && v > 0));
    assert.deepEqual(row.branch.conditions, order(p));
    assert.equal(row.classification, outcome(p));
    assert.deepEqual(row.checks.map(c => c.equal), evidence[row.classification]);
    assert.equal(ground(p), row.classification);
    byOrder.set(key(p), row);
  }
  assert.equal(byOrder.size, 13);
  assert.deepEqual(['equal','unformed','separate'].map(c =>
    rows.filter(x => x.classification === c).length), [6,5,2]);
  const seen = new Set();
  // Three distinct values suffice for all weak orders. The gaps need not be one.
  for (const p of triples([1,2,3,7])) {
    const row = byOrder.get(key(p));
    assert.ok(row, JSON.stringify(p));
    assert.equal(row.classification, outcome(p));
    assert.equal(ground(p), row.classification, JSON.stringify(p));
    seen.add(row.branch.index);
  }
  assert.equal(seen.size, 13);
});

test('SM92 replay requires the failed guards, separation models and the whole tail', () => {
  const source = join+tail;
  const r = verify(source);
  assert.deepEqual(r.rows.slice(-2).map(q => q.kind), ['cell','prove']);
  const cert = r.certificate;
  const judgments = r.rows.flatMap(row => row.checks.map(c => [row.classification,c.equal]));
  assert.equal(judgments.length, cert.answers.length);
  for (const [i,[kind,equal]] of judgments.entries()) {
    const answer = cert.answers[i];
    if (equal) {
      assert.ok(answer.proof.length > 0);
    } else {
      assert.ok(answer.model);
      assert.ok(kind === 'unformed' || kind === 'separate');
      forgery(source,cert,c => { c.answers.splice(i,1); });
      forgery(source,cert,c => { c.answers[i].model.names = []; });
    }
  }
  const failed = judgments.findIndex(([kind]) => kind === 'unformed');
  assert.ok(failed > 0);
  forgery(source,cert,c => { c.answers.length = failed; });
  forgery(source,cert,c => { c.answers[failed] = {proof:[['refl',0]]}; });
  forgery(source,cert,c => { c.answers[0].proof.pop(); });
  forgery(source,cert,c => { c.answers.pop(); });
  forgery(source,cert,c => { c.answers.push(c.answers[0]); });
  forgery(source,cert,c => { c.cases = []; });
  forgery(source,cert,c => { c.source = join; });
  forgery(join,cert,c => { c.source = join; });
  const falseTail = source.replace('outer==outer','outer==identity(outer)');
  reject(falseTail,'distinct');
  forgery(falseTail,cert,c => { c.source = falseTail; });
  reject(source+'\nlet orphan=','syntax');
  reject(join.slice(0,-1),'syntax');
  reject(join+'\n'+join,'presentation');
});

test('SM92 local aliases preserve all branches and do not escape the family', () => {
  const alias = join.replace('let a = identity(x, k)',
    '记 raised=identity(x,times=k)\nlet b=raised\nlet a=b');
  const summary = s => select(verify(s),'classify').map(row =>
    [row.branch.conditions,row.classification,row.checks.map(c => c.equal)]);
  assert.deepEqual(summary(alias), summary(join));
  reject(alias+'\ncheck a','presentation');
  reject(alias.replace('let b=raised','let b=a'),'family');
  reject(alias.replace('let a=b','let raised=b'),'family');
  reject(join.replace('let a','let k'),'family');
  reject(join.replace('let a','let x'),'family');
  reject(join.replace('k, r, d','k, k, d'),'family');
  reject(join.replace('k, r, d','k, r, d, x'),'family');
  reject(join.replace('source(a,d)','source(unknown,d)'),'family');
  reject(join.replace('source(a,d)','source(x,d)'),'family');
  const offset = [
    'family Anchor(high,low) varying(k,r) {',
    'assume source(high,k)==low',
    'let a=low',
    'let b=identity(a,k)',
    'classify(source(b,r),source(high,r))',
    '}'
  ].join('\n');
  const rows = select(verify(offset),'classify');
  assert.equal(rows.length,3);
  for (const row of rows) {
    const {k,r} = representative(row.branch);
    assert.equal(row.classification, r >= k ? 'equal' : 'separate');
  }
  reject(offset.replace('let a=low','assume source(high,r)==low\nlet a=low'),'family');
});

test('SM92 varying handles incompatible ruler orders, integer parity and zero spans', () => {
  reject(join.replace('varying','along'),'family');
  reject(collapse.replace('varying','along'),'family');
  const parity = [
    'family Parity(x) varying(k,r) {',
    'let z=identity(source(x,r+r+1),r+r+1)',
    'let c=source(z,k+k)',
    'classify(identity(c,k+k),z)',
    '}'
  ].join('\n');
  const rows = select(verify(parity),'classify');
  assert.equal(rows.length,2);
  assert.deepEqual(rows.map(row => row.branch.conditions[0]).sort(), ['2*r+1 < 2*k','2*r+1 > 2*k']);
  for (const row of rows) {
    const {k,r} = representative(row.branch);
    assert.equal(row.classification, 2*k < 2*r+1 ? 'equal' : 'separate');
  }
  for (const body of [
    'classify(identity(x,k+r),identity(x,r+k))',
    'classify(compose(x,x,axis=0),x)',
    'classify(source(identity(x,0),0),x)',
    'classify(x,x)'
  ]) {
    const result = verify('family Unit(x) varying(k,r) {\n'+body+'\n}');
    const cases = select(result,'classify');
    assert.deepEqual(cases.map(q => q.classification),['equal']);
    assert.deepEqual(cases[0].branch.conditions,[]);
  }
});

test('SM92 a classification is terminal, is not a theorem, and catches only its own failed seam', () => {
  const args = 'FaceOfJoin(x=h,k=1,r=1,d=1)';
  const context = join+'\nlet h=cell()\n';
  reject(context+'apply '+args,'family');
  reject(context+'have p='+args,'proof');
  reject(context+'prove h==h by '+args,'proof');
  reject('let h=cell()\nclassify(h,h)','presentation');
  reject('family Bad(x) varying(k) {\nclassify x != x\n}','syntax');
  reject(join.replace('\n}','\ncheck x\n}'),'presentation');
  reject(join.replace('  classify','  let z=compose(a,a,axis=r)\n  classify'),'unformed');
  reject(join.replace('  classify','  prove x==x by refl(x)\n  classify'),'family');
  reject('family Bad(x) varying(k) {\nclassify(compose(x,x,axis=k),missing)\n}','family');
  const badShow = 'family Bad(x) varying(k,r) {\nlet a=identity(x,k)\nshow formed(compose(a,a,axis=r))\n}';
  const failure = reject(badShow,'unformed');
  assert.ok(select(failure,'show').some(q => q.state === 'proved'));
  const badPremise = 'family Bad(x) varying(k,r) {\nassume source(x,k)==target(x,k)\nshow source(x,r)==target(x,r)\n}';
  const proof = reject(badPremise,'distinct');
  assert.ok(select(proof,'show').some(q => q.state === 'proved'));
  const {k,r} = representative(proof.rows.at(-1).branch);
  assert.ok(k > r);
});

test('SM92 apply, have and explicit proof calls select each order at the actual distances', () => {
  const points = new Map();
  for (const p of triples([2,5,9])) points.set(key(p),p);
  assert.equal(points.size,13);
  const calls = [collapse,'let h=cell()'];
  for (const [i,{k,r,d}] of [...points.values()].entries()) {
    const args = 'Collapse(d='+d+',x=h,k='+k+',r='+r+')';
    const goal = 'source(identity(h,'+k+'),'+k+')==target(identity(h,'+d+'),'+d+')';
    calls.push('apply '+args,'have p'+i+'='+args,'prove '+goal+' by p'+i,'prove '+goal+' by '+args);
  }
  const result = verify(calls.join('\n'));
  const shows = select(result,'show');
  assert.equal(shows.length,13);
  const ids = new Map(shows.map(row => [key(representative(row.branch)),row.branch.index]));
  const body = result.rows.slice(-4*points.size);
  for (const [i,p] of [...points.values()].entries()) {
    const [apply,have,byName,byCall] = body.slice(4*i,4*i+4);
    assert.deepEqual([apply.kind,have.kind,byName.kind,byCall.kind],['apply','have','prove','prove']);
    for (const row of [apply,have,byCall]) {
      assert.equal(row.cases.length,1);
      assert.equal(row.cases[0].index,ids.get(key(p)));
      assert.deepEqual(row.cases[0].conditions,order(p));
    }
    assert.equal(apply.note,byName.note);
    assert.equal(apply.note,byCall.note);
  }
});

test('SM92 substitutions discharge the actual seam and cannot prove another equality', () => {
  const context = shallow+'\nlet u,v=cells()\nassume source(v,5)==target(u,5)\n';
  const args = 'Shallow(y=v,x=u,k=2,r=3,d=1)';
  const goal = 'source(compose(v,u,axis=5),3)==compose(source(v,3),source(u,3),axis=2)';
  const commands = ['apply '+args,'have j='+args,'prove '+goal+' by j','prove '+goal+' by '+args];
  const result = verify(context+commands.join('\n'));
  assert.equal(select(result,'show').length,19);
  assert.equal(select(result,'apply')[0].cases[0].index,select(result,'have')[0].cases[0].index);
  const wrong = context.replaceAll(',5)',',6)');
  for (const command of [commands[0],commands[1],commands[3]]) {
    reject(wrong+command, command === commands[3] ? 'unformed' : 'distinct');
  }
  reject(context+'have j='+args+'\nprove u==u by j','proof');
  reject(context+'prove u==u by '+args,'proof');
  reject(context+'apply '+args.replace('r=3','r=2'),'distinct');
  const reverse = [
    'family Flip(x,y) varying(k,r,d) {',
    'assume source(y,k)==target(x,k)',
    'assume target(y,k)==source(x,k)',
    'let v=source(x,r)',
    'let w=source(x,d)',
    'show reverse(y,x,axis=k)',
    '}',
    'let a,b=cells()',
    'assume source(b,3)==target(a,3)',
    'assume target(b,3)==source(a,3)',''
  ].join('\n');
  const flip = 'Flip(x=a,y=b,k=3,r=2,d=4)';
  verify(reverse+'apply '+flip);
  reject(reverse+'have p='+flip,'proof');
  reject(reverse.replace('assume target(b,3)==source(a,3)\n','')+'apply '+flip,'distinct');
});

test('SM92 substitution parameters are positive, complete and bounded after expansion', () => {
  const call = args => collapse+'\nlet h=cell()\napply Collapse('+args+')';
  for (const args of [
    'x=h,k=0,r=1,d=1', 'x=h,k=h,r=1,d=1', 'x=h,k=1,r=1',
    'x=h,k=1,k=2,r=1,d=1', 'x=1,k=1,r=1,d=1'
  ]) reject(call(args),'family');
  for (const args of [
    'k=1,r=1,d=1', 'x=h,x=h,k=1,r=1,d=1', 'x=h,k=1,r=1,d=1,m=5'
  ]) reject(call(args),'presentation');
  verify(call('x=h,k='+LIMITS.axis+',r=1,d=1'));
  reject(call('x=h,k='+(LIMITS.axis+1)+',r=1,d=1'),'limit');
  const double = k => [
    'family Double(x) varying(k) {',
    'show source(identity(x,k+k),k+k)==x',
    '}',
    'let h=cell()',
    'apply Double(x=h,k='+k+')'
  ].join('\n');
  const half = Math.floor(LIMITS.axis/2);
  verify(double(half));
  reject(double(half+1),'limit');
});

test('SM92 independent limits on axes, marks, differences, carry states, orders and expanded rows', () => {
  const box = (axes,spans) => [
    'family Box(x) varying('+axes+') {',
    ...spans.map(span => 'check identity(x,'+span+')'),
    'show x==x','}'
  ].join('\n');
  const span = (name,n) => Array(n).fill(name).join('+');
  const many = (name,n) => Array.from({length:n},(_,i) => span(name,i+1));
  const capped = (source,n) => {
    const r = reject(source,'limit');
    assert.match(r.issue.message, new RegExp('\\b'+n+'\\b'));
    assert.ok(!r.certificate);
  };
  capped(box('a,b,c,d,e,f,g',['a']),6);
  capped(box('k',Array.from({length:48},(_,i) => String(i+1))),48);
  capped(box('k,r',[...many('k',11),...many('r',10)]),100);
  capped(box('k,r',[span('k',128),span('k',64),span('r',128)]),16000);
  capped(box('k,r,d,u,v',['k','r','d','u','v']),96);
  // 75 orders times 41 lines fit once. Two successive declarations exceed the shared cap.
  const one = box('k,r,d,u',['k','r','d','u',...Array(34).fill('k')]);
  const first = check(one);
  assert.equal(first.ok,true);
  assert.equal(select(first,'show').length,75);
  capped(one+'\n'+one.replace('Box','BoxNext'),6000);
});

test('SM92 formatting preserves two successive families, multiline classification and the caller', () => {
  const args = 'Collapse(d=12,x=h,k=7,r=9)';
  const source = [
    join.replace('classify(', 'classify(\n').replace('d), source(a,d))','d),\n source(a,d)\n )'),
    collapse,'let h=cell()','apply '+args,'have p='+args,
    'prove source(identity(h,7),7)==target(identity(h,12),12) by p'
  ].join('\r\n');
  const formatted = formatSource(source);
  assert.equal(formatSource(formatted),formatted);
  assert.match(formatted,/family FaceOfJoin\(x\) varying\(k, r, d\)/);
  assert.match(formatted,/classify\(source\(compose\(a, a, axis=r\), d\), source\(a, d\)\)/);
  const before = verify(source), after = verify(formatted);
  const summary = r => r.rows.map(q =>
    [q.kind,q.state,q.branch?.conditions,q.classification,q.cases?.map(c => c.index)]);
  assert.deepEqual(summary(after),summary(before));
  assert.equal(after.stats.sweeps,2);
  assert.equal(select(after,'classify').length,13);
  assert.equal(select(after,'show').length,13);
  assert.deepEqual(after.rows.slice(-4).map(q => q.kind),['cell','apply','have','prove']);
});

test('SM92 universal quantification reaches a counterexample beyond the concrete axis limit', () => {
  const n = LIMITS.axis;
  const family = claim => [
    'family Far(x) varying(k) {',
    'let a=identity(source(x,'+n+'),'+n+')',
    claim,
    '}'
  ].join('\n');
  const rows = select(verify(family('classify(identity(source(a,k),k),a)')),'classify');
  assert.equal(rows.length,3);
  assert.deepEqual(rows.map(row => sign(representative(row.branch).k,n)).sort(),['<','=','>']);
  for (const row of rows) {
    assert.equal(row.classification, representative(row.branch).k > n ? 'separate' : 'equal');
  }
  // All admissible concrete calls would pass. A family with show still has to fail.
  const r = reject(family('show identity(source(a,k),k)==a'),'distinct');
  assert.ok(representative(r.rows.at(-1).branch).k > n);
});
