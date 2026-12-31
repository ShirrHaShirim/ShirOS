import test from 'node:test';
import assert from 'node:assert/strict';
import {isCommonCandidateSource as isSource,parseCommonCandidateSource as parse,
  formatCommonCandidateSource as format} from '../src/shiros/apps/web/shirlean/common-candidate-source.mjs';
import {buildCommonCandidateInput as build} from '../src/shiros/apps/web/shirlean/common-candidate-build.mjs';
import {replayCommonCandidateInput as replay} from '../src/shiros/apps/web/shirlean/common-candidate-input.mjs';
import {createCommonSession} from '../src/shiros/apps/web/shirlean/common-weak.mjs';
import {budget} from '../src/shiros/apps/web/shirlean/record-native.mjs';
import {generateCommon} from '../src/shiros/apps/web/shirlean/common-produce.mjs';
import {replayCommon} from '../src/shiros/apps/web/shirlean/common-replay.mjs';

const samples={
  "common-leaves": "commonCandidate common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "common-closed": "commonCandidate common(x, y, z, Left, Right) cut 2\n\nlet A, B = cells()\nassume identity(A) == A\nassume identity(B) == B\nassume compose(A, A) == A\nassume compose(B, B) == B\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nassume compose(y, x) == A\nassume compose(x, z) == B\n\ntree Left {\n    p = node(A, same=A, left=[p], right=[p])\n}\n\ntree Right {\n    q = node(B, same=B, left=[q], right=[q])\n}\n",
  "keep-left": "commonCandidate keepLeft(x, y, z, Left, Right) cut 1\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet v = bridge(identity(B), compose(x, z))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = reverse(r, v)\n}\n",
  "keep-right": "commonCandidate keepRight(x, y, z, Left, Right) cut 1\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet v = bridge(identity(A), compose(y, x))\n\ntree Left {\n    a = reverse(l, v)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "keep-left-closed": "commonCandidate keepLeft(x, y, z, Left, Right) heads [root, L, LR]\n\nlet A, B = cells()\nassume identity(A) == A\nassume identity(B) == B\nassume compose(A, A) == A\nassume compose(B, B) == B\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nassume compose(y, x) == A\nassume compose(x, z) == B\n\ntree Left {\n    p = node(A, same=A, left=[p], right=[p])\n}\n\ntree Right {\n    q = node(B, same=B, left=[q], right=[q])\n}\n",
  "keep-right-closed": "commonCandidate keepRight(x, y, z, Left, Right) mains [RL, RR]\n\nlet A, B = cells()\nassume identity(A) == A\nassume identity(B) == B\nassume compose(A, A) == A\nassume compose(B, B) == B\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nassume compose(y, x) == A\nassume compose(x, z) == B\n\ntree Left {\n    p = node(A, same=A, left=[p], right=[p])\n}\n\ntree Right {\n    q = node(B, same=B, left=[q], right=[q])\n}\n",
  "transport": "commonCandidate transport(x, y, z, Base, Change) cut 1\n\nlet A, B = cells()\nassume identity(A) == A\nassume identity(B) == B\nassume compose(A, A) == A\nassume compose(B, B) == B\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nassume compose(y, x) == A\nassume compose(x, z) == B\nassume compose(x, y) == B\nassume compose(z, x) == A\nlet d = bridge(z, y)\n\ntree Base {\n    a = node(x, same=y, left=[p], right=[q])\n    p = node(A, same=A, left=[p], right=[p])\n    q = node(B, same=B, left=[q], right=[q])\n}\n\ntree Change {\n    b = leaf(d)\n}\n",
  "compare": "commonCandidate compare(x, y, z, Base, Other) cut 1\n\nlet A, B = cells()\nassume identity(A) == A\nassume identity(B) == B\nassume compose(A, A) == A\nassume compose(B, B) == B\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nassume compose(y, x) == A\nassume compose(x, z) == B\nassume compose(x, y) == B\nassume compose(z, x) == A\n\ntree Base {\n    a = node(x, same=y, left=[p], right=[q])\n    p = node(A, same=A, left=[p], right=[p])\n    q = node(B, same=B, left=[q], right=[q])\n}\n\ntree Other {\n    b = node(x, same=z, left=[p], right=[q])\n    p = node(A, same=A, left=[p], right=[p])\n    q = node(B, same=B, left=[q], right=[q])\n}\n",
  "common-short": "commonCandidate common(x, y, z, Left, Right) cut 2\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "keep-left-short": "commonCandidate keepLeft(x, y, z, Left, Right) cut 1\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "wrong-boundary": "commonCandidate common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(l)\n}\n",
  "wrong-closure": "commonCandidate common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells()\nassume identity(A) == A\nassume identity(B) == B\nassume compose(A, A) == A\nassume compose(B, B) == B\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nassume compose(y, x) == A\nassume compose(x, z) == B\n\ntree Left {\n    p = node(A, same=A, left=[missing], right=[p])\n}\n\ntree Right {\n    q = node(B, same=B, left=[q], right=[q])\n}\n",
  "common-finite": "commonCandidate common(x, y, z, Left, Right) cut 2\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet p = bridge(identity(A), compose(y, x))\nlet q = bridge(identity(B), compose(x, z))\nlet ll = bridge(compose(p, l), identity(compose(y, x)))\nlet lr = bridge(compose(l, p), identity(identity(A)))\nlet rl = bridge(compose(q, r), identity(compose(x, z)))\nlet rr = bridge(compose(r, q), identity(identity(B)))\n\ntree Left {\n    a = node(l, same=p, left=[b], right=[c])\n    b = leaf(ll)\n    c = leaf(lr)\n}\n\ntree Right {\n    d = node(r, same=q, left=[e], right=[f])\n    e = leaf(rl)\n    f = leaf(rr)\n}\n",
  "compare-zero": "commonCandidate compare(x, y, z, Base, Other) cut 0\n\nlet A, B = cells()\nassume identity(A) == A\nassume identity(B) == B\nassume compose(A, A) == A\nassume compose(B, B) == B\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nassume compose(y, x) == A\nassume compose(x, z) == B\nassume compose(x, y) == B\nassume compose(z, x) == A\n\ntree Base {\n    a = node(x, same=y, left=[p], right=[q])\n    p = leaf(A)\n    q = reverse(B, B)\n}\n\ntree Other {\n    b = node(x, same=z, left=[p], right=[q])\n    p = leaf(A)\n    q = leaf(B)\n}\n",
  "common-zero": "commonCandidate common(x, y, z, Left, Right) cut 0\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "heads-repeat": "commonCandidate common(x, y, z, Left, Right) heads [R, root, R, L]\n\nlet A, B = cells()\nassume identity(A) == A\nassume identity(B) == B\nassume compose(A, A) == A\nassume compose(B, B) == B\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nassume compose(y, x) == A\nassume compose(x, z) == B\n\ntree Left {\n    p = node(A, same=A, left=[p], right=[p])\n}\n\ntree Right {\n    q = node(B, same=B, left=[q], right=[q])\n}\n",
  "empty-list": "commonCandidate common(x, y, z, Left, Right) heads []\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "long-address": "commonCandidate common(x, y, z, Left, Right) heads [LLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLL]\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "unformed": "commonCandidate common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(compose(x, x))\n}\n",
  "empty-tree": "commonCandidate common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "wrong-branch": "commonCandidate common(x, y, z, Left, Right) cut 2\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet p = bridge(identity(A), compose(y, x))\nlet q = bridge(identity(B), compose(x, z))\nlet ll = bridge(compose(p, l), identity(compose(y, x)))\nlet lr = bridge(compose(l, p), identity(identity(A)))\nlet rl = bridge(compose(q, r), identity(compose(x, z)))\nlet rr = bridge(compose(r, q), identity(identity(B)))\n\ntree Left {\n    a = node(l, same=p, left=[c], right=[b])\n    b = leaf(ll)\n    c = leaf(lr)\n}\n\ntree Right {\n    d = node(r, same=q, left=[e], right=[f])\n    e = leaf(rl)\n    f = leaf(rr)\n}\n",
  "wrong-reverse": "commonCandidate keepLeft(x, y, z, Left, Right) cut 1\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet v = bridge(identity(B), compose(x, z))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = reverse(r, r)\n}\n",
  "compare-short": "commonCandidate compare(x, y, z, Base, Other) cut 0\n\nlet A, B = cells()\nassume identity(A) == A\nassume identity(B) == B\nassume compose(A, A) == A\nassume compose(B, B) == B\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nassume compose(y, x) == A\nassume compose(x, z) == B\nassume compose(x, y) == B\nassume compose(z, x) == A\n\ntree Base {\n    a = node(x, same=y, left=[p], right=[q])\n    p = node(A, same=A, left=[p], right=[p])\n    q = leaf(B)\n}\n\ntree Other {\n    b = node(x, same=z, left=[p], right=[q])\n    p = node(A, same=A, left=[p], right=[p])\n    q = node(B, same=B, left=[q], right=[q])\n}\n",
  "wrong-root": "commonCandidate compare(x, y, z, Base, Other) cut 1\n\nlet A, B = cells()\nassume identity(A) == A\nassume identity(B) == B\nassume compose(A, A) == A\nassume compose(B, B) == B\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nassume compose(y, x) == A\nassume compose(x, z) == B\nassume compose(x, y) == B\nassume compose(z, x) == A\n\ntree Base {\n    a = node(x, same=y, left=[p], right=[q])\n    p = node(A, same=A, left=[p], right=[p])\n    q = node(B, same=B, left=[q], right=[q])\n}\n\ntree Other {\n    b = node(x, same=y, left=[p], right=[q])\n    p = node(A, same=A, left=[p], right=[p])\n    q = node(B, same=B, left=[q], right=[q])\n}\n",
  "common-parameters": "commonCandidate common(x, y, z, Left, Right) cut 2\n\nlet A, B = cells()\nassume identity(A) == A\nassume identity(B) == B\nassume compose(A, A) == A\nassume compose(B, B) == B\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nassume compose(y, x) == A\nassume compose(x, z) == B\n\ntree Left(v=A) {\n    p = node(v, same=v, left=[p], right=[p])\n}\n\ntree Right(v=B) {\n    q = node(v, same=v, left=[q], right=[q])\n}\n",
  "common-parameters-wrong": "commonCandidate common(x, y, z, Left, Right) cut 2\n\nlet A, B = cells()\nassume identity(A) == A\nassume identity(B) == B\nassume compose(A, A) == A\nassume compose(B, B) == B\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nassume compose(y, x) == A\nassume compose(x, z) == B\n\ntree Left(v=x) {\n    p = node(v, same=v, left=[p], right=[p])\n}\n\ntree Right {\n    q = node(B, same=B, left=[q], right=[q])\n}\n"
};
const leaves=samples['common-leaves'],closed=samples['common-closed'];
const fresh=()=>createCommonSession(budget({}));
function read(source) {
  const p=parse(source),session=fresh(),{request,inputCertificate}=build(p,session);
  session.seal();
  const output=generateCommon(session,request);
  const target=fresh(),again=replay(parse(format(source)),target,JSON.parse(JSON.stringify(inputCertificate)));
  target.seal();
  const got=replayCommon(target,again,JSON.parse(JSON.stringify(output)));
  assert.deepEqual(got,output);
  assert.deepEqual(target.seeds(),session.seeds());
  return {p,request,inputCertificate,...output};
}
function error(source,code,line) {
  assert.throws(()=>build(parse(source),fresh()),e=>e.code===code && (line===undefined||e.line===line));
}

test('commonCandidate only, output depth and ordered address requests',()=>{
  assert.ok(isSource('# title\r\n -- note\n'+leaves));
  for(const source of [null,'','commonCandidateX','tree Left {','orbitPresentation replace A'])assert.ok(!isSource(source));
  const h=parse(samples['heads-repeat']);
  assert.deepEqual(h.addresses,['R','','R','L']);
  assert.equal(h.depth,2);
  assert.deepEqual(parse(leaves.replace('cut 1','heads [root]')).addresses,['']);
  assert.equal(parse(leaves.replace('cut 1','mains [root]')).n,-1);
  assert.deepEqual(parse(closed).addresses,['','L','R','LL','LR','RL','RR']);
  assert.equal(parse(closed.replace('cut 2','cut 8')).addresses.length,511);
  for(const query of ['heads []','mains [root,L]','heads [XX]','cut 00','cut -1'])error(leaves.replace('cut 1',query),'syntax');
  for(const query of ['cut 9','heads ['+Array(513).fill('L').join(',')+']'])
    error(leaves.replace('cut 1',query),'limit');
});

test('a common candidate retains bracketing and both genuine contractions',()=>{
  const o=read(leaves);
  assert.equal(o.request.L.candidate,null);
  assert.equal(o.request.R.candidate,null);
  assert.deepEqual(o.readings.map(x=>x.address),['','L','R']);
  const {terms}=o.dag;
  const [root,L,R]=o.readings;
  assert.equal(root.left,L.main);
  assert.equal(root.right,R.main);
  assert.deepEqual(Object.keys(L),['address','main']);
  const [op,k,left,right]=terms[root.candidate];
  assert.equal(op,'M');assert.equal(k,1);
  assert.deepEqual(terms[left],['name','y']);
  const [m,j,x,z]=terms[right];
  assert.equal(m,'M');assert.equal(j,1);
  assert.deepEqual(terms[x],['name','x']);
  assert.deepEqual(terms[z],['name','z']);
  assert.equal(o.p.trees[0].closed,false);
  assert.equal(o.p.trees[1].closed,false);
});

test('depth-zero main differs from an empty list and a root head',()=>{
  const z=read(samples['common-zero']);
  assert.deepEqual(z.readings,[{address:'',main:0}]);
  assert.deepEqual(z.dag.terms,[['name','x']]);
  assert.deepEqual(read(leaves.replace('cut 1','mains [root]')).readings,z.readings);
  assert.ok(Object.hasOwn(read(leaves.replace('cut 1','heads [root]')).readings[0],'candidate'));
  error(samples['wrong-boundary'].replace('cut 1','cut 0'),'distinct',15);
});

test('explicit cut and closed graphs are checked independently',()=>{
  const o=read(samples['common-finite']);
  assert.equal(o.readings.length,7);
  assert.equal(o.request.L.left.left,null);
  error(samples['common-finite'].replace('cut 2','cut 3'),'insufficient');
  const cyclic=read(closed);
  assert.equal(cyclic.request.L.left,cyclic.request.L);
  assert.equal(cyclic.request.R.right,cyclic.request.R);
  assert.ok(cyclic.p.trees.every(x=>x.closed));
  const h=read(samples['heads-repeat']);
  assert.deepEqual(h.readings[0],h.readings[2]);
  assert.deepEqual(h.readings.map(row=>row.address),['R','','R','L']);
});

test('instantiate each tree in its own ground context, recheck all actuals',()=>{
  assert.deepEqual(read(samples['common-parameters']).dag,read(closed).dag);
  assert.deepEqual(read(samples['common-parameters-wrong'].replace('v=x','v=B')).dag.terms[0],['name','x']);
  error(samples['common-parameters'].replace('v=A','v=A,v=A'),'syntax');
  error(samples['common-parameters'].replace('v=A','v=A,x=B'),'syntax');
  error(samples['common-parameters'].replace('v=A','v=A,w=absent'),'presentation');
  error(samples['common-parameters'].replace('v=A','v=A,w=v'),'presentation');
});

test('keep, transport and compare with explicit boundary information',()=>{
  for (const [key,expected] of [['keep-left','y'],['keep-right','z'],['transport','z']]) {
    const out=read(samples[key]);
    assert.deepEqual(out.dag.terms[out.readings[0].candidate],['name',expected]);
  }
  assert.equal(read(samples['keep-left-closed']).readings.length,3);
  assert.equal(read(samples['keep-right-closed']).readings.length,2);
  assert.equal(read(samples.compare).depth,1);
  assert.equal(read(samples['compare-zero']).readings.length,1);
  error(samples['wrong-root'].replace('cut 1','cut 5'),'presentation',23);
});

test('unavailable data, malformed terms, wrong positions and limits remain distinct',()=>{
  const bad={
    'common-short':['insufficient',11],'keep-left-short':['insufficient',15],
    'compare-short':['insufficient',19],'empty-tree':['insufficient',11],
    'wrong-reverse':['distinct',16],'wrong-root':['presentation',23],
    'wrong-branch':['distinct',17],'wrong-boundary':['distinct',15],
    'wrong-closure':['syntax',15],'empty-list':['syntax',1],'long-address':['limit',1],
    'unformed':['unformed',15],'common-parameters-wrong':['distinct',15]
  };
  for(const [k,[code,line]] of Object.entries(bad))error(samples[k],code,line);
  error(leaves.split('tree Right')[0],'insufficient');
  error(closed.replace('left=[p]','left=[q]'),'syntax');
  error(closed.replace('same=A','same=A, axis=2'),'syntax');
  error(closed.replace('same=A, left=[p], right=[p]','left=side(A,[p]), right=side(A,[p])'),'syntax');
  error(leaves.replace('leaf(r)','leaf(compose(r,l,axis=0))'),'unformed');
  error(leaves.replace('a = leaf(l)','a = leaf(l)\n    extra = leaf(r)'),'syntax');
  error(leaves.replace('cell','globalThis.process.exit'),'syntax');
});

test('formatting preserves original scope, comments, declaration and branch order',()=>{
  const raw='// sample\r\n'+leaves.replace('leaf(r)','leaf(\n  r) # right').replace('identity(A)','I(A)');
  const clean=format(raw);
  assert.ok(clean.includes('# right'));
  assert.equal(format(clean),clean);
  assert.deepEqual(read(raw).dag,read(leaves).dag);
  const alias=samples.compare.replace('tree Base {','let a0 = x\n\ntree Base {').replace('node(x, same=y','node(a0, same=y');
  assert.deepEqual(read(alias).dag,read(samples.compare).dag);
});

test('replay requires the complete ordered ground proof and fresh head checks',()=>{
  const p=parse(leaves),{inputCertificate}=build(p,fresh());
  const altered=structuredClone(inputCertificate);
  altered.answers.pop();
  assert.throws(()=>replay(p,fresh(),altered),e=>e.code==='certificate');
  assert.throws(()=>replay(parse(samples['wrong-boundary']),fresh(),inputCertificate),e=>e.code==='certificate');
  const fake={...p,refs:{...p.refs,y:'z'}};
  assert.equal(replay(fake,fresh(),inputCertificate).y,build(p,fresh()).request.y);
});
