import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDomains,domainSamples} from '../src/shiros/apps/web/shirlean/domain-code.mjs';
import {domainRecord} from '../src/shiros/apps/web/shirlean/axis-domains.mjs'; // Only supplies the records under test.
import {auditDomains} from '../src/shiros/apps/web/shirlean/domain-audit.mjs';

const clone=x=>JSON.parse(JSON.stringify(x));
const same=assert.deepStrictEqual;
function run(source,key='base',separate=true) {
  const r=domainRecord(source,key,separate),copy=clone(r),a=auditDomains(copy);
  same(copy,r); same(a.ok,true);
  same(a.checks,r.report.rows.length+(r.report.kind==='pair'?3:1));
  assert.ok(a.merges<=(a.cells-1)*a.checks&&a.extra<=3*a.merges);
  same(a.maximal,r.report.maximal);same(a.groups,r.report.groups);
  same(a.witness.ok,r.witness.ok);
  if(a.witness.ok) same(a.witness.formed,r.witness.rows.flatMap((row,i)=>row.ok?[i]:[]));
  return {r,a};
}
function reject(r,f,code='mismatch') {
  const x=clone(r);f(x);
  assert.throws(()=>auditDomains(x),{code});
}
const held='height=2\nsame(x0,c(2,x1,x1))\nA=c(1,x0,x1)\nB=x0';
const hidden='height=1\nsame(x0,c(1,x1,x2))\nsame(x1,c(1,x2,x0))\nA=x2';
const raised='mode=raw\nheight=1\nx1=input(2)\nA=lift(x0)\nB=x1';
const two='height=2\nA=c(2,x0,x1)\nB=c(1,x0,x1)';
const fixed='height=1\nsame(x0,x1)\nA=c(1,x0,e(1))\nB=c(1,x1,e(1))';
const neck='height=2\nA=face(1,c(1,e(2),c(2,e(2),e(2))))\nB=e(1)';

test('SM72.2–6 · all projections, repeated letters, cycles, root and height clashes',()=>{
  const a=run(held,0);
  same(a.a.witness.ok,false);
  same(a.r.report.base.dimension,2);
  same(a.r.report.rows[0].reason.height,1);
  same(run(hidden).r.report.base.reason.code,'occurs');
  same(run('A=c(1,x0,c(2,x0,x1))',0).r.witness.ok,false);
  same(run('same(x0,e(1))\nA=x0').r.report.base.reason.code,'depth');
  same(run('mode=raw\nA=lift(c(2,x0,x0))\nB=c(3,lift(x0),lift(x0))','equal').r.witness.reason.code,'root');
  const masked=run(neck);
  same(masked.a.witness.formed,[1]);same(masked.r.witness.rows[0].failed,2);
  same(masked.r.report.rows[0].ok,false);
  const unused=run('bad=c(1,x0,c(2,x0,x1))\nx2=input(3)\nA=z');
  same(unused.r.report.base.dimension,7);same(unused.r.report.base.ok,true);
  same(run('height=0\nA=x0\nB=z','both').r.report.both.dimension,0);
});

test('SM72.9–10,19a · different root groups can have the same residual word',()=>{
  const a=run(fixed);
  same(a.r.report.base.equal,true);same(a.r.report.base.dimension,1);
  same(a.r.witness.rows[0].id,a.r.witness.rows[1].id);
  const b=run(raised,'both',true),c=run(raised,'equal',true);
  same(b.r.report.both.equal,false);same(b.r.report.equal.equal,true);
  same(c.r.report.equal.dimension,1);
  same(b.r.witness.marked,true);
  const m=run(two,0,false),s=run(two,0,true);
  same(m.a.witness.formed,[0,1]);same(s.a.witness.formed,[0]);
  same(run('mode=raw\nA=face(1,lift(x0))\nB=x0').r.report.base.equal,true);
  const raw='mode=raw\nheight=1\nsame(lift(x0),lift(c(1,x1,x1)))\nA=x0';
  same(run(raw).r.report.base.dimension,1);
});

test('SM72.13–17 · check every sample, both filling modes and 132 bracketings',()=>{
  for(const [,s] of domainSamples) {
    const p=parseDomains(s),keys=['base',...p.reads.keys(),...(p.kind==='pair'?['both','equal']:[])];
    for(const k of keys) for(const sep of [false,true]) run(s,k,sep);
  }
  const w=run(domainSamples[3][1]);
  same(w.r.report.base.forces,[1,2,3]);same(w.a.maximal,[1]);
  const long='height=3\nword=chain(x0,1,x1,2,x2,3,x3,1,x4,2,x5,3,x6)';
  same(run(long).a.rows,132);
  same(run(long,131,false).a.rows,132);
  same(run('word=chain(e(2),1,c(2,e(2),e(2)))').a.maximal,[]);
});

test('direct finite table of closed two-level inputs, without either symbolic algorithm',()=>{
  const I=x=>'I('+x+')',C=(k,x,y)=>'C'+k+'('+x+','+y+')',e=I('z'),E=I(e),L=C(1,e,e);
  const values=[[E,e],[C(1,E,E),e],[C(2,E,E),L],[I(L),L]];
  const first=(a,b)=>a[1]===b[1]?C(1,a[0],b[0]):null;
  const reads=[
    ['x0',a=>a[0]],['x1',(_,b)=>b[0]],
    ['lift(face(1,x0))',a=>I(a[1])],
    ['c(1,x0,x1)',first],['c(2,x0,x1)',(a,b)=>C(2,a[0],b[0])],
    ['face(1,c(1,lift(x0),lift(x1)))',(a,b)=>a[0]===b[0]?a[0]:null],
    ['face(1,c(2,lift(x0),lift(x1)))',first]
  ];
  const guards=[['',()=>true],['same(face(1,x0),face(1,x1))',(a,b)=>a[1]===b[1]],
    ['same(x0,lift(face(1,x1)))',(a,b)=>a[0]===I(b[1])]];
  let trials=0;
  for(const [left,f] of reads) for(const [right,h] of reads) for(const [guard,g] of guards) {
    const source=['mode=raw','height=2','x0=input(2)','x1=input(2)',guard,'A='+left,'B='+right].join('\n');
    const {r:{report:q}}=run(source);
    for(const a of values) for(const b of values) if(g(a,b)) {
      const out=[f(a,b),h(a,b)];
      for(const row of [q.base,...q.rows.filter((_,i)=>out[i]),...(out.every(Boolean)?[q.both]:[])]) {
        assert.ok(row.ok);
        for(const j of row.forces) assert.ok(out[j]);
        if(row.equal) assert.ok(out[0]&&out[0]===out[1]);
      }
      if(out[0]&&out[0]===out[1]) assert.ok(q.equal.ok);
      trials++;
    }
  }
  same(trials,1372);
});

test('reject mutated judgments, blank sets, bindings, equivalence groups and maximal domains',()=>{
  const a=run(fixed).r;
  for(const f of [
    x=>x.report.mode='raw',x=>x.report.labels.reverse(),x=>x.report.names[0][1]++,
    x=>x.report.base.ok=false,x=>x.report.base.dimension++,x=>x.report.rows[0].forces.pop(),
    x=>x.report.base.equal=false,x=>x.report.both.equal=false,x=>x.report.equal.equal=false,
    x=>x.report.rows[0].expr='z',x=>x.report.groups[0].pop(),x=>x.report.maximal.push(1),
    x=>x.report.base.bindings[0][1]='e(1)',x=>x.report.base.free[0]='x95[1]',
    x=>x.report.both.bindings[0][0]=x.report.both.free[0],
    x=>x.report.source+=' ',x=>x.key=12,x=>x.separate='true'
  ]) reject(a,f);
  const b=run(held,0).r;
  for(const f of [
    x=>x.report.rows[0].ok=true,x=>x.report.rows[0].reason.height=0,
    x=>x.report.rows[0].reason.code='depth',x=>x.report.rows[0].forces.push(1),
    x=>x.witness.ok=true,x=>x.witness.reason.left='z'
  ]) reject(b,f);
  const c=run('A=c(1,x0,c(2,x0,x1))\nB=x4',0).r;
  // An unrelated letter of the right height is no evidence for a cycle.
  reject(c,x=>{x.report.rows[0].reason.left=x.witness.reason.left='x4[1]'});
  const d=run('same(x0,e(2))\nsame(x0,c(1,x1,x1))\nA=c(2,x1,x1)').r;
  reject(d,x=>{x.report.base.reason.right=x.witness.reason.right='c(2, x1[2], x1[2])'});
});

test('reject forged fillings, including malformed inner seams and changed first failures',()=>{
  const r=run(two,0,true).r;
  for(const f of [
    x=>x.witness.vars[0].name='x9',x=>x.witness.vars[0].value='wrong',x=>x.witness.vars[0].tree=null,
    x=>x.witness.marked=false,x=>x.witness.rows[0].face=null,
    x=>x.witness.rows[0].tree='z',x=>x.witness.rows[0].code='z',
    x=>x.witness.rows[1].ok=true,x=>x.witness.rows[1].failed++,
    x=>x.witness.rows[1].axis=2,x=>x.witness.rows[1].left='z',
    x=>x.witness.rows[1].second=x.witness.rows[1].first,
    x=>x.witness.rows[1].first=null,x=>delete x.witness.vars[0]
  ]) reject(r,f);
  const a=run(fixed).r;
  reject(a,x=>x.witness.rows[1].id++);
  const b=run(raised).r;
  reject(b,x=>x.witness.rows[1].id=x.witness.rows[0].id);
  const e=['I',['I','z']],u=[2,e,e];
  const unused=run('x0=input(2)\nA=e(2)').r;
  reject(unused,x=>x.witness.vars[0].tree=[1,e,u]);
  reject(unused,x=>x.witness.vars[0].tree=['I',[1,['I','z'],['I','z']]]);
  const lifted=run('mode=raw\nx0=input(2)\nA=e(2)').r;
  reject(lifted,x=>x.witness.vars[0].tree=[2,u,[1,e,u]]);
  // A minimum filling can accidentally form more than is forced.
  const m=run(two,0,false).r;
  reject(m,x=>x.separate=true);
});

test('limits are neither an accepted proof nor an empty domain',()=>{
  const rows=['height=1'];
  for(let i=0;i<30;i++) rows.push('same(x'+i+',c(1,x'+(i+1)+',x'+(i+1)+'))');
  const record=domainRecord(rows.concat('A=x0').join('\n'),0,false);
  same(record.witness.vars[0].tree,null);
  assert.throws(()=>auditDomains(record),{code:'limit'});
  const a=run(two).r;
  reject(a,x=>x.source='height=13\nA=x0','limit');
  reject(a,x=>x.source='A=unknown(x0)','syntax');
  const names=['v0=e(1)'];
  for(let i=1;i<=10;i++) names.push('v'+i+'=c(1,v'+(i-1)+',v'+(i-1)+')');
  const covered=run(names.concat('A=v10').join('\n')).r;
  same(covered.witness.rows[0].tree,null); // Fully recoverable from the actual inputs.
});

if(process.env.DOMAIN_AUDIT_DEEP==='1') {
  test('3,500 deterministic mixed problems in each of five scopes',()=>{
    let seed=88315,checked=0,empty=0;
    const rand=n=>(seed=seed*16807%2147483647)%n;
    for(let i=0;i<3500;i++) {
      const mode=rand(2)?'raw':'flat',d=1+rand(4),n=1+rand(5);
      function term(h,b=3) {
        if(h===0||!b||rand(5)===0) {
          if(rand(6)===0) return 'e('+h+')';
          const x='x'+rand(n);
          return h===d?x:'face('+(d-h)+','+x+')';
        }
        if(h<d&&rand(3)===0) return 'face(1,'+term(h+1,b-1)+')';
        if(mode==='raw'&&rand(3)===0) return 'lift('+term(h-1,b-1)+')';
        return 'c('+(1+rand(h))+','+term(h,b-1)+','+term(h,b-1)+')';
      }
      const rows=['mode='+mode,'height='+d];
      for(let j=0,k=rand(4);j<k;j++) {
        const h=1+rand(d);
        rows.push(rand(4)?'same('+term(h,2)+','+term(rand(10)?h:rand(d+1),2)+')':'need('+term(h,2)+')');
      }
      const h=1+rand(d);
      rows.push('A='+term(h),'B='+term(rand(5)?h:rand(d+1)));
      const source=rows.join('\n');
      for(const key of ['base',0,1,'both','equal']) {
        const r=domainRecord(source,key,!!rand(2));
        const a=auditDomains(r);
        checked++;
        if(!a.witness.ok) empty++;
      }
    }
    same([checked,empty],[17500,11623]);
  });
}

