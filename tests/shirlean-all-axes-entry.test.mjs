import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {check,replay,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';
import {allAxesDrafts} from '../src/shiros/apps/web/shirlean/all-axes-drafts.mjs';
import {parseAllAxesSource} from '../src/shiros/apps/web/shirlean/all-axes-source.mjs';
import {finiteExpDrafts} from '../src/shiros/apps/web/shirlean/finite-exp-drafts.mjs';
import {orbitPresentationDrafts} from '../src/shiros/apps/web/shirlean/orbit-presentation-drafts.mjs';

const samples=allAxesDrafts.map(d=>d.source),json=JSON.stringify;
function reject(r,code='certificate',line) {
  assert.equal(r.ok,false);assert.equal(r.issue.code,code,json(r.issue));
  if(line!==undefined) assert.equal(r.issue.line,line);
  for(const key of ['minimum','answer','answers','allAxes','certificate','claim','summary','stats'])
    assert.equal(Object.hasOwn(r,key),false,key);
}
function valid(s) {
  const r=check(s);
  assert.ok(r.ok,json(r.issue));
  assert.equal(r.judgment,'all-axes');
  const c=r.certificate;
  assert.equal(c.source,s);
  assert.equal(c.answers[0].mode,r.allAxes.kind);
  assert.deepEqual(replay(s,c),{...r,mode:'replay'});
  assert.deepEqual(replay(s,json(c)),{...r,mode:'replay'});
  const formatted=formatSource(s);
  assert.equal(formatSource(formatted),formatted);
  assert.deepEqual(check(formatted).allAxes.result,r.allAxes.result);
  return r;
}
const source=(mode,body='',suffix='')=>'allAxes '+mode+' Y\npresentation Y {\n'+body+'}\n'+suffix;
const positions='select p = x\nselect q = y\n';
test('三种指定项判断，逐对给出答案、共同实现、最少树数和无解证据',()=>{
  const [u,c,m,n]=samples.map(valid);
  assert.deepEqual(u.answers,['yes','yes','no','no']);
  assert.equal(Object.hasOwn(u,'answer'),false);
  assert.deepEqual(u.allAxes.result.basic,[true,true,false]);
  assert.equal(c.answer,'yes');assert.equal(c.allAxes.result.summary.sourceAxis,3);
  assert.equal(c.allAxes.result.summary.maximumShapes,2);
  assert.equal(m.answer,'yes');assert.equal(m.minimum,3);
  assert.ok(m.allAxes.result.summary.branches>0);
  assert.equal(n.answer,'no');assert.equal(n.allAxes.result.conflict,0);
  assert.equal(valid(samples[3].replace('conditions','minimum')).minimum,null);
});
test('指定列可空或重列。星号只在合法的条件位置使用',()=>{
  assert.equal(valid(source('minimum')).minimum,0);
  assert.equal(valid(source('minimum','','different basic, basic')).minimum,null);
  assert.equal(valid(source('minimum','','same basic, basic')).minimum,0);
  const multi=source('universal','name x, y\nlet z = I(x, times=2)\n',
    'select a = compose(\nz,z,axis=2)\nselect b = compose(z,z,2)\ntest a, b\ntest a, basic');
  assert.deepEqual(valid(multi).answers,['yes','no']);
  assert.deepEqual(valid(source('universal','name x, y\n',positions)).answers,[]);
  assert.deepEqual(parseAllAxesSource(samples[0]).question.tests,[[0,1],[0,null],[2,null],[0,2]]);
  const same=source('conditions','name x, y\n',positions);
  for(const row of ['test p, q','same x, q','congruent basic, p','congruent p, basic',
     'select x = y','select p = y','select basic = y','select rec = p','same p, q extra',
     'same p, q\nselect t = y']) reject(check(same+row),'syntax');
  reject(check(source('universal','name x, y\n',positions+'test basic, q')),'syntax',7);
  reject(check(source('universal','name x, y\n',positions+'same p, q')),'syntax',7);
});
test('先核接合。附加同树、实际同余或后来声明都不能补足原来的形成',()=>{
  const q=source('conditions','name x, y\n',positions+'select z = compose(x, y, axis=0)\n');
  for(const row of ['same p, q','congruent p, q'])reject(check(q+row),'presentation',7);
  const late=source('minimum','name x, y\nlet z = compose(x,y,0)\nassume x == y\n',positions);
  reject(check(late),'presentation',4);
  const eq=source('minimum','name x, y\nassume x == y\nlet z = compose(x,y,0)\n',positions);
  assert.equal(valid(eq).minimum,1);
  reject(check(source('conditions','name a\n','select p = compose(a, a, axis=8193)')),'limit',5);
  const forced=source('minimum','name x, y\nassume s(x) == x\nassume s(y) == y\n',positions);
  assert.equal(valid(forced+'different p, q').minimum,null);
  reject(check(forced+'select z = compose(x, y, 0)'),'presentation',9);
});
test('原文和模式外给。篡改原文、调换模式、缩短分支和添加自报结果均拒绝',()=>{
  for(const s of samples) {
    const c=check(s).certificate;
    reject(replay(s+' ',c));
    for(const change of [
      d=>d.source+=' ',d=>d.answers[0].source+=' ',d=>d.answers[0].syntax+='!',
      d=>d.answers[0].kind='finite-exp',d=>d.answers[0].mode='test',
      d=>d.answers[0].answer='yes',d=>d.answers[0].proof.question.roots.reverse(),
      d=>d.answers[0].proof.graph.H.push([0,0,0]),d=>d.answers.push(d.answers[0]),
      d=>d.answers[0].proof.graph.roots.pop(),d=>d.result='verified'
    ]) {
      const v=structuredClone(c);change(v);reject(replay(s,v));
    }
  }
  const s=samples[2],c=check(s).certificate;
  for(const change of [
    p=>p.lower.pop(),p=>p.lower.push(p.lower[0]),p=>p.lower[0][1].reverse(),
    p=>p.upper.realization.values.pop(),p=>p.minimum=1,p=>p.upper.pairs.push([0,1])
  ]) {
    const v=structuredClone(c);change(v.answers[0].proof);reject(replay(s,v));
  }
  const d=check(s.replace('minimum','conditions')).certificate;
  d.source=d.answers[0].source=s;d.answers[0].mode='minimum';
  reject(replay(s,d));
  const bad=source('conditions','name x, y\nlet h = compose(x, y)\n',positions);
  d.source=d.answers[0].source=bad;d.answers[0].mode='conditions';
  reject(replay(bad,d),'presentation',4);
});
test('文本证书先核整数记法及转义后键名，拒绝覆写和舍入',()=>{
  const source=samples[2],c=json(check(source).certificate);
  for(const s of ['',c+'x',c.replace('"minimum":3','"minimum":3.0000000000000001'),
      c.replace('"different":','"differ\\u0065nt":[],"different":'),
      c.replace('"name",0','"name",1e-400'),c.replace('"mode":','"mode":"conditions","mode":'),
      '\ufeff\ufeff'+c]) reject(replay(source,s));
  assert.equal(replay(source,'\ufeff'+c).minimum,3);
  reject(replay(source,' '.repeat(8*1024*1024+1)),'limit');
});
test('旧基本代表和呈示入口仍按自己的判断重放',()=>{
  for(const d of [finiteExpDrafts[0],orbitPresentationDrafts[0]]) {
    const r=check(d.source);
    assert.ok(r.ok);assert.ok(replay(d.source,r.certificate).ok);
    reject(replay(samples[0],r.certificate));
  }
});
test('核验入口在禁止全部指定项搜索模块时独立重放四份证书',()=>{
  const base=new URL('../src/shiros/apps/web/shirlean/',import.meta.url).href;
  const code=[
    'import {registerHooks} from "node:module";import {readFileSync} from "node:fs";',
    'const base='+json(base)+';',
    'const stop=new Set("index search ground-check tree-search program-check orbit-presentation all-axes-source-check all-axes-query all-axes all-axes-partition all-axes-realizer all-axes-minimum all-axes-conditions finite-exp-graph finite-exp-check finite-exp-search".split(" ").map(x=>x+".mjs"));',
    'registerHooks({load(url,c,next){if(stop.has(url.split("/").at(-1)))throw Error("blocked "+url);return next(url,c)}});',
    'const {replay}=await import(base+"replay.mjs");',
    'for(const [s,c] of JSON.parse(readFileSync(0,"utf8"))){if(!replay(s,JSON.stringify(c)).ok)throw Error("replay");c.answers[0].proof.graph.size++;if(replay(s,c).ok)throw Error("forgery");}',
    'await import(base+"all-axes-query.mjs").then(()=>{throw Error("hook missing")},e=>{if(!e.message.startsWith("blocked "))throw e});'
  ].join('\n');
  const child=spawnSync(process.execPath,['--input-type=module','-e',code],
    {input:json(samples.map(s=>[s,check(s).certificate])),encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);
});
