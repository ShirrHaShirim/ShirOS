import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

const lib = new URL(import.meta.url.includes('/studio-tests/')
  ? '../src/shiros/apps/web/shirlean/' : '../src/shiros/apps/web/shirlean/', import.meta.url);
const {check,replay} = await import(new URL('index.mjs',lib));
const json = JSON.stringify;
const source = (mode,phi,A,B) =>
  ['twist '+mode,'phi '+json(phi),'left '+json(A),'right '+json(B)].join('\n');
const forward = (...xs) => source('forward',...xs);
const common = (...xs) => source('common',...xs);
const records = (phi,P,N,Q,T) =>
  ['twist records','phi '+json(phi),'first '+json(P)+' '+json(N),'second '+json(Q)+' '+json(T)].join('\n');
const recordTwo = records([1,2,2,3,4],[3,4],[4],[0,3],[2]);
const one = forward([1,2,2],[0,1],[2,0]);
const two = common([1,2,2,3,4],[3,4,2],[0,3,4]);
const cut = forward([1,1,2],[1,1,2],[1,2,2]);
const bothCut = common([1,1,2],[0,0,2],[1,2,2]);
const packet = (source,proof) => ({
  format:'shirlean/1',source,answers:[{kind:'twist',syntax:'shirlean.twist/1',proof}]
});
function accepted(r,yes,s){
  assert.equal(r.ok,true,json(r.issue)??s);
  assert.equal(r.judgment,'twist',s);
  assert.equal(r.status,yes?'proved':'refuted',s);
  assert.equal(r.answer,yes?'yes':'no',s);
}
function reject(r,status='invalid',code='certificate'){
  assert.equal(r.ok,false);
  assert.equal(r.status,status,json(r.issue));
  assert.ok(r.issue?.message&&r.issue.code);
  if(code)assert.equal(r.issue.code,code,json(r.issue));
  for(const key of ['answer','answers','certificate'])assert.equal(Object.hasOwn(r,key),false,key);
}
function valid(s,yes){
  const r=check(s);
  accepted(r,yes,s);
  const c=r.certificate, w=c.answers[0].proof;
  assert.deepEqual(JSON.parse(json(c)),packet(s,JSON.parse(json(w))));
  assert.ok(yes?w.kind==='pairing':['length','cut'].includes(w.kind));
  for(const data of [c,json(c),new TextEncoder().encode(json(c))])accepted(replay(s,data),yes,s);
  return c;
}
const fixtures=[
  [one,true],[two,true],[cut,false],[bothCut,false],
  [forward([1,1],[1],[0]),false],[common([1,1],[1],[0]),true],
  [forward([],[],[]),true],[common([],[],[]),true],[common([0],[],[0]),false],
  [forward([1,2,0],[2,2,1],[1,0,2]),true],[common([1,2,0],[0],[2]),true],
  [common([1,2,2,2,4],[0,4,0],[4,3,2]),true],
  [recordTwo,true],[records([0,1],[0],[],[1],[]),false],[records([0],[0],[0],[0],[]),false],
  [records([],[],[],[],[]),true]
];

test('扭转方程区分单向与共同后继，保留重复位置，允许空表与零次迭代',()=>{
  for(const [s,yes] of fixtures)valid(s,yes);
  valid('twist forward\nphi [1, 1]\nleft [1]\nright [0]',false);
  const c=check(one).certificate;
  // The first left position must leave the shared endpoint to the second.
  assert.deepEqual(c.answers[0].proof.p,[1,0]);
  assert.equal(check(cut).certificate.answers[0].proof.kind,'cut');
  assert.equal(check(common([0],[],[0])).certificate.answers[0].proof.kind,'length');
});

test('正负记录先交叉连接，再核共同后继。只比较净长度或同号两列都会误判',()=>{
  valid('twist records\nphi [1, 1]\nfirst [0, 1] [1]\nsecond [1] []',true);
  const same=records([0,1],[0,1],[1],[0],[]);
  valid(same,true);
  const diff=valid(records([0,1],[0],[1],[1],[0]),false);
  assert.equal(diff.answers[0].proof.kind,'cut');
  const short=valid(records([0],[0],[0],[0],[]),false);
  assert.equal(short.answers[0].proof.kind,'length');
  const c=valid(recordTwo,true);
  const {kind,mode,A,B}=replay(recordTwo,c).twist;
  assert.deepEqual({kind,mode,A,B},{kind:'records',mode:'common',A:[3,4,2],B:[0,3,4]});
  reject(replay(two,c));
  reject(replay(recordTwo,check(two).certificate));
  reject(replay(records([1,2,2,3,4],[0,3],[2],[3,4],[4]),c));
  reject(replay(recordTwo+' ',c));
  const damaged=structuredClone(c);
  damaged.answers[0].proof.p[1]=damaged.answers[0].proof.p[0];
  reject(replay(recordTwo,damaged));
  // Rebinding the envelope cannot save a proof for different crossed labels.
  const altered=records([1,2,2,3,4],[3,3],[4],[0,3],[2]);
  reject(replay(altered,{...c,source:altered}));
  for(const bad of [recordTwo.replace('first','left'),recordTwo.replace('second','first'),
    recordTwo.replace(' [4]\n','\n'),recordTwo+' []',recordTwo.replace(' [2]',' [5]'),
    recordTwo.replace(' [4]\n',' [5]\n')])reject(check(bad),'invalid',null);
});

test('手写证书独立给出两套双射，右次数按左位置读取，右路径按右位置连接',()=>{
  const a={kind:'pairing',p:[1,0],q:[1,0],m:[0,1],H:[1],
    direct:{p:[1,2,0],q:[2,0,1]}};
  // [3,4,2,0,1] and [0,3,4,1,2].  q is not p.
  const b={kind:'pairing',p:[1,2,0],q:[2,0,1],m:[0,0,0],n:[0,0,2],H:[],K:[0,1],
    direct:{p:[1,2,4,0,3],q:[3,0,1,4,2]}};
  for(const [s,w] of [[one,a],[two,b],[recordTwo,b]]){
    accepted(replay(s,packet(s,w)),true,s);
    for(const alter of [
      t=>t.p[0]=t.p[1], t=>t.q.reverse(), t=>t.m.pop(), t=>t.m[0]=Number.MAX_SAFE_INTEGER,
      t=>t.m[0]=0.5, t=>t.m[0]=-1, t=>t.H.push(0), t=>t.direct.p[0]=t.direct.p[1],
      t=>t.direct.q.reverse(), t=>delete t.direct, t=>t.direct.answer='yes',
      t=>{t.direct.p=t.direct.p.map((_,i)=>i);t.direct.q=t.direct.p.slice()}
    ]){
      const v=structuredClone(w);alter(v);reject(replay(s,packet(s,v)));
    }
  }
  for(const alter of [
    t=>t.n.reverse(), t=>t.n.pop(), t=>delete t.n, t=>t.K.reverse(),
    t=>t.K.push(0), t=>delete t.K, t=>t.n[2]=1, t=>t.K[0]=2
  ]){
    const v=structuredClone(b);alter(v);reject(replay(two,packet(two,v)));
  }
  reject(replay(one,packet(one,{...a,n:[0,0]})));
  reject(replay(one,packet(one,{...a,K:[]})));
  reject(replay(one,packet(one,{...a,H:[0]})));
  // Identity direct correspondence is valid. The claimed orbit pairing is not.
  const z=forward([0,1],[0,1],[0,1]);
  reject(replay(z,packet(z,{kind:'pairing',p:[1,0],q:[1,0],m:[0,0],H:[],
    direct:{p:[0,1],q:[0,1]}})));
});

test('位置缺额逐项核对，单向要求后继闭合，共同后继还要求原像闭合',()=>{
  const w={kind:'cut',labels:[1],left:[0,1],right:[0]};
  accepted(replay(cut,packet(cut,w)),false,cut);
  for(const alter of [
    t=>t.labels.push(1), t=>t.labels.push(3), t=>t.left.push(0), t=>t.left.reverse(),
    t=>t.left[1]=0, t=>t.right.pop(), t=>t.right[0]=1, t=>delete t.right,
    t=>{t.labels=[0,1,2];t.left=[0,1,2];t.right=[0,1,2]}
  ]){
    const v=structuredClone(w);alter(v);reject(replay(cut,packet(cut,v)));
  }
  const a=forward([1,1],[0],[1]),b=common([1,1],[1],[0]);
  reject(replay(a,packet(a,{kind:'cut',labels:[0],left:[0],right:[]})));
  const directOnly={kind:'cut',labels:[1],left:[0],right:[]};
  const reverse=forward([1,1],[1],[0]);
  accepted(replay(reverse,packet(reverse,directOnly)),false,reverse);
  reject(replay(b,packet(b,directOnly)));
  reject(replay(cut,packet(cut,{kind:'length'})));
  accepted(replay(bothCut,packet(bothCut,{kind:'cut',labels:[0,1],left:[0,1],right:[0]})),false,bothCut);
});

test('题面、次序和证书封装均须吻合，拒绝空证、伪造结论和额外字段',()=>{
  const c=check(one).certificate;
  for(const s of [one+' ',one.replace('forward','common'),forward([1,2,2],[2,0],[0,1]),
    forward([1,2,2],[1,0],[2,0]),forward([1,2,2],[0,1],[0,2]),forward([1,2,1],[0,1],[2,0])])
    reject(replay(s,c));
  for(const alter of [
    x=>x.format='shirlean/2', x=>x.source+=' ', x=>x.answer='yes', x=>x.answers.pop(),
    x=>x.answers.push(x.answers[0]), x=>x.answers[0].syntax='shirlean.twist/2',
    x=>x.answers[0].kind='orbit', x=>x.answers[0].answer='no', x=>x.answers[0].proof=null,
    x=>x.answers[0].proof={format:'shirlean.twist/1',question:one,witness:x.answers[0].proof},
    x=>x.answers[0].proof.kind='other', x=>x.answers[0].proof=x, x=>delete x.answers[0].proof.p[0]
  ]){
    const v=structuredClone(c);alter(v);reject(replay(one,v));
  }
  for(const v of [null,{},packet(one,[]),packet(one,0),packet(one,false),packet(one,'bad')])
    reject(replay(one,v));
  let calls=0;
  const v=structuredClone(c);
  Object.defineProperty(v.answers[0],'proof',{enumerable:true,get(){calls++;return {}}});
  reject(replay(one,v));assert.equal(calls,0);
});

test('文本证书保留原始整数记法并检查转义后的重复键与无效字节',()=>{
  const c=json(check(one).certificate);
  for(const t of ['',c+'x',c.replace('"proof":','"pr\\u006fof":{},"proof":'),
    c.replace('"m":[','"m":[0],"m":['),c.replace(/"m":\[\d+/, '"m":[1e-400'),
    c.replace(/"m":\[\d+/, '"m":[0.00000000000000000000001'),
    c.replace(/"m":\[\d+/, '"m":[9007199254740993')]){
    assert.notEqual(t,c);
    reject(replay(one,t));
  }
  reject(replay(one,new Uint8Array([0xff,0xfe,0xfe])));
});

test('四行源码要求完整、顺序固定、下标在表内，错误输入不会产生否证',()=>{
  const rows=one.split('\n');
  for(const s of [
    'twist forward',rows.slice(0,3).join('\n'),one+'\nright []',one+'\nextra',
    one.replace('forward','both'),one.replace('left','phi'),[rows[0],rows[1],rows[3],rows[2]].join('\n'),
    forward([1],[],[]),common([],[0],[]),forward([0],[1],[]),common([0],[],[2]),
    ...['[-1]','[0.5]','[true]','[0,]','[0,,0]','[0] junk','[9007199254740993]','[','0','[] []']
      .map(x=>one.replace('left [0,1]','left '+x))
  ])reject(check(s),'invalid',null);
});

test('未交证书、显式空值、原稿错误和不合法预算分别报告',()=>{
  for(const s of [one,two,recordTwo,cut,bothCut]){
    reject(replay(s,undefined),'undecided','undetermined');
    reject(replay(s,null));
    reject(replay(s,'null'));
  }
  reject(replay('twist common\nphi [1]',undefined),'invalid','syntax');
  reject(check(one,{work:-1}),'invalid','options');
});

test('耗尽预算与越过有限输入界时均无数学结论，128 个位置可重放',()=>{
  const c=check(one).certificate;
  reject(check(one,{work:0}),'exhausted','limit');
  reject(replay(one,c,{work:0}),'exhausted','limit');
  reject(replay(one,json(c),{work:1}),'exhausted','limit');
  for(const key of ['H','K']){
    const big=structuredClone(check(two).certificate);
    big.answers[0].proof[key]=Array(40001).fill(0);
    reject(replay(two,big),'exhausted','limit');
  }
  const many=Array(129).fill(0);
  for(const s of [forward(many,[],[]),forward([0],many,[]),common([0],[],many)])
    reject(check(s),'exhausted','limit');
  const chain=Array.from({length:128},(_,i)=>Math.min(i+1,127));
  const zeros=Array(128).fill(0);
  valid(forward(chain,zeros,Array(128).fill(127)),true);
  valid(common(chain,zeros,zeros),true);
  valid(forward([0,1],zeros,zeros.with(127,1)),false);
  const half=Array(64).fill(0);
  valid(records([0],half,half,half,half),true);
  for(const s of [records([0],zeros,[],[],[0]),records([0],[],zeros,[0],[])])
    reject(check(s),'exhausted','limit');
});

// The first |L| iterates include every reachable label. Enumerate positions
// and both exponents directly, without the solver's matching or cycle tables.
function oracle(mode,phi,A,B){
  if(A.length!==B.length)return false;
  function allowed(x,y){
    for(let m=0;m<phi.length;m++,x=phi[x]){
      let z=y;
      for(let n=0;n<(mode==='forward'?1:phi.length);n++,z=phi[z])if(x===z)return true;
    }
    return false;
  }
  function go(i,used){
    if(i===A.length)return true;
    return B.some((y,j)=>!(used&(1<<j))&&allowed(A[i],y)&&go(i+1,used|(1<<j)));
  }
  return go(0,0);
}
function words(n,k){
  if(!k)return [[]];
  return words(n,k-1).flatMap(xs=>Array.from({length:n},(_,x)=>xs.concat(x)));
}
test('标记数至三、列长至二的全部小表同位置排列及次数穷举相符',()=>{
  let cases=0;
  for(let n=0;n<=3;n++){
    const lists=[0,1,2].flatMap(k=>words(n,k));
    for(const phi of words(n,n))for(const A of lists)for(const B of lists)for(const mode of ['forward','common']){
      const s=source(mode,phi,A,B),yes=oracle(mode,phi,A,B),r=check(s);
      accepted(r,yes,s);
      accepted(replay(s,json(r.certificate)),yes,s);
      cases++;
    }
  }
  assert.equal(cases,9538);
});

test('二标记正负记录的四列分别枚举到长度一，按交叉列直接验算',()=>{
  const lists=[[],[0],[1]];
  let cases=0;
  for(const phi of words(2,2))for(const P of lists)for(const N of lists)for(const Q of lists)for(const T of lists){
    const s=records(phi,P,N,Q,T),yes=oracle('common',phi,P.concat(T),Q.concat(N));
    const r=check(s);
    accepted(r,yes,s);
    accepted(replay(s,json(r.certificate)),yes,s);
    cases++;
  }
  assert.equal(cases,324);
});

test('独立进程禁止加载求解入口后仍能重放正反证书并拒绝伪证',()=>{
  const code=[
    'import {registerHooks} from "node:module";import {readFileSync} from "node:fs";',
    'const base='+json(lib.href)+';',
    'const forbidden=/^(?:index|search|ground-check|tree-search|program-check|twist(?:-source)?-(?:search|check|solve|solver))\\.mjs$/;',
    'registerHooks({load(url,ctx,next){if(forbidden.test(url.split("/").at(-1)))throw Error("blocked "+url);return next(url,ctx)}});',
    'const {replay}=await import(base+"replay.mjs");',
    'for(const [s,c,yes] of JSON.parse(readFileSync(0,"utf8"))){',
    'const r=replay(s,JSON.stringify(c));if(!r.ok||r.answer!==(yes?"yes":"no"))throw Error("replay "+s);',
    'c.answers[0].proof=null;const bad=replay(s,c);if(bad.ok||bad.status!=="invalid")throw Error("forgery "+s);}',
    'await import(base+"twist-check.mjs").then(()=>{throw Error("missing hook")},e=>{if(!e.message.startsWith("blocked "))throw e});'
  ].join('\n');
  const child=spawnSync(process.execPath,['--input-type=module','-e',code],
    {input:json(fixtures.map(([s,yes])=>[s,check(s).certificate,yes])),encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);
});
