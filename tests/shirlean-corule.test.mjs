import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {proveCoRules} from '../src/shiros/apps/web/shirlean/corule-build.mjs';
import {verifyCoRules,readCoRule,verifyCoReading,CORULE_LIMITS} from '../src/shiros/apps/web/shirlean/corule.mjs';
import {check} from '../src/shiros/apps/web/shirlean/index.mjs';
import {replay} from '../src/shiros/apps/web/shirlean/elaborate.mjs';

const demo = name => structuredClone({"swap":{"source":"let base,raised = cells()\nassume identity(base) == raised\nassume identity(raised) == base\nassume compose(base,base) == base\nassume compose(raised,raised) == raised","root":"base","spectrum":[{"same":true,"sides":[{"dir":"L","k":1,"next":[0]},{"dir":"R","k":1,"next":[0]}]}],"entry":{"rule":"swap","args":["base","raised"]},"laws":[],"rules":[{"name":"swap","state":0,"params":["x","y"],"requires":["identity(x) == y","identity(y) == x","compose(x,x) == x","compose(y,y) == y"],"uses":[],"main":"x","sides":[{"candidate":"x","slots":[{"term":"y","call":{"rule":"turn","args":["y","x"]}}]},{"candidate":"x","slots":[{"term":"y","call":{"rule":"swap","args":["y","x"]}}]}]},{"name":"turn","state":0,"params":["x","y"],"requires":["identity(x) == y","identity(y) == x","compose(x,x) == x","compose(y,y) == y"],"uses":[],"main":"x","sides":[{"candidate":"x","slots":[{"term":"y","call":{"rule":"swap","args":["y","x"]}}]},{"candidate":"x","slots":[{"term":"y","call":{"rule":"swap","args":["y","x"]}}]}]}]},"tower":{"source":"let a = cell()","root":"identity(a)","spectrum":[{"same":true,"sides":[{"dir":"L","k":1,"next":[0]},{"dir":"R","k":1,"next":[0]}]}],"entry":{"rule":"tower","args":["a"]},"laws":[{"name":"U","params":["p"],"equation":"compose(identity(p),identity(p)) == identity(p)"}],"rules":[{"name":"tower","params":["a"],"requires":[],"state":0,"uses":[{"law":"U","args":["a"]}],"main":"identity(a)","sides":[{"candidate":"identity(a)","slots":[{"term":"identity(identity(a))","call":{"rule":"tower","args":["identity(a)"]}}]},{"candidate":"identity(a)","slots":[{"term":"identity(identity(a))","call":{"rule":"tower","args":["identity(a)"]}}]}]}]}}[name]);
const clone=x=>JSON.parse(JSON.stringify(x));
const ok=r=>{
  assert.equal(r.ok,true,JSON.stringify(r.issue));
  assert.equal(r.status,'proved');
  return r;
};
const bad=(r,status='invalid')=>{
  assert.equal(r.ok,false);
  assert.equal(r.status,status,JSON.stringify(r.issue));
  assert.ok(r.issue.message);
  assert.equal(r.certificate,undefined);
  assert.equal(r.head,undefined);
  return r;
};
const L={side:0,slot:0},R={side:1,slot:0};
const repeat=(n,f)=>Array.from({length:n},(_,i)=>f(i));
const lift=(x,d=1)=>d?('identity('+lift(x,d-1)+')'):x;
const standard=()=>demo('tower').spectrum[0];

function higher(){
  // R follows the third axis; L keeps axis 1. Slot state numbers are distinct
  // even though each of the actual terms below is o.
  const sides=[{dir:'R',k:3,next:[1,1,2,1,0]},{dir:'L',k:1,next:[0]}];
  const spectrum=[{same:true,sides},{same:false,sides:[{dir:'R',k:1,next:[1]}]},standard()];
  const rules=spectrum.map((spec,i)=>({
    name:'q'+i,state:i,params:['o'],uses:[],main:'o',
    requires:['identity(o) == o','compose(o,o,axis=3) == o'],
    sides:spec.sides.map(s=>({candidate:'o',slots:s.next.map(j=>({
      term:'o',call:{rule:'q'+j,args:['o']}
    }))}))
  }));
  return {
    source:'let p = cell()\nassume identity(p) == p\nassume compose(p,p,axis=3) == p',
    root:'p',spectrum,rules,laws:[],entry:{rule:'q0',args:['p']}
  };
}
function separated(){
  const requires=['identity(o) == o','compose(o,o) == o'];
  const all=[...requires];
  for(const a of ['x','y','u'])all.push('source('+a+') == o','target('+a+') == o');
  all.push('compose(y,x) == o','compose(x,u) == o');
  return {
    source:'let o,x,y,u = cells()\n'+all.map(e=>'assume '+e).join('\n'),
    root:'x',spectrum:[{same:false,sides:['L','R'].map(dir=>({dir,k:1,next:[1]}))},
      {same:true,sides:['L','R'].map(dir=>({dir,k:1,next:[1]}))}],
    entry:{rule:'separateRoot',args:['o','x','y','u']},laws:[],
    rules:[
      {name:'separateRoot',params:['o','x','y','u'],requires:all,state:0,uses:[],main:'x',
        sides:['y','u'].map(candidate=>({candidate,slots:[{term:'o',call:{rule:'leaf',args:['o']}}]}))},
      {name:'leaf',params:['o'],requires,state:1,uses:[],main:'o',
        sides:['L','R'].map(()=>({candidate:'o',slots:[{term:'o',call:{rule:'leaf',args:['o']}}]}))}
    ]
  };
}

test('B.8 binds the universal law and replays each ordinary ShirLean section',()=>{
  const q=demo('tower');
  const r=ok(proveCoRules(q));
  assert.equal(r.conditional,true);
  assert.deepEqual(r.conditions,q.laws);
  const cert=clone(r.certificate);
  assert.equal(cert.proofs.length,3);
  for(const part of cert.proofs)assert.equal(replay(part.source,part).ok,true);
  assert.match(cert.proofs[0].source,/prove formed\(compose/);
  assert.match(cert.proofs[1].source,/assume compose/);
  assert.doesNotMatch(cert.proofs[2].source,/assume/);
  ok(verifyCoRules(q,cert));
  const head=ok(readCoRule(q,cert,[])).head;
  assert.equal(head.main,'identity(a)');
  assert.equal(head.sides[0].candidate,head.sides[1].candidate);
  const word=repeat(50,i=>i%3?R:L);
  const h=ok(readCoRule(q,cert,word)).head;
  assert.equal(h.main,lift('a',51));
  assert.equal(h.sides[1].slots[0].term,lift('a',52));
  assert.equal(h.sides[0].slots[0].call.args[0],h.main);
  ok(verifyCoReading(q,cert,word,clone(h)));
  bad(verifyCoReading(q,cert,[],h));
  word.push(L);
  assert.equal(ok(readCoRule(q,cert,word)).head.main,h.sides[0].slots[0].term);
  assert.deepEqual(ok(readCoRule(q,cert,[])).head,head);
});
test('B.9 the equality at the root is not a universal law or an invariant',()=>{
  const q=demo('tower'),law='compose(identity(a),identity(a)) == identity(a)';
  q.source+='\nassume '+law;
  q.rules[0].requires=[law]; q.laws=[];q.rules[0].uses=[];
  const issue=bad(proveCoRules(q)).issue;
  assert.equal(issue.code,'distinct');
  assert.match(issue.message,/identity\(a, 2\)/);
  q.rules[0].requires=[];
  bad(proveCoRules(q));
});
test('mutual recursion, simultaneous exchange, and distinct calls to one spectrum state',()=>{
  const q=demo('swap'),cert=ok(proveCoRules(q)).certificate;
  const l=ok(readCoRule(q,cert,[L])).head;
  const r=ok(readCoRule(q,cert,[R])).head;
  assert.equal(l.rule,'turn');
  assert.equal(r.rule,'swap');
  assert.deepEqual(l.params,['raised','base']);
  assert.deepEqual(l.params,r.params);
  assert.equal(l.state,r.state);
  assert.deepEqual(ok(readCoRule(q,cert,[R,R])).head.params,['base','raised']);
  assert.equal(ok(verifyCoRules(q,cert)).conditional,false);
  assert.match(cert.proofs[0].source,/prove identity\(y\) == x/);
  q.rules[0].sides[0].slots[0].call.args=['x','y'];
  bad(proveCoRules(q));
});
test('all independent slots, one-sided recursion, shared candidate and unequal axes',()=>{
  const q=higher(),cert=ok(proveCoRules(q)).certificate;
  const root=ok(readCoRule(q,cert,[])).head;
  assert.deepEqual(root.sides.map(s=>[s.dir,s.k]),[['R',3],['L',1]]);
  for(let j=0;j<5;j++){
    const h=ok(readCoRule(q,cert,[{side:0,slot:j}])).head;
    assert.equal(h.state,[1,1,2,1,0][j]);
  }
  for(const mutate of [
    z=>z.rules[0].sides[0].slots.pop(),
    z=>z.rules[0].sides[0].slots[4].call.rule='q1',
    z=>z.rules[0].sides[0].slots[3].term='foreign',
    z=>z.rules[0].sides[1].candidate='identity(o)',
    z=>z.spectrum[0].sides[0].next[1]=3,
    z=>z.spectrum[0].sides[1].dir='R',
    z=>z.spectrum[1].same=true,
    z=>z.spectrum[0].sides[1].k=0,
    z=>z.spectrum[0].sides[1].k=1.5,
    z=>z.spectrum[0].sides[1].k='1',
    z=>z.rules[0].sides[0].slots[1].call.args=[],
    z=>z.entry.rule='q1',
    z=>z.rules[0].sides.reverse()
  ]){
    const changed=clone(q); mutate(changed);
    bad(proveCoRules(changed));
    bad(verifyCoRules(changed,cert));
  }
});
test('distinct left and right candidates may not be switched to a shared candidate',()=>{
  const q=separated(),cert=ok(proveCoRules(q)).certificate;
  const head=ok(readCoRule(q,cert,[])).head;
  assert.deepEqual(head.sides.map(s=>s.candidate),['y','u']);
  q.spectrum[0].same=true;
  bad(proveCoRules(q));
  bad(verifyCoRules(q,cert));
});
test('each recursive premise must hold, including the unused formal argument',()=>{
  const q=demo('swap');
  for(const r of q.rules){
    r.params.push('a'); r.requires.push('identity(a) == a');
    for(const s of r.sides)s.slots[0].call.args.push('a');
  }
  q.entry.args.push('base');
  bad(proveCoRules(q));
  q.source+='\nlet e = cell()\nassume identity(e) == e';
  q.entry.args[2]='e';
  ok(proveCoRules(q));
  q.rules[1].sides[1].slots[0].call.args[2]='x';
  bad(proveCoRules(q));
  q.rules[1].sides[1].slots[0].call.args[2]='compose(a,x)';
  assert.equal(bad(proveCoRules(q)).issue.code,'unformed');
});
test('no unguarded call, missing branch, dependency on future result, or injected program',()=>{
  for(const [mutate,status] of [
    [z=>z.rules[0].sides=[]],
    [z=>delete z.rules[0].main],
    [z=>z.rules[0].sides[1].slots[0].term='tower(a)','unsupported'],
    [z=>z.rules[0].requires=['tower(a) == a'],'unsupported'],
    [z=>z.rules[0].sides[0].candidate='future'],
    [z=>z.rules[0].sides[1].slots[0].call={rule:'tower',args:['a'],result:'a'}],
    [z=>z.rules[0].uses[0].args=['compose(a,a)']],
    [z=>z.laws[0].equation='compose(p,p) == p'],
    [z=>z.laws[0].equation='p == p\nassume p == identity(p)'],
    [z=>z.rules[0].main='a -- comment'],
    [z=>z.root='a; assume identity(a) == a'],
    [z=>z.rules[0].params=['a','a']],
    [z=>z.rules.push({...clone(z.rules[0]),name:'dead'})],
    [z=>z.rules.push(clone(z.rules[0]))],
    [z=>z.laws=[]],
    [z=>z.rules[0].uses[0].law='unproved'],
    [z=>z.source+='\nlet ghost = findArrow(a,a)','unsupported'],
    [z=>z.source+='\nprove a == a','unsupported'],
    [z=>z.source='let a = cell()\nassume compose(a,a) == a'],
    [z=>z.root='other'],
    [z=>z.entry.args=['target(other)']],
    [z=>z.entry.args=['compose(a,identity(a),axis=0)']],
    [z=>z.rules[0].uses[0].args=['ghost']],
    [z=>z.rules[0].requires=['compose(a,a) == a','source(a) == target(a)']]
  ]){
    const z=demo('tower');mutate(z);
    bad(proveCoRules(z),status);
  }
});
test('the checker rejects changed inputs even when all changed local proofs would be legal',()=>{
  const q=demo('tower'),cert=ok(proveCoRules(q)).certificate;
  const altered=clone(q);
  altered.source+='\n// extra text';
  bad(verifyCoRules(altered,cert));
  altered.source=q.source;altered.rules[0].main=' I(a) ';
  bad(verifyCoRules(altered,cert));
  const different=demo('swap');
  bad(verifyCoRules(different,cert));
  for(const mutate of [
    z=>delete z.question,
    z=>z.question.root='a',
    z=>z.question.laws=[],
    z=>z.format='shirlean/1',
    z=>z.status='proved',
    z=>z.extraProof=true,
    z=>z.proofs.pop(),
    z=>z.proofs.reverse(),
    z=>z.proofs[1].answers.pop(),
    z=>z.proofs[1].answers[0]={equal:true},
    z=>z.proofs[1].answers.push(z.proofs[1].answers[0]),
    z=>z.proofs[1].source+='\nassume a == identity(a)',
    z=>z.proofs[1]=check(z.proofs[1].source+'\nassume a == identity(a)').certificate
  ]){
    const c=clone(cert);mutate(c);
    bad(verifyCoRules(q,c));
    bad(readCoRule(q,c,[]));
  }
});
test('reading requires a valid address and precisely determined head data',()=>{
  const q=higher(),cert=ok(proveCoRules(q)).certificate;
  for(const path of [null,[{side:0,slot:-1}],[{side:0,slot:1.5}],[{side:2,slot:0}],
    [{side:1,slot:1}],[L,R],[{side:0,slot:0,extra:true}],[{side:'0',slot:0}],[{}],new Array(1)]){
    bad(readCoRule(q,cert,path));
  }
  const head=ok(readCoRule(q,cert,[])).head;
  for(const mutate of [
    h=>h.params[0]='q',
    h=>h.main='notThere',
    h=>h.sides[0].slots.pop(),
    h=>h.sides[0].slots[1].call.rule='q0',
    h=>h.sides[0].candidate='identity(p)',
    h=>h.sides[1].dir='R',
    h=>h.state=1
  ]){
    const h=clone(head);mutate(h);
    bad(verifyCoReading(q,cert,[],h));
  }
});
test('resource exhaustion and malformed JSON carry no mathematical conclusion',()=>{
  const q=demo('tower'),cert=ok(proveCoRules(q)).certificate;
  bad(proveCoRules(q,{work:1}),'limit');
  bad(verifyCoRules(q,cert,{work:1}),'limit');
  bad(verifyCoRules(q,cert,{work:0}));
  bad(verifyCoRules(q,cert,{work:1,unsupported:true}));
  bad(readCoRule(q,cert,repeat(CORULE_LIMITS.address+1,()=>L)),'limit');
  const deep=demo('tower');
  deep.source='let x = cell()\nlet a = identity(x,128)';
  const cDeep=ok(proveCoRules(deep)).certificate;
  bad(readCoRule(deep,cDeep,repeat(160,()=>L)),'limit');
  ok(readCoRule(deep,cDeep,[L,R]));
  const big=clone(q);big.spectrum[0].sides[1].k=CORULE_LIMITS.axis+1;
  bad(proveCoRules(big),'limit');
  const huge=clone(q);huge.root='a'.repeat(CORULE_LIMITS.program+1);
  bad(proveCoRules(huge),'limit');
  for(const mutate of [
    z=>z.params=undefined,z=>z.entry.args.push(NaN),z=>z.entry.args[0]=1n,
    z=>z.entry.args.extra=true,z=>z.extra=()=>1,z=>delete z.rules[0].sides[0],
    z=>Object.defineProperty(z,'getter',{get(){throw Error('should not run');}}),
    z=>Object.setPrototypeOf(z,{evil:true})
  ]){const z=clone(q);mutate(z);bad(proveCoRules(z));}
  const cycle=clone(q);cycle.rules[0].sides[0].slots[0].call=cycle;
  bad(proveCoRules(cycle),'limit');
});

test('a fresh process replays a detached JSON certificate without loading the producer',()=>{
  const q=demo('swap'),certificate=ok(proveCoRules(q)).certificate;
  const file=new URL('../src/shiros/apps/web/shirlean/corule.mjs',import.meta.url).href;
  const code=[
    'import {readFileSync} from "node:fs";',
    'import {readCoRule} from '+JSON.stringify(file)+';',
    'const [q,c,address]=JSON.parse(readFileSync(0,"utf8"));',
    'const r=readCoRule(q,c,address);',
    'process.stdout.write(JSON.stringify([r.status,r.head?.main]));'
  ].join('\n');
  const child=spawnSync(process.execPath,['--input-type=module','-e',code],
    {input:JSON.stringify([q,certificate,[L,R,L]]),encoding:'utf8',timeout:10000});
  assert.equal(child.status,0,child.stderr);
  assert.deepEqual(JSON.parse(child.stdout),['proved','raised']);
});

