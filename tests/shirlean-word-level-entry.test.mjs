import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {check,replay,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';
import {parseWordLevelSource} from '../src/shiros/apps/web/shirlean/word-level-source.mjs';
import {wordLevelDrafts} from '../src/shiros/apps/web/shirlean/word-level-drafts.mjs';
import {allAxesDrafts} from '../src/shiros/apps/web/shirlean/all-axes-drafts.mjs';

const samples=wordLevelDrafts.map(x=>x.source),json=JSON.stringify;
const [zero,weighted,one,two,lift]=samples;
function accept(s) {
  const r=check(s);
  assert.ok(r.ok,json(r.issue));assert.equal(r.judgment,'word-level');
  assert.equal(r.status,'verified');assert.equal(r.mode,'check');
  const c=r.certificate,a=c.answers[0];
  assert.equal(a.kind,'word-level');assert.equal(a.syntax,'shirlean.word-level-source/1');
  assert.equal(a.mode,'minimum-level');assert.equal(a.source,s);assert.equal(c.source,s);
  assert.equal(a.proof.format,'shirlean.first-axis-level/1');
  assert.equal(json(a.proof.question),json(parseWordLevelSource(s).question));
  for (const p of [c,json(c),new TextEncoder().encode(json(c))])
    assert.deepEqual(replay(s,p),{...r,mode:'replay'});
  const f=formatSource(s);
  assert.equal(formatSource(f),f);
  assert.equal(json(check(f).certificate.answers[0].proof),json(a.proof));
  return r;
}
function reject(r,code='certificate',line) {
  assert.equal(r.ok,false);assert.equal(r.issue.code,code,json(r.issue));
  if(line!==undefined) assert.equal(r.issue.line,line);
  for (const key of ['level','attainableAtN','minimum','answer','wordLevel','allAxes','certificate','claim','summary','stats'])
    assert.ok(!Object.hasOwn(r,key),key);
}
function tamper(s,fn) {
  const c=JSON.parse(json(check(s).certificate));
  fn(c.answers[0].proof,c.answers[0],c);
  reject(replay(s,c));
}
test('词呈示的初项、末项、空要求和同一词对的两种长度',()=>{
  const reports=samples.map(accept);
  assert.deepEqual(reports.map(r=>[r.level,r.attainableAtN,r.wordLevel.kind]),[
    [0,true,'zero'],[1,true,'chain'],[2,false,'elimination'],[2,true,'chain'],[4,false,'elimination']]);
  const [,r1,r2,r3]=reports.map(r=>r.certificate.answers[0].proof);
  assert.deepEqual(r1.upper.weights,['4','2','1']);
  assert.deepEqual(r2.lower.rows[0].delta,['1']);
  assert.deepEqual(r3.upper.weights,['2','1']);
  assert.deepEqual(r3.upper.columns[1].x,['e']);
  assert.deepEqual(r3.upper.columns[1].steps,[[['P','1'],['P','0']]]);
  assert.deepEqual(r2.question.words,r3.question.words);
  assert.deepEqual(r2.question.pairs,r3.question.pairs);
  const none=accept('wordLevel n=9007199254740991\nbranches []\ninitialNonbasic []\npair e, e');
  assert.deepEqual([none.level,none.attainableAtN],[0,true]);
  assert.equal(accept(lift.split('pair ')[0]).level,3);
});
test('词的别名按先后次序取值，同一词可占两个位置，重复的词对保留两项',()=>{
  const s='// 词\nwordLevel n = 2\nbranches [constructor, __proto__]\ninitialNonbasic [__proto__, constructor]\n'+
    'word a = last(constructor)\nword b = compose(\n(a), a, axis=1)\nword c = b\npair b, c\npair b, c\n';
  const q=accept(s).certificate.answers[0].proof;
  assert.deepEqual(q.question.A,[1,0]);assert.deepEqual(q.question.words,[['x',0],['compose',1,0,0]]);
  assert.deepEqual(q.question.pairs,[[1,1],[1,1]]);
  assert.deepEqual(q.upper.f,[['kappa-ab',1,1,'2'],['kappa-ab',1,1,'2']]);
  const a=weighted.replace('pair last(a), twiceB','pair compose(e, last(a)), twiceB');
  assert.equal(accept(a).level,1);
  const b=a.replace('compose(e, last(a))','compose(last(a), e)');
  const proof=JSON.parse(json(check(a).certificate));
  proof.source=proof.answers[0].source=b;
  reject(replay(b,proof));
});
test('词呈示不接受通用代换语言、越轴、遗漏初项要求或未形成的词',()=>{
  for (const [s,line] of [
    [one.replace('n=1','n=0'),1],[one.replace('n=1','1'),1],[one.replace('[a, b]','[a, a]'),2],
    [one.replace('[a, b]','[e, b]'),2],[one.replace('[a]','[c]'),3],[one.replace('[a]','[a, a]'),3],
    [one.replace('initialNonbasic [a]',''),5],[one.replace('last(b))','last(b), axis=2)'),5],
    [one.replace('last(b))','last(b), axis=0)'),5],[one.replace('last(b)','s(b)'),5],
    [one.replace('last(a)','a'),6],[one.replace('last(a)','initial(a)'),6],
    [one.replace('word twiceB','word a'),5],[one.replace('compose(last(b), last(b))','twiceB'),5],
    [one+'word z = e',7],[one+'same a, b',7],[one+'assume e == e',7],
    [one.replace('word twiceB','word dead = last(z)\nword twiceB'),5]
  ])reject(check(s),'syntax',line);
  const old=allAxesDrafts[2].source;
  assert.equal(check(old).minimum,3);
  reject(replay(one,check(old).certificate));
  assert.equal(replay(old,check(one).certificate).ok,false);
});
test('逐字原稿、内外模式、实际问题、括号和初项次序均须相符',()=>{
  const c=check(two).certificate;
  reject(replay(one,c));reject(replay(two+' ',c));reject(replay(two,c.answers[0].proof));
  for(const fn of [
    (p,a,c)=>{c.source=one},(p,a)=>{a.source=one},(p,a)=>{a.mode='minimum'},
    (p,a)=>{a.syntax='shirlean.all-axes-source/1'},(p,a)=>{a.kind='all-axes'},
    p=>{p.question.n=1},p=>{p.question.A=[]},p=>{p.question.words[1][1]=0},
    p=>{p.question.pairs[0].reverse()},p=>{p.level=0},p=>{p.attainableAtN=1},
    (p,a,c)=>{c.work=100000000},(p,a,c)=>{c.answers.push(a)},p=>{p.work=100000000}]) tamper(two,fn);
  tamper(weighted,p=>p.question.A.reverse());
  const changed=JSON.parse(json(c));changed.source=changed.answers[0].source=one;
  reject(replay(one,changed));
});
test('下界消元、零级常值、真实代换和末项比较都要重算',()=>{
  for(const fn of [
    p=>{p.lower.forced=1},p=>{p.lower.rows.pop()},p=>{p.lower.rows[0].delta[0]='0'},
    p=>{p.lower.rows[0].next.push(['0','0'])},p=>{p.upper.f[0][3]=2},
    p=>{p.upper.bind[0]='K'},p=>{p.upper.weights[1]='1'},p=>{p.upper.columns[0].x=['e']}])tamper(one,fn);
  for(const fn of [
    p=>{p.lower.i=1},p=>{p.upper.weights[1]='0'},p=>{p.upper.columns[1].steps[0][1]=['P','1']},
    p=>{p.upper.columns[0].steps[0][1][3][1]='0'},p=>{p.upper.f[0][3]='4'},p=>{p.upper.f[0][1]=0}])tamper(two,fn);
  tamper(zero,p=>{p.upper.columns[0]=['constant','v']});
  tamper(zero,p=>{p.lower={kind:'chain',i:0}});
  tamper(lift,p=>{p.upper.columns[0].steps[0].reverse()});
});
test('词呈示证书保留 JSON 整数字面量，拒绝重复键和字节顺序标记',()=>{
  const c=check(two).certificate,text=json(c);
  for(const s of ['','\uFEFF'+text,'\uFEFF\uFEFF'+text,
    text.replace('"n":2','"n":2.00000000000000001'),text.replace('"n":2','"n":2e0'),
    text.replace('"n":2','"n":1,"n":2'),text.replace('"n":2','"\\u006e":2,"n":2'),
    text.replace('"A":[0]','"A":[-0]'),text.replace('"A":[0]','"A":[1e-400]'),
    text.replace('"format":','"for\\u006dat":"bad","format":')]) {
    assert.notEqual(s,text);reject(replay(two,s));
  }
  reject(replay(two,new Uint8Array([255])));
  const c2=JSON.parse(text);let touched=false;
  Object.defineProperty(c2,'source',{enumerable:true,get(){touched=true;return two}});
  reject(replay(two,c2));assert.equal(touched,false);
});
test('外给预算可以约束求解和重放，预算不足及规模越界均无结论',()=>{
  const c=check(two).certificate;
  reject(check(two,{work:0}),'limit');reject(replay(two,c,{work:0}),'limit');
  reject(replay(two,json(c),{work:0}),'limit');
  reject(check(two,{work:100000001}),'presentation');
  reject(replay(two,c,{work:100000001}));
  assert.ok(replay(two,c,{work:100000000}).ok);
  reject(check(one.replace('n=1','n=20001')),'limit',1);
  reject(check(one.replace('n=1','n=9007199254740992')),'limit',1);
  const bytes=new TextEncoder().encode(' '.repeat(8*1024*1024)+json(c));
  Object.defineProperty(bytes,'byteLength',{value:1});
  reject(replay(two,bytes),'limit');
  const names=Array.from({length:550},(_,i)=>'b'+i);
  const matrix='wordLevel n=2\nbranches ['+names.join(',')+']\ninitialNonbasic [b0]\npair last(b0), e';
  reject(check(matrix),'limit');
});
test('回放在移除两组求解入口后仍逐份通过，损坏下界须失败',()=>{
  const source=[
    'import {registerHooks} from "node:module"; import {readFileSync} from "node:fs";',
    'import assert from "node:assert/strict";',
    'registerHooks({load(u,c,next){if (/(?:index|word-level-(?:source-check|solve)|all-axes-(?:source-check|query))\\.mjs$/.test(u))throw Error(u);return next(u,c)}});',
    'const {replay}=await import('+json(new URL('../src/shiros/apps/web/shirlean/replay.mjs',import.meta.url).href)+');',
    'for(const [s,c] of JSON.parse(readFileSync(0,"utf8"))){assert.ok(replay(s,c).ok);const a=c.answers[0];if(a.kind==="word-level"){a.proof.lower={kind:"invalid"};assert.equal(replay(s,c).ok,false)}}'
  ].join('\n');
  const input=json([...samples,...allAxesDrafts.map(a=>a.source)].map(s=>[s,check(s).certificate]));
  const posted=spawnSync(process.execPath,['--input-type=module','-e',source],{input,encoding:'utf8'});
  assert.equal(posted.status,0,posted.stderr);
});
