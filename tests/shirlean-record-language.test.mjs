import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

const lib = new URL(import.meta.url.includes('/studio-tests/')
  ? '../src/shiros/apps/web/shirlean/' : '../src/shiros/apps/web/shirlean/', import.meta.url);
const {check,formatSource} = await import(new URL('index.mjs',lib));
const {replay} = await import(new URL('replay.mjs',lib));
const {isRecordSource,parseRecordSource,formatRecordSource} = await import(new URL('record-source.mjs',lib));
const {replayElimination} = await import(new URL('record-replay.mjs',lib));

const copy=x=>JSON.parse(JSON.stringify(x));
function change(x,mutate){const q=structuredClone(x);mutate(q);return q}
function reject(result,status='invalid'){
  assert.equal(result.ok,false);
  assert.equal(result.status,status,JSON.stringify(result.issue));
  assert.equal(result.judgment,'eliminate');
  assert.ok(result.issue.line>=1 && result.issue.column>=1);
  assert.ok(result.issue.message);
  for(const key of ['certificate','claim','summary'])assert.equal(Object.hasOwn(result,key),false);
}
function verify(source){
  assert.equal(isRecordSource(source),true);
  const parsed=parseRecordSource(source);
  const result=check(source);
  assert.equal(result.status,'proved',JSON.stringify(result.issue));
  assert.equal(result.mode,'check');
  assert.equal(result.judgment,'eliminate');
  const c=result.certificate;
  assert.equal(c.format,'shirlean/1');
  assert.equal(c.source,source);
  assert.equal(c.answers.length,1);
  assert.equal(c.answers[0].kind,'eliminate');
  assert.equal(c.answers[0].source,source);
  const inner=c.answers[0].proof;
  assert.deepEqual(inner.problem,parsed.problem);
  assert.equal(replayElimination(parsed.problem,copy(inner)).status,'proved');
  assert.equal(result.stats.steps,parsed.problem.lines.length);
  assert.equal(result.stats.conditions,parsed.problem.assumptions.length);
  assert.deepEqual(result.record.goal,parsed.problem.goal);
  assert.deepEqual(result.record.levels,inner.admissions.map(x=>x.level));
  assert.equal(result.record.dimension,inner.grading?.goal??null);
  assert.equal(result.rows.at(-1).line,parsed.line);
  assert.equal(result.rows.at(-1).raw,parsed.raw);
  const detached=copy(c);
  const replayed=replay(source,detached);
  assert.equal(replayed.status,'proved',JSON.stringify(replayed.issue));
  assert.equal(replayed.mode,'replay');
  for(const field of ['claim','summary','stats','record','basis','rows','certificate'])
    assert.deepEqual(replayed[field],result[field],field);
  assert.deepEqual(detached,c);
  const formatted=formatSource(source);
  assert.equal(formatted,formatRecordSource(source));
  assert.equal(formatSource(formatted),formatted);
  assert.deepEqual(parseRecordSource(formatted).problem,parsed.problem);
  return result;
}

const bridge=`# Two symbols, one actual condition.
eliminate graded to 1
name a: 1, b: 1
assume a == b
comparison D(p: 1) {
    endpoints p -> p
    strict basic
}
comparison H(x: 1) {
    endpoints D(x) -> identity(x)
    strict {
        have eq = refl(identity(x))
    }
    admit {
        have X = name(x)
        have L = apply(D, [X], [], X, X)
        have R = identity(X)
        have f = edge(s, L)
        have g = edge(t, L)
        have h = unit(s, X)
        have i = unit(t, X)
        have rh = sym(h)
        have ri = sym(i)
        have ps = trans(f, rh)
        have pt = trans(g, ri)
        return L, R, ps, pt
    }
}
have A = name(a)
have B = name(b)
have ab = base(a, b)
have L = apply(D, [A], [], A, A)
have R = apply(D, [B], [], B, B)
have ia = identity(A)
have ib = identity(B)
have U = apply(H, [A], [], L, ia)
have V = apply(H, [B], [], R, ib)
have eq = cong(U, V, [ab])
have su = source(U)
have sv = source(V)
have cmp = cong(su, sv, [eq])
have l = edge(s, U)
have r = edge(s, V)
have rev = sym(l)
have step = trans(rev, cmp)
have result = trans(step, r)
show D(a) == D(
    b)`;

const joins=`eliminate graded to 0
name a: 2, b: 2
assume source(b, times=2) == t(a, 2)
comparison Same(x: 0, y: 0) {
    require x == y
    endpoints identity(x) -> identity(y)
    strict basic
}
have A = name(a)
have B = name(b)
have q = base(s(b,2), t(a,2))
have z = compose(B, A, q, axis=2)
have first = boundary(s, z, 1)
have last = boundary(t, z, times=2)
show t(compose(b,a,axis=2),2) == t(b,2)`;

test('the native language preserves separate scopes and a non-reflexive target',()=>{
  const p=parseRecordSource(bridge);
  assert.deepEqual(p.refs.names,['a','b']);
  assert.deepEqual(p.refs.symbols,['D','H']);
  assert.deepEqual(p.problem.symbols[1].u,['K',0,[0]]);
  assert.deepEqual(p.problem.symbols[1].admit.lines[0],['name','p0']);
  assert.deepEqual(p.problem.symbols[1].admit.refs,[1,2,9,10]);
  assert.deepEqual(p.problem.lines[9],['cong',7,8,[2]]);
  assert.equal(p.locations.goal.last,p.line+1);
  assert.equal(p.first,2);
  for(const text of [bridge,bridge.replaceAll('\n','\r\n'),formatRecordSource(bridge)]){
    const r=verify(text);
    assert.deepEqual(r.record.levels,[1,2]);
    assert.equal(r.record.dimension,2);
    assert.equal(r.record.target,1);
    assert.equal(r.stats.conditions,1);
    assert.equal(r.basis[0].conditions.length,1);
    assert.equal(r.stats.retained,2);
    assert.equal(r.stats.strictSteps,1);
    assert.equal(r.stats.admissionSteps,11);
    assert.match(r.summary,/1 条.*条件/);
    assert.deepEqual(r.record.goal,['eq',['K',0,['a']],['K',0,['b']]]);
  }
});

test('the parser preserves positional requirements, applications and repeated faces',()=>{
  const r=verify(joins);
  assert.equal(r.record.dimension,0);
  assert.equal(r.stats.conditions,1);
  assert.equal(r.basis[0].conditions.length,1);
  assert.deepEqual(r.certificate.answers[0].proof.problem.symbols[0].conditions,[[0,1]]);
  assert.deepEqual(r.certificate.answers[0].proof.grading.rows,[2,2,0,2,1,0]);
  reject(check(joins.replace('axis=2)','axis=1)')));
  reject(check(joins.replace('t(a,2)','s(a,2)')));
  reject(check(joins.replace('a: 2','a: 1')));
  reject(check(joins.replace('identity(x) -> identity(y)','x -> y')));
  reject(check(joins.replace('require x == y','require s(t(x)) == y')));
  reject(check(joins.replace('times=2','times=129')),'limit');
});

test('empty presentations, old source and strict proofs use distinct dispatch paths',()=>{
  for(const mode of ['bottomless','graded']){
    const r=verify('// empty\neliminate '+mode+'\nshow ok');
    assert.equal(r.stats.steps,0);
    assert.equal(r.record.dimension,null);
    assert.deepEqual(r.record.goal,['ok']);
  }
  const strict=`eliminate bottomless
name a
comparison Left(x) {
    endpoints compose(I(t(x)), x) -> x
    strict {
        have proof = leftUnit(x, axis=1)
    }
}
have A = name(a)
have T = t(A)
have IT = identity(T)
have q = unit(s, T)
have y = compose(IT, A, q)
have k = apply(Left, [A], [], y, A)
have edgeT = edge(t, k)
have rev = sym(edgeT)
have old = trans(rev, edgeT)
show a == a`;
  assert.equal(verify(strict).record.dimension,null);
  reject(check(strict.replace('leftUnit(x, axis=1)','rightUnit(x)')));
  reject(check(strict.replace('have A = name(a)','have A = name(a)\nhave leak = base(compose(I(t(a)), a), a)')));
  const old='let a = cell()\nprove source(identity(a)) == a';
  const result=check(old);
  assert.equal(result.ok,true);
  assert.equal(isRecordSource(old+'\neliminate graded'),false);
  assert.equal(isRecordSource('# eliminate graded\n'+old),false);
  assert.equal(isRecordSource('eliminateX graded'),false);
  assert.equal(replay(old,copy(result.certificate)).ok,true);
});

test('invalid scope, duplicate labels, wrong admissions, wrong premises and target levels fail',()=>{
  for(const [before,after] of [
    ['name a: 1, b: 1','name a: 1, a: 1'],['name a: 1','name a: 0'],
    ['D(x) -> identity(x)','H(x) -> identity(x)'],
    ['have X = name(x)','have X = name(a)'],
    ['have X = name(x)','have X = name(p0)'],
    ['return L, R, ps, pt','return L, R, pt, ps'],
    ['return L, R, ps, pt','return R, L, ps, pt'],
    ['have B = name(b)','have A = name(b)'],['have L = apply(D, [A]','have L = apply(D, [L]'],
    ['cong(U, V, [ab])','cong(V, U, [ab])'],['cong(U, V, [ab])','cong(U, V, [])'],
    ['apply(H, [B], [], R, ib)','apply(H, [B], [], L, ib)'],
    ['base(a, b)','base(D(a), D(b))'],['source(U)','source(V)'],
    ['trans(step, r)','trans(step, l)'],['graded to 1','graded to 0'],
    ['show D(a)','show D(b)'],['name a: 1','name a: 01'],['name a: 1','name a: 1\u0000']
  ]){
    const src=bridge.replace(before,after);
    assert.notEqual(src,bridge);
    reject(check(src));
  }
  const malformed=bridge.replace('have B = name(b)','have A = name(b)');
  const where=malformed.split('\n').findIndex(x=>x==='have A = name(b)')+1;
  assert.equal(check(malformed).issue.line,where);
  reject(check(bridge+'\nshow ok'));
});

test('outer source and inner ordered problem are separately bound at replay',()=>{
  const c=verify(bridge).certificate;
  reject(replay(bridge+'\n',c));
  for(const mutate of [
    x=>x.source+=' ',x=>x.answers[0].source+=' ',x=>x.answers[0].kind='check',
    x=>x.answers.push(x.answers[0]),x=>x.answers.pop(),x=>x.verified=true,
    x=>x.answers[0].proof.grading.names[0]++,x=>x.answers[0].proof.problem.target=2,
    x=>x.answers[0].proof.relative.actions.pop(),x=>x.answers[0].proof.admissions[0].weak.answers=[],
    x=>x.answers[0].proof.admissions[1].trace.pop(),x=>x.answers[0].proof.sourceCheck.answers=[]
  ])reject(replay(bridge,change(c,mutate)));
  const modified=bridge.replace('graded to 1','graded to 2');
  reject(replay(modified,change(c,x=>{x.source=modified;x.answers[0].source=modified})));
  let accessed=false;
  const accessor=change(c,x=>Object.defineProperty(x.answers[0],'proof',{enumerable:true,get(){accessed=true;return c.answers[0].proof}}));
  reject(replay(bridge,accessor));
  assert.equal(accessed,false);
});

test('native replay is independent of the proof generators and searchers',()=>{
  const c=verify(bridge).certificate;
  const code=[
    "import {registerHooks} from 'node:module';",
    "import {readFileSync} from 'node:fs';",
    "registerHooks({load(url,ctx,next){",
    "  if(['index.mjs','ground-check.mjs','program-check.mjs','record-index.mjs','record-check.mjs','search.mjs','arrow-search.mjs','tree-search.mjs','corule-build.mjs','tree-transform.mjs'].some(f=>url.endsWith('/'+f)))throw Error(url);",
    "  return next(url,ctx);",
    "}});",
    "const {replay}=await import("+JSON.stringify(new URL('replay.mjs',lib).href)+");",
    "const [source,c]=JSON.parse(readFileSync(0,'utf8'));",
    "if(!replay(source,c).ok)throw Error('valid record proof rejected');",
    "c.answers[0].proof.admissions[1].strict.answers=[];",
    "if(replay(source,c).ok)throw Error('missing strict proof accepted');"
  ].join('\n');
  const child=spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',input:JSON.stringify([bridge,c])});
  assert.equal(child.status,0,child.stderr);
});


test('native strict blocks verify associativity, lifting, interchange and composition of proofs',()=>{
  const source=`eliminate graded
comparison Assoc(z: 1, y: 1, x: 1) {
    require s(z) == t(y)
    require s(y) == t(x)
    endpoints compose(compose(z, y), x) -> compose(z, compose(y, x))
    strict {
        have step = assoc(z, y, x)
    }
}
comparison Lift(y: 1, x: 1) {
    require s(y) == t(x)
    endpoints identity(compose(y, x)) -> compose(I(y), I(x), axis=2)
    strict {
        have step = lift(y, x)
    }
}
comparison Square(w: 2, z: 2, y: 2, x: 2) {
    require s(w) == t(z)
    require s(y) == t(x)
    require s(w, 2) == t(y, 2)
    endpoints compose(compose(w, z), compose(y, x), axis=2) -> compose(compose(w, y, axis=2), compose(z, x, axis=2))
    strict {
        have step = interchange(w, z, y, x, 1, 2)
    }
}
comparison Units(y: 1, x: 1) {
    require s(y) == t(x)
    endpoints compose(compose(I(t(y)), y), compose(x, I(s(x)))) -> compose(y, x)
    strict {
        have l = leftUnit(y)
        have r = rightUnit(x)
        have step = mapCompose(l, r)
    }
}
show ok`;
  const r=verify(source);
  assert.deepEqual(r.record.levels,[1,1,1,1]);
  assert.equal(r.stats.conditions,0);
  assert.equal(r.basis[0].conditions.length,0);
  assert.equal(r.stats.strictSteps,6);
  reject(check(source.replace('mapCompose(l, r)','mapCompose(r, l)')));
  reject(check(source.replace('interchange(w, z, y, x, 1, 2)','interchange(w, z, y, x, 2, 1)')));
  reject(check(source.replace('require s(w, 2) == t(y, 2)','')));
  reject(check(source.replace('assoc(z, y, x)','assoc(x, y, z)')));
  reject(check(source.replace('lift(y, x)','lift(y, x, axis=2)')));
});


test('conditions and actuals are ordered even when the operands are congruent',()=>{
  const source=`eliminate graded to 1
name a: 1, b: 1
assume a == b
comparison Across(x: 1, y: 1) {
    require x == y
    require s(x) == s(y)
    endpoints x -> y
    strict basic
}
have A = name(a)
have B = name(b)
have e = base(a, b)
have f = base(s(a), s(b))
have k = apply(Across, [A, B], [e, f], A, B)
show formed(Across(a, b))`;
  const r=verify(source);
  assert.equal(r.stats.conditions,1);
  assert.equal(r.record.dimension,2);
  assert.deepEqual(r.record.goal,['formed',['K',0,['a','b']]]);
  for(const [before,after] of [
    ['[A, B]','[B, A]'],['[e, f]','[f, e]'],['[e, f]','[e]'],
    ['[e, f], A, B','[e, f], B, A'],['Across(a, b)','Across(b, a)']
  ])reject(check(source.replace(before,after)));
});

test('diagnostics identify the physical return statement and the failed application',()=>{
  for(const [before,after] of [
    ['return L, R, ps, pt','return L, R, pt, ps'],
    ['apply(H, [A], [], L, ia)','apply(H, [A], [], R, ia)']
  ]){
    const source=bridge.replace(before,after).replaceAll('\n','\r\n');
    const parsed=source.split('\r\n');
    const n=parsed.findIndex(text=>text.includes(after));
    assert.ok(n>=0);
    const r=check(source);
    reject(r);
    assert.equal(r.issue.line,n+1);
    assert.equal(r.rows.at(-1).raw,parsed[n]);
  }
});

