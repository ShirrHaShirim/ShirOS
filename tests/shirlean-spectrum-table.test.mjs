import test from 'node:test';
import assert from 'node:assert/strict';
import {check,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';
import {replay} from '../src/shiros/apps/web/shirlean/replay.mjs';
import {describeBasis} from '../src/shiros/apps/web/shirlean/basis.mjs';
import {spectrumTableDrafts} from '../src/shiros/apps/web/shirlean/spectrum-table-drafts.mjs';
import {parseSpectrumTableSource} from '../src/shiros/apps/web/shirlean/spectrum-table-source.mjs';
import {solveSpectrumTable} from '../src/shiros/apps/web/shirlean/spectrum-table-solve.mjs';
import {verifySpectrumTable} from '../src/shiros/apps/web/shirlean/spectrum-table-verify.mjs';

const clone=value=>JSON.parse(JSON.stringify(value));
function rejected(r,status='invalid') {
  assert.equal(r.ok,false);
  assert.equal(r.status,status);
  for (const key of ['answer','completed','certificate','claim','stats','summary','witness','spectrumTable'])
    assert.ok(!Object.hasOwn(r,key),key);
}
function accepted(source,answer) {
  const r=check(source);
  assert.equal(r.status,'verified',JSON.stringify(r.issue));
  assert.equal(r.answer,answer);
  assert.equal(r.judgment,'spectrum-table');
  const c=JSON.stringify(r.certificate);
  assert.equal(replay(source,c).answer,answer);
  assert.equal(replay(source,Buffer.from(c)).answer,answer);
  assert.equal(replay(source,r.certificate).answer,answer);
  assert.deepEqual(parseSpectrumTableSource(formatSource(source)).question,parseSpectrumTableSource(source).question);
  assert.ok(describeBasis(r.basis).includes(r.claim));
  return r;
}
test('spectrumTable simultaneous terminal slots and empty candidate list',()=>{
  const q=accepted('spectrumTable exact k=1 candidates=0\n','yes');
  assert.equal(q.spectrumTable.counts.alphabetSize,'4');
  assert.deepEqual(q.spectrumTable.completed,[]);
  const r=accepted('spectrumTable complete k=1 candidates=3\nleft g=0 layer=0 [2]\nright g=1 layer=0 [3]\nforbid left g=2 layer=0 [3]','yes');
  assert.equal(r.spectrumTable.counts.added,4);
  assert.equal(r.spectrumTable.counts.active,2);
  assert.equal(r.spectrumTable.counts.extraOne,true);
  assert.ok(!r.spectrumTable.completed.some(row=>row[1]===2));
});
test('spectrumTable exact gap proofs are judgments',()=>{
  const r=accepted('spectrumTable exact k=2 candidates=1\nleft g=0 layer=0 [6, 1, 1]\nleft g=0 layer=1 [1]','no');
  assert.deepEqual(r.spectrumTable.witness.missing,['left',0,1,[5]]);
  const c=clone(r.certificate);
  c.answers[0].proof.proof.reason=['source',0];
  rejected(replay(c.source,c));
});
test('spectrumTable binds source, query, repeats and every model witness',()=>{
  const s='spectrumTable exact k=1 candidates=2\nleft g=0 layer=0 [1]\nleft g=0 layer=0 [1]\n';
  const r=accepted(s,'yes');
  assert.equal(r.spectrumTable.counts.distinct,1);
  assert.equal(r.spectrumTable.counts.occurrences,2);
  for (const mutate of [
    c=>c.source+=' ',c=>c.answers[0].proof.question.rows.pop(),
    c=>c.answers[0].proof.proof.model.heads[0][5][0][2]=2,
    c=>c.answers[0].proof.proof.model.heads[1][0]=0,
    c=>c.answers[0].proof.proof.model.terminals.push(['left',1]),
    c=>c.answers[0].proof.proof.model.extra=[1,'oob',0,0],
    c=>c.answers[0].proof.proof.model.main[1]=2,c=>c.answers[0].mode='complete',c=>c.work=100000000
  ]) {
    const bad=clone(r.certificate);
    mutate(bad);
    rejected(replay(s,bad));
  }
  rejected(replay(s+'# other',r.certificate));
  rejected(replay(s,''));
  for (const lex of ['1.0','1e0','1.0000000000000001','1,"\\u006b":1']) {
    const altered=JSON.stringify(r.certificate).replace('"k":1','"k":'+lex);
    rejected(replay(s,altered));
  }
});
test('spectrumTable 2k compact refutation and unrelated budget',()=>{
  const k=127;
  const row=(s,n)=>s+' g=0 layer=0 '+JSON.stringify(Array.from({length:2*k-1},(_,i)=>k+n-Math.ceil(i/2)));
  const source=['spectrumTable complete k=127 candidates=1',row('left',1),row('right',2),'forbid right g=0 layer=126 [1]'].join('\n');
  const r=accepted(source,'no'),w=r.spectrumTable.witness;
  assert.equal(w.kind,'projection');
  assert.equal(w.inferences,254);
  assert.ok(!('added' in r.stats));
  for (const delta of [{from:1},{active:[]},{active:[0]},{position:253},{one:0},{one:2},{ban:1}]) {
    const c=clone(r.certificate);
    Object.assign(c.answers[0].proof.proof,delta);
    rejected(replay(source,c));
  }
  rejected(check(source.slice(0,source.indexOf('forbid'))),'exhausted');
  rejected(check(source,{work:0}),'exhausted');
  rejected(replay(source,r.certificate,{work:0}),'exhausted');
  assert.equal(replay(source,r.certificate,{work:100000000}).answer,'no');
});
test('spectrumTable sparse large parameters',()=>{
  const k=Number.MAX_SAFE_INTEGER,q={mode:'complete',k,G:k,rows:[['left',k-1,k-2,[k,1,2]]],forbidden:[]};
  const r=solveSpectrumTable(q);
  assert.equal(r.answer,'yes');
  assert.equal(verifySpectrumTable(q,r.certificate).answer,'yes');
  assert.equal(r.certificate.proof.model.heads[0][5][0][5],'9007199254740992');
  const fake=clone(r.certificate);
  fake.proof.additions[0][1]=['share',0,1];
  rejected(verifySpectrumTable(q,fake));
});
test('spectrumTable source errors are not refutations',()=>{
  for (const row of ['left g=0 layer=0 [1,2]','right g=1 layer=0 [1]','forbid left g=0 layer=0 [1]',
    'left g=0 layer=0 [0]','right g=0 layer=2 [1]','left g=0 layer=0 [1.0]']) {
    const r=check('spectrumTable exact k=1 candidates=1\n'+row);
    rejected(r);
    assert.equal(r.issue.line,2);
  }
});
for (const [i,{title,source}] of spectrumTableDrafts.entries())
  test('spectrumTable draft '+title,()=>{accepted(source,['yes','no','yes','yes','no'][i]);});

