import test from 'node:test';
import assert from 'node:assert/strict';
import {check} from '../src/shiros/apps/web/shirlean/index.mjs';
import {replay} from '../src/shiros/apps/web/shirlean/replay.mjs';
import {replayCoSource} from '../src/shiros/apps/web/shirlean/co-program.mjs';
import {parseCoSource} from '../src/shiros/apps/web/shirlean/co-syntax.mjs';
import {proveCoRules} from '../src/shiros/apps/web/shirlean/corule-build.mjs';
import {readCoRule,verifyCoReading,CORULE_LIMITS} from '../src/shiros/apps/web/shirlean/corule.mjs';

const L={side:0,slot:0},R={side:1,slot:0};
const clone=value=>JSON.parse(JSON.stringify(value));
const same=`spectrum S {
    q = same(L(1, [q]), R(1, [q]))
}`;
const stay=`let a = cell()
assume identity(a) == a
assume compose(a,a) == a
${same}
corule stay(x) at q {
    require identity(x) == x
    require compose(x,x) == x
    main x
    L x {
        identity(x) => stay(x)
    }
    R x {
        x => stay(x)
    }
}
coinduct(identity(identity(a)), S, stay(a))`;
const tower=`let a = cell()
${same}
law U(p) = compose(identity(p),identity(p)) == identity(p)
corule tower(x) at q {
    use U(x)
    main identity(x)
    L identity(x) {
        identity(identity(x)) => tower(identity(x))
    }
    R identity(x) {
        identity(identity(x)) => tower(identity(x))
    }
}
coinduct(identity(a), S, tower(a))`;
const at=(source,path)=>source+' at ['+path.map(({side,slot})=>'step('+side+', '+slot+')').join(', ')+']';
function proved(r) {
  assert.equal(r.ok,true,JSON.stringify(r.issue));
  assert.equal(r.status,'proved');
  return r;
}
function rejected(r,status='invalid') {
  assert.equal(r.ok,false);
  assert.equal(r.status,status,JSON.stringify(r.issue));
  assert.ok(r.issue?.message);
  for(const key of ['claim','certificate','head'])assert.equal(r[key],undefined,key);
}
function reader(q) {
  const cert=proved(proveCoRules(q)).certificate;
  return {cert,read:path=>proved(readCoRule(q,cert,path)).head};
}

test('root and child use literal requested terms, without rebinding shared parameters',()=>{
  const q=parseCoSource(stay).q;
  const {cert,read}=reader(q);
  const visit=(path,main)=>{
    const h=read(path);
    assert.deepEqual(h,{rule:'stay',state:0,main,params:['a'],same:true,sides:[
      {dir:'L',k:1,candidate:'a',slots:[{term:'identity(a)',call:{rule:'stay',args:['a']}}]},
      {dir:'R',k:1,candidate:'a',slots:[{term:'a',call:{rule:'stay',args:['a']}}]}
    ]});
    if(path.length<4)for(const edge of [L,R])visit([...path,edge],h.sides[edge.side].slots[edge.slot].term);
  };
  visit([],'identity(identity(a))');
  const head=read([L]);
  proved(verifyCoReading(q,cert,[L],clone(head)));
  for(const main of ['a','identity(identity(a))',' I(a) ']){
    rejected(verifyCoReading(q,cert,[L],{...head,main}));
  }
  // Surface spellings are parsed before instantiation.
  const alias={...q,root:' I( a ) '};
  assert.equal(reader(alias).read([]).main,'identity(a)');
});

test('slot terms use the parent environment before simultaneous exchange of actuals',()=>{
  const q=parseCoSource(stay).q;
  q.source='let x,y = cells()\nassume identity(x) == y\nassume identity(y) == x\n'+
    'assume compose(x,x) == x\nassume compose(y,y) == y';
  q.root='identity(identity(x))';
  q.entry.args=['x','y'];
  const r=q.rules[0];
  r.params=['x','y'];
  r.requires=['identity(x) == y','identity(y) == x','compose(x,x) == x','compose(y,y) == y'];
  r.sides[1].slots[0].term='y';
  for(const side of r.sides)side.slots[0].call.args=['y','x'];
  const {read}=reader(q);
  const path=[];
  let x='x', y='y', h=read(path);
  for(const step of [L,R,R,L,L,R]){
    const expected=step===L?'identity('+x+')':y;
    assert.equal(h.sides[step.side].slots[0].term,expected);
    path.push(step);
    h=read(path);
    assert.equal(h.main,expected);
    [x,y]=[y,x];
    assert.deepEqual(h.params,[x,y]);
    for(const s of h.sides){
      assert.equal(s.candidate,x);
      assert.deepEqual(s.slots[0].call.args,[y,x]);
    }
  }
});

test('all five higher-axis positions are independent even with one shared target',()=>{
  const q=parseCoSource(stay).q;
  q.source=q.source.replace('compose(a,a)','compose(a,a,axis=3)');
  q.rules[0].requires[1]='compose(x,x,axis=3) == x';
  q.spectrum[0].sides[0]={dir:'L',k:3,next:[0,0,0,0,0]};
  q.rules[0].sides[0].slots=Array.from({length:5},(_,j)=>({
    term:'identity(x,'+(j+1)+')',call:{rule:'stay',args:['x']}
  }));
  const {read}=reader(q);
  const slots=read([]).sides[0].slots;
  assert.equal(new Set(slots.map(s=>s.term)).size,5);
  for(const [slot,s] of slots.entries()){
    const h=read([{side:0,slot}]);
    assert.equal(h.main,s.term);
    assert.deepEqual(h.params,['a']);
    assert.deepEqual(h.sides[0].slots,slots);
  }
  const broken=clone(q);
  broken.rules[0].sides[0].slots[4].call.args=['ghost'];
  rejected(proveCoRules(broken));
});

test('saved whole-program readings accept only the exact old or current head',()=>{
  for(const [path,expected,third] of [
    [[], 'identity(identity(a))','identity(a)'],
    [[L],'identity(a)','identity(identity(a))'],
    [[R,L,L],'identity(a)','identity(identity(a))']
  ]){
    const s=at(stay,path),fresh=proved(check(s));
    const cert=clone(fresh.certificate),answer=cert.answers[1];
    const head=fresh.rows.at(-1).co.head;
    assert.equal(head.main,expected);
    assert.deepEqual(answer.reading,head);
    assert.deepEqual(proved(replay(s,cert)).certificate,fresh.certificate);
    // shirlean-corule/1 used the instantiated rule main, here always 'a'.
    answer.reading.main='a';
    const original=clone(cert);
    rejected(verifyCoReading(parseCoSource(s).q,answer.proof,path,answer.reading));
    rejected(replayCoSource(s,cert,'check'));
    const migrated=proved(replay(s,cert));
    assert.deepEqual(cert,original);
    assert.deepEqual(migrated.rows,fresh.rows);
    assert.deepEqual(migrated.certificate,fresh.certificate);
    assert.deepEqual(proved(replay(s,clone(migrated.certificate))).rows,fresh.rows);
    for(const mutate of [
      a=>a.reading.main=third,
      a=>a.reading.main=' a ',
      a=>a.reading.params[0]='identity(a)',
      a=>a.reading.sides[1].candidate='identity(a)',
      a=>a.reading.sides[0].slots[0].term='a',
      a=>a.reading.sides[1].slots[0].call.args[0]='identity(a)',
      a=>a.reading.legacy=true,
      a=>a.proof.question.root='a',
      a=>a.proof.proofs[0].answers.pop(),
      a=>a.proof.proofs[0].source+=' '
    ]){
      const altered=clone(cert);
      mutate(altered.answers[1]);
      rejected(replay(s,altered));
    }
    rejected(replay(at(stay,[...path,R]),cert));
  }
});


test('both independent kinds of conditions are reported on check and detached replay',()=>{
  const mixed=tower.replace(same,'assume identity(a) == a\n'+same);
  for(const [source,given,laws,prefix] of [
    [stay,2,0,'在所列 2 条呈示条件下，'],
    [tower,0,1,'在所列 1 条全称条件下，'],
    [mixed,1,1,'在所列 1 条呈示条件和 1 条全称条件下，']
  ])for(const s of [source,at(source,[L])]){
    const fresh=proved(check(s));
    for(const p of [fresh,proved(replay(s,clone(fresh.certificate)))]){
      const goal=p.rows.at(-1),basis=p.basis.at(-1);
      assert.equal(p.claim,prefix+'规则可从根逐层展开');
      assert.equal(p.summary,'已证明 · '+p.claim);
      assert.equal(goal.statement,p.summary);
      assert.equal(goal.co.title,p.claim);
      assert.ok(goal.note.startsWith(prefix),goal.note);
      assert.equal(basis.header,p.claim);
      assert.equal(basis.result,p.summary);
      assert.equal(basis.conditions.length,given);
      assert.equal(basis.localLaws,laws);
      assert.equal(basis.aliases.length,laws);
      assert.equal(p.stats.conditions,given+laws);
    }
    const forged=clone(fresh.certificate);
    if(laws)forged.answers[1].proof.question.laws=[];
    else forged.answers[1].proof.question.source='let a = cell()';
    rejected(replay(s,forged));
  }
  // Without either premise this proposed tower has no derivation.
  const bare=tower.replace(/^law U.*\n/m,'').replace('    use U(x)\n','');
  rejected(check(bare));
  rejected(replay(bare,clone(proved(check(tower)).certificate)));
});

test('an explicit reading does not excuse an invalid root, local premise or unread position',()=>{
  const examples=[
    stay.replace('assume compose(a,a) == a',''),
    stay.replace('require compose(x,x) == x',''),
    stay.replace('x => stay(x)',''),
    stay.replace('R x {','R identity(x) {'),
    tower.replace('R identity(x) {\n        identity(identity(x)) => tower(identity(x))',
      'R identity(x) {\n        identity(identity(x)) => tower(x)')
  ];
  for(const s of examples)rejected(check(at(s,[L])));
});

test('a bounded reader enforces depth, address and work limits without returning a partial head',()=>{
  const q=parseCoSource(stay).q,{cert,read}=reader(q);
  const path=Array.from({length:CORULE_LIMITS.address},(_,i)=>i%2?L:R);
  const h=read(path);
  assert.equal(h.main,'identity(a)');
  proved(verifyCoReading(q,cert,path,clone(h)));
  rejected(readCoRule(q,cert,[...path,L]),'limit');
  rejected(verifyCoReading(q,cert,[...path,L],h),'limit');
  rejected(verifyCoReading(q,cert,path,h,{work:1}),'limit');
  rejected(readCoRule(q,cert,path,{work:1}),'limit');
  const bad=clone(h);
  let accessed=false;
  Object.defineProperty(bad,'main',{get(){accessed=true;return h.main}});
  rejected(verifyCoReading(q,cert,path,bad));
  assert.equal(accessed,false);
  const cycle=clone(h);
  cycle.sides[0].slots[0].call=cycle;
  rejected(verifyCoReading(q,cert,[],cycle),'limit');
  const deep=parseCoSource(stay).q;
  deep.source=deep.source.replace('let a = cell()','let p = cell()\nlet a = identity(p,128)');
  // After walking R, the selected L term is deep although the target rule
  // itself still has a small main and small arguments.
  const r=deep.rules[0],end=clone(r);
  end.name='end';
  deep.rules.push(end);
  r.sides[0].slots[0]={term:'identity(x,128)',call:{rule:'end',args:['x']}};
  r.sides[1].slots[0].call.args=['identity(x)'];
  const other=reader(deep);
  const short=Array(12).fill(R),long=Array(32).fill(R);
  assert.equal(other.read([...short,L]).main,other.read(short).sides[0].slots[0].term);
  rejected(readCoRule(deep,other.cert,[...long,L]),'limit');
  rejected(readCoRule(deep,other.cert,[...long,L,R]),'limit');
  // Conversely the legacy rule main can exceed the depth limit even when
  // the requested term and all output fields apart from that old main fit.
  r.sides[0].slots[0].term='x';
  end.main='identity(x,128)';
  const reversed=reader(deep);
  assert.equal(reversed.read([...short,L]).main,reversed.read(short).sides[0].slots[0].term);
  rejected(readCoRule(deep,reversed.cert,[...long,L]),'limit');
});
