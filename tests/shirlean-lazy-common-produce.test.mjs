import test from 'node:test';
import assert from 'node:assert/strict';
import {checkCommonCandidateSource as check} from '../src/shiros/apps/web/shirlean/common-candidate-check.mjs';
import {replayCommonCandidateSource as replay} from '../src/shiros/apps/web/shirlean/common-candidate-program.mjs';

// The supplied main l (or r), argument x, rule result I(x), and candidate
// y (or z) are congruent but literally distinct. Neither substitution nor
// zero-axis elimination may rewrite the incoming term as the formal result.
function spin(b,main,candidate) {
  return `witness ${b} {
    spectrum Both {
        p = same(L(1, [p]), R(1, [p]))
    }
    corule Spin(v, w) at p {
        require v == w
        require identity(v) == v
        require compose(v, v) == v
        main identity(v)
        L w {
            identity(compose(w, v, axis=0)) => Spin(identity(v), identity(w))
        }
        R w {
            identity(compose(v, w, axis=0)) => Spin(identity(w), identity(v))
        }
    }
    coinduct(${main}, Both, Spin(x, ${candidate}))
}`;
}
function fixture(query,operation='keepLeft') {
  return `commonCandidate lazy ${operation}(x, y, z, A, B) ${query}
let x, y, z, l, r = cells()
assume identity(x) == x
assume compose(x, x) == x
assume y == x
assume z == x
assume l == x
assume r == x
${spin('A','l','y')}
${spin('B','r','z')}`;
}

function prove(source) {
  const a=check(source);
  assert.equal(a.status,'proved',JSON.stringify(a.issue));
  const b=replay(source,structuredClone(a.certificate));
  assert.equal(b.status,'proved',JSON.stringify(b.issue));
  assert.deepEqual(b.certificate,a.certificate);
  return a.certificate.answers[0].proof;
}
function tower(dag,id) {
  let n=0;
  while (dag.terms[id][0]==='I') {
    n++; id=dag.terms[id][1];
  }
  assert.equal(dag.terms[id][0],'name');
  return [dag.terms[id][1],n];
}

test('guarded substitutions preserve every actual slot on one deep retained branch',()=>{
  const tail='LR'.repeat(63)+'R', path='L'+tail;
  const source=fixture('heads ['+path+', L, '+path+']');
  const {bindings:{dag,rows},output}=prove(source);
  const events=rows.filter(r=>r.input===0 && r.stage==='corule');
  assert.equal(events.length,128);
  assert.equal(rows.length,258);
  assert.deepEqual(rows.filter(r=>r.input===1).map(r=>r.address),['','']);
  let a='x',b='y';
  for (const [i,row] of events.entries()) {
    if (tail[i-1]==='R') [a,b]=[b,a];
    assert.equal(row.address,tail.slice(0,i));
    assert.deepEqual(row.params.map(t=>tower(dag,t)),[[a,i],[b,i]]);
    assert.deepEqual(tower(dag,row.main),i?[a,i]:['l',0]);
    assert.deepEqual(tower(dag,row.candidate),[b,i]);
    assert.deepEqual(tower(dag,row.left),[a,i+1]);
    assert.deepEqual(tower(dag,row.right),[b,i+1]);
  }
  const [deep,root,again]=output.readings;
  assert.deepEqual(deep,again);
  assert.deepEqual(tower(output.dag,root.main),['l',0]);
  assert.deepEqual(tower(output.dag,deep.main),[a,127]);
  assert.deepEqual(tower(output.dag,deep.candidate),[b,127]);
  assert.equal(check(fixture('heads ['+path+'L]')).status,'limit');
});

test('two identical main terms retain independent substitutions and candidates',()=>{
  const source=fixture('cut 2','common').replace('coinduct(r,','coinduct(l,');
  const result=check(source);
  assert.equal(result.status,'proved',JSON.stringify(result.issue));
  const {bindings:{rows,dag}}=result.certificate.answers[0].proof;
  const [p,q]=rows.filter(r=>r.stage==='corule');
  assert.equal(p.main,q.main);
  assert.deepEqual(tower(dag,p.candidate),['y',0]);
  assert.deepEqual(tower(dag,q.candidate),['z',0]);
  assert.notEqual(p.right,q.right);
  const changed=structuredClone(result.certificate);
  const [a,b]=changed.answers[0].proof.bindings.rows.filter(r=>r.stage==='corule');
  a.params=b.params;
  assert.equal(replay(source,changed).status,'invalid');
  assert.deepEqual(prove(source),result.certificate.answers[0].proof);
});

test('a producer flip reads inner calls only and preserves the order of composition',()=>{
  const program=`producer F(v) {
    left = G(compose(compose(left(v), flip(left(v))), left(v)))
    right = G(flip(flip(right(v))))
}
producer G(w) {
    left = F(left(w))
    right = G(right(w))
}
witness A = F {`;
  const source=fixture('cut 0').replace('witness A {',program);
  const {bindings:{rows,dag}}=prove(source);
  assert.deepEqual(rows.map(r=>[r.input,r.address,r.rule]),[
    [0,'','Spin'],[0,'','F'],[0,'L','Spin'],[0,'R','Spin'],[1,'','Spin'],[1,'',null]]);
  const [r,f,l]=rows;
  assert.equal(r.right,f.right);
  const [op,k,y,x]=dag.terms[f.left];
  assert.deepEqual([op,k,x],['M',1,l.main]);
  assert.deepEqual(dag.terms[y],['M',1,l.main,l.candidate]);
  const next=prove(source.replace('cut 0','heads [LL, LR]'));
  const [left,right]=next.output.readings;
  const term=i=>next.output.dag.terms[i];
  const [op1,k1,y1,x1]=term(left.candidate);
  assert.deepEqual([op1,k1],['M',1]);
  assert.deepEqual(tower(next.output.dag,y1),['y',1]);
  assert.deepEqual(term(x1),['M',1,term(left.main)[3],y1]);
  assert.deepEqual(tower(next.output.dag,right.candidate),['x',1]);
  assert.deepEqual(next.bindings.rows.filter(r=>r.rule==='G').map(r=>r.address),['L','R']);
});

test('duplicating substitutions share term nodes while depth and missing data stay distinct',()=>{
  const path='L'.repeat(128);
  const plain=fixture('heads ['+path+']');
  const change=s=>plain.replaceAll('Spin(identity(v), identity(w))',s);
  const {bindings:{dag,rows}}=prove(change('Spin(compose(v, v), compose(w, w))'));
  const last=rows.find(r=>r.stage==='corule'&&r.address===path.slice(1));
  let v=last.candidate;
  for (let i=0;i<127;i++) {
    const [op,k,y,x]=dag.terms[v];
    assert.deepEqual([op,k,x],['M',1,y]);
    v=y;
  }
  assert.deepEqual(dag.terms[v],['name','y']);
  assert.ok(dag.terms.length<1000);
  assert.equal(check(change('Spin(identity(v, 4), identity(w, 4))')).status,'limit');
  assert.equal(check(plain.slice(0,plain.indexOf('witness B'))).status,'insufficient');
  const offPath=fixture('cut 0').replace('Spin(identity(w), identity(v))','Spin(identity(w))');
  assert.equal(check(offPath).status,'invalid');
  prove(fixture('cut 0'));
});

const graded=`commonCandidate graded lazy keepLeft(x, x, x, A, B) heads [L, LL, LR, LRL]
let c = cell(3)
let x = identity(c)
producer P(a) {
  left = Q(compose(compose(left(a), flip(left(a))), left(a)))
  right = Q(right(a))
}
producer Q(b) {
  left = Q(left(b))
  right = P(right(b))
}
witness A = P(omegaH(x, x, x))
witness B = omegaJ(x, x, x)`;

test('graded guarded operands and both outputs rise at each selected address',()=>{
  const {output,bindings,inputCertificate}=prove(graded);
  assert.deepEqual(inputCertificate.rules,[null,null]);
  assert.deepEqual(bindings.rows.map(r=>[r.input,r.address,r.rule]),[
    [0,'','P'],[0,'L','Q'],[0,'R','Q'],[0,'RL','Q'],[1,'',null]]);
  for (const [dag,rows,base] of [[output.dag,output.readings,4],[bindings.dag,bindings.rows,5]]) {
    for (const r of rows) {
      const d=base+r.address.length;
      assert.deepEqual([r.main,r.candidate,r.left,r.right].map(i=>dag.dims[i]),[d,d,d+1,d+1]);
    }
  }
  const [L,LL,LR,LRL]=output.readings;
  assert.deepEqual([L.left,L.right,LR.left],[LL.main,LR.main,LRL.main]);
  const bad=graded.replace('omegaH(x, x, x)','omegaH(x, x, c)').replace('cell(3)','cell(0)');
  const invalid=check(bad);
  assert.equal(invalid.issue.code,'unformed');
  assert.equal(invalid.issue.line,bad.split('\n').findIndex(s=>s.startsWith('witness A'))+1);
});

test('a guarded node uses its own candidate and a structural identity at the indicated level',()=>{
  const source=`commonCandidate graded lazy transport(x, x, x, A, B) cut 2
let c = cell(0)
let x = identity(c)
witness A = node(x, x, omegaH(x, x, x), omegaJ(x, x, x))
witness B = identity(x)`;
  const {bindings,output}=prove(source);
  const [base]=bindings.rows, change=bindings.rows.find(r=>r.input===1);
  assert.equal(base.main,base.candidate);
  assert.deepEqual(bindings.dag.terms[change.main],['I',base.main]);
  assert.equal(bindings.dag.dims[base.main],1);
  assert.equal(bindings.dag.dims[change.main],2);
  assert.equal(output.readings.length,7);
  for (const r of output.readings) assert.equal(output.dag.dims[r.main],1+r.address.length);
});
