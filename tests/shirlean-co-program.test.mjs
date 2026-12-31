import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {catalog} from '../src/shiros/apps/web/shirlean/book-index.mjs';
import {check,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';
import {replay} from '../src/shiros/apps/web/shirlean/replay.mjs';
import {parseCoSource,isCoSource} from '../src/shiros/apps/web/shirlean/co-syntax.mjs';
import {describeBasis} from '../src/shiros/apps/web/shirlean/basis.mjs';

const verdicts={
  proved:'Table Cycle Universal Mutual Actual Shared ExtractSource ExtractTarget ExtractFace Head3 Head24 Grow Double Close Lift MarkedTarget',
  insufficient:'Deleted MarkedSource',
  refuted:'NoReading Fall'
};
// The original 295-entry catalogue predates these examples. Keep the
// exact source texts inside this test only. Never modify the catalogue.
const originals=Object.freeze({
  "CoActual": "// 提升的周期为 3。另添一支 b，其两面与 p2 的两面相同。\nlet p0 = cell()\nlet p1 = cell()\nlet p2 = cell()\nassume source(p0) == p2\nassume target(p0) == p2\nassume identity(p0) == p1\nassume source(p1) == p0\nassume target(p1) == p0\nassume identity(p1) == p2\nassume source(p2) == p1\nassume target(p2) == p1\nassume identity(p2) == p0\nassume compose(p0, p0, axis=1) == p0\nassume compose(p0, p0, axis=2) == p0\nassume compose(p0, p0, axis=3) == p0\nassume compose(p1, p1, axis=1) == p1\nassume compose(p1, p1, axis=2) == p1\nassume compose(p1, p1, axis=3) == p1\nassume compose(p2, p2, axis=1) == p2\nassume compose(p2, p2, axis=2) == p2\nassume compose(p2, p2, axis=3) == p2\nseparate(p1, p0)\nseparate(p2, p0)\n\nlet b = arrow(p1, p1)\nlet z = identity(identity(b))\nseparate(b, p2)\nassume compose(z, p1, axis=3) == p1\nassume compose(p1, z, axis=3) == p1\n\n// 根的右边进入 Bx，随后沿左筒一重源位进入 Cx。只有 Cx 另用候选 z。\ntree A0 {\n    A0 = node(p0, axis=1, same=p0, left=[B1], right=[Bx])\n    A1 = node(p1, axis=1, same=p1, left=[B2], right=[B2])\n    A2 = node(p2, axis=1, same=p2, left=[B0], right=[B0])\n    B0 = node(p0, axis=2, same=p0, left=[C1, C0, C0], right=[C1, C0, C0])\n    B1 = node(p1, axis=2, same=p1, left=[C2, C1, C1], right=[C2, C1, C1])\n    B2 = node(p2, axis=2, same=p2, left=[C0, C2, C2], right=[C0, C2, C2])\n    C0 = node(p0, axis=3, same=p0, left=[A1, A0, A0, A2, A2], right=[A1, A0, A0, A2, A2])\n    C1 = node(p1, axis=3, same=p1, left=[A2, A1, A1, A0, A0], right=[A2, A1, A1, A0, A0])\n    C2 = node(p2, axis=3, same=p2, left=[A0, A2, A2, A1, A1], right=[A0, A2, A2, A1, A1])\n    Bx = node(p1, axis=2, same=p1, left=[C2, Cx, C1], right=[C2, C1, C1])\n    Cx = node(p1, axis=3, same=z, left=[A2, A1, A1, A0, A0], right=[A2, A1, A1, A0, A0])\n}\nreadTree(A0) at [step(1, 0), step(0, 1)]\n",
  "CoClose": "let e = cell()\nassume identity(e) == e\nassume compose(e, e, axis=3) == e\nspectrum Ring {\n    clock = linear(1, 1)\n    one = bound(0, 0, same(L(1, [two]), R(1, [two])))\n    two = bound(0, 0, same(L(2, [three, three, three]), R(2, [three, three, three])))\n    three = bound(0, 0, same(L(3, [one, one, one, one, one]), R(3, [one, one, one, one, one])))\n}\nforceAxes(3, Ring) at [R(0), L(2), R(3)]\n",
  "CoCycle": "let x = cell()\nlet y = identity(x)\nlet z = identity(y)\nassume identity(z) == x\nassume compose(x, x) == x\nassume compose(y, y) == y\nassume compose(z, z) == z\nspectrum Standard {\n    q = same(L(1, [q]), R(1, [q]))\n}\nsearchTree(x, Standard)\n",
  "CoDeleted": "let a = cell()\nlet z = identity(a)\nassume compose(z, z) == z\nspectrum Standard {\n    q = same(L(1, [q]), R(1, [q]))\n}\nsearchTree(z, Standard)\n",
  "CoDouble": "let e = cell()\nassume identity(e) == e\nassume compose(e, e, axis=1) == e\nspectrum Clock {\n    clock = linear(2, 2)\n    q = bound(1, 0, same(L(linear(1, 2), [q, q, q, q, q]), R(linear(1, 2), [q, q, q, q, q])))\n}\nforceAxes(1, Clock) at [R(0), L(1), R(3)]\n",
  "CoExtractFace": "let e = cell()\nassume identity(e) == e\nassume compose(e, e, axis=2) == e\ntree A {\n    A = node(e, axis=2, same=e, left=[A, A, A], right=[A, A, A])\n}\ntransformTree(A, source, 1)\n",
  "CoExtractSource": "// 提升的周期为 3。另添一支 b，其两面与 p2 的两面相同。\nlet p0 = cell()\nlet p1 = cell()\nlet p2 = cell()\nassume source(p0) == p2\nassume target(p0) == p2\nassume identity(p0) == p1\nassume source(p1) == p0\nassume target(p1) == p0\nassume identity(p1) == p2\nassume source(p2) == p1\nassume target(p2) == p1\nassume identity(p2) == p0\nassume compose(p0, p0, axis=1) == p0\nassume compose(p0, p0, axis=2) == p0\nassume compose(p0, p0, axis=3) == p0\nassume compose(p1, p1, axis=1) == p1\nassume compose(p1, p1, axis=2) == p1\nassume compose(p1, p1, axis=3) == p1\nassume compose(p2, p2, axis=1) == p2\nassume compose(p2, p2, axis=2) == p2\nassume compose(p2, p2, axis=3) == p2\nseparate(p1, p0)\nseparate(p2, p0)\n\nlet b = arrow(p1, p1)\nlet z = identity(identity(b))\nseparate(b, p2)\nassume compose(z, p1, axis=3) == p1\nassume compose(p1, z, axis=3) == p1\n\n// 根的右边进入 Bx，随后沿左筒一重源位进入 Cx。只有 Cx 另用候选 z。\ntree A0 {\n    A0 = node(p0, axis=1, same=p0, left=[B1], right=[Bx])\n    A1 = node(p1, axis=1, same=p1, left=[B2], right=[B2])\n    A2 = node(p2, axis=1, same=p2, left=[B0], right=[B0])\n    B0 = node(p0, axis=2, same=p0, left=[C1, C0, C0], right=[C1, C0, C0])\n    B1 = node(p1, axis=2, same=p1, left=[C2, C1, C1], right=[C2, C1, C1])\n    B2 = node(p2, axis=2, same=p2, left=[C0, C2, C2], right=[C0, C2, C2])\n    C0 = node(p0, axis=3, same=p0, left=[A1, A0, A0, A2, A2], right=[A1, A0, A0, A2, A2])\n    C1 = node(p1, axis=3, same=p1, left=[A2, A1, A1, A0, A0], right=[A2, A1, A1, A0, A0])\n    C2 = node(p2, axis=3, same=p2, left=[A0, A2, A2, A1, A1], right=[A0, A2, A2, A1, A1])\n    Bx = node(p1, axis=2, same=p1, left=[C2, Cx, C1], right=[C2, C1, C1])\n    Cx = node(p1, axis=3, same=z, left=[A2, A1, A1, A0, A0], right=[A2, A1, A1, A0, A0])\n}\nextract123(A0, source)\n",
  "CoExtractTarget": "// 提升的周期为 3。另添一支 b，其两面与 p2 的两面相同。\nlet p0 = cell()\nlet p1 = cell()\nlet p2 = cell()\nassume source(p0) == p2\nassume target(p0) == p2\nassume identity(p0) == p1\nassume source(p1) == p0\nassume target(p1) == p0\nassume identity(p1) == p2\nassume source(p2) == p1\nassume target(p2) == p1\nassume identity(p2) == p0\nassume compose(p0, p0, axis=1) == p0\nassume compose(p0, p0, axis=2) == p0\nassume compose(p0, p0, axis=3) == p0\nassume compose(p1, p1, axis=1) == p1\nassume compose(p1, p1, axis=2) == p1\nassume compose(p1, p1, axis=3) == p1\nassume compose(p2, p2, axis=1) == p2\nassume compose(p2, p2, axis=2) == p2\nassume compose(p2, p2, axis=3) == p2\nseparate(p1, p0)\nseparate(p2, p0)\n\nlet b = arrow(p1, p1)\nlet z = identity(identity(b))\nseparate(b, p2)\nassume compose(z, p1, axis=3) == p1\nassume compose(p1, z, axis=3) == p1\n\n// 根的右边进入 Bx，随后沿左筒一重源位进入 Cx。只有 Cx 另用候选 z。\ntree A0 {\n    A0 = node(p0, axis=1, same=p0, left=[B1], right=[Bx])\n    A1 = node(p1, axis=1, same=p1, left=[B2], right=[B2])\n    A2 = node(p2, axis=1, same=p2, left=[B0], right=[B0])\n    B0 = node(p0, axis=2, same=p0, left=[C1, C0, C0], right=[C1, C0, C0])\n    B1 = node(p1, axis=2, same=p1, left=[C2, C1, C1], right=[C2, C1, C1])\n    B2 = node(p2, axis=2, same=p2, left=[C0, C2, C2], right=[C0, C2, C2])\n    C0 = node(p0, axis=3, same=p0, left=[A1, A0, A0, A2, A2], right=[A1, A0, A0, A2, A2])\n    C1 = node(p1, axis=3, same=p1, left=[A2, A1, A1, A0, A0], right=[A2, A1, A1, A0, A0])\n    C2 = node(p2, axis=3, same=p2, left=[A0, A2, A2, A1, A1], right=[A0, A2, A2, A1, A1])\n    Bx = node(p1, axis=2, same=p1, left=[C2, Cx, C1], right=[C2, C1, C1])\n    Cx = node(p1, axis=3, same=z, left=[A2, A1, A1, A0, A0], right=[A2, A1, A1, A0, A0])\n}\nextract123(A0, target)\n",
  "CoFall": "let e = cell()\nassume identity(e) == e\nassume compose(e, e, axis=1) == e\nspectrum Ring {\n    clock = linear(1, 1)\n    one = bound(0, 0, same(L(1, [two]), R(1, [two])))\n    two = bound(0, 0, same(L(2, [three, three, three]), R(2, [three, three, three])))\n    three = bound(0, 0, same(L(3, [one, one, one, one, one]), R(3, [one, one, one, one, one])))\n}\nforceAxes(1, Ring)\n",
  "CoGrow": "let e = cell()\nassume identity(e) == e\nassume compose(e, e, axis=1) == e\nspectrum Clock {\n    clock = linear(1, 1)\n    q = bound(1, 0, same(L(linear(1, 1), [q, q, q, q, q]), R(linear(1, 1), [q, q, q, q, q])))\n}\nforceAxes(1, Clock) at [L(0), R(1), L(4)]\n",
  "CoHead24": "let e = cell()\nassume identity(e) == e\nassume compose(e, e, axis=4) == e\naxisHead(4, 11, 24)\n",
  "CoHead3": "let e = cell()\nassume identity(e) == e\nassume compose(e, e, axis=1) == e\naxisHead(1, 2, 3)\n",
  "CoLift": "let a = cell()\nassume compose(identity(a), identity(a)) == identity(a)\nliftSquare(a) at [L(0), R(0), L(3)]\n",
  "CoMarkedSource": "let a = cell()\nassume compose(identity(a, 1), identity(a, 1), axis=1) == identity(a, 1)\nassume compose(identity(a, 2), identity(a, 2), axis=1) == identity(a, 2)\nlet z = cell()\nassume z == identity(a, 2)\nspectrum Rows {\n    q0 = same(L(1, [q1, q1, q1, q1, q2, q1]), R(2, [q1, q1, q1, q1, q1, q1]))\n    q1 = separate(R(1, [q1, q1, q1, q1, q1, q1]))\n    q2 = separate(L(2, [q1, q1, q1, q1, q1, q1]))\n}\nchooseHeights([1, 2], 2, 2, Rows)\n",
  "CoMarkedTarget": "let a = cell()\nassume compose(identity(a, 1), identity(a, 1), axis=1) == identity(a, 1)\nassume compose(identity(a, 2), identity(a, 2), axis=1) == identity(a, 2)\nlet z = cell()\nassume z == identity(a, 2)\nspectrum Rows {\n    q0 = same(L(1, [q1, q1, q1, q1, q1, q2]), R(2, [q1, q1, q1, q1, q1, q1]))\n    q1 = separate(R(1, [q1, q1, q1, q1, q1, q1]))\n    q2 = separate(L(2, [q1, q1, q1, q1, q1, q1]))\n}\nchooseHeights([1, 2], 2, 2, Rows) at [L(2)]\n",
  "CoMutual": "let base,raised = cells()\nassume identity(base) == raised\nassume identity(raised) == base\nassume compose(base,base) == base\nassume compose(raised,raised) == raised\nspectrum Standard {\n    q = same(L(1, [q]), R(1, [q]))\n}\ncorule swap(x, y) at q {\n    require identity(x) == y\n    require identity(y) == x\n    require compose(x,x) == x\n    require compose(y,y) == y\n    main x\n    L x {\n        y => turn(y, x)\n    }\n    R x {\n        y => swap(y, x)\n    }\n}\ncorule turn(x, y) at q {\n    require identity(x) == y\n    require identity(y) == x\n    require compose(x,x) == x\n    require compose(y,y) == y\n    main x\n    L x {\n        y => swap(y, x)\n    }\n    R x {\n        y => swap(y, x)\n    }\n}\ncoinduct(base, Standard, swap(base, raised)) at [step(0, 0), step(1, 0)]\n",
  "CoNoReading": "let e = cell()\nassume identity(e) == e\nassume compose(e, e, axis=2) == e\ntree A {\n    A = node(e, axis=2, same=e, left=[A, A, A], right=[A, A, A])\n}\nstandard B {\n    B = node(target(e), same=e, left=[B], right=[B])\n}\ndecideReading(A, target, 1)\n",
  "CoShared": "// 提升的周期为 3。另添一支 b，其两面与 p2 的两面相同。\nlet p0 = cell()\nlet p1 = cell()\nlet p2 = cell()\nassume source(p0) == p2\nassume target(p0) == p2\nassume identity(p0) == p1\nassume source(p1) == p0\nassume target(p1) == p0\nassume identity(p1) == p2\nassume source(p2) == p1\nassume target(p2) == p1\nassume identity(p2) == p0\nassume compose(p0, p0, axis=1) == p0\nassume compose(p0, p0, axis=2) == p0\nassume compose(p0, p0, axis=3) == p0\nassume compose(p1, p1, axis=1) == p1\nassume compose(p1, p1, axis=2) == p1\nassume compose(p1, p1, axis=3) == p1\nassume compose(p2, p2, axis=1) == p2\nassume compose(p2, p2, axis=2) == p2\nassume compose(p2, p2, axis=3) == p2\nseparate(p1, p0)\nseparate(p2, p0)\n\nlet b = arrow(p1, p1)\nlet z = identity(identity(b))\nseparate(b, p2)\nassume compose(z, p1, axis=3) == p1\nassume compose(p1, z, axis=3) == p1\n\n// 根的右边进入 Bx，随后沿左筒一重源位进入 Cx。只有 Cx 另用候选 z。\ntree A0 {\n    A0 = node(p0, axis=1, same=p0, left=[B1], right=[Bx])\n    A1 = node(p1, axis=1, same=p1, left=[B2], right=[B2])\n    A2 = node(p2, axis=1, same=p2, left=[B0], right=[B0])\n    B0 = node(p0, axis=2, same=p0, left=[C1, C0, C0], right=[C1, C0, C0])\n    B1 = node(p1, axis=2, same=p1, left=[C2, C1, C1], right=[C2, C1, C1])\n    B2 = node(p2, axis=2, same=p2, left=[C0, C2, C2], right=[C0, C2, C2])\n    C0 = node(p0, axis=3, same=p0, left=[A1, A0, A0, A2, A2], right=[A1, A0, A0, A2, A2])\n    C1 = node(p1, axis=3, same=p1, left=[A2, A1, A1, A0, A0], right=[A2, A1, A1, A0, A0])\n    C2 = node(p2, axis=3, same=p2, left=[A0, A2, A2, A1, A1], right=[A0, A2, A2, A1, A1])\n    Bx = node(p1, axis=2, same=p1, left=[C2, Cx, C1], right=[C2, C1, C1])\n    Cx = node(p1, axis=3, same=z, left=[A2, A1, A1, A0, A0], right=[A2, A1, A1, A0, A0])\n}\nreadPrefixes(A0, [[step(1, 0), step(0, 1)], [step(1, 0), step(0, 2)]])\n",
  "CoTable": "let e = cell()\nassume identity(e) == e\nassume compose(e, e, axis=3) == e\nspectrum Fork {\n    head = same(L(1, [left]), R(1, [right]))\n    left = separate(L(2, [left, left, left]))\n    right = separate(R(3, [right, right, right, right, right]))\n}\nsearchTree(e, Fork)\n",
  "CoUniversal": "let a = cell()\nspectrum Standard {\n    q = same(L(1, [q]), R(1, [q]))\n}\nlaw U(p) = compose(identity(p), identity(p)) == identity(p)\ncorule tower(x) at q {\n    use U(x)\n    main identity(x)\n    L identity(x) {\n        identity(identity(x)) => tower(identity(x))\n    }\n    R identity(x) {\n        identity(identity(x)) => tower(identity(x))\n    }\n}\ncoinduct(identity(a), Standard, tower(a)) at [step(0, 0), step(1, 0)]\n"
});
const legacy=catalog.length===295 &&
  createHash('sha256').update(readFileSync(new URL('../src/shiros/apps/web/shirlean/book-index.mjs',import.meta.url))).digest('hex')===
  '69e0b724868f07e7796fdd221c29cdeeddea729f392fe1c1fcc0c0f9ceba9cec';
const supplied=new Map();
for (const [id,source] of Object.entries(originals)) {
  const entries=catalog.filter(item=>item.id===id);
  if (legacy) {
    assert.equal(entries.length,0,id);
    supplied.set(id,source);
  } else {
    assert.equal(entries.length,1,'缺少或重复书例 '+id);
    assert.equal(entries[0].source,source,'固定书例的原文不符 '+id);
    supplied.set(id,entries[0].source);
  }
}
const text=id=>{
  const key='Co'+id;
  assert.ok(supplied.has(key),'缺少固定测试输入 '+key);
  return supplied.get(key);
};
const good=(s,status='proved')=>{
  const p=check(s);
  assert.equal(p.ok,true,JSON.stringify(p.issue));
  assert.equal(p.status,status);
  const r=replay(s,JSON.parse(JSON.stringify(p.certificate)));
  assert.equal(r.ok,true,JSON.stringify(r.issue));
  for(const key of ['status','judgment','claim','summary','stats','basis','rows'])assert.deepEqual(p[key],r[key],key);
  return p;
};
function reject(s,c) {
  const r=replay(s,c);
  assert.equal(r.ok,false);
  assert.ok(!r.certificate && !r.claim);
}
test('普通函数可以与读取指令同名，续行、注释和格式化不改变原来的项',()=>{
  for(const f of ['searchTree','coinduct','readTree','readPrefixes','extract123','transformTree','decideReading',
    'axisHead','forceAxes','chooseHeights','liftSquare']) for(const comment of ['// )','# ]','-- ) (']){
    const src='def '+f+'(x) {\n    return x\n}\nlet a = cell()\nlet b = identity( '+comment+'\n '+f+'(a)\n)\nprove b == identity(a)\n';
    assert.equal(isCoSource(src),false);
    const r=check(src);
    assert.equal(r.ok,true,JSON.stringify(r.issue));
    assert.ok(replay(src,r.certificate).ok && check(formatSource(src)).ok);
    const next=src+text('Universal').split('\n').slice(1).join('\n');
    assert.equal(parseCoSource(next).prefix,src);
    assert.equal(parseCoSource(formatSource(next)).prefix,src);
    // A coinductive root presentation deliberately excludes old definitions.
    assert.equal(check(next).status,'unsupported');
  }
});
test('二十份书例按判断类型核验。独立进程不加载搜索器、构图器或统一检查入口',()=>{
  const packets=[];
  for(const [v,group] of Object.entries(verdicts))for(const id of group.split(' ')){
    const s=text(id),p=good(s,v);
    assert.equal(check(formatSource(s)).status,v,id);
    packets.push([s,p.certificate,v]);
    for(const mutate of [
      c=>{c.status='proved'}, c=>{c.source+=' '},c=>{c.answers.reverse()},
      c=>{c.answers[1].kind='wrong'},c=>{c.answers[1].proof.format+='?'},
      c=>{c.answers[1].summary=p.summary},c=>{c.answers[0].source+=' '},
      c=>{if('reading' in c.answers[1])delete c.answers[1].reading;else c.answers[1].reading={}}
    ]){
      const c=structuredClone(p.certificate);mutate(c);reject(s,c);
    }
    reject(s+' ',p.certificate);
  }
  assert.equal(packets.length,20);
  const url=new URL('../src/shiros/apps/web/shirlean/replay.mjs',import.meta.url).href;
  const js=[
    "import {registerHooks} from 'node:module'",
    "import {readFileSync} from 'node:fs'",
    "const blocked=new Set('index program-check ground-check search arrow-search tree-search corule-build tree-transform lazy-axis marked-height lift-path'.split(' ').map(k=>k+'.mjs'))",
    "const seen=new Set()",
    "registerHooks({load(url,c,next){const name=url.split('/').at(-1);seen.add(name); if(blocked.has(name)) throw Error('producer loaded: '+name);return next(url,c)}})",
    "const {replay}=await import("+JSON.stringify(url)+")",
    "for(const [s,c,v] of JSON.parse(readFileSync(0,'utf8'))){const r=replay(s,c);if(!r.ok||r.status!==v)throw Error(JSON.stringify(r.issue||r.status));c.answers[1].kind='bad';if(replay(s,c).ok)throw Error('accepted')}",
    "if(!seen.has('tree-certificate.mjs')||!seen.has('corule.mjs')||!seen.has('kernel.mjs'))throw Error('hook inactive')"
  ].join('\n');
  const child=spawnSync(process.execPath,['--input-type=module','-e',js],{input:JSON.stringify(packets),encoding:'utf8',maxBuffer:32*1024*1024});
  assert.equal(child.status,0,child.stderr);
});
test('不把未完成、超限、无可读见证或无效输入列为否定证书',()=>{
  const cases=[
    [text('Close').split(' at [')[0].replaceAll('bound(0, 0','bound(0, 3'),'unknown'],
    [text('Head24').replace('24)','301)'),'limit'],
    [text('Fall').trim()+' at []','unsupported'],
    [text('Universal').replace('use U(x)',''),'invalid'],
    [text('Table').replace('left, left, left','left, left'),'invalid'],
    [text('Table').replace('same(L(1','same(R(1'),'invalid'],
    [text('Table').trim()+'\nsearchTree(e, Fork)','invalid'],
    [text('Universal').replace('step(1, 0)','step(1, 1)'),'invalid'],
    [text('Lift').replace('L(3)','L(5)'),'invalid'],
    [text('MarkedTarget').replace('L(2)','R(2)'),'invalid']
  ];
  for(const [s,v] of cases){
    const r=check(s);assert.equal(r.status,v,JSON.stringify(r.issue||s));
    assert.ok(!r.ok && r.issue && !r.certificate && !r.claim);
  }
});
test('根、各位置和整份原文必须同时吻合，独立重放不接受换行或调换位置',()=>{
  for(const [id,change] of [
    ['Universal',a=>{a.reading.sides[1].candidate='a'}],
    ['Actual',a=>{a.proof.head.sides[1].candidate='p1'}],
    ['Shared',a=>{a.proof.hits[0]=-1}],
    ['Grow',a=>{a.reading.heads[0].sides[1].slots=[]}],
    ['Lift',a=>{a.reading.address[0].dir='R'}],
    ['MarkedTarget',a=>{a.reading.heads.at(-1).state=0}],
    ['Table',a=>{a.proof.tree+=' '}]
  ]){
    const s=text(id),c=good(s).certificate;change(c.answers[1]);reject(s,c);
    const moved=s.replaceAll('\n','\r\n');reject(moved,c);
  }
});
test('条件清单沿用实际前提，全称条件单列，两个判否的范围不同',()=>{
  const t=good(text('Table')),a=good(text('Actual')),u=good(text('Universal'));
  assert.equal(t.basis.at(-1).conditions.length,2);
  assert.deepEqual(a.basis.at(-1).conditions,a.basis.find(x=>x.kind==='tree').conditions);
  assert.equal(u.basis.at(-1).localLaws,1);
  const b=describeBasis(u.basis.slice(-1));
  assert.match(b,/1 条全称条件/);assert.match(b,/law U\(p\)/);assert.doesNotMatch(b,/无呈示条件/);
  assert.match(good(text('NoReading'),'refuted').claim,/读法/);
  assert.match(good(text('Fall'),'refuted').claim,/时钟谱/);
  assert.match(good(text('Deleted'),'insufficient').summary,/呈示不足以推出/);
});
