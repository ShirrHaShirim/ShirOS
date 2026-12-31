import test from 'node:test';
import assert from 'node:assert/strict';
import {isCommonCandidateSource as isSource,parseCommonCandidateSource as parse,
  formatCommonCandidateSource as format} from '../src/shiros/apps/web/shirlean/common-candidate-source.mjs';
import {commonGroundProgram as program,replayCommonCandidateInput as replay} from '../src/shiros/apps/web/shirlean/common-candidate-input.mjs';
import {buildCommonCandidateInput as build} from '../src/shiros/apps/web/shirlean/common-candidate-build.mjs';
import {budget} from '../src/shiros/apps/web/shirlean/record-native.mjs';
import {createCommonSession} from '../src/shiros/apps/web/shirlean/common-weak.mjs';

const samples={
  "common": "commonCandidate graded common(x, y, z, Left, Right) cut 2\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet p = bridge(identity(A), compose(y, x))\nlet q = bridge(identity(B), compose(x, z))\nlet ll = bridge(compose(p, l), identity(compose(y, x)))\nlet lr = bridge(compose(l, p), identity(identity(A)))\nlet rl = bridge(compose(q, r), identity(compose(x, z)))\nlet rr = bridge(compose(r, q), identity(identity(B)))\n\ntree Left {\n    a = node(l, same=p, left=[b], right=[c])\n    b = leaf(ll)\n    c = leaf(lr)\n}\n\ntree Right {\n    d = node(r, same=q, left=[e], right=[f])\n    e = leaf(rl)\n    f = leaf(rr)\n}\n",
  "keep-left": "commonCandidate graded keepLeft(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet v = bridge(identity(B), compose(x, z))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = reverse(r, v)\n}\n",
  "keep-right": "commonCandidate graded keepRight(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet v = bridge(identity(A), compose(y, x))\n\ntree Left {\n    a = reverse(l, v)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "transport": "commonCandidate graded transport(x, y, z, Base, Change) cut 1\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet yl = bridge(compose(y, x), identity(A))\nlet yr = bridge(compose(x, y), identity(B))\nlet zl = bridge(compose(z, x), identity(A))\nlet zr = bridge(compose(x, z), identity(B))\nlet d = bridge(z, y)\n\ntree Base {\n    a = node(x, same=y, left=[b], right=[c])\n    b = leaf(yl)\n    c = leaf(yr)\n}\n\ntree Change {\n    g = leaf(d)\n}\n",
  "compare": "commonCandidate graded compare(x, y, z, Base, Other) cut 0\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet yl = bridge(compose(y, x), identity(A))\nlet yr = bridge(compose(x, y), identity(B))\nlet zl = bridge(compose(z, x), identity(A))\nlet zr = bridge(compose(x, z), identity(B))\nlet rev = bridge(identity(B), compose(x, y))\n\ntree Base {\n    a = node(x, same=y, left=[b], right=[c])\n    b = leaf(yl)\n    c = reverse(yr, rev)\n}\n\ntree Other {\n    a = node(x, same=z, left=[b], right=[c])\n    b = leaf(zl)\n    c = leaf(zr)\n}\n",
  "zero": "commonCandidate graded common(x, y, z, Left, Right) cut 0\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "bridge-zero": "commonCandidate graded common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(0)\nlet x = bridge(A, B)\nlet y = bridge(B, A)\nlet z = bridge(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "insufficient": "commonCandidate graded common(x, y, z, Left, Right) cut 2\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "bad-scope": "commonCandidate graded common(x, y, z, Left, Right) cut 1\n\nlet A = cell(0)\nlet x = arrow(A, B)\nlet B = cell(0)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "bad-cycle": "commonCandidate graded common(x, y, z, Left, Right) cut 2\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet p = bridge(identity(A), compose(y, x))\nlet q = bridge(identity(B), compose(x, z))\nlet ll = bridge(compose(p, l), identity(compose(y, x)))\nlet lr = bridge(compose(l, p), identity(identity(A)))\nlet rl = bridge(compose(q, r), identity(compose(x, z)))\nlet rr = bridge(compose(r, q), identity(identity(B)))\n\ntree Left {\n    a = node(l, same=p, left=[a], right=[c])\n    c = leaf(lr)\n}\n\ntree Right {\n    d = node(r, same=q, left=[e], right=[f])\n    e = leaf(rl)\n    f = leaf(rr)\n}\n",
  "bad-axis": "commonCandidate graded common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x, axis=2), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "bad-face": "commonCandidate graded common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(0)\nlet f = source(A)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "limit": "commonCandidate graded common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(9007199254740991)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "parameters": "commonCandidate graded common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left(v=l) {\n    a = leaf(v)\n}\n\ntree Right(v=r) {\n    b = leaf(v)\n}\n",
  "high": "commonCandidate graded common(x, y, z, Left, Right) cut 2\n\nlet A, B = cells(3)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet p = bridge(identity(A), compose(y, x))\nlet q = bridge(identity(B), compose(x, z))\nlet ll = bridge(compose(p, l), identity(compose(y, x)))\nlet lr = bridge(compose(l, p), identity(identity(A)))\nlet rl = bridge(compose(q, r), identity(compose(x, z)))\nlet rr = bridge(compose(r, q), identity(identity(B)))\n\ntree Left {\n    a = node(l, same=p, left=[b], right=[c])\n    b = leaf(ll)\n    c = leaf(lr)\n}\n\ntree Right {\n    d = node(r, same=q, left=[e], right=[f])\n    e = leaf(rl)\n    f = leaf(rr)\n}\n",
  "leaves": "commonCandidate graded common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "shared": "commonCandidate graded common(x, x, x, Left, Right) cut 2\n\nlet A = cell(0)\nlet x = identity(A)\nassume compose(x, x) == x\nlet l = identity(x)\nassume compose(l, l) == l\n\ntree Left(v=l) {\n    a = node(v, same=v, left=[b], right=[b])\n    b = leaf(identity(v))\n}\n\ntree Right {\n    c = node(l, same=l, left=[d], right=[d])\n    d = leaf(identity(l))\n}\n",
  "bad-equation": "commonCandidate graded common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(0)\nassume A == identity(A)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "bad-parameter": "commonCandidate graded common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left(unused=source(A)) {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "bad-root": "commonCandidate graded common(A, A, A, Left, Right) cut 1\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "bad-branch": "commonCandidate graded common(x, y, z, Left, Right) cut 2\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet p = bridge(identity(A), compose(y, x))\nlet q = bridge(identity(B), compose(x, z))\nlet ll = bridge(compose(p, l), identity(compose(y, x)))\nlet lr = bridge(compose(l, p), identity(identity(A)))\nlet rl = bridge(compose(q, r), identity(compose(x, z)))\nlet rr = bridge(compose(r, q), identity(identity(B)))\n\ntree Left {\n    a = node(l, same=p, left=[c], right=[b])\n    b = leaf(ll)\n    c = leaf(lr)\n}\n\ntree Right {\n    d = node(r, same=q, left=[e], right=[f])\n    e = leaf(rl)\n    f = leaf(rr)\n}\n",
  "bad-bridge": "commonCandidate graded common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(1)\nlet x = bridge(A, B)\nlet y = bridge(B, A)\nlet z = bridge(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "zero-axis": "commonCandidate graded common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(0)\nlet zero = compose(A, A, axis=0)\nlet x = arrow(zero, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "bad-zero-axis": "commonCandidate graded common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(0)\nlet zero = compose(A, B, axis=0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n",
  "bad-alias": "commonCandidate graded common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet unused = compose(A, x, axis=0)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n"
};
const {leaves,common}=samples;
const bottomless=leaves.replace('graded ','').replace('cells(0)','cells()');
const fresh=p=>createCommonSession(budget({}),p.graded===true);
function run(source) {
  const p=parse(source),s=fresh(p);
  const result=build(p,s);
  s.seal();
  const q=parse(format(source)),s2=fresh(q);
  const other=replay(q,s2,JSON.parse(JSON.stringify(result.inputCertificate)));
  s2.seal();
  assert.deepEqual(other,result.request);
  assert.equal(s2.dim(other.x),s.dim(result.request.x));
  return {p,s,...result};
}
function err(source,code,line) {
  assert.throws(()=>run(source),e=>(!code || e.code===code) && (!line || e.line===line));
}
test('the source selects its mode, old declarations and certificates retain their shape',()=>{
  assert.ok(isSource(leaves));
  const plain=run(bottomless);
  assert.equal(plain.p.graded,undefined);
  assert.equal(plain.request.graded,undefined);
  assert.equal(plain.s.dim(plain.request.x),null);
  assert.ok(!plain.inputCertificate.source.includes('common graded dims'));
  const graded=run(leaves);
  assert.equal(graded.p.graded,true);
  assert.equal(graded.request.graded,true);
  assert.equal(graded.s.dim(graded.request.x),1);
  assert.throws(()=>replay(graded.p,fresh(plain.p),graded.inputCertificate),/分层会话/);
  for(const [p,wrong] of [[graded.p,plain],[plain.p,graded]]) {
    assert.throws(()=>replay(p,fresh(p),wrong.inputCertificate));
  }
  for(const src of [leaves.replace('cells(0)','cells()'),leaves.replace('graded ',''),
    leaves.replace('let A, B = cells(0)','cell A, B')]) err(src,'syntax',3);
});
test('canonical printing preserves grades, local parameters and comments',()=>{
  for(const src of Object.values(samples)) {
    assert.equal(format(src),src);
    assert.equal(format(format(src)),src);
  }
  const messy=samples.parameters.replace('let A, B = cells(0)','let A,B=cells( 0 ) # objects')
    .replaceAll('\n','\r\n');
  const p=run(messy).p;
  assert.ok(format(messy).includes('let A, B = cells(0)  # objects'));
  assert.equal(p.trees[0].nodes[0].main.name,'l');
  assert.equal(p.trees[1].nodes[0].main.name,'r');
  assert.equal(p.ground[0].dim,0);
  for(const d of ['-0','-1','01','0.5','1e2','+1'])err(leaves.replace('cells(0)','cells('+d+')'),'syntax',3);
  err(leaves.replace('cells(0)','cells(9007199254740992)'),'limit',3);
});
test('only actual names are bound to the graded ground certificate, in prefix order',()=>{
  const src=leaves.replace('let x = arrow(A, B)','let actual = A\nlet x = arrow(actual, B)');
  const g=program(parse(src));
  assert.deepEqual([...g.dims],[['A',0],['B',0],['x',1],['y',1],['z',1],['l',2],['r',2]]);
  assert.ok(g.source.startsWith('// common graded dims 0,0,1,1,1,2,2\nlet A, B = cells()'));
  assert.equal(g.source.split('\n').length,g.locations.length);
  assert.equal(g.locations[0].line,1);
  assert.equal(g.locations[1].line,3);
  const many=Array.from({length:100},(_,i)=>'n'+i).join(', ');
  const more=src.replace('let A, B','let '+many+' = cells(8)\nlet A, B');
  const big=program(parse(more));
  assert.deepEqual(big.source.split('\n').slice(0,2),
    ['// common graded dims '+Array(100).fill(8).join(','),'// common graded dims 0,0,1,1,1,2,2']);
  const a=run(src),b=parse(src.replace('cells(0)','cells(3)'));
  assert.throws(()=>replay(b,fresh(b),a.inputCertificate));
  const high=run(b.source);
  assert.equal(high.s.dim(high.request.x),4);
  const manyDecls=run(more);
  assert.equal(manyDecls.s.dim(manyDecls.request.x),1);
});
test('zero-dimensional bridges do not require illegal face comparisons',()=>{
  const src=samples['bridge-zero'],g=program(parse(src));
  assert.ok(g.source.includes('let x = arrow(A, B)'));
  assert.equal(g.source.split(' = bridge(').length-1,2);
  const r=run(src);
  assert.equal(r.s.dim(r.request.R.main),2);
  err(samples['bad-bridge'],'distinct',4);
  const good=src.replace('cells(0)','cells(1)').replace('let x =',
    'assume s(A) == s(B)\nassume t(A) == t(B)\nlet x =');
  const {request,s}=run(good);
  assert.equal(s.dim(request.x),2);
  assert.ok(program(parse(good)).source.includes('let x = bridge(A, B)'));
});
test('all supplied main cells, reverse cells and successors carry their actual dimensions',()=>{
  for(const name of ['common','high','leaves','keep-left','keep-right','transport','compare',
    'parameters','zero','shared','zero-axis']) {
    const {s,request:q,p}=run(samples[name]),root=name==='high'?4:1;
    assert.equal(s.dim(q.x),root);
    assert.equal(s.dim(q.y),root);
    assert.equal(s.dim(q.z??q.u),root);
    function visit(node,d) {
      assert.equal(s.dim(node.main),d);
      if(node.candidate!==null)assert.equal(s.dim(node.candidate),d);
      if(node.left) {visit(node.left,d+1);visit(node.right,d+1);}
    }
    for(const k of p.header.keys.slice(3))visit(q[k],root+Number(!['base','other'].includes(k)));
    if(name==='shared')assert.equal(q.L.left,q.L.right);
  }
});
test('illegal dimensions, unordered names and wrong joins are diagnosed on the source line',()=>{
  for(const [name,code,line] of [
    ['bad-scope','presentation',4],['bad-cycle','presentation',17],['bad-parameter','unformed',10],
    ['bad-face','unformed',4],['bad-root','presentation',1],['bad-axis','unformed',7],
    ['bad-alias','presentation',7],['bad-equation','presentation',4],['bad-branch','distinct',17],
    ['bad-zero-axis','unformed',4],['limit','limit',4],['insufficient','insufficient',11]
  ])err(samples[name],code,line);
  assert.throws(()=>run(samples.insufficient),/深度 0.*深度 1/);
  err(common.replace('cut 2','cut 0').replace('leaf(ll)','leaf(x)'),'presentation',17);
  err(samples['keep-left'].replace('reverse(r, v)','reverse(r, z)'),'presentation');
  err(leaves.replace('let x =','let unused = t(A)\nlet x ='),'unformed',4);
  err(leaves.replace('let x =','let unused = identity(A, times=2)\nlet bad = source(unused, times=3)\nlet x ='),'unformed',5);
  err(leaves.replace('let x =','let high = cell(9007199254740991)\nlet unused = identity(high)\nlet x ='),'limit',5);
});
test('checks all actual arguments and both zero-axis inputs before eliminating abbreviations',()=>{
  for(const op of ['source','target','identity']) {
    const zero=run(leaves.replace('arrow(A, B)','arrow('+op+'(A, times=0), B)'));
    assert.equal(zero.s.dim(zero.request.x),1);
  }
  const {request,s}=run(samples['zero-axis']);
  assert.equal(s.dim(request.x),1);
  const src=leaves.replace('let x =','let unused = compose(source(A), A, axis=0)\nlet x =');
  err(src,'unformed',4);
  const typed=samples['zero-axis'].replace('axis=0','axis=1');
  err(typed,'unformed',4);
  err(leaves.replace('let x =','let a0 = cell(1)\nlet bad = bridge(A, a0)\nlet x ='),'presentation',5);
  err(leaves.replace('let x =','let A = cell(0)\nlet x ='),'presentation',4);
});
