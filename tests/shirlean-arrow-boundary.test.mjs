// Independent finite examples for SM93. No imports from either search module.
import assert from 'node:assert/strict';
import test from 'node:test';
import {check, replay} from '../src/shiros/apps/web/shirlean/index.mjs';

const clone = value => JSON.parse(JSON.stringify(value));
const answer = certificate => certificate.answers.find(a => a.arrow || a.noArrow);
const results = checked => checked.rows.filter(row => row.arrowProof).map(row => row.arrowProof);

function checked(source) {
  const r = check(source);
  assert.ok(r.ok, JSON.stringify(r.issue));
  const played = replay(source, clone(r.certificate));
  assert.ok(played.ok, JSON.stringify(played.issue));
  assert.deepEqual(results(played), results(r));
  return r;
}
function tamper(cert, mutate) {
  const changed = clone(cert);
  mutate(answer(changed), changed);
  const result = replay(cert.source, changed);
  assert.equal(result.ok, false, String(mutate));
  assert.ok(['certificate','distinct'].includes(result.issue.code), JSON.stringify(result.issue));
  return result.issue;
}
function cycle(p,q,a,b,goal='findArrow(a0,b0)') {
  const lines = ['let o=cell()'];
  for (const [letter,len] of [['a',p],['b',q]]) {
    for (let i=0;i<len;i++) lines.push('let '+letter+i+'=arrow(o,o)');
    for (let i=0;i<len;i++) {
      const next = letter+((i+1)%len);
      lines.push('assume '+letter+i+'==compose('+next+','+next+')');
    }
  }
  for (let h=0;h<2;h++) lines.push('let h'+h+'=arrow(a'+a+',b'+b+')');
  lines.push(goal);
  return lines.join('\n');
}

// This oracle reads two residue counters, never an arrow table.
function firstHit(p,q,a,b) {
  for (let l=0;l<p*q;l++) if (l%p===a && l%q===b) return l;
  return Infinity;
}

test('SM93.30 all 196 pairs of residues at periods 2 through 5 agree with counters and replay', () => {
  let cases=0;
  for (let p=2;p<=5;p++) for (let q=2;q<=5;q++) {
    for (let a=0;a<p;a++) for (let b=0;b<q;b++) {
      const expected=firstHit(p,q,a,b);
      const query=checked(cycle(p,q,a,b));
      const [result]=results(query);
      assert.equal(result.found, Number.isFinite(expected), [p,q,a,b].join(','));
      const code=answer(query.certificate);
      if (result.found) {
        assert.equal(code.arrow.length,expected+1);
        assert.equal(code.arrow[0][0],'face');
        for (let i=1;i<=expected;i++) assert.deepEqual(code.arrow[i].slice(0,3),['pair',i-1,i-1]);
      } else {
        const {relation,model}=code.noArrow;
        const actual=new Set(relation.map(([x,y]) => x+','+y));
        const orbit=new Set();
        for (let i=0;i<p*q;i++) orbit.add(model.names[1+(a+i)%p]+','+model.names[1+p+(b+i)%q]);
        assert.deepEqual(actual,orbit);
      }
      cases++;
    }
  }
  assert.equal(cases,196);
});

test('SM93.30 the positive DAG cannot feed its own last step or substitute another phase', () => {
  const source=cycle(7,8,6,7);
  const r=checked(source);
  const [answerRow]=results(r);
  assert.equal(answerRow.program.length,56);
  assert.equal(answerRow.witness,null);
  tamper(r.certificate, ({arrow:p}) => { p.at(-1)[1]=p.length-1; });
  tamper(r.certificate, ({arrow:p}) => { p.at(-1)[2]--; });
  tamper(r.certificate, ({arrow:p}) => { p.at(-1)[4]=p.at(-2)[4]; });
  tamper(r.certificate, ({arrow:p}) => { p.shift(); });
  assert.equal(replay(cycle(7,8,6,6),r.certificate).ok,false);
  const named=check(cycle(7,8,6,7,'let w=findArrow(a0,b0)'));
  assert.equal(named.ok,false);
  assert.equal(named.issue.code,'limit');
  assert.equal(named.certificate,undefined);
});

test('SM93.30 an orbit without the target needs every reachable pair in the negative certificate', () => {
  const r=checked(cycle(4,6,1,0,'noArrow(a0,b0)'));
  const {noArrow:d}=answer(r.certificate);
  assert.equal(d.relation.length,12);
  for (let i=0;i<d.relation.length;i++) {
    const issue=tamper(r.certificate, ({noArrow:n}) => { n.relation.splice(i,1); });
    assert.match(issue.message,/两面|同轴/);
  }
  tamper(r.certificate, ({noArrow:n}) => { n.model.products[0][3]=n.model.products[1][3]; });
  tamper(r.certificate, ({noArrow:n}) => { n.relation.push([n.model.names[1],n.model.names[5]]); });
});

test('SM93.11 a two-cell quotient table suffices even though it identifies two primitive names', () => {
  const source=['let o=cell()','let p=arrow(o,o)','let q=arrow(o,o)','noArrow(p,q)'].join('\n');
  const r=checked(source);
  const cert=clone(r.certificate);
  const table=answer(cert).noArrow;
  table.model={faces:[[0,0],[0,0]],names:[0,0,1],lifts:[],products:[]};
  table.relation=[];
  const played=replay(source,cert);
  assert.ok(played.ok,JSON.stringify(played.issue));
  assert.equal(results(played)[0].model.faces.length,2);
  tamper(cert, ({noArrow:n}) => { n.model.names[2]=0; });
  tamper(cert, ({noArrow:n}) => { n.model.faces[1]=[1,1]; });
  tamper(cert, ({noArrow:n}) => { n.relation.push([0,1]); });
});

test('SM93.2 a missing B entry is inherited only as a face, never as equality of the two terms', () => {
  const source=[
    'let p,q,z=cells()', 'let a=arrow(p,q)', 'let w=arrow(a,z)',
    'prove boundary(z,p,q)', 'separate(z,a)', 'findArrow(a,z)',
    'noArrow(z,a)', 'findArrow(p,q)', 'noArrow(q,p)'
  ].join('\n');
  const r=checked(source);
  assert.deepEqual(results(r).map(x => x.found),[true,false,true,false]);
  const table=r.certificate.answers.find(x=>x.noArrow).noArrow.model;
  const [p,q,z,a]=table.names;
  assert.notEqual(z,a);
  assert.deepEqual(table.faces[z],[p,q]);
  assert.deepEqual(table.faces[a],[p,q]);
  const bad=clone(r.certificate);
  bad.answers.find(x=>x.noArrow).noArrow.model.faces[z]=[p,p];
  const failed=replay(source,bad);
  assert.equal(failed.ok,false);
  assert.match(failed.issue.message,/球状/);
});

test('SM93.26 the last pair in the depth example remains distinct, including N=2', () => {
  for (const n of [2,3,4,7,11]) {
    const lines=['let x=cell()'];
    for (let i=1;i<=n-2;i++) lines.push('assume source(x,'+i+')==target(x,'+i+')');
    lines.push('let a=source(x,'+(n-2)+')','let v=target(x,'+(n-1)+')',
      'assume source(x,'+(n-1)+')==a','separate(a,v)','findArrow(a,v)','noArrow(v,a)',
      'let w=findArrow(v,v)','prove w==identity(v)');
    const r=checked(lines.join('\n'));
    assert.deepEqual(results(r).map(x => x.found),[true,false,true]);
    const table=results(r)[1].model;
    assert.equal(table.faces.length,n+1);
    assert.deepEqual(table.faces[results(r)[1].left],table.faces[results(r)[1].right]);
  }
});

test('SM93.27 a shared outer source is valid even when neither inner face alone spans both ends', () => {
  const source=[
    'let f,g=cells()', 'assume target(f,2)==source(g,2)',
    'let a=source(f,2)','let b=target(f,2)','let c=target(g,2)',
    'separate(a,b)','separate(b,c)','separate(a,c)',
    'let h=source(compose(g,f,axis=2))','prove boundary(h,a,c)',
    'prove h==compose(source(g),source(f))','findArrow(a,c)','noArrow(c,a)'
  ].join('\n');
  const r=checked(source);
  assert.deepEqual(results(r).map(x=>x.found),[true,false]);
  assert.equal(results(r)[1].model.products.length,0);
  const wrong=check(source.replace('assume target(f,2)==source(g,2)\n',''));
  assert.equal(wrong.ok,false);
  assert.equal(wrong.issue.code,'unformed');
});

test('SM93.28 an alternating path outside the two endpoint records supplies neither directed arrow', () => {
  const source=[
    'let o=cell()', 'let a=arrow(o,o)','let b=arrow(o,o)','let c=arrow(o,o)',
    'let h=arrow(a,b)','let k=arrow(c,b)','let u=compose(a,a)','let v=compose(c,c)',
    'noArrow(u,v)','noArrow(v,u)','let z=compose(b,b)',
    'prove boundary(compose(h,h,axis=2),u,z)',
    'prove boundary(compose(k,k,axis=2),v,z)',
    'findArrow(u,z)','findArrow(v,z)'
  ].join('\n');
  const r=checked(source);
  assert.deepEqual(results(r).map(x=>x.found),[false,false,true,true]);
  assert.deepEqual(results(r).slice(0,2).map(x=>x.model.products.length),[2,2]);
});

test('SM93.27 one source above a chain realizes the n separately distributed faces', () => {
  for (const n of [2,3,5,10,16]) {
    const lines=['let '+Array.from({length:n},(_,i)=>'f'+i).join(',')+'=cells()'];
    for(let i=1;i<n;i++) lines.push('assume target(f'+(i-1)+',2)==source(f'+i+',2)');
    lines.push('let A0=f0','let B0=source(f0)');
    for(let i=1;i<n;i++) {
      lines.push('let A'+i+'=compose(f'+i+',A'+(i-1)+',axis=2)');
      lines.push('let B'+i+'=compose(source(f'+i+'),B'+(i-1)+')');
    }
    const last='f'+(n-1);
    lines.push('let w=source(A'+(n-1)+')',
      'prove w==B'+(n-1),
      'prove boundary(w,source(f0,2),target('+last+',2))',
      'findArrow(source(f0,2),target('+last+',2))');
    const r=checked(lines.join('\n'));
    const code=answer(r.certificate).arrow;
    assert.equal(code.filter(s=>s[0]==='face').length,n);
    assert.equal(code.filter(s=>s[0]==='then').length,n-1);
    assert.equal(code.length,2*n-1);
  }
});
