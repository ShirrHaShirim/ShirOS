import test from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../src/shiros/apps/web/shirlean/index.mjs';
import { replay } from '../src/shiros/apps/web/shirlean/elaborate.mjs';
import { readTree, verifyRead, verifyTransform, readPrefixes, verifyPrefixes, verifyReadingDecision } from '../src/shiros/apps/web/shirlean/tree-transform-kernel.mjs';
import { transformTree, extract123, decideReading } from '../src/shiros/apps/web/shirlean/tree-transform.mjs';

const clone = x => JSON.parse(JSON.stringify(x));
const ok = r => { assert.equal(r.status,'proved',JSON.stringify(r.issue)); assert.equal(r.ok,true); return r; };
const fail = (r,status='invalid') => { assert.equal(r.ok,false); assert.equal(r.status,status,JSON.stringify(r.issue)); };
const step = (side,slot) => ({side,slot});
const faces = (depth,face='source') => ({kind:'faces',depth,face});
function inputOf(source,treeName='A') {
  const proof = check(source);
  assert.equal(proof.ok,true,JSON.stringify(proof.issue));
  return {source,certificate:proof.certificate,treeName};
}
const base = 'let o = cell()\nassume identity(o) == o\nassume compose(o, o, axis=4) == o\n';
const mk = code => inputOf(base+'tree A {\n'+code+'\n}\n');
const std = 'S = node(o, same=o, left=[S], right=[S])';
const two = 'A = node(o, axis=2, same=o, left=[A,A,A], right=[A,A,A])';
function periodic(n) {
  const x = Array.from({length:n},(_,i) => 'x'+i);
  const lines = ['let '+x.join(', ')+' = cells()'];
  const rows = [], products = [];
  for (let i=0; i<n; i++) {
    const j = (i+1)%n, l = (i+n-1)%n;
    lines.push('assume source('+x[i]+') == '+x[l],'assume target('+x[i]+') == '+x[l],
      'assume identity('+x[i]+') == '+x[j]);
    products.push('assume compose('+x[i]+','+x[i]+',axis=3) == '+x[i]);
    function add(id,k,ids) {
      // The right side comes first in this input. Root/branch directions
      // must be resolved by label, never guessed from the array index.
      rows.push(id+i+' = node('+x[i]+', same='+x[i]+', axis='+k+', right=['+ids+'], left=['+ids+'])');
    }
    add('A',1,['B'+j]);
    add('B',2,['C'+j,'C'+i,'C'+i]);
    add('C',3,['A'+j,'A'+i,'A'+i,'A'+l,'A'+l]);
  }
  return inputOf([...lines,...products,'separate(x0,x1)','tree A0 {',...rows,'}',
    'let later = cell()','assume later == x0',''].join('\n'),'A0');
}

test('tree-transform · six extractions from distinct first-phase roots, replay and storage bounds',()=>{
  const input = periodic(3);
  const addresses = [[],[step(1,0),step(1,1),step(1,1)],[step(1,0),step(1,1),step(1,0)]];
  for (const [i,address] of addresses.entries()) for (const face of ['source','target']) {
    const rule = {kind:'extract123',face,address};
    const r = ok(transformTree(input,rule));
    assert.deepEqual(r.stats,{states:face === 'source' ? 3 : 4,readDepth:3,firstStates:3});
    assert.equal(r.trace[0].entry.id,'A'+i);
    assert.equal(r.trace[0].main,face+'(x'+i+')');
    assert.equal(r.trace[0].candidate,'source(x'+((i+1)%3)+', 2)');
    assert.equal(r.trace[0].plan.moves[0].side,face === 'source' ? 1 : 0);
    assert.equal(r.trace[0].plan.moves[1].side,1);
    for (const row of r.trace) for (const call of row.calls)
      assert.equal(r.trace[call].entry.face,'source');
    assert.doesNotMatch(r.output.source,/later|separate|tree A0/u);
    ok(verifyTransform(clone(input),clone(rule),clone(r.certificate)));
    assert.equal(replay(r.output.source,r.output.certificate).ok,true);
    assert.equal(ok(readTree(r.output,[step(0,0),step(1,0)])).head.state,'Out2');
  }
});

test('tree-transform · read each slot of a one-sided or mixed-axis witness by its original index',()=>{
  const w = mk('A = node(o, right=side(o, [B]))\nB = node(o, right=side(o,[A,B,C],axis=2), left=side(o,[A]))\nC = node(o, left=side(o,[C]))');
  const address = [step(0,0),step(0,2)];
  const r = ok(readTree(w,address));
  assert.deepEqual(r.states,['A','B','C']);
  assert.equal(r.head.same,false);
  assert.equal(r.head.sides[0].dir,'L');
  assert.equal(ok(readTree(w,address.slice(0,1))).head.sides[0].slots[2].call.state,'C');
  ok(verifyRead(w,address,clone(r.certificate)));
  const fake = clone(r.certificate);
  fake.head.sides[0].slots[0].call.state = 'B';
  fail(verifyRead(w,address,fake));
  fail(verifyRead(w,[step(0,0),step(0,1)],r.certificate));
  fail(readTree(w,[step(1,0)]));
  fail(readTree(w,[step(0,1)]));
  fail(readTree(w,[step(0,'0')]));
  fail(readTree(w,[{...step(0,0),state:'A'}]));
  fail(readTree(w,address,{maxAddress:1}),'limit');
  fail(extract123(w),'unsupported');
});

test('tree-transform · unequal choices at identical main cells, and semantic left/right order',()=>{
  const w = mk('A = node(o, same=o, right=[B], left=[C])\n'+
    'B = node(o, same=o, left=[B], right=[B])\nC = node(o, same=o, left=[C], right=[C])');
  const r = ok(transformTree(w,faces(0)));
  assert.deepEqual(r.trace.map(x => x.entry.id),['A','C','B']);
  assert.deepEqual(r.trace[0].calls,[1,2]);
  const wrong = clone(r.certificate);
  wrong.trace[0].calls.reverse();
  fail(verifyTransform(w,faces(0),wrong));
  fail(transformTree(mk('A = node(o, left=side(o,[A]), right=side(o,[A]))'),faces(0)),'unsupported');
  fail(transformTree(w,faces(1)),'unsupported');
});

test('tree-transform · a shallower shared position can continue by source but not by target',()=>{
  const w = mk(two);
  const r = ok(transformTree(w,faces(1)));
  assert.equal(r.stats.states,1);
  assert.deepEqual(r.trace[0].plan.branches,[{slot:0,face:'source'},{slot:0,face:'source'}]);
  const rule = {...faces(1),plans:r.trace.map(row => row.plan)};
  const forced = ok(transformTree(w,rule));
  ok(verifyTransform(w,rule,clone(forced.certificate)));
  fail(transformTree(w,faces(1,'target')),'unsupported');
  fail(transformTree(w,{...rule,face:'target'}));
  fail(transformTree(w,{...rule,plans:[]}));
  fail(transformTree(w,{...rule,plans:[...rule.plans,...rule.plans]}));
  fail(transformTree(w,{...rule,plans:[{moves:[],branches:rule.plans[0].branches.slice(1)}]}));
  fail(transformTree(w,{...rule,depth:0,face:'target'}));
});

test('tree-transform · one-sided move k=m, and k<m preserving the outer face',()=>{
  function example(k) {
    const refs = Array(2*k-1).fill('S').join(',');
    return mk('A = node(o,right=side(o,[B]))\nB = node(o,same=o,axis='+k+',left=['+refs+'],right=['+refs+'])\n'+std);
  }
  const w = example(3);
  const r = ok(transformTree(w,faces(1,'target')));
  assert.equal(r.trace[0].at.depth,2);
  assert.equal(r.trace[0].at.id,'B');
  assert.equal(r.stats.readDepth,2);
  fail(transformTree(w,faces(1)),'unsupported');
  const plans = clone(r.trace.map(row => row.plan));
  plans[0].moves[0].face = 'target';
  plans[0].branches = [{slot:4,face:'source'},{slot:4,face:'source'}];
  ok(transformTree(w,{...faces(1,'target'),plans}));
  plans[0].branches[0].slot = 3;
  fail(transformTree(w,{...faces(1,'target'),plans}));
  const v = example(4);
  const s = ok(transformTree(v,faces(2,'target')));
  assert.deepEqual(s.trace[0].at,{id:'B',depth:3,face:'target'});
  const altered = clone(s.certificate);
  altered.trace[0].plan.moves[0].face = 'source';
  fail(verifyTransform(v,faces(2,'target'),altered));
});

test('tree-transform · a move cycle without any head is not a coinductive call',()=>{
  const w = mk('A = node(o, right=side(o,[A,A,A],axis=2))');
  fail(transformTree(w,faces(2,'target')),'unsupported');
  const p = {moves:[{side:0,slot:2,face:'target'}],branches:[{slot:0,face:'source'},{slot:0,face:'source'}]};
  fail(transformTree(w,{...faces(2,'target'),plans:[p]}));
});

function small() {
  return mk('A = node(o,same=o,left=[B],right=[B])\n'+
    'B = node(o,axis=2,same=o,left=[C,C,C],right=[C,C,C])\n'+
    'C = node(o,axis=3,same=o,left=[A,A,A,A,A],right=[A,A,A,A,A])');
}

test('tree-transform · changed choices, omitted steps, old source, unused evidence, injected assumptions',()=>{
  const w = small(), rule = {kind:'extract123',face:'target'};
  const {certificate:c} = ok(extract123(w,'target'));
  for (const mutate of [
    z => { z.extra = 'claimed'; },
    z => { z.input.certificate.answers.pop(); },
    z => { z.output.certificate.answers.pop(); },
    z => { z.output.certificate.answers.push(z.output.certificate.answers[0]); },
    z => { z.trace[0].plan.moves[0].side = 0; }, // same successor, wrong read
    z => { z.trace[0].plan.moves[1].slot = 2; },
    z => { z.trace[0].plan.branches[0].slot = 2; },
    z => { z.trace[0].plan.branches[0].face = 'target'; },
    z => { z.trace[0].plan.moves.splice(1); },
    z => { z.trace[0].at.id = 'B'; },
    z => { z.trace[0].main = 'o'; },
    z => { z.trace[0].candidate = 'o'; },
    z => { z.trace[0].calls[0] = 0; },
    z => { z.trace.push(z.trace[0]); },
    z => { z.trace.pop(); },
    z => { z.output.treeName = 'A'; },
    z => { z.output = inputOf(z.output.source+'assume o == o\n','Out0'); },
    z => { z.output = inputOf(z.output.source.replace('same=source(o, 2)','same=o'),'Out0'); }
  ]) {
    const z = clone(c);
    mutate(z);
    fail(verifyTransform(w,rule,z));
  }
  fail(verifyTransform(inputOf(w.source+'// changed input\n'),rule,c));
  fail(verifyTransform(w,{...rule,face:'source'},c));
  fail(readTree({...w,source:w.source+'// stale proof\n'}));
  fail(readTree({...w,treeName:'C'}));
  fail(readTree({...w,heads:[]}));
  const duplicate = inputOf(w.source+'standard A {\nA = node(o,same=o,left=[A],right=[A])\n}\n');
  fail(readTree(duplicate));
});

test('tree-transform · the fixed cycle tests all positions, including an unused branch',()=>{
  const w = small();
  const other = inputOf(w.source.replace('right=[C,C,C]','right=[C,C,S]').replace('tree A {','tree A {\n'+std));
  fail(extract123(other),'unsupported');
  ok(transformTree(other,faces(1)));
  const bad = {...w,source:w.source.replace('right=[C,C,C]','right=[C,C]')};
  bad.certificate = {...w.certificate,source:bad.source};
  fail(readTree(bad));
});

test('tree-transform · sizes, finite JSON, strict records and resource results',()=>{
  const w = small(), r = ok(extract123(w)), rule = r.certificate.rule;
  fail(readTree(w,[],{maxBytes:1}),'limit');
  fail(extract123(w,'source',{maxStates:2}),'limit');
  fail(extract123(w,'source',{maxWork:0}),'limit');
  fail(verifyTransform(w,rule,r.certificate,{maxSteps:2}),'limit');
  fail(readTree(w,[step(0,0)],{maxAddress:0}),'limit');
  fail(transformTree(w,faces(129)),'limit');
  fail(readTree(w,[],{maxWork:'0'}));
  fail(readTree(w,[],{extra:123}));
  fail(readTree(w,[step(0,-0)]));
  fail(readTree(w,new Array(2)));
  fail(readTree(w,Object.assign([],{extra:1})));
  fail(readTree(w,[step(0,NaN)]));
  const a = [];
  a.push(a);
  fail(readTree(w,a));
  let called = false;
  const hidden = Object.defineProperty({},'source',{enumerable:true,get(){ called=true; return w.source; }});
  fail(readTree(hidden));
  assert.equal(called,false);
  const cert = clone(r.certificate);
  cert.trace[0].plan.moves[0].assume = 'x == x';
  fail(verifyTransform(w,rule,cert));
});

test('tree-transform · common prefixes are read once, distinct addresses stay distinct',()=>{
  const w = small();
  const trunk = [step(0,0),step(0,1)];
  const paths = [[],trunk,[...trunk,step(0,1)],[...trunk,step(1,1)],trunk];
  const r = ok(readPrefixes(w,paths,{maxSteps:4}));
  assert.deepEqual(r.hits,[0,2,3,4,2]);
  assert.equal(r.prefixes.length,5);
  assert.equal(r.heads.length,3);
  assert.equal(r.prefixes[3].head,r.prefixes[4].head);
  assert.equal(r.prefixes[3].parent,2);
  assert.equal(r.prefixes[4].parent,2);
  ok(verifyPrefixes(w,paths,clone(r.certificate)));
  const z = clone(r.certificate);
  z.hits[2] = z.hits[3];
  fail(verifyPrefixes(w,paths,z));
  fail(verifyPrefixes(w,paths.slice(1),r.certificate));
  fail(readPrefixes(w,paths,{maxSteps:3}),'limit');
  fail(readPrefixes(w,[trunk,[...trunk,step(1,5)]]));
  fail(readPrefixes(w,[]));
});

test('tree-transform · an accepting path can rise above the largest axis before its first head',()=>{
  // The descent through B must have length divisible by d. The ascent
  // through A before the turn has length a multiple of d+1.
  const d = 2;
  const rows = ['P = node(o,same=o,left=[P],right=[P])','F = node(o,left=side(o,[F]))'];
  for (let i=0; i<d; i++) {
    const refs = '[F,F,F,'+(i?'F':'P')+',B'+((i+1)%d)+']';
    rows.push('B'+i+' = node(o,axis=3,'+(i ? 'left=side(o,'+refs+')' :
      'same=o,left='+refs+',right='+refs)+')');
  }
  for (let i=0; i<=d; i++) {
    const refs = '[A'+((i+1)%(d+1))+']';
    rows.push('A'+i+' = node(o,'+(i ? 'left=side(o,'+refs+')' :
      'same=o,left='+refs+',right=[B0]')+')');
  }
  const w = inputOf(base+'tree A0 {\n'+rows.join('\n')+'\n}\n','A0');
  const answer = ok(transformTree(w,faces(2)));
  assert.equal(answer.stats.readDepth,2*d*d+1);
  assert.equal(answer.trace[0].at.id,'B0');
  assert.equal(answer.trace[0].at.depth,2);
  ok(verifyTransform(w,faces(2),clone(answer.certificate)));
});

test('tree-transform · a fresh verifier can replay without the generator or any cached graph',async()=>{
  const {spawnSync} = await import('node:child_process');
  const url = new URL('../src/shiros/apps/web/shirlean/tree-transform-kernel.mjs',import.meta.url).href;
  const code = 'import {verifyTransform} from '+JSON.stringify(url)+';\n'+
    'import {readFileSync} from "node:fs";\n'+
    'const [q,r,z]=JSON.parse(readFileSync(0,"utf8"));\n'+
    'console.log(verifyTransform(q,r,z).status);';
  const input = small(), rule = faces(1);
  const r = ok(transformTree(input,rule));
  const result = spawnSync(process.execPath,['--input-type=module','--eval',code],
    {encoding:'utf8',input:JSON.stringify([input,rule,r.certificate]),windowsHide:true});
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout.trim(),'proved');
  fail(verifyTransform(input,rule,r.certificate,{work:1}),'limit');
});

function refuted(answer) {
  assert.equal(answer.ok,true,JSON.stringify(answer.issue));
  assert.equal(answer.status,'refuted');
  assert.equal(answer.conclusion.kind,'face-reading');
  assert.equal(answer.conclusion.holds,false);
  return answer;
}

test('tree-transform · negative certificates concern SM115.2 only, and bind the initial face',()=>{
  const q = mk(two);
  const positive = ok(decideReading(q,faces(1)));
  const checked = ok(verifyReadingDecision(q,faces(1),clone(positive.certificate)));
  assert.deepEqual(checked.conclusion,{kind:'face-reading',calculus:'SM115.2',holds:true,
    treeName:'A',state:'A',address:[],main:'source(o)',depth:1,face:'source'});
  const rule = faces(1,'target');
  const negative = refuted(decideReading(q,rule));
  const r = refuted(verifyReadingDecision(q,rule,clone(negative.certificate)));
  assert.deepEqual(r.conclusion,{kind:'face-reading',calculus:'SM115.2',holds:false,
    treeName:'A',state:'A',address:[],main:'target(o)',depth:1,face:'target'});
  assert.equal(r.stats.rootRank,2);
  assert.equal(r.stats.maxDepth,2);
  // This same presentation has a standard tree on target(o).
  const witness = inputOf(base+'standard V {\nV = node(target(o),same=o,left=[V],right=[V])\n}','V');
  ok(readTree(witness));
  const bad = clone(negative.certificate);
  bad.rule.face = 'source';
  bad.ranks[1] = 2;
  fail(verifyReadingDecision(q,faces(1),bad));
  fail(verifyReadingDecision(q,rule,positive.certificate));
  fail(verifyReadingDecision(q,faces(1),negative.certificate));
  fail(verifyTransform(q,rule,negative.certificate));
  fail(decideReading(q,{...rule,plans:[]}));
  fail(decideReading(q,{kind:'extract123',face:'source'}));
  fail(verifyReadingDecision(q,rule,negative.certificate,{work:2}),'limit');
});

test('tree-transform · rejection labels must cover every eligible move and every emission',()=>{
  const w = mk('A = node(o, left=side(o,[B]))\nB = node(o,left=side(o,[B]))');
  const rule = faces(1);
  const c = refuted(decideReading(w,rule)).certificate;
  for (const change of [
    z => { z.extra = 1; },
    z => { z.input.treeName = 'B'; },
    z => { z.input.certificate.answers.pop(); },
    z => { z.ranks.pop(); },
    z => { z.ranks[0] = -1; },
    z => { z.ranks[2] = 0; },
    z => { z.ranks[0] = 1000; }
  ]) {
    const z = clone(c);
    change(z);
    fail(verifyReadingDecision(w,rule,z));
  }
  fail(verifyReadingDecision(inputOf(w.source+'// stale\n'),rule,c));
  const high = faces(4,'target');
  const ww = mk('A = node(o,axis=2, left=side(o,[B,B,B]))\nB = node(o,left=side(o,[B]))');
  const highNo = refuted(decideReading(ww,high));
  assert.equal(highNo.stats.maxDepth,4);
  const wrong = clone(highNo.certificate);
  wrong.ranks[2*4*2+1] = 0; // a legal depth-preserving left move to B
  fail(verifyReadingDecision(ww,high,wrong));
  const chain = mk('A = node(o,same=o,left=[B],right=[B])\nB = node(o,same=o,left=[C],right=[C])\nC = node(o,right=side(o,[C]))');
  const no = refuted(decideReading(chain,faces(0)));
  assert.equal(no.stats.rootRank,3);
  const late = clone(no.certificate);
  late.ranks[1] = late.ranks[0];
  fail(verifyReadingDecision(chain,faces(0),late));
  const middle = {...faces(0),address:[step(1,0)]};
  const fromB = refuted(decideReading(chain,middle));
  assert.equal(fromB.conclusion.state,'B');
  assert.equal(fromB.stats.rootRank,2);
  assert.equal(fromB.stats.entries,6);
});
