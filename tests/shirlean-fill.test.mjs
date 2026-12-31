import test from 'node:test';
import assert from 'node:assert/strict';
import {check, replay, formatSource, LIMITS} from '../src/shiros/apps/web/shirlean/index.mjs';

const block = (names, requirements) => [
  'solve('+names.join(', ')+') {',
  ...requirements.map(r => '    require '+r), '}'
].join('\n');
const old = (x, k) => [
  'let '+x+' = cell()',
  'assume source('+x+', '+k+') == target('+x+', '+k+')',
  'assume compose('+x+', '+x+', axis='+k+') == '+x, ''
].join('\n');
const idem = (z, r=1) => z+' == compose('+z+', '+z+', axis='+r+')';
const pair = ['z == compose(w,w)', 'w == compose(z,z)'];
const equations = s => s.rows.filter(r => r.filling).map(r => r.filling);
const canon = tuples => tuples.map(t => JSON.stringify(t)).sort();
const copy = v => JSON.parse(JSON.stringify(v));
const cartesian = (...sets) => sets.reduce((tuples,items) => tuples.flatMap(t => items.map(v => t.concat([v]))),[[]]);

function checked(source) {
  const result = check(source);
  assert.ok(result.ok, source+'\n'+JSON.stringify(result.issue));
  const replayed = replay(source,copy(result.certificate));
  assert.ok(replayed.ok,JSON.stringify(replayed.issue));
  assert.deepEqual(replayed.rows,result.rows);
  assert.deepEqual(replayed.stats,result.stats);
  return result;
}

function rejected(source,code) {
  const result=check(source);
  assert.equal(result.ok,false,source);
  if (code) assert.equal(result.issue.code,code,JSON.stringify(result.issue));
  return result;
}

// Recheck a returned substitution with only ordinary judgments in the old
// presentation. No solve result is used as a new premise.
function materialize(prefix, names, terms, requirements) {
  const commands=names.map((name,i) => 'let '+name+' = '+terms[i]);
  return prefix+commands.concat(requirements.map(t=>'prove '+t)).join('\n');
}
function equivalent(prefix,actual,wanted) {
  if (actual===wanted) return true;
  const c=check(prefix+'compare('+actual+','+wanted+')');
  assert.ok(c.ok,JSON.stringify(c.issue));
  return c.rows.at(-1).state==='proved';
}
function inspect(prefix,names,requirements,expected,trials) {
  const s=prefix+block(names,requirements);
  const result=checked(s);
  assert.equal(equations(result).length,1);
  const f=result.rows.at(-1).filling;
  assert.deepEqual(f.names,names);
  assert.equal(f.candidates.length,names.length);
  assert.equal(f.trials,f.candidates.reduce((n,a)=>n*a.length,1));
  if(trials!==undefined) assert.equal(f.trials,trials,s);
  for (const list of f.candidates) {
    for(let i=0;i<list.length;i++)for(let j=0;j<i;j++)
      assert(!equivalent(prefix,list[i],list[j]),'duplicate candidate '+list[i]);
  }
  assert.equal(f.solutions.length,expected.length,s+'\n'+JSON.stringify(f));
  const matches=new Set();
  for(const terms of f.solutions){
    assert.equal(terms.length,names.length);
    assert(terms.every((term,i)=>f.candidates[i].includes(term)));
    checked(materialize(prefix,names,terms,requirements));
    const slots=[];
    for(let i=0;i<expected.length;i++)
      if(expected[i].every((t,j)=>equivalent(prefix,terms[j],t))) slots.push(i);
    assert.equal(slots.length,1,JSON.stringify({terms,expected}));
    assert(!matches.has(slots[0]),'same semantic solution twice');
    matches.add(slots[0]);
  }
  return {s,result,f};
}

test('SM92.22 has zero, one or two roots, even when the marked gap is several steps deep', () => {
  for(let k=1;k<=5;k++)for(let r=1;r<=5;r++){
    const list=k<r?[]:k===r?['x']:['source(x,'+(k-r)+')','target(x,'+(k-r)+')'];
    inspect(old('x',k),['z'],[idem('z',r)],list.map(x=>[x]),list.length);
  }
});

test('SM92.23 uses only old records and does not treat a request as a premise', () => {
  inspect('', ['z'],[idem('z')],[],0);
  inspect('let x=cell()\n', ['z'],[idem('z')],[],0);
  const prefix='let x = cell()\nassume source(x) == target(x)\nassume compose(x,x) == identity(source(x))\n';
  const {f}=inspect(prefix,['z'],[idem('z')],[],1);
  assert.deepEqual(f.candidates,[['x']]);
  checked(prefix+block(['z'],[idem('z')])+'\nseparate(x,identity(source(x)))');
});

test('SM92.24–26 follows both orders of an equality, and checks all four combinations', () => {
  const prefix=old('x',2);
  const same=[['source(x)','source(x)'],['target(x)','target(x)']];
  for(const req of [pair,['compose(w,w)==z','compose(z,z)==w'],[...pair].reverse()]){
    const {f}=inspect(prefix,['z','w'],req,same,4);
    assert.deepEqual(canon(f.solutions),canon(same));
  }
  inspect(prefix,['w','z'],[idem('z'),'w==z'],same,4);
});

test('SM92.25 distinguishes the ordered inputs of a recorded product', () => {
  const prefix='let u,v = cells()\nlet p = arrow(u,v)\nlet q = arrow(v,v)\nassume compose(q,p) == p\n';
  inspect(prefix,['z','w'],['z==compose(w,z)'],[['p','q']],1);
  inspect(prefix,['w','z'],['compose(w,z)==z'],[['q','p']],1);
  inspect(prefix,['z','w'],['z==compose(z,w)'],[],1);
  inspect(prefix,['z'],[idem('z')],[],1);
});

test('SM92.25 reads the last product and descends through all intervening lifts', () => {
  for(const n of [1,2,4]){
    const prefix='let x=cell()\nlet p=identity(x,'+n+')\nassume compose(p,p)==p\n';
    inspect(prefix,['z','w'],['z==compose(z,identity(w,'+n+'))'],[['p','x']],1);
    inspect(prefix,['z','w'],['z==compose(identity(w,'+n+'),z)'],[['p','x']],1);
    inspect(prefix,['z','w'],[idem('z'),'z==identity(w,'+n+')'],[['p','x']],1);
    inspect(prefix,['z','w','v'],[idem('z'),'z==identity(w,'+n+')','w==v'],[['p','x','x']],1);
  }
  const good='let o=cell()\nassume source(o)==target(o)\nlet p=identity(o)\nassume compose(p,p)==p\nassume compose(p,p,axis=2)==p\n';
  inspect(good,['z','w'],['z==compose(z,compose(identity(w),z,axis=2))'],[['p','o']]);
});

test('SM92.26 rejects just the incompatible trials, without adding seams or equalities', () => {
  const prefix='let u,v=cells()\nlet x=arrow(u,u)\nlet y=arrow(v,v)\nassume compose(x,x)==x\nassume compose(y,y)==y\n';
  const candidates=['x','y'];
  const req=[idem('z'),idem('w')];
  const diag=candidates.map(x=>[x,x]);
  inspect(prefix,['z','w'],req,cartesian(candidates,candidates),4);
  const res=inspect(prefix,['z','w'],[...req,'formed(compose(z,w))'],diag,4);
  inspect(prefix,['z','w'],[...req,'z==w'],diag,4);
  inspect(prefix,['z','w'],[...req,'x==y'],[],4);
  inspect(prefix,['z'],[idem('z'),'formed(compose(z,x))'],[['x']],2);
  const tail='\nseparate(u,v)\nseparate(x,y)\n'+block(['z'],[idem('z'),'z==y']);
  const repeated=checked(res.s+tail);
  assert.equal(equations(repeated).length,2);
  assert.deepEqual(equations(repeated)[1].solutions,[['y']]);
  rejected(res.s+'\nprove z==z');
});

test('SM92.26 checks a lifted cycle and unconstrained side equations in a non-graded table', () => {
  const prefix='let o=cell()\nassume identity(o)==o\nassume compose(o,o)==o\n';
  inspect(prefix,['z','w'],['z==compose(w,w)','w==identity(z)'],[['o','o']],1);
  inspect(prefix,['z','w'],['z==compose(w,w)','w==identity(z)','formed(compose(z,w,axis=3))'],[['o','o']],1);
});

test('SM92.26 deduplicates equal faces and equal inputs before taking the product', () => {
  const prefix=old('x',2)+old('y',2)+'assume x==y\nassume source(x)==target(x)\n';
  inspect(prefix,['z','w'],pair,[['source(x)','source(x)']],1);
});

test('SM92.27 attains the sharp bound with independent old names', () => {
  const prefix=old('x',3)+old('y',3);
  const all=['source(x,2)','target(x,2)','source(y,2)','target(y,2)'];
  inspect(prefix,['z','w'],[idem('z'),idem('w')],cartesian(all,all),16);
});

test('SM92.27 faces cannot be crossed to find a cycle, but can be checked as ordinary filters', () => {
  const prefix=old('x',2);
  const hidden='z==source(compose(identity(z),identity(z)))';
  rejected(prefix+block(['z'],[hidden]),'filling');
  rejected(prefix+block(['z'],['z==target(compose(identity(z),identity(z)))']),'filling');
  rejected(prefix+block(['z'],['z==compose(source(identity(z)),source(identity(z)))']),'filling');
  rejected(prefix+block(['z','w'],['z==compose(w,w)','w==source(identity(z))']),'filling');
  rejected(prefix+block(['z','w'],[idem('z'),'w==w']),'filling');
  rejected(prefix+block(['z','w'],[idem('z'),'w==compose(z,z)']),'filling');
  inspect(prefix,['z'],['z==identity(z)'],[],0);
  inspect(prefix,['z'],[idem('z'),hidden],[['source(x)'],['target(x)']],2);
});

test('solve checks the scope and grammar before accepting an empty list of candidates', () => {
  for(const req of ['parallel(z,z)','reverse(z,z)','separate(z,z)','formed(ghost)','z==compose(z,z,axis=0)']){
    rejected('let x=cell()\n'+block(['z'],[idem('z'),req]));
  }
  rejected('let x=cell()\n'+block(['x'],[idem('x')]));
  rejected('let x=cell()\nlet q=identity(x)\n'+block(['q'],[idem('q')]));
  rejected(block(['z','z'],[idem('z')]));
  rejected(block([],[]));
  rejected(block(['z'],[]));
  rejected('solve(z) {\nassume z == compose(z,z)\n}');
  rejected('solve(z) {\nrequire z == compose(z,z)');
  rejected('require x==x');
});

test('solve reports limits without treating oversized searches as empty solution sets', () => {
  const many=Array.from({length:13},(_,i)=>'u'+i);
  rejected(old('x',2)+block(many,many.map(x=>idem(x))),'limit');
  const ten=many.slice(0,10);
  rejected(old('x',2)+block(ten,ten.map(x=>idem(x))),'limit');
  rejected(old('x',1)+block(['z'],[idem('z',LIMITS.axis+1)]),'limit');
});

test('replay rechecks the negative and positive decisions in an exhaustive solve', () => {
  const s=old('x',2)+block(['z','w'],pair);
  const result=checked(s);
  const formatted=checked(formatSource(s));
  assert.deepEqual(canon(equations(formatted)[0].solutions),canon(equations(result)[0].solutions));
  for(const edit of [
    c=>c.answers.pop(),
    c=>{const a=c.answers.find(a=>a.model); assert(a);a.model.faces=[];},
    c=>{const a=[...c.answers].reverse().find(a=>a.proof); assert(a);a.proof=[];},
    c=>c.answers.push(copy(c.answers[0])),
  ]){
    const c=copy(result.certificate);
    edit(c);
    const r=replay(s,c);
    assert.equal(r.ok,false,String(edit));
    assert.equal(r.issue.code,'certificate',JSON.stringify(r.issue));
  }
});

test('SM92.24 erases zero unary counts on the bare variable side in both directions', () => {
  const expected=[['source(x)'],['target(x)']];
  const p=old('x',2);
  for(const bare of ['identity(z,0)','source(z,0)','target(z,0)','source(identity(target(z,0),0),0)']){
    inspect(p,['z'],[bare+'==compose(z,z)'],expected,2);
    inspect(p,['z'],['compose(z,z)=='+bare],expected,2);
  }
  inspect(p,['z'],['z==compose(source(z,0),target(z,0))'],expected,2);
});

test('SM92.26 agrees with direct enumeration of all sixteen binary operations on two loops', () => {
  // The two arrows share both endpoints. Every binary operation on them is
  // legal, and the four rows give exactly their old first-axis records.
  const labels=['x','y'];
  for(let table=0;table<16;table++){
    const op=(a,b)=>labels[(table>>(2*labels.indexOf(a)+labels.indexOf(b)))&1];
    let p='let o=cell()\nlet x=arrow(o,o)\nlet y=arrow(o,o)\n';
    for(const a of labels) for(const b of labels) p+='assume compose('+a+','+b+')=='+op(a,b)+'\n';
    const tuples=cartesian(labels,labels,labels);
    const expected=cartesian(labels,labels).filter(([z,w])=>z===op(w,w)&&w===op(z,z));
    inspect(p,['z','w'],pair,expected,4);
    for(const [requirements,predicate] of [
      [['z==compose(w,z)','w==compose(z,v)','formed(compose(v,z))'],
        ([z,w,v])=>z===op(w,z)&&w===op(z,v)],
      [['z==compose(w,compose(z,v))'],([z,w,v])=>z===op(w,op(z,v))],
      [['compose(compose(z,w),v)==z'],([z,w,v])=>z===op(op(z,w),v)]
    ]){
      inspect(p,['z','w','v'],requirements,tuples.filter(predicate),8);
    }
  }
});


test('SM92.25 a nearer product replaces both the outer axis and its accumulated lift count', () => {
  const p=[
    'let a=cell()', 'let u=arrow(a,a)', 'let v=arrow(a,a)',
    'let x=identity(u)', 'assume compose(x,x,axis=2)==x',
    'assume compose(v,v)==u', ''
  ].join('\n');
  // The axis-two root contributes x. The inner first-axis product can use
  // either the shallow record on u or the separate old record on v.
  inspect(p,['z','w'],['z==compose(z,identity(compose(w,w)),axis=2)'],
    [['x','u'],['x','v']],2);
});

test('marked cycles propagate over a chain stated backwards and over disconnected components', () => {
  const p=old('x',2);
  const d=['source(x)','target(x)'];
  inspect(p,['z','w','v','j'],['j==v','v==w','w==z',idem('z')],d.map(t=>[t,t,t,t]),16);
  inspect(p,['z','w','v'],['z==compose(w,w)','w==compose(z,z)',idem('v')],
    cartesian(d,d).map(([a,b])=>[a,a,b]),8);
});

test('a local name can be declared after solve and input aliases stay available', () => {
  const p=old('x',2)+'let a=source(x)\n';
  const s=p+block(['z'],[idem('z'),'z==a'])+'\nlet z=cell()\nseparate(z,a)\nprove a==source(x)';
  const c=checked(s);
  const f=equations(c)[0];
  assert.equal(f.solutions.length,1);
  assert(equivalent(p,f.solutions[0][0],'a'));
});
