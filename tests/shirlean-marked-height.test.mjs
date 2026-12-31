import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { check, replay } from '../src/shiros/apps/web/shirlean/index.mjs';
import { markedHeightSource, searchMarkedHeight } from '../src/shiros/apps/web/shirlean/marked-height.mjs';
import { verifyMarkedHeight, readMarkedHeight } from '../src/shiros/apps/web/shirlean/marked-height-verify.mjs';

const copy = x=>JSON.parse(JSON.stringify(x));
const fixture = face => structuredClone({"target":{"source":"let a = cell()\nassume compose(identity(a, 1), identity(a, 1), axis=1) == identity(a, 1)\nassume compose(identity(a, 2), identity(a, 2), axis=1) == identity(a, 2)\nlet z = cell()\nassume z == identity(a, 2)\n","marks":[1,2],"h":2,"L":2,"states":[[{"same":true,"sides":[{"dir":"L","r":1,"next":[1,1,1,1,1,2]},{"dir":"R","r":2,"next":[1,1,1,1,1,1]}]}],[{"same":false,"sides":[{"dir":"R","r":1,"next":[1,1,1,1,1,1]}]}],[{"same":false,"sides":[{"dir":"L","r":2,"next":[1,1,1,1,1,1]}]}]]},"source":{"source":"let a = cell()\nassume compose(identity(a, 1), identity(a, 1), axis=1) == identity(a, 1)\nassume compose(identity(a, 2), identity(a, 2), axis=1) == identity(a, 2)\nlet z = cell()\nassume z == identity(a, 2)\n","marks":[1,2],"h":2,"L":2,"states":[[{"same":true,"sides":[{"dir":"L","r":1,"next":[1,1,1,1,2,1]},{"dir":"R","r":2,"next":[1,1,1,1,1,1]}]}],[{"same":false,"sides":[{"dir":"R","r":1,"next":[1,1,1,1,1,1]}]}],[{"same":false,"sides":[{"dir":"L","r":2,"next":[1,1,1,1,1,1]}]}]]}}[face]);
const side=(r,p=0,dir='L')=>({dir,r,next:Array.isArray(p)?p:[p,p,p,p,p,p]});
const row=(...sides)=>({same:sides.length===2,sides});
const question=(marks,h,L,states=[[row(side(marks[0]))]])=>
  ({source:markedHeightSource(marks,h,L),marks,h,L,states});
function success(x,status='proved') {
  assert.equal(x.status,status,JSON.stringify(x.issue));
  assert.equal(x.ok,true);
  return copy(x.certificate);
}
function reject(x,status='invalid') {
  assert.equal(x.status,status,JSON.stringify(x.issue));
  assert.equal(x.ok,false);
  assert.ok(x.issue?.code && x.issue?.message && !x.certificate);
}
function certify(q,status='proved') {
  const result=searchMarkedHeight(q), c=success(result,status);
  const verified=verifyMarkedHeight(copy(q),c);
  assert.deepEqual(success(verified,status),c);
  assert.equal(verified.depth,result.depth);
  return c;
}

test('SM120.22 原始文本的形成与回放不使用 a 的两面相等',()=>{
  for (const B of [[1],[2],[1,3,5]]) {
    for(let h=0;h<=5;h++) for(let L=0;L<=h;L++) {
      const q=question(B,h,L), proof=check(q.source);
      assert.equal(proof.ok,true,JSON.stringify(proof.issue));
      assert.equal(replay(q.source,copy(proof.certificate)).ok,true);
      assert.doesNotMatch(q.source,/(source|target)\(a/);
      const c=certify(q,L>=B[0]?'proved':'insufficient');
      if (L<B[0]) assert.equal(c.entries[0].round,1);
    }
  }
  assert.equal(markedHeightSource([2,1],2,1),'');
  assert.equal(markedHeightSource([1],1,2),'');
});

test('SM120.28 左筒最深位置互换，右侧保持共用候选',()=>{
  const good=fixture('target'), bad=fixture('source');
  const pos=certify(good), neg=certify(bad,'insufficient');
  const left=i=>readMarkedHeight(good,pos,[{dir:'L',slot:i}]).requirements;
  assert.equal(left(1).L,1);
  assert.equal(left(2).L,2);
  assert.equal(left(2).sides[0].k,1);
  const root=readMarkedHeight(good,pos,[]).requirements;
  assert.equal(root.same,true);
  assert.deepEqual(root.sides.map(s=>s.k),[2,1]);
  assert.equal(verifyMarkedHeight(bad,neg).depth,2);
  reject(verifyMarkedHeight(good,neg));
  reject(verifyMarkedHeight(bad,pos));
  reject(readMarkedHeight(bad,neg,[]));
  reject(readMarkedHeight(good,pos,[{dir:'R',slot:1}]));
  reject(readMarkedHeight(good,pos,[{dir:'L',slot:3}]));
  reject(readMarkedHeight(good,pos,[{dir:'L',slot:1},{dir:'L',slot:0}]));
  const separate=copy(good);
  separate.states[0][0].same=false;
  certify(separate);
  reject(verifyMarkedHeight(separate,pos));
});

test('SM120.29–30 用真实的 h 读取轴号，路径上的各次要求相容',()=>{
  const q=question([1],1,1,[[row(side(1),side(1,0,'R'))]]);
  const c=certify(q);
  assert.equal(c.entries.length,3);
  const path=Array.from({length:85},(_,i)=>({dir:i%2?'L':'R',slot:0}));
  const large=readMarkedHeight(q,c,path);
  success(large);
  assert.deepEqual(large.requirements.sides.map(s=>s.k),[86,86]);
  const first=readMarkedHeight(q,c,path.slice(0,1));
  assert.equal(first.requirements.sides[0].k,2);
  assert.equal(readMarkedHeight(q,c,[...path,{dir:'R',slot:170}]).requirements.h,2);
  assert.equal(readMarkedHeight(q,c,[...path,{dir:'R',slot:10}]).requirements.h,82);
  const tooFar=[...path,{dir:'R',slot:171}];
  reject(readMarkedHeight(q,c,tooFar));
  reject(readMarkedHeight(q,c,path,{maxDepth:84}),'limit');
  reject(readMarkedHeight(q,c,path,{maxAxis:85}),'limit');
});

test('SM120.34–36 最大标记上方的三类，强制时可取非首行',()=>{
  const m=7, B=[2,m];
  const pass=row(side(2,1)), trap=row(side(m,[1,1,2,2,1,1]));
  const states=[[trap],[pass],[]];
  certify(question(B,m+1,m,states));
  const bad=question(B,m+2,m,states);
  const c=certify(bad,'insufficient');
  assert.equal(verifyMarkedHeight(bad,c).depth,2);
  const q=question(B,80,m,[[trap,pass],[pass],[]]);
  assert.equal(certify(q).entries[0].row,1);
  const noRows=question([1],1,1,[[]]);
  assert.equal(certify(noRows,'insufficient').entries[0].round,1);
});

test('输入检查拒绝多余假设、错源、空缺、重复侧和非法索引',()=>{
  const q=fixture('target'), c=certify(q);
  const bad=[
    d=>d.source+='assume source(a) == target(a)\n',
    d=>d.source=d.source.replace('identity(a, 2)','identity(a, 1)'),
    d=>d.h=3, d=>d.L=0, d=>d.marks.reverse(), d=>d.marks.push(2),
    d=>d.marks=[], d=>d.states[0][0].sides.pop(), d=>d.states[0][0].sides.reverse(),
    d=>d.states[0][0].sides[1].dir='L',d=>d.states[0][0].sides[1].r=0,
    d=>d.states[0][0].sides[1].r=3, d=>d.states[0][0].sides[1].extra=true,
    d=>d.states[0][0].sides[1].next[2]=3, d=>d.states[0][0].sides[1].next.pop(),
    d=>delete d.states[0][0].sides[1].next[3], d=>d.states.push([]),
    d=>d.states[1][0].same=true, d=>d.states[1][0].same=0,
    d=>d.states[0][0].sides[1].next[0]=-0,d=>d.states[0][0].sides[0].next[0]=1.5,
    d=>d.source=null,d=>d.extra=1
  ];
  for(const change of bad) {
    const x=copy(q);change(x);
    reject(searchMarkedHeight(x));
    reject(verifyMarkedHeight(x,c));
  }
  const x=copy(q);
  let called=0;
  Object.defineProperty(x,'h',{enumerable:true,get(){called++;return q.h;}});
  reject(searchMarkedHeight(x)); assert.equal(called,0);
  reject(readMarkedHeight(q,c,[{dir:'L',slot:0,side:'R'}]));
});

test('独立核验拒绝伪造选行、遗漏后继、伪删除与循环理由',()=>{
  for(const face of ['source','target']) {
    const q=fixture(face), pos=face==='target',c=certify(q,pos?'proved':'insufficient');
    const changes=[
      x=>x.format='shirlean/marked-height/2', x=>x.status='proved', x=>x.kind=pos?'deletion':'selection',
      x=>x.question.source+='\n',x=>x.question.states[0][0].same=false,
      x=>x.entries.pop(), x=>x.entries.shift(), x=>x.entries.push(copy(x.entries[0])),
      x=>x.entries[0].state[0]=77, x=>x.entries[0].state[2]=3,
      x=>x.entries.push({...copy(x.entries[0]),state:[1,2,2]}),
      x=>x.entries[0].extra=0,
      ...(pos ? [x=>x.entries[0].row=1,x=>x.entries[0].row=-1] :
        [x=>x.entries[0].blocks=[],x=>x.entries[0].blocks[0]=[],
         x=>x.entries[0].blocks[0]=[1,0], x=>x.entries[0].blocks[0]=[0,2],
         x=>x.entries[0].blocks[0]=[0,4],x=>x.entries[1].blocks[0]=[0,1],
         x=>x.entries[1].round=2,x=>x.entries[0].round=1,x=>x.entries[0].round=3])
    ];
    for(const change of changes) {
      const x=copy(c); change(x);
      reject(verifyMarkedHeight(q,x));
    }
  }
  const q=question([1],3,1);
  const forged={format:'shirlean/marked-height/1',kind:'deletion',question:q,
    entries:[{state:[0,1,2],round:1,blocks:[[0,0]]}]};
  reject(verifyMarkedHeight(q,forged));
});

test('资源不足只报告 limit',()=>{
  for (const face of ['source','target']) {
    const q=fixture(face), c=certify(q,face==='target'?'proved':'insufficient');
    for(const options of [{maxWork:0},{maxWork:3},{maxAxis:1}]) {
      reject(searchMarkedHeight(q,options),'limit');
      reject(verifyMarkedHeight(q,c,options),'limit');
    }
    reject(searchMarkedHeight(q,{bad:1}));
    reject(verifyMarkedHeight(q,c,{maxWork:-1}));
    reject(searchMarkedHeight({...q,h:257}),'limit');
  }
});

// Finite-depth comparison with no merging of marks or heights. This
// reference evaluates (21) and (22) at every real source and target slot.
function firstMissing(q) {
  const memo=new Map();
  function exists(p,h,L,n) {
    if(!n) return true;
    const id=[p,h,L,n].join();
    if(memo.has(id)) return memo.get(id);
    const ok=q.states[p].some(row=>row.sides.every(({r,next})=>{
      const k=h-r+1;
      if(k<1 || r>L) return false;
      for(let j=0;j<k;j++) for(let f=0;f<(j===0?1:2);f++) {
        const single=k===1, last=j===k-1;
        const to=next[single?0:!j?1:last?4+f:2+f];
        const bound=single?h+1:last&&f===1?r+1:r;
        if (!exists(to,h+1-j,bound,n-1)) return false;
      }
      return true;
    }));
    memo.set(id,ok);
    return ok;
  }
  for (let n=1;n<=3*q.marks.length*q.states.length;n++)
    if (!exists(0,q.h,q.L,n)) return n;
  return 0;
}

test('逐个实际位置检验，与三型压缩的最早失败深度一致',()=>{
  let seed=20122026, pos=0, neg=0;
  const random=n=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return Math.floor((seed/4294967296)*n);};
  for(let i=0;i<120;i++) {
    const B=[[1],[1,3],[2,5]][random(3)],h=1+random(8),L=random(h+1);
    const states=Array.from({length:3},(_,p)=>Array.from({length:1+random(2)},()=>{
      const pick=dir=>side(B[random(B.length)],Array.from({length:6},()=>random(3)),dir);
      const r=random(3)?row(pick('L')):row(pick('L'),pick('R'));
      r.same=r.sides.length>1&&random(2)===1;
      return r;
    }));
    states[0][0].sides[0].next[0]=1;
    states[0][0].sides[0].next[1]=2;
    const q=question(B,h,L,states), depth=firstMissing(q);
    const c=certify(q,depth?'insufficient':'proved');
    if (depth) {neg++;assert.equal(verifyMarkedHeight(q,c).depth,depth);}
    else pos++;
  }
  assert.ok(pos>0 && neg>0);
});

test('另一进程只导入核验模块，从 JSON 冷重放正反证书',()=>{
  const url=new URL('../src/shiros/apps/web/shirlean/marked-height-verify.mjs',import.meta.url).href;
  const source="import {verifyMarkedHeight} from "+JSON.stringify(url)+";\n"+
    "import {readFileSync} from 'node:fs';\n"+
    "const data=JSON.parse(readFileSync(0,'utf8'));\n"+
    "console.log(JSON.stringify(data.map(([q,c])=>verifyMarkedHeight(q,c).status)));";
  const input=['target','source'].map(face=>{
    const q=fixture(face);
    return [q,certify(q,face==='target'?'proved':'insufficient')];
  });
  input.push([input[0][0],input[1][1]]);
  const result=spawnSync(process.execPath,['--input-type=module','-e',source],
    {encoding:'utf8',input:JSON.stringify(input),timeout:15000,windowsHide:true});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),['proved','insufficient','invalid']);
});
