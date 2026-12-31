import test from 'node:test';
import assert from 'node:assert/strict';
import {check,replay,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';

const common=`commonCandidate lazy common(x, y, z, Left, Right) cut 2

let x, y, z, l, r = cells()
assume identity(x) == x
assume compose(x, x) == x
assume y == x
assume z == x
assume l == x
assume r == x

witness Left {
    spectrum Both {
        p = same(L(1, [p]), R(1, [p]))
    }
    corule Spin(v, w) at p {
        require v == w
        require identity(v) == v
        require compose(v, v) == v
        main v
        L w {
            identity(v) => Spin(identity(v), identity(w))
        }
        R w {
            identity(w) => Spin(identity(w), identity(v))
        }
    }
    coinduct(l, Both, Spin(l, y))
}

witness Right {
    spectrum Both {
        p = same(L(1, [p]), R(1, [p]))
    }
    corule Spin(v, w) at p {
        require v == w
        require identity(v) == v
        require compose(v, v) == v
        main v
        L w {
            identity(v) => Spin(identity(v), identity(w))
        }
        R w {
            identity(w) => Spin(identity(w), identity(v))
        }
    }
    coinduct(r, Both, Spin(r, z))
}
`;
const typed=`commonCandidate graded lazy common(x, x, x, Left, Right) heads [root, LR]

let A = cell(0)
let x = identity(A)

witness Left = omegaH(x, x, x)
witness Right = omegaJ(x, x, x)
`;
const clone=x=>JSON.parse(JSON.stringify(x));

function run(src) {
  assert.equal(formatSource(src),src);
  const a=check(src);
  assert.ok(a.ok,a.issue?.message);
  assert.equal(a.judgment,'common-candidate');
  assert.equal(a.commonCandidate.lazy,true);
  const b=replay(src,clone(a.certificate));
  assert.ok(b.ok,b.issue?.message);
  assert.deepEqual(b.commonCandidate.bindings,a.commonCandidate.bindings);
  return a;
}
test('a bare-root request binds both whole inputs and both actual heads',()=>{
  const src=common.replace('cut 2','mains [root]');
  const a=run(src),proof=a.certificate.answers[0].proof;
  assert.equal(proof.format,'shirlean/common-candidate/lazy/1');
  assert.equal(a.commonCandidate.readings.length,1);
  assert.ok(!Object.hasOwn(a.commonCandidate.readings[0],'candidate'));
  assert.equal(proof.inputCertificate.rules.length,2);
  for(const i of [0,1]){
    assert.equal(proof.inputCertificate.rules[i].format,'shirlean-corule/1');
    assert.ok(proof.bindings.rows.some(r=>r.input===i&&r.stage==='input'));
  }
  for(const alter of [
    p=>{p.format='shirlean/common-candidate/1'},
    p=>{p.inputCertificate.rules.reverse()},
    p=>{p.inputCertificate.rules[1].proofs.pop()},
    p=>{p.inputCertificate.rules[0].question.entry.args[0]='x'},
    p=>{p.bindings.rows.pop()},
    p=>{p.bindings.rows[0].input=99},
    p=>{delete p.bindings}
  ]) {
    const bad=clone(a.certificate);
    alter(bad.answers[0].proof);
    assert.equal(replay(src,bad).ok,false);
  }
});
test('the complete source remains bound when the entry is congruent to another actual term',()=>{
  const a=run(common),copy=clone(a.certificate);
  const changed=common.replace('Spin(l, y)','Spin(x, y)');
  assert.ok(check(changed).ok);
  copy.source=changed;
  copy.answers[0].source=changed;
  assert.equal(replay(changed,copy).ok,false);
  const zero=common.replace('cut 2','cut 0');
  const dead=zero.replace('Spin(identity(w), identity(v))','Spin(identity(w))');
  assert.equal(check(dead).status,'invalid');
  assert.equal(check(zero.slice(0,zero.indexOf('witness Right'))).status,'insufficient');
  assert.equal(check(zero.replace('cut 0','heads ['+'R'.repeat(129)+']')).status,'limit');
});
test('both graded input branches retain their original dimensions',()=>{
  const src=typed.replace('heads [root, LR]','mains [root]');
  const a=run(src),proof=a.certificate.answers[0].proof;
  assert.equal(proof.format,'shirlean/common-candidate/graded/lazy/1');
  assert.deepEqual(proof.inputCertificate.rules,[null,null]);
  assert.equal(proof.output.dag.dims[proof.output.readings[0].main],1);
  const bad=src.replace('omegaJ(x, x, x)','omegaJ(x, x, A)');
  assert.equal(check(bad).status,'invalid');
  const copy=clone(a.certificate);
  copy.answers[0].proof.output.dag.dims[0]++;
  assert.equal(replay(src,copy).ok,false);
});
