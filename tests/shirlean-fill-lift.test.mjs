import test from 'node:test';
import assert from 'node:assert/strict';
import {check,replay,formatSource,LIMITS} from '../src/shiros/apps/web/shirlean/index.mjs';

const copy=v=>JSON.parse(JSON.stringify(v));
const block=(names,...rows)=>'solve('+names+') {\n'+rows.map(x=>'  require '+x).join('\n')+'\n}\n';
const cycle=(p,x='a')=>'let '+x+' = cell()\nassume identity('+x+','+p+') == '+x+'\n';
const name=(x,i)=>!i?x:'identity('+x+(i>1?', '+i:'')+')';
const table=r=>r.rows.filter(row=>row.filling).map(row=>row.filling);
const canon=rows=>rows.map(row=>JSON.stringify(row)).sort();

function checked(source){
  const r=check(source);
  assert.ok(r.ok,source+'\n'+JSON.stringify(r.issue));
  const z=replay(source,copy(r.certificate));
  assert.ok(z.ok,JSON.stringify(z.issue));
  assert.deepEqual(z.rows,r.rows);
  assert.deepEqual(z.stats,r.stats);
  for(const f of table(r)){
    assert.equal(f.trials,f.candidates.reduce((n,a)=>n*a.length,1));
    assert.equal(f.checks.length,f.trials);
    assert.deepEqual(f.checks.filter(t=>t.failed===null).map(t=>t.values),f.solutions);
    assert.equal(new Set(canon(f.checks.map(t=>t.values))).size,f.trials);
  }
  return r;
}
function rejected(source,code='filling'){
  const r=check(source);
  assert.equal(r.ok,false,source);
  assert.equal(r.issue.code,code,JSON.stringify(r.issue));
  assert.deepEqual(table(r),[]);
}
function inspect(prefix,vars,rows,expected,trials){
  const source=prefix+block(vars,...rows);
  const [f]=table(checked(source));
  assert.deepEqual(canon(f.solutions),canon(expected),source);
  assert.equal(f.trials,trials,source);
  // Every positive tuple must work in ordinary terms in the unextended table.
  for(const values of f.solutions){
    const binds=vars.split(',').map((x,i)=>'let '+x+' = '+values[i]);
    checked(prefix+binds.concat(rows.map(x=>'prove '+x)).join('\n'));
  }
  return f;
}

test('SM96.15 a single old lift cycle gives precisely its congruence classes at multiples of its period',()=>{
  for(let p=1;p<=6;p++){
    const keys=Array.from({length:p},(_,i)=>name('a',i));
    for(let n=1;n<=2*p+1;n++){
      const term='identity(x,'+n+')';
      const f=inspect(cycle(p),'x',[n%2?'x=='+term:term+'==x'],
        n%p?[]:keys.map(t=>[t]),p);
      assert.deepEqual(f.candidates,[keys]);
      assert.deepEqual(f.origins,[{kind:'lift',lifts:n,height:0,path:['x','x']}]);
    }
  }
});

test('SM96.15 old lift inputs alone are eligible, even when the old outputs are different',()=>{
  for(const old of ['', 'let a=cell()\n', 'let a=cell()\nlet b=identity(a)\n',
    'let a=cell()\nassume source(a)==a\nassume target(a)==a\n']){
    const f=inspect(old,'x',['x==identity(x)'],[],0);
    assert.deepEqual(f.candidates,[[]]);
  }
  const p='let a,b=cells()\nassume identity(a)==b\n';
  const empty=inspect(p,'x',['x==identity(x)'],[],1);
  assert.deepEqual(empty.candidates,[['a']]);
  assert.equal(empty.checks[0].kind,'不同余');
  const dedup='let a,b=cells()\nassume identity(a)==identity(b)\nassume identity(a)==a\n';
  inspect(dedup,'x',['x==identity(x)'],[['a']],1);
});

test('Two independent old cycles, correlated variables and the orientation of each equation',()=>{
  const p=cycle(2)+cycle(3,'b');
  for(let n=1;n<=6;n++){
    const expected=[];
    for(const [x,k] of [['a',2],['b',3]]) if(!(n%k))
      for(let i=0;i<k;i++)expected.push([name(x,i)]);
    inspect(p,'x',['x==identity(x,'+n+')'],expected,5);
  }
  for(let k=2;k<=4;k++)for(const [h,d] of [[1,1],[2,1],[2,2],[3,3]]){
    const eq=['x==identity(y,'+h+')','identity(z,'+d+')==y','z==x'];
    const solutions=[];
    for(let i=0;i<k;i++)for(let j=0;j<k;j++)for(let l=0;l<k;l++)
      if(i===(j+h)%k&&j===(l+d)%k&&l===i)
        solutions.push([name('a',i),name('a',j),name('a',l)]);
    inspect(cycle(k),'x,y,z',eq,solutions,k**3);
  }
});

test('A positive cycle propagates through later lifts, bare names, and the last product with its ordered slots',()=>{
  const a='a',b='identity(a)',c='identity(a, 2)';
  const f=inspect(cycle(3),'x,y,z',['y==z','x==identity(y,2)','x==identity(x,3)'],
    [[a,b,b],[b,c,c],[c,a,a]],27);
  assert.deepEqual(f.origins[2],{kind:'lift',lifts:2,height:0,path:['x','x','y','z']});
  const p=cycle(1)+'let b=bridge(a,a)\nlet d=bridge(a,a)\nassume compose(b,d)==a\n';
  const q=inspect(p,'x,y,z',['x==identity(x)','x==compose(y,z)'],[['a','b','d']],1);
  assert.deepEqual(q.origins,[
    {kind:'lift',lifts:1,height:0,path:['x','x']},
    {axis:1,slot:1,height:0,path:['x','x','y']},
    {axis:1,slot:2,height:0,path:['x','x','z']}
  ]);
});

test('The prior product strategy wins if a product cycle can already reach the same names',()=>{
  const old=cycle(1)+'assume compose(a,a)==a\n'+cycle(2,'b');
  const lift='x==identity(x)',prod='x==compose(x,x)',tail='x==identity(y)';
  for(const rows of [[lift,prod,tail],[tail,prod,lift]]){
    const f=inspect(old,'x,y',rows,[['a','source(a)']],1);
    assert.deepEqual(f.origins,[
      {axis:1,slot:1,height:0,path:['x','x']},
      {axis:1,slot:1,height:1,path:['x','x','y']}
    ]);
  }
  const q=inspect(old,'x,y',['x==compose(y,y)','y==identity(x)'],[['source(a)','a']],1);
  assert.equal(q.origins[0].height,1);
  assert.equal(q.origins[1].axis,1);
  const independent=inspect(old,'x,y',[prod,'y==identity(y,2)'],
    [['a','a'],['a','b'],['a','identity(b)']],3);
  assert.equal(independent.origins[0].axis,1);
  assert.equal(independent.origins[1].kind,'lift');
});

test('Zero unary counts disappear without positive length, positive faces still block the path',()=>{
  for(const rows of [
    ['x==x'],['x==identity(x,0)'],['identity(x,0)==target(x,0)'],
    ['x==source(identity(x,2))'],['target(identity(x,2))==x'],
    ['x==identity(source(x))'],['x==identity(target(x))'],
    ['formed(identity(x))'],['identity(x)==identity(x)']
  ])rejected(cycle(1)+block('x',...rows));
  for(const rows of [
    ['x==identity(y,0)','x==y'],['x==identity(y)','y==y'],
    ['x==identity(x)','y==identity(x)'],['x==identity(y)','y==source(identity(x))']
  ])rejected(cycle(1)+block('x,y',...rows));
  for(const z of ['source(x,0)','target(x,0)','identity(x,0)','identity(target(source(x,0),0),0)']){
    const f=inspect(cycle(2),'x',[z+'==identity(identity('+z+'),1)'],
      [['a'],['identity(a)']],2);
    assert.equal(f.origins[0].lifts,2);
  }
  inspect(cycle(1),'x',['x==identity(x)','source(identity(x,2))==x'],[['a']],1);
});

test('All extra guards are checked in the old presentation, even with a lossless formatting round trip',()=>{
  const p=cycle(3);
  const eq=['identity(x,3)==x','y==identity(y,3)','formed(compose(x,y))'];
  const rows=Array.from({length:3},(_,i)=>[name('a',i),name('a',i)]);
  const f=inspect(p,'x,y',eq,rows,9);
  assert.equal(f.checks.filter(t=>t.kind==='接缝不成立').length,6);
  const source=p+block('x,y',...eq)+'separate(a,identity(a))\n'+block('z','z==identity(z)');
  const result=checked(source);
  assert.deepEqual(table(result).map(t=>t.solutions),[rows,[]]);
  assert.deepEqual(table(checked(formatSource(source))).map(t=>t.solutions),[rows,[]]);
});

test('Limits and bad scope fail before an empty candidate list can disguise a malformed problem',()=>{
  const many=Array.from({length:13},(_,i)=>'x'+i);
  const each=v=>block(v.join(','),...v.map(x=>x+'==identity('+x+',2)'));
  rejected(cycle(2)+each(many),'limit');
  rejected(cycle(2)+each(many.slice(0,10)),'limit');
  rejected(cycle(49)+block('x','x==identity(x,49)'),'limit');
  rejected(block('x','x==identity(x,'+(LIMITS.axis+1)+')'),'limit');
  const nested='x==identity(identity(identity(x,128),128),128)';
  for(const p of ['',cycle(1)])rejected(p+block('x',nested),'limit');
  rejected(block('x','x==identity(x)','formed(ghost)'));
  rejected(block('x','x==identity(x)','x==compose(x,x,axis=0)'));
});

test('Replay rechecks every retained and rejected pair, not the displayed solution list',()=>{
  const source=cycle(2)+block('x,y','x==identity(y)','identity(x)==y');
  const r=checked(source);
  assert.equal(table(r)[0].solutions.length,2);
  for(const edit of [
    c=>c.answers.pop(),c=>c.answers.push(copy(c.answers[0])),
    c=>c.answers.find(a=>a.model).model.faces=[],
    c=>c.answers.findLast(a=>a.proof).proof=[['hyp',99999]]
  ]){
    const c=copy(r.certificate);edit(c);
    const replayed=replay(source,c);
    assert.equal(replayed.ok,false);
    assert.equal(replayed.issue.code,'certificate');
  }
  assert.equal(replay(source.replace('identity(y)','identity(y,2)'),r.certificate).ok,false);
});

test('Successive solve blocks use the records visible at each block entry, not later equations',()=>{
  const src=[
    'let a,b=cells()', 'let U=identity(a)',
    block('x','identity(x)==x'), 'assume U==b',
    block('x','identity(x)==x'), 'separate(a,b)',
    'assume identity(b)==a', block('x,y','x==identity(y)','y==identity(x)'),
    'separate(a,b)'
  ].join('\n');
  for(const text of [src,formatSource(src)]){
    const rows=table(checked(text));
    assert.deepEqual(rows.map(x=>x.candidates),[[[]],[['a']],[['a','b'],['a','b']]]);
    assert.deepEqual(rows.map(x=>x.trials),[0,1,4]);
    assert.deepEqual(rows.map(x=>x.solutions),[[],[],[['a','b'],['b','a']]]);
  }
});
