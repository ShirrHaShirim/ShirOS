import assert from 'node:assert/strict';
import test from 'node:test';
import { check, replay } from '../src/shiros/apps/web/shirlean/index.mjs';
import { parseProblem, runProblem } from '../src/shiros/apps/web/shirlean/math-terms.mjs';
import { checkPath, demo, propose } from '../src/shiros/apps/web/shirlean/tree-proof.mjs';
import { readings } from '../src/shiros/apps/web/shirlean/math-readings.mjs';

const input = 'left = sub(r(x), sum2(u(x), sum(O, u(x))))\nright = sum(x,x)';
const run = problem => runProblem(problem, check, replay);

test('ShirMath chapters are actual ShirLean sources', () => {
  assert.ok(readings.length >= 7);
  for (const { title, source } of readings) {
    const result = check(source);
    assert.equal(result.ok, true, title + ' ' + JSON.stringify(result.issue));
    const copy = JSON.parse(JSON.stringify(result.certificate));
    assert.ok(replay(source, copy).ok, title);
  }
});

test('expression input and JSON encode the same trees and accept no trailing code', () => {
  assert.deepEqual(parseProblem(input), demo);
  assert.deepEqual(parseProblem(JSON.stringify(demo)), demo);
  assert.deepEqual(parseProblem('right=sum(x,x); // two\n left=sub(r(x),sum2(u(x),sum(O,u(x))))'), demo);
  for (const value of [
    '', 'x', 'left=x left=x', 'left=x right=sum(x)', 'left=x right=u(O,x)',
    'left=unknown(O) right=O', 'left=x right=constructor(x)', input+' ; run()',
    'left='+'u('.repeat(300)+'x'+')'.repeat(300)+' right=x', '{}',
    '{"left":["+1","x"],"right":"x"}', '{"left":null,"right":"x"}',
    '{"left":"x","right":"x","extra":1}', 'left=x right=x'+' '.repeat(32769)
  ]) assert.throws(() => run(value), undefined, value.slice(0,35));
});

test('one continuous path, with every context checked by the kernel', () => {
  const {certificate:c,problem,documents,judgments,sources} = run(input);
  assert.equal(c.connected,true);
  assert.equal(c.congruent,false);
  assert.equal(documents,c.steps.length+1);
  assert.equal(documents,11);
  assert.equal(judgments,216);
  assert.equal(sources.length,documents);
  assert.match(sources[7], /axis=4/);
  assert.match(sources[7], /逆读/);
  assert.equal(check(sources[7].replace('axis=4','axis=3')).ok,false);
  const bad = structuredClone(c);
  bad.steps[6].dir *= -1;
  assert.throws(() => checkPath(problem,bad));
  const badWord = structuredClone(c);
  badWord.records[0].left += 1;
  assert.throws(() => checkPath(problem,badWord));
  const reordered = { steps:c.steps, differences:c.differences, records:c.records, congruent:c.congruent, connected:c.connected, format:c.format };
  assert.doesNotThrow(() => checkPath(problem,reordered));
});

test('opposite products can separate even though the problem is well formed', () => {
  const out = run('left = sub(r(x),u(x))\nright = sub(u(x),r(x))');
  assert.equal(out.certificate.connected,false);
  assert.equal(out.certificate.congruent,false);
  assert.deepEqual(out.certificate.differences.map(d=>[d.word,d.delta]),[['',1],['ur',-1]]);
  assert.equal(out.documents,1);
  const same=run('left=sub(x,t(x))\nright=t(x)');
  assert.ok(same.certificate.congruent && same.certificate.connected);
  assert.equal(same.documents,1);
});

test('reordering four leaves with duplicated labels needs the rectangle', () => {
  const cert=run('left=sub(sum(x,x),sum(r(x),t(x)))\nright=sum(sum(r(x),r(x)),sum(t(x),t(x)))').certificate;
  assert.ok(cert.connected && !cert.congruent);
  assert.ok(cert.steps.some(step=>step.rule==='rectangle'));
  assert.deepEqual(cert.records,[{word:'r',left:2,right:2},{word:'t',left:2,right:2}]);
  assert.deepEqual(cert,propose({left:['sub',['+1','x','x'],['+1',['r','x'],['t','x']]],right:['+1',['+1',['r','x'],['r','x']],['+1',['t','x'],['t','x']]]}));
});

test('mistakes in the declaration or its replay cannot be accepted as paths', () => {
  const error = {ok:false, issue:{line:1,code:'test',message:'rejected'}};
  assert.throws(()=>runProblem(input,()=>error,replay), /rejected/);
  assert.throws(()=>runProblem(input,check,()=>error), /rejected/);
});
