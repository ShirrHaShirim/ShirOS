import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isOrbitPresentationSource as accepts, parseOrbitPresentationSource as parse,
  formatOrbitPresentationSource as format, orbitPresentationLocation as locate
} from '../src/shiros/apps/web/shirlean/orbit-presentation-source.mjs';

import {solveOrbitPresentation as solve} from '../src/shiros/apps/web/shirlean/orbit-presentation.mjs';
import {verifyOrbitPresentation as verify} from '../src/shiros/apps/web/shirlean/orbit-presentation-verify.mjs';

const samples={
  "full-both-blocked.shir": "orbitPresentation full G <= H\n\npresentation G {\n    name e\n    assume identity(e) == e\n    name x\n    assume x == compose(e, e)\n    assume compose(x, e) == e\n    assume compose(e, x) == e\n    root e\n}\n\npresentation H {\n    name e\n    assume identity(e) == e\n    name x\n    root e\n}\n",
  "full-left-blocked.shir": "orbitPresentation full G <= H\n\npresentation G {\n    name e\n    assume identity(e) == e\n    name x\n    assume x == compose(e, e)\n    assume compose(x, e) == e\n    assume compose(e, x) == e\n    root e\n}\n\npresentation H {\n    name e\n    assume identity(e) == e\n    assume compose(e, e) == e\n    root e\n}\n",
  "full-no.shir": "orbitPresentation full Pair <= Empty\n\npresentation Pair {\n    name a, b\n    assume identity(a) == b\n    assume identity(b) == a\n    assume compose(a, a) == a\n    root a\n}\n\npresentation Empty {\n    name e\n    assume identity(e) == e\n    root e\n}\n",
  "full-right-blocked.shir": "orbitPresentation full G <= H\n\npresentation G {\n    name e\n    assume identity(e) == e\n    assume compose(e, e) == e\n    root e\n}\n\npresentation H {\n    name e\n    assume identity(e) == e\n    name x\n    root e\n}\n",
  "full-yes.shir": "orbitPresentation full Lift <= Fixed\n\npresentation Lift {\n    name e\n    assume identity(e) == e\n    assume compose(e, e) == e\n    name x\n    let w = compose(e, e, axis=2)\n    assume x == w\n    root x\n}\n\npresentation Fixed {\n    name e\n    assume identity(e) == e\n    assume compose(e, e) == e\n    root e\n}\n",
  "member-constant.shir": "orbitPresentation member Constant\n\npresentation Constant {\n    name e\n    assume identity(e) == e\n    assume compose(e, e) == e\n    root e\n}\n\nsequence {\n    prefix []\n    block [1]\n    step 0\n}\n",
  "member-no.shir": "orbitPresentation member G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    assume compose(e, e) == e\n    name x\n    let w = compose(e, e, axis=2)\n    assume x == w\n    root identity(x)\n}\n\nsequence {\n    prefix [2]\n    block [4]\n    step 1\n}\n",
  "member-yes.shir": "orbitPresentation member G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    assume compose(e, e) == e\n    name x\n    let w = compose(e, e, axis=2)\n    assume x == w\n    root identity(x)\n}\n\nsequence {\n    prefix [3]\n    block [4]\n    step 1\n}\n",
  "minimum-axis-zero-invalid.shir": "orbitPresentation minimum G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    root compose(e, compose(e, e), axis=0)\n}\n",
  "minimum-blocked.shir": "orbitPresentation minimum G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    name x\n    assume x == compose(e, e)\n    assume compose(x, e) == e\n    assume compose(e, x) == e\n    root e\n}\n",
  "minimum-early-root.shir": "orbitPresentation minimum Original\n\npresentation Original {\n    name e\n    assume identity(e) == e\n    assume compose(e, e) == e\n    let chosen = e\n    let later = compose(e, e, axis=2)\n    root chosen\n}\n",
  "minimum-future-invalid.shir": "orbitPresentation minimum G\n\npresentation G {\n    name e\n    assume identity(e) == x\n    name x\n    root x\n}\n",
  "minimum-no.shir": "orbitPresentation minimum G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    name x\n    assume x == compose(e, e)\n    root x\n}\n",
  "minimum-order-invalid.shir": "orbitPresentation minimum G\n\npresentation G {\n    name e\n    let square = compose(e, e)\n    assume identity(e) == e\n    assume square == e\n    root compose(e, square, axis=0)\n}\n",
  "minimum-ordered.shir": "orbitPresentation minimum G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    let square = compose(e, e)\n    assume square == e\n    root compose(e, square, axis=0)\n}\n",
  "minimum-self-invalid.shir": "orbitPresentation minimum Circular\n\npresentation Circular {\n    name e\n    assume compose(e, e) == e\n    assume identity(e) == e\n    root e\n}\n",
  "minimum-unordered-invalid.shir": "orbitPresentation minimum G\n\npresentation G {\n    name e\n    identity(e) = e\n    root e\n}\n",
  "minimum-unused-let-invalid.shir": "orbitPresentation minimum Unformed\n\npresentation Unformed {\n    name e\n    let unused = compose(e, e)\n    assume identity(e) == e\n    root e\n}\n",
  "minimum-yes.shir": "orbitPresentation minimum G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    assume compose(e, e) == e\n    name x\n    let w = compose(e, e, axis=2)\n    assume x == w\n    root identity(x)\n}\n",
  "ordinary-no.shir": "orbitPresentation ordinary Fixed <= Lift\n\npresentation Fixed {\n    name e\n    assume identity(e) == e\n    assume compose(e, e) == e\n    root e\n}\n\npresentation Lift {\n    name e\n    assume identity(e) == e\n    assume compose(e, e) == e\n    name x\n    let w = compose(e, e, axis=2)\n    assume x == w\n    root x\n}\n",
  "ordinary-yes.shir": "orbitPresentation ordinary Pair <= Empty\n\npresentation Pair {\n    name a, b\n    assume identity(a) == b\n    assume identity(b) == a\n    assume compose(a, a) == a\n    root a\n}\n\npresentation Empty {\n    name e\n    assume identity(e) == e\n    root e\n}\n",
  "replace-cycle.shir": "orbitPresentation replace G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    name x\n    assume s(x) == e\n    assume t(x) == e\n    assume compose(x, e) == x\n}\n",
  "replace-no.shir": "orbitPresentation replace G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    name x\n    assume x == compose(e, e)\n    assume compose(x, e) == e\n    assume compose(e, x) == e\n}\n",
  "replace-two-records.shir": "orbitPresentation replace G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    name x\n    assume x == compose(e, e)\n    name u\n    assume u == compose(x, e)\n    assume u == compose(e, x)\n}\n",
  "replace-unused-let.shir": "orbitPresentation replace Alias\n\npresentation Alias {\n    name e\n    assume identity(e) == e\n    let unused = compose(e, e)\n}\n",
  "replace-unused-name.shir": "orbitPresentation replace G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    name x\n}\n",
  "replace-yes.shir": "orbitPresentation replace G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    name x\n    assume x == compose(e, e)\n}\n"
};
const example=name=>samples[name+'.shir'];
const source=(decl='name e',root='e')=>
  'orbitPresentation minimum G\npresentation G {\n'+decl+'\nroot '+root+'\n}';
function issue(src,code='syntax',line,column) {
  for (const fn of [parse,format]) {
    assert.throws(()=>fn(src),err=>err.name==='ShirLeanIssue' && err.code===code &&
      (line===undefined || err.line===line) && (column===undefined || err.column===column));
  }
}

test('standalone header, comments, line endings and dialect separation',()=>{
  const head='\uFEFF  # 首行\r\n// note\r-- example\n\torbitPresentation minimum G';
  const doc=parse(head+'\npresentation G {\nname e\nroot e\n}');
  assert.ok(accepts(head));
  assert.equal(doc.first,4);
  assert.equal(doc.line,4);
  assert.equal(doc.raw,'\torbitPresentation minimum G');
  for (const text of [null,[],{},'', '# x','orbit minimum G','orbitInput minimum G',
    'orbitPresentationX','name e\norbitPresentation minimum G','orbitPresentation()']) {
    assert.equal(accepts(text),false);
    issue(text);
  }
});

test('every example has a stable binding and source projection',()=>{
  for (const file of Object.keys(samples)) {
    const src=samples[file];
    assert.ok(accepts(src));
    if (file==='minimum-unordered-invalid.shir' || file==='minimum-future-invalid.shir') {
      issue(src,'syntax',5,file.includes('future')?27:5);
      continue;
    }
    const r=parse(src);
    assert.equal(r.kind,'orbit-presentation');
    assert.equal(r.source,src);
    assert.equal(r.question,r.problem);
    assert.equal(format(src),src);
    assert.deepEqual(parse(format(src)).question,r.question);
    for (const key of Object.keys(r.refs)) {
      const p=r.question[key],loc=r.locations[key];
      assert.deepEqual(Object.keys(p).sort(),['declarations','names','root','terms']);
      assert.equal(p.root===null,r.question.mode==='replace');
      for (const field of ['declarations','names','terms']) {
        assert.equal(loc[field].length,p[field].length);
        for (const [index,v] of p[field].entries()) {
          assert.deepEqual(locate(r,{table:key,field,index}),loc[field][index]);
          if (field==='names') continue;
          assert.equal(loc.fields[field][index].length,v.length);
          for (let i=0;i<v.length;i++) {
            assert.deepEqual(locate(r,{table:key,field,index,subindex:i}),loc.fields[field][index][i]);
          }
        }
      }
      const used=new Set();
      const mark=i=>{
        if (used.has(i)) return;
        used.add(i);
        const [op,...args]=p.terms[i];
        for (const j of op==='compose'?args.slice(1):op==='name'?[]:args) {
          assert.ok(j<i);
          mark(j);
        }
      };
      for (const [op,...args] of p.declarations) if (op!=='name') args.forEach(mark);
      if (p.root!==null) mark(p.root);
      assert.equal(used.size,p.terms.length);
    }
  }
});

test('interleaved declarations, retained let, repeated assumptions, early root reference',()=>{
  const src=source('name a, b\nlet old = a\nassume old == b\nname c\nassume old == b\nlet extra = I(c)','old');
  const d=parse(src);
  assert.deepEqual(d.question.A,{names:['a','b','c'],root:0,
    declarations:[['name',0],['name',1],['let',0],['eq',0,1],['name',2],['eq',0,2],['let',4]],
    terms:[['name',0],['name',1],['name',1],['name',2],['I',3]]});
  assert.deepEqual(locate(d,{table:'A',field:'root',index:0}),{line:9,column:1,last:9});
  assert.equal(locate(d,{table:'A',field:'declarations',index:1}).column,9);
  assert.equal(locate(d,{table:'A',field:'declarations',index:3,subindex:2}).column,15);
  assert.deepEqual(d.locations.A.lets.map(x=>x.name),['old','extra']);
  const one=parse(example('minimum-ordered')).question;
  const two=parse(example('minimum-order-invalid')).question;
  assert.notDeepEqual(one.A.declarations,two.A.declarations);
  assert.equal(one.A.declarations[1][0],'eq');
  assert.equal(two.A.declarations[1][0],'let');
});

test('zero axis is retained, positions in multiline calls survive lexing',()=>{
  const src=source('name a,b\nlet pair=compose( // x\n source(a, times = 2),\n target(b), axis = 0)','I(pair)');
  const d=parse(src);
  assert.deepEqual(d.question.A.terms,[['name',0],['s',0],['s',1],['name',1],['t',3],['compose',0,2,4],['I',5]]);
  assert.deepEqual(locate(d,{table:'A',field:'terms',index:5}),{line:4,column:10,last:6});
  assert.deepEqual(locate(d,{table:'A',field:'terms',index:5,subindex:1}),{line:6,column:20,last:6});
  assert.deepEqual(locate(d,{table:'A',field:'terms',index:5,subindex:2}),{line:5,column:2,last:5});
  const nice=format(src);
  assert.ok(nice.includes('identity(pair)') && nice.includes('s(a, times=2)') && nice.includes('// x'));
  assert.equal(format(nice),nice);
  assert.deepEqual(d.question,parse(nice).question);
});

test('mode-specific arity, titles, local names, sequence shape and diagnosis',()=>{
  const pair=example('full-yes'),m=example('member-yes');
  const d=parse(pair);
  assert.deepEqual(d.refs,{A:'Lift',B:'Fixed'});
  assert.equal(d.question.B.names[0],'e');
  assert.deepEqual(locate(d,{table:'B',field:'root'}),d.locations.B.root);
  assert.deepEqual(locate(d,{table:'A',field:'constructor',index:0}),d.locations.header);
  const seq=parse(m);
  assert.deepEqual(seq.question.prefix,[3]);
  assert.deepEqual(seq.question.block,[4]);
  assert.equal(seq.question.step,1);
  assert.equal(locate(seq,{field:'block',index:0}).column,12);
  assert.deepEqual(locate(seq,{field:'step'}),seq.locations.sequence.step);
  assert.equal(parse(m.replace('prefix [3]','prefix []').replace('step 1','step 0')).question.step,0);
  for (const src of [pair.replace('<= Fixed','<= Lift'),pair.replace('<=','=='),
    pair.replace('presentation Fixed','presentation Lift'),pair.replace('root e','root x'),
    pair.replace('full','minimum'),pair.replace('full','whatever'),pair.replace('root x',''),
    source().replace('minimum','replace'),source().replace('minimum','member'),
    source().replace('minimum','ordinary'),m.replace('member','minimum'),
    m.replace('block [4]','block []'),m.replace('step 1','step -1'),
    m.replace('prefix [3]','prefix [0]'),m.replace('step 1','step 01')]) issue(src);
});

test('no undeclared terms, later declarations, unlabelled constraints or code',()=>{
  for (const cls of ['', 'name a\nname a','name a,a','name e\nlet e = e','name a\nlet e = e',
    'name a\nlet q=a\nname q','name e\nlet q=e\nlet q=e','name x\nassume x == e\nname e',
    'name e\nassume e = e','name e\nassume e == e == e','name e\nI(e) == e',
    'name e\nconstraints {\n}', 'name e\nroot e\nname x', 'name e; name x',
    'name e\nlet x = {"op":"name"}']) issue(source(cls));
  for (const arg of ['s(e,0)','t(e,-1)','compose(e,e,01)','compose(e,e,axis=-0)',
    'compose(e,e,times=1)','compose(e,)','I(e,axis=1)','alert(e)','e.constructor',
    'e == e','(e','s[e]','e\nroot e']) issue(source('name e',arg));
  assert.equal(parse(source("name __proto__, constructor, x'","x'")).question.A.root,0);
});

test('resource limits remain separate from a failed mathematical judgment',()=>{
  for (const src of [' '.repeat(65537), '\n'.repeat(1000)+source(), source('name '+'x'.repeat(97)),
    source('name e','I(e, times=48000)'), source('name e','compose(e,e,axis=9007199254740992)'),
    source('name e','('.repeat(281)+'e'+')'.repeat(281)),source('name e','e,'.repeat(6100)+'e')]) issue(src,'limit');
  assert.equal(parse(source('name e','compose(e,e,axis=9007199254740991)')).question.A.terms.at(-1)[1],Number.MAX_SAFE_INTEGER);
});

test('all example judgments, formation positions and proof bindings',()=>{
  const examples={
    'replace-yes':['yes','replace'],
    'replace-no':['no','inflow'],
    'replace-two-records':['no','multiple'],
    'replace-cycle':['no','cycle'],
    'replace-unused-name':['no','missing'],
    'replace-unused-let':['yes','replace'],
    'minimum-yes':['yes','replace'],
    'minimum-no':['no','replace'],
    'minimum-ordered':['yes','replace'],
    'minimum-early-root':['yes','replace'],
    'minimum-blocked':['blocked','inflow'],
    'full-yes':['yes','replace','replace'],
    'full-no':['no','replace','replace'],
    'full-left-blocked':['blocked','inflow','replace'],
    'full-right-blocked':['blocked','replace','missing'],
    'full-both-blocked':['blocked','inflow','missing'],
    'ordinary-yes':['yes','replace','replace'],
    'ordinary-no':['no','replace','replace'],
    'member-yes':['yes','replace'],
    'member-no':['no','replace'],
    'member-constant':['yes','replace'],
    'minimum-future-invalid':['syntax',5],
    'minimum-unordered-invalid':['syntax',5],
    'minimum-order-invalid':['invalid',5],
    'minimum-unused-let-invalid':['invalid',5],
    'minimum-self-invalid':['invalid',5],
    'minimum-axis-zero-invalid':['invalid',6],
  };
  const files=Object.keys(samples).filter(f=>f.endsWith('.shir')).sort();
  assert.deepEqual(files,Object.keys(examples).map(k=>k+'.shir').sort());
  for (const file of files) {
    const key=file.slice(0,-5),src=samples[file];
    const [status,left,right]=examples[key];
    if (status==='syntax') {
      assert.throws(()=>parse(src),e=>e.code===status && e.line===left);

      continue;
    }
    const parsed=parse(src),q=parsed.question;
    const r=solve(q);
    assert.equal(r.status,status,file+' '+r.reason);
    if (status==='invalid') {
      assert.equal(r.ok,false);
      assert.equal(r.answer,undefined);
      const pos=locate(parsed,r.location);
      assert.equal(pos.line,left,file+' '+JSON.stringify(r.location));

      continue;
    }
    assert.equal(r.ok,true,file);
    const checked=verify(parse(format(src)).question,JSON.parse(JSON.stringify(r.certificate)));
    assert.equal(checked.ok,true,file+' '+checked.reason);
    assert.equal(checked.status,status==='blocked'?'blocked':'verified');
    assert.equal(checked.replacements.A.proof.kind,left,file);
    assert.equal(checked.replacements.B?.proof.kind,right,file);
    assert.equal(checked.answer,status==='blocked'?undefined:status,file);
    if (status==='blocked') {
      assert.equal(Object.hasOwn(checked,'answer'),false);
      assert.equal(Object.hasOwn(r,'answer'),false);
      assert.equal(checked.compiled,null);
      assert.equal(r.certificate.input,null);
    }
    if (q.mode==='replace') assert.equal(r.certificate.input,null);
    if (key==='minimum-yes' || key==='minimum-no' || key==='minimum-early-root') {
      const expected={'minimum-yes':2,'minimum-no':1,'minimum-early-root':0}[key];
      assert.equal(checked.reduced.A.rank,expected);
    }
    if (key==='replace-unused-let') assert.equal(checked.replacements.A.stats.vertices,1);
    if (key==='minimum-ordered') {
      const altered=structuredClone(q);
      [altered.A.declarations[1],altered.A.declarations[2]]=[altered.A.declarations[2],altered.A.declarations[1]];
      assert.equal(verify(altered,r.certificate).ok,false);
      assert.equal(solve(altered).status,'invalid');
    }

  }

});

test('all orders of a four-line presentation',()=>{
  // The same four lines admit exactly three legal orders. In particular,
  // assume x == compose(e,e) cannot justify its own joining condition.
  function* permutations(input,prefix=[]) {
    if (!input.length) yield prefix;
    for (const i of input) yield* permutations(input.filter(j=>i!==j),[...prefix,i]);
  }
  const lines=['name e','name x','assume identity(e) == e','assume x == compose(e, e)'];
  let good=0,invalid=0,syntax=0;
  for (const order of permutations([0,1,2,3])) {
    const before=(a,b)=>order.indexOf(a)<order.indexOf(b);
    const declared=before(0,2)&&before(1,3)&&before(0,3);
    const doc=['orbitPresentation replace P','presentation P {',...order.map(i=>lines[i]),'}'].join('\n');
    if (!declared) {
      assert.throws(()=>parse(doc),e=>e.code==='syntax');
      syntax++;
      continue;
    }
    const parsed=parse(doc),r=solve(parsed.question);
    if (!before(2,3)) {
      assert.equal(r.status,'invalid');
      assert.equal(locate(parsed,r.location).line,3+order.indexOf(3));
      invalid++;
      continue;
    }
    assert.equal(r.status,'yes');
    assert.equal(verify(parsed.question,r.certificate).answer,'yes');
    good++;
  }
  assert.deepEqual([good,invalid,syntax],[3,2,19]);
});
