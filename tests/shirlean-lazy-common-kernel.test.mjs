import test from 'node:test';
import assert from 'node:assert/strict';
import {checkCommonCandidateSource as check} from '../src/shiros/apps/web/shirlean/common-candidate-check.mjs';
import {replayCommonCandidateSource as replay} from '../src/shiros/apps/web/shirlean/common-candidate-program.mjs';
import {parseCommonCandidateSource as parse} from '../src/shiros/apps/web/shirlean/common-candidate-source.mjs';
import {replayLazyCommonInput} from '../src/shiros/apps/web/shirlean/lazy-common-input.mjs';
import {createCommonSession} from '../src/shiros/apps/web/shirlean/common-weak.mjs';
import {budget} from '../src/shiros/apps/web/shirlean/record-native.mjs';
import {readCoRule,verifyCoRules} from '../src/shiros/apps/web/shirlean/corule.mjs';

function sample(query='cut 0') {
  const text=['commonCandidate lazy keepLeft(a, b, c, U, V) '+query,
    'let a, b, c, l, r = cells()', 'assume identity(a) == a','assume compose(a, a) == a',
    'assume b == a','assume c == a','assume l == a','assume r == a'];
  for(const [w,x,y] of [['U','l','b'],['V','r','c']]) {
    text.push('witness '+w+' {','spectrum Bilateral {','p = same(L(1, [p]), R(1, [p]))','}');
    for(const [name,next] of [['Even','Odd'],['Odd','Even']]) {
      text.push('corule '+name+'(x, y) at p {','require x == y','require identity(x) == x',
        'require compose(x, x) == x','main identity(x)','L y {',
        'identity(x) => '+next+'(identity(x), identity(y))','}','R y {',
        'identity(y) => '+next+'(identity(y), identity(x))','}','}');
    }
    text.push('coinduct('+x+', Bilateral, Even('+x+', '+y+'))','}');
  }
  return text.join('\n');
}
function verified(source) {
  const r=check(source);
  assert(r.ok,JSON.stringify(r.issue));
  const c=JSON.parse(JSON.stringify(r.certificate));
  assert(replay(source,c).ok);
  return c;
}
function names(dag) {
  const out=[];
  for(const [op,i] of dag.terms) {
    assert(['name','I'].includes(op));
    out.push(op==='name'?i:'identity('+out[i]+')');
  }
  return out;
}

test('lazy common / actual substitution agrees with the original independent corule reader',()=>{
  const source=sample('heads [L, LLR, LRL, LRLLLR, LLR]');
  const {inputCertificate,bindings}=verified(source).answers[0].proof;
  const doc=parse(source),terms=names(bindings.dag);
  const records=bindings.rows.filter(row=>row.stage==='corule');
  for(const [i,{atom}] of doc.trees.entries()) {
    const cert=inputCertificate.rules[i];
    assert(verifyCoRules(atom.q,cert).ok);
    for(const row of records.filter(r=>r.input===i)) {
      const path=[...row.address].map(c=>({side:c==='L'?0:1,slot:0}));
      const result=readCoRule(atom.q,cert,path);
      assert(result.ok,JSON.stringify(result.issue));
      const {rule,main,sides,params}=result.head;
      assert.equal(row.rule,rule);
      assert.deepEqual(row.params.map(x=>terms[x]),params);
      assert.deepEqual([row.main,row.candidate,row.left,row.right].map(x=>terms[x]),
        [main,sides[0].candidate,...sides.map(s=>s.slots[0].term)]);
      assert.equal(sides[0].candidate,sides[1].candidate);
    }
  }
  assert.equal(terms[records[0].main],'l');
  assert.equal(terms[records[0].candidate],'b');
  assert.equal(records.filter(r=>r.input===1).length,1);
});

test('lazy common / unvisited branch hypotheses are proved for arbitrary parameters',()=>{
  const src=sample();
  const c=verified(src), p=c.answers[0].proof;
  assert.equal(p.output.readings[0].candidate,undefined);
  assert.equal(p.bindings.rows.length,4);
  // A redundant condition on y follows from the original hypotheses.
  const redundant=src.replace('corule Odd(x, y) at p {','corule Odd(x, y) at p {\nrequire identity(y) == y');
  assert(verified(redundant));
  // The fresh parameter z is deliberately independent from x. The
  // actual entry z=a still satisfies the extra equality in this test.
  const free=src.replaceAll('(x, y) at p','(x, y, z) at p')
    .replaceAll('identity(x), identity(y))','identity(x), identity(y), z)')
    .replaceAll('identity(y), identity(x))','identity(y), identity(x), z)')
    .replace('Even(l, b)','Even(l, b, a)').replace('Even(r, c)','Even(r, c, a)');
  verified(free);
  const bad=free.replace('corule Odd(x, y, z) at p {','corule Odd(x, y, z) at p {\nrequire x == z');
  assert.equal(check(bad).status,'invalid');
  // Even at depth zero, both full corule certificates are required.
  for(const alter of [v=>v.rules[0].proofs.pop(),v=>v.rules[1].proofs[1].answers.pop(),
    v=>v.rules[0].question.rules[1].requires.pop(),v=>v.rules.reverse(),
    v=>v.rules[1]=null,v=>v.ground.answers.pop()]) {
    const clone=structuredClone(c);
    alter(clone.answers[0].proof.inputCertificate);
    assert.equal(replay(src,clone).ok,false);
  }
});

test('lazy common / long address and shared prefixes are independent of the query order',()=>{
  const a='L'+'RL'.repeat(55);
  const b=a.slice(0,36), c=a.slice(0,35)+'L';
  const get=paths=>verified(sample('heads ['+paths.join(', ')+']')).answers[0].proof;
  const p=get([a,b,c,a]), q=get([c,b,a]);
  assert.deepEqual(p.bindings,q.bindings);
  assert.deepEqual(p.output.readings[0],p.output.readings[3]);
  const rows=p.bindings.rows.filter(r=>r.input===0&&r.stage==='corule');
  assert.equal(rows.length,a.length+1);
  assert.equal(Math.max(...rows.map(x=>x.address.length)),a.length-1);
  const r=rows.find(v=>v.address===a.slice(1));
  assert.equal(r.rule,'Even');
  assert.equal(names(p.bindings.dag)[r.params[0]],'identity('.repeat(110)+'b'+')'.repeat(110));
  assert.equal(check(sample('heads ['+'L'.repeat(129)+']')).status,'limit');
});

test('lazy common / proof of a root is sealed, a producer must preserve symbolic endpoints',()=>{
  const src=sample('cut 0'),c=verified(src);
  const session=createCommonSession(budget({}));
  const req=replayLazyCommonInput(parse(src),session,c.answers[0].proof.inputCertificate);
  session.seal();
  assert.throws(()=>session.assume(req.x,req.y));
  const f=src.replace('witness U {',[
    'producer F(t) {','left = F(left(t))','right = F(right(t))','}','witness U = F {'
  ].join('\n'));
  verified(f);
  for(const side of ['flip(right(t))','compose(right(t), right(t))',
    'compose(right(t), flip(right(t)))']) {
    assert.equal(check(f.replace('F(right(t))','F('+side+')')).status,'invalid');
  }
  assert.throws(()=>replayLazyCommonInput(parse(src),createCommonSession(budget({work:1})),
    c.answers[0].proof.inputCertificate),e=>e.code==='limit');
});

const graded=(d,query='heads [LLLL]')=>[
  'commonCandidate graded lazy keepLeft(x, x, x, Left, Right) '+query,
  'let A = cell('+d+')','let x = identity(A)',
  'witness Left = omegaH(x, x, x)','witness Right = omegaJ(x, x, x)'
].join('\n');

test('lazy common / a graded path grows through successive admissions at every base dimension',()=>{
  function inspect(d) {
    const source=graded(d);
    const c=verified(source);
    const {bindings,output,seedCertificate:s,inputCertificate:r}=c.answers[0].proof;
    assert.deepEqual(r.rules,[null,null]);
    assert.equal(s.format,'shirlean/common-candidate/lazy-graded-admission/1');
    const leaf=bindings.rows.find(row=>row.address==='LLL'&&row.input===0);
    assert.equal(bindings.dag.dims[leaf.main],d+5);
    const h=output.readings[0];
    assert.equal(output.dag.dims[h.candidate],d+5);
    assert.equal(output.dag.dims[h.right],d+6);
    assert.equal(Math.max(...s.admissions.map(x=>x.level)),9);
    for(const alter of [
      p=>p.bindings.dag.dims[0]++,
      p=>p.seedCertificate.admissions.at(-1).level--,
      p=>p.seedCertificate.blocks.at(-1).trace.pop(),
      p=>p.inputCertificate.rules[1]={},
      p=>p.inputCertificate.ground.source=p.inputCertificate.ground.source.replace('dims ','dims 0,')
    ]) {
      const z=structuredClone(c);
      alter(z.answers[0].proof);
      assert(!replay(source,z).ok);
    }
    return bindings.dag;
  }
  const a=inspect(0),b=inspect(42);
  assert.deepEqual(a.terms,b.terms);
  assert.deepEqual(a.dims.map(d=>d+42),b.dims);
  assert.deepEqual(a.symbols.map(([tag,k,d])=>[tag,k,d+42]),b.symbols);
});

test('lazy common / type checks and both root boundaries precede a main-only query',()=>{
  const src=graded(0,'cut 0');
  verified(src);
  const wrong=check(src.replace('omegaJ(x, x, x)','omegaJ(A, x, x)'));
  assert.equal(wrong.issue.code,'unformed');
  assert.equal(wrong.issue.line,5);
  assert(!check(src.replace('omegaJ(x, x, x)','omegaK(x, x, x)')).ok);
  assert.equal(check(graded(Number.MAX_SAFE_INTEGER)).status,'limit');
});
