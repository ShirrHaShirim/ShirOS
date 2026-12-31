import test from 'node:test';
import assert from 'node:assert/strict';
import {check,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';
import {replay} from '../src/shiros/apps/web/shirlean/replay.mjs';
import {parseRecordSource} from '../src/shiros/apps/web/shirlean/record-source.mjs';

// Single-premise failures. Each corrected program has its own legal proof.
const cases={
main:['eliminate graded','name a: 0, b: 0','have bad = base(a,b)','have old = name(a)','show formed(a)'],
prefix:['eliminate graded','name a: 1, b: 1','assume compose(b,a) == a','assume s(b) == t(a)','show ok'],
strict:['eliminate graded','name a: 1, b: 1','assume a == b','comparison D(a: 1, b: 1) {','    endpoints a -> a','    strict {','        have bad = base(a,b)','        have ok = refl(a)','    }','}','show ok'],
admit:['eliminate graded','name a: 1, b: 1','assume a == b','comparison D(a: 1) {','    endpoints a -> a','    strict basic','}','comparison E(a: 1, b: 1) {','    endpoints D(a) -> D(a)','    strict basic','    admit {','        have bad = base(a,b)','        have A = name(a)','        have D = apply(D, [A], [], A, A)','        have S = s(D)','        have T = t(D)','        have ps = refl(S)','        have pt = refl(T)','        return D, D, ps, pt','    }','}','show ok'],
endpoint:['eliminate graded','comparison D(x: 1, y: 1) {','    endpoints compose(x,y) -> compose(x,y)','    strict basic','}','show ok'],
condition:['eliminate graded','comparison D(x: 1, y: 1) {','    require s(x,2) == t(y,2)','    endpoints x -> x','    strict basic','}','show ok'],
dimension:['eliminate graded','name a: 1, b: 0','assume a == b','show ok'],
};
const expected={main:3,prefix:3,strict:7,admit:12,endpoint:3,condition:3,dimension:3};

function corrected(k,source) {
  if(k==='prefix')return source.replace('assume compose(b,a) == a\nassume s(b) == t(a)',
    'assume s(b) == t(a)\nassume compose(b,a) == a');
  return source.replace('base(a,b)','base(a,a)').replace('s(x,2)','s(x)').replace('t(y,2)','t(y)')
    .replace('name a: 1, b: 0','name a: 1, b: 1')
    .replace('    endpoints compose','    require s(x) == t(y)\n    endpoints compose');
}
function wrong(result,source,line,column=null) {
  assert.equal(result.ok,false);
  assert.equal(result.issue.line,line,JSON.stringify(result.issue));
  assert.equal(result.rows[0].line,line);
  const raw=source.split(/\r\n?|\n/)[line-1];
  assert.equal(result.issue.column,column??1+raw.search(/\S/));
  assert.equal(result.rows[0].raw,raw);
  assert.ok(!Object.hasOwn(result,'certificate'));
}
function valid(source) {
  const result=check(source);
  assert.ok(result.ok,JSON.stringify(result.issue));
  const c=JSON.parse(JSON.stringify(result.certificate));
  assert.ok(replay(source,c).ok);
  return c;
}
const variants={
  original:s=>s,
  formatted:s=>formatSource(s),
  bottomless:s=>s.replace('graded','bottomless').replace(/: [01]/g,''),
  relative:s=>s.replace('graded','graded to 1'),
  comments:s=>'# header\n\n'+s
};
for(const [k,lines] of Object.entries(cases)) {
  const src=lines.join('\n');
  for(const [mode,convert] of Object.entries(variants)) {
    if(mode==='bottomless'&&['condition','dimension'].includes(k))continue;
    test('原文定位与回放 '+k+' · '+mode,()=>{
      const bad=convert(src), good=convert(corrected(k,src));
      const line=expected[k]+(mode==='comments'?2:0);
      wrong(check(bad),bad,line);
      const c=valid(good);
      // Bind both outer occurrences and the inner problem to the broken
      // premise. Old local scripts, trace and proof data must be rejected.
      c.source=c.answers[0].source=bad;
      c.answers[0].proof.problem=parseRecordSource(bad).problem;
      wrong(replay(bad,c),bad,line);
    });
  }
}
const joined='eliminate graded\nname a: 1, b: 1\nassume a == b\nhave bad = base(a,b)\nhave old = name(a)\nshow formed(a)';
const connected=corrected('prefix',cases.prefix.join('\n'));
const endpoint=corrected('endpoint',cases.endpoint.join('\n'));
const admitted=cases.admit.join('\n').replace('    endpoints D(a)','    require a == b\n    endpoints D(a)');
const strict=cases.strict.join('\n').replace('    endpoints','    require a == b\n    endpoints');
for(const [label,source,part,line] of [
  ['主推导',joined,p=>p.ground,4],
  ['前缀接合',connected,p=>p.ground,4],
  ['指标端点',endpoint,p=>p.admissions[0].weak,4],
  ['严格推导',strict,p=>p.admissions[0].strict,8],
  ['准入推导',admitted,p=>p.admissions[1].weak,13],
  ['原推导',variants.relative(joined),p=>p.sourceCheck,4],
  ['相对代入',variants.relative(joined),p=>p.relative.script,4]
])test('局部证明的损坏定位到请求该证明的指令 · '+label,()=>{
  const src=source.replaceAll('\n','\r\n');
  const c=valid(src);
  for(const corrupt of [xs=>xs[0]={proof:[]},xs=>xs[0]={},xs=>xs.length=0]) {
    const fake=structuredClone(c);
    const local=part(fake.answers[0].proof);
    assert.ok(local.answers.length);
    corrupt(local.answers);
    wrong(replay(src,fake),src,line);
  }
  assert.ok(replay(src,c).ok);
});
test('名字与边界条件保留各自在原声明表中的下标',()=>{
  const src='eliminate graded\nname a: 1, b: 1\nshow ok';
  const c=valid(src);
  const inner=c.answers[0].proof;
  inner.ground.source=inner.ground.source.replace('let b =','let z =');
  wrong(replay(src,c),src,2,12);
  const s=endpoint.replace('    endpoints','    require x == x\n    endpoints');
  const z=valid(s), g=z.answers[0].proof.admissions[0];
  g.weak.source=g.weak.source.replace('assume p0 == p0','assume p0 == p1');
  wrong(replay(s,z),s,4);
});
test('层号注释分段、长声明表和多行规则',()=>{
  const names=Array.from({length:101},(_,i)=>'q'+i+': 1').join(', ');
  const src=cases.main.join('\n').replace('name a: 0, b: 0','name a: 0, b: 0, '+names);
  wrong(check(src),src,3);
  const mixed=joined.replace('name a: 1, b: 1','name a: 1, b: 1, '+names);
  const c=valid(mixed);
  assert.equal(c.answers[0].proof.ground.source.split('// dims ').length,3);
  c.answers[0].proof.ground.answers[0]={proof:[]};
  wrong(replay(mixed,c),mixed,4);
  const multi=cases.main.join('\r\n').replace('have bad = base(a,b)','  have bad = base(\r\n a,b)');
  wrong(check(multi),multi,3,3);
});
test('返回引用与端点限制定位到对应子句',()=>{
  const src=admitted.replace('return D, D, ps, pt','return D, D, pt, ps');
  wrong(check(src),src,20);
  const d='eliminate graded\ncomparison D(x: 0) {\n   endpoints x -> x\n   strict basic\n}\nshow ok';
  wrong(check(d),d,3);
});

// At an exact whole-line cut, the first missing instruction starts after
// the separator, even when that separator is missing from the certificate.
test('重复的自反证明改为不同余判断时，前缀后的首条指令定位到新判断',()=>{
  const good=['eliminate bottomless to 1','name a, b','have x = base(a,a)',
    'have p = base(a,a)','have old = name(a)','show formed(a)'].join('\n');
  const bad=good.replace('p = base(a,a)','p = base(a,b)');
  const c=valid(good);
  c.source=c.answers[0].source=bad;
  c.answers[0].proof.problem=parseRecordSource(bad).problem;
  wrong(check(bad),bad,4);
  wrong(replay(bad,c),bad,4);
});

for(const graded of [true,false])for(const target of [0,1])
test('各局部指令的完整行前缀、保留换行和行内截断 · '+(graded?'graded':'bottomless')+' · '+target,()=>{
  const rows=['eliminate graded to '+target,'name a: 1, b: 1','assume a == b','comparison D(x: 1) {',
    '    endpoints x -> x','    strict {','        have A = refl(x)','        have B = refl(x)',
    '    }','}','have x = name(a)','have y = name(b)','have d = apply(D,[x],[],x,x)',
    'have e = base(a,b)','show a == b']
    .map(s=>graded?s:s.replace('graded','bottomless').replaceAll(': 1',''));
  const text=rows.join('\n'),c=valid(text),header=graded?2:1;
  const parts=[
    [p=>p.admissions[0].weak,[4,5,5,5,5]],
    [p=>p.admissions[0].strict,[4,7,8,8]]
  ];
  if(target)parts.push(
    [p=>p.sourceCheck,[2,2,3,11,12,13,13,13,13,13,13,14,14]],
    [p=>p.relative.script,[2,2,3,11,12,13,13,13,13,14,14,15]]
  );
  else parts.push([p=>p.ground,[2,2,3,11,12,13,13,13,13,13,13,14,14,15]]);
  for(const [part,expected] of parts) {
    const script=part(c.answers[0].proof).source.split('\n');
    assert.equal(script.length,header+expected.length);
    expected.forEach((line,j)=>{
      const i=header+j, prefix=script.slice(0,i).join('\n');
      const column=line===2?(j===0?rows[1].indexOf(' a')+2:rows[1].indexOf('b')+1):null;
      for(const replacement of [prefix,prefix+'\n',prefix+'\n'+script[i].slice(0,-1),
        script.map((row,k)=>k===i?'!'+row:row).join('\n')]) {
        const fake=structuredClone(c);
        part(fake.answers[0].proof).source=replacement;
        wrong(replay(text,fake),text,line,column);
      }
    });
  }
});
