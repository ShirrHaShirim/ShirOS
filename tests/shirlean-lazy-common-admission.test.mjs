import test from 'node:test';
import assert from 'node:assert/strict';
import {budget} from '../src/shiros/apps/web/shirlean/record-native.mjs';
import {eliminate} from '../src/shiros/apps/web/shirlean/record-index.mjs';
import {replayElimination} from '../src/shiros/apps/web/shirlean/record-replay.mjs';
import {createCommonSession} from '../src/shiros/apps/web/shirlean/common-weak.mjs';
import {buildLazyAdmissions} from '../src/shiros/apps/web/shirlean/lazy-admission-build.mjs';
import {replayLazyAdmissions} from '../src/shiros/apps/web/shirlean/lazy-admission-replay.mjs';
import {checkCommonCandidateSource} from '../src/shiros/apps/web/shirlean/common-candidate-check.mjs';
import {replayCommonCandidateSource} from '../src/shiros/apps/web/shirlean/common-candidate-program.mjs';

function fromSymbols(a,spend=budget({})) {
  return {spend,admissionSymbols:()=>structuredClone(a)};
}
function generated(s) {
  const {certificate:c}=buildLazyAdmissions(s);
  const r=replayLazyAdmissions(s,structuredClone(c));
  assert(r.ok,JSON.stringify(r.issue));
  return c;
}

test('lazy admissions / compare each actual sort and level to the literal original',()=>{
  for(const d of [0,1,7]) {
    const t=createCommonSession(budget({}),true);
    const a=t.name('a',d),x=t.I(t.I(a));
    t.seal();
    const roots=[];
    for(const op of ['omegaH','omegaJ','omegaK','joinK','joinH']) {
      const u=op.startsWith('join')?t.K(op,2,[x,x,x,x]):t.K(op,1,[x,x,x]);
      roots.push(t.struct(u).left);
    }
    const h=t.struct(t.I(a));
    roots.push(t.struct(h.right).left);
    t.export(roots);
    const before=eliminate(t.seeds());
    assert(before.ok,JSON.stringify(before.issue));
    assert(replayElimination(t.seeds(),before.certificate).ok);
    const c=generated(t);
    assert.deepEqual(c.grading.symbols,before.certificate.grading.symbols.map(
      ({inputs,endpoint,output})=>({inputs,endpoint,output})));
    assert.deepEqual(c.admissions.map(x=>x.level),before.certificate.admissions.map(x=>x.level));
    for(const [i,block,slot,parent,reverse,args] of c.trace) {
      const row=c.admissions[i],spec=c.blocks[block].problem.symbols[slot];
      assert.deepEqual(args,spec.arity===1&&parent!==null
        ? c.grading.symbols[parent].inputs.map((_,k)=>k)
        : Array.from({length:spec.arity},(_,j)=>j));
      if(parent!==null) {
        assert(parent<i);
        assert.deepEqual(c.grading.symbols[parent].inputs,c.grading.symbols[i].inputs);
        if(row.kind!=='candidate') {
          assert(reverse<i);
          assert.equal(c.admissions[reverse].k,parent);
          assert.equal(c.admissions[reverse].kind,'candidate');
        }
      }
    }
  }
});

test('lazy admissions / reject the wrong sibling, spurious assumptions, missing leaves and reordered arguments',()=>{
  const tags=[['omegaH',1,3],['omegaJ',1,3]];
  for(const k of [0,1])for(const side of ['candidate','left','right'])tags.push([side,k,3]);
  const c=generated(fromSymbols(tags));
  const fail=alter=>{
    const p=structuredClone(c);
    alter(p);
    assert.equal(replayLazyAdmissions(fromSymbols(tags),p).ok,false,String(alter));
  };
  fail(p=>p.trace[2][4]=5);
  fail(p=>p.trace[6][4]=1);
  fail(p=>p.trace[2][5].reverse());
  fail(p=>p.trace[2][3]=4);
  fail(p=>p.trace[2][2]=1);
  fail(p=>p.grading.symbols[2].endpoint++);
  fail(p=>p.admissions[1].level++);
  fail(p=>p.admissions[1].k=2);
  fail(p=>p.admissions[4].kind='omegaH');
  fail(p=>p.blocks[1].problem.assumptions.push(['P','P']));
  fail(p=>p.blocks[2].problem.assumptions.pop());
  fail(p=>p.blocks[1].ground.answers.push({}));
  fail(p=>p.blocks[0].admissions[0].strict.answers.pop());
  fail(p=>p.blocks.reverse());
  fail(p=>p.blocks.push(p.blocks[1]));
  for(const wrong of [
    [...tags,['candidate',0,3]], [...tags,...tags],tags.slice(0,-1),
    [['candidate',1,2],['left',0,2]],[['candidate',0,2]],
    [['omegaK',1,2],['candidate',0,3]], [['joinK',2,1]],[['candidate',null,0]],
    [['omegaH',1,Number.MAX_SAFE_INTEGER]],
    [['left',null,Number.MAX_SAFE_INTEGER-1],['right',null,Number.MAX_SAFE_INTEGER-1],
      ['candidate',null,Number.MAX_SAFE_INTEGER-1]],
  ]) {
    assert.throws(()=>buildLazyAdmissions(fromSymbols(wrong)),e=>e.name==='ShirLeanIssue');
    assert(!replayLazyAdmissions(fromSymbols(wrong),c).ok);
  }
});

test('lazy admissions / both metered paths reject a budget one unit short',()=>{
  const symbols=[['candidate',null,3],['left',null,3],['right',null,3]];
  const s=fromSymbols(symbols),before=s.spend.remaining();
  const c=buildLazyAdmissions(s).certificate;
  const cost=before-s.spend.remaining();
  const measured=work=>fromSymbols(symbols,budget({work}));
  assert.equal(replayLazyAdmissions(measured(cost),c).ok,true);
  assert.equal(replayLazyAdmissions(measured(cost-1),c).status,'limit');
  assert(buildLazyAdmissions(measured(cost)).ok);
  assert.throws(()=>buildLazyAdmissions(measured(cost-1)),e=>e.code==='limit');
});

test('lazy admissions / coincident faces preserve the ordered actual substitution',()=>{
  const source=['commonCandidate graded lazy common(x, y, z, Left, Right) cut 1',
    'let a, b, c = cells(0)','assume a == b','assume a == c','let x = identity(a)',
    'let y = identity(b)','let z = identity(c)',
    'witness Left = omegaH(x, y, z)','witness Right = omegaJ(x, y, z)'].join('\n');
  const r=checkCommonCandidateSource(source);
  assert(r.ok,JSON.stringify(r.issue));
  for(const field of ['output','bindings']) {
    const c=structuredClone(r.certificate);
    const marker=c.answers[0].proof[field].dag.terms.find(t=>t[0]==='K'&&new Set(t[2]).size===3);
    assert(marker);
    marker[2].reverse();
    assert.equal(replayCommonCandidateSource(source,c).ok,false);
  }
});

test('lazy admissions / actual upper address accepted without expanding the projected tree',()=>{
  const path='L'.repeat(128);
  const source=['commonCandidate graded lazy keepLeft(x, x, x, Left, Right) heads ['+path+']',
    'let a = cell(0)','let x = identity(a)',
    'witness Left = omegaH(x, x, x)','witness Right = omegaJ(x, x, x)'].join('\n');
  const r=checkCommonCandidateSource(source);
  assert(r.ok,JSON.stringify(r.issue));
  const p=r.certificate.answers[0].proof,d=p.output.dag.dims,h=p.output.readings[0];
  assert.deepEqual([h.main,h.candidate,h.left,h.right].map(i=>d[i]),[129,129,130,130]);
  assert.equal(p.bindings.rows.length,129);
  assert.equal(Math.max(...p.seedCertificate.admissions.map(a=>a.level)),257);
  assert(replayCommonCandidateSource(source,JSON.parse(JSON.stringify(r.certificate))).ok);
});
