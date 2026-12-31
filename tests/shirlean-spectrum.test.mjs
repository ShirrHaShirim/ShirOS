import {check,replay} from '../src/shiros/apps/web/shirlean/index.mjs';
import {parse} from '../src/shiros/apps/web/shirlean/syntax.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spectrumSource,spectrumReport,spectrumHeights,branchGraph,branchPeriod,graphReport,graphSource} from '../src/shiros/apps/web/shirlean/axis-spectrum.mjs';
import {auditSpectrum} from '../src/shiros/apps/web/shirlean/axis-coverage.mjs';
import {auditExtension} from '../src/shiros/apps/web/shirlean/axis-extension.mjs';
function run(doc,question){
  const r=check(doc.source);
  assert.ok(r.ok,JSON.stringify(r.issue));
  assert.equal(r.stats.conditions,doc.count*2);
  assert.equal(auditExtension(parse(doc.source),doc.kind).count,doc.count);
  const result=auditSpectrum(parse(doc.source),question);
  assert.equal(result.heads,doc.heads.length);
  assert.equal(result.count,doc.count);
  assert.ok(replay(doc.source,JSON.parse(JSON.stringify(r.certificate))).ok);
  return result;
}

test('三层与五层，六个后继分别核对，有限头部不等于可延长',()=>{
  for(const height of [3,4,5])for(const closed of [false,true]){
    const word=[2,4];
    const r=spectrumReport(height,word,{closed});
    assert.equal(r.exists,height>3||closed);
    assert.equal(r.extend,height===5);
    if(!r.exists)assert.throws(()=>spectrumSource(height,word,{closed}),{code:'absent'});
    else{
      const doc=spectrumSource(height,word,{closed,kind:closed?'N':'M'});
      const a=run(doc,{height,word,closed});
      assert.deepEqual(a.layers,[1,6]);
      if(height===5)assert.equal(doc.count,102);
      if(height===3)assert.equal(doc.count,96);
    }
  }
  for(const word of [[1],[1,2],[1,1,3]]){
    const d=spectrumSource(0,word,{closed:true});
    assert.equal(run(d,{height:0,word,closed:true}).full,true);
    assert.equal(spectrumReport(0,word,{closed:false}).exists,false);
  }
});

// Enumerate actual positions (keeping one state per identical subtree).
// The direct rules are SM43.15, 27a, 28 and the loss of J in SM43.30.
// No extreme interval or record comparison from spectrumReport is used.
function leaves(h,closed,word,tail){
  let current=[[h,Array.from({length:h+1},(_,r)=>r>0)]];
  for(let i=0;i<word.length;i++){
    const k=word[i],to=new Map();
    for(const [H,marked] of current){
      const b=H+1-k;
      if(b<0||!b&&!closed||b>0&&!marked[b])return false;
      if(k>1&&b===1&&(i+1<word.length||tail))return false;
      for(let j=0;j<k;j++){
        const child=H+1-j;
        const marks=Array.from({length:child+1},(_,r)=>r===child||r<b&&marked[r]);
        to.set(JSON.stringify(marks),[child,marks]);
      }
    }
    current=[...to.values()];
  }
  return true;
}
function* words(limit,alphabet,prev=[]){
  for(let k=1;k<=alphabet;k++){
    const w=[...prev,k];yield w;
    if(limit>1)yield* words(limit-1,alphabet,w);
  }
}

test('逐个子位置展开，与统一轴列的区间判据及可用高度对照',()=>{
  let queries=0;
  for(const word of words(4,4)){
    const {isolated,from}=spectrumHeights(word);
    for(let h=0;h<=9;h++)for(const closed of [false,true]){
      const r=spectrumReport(h,word,{closed});
      assert.equal(r.exists,leaves(h,closed,word,false));
      assert.equal(r.extend,leaves(h,closed,word,true));
      if(closed)assert.equal(r.extend,h===isolated||from!==null&&h>=from);
      queries++;
    }
  }
  assert.equal(queries,6800);
  assert.deepEqual(spectrumHeights([2]),{isolated:1,from:3});
  assert.deepEqual(spectrumHeights([1,2]),{isolated:0,from:null});
});

// A path in a finite graph is infinite iff a reachable state repeats.
// Explore all possible depth choices from the root, without using (9).
function periodicPath(h,word){
  const done=new Map(),stack=new Set(),cap=h+Math.max(...word);
  if(word.every(k=>k===1))return true;
  function possible(i,H,B){
    const id=[i,H,B].join('.');
    if(stack.has(id))return true;
    if(done.has(id))return done.get(id);
    const k=word[i],b=H-k+1;
    if(H>=cap||b<0||k>1&&b>0&&b>=B)return false;
    let ok=false;
    stack.add(id);
    for(let j=0;j<k&&!ok;j++)ok=possible((i+1)%word.length,H+1-j,Math.min(B,b));
    stack.delete(id);
    done.set(id,ok);
    return ok;
  }
  return possible(0,h,h+1);
}
test('周期的允许层数与逐项展开的状态回路吻合，正例再造整树',()=>{
  let queries=0,hits=0;
  for(const w of words(4,5)){
    const r=branchPeriod(w);
    for(let h=0;h<=8;h++){
      const got=r.possible&&h>=r.min&&(r.max===null||h<=r.max);
      assert.equal(got,periodicPath(h,w),JSON.stringify([h,w]));
      if(got){
        const t=branchGraph(w,h);
        assert.equal(graphReport(h,t.graph,{closed:true}).ok,true);
        hits++;
      }
      queries++;
    }
  }
  assert.equal(queries,7020);assert.ok(hits>1000);
  assert.equal(branchPeriod([1,2,3]).possible,false);
  assert.equal(branchPeriod([1,3,2]).max,1);
  assert.equal(branchPeriod([3,2]).min,2);
  assert.equal(branchPeriod([2,3]).min,1);
  assert.equal(branchPeriod([3]).max,null);
  console.log({queries,hits});
});

test('一三二保留所有指定深度的位置，二三还须将两侧最深正处单列',()=>{
  const {graph}=branchGraph([1,3,2]);
  const d=graphSource(1,graph,3,{closed:true});
  assert.deepEqual(run(d,{height:1,graph,depth:3,closed:true}).layers,[1,2,20]);
  assert.equal(d.count,108);
  const a=branchGraph([2,3],2);
  assert.equal(graphReport(2,a.graph).ok,false);
  const f=graphSource(2,a.graph,2,{closed:true});
  run(f,{height:2,graph:a.graph,depth:2,closed:true});
  const wrong=structuredClone(a.graph);
  wrong[0].next[2]=wrong[0].next[0];
  assert.match(graphReport(2,wrong,{closed:true}).reason,/正位置/);
  assert.throws(()=>graphSource(2,wrong,2,{closed:true}),{code:'absent'});
});

test('删去最后一整支仍是局部合法原稿，但无法冒充完整前段',()=>{
  const height=5,word=[2,4],d=spectrumSource(height,word);
  const last=d.heads.at(-1);
  const partial=d.source.split('// '+last.path+'　')[0];
  assert.notEqual(partial,d.source);
  assert.ok(check(partial).ok);
  assert.throws(()=>auditSpectrum(parse(partial),{height,word}),{code:'coverage'});
  const trail=[5],short=spectrumSource(height,word,{trail});
  assert.deepEqual(run(short,{height,word,trail}).layers,[1,1]);
  assert.throws(()=>auditSpectrum(parse(short.source),{height,word,trail:[1]}),{code:'coverage'});
  assert.throws(()=>auditSpectrum(parse(short.source),{height,word}),{code:'coverage'});
  const changed=d.source.replace('axis=2)','axis=1)');
  assert.throws(()=>auditSpectrum(parse(changed),{height,word}),{code:'coverage'});
  assert.throws(()=>auditSpectrum(parse(d.source),{height,word,closed:true}),{code:'coverage'});
});

test('拒绝越界、残缺的后继表，超限与数学不可能分开',()=>{
  assert.throws(()=>branchGraph([1,2,3]),{code:'absent'});
  assert.throws(()=>spectrumSource(80,[1]),{code:'limit'});
  assert.throws(()=>spectrumReport(-1,[1]),{code:'height'});
  assert.throws(()=>spectrumReport(5,[1,0]),{code:'word'});
  assert.throws(()=>spectrumSource(5,[2,4],{trail:[6]}),{code:'path'});
  assert.throws(()=>graphReport(2,[{k:2,next:[0,0]}]),{code:'graph'});
  assert.throws(()=>graphReport(1,[{k:1,next:[0,1]}]),{code:'graph'});
  const bad=graphReport(2,[{k:1,next:[0,1]},{k:2,next:Array(6).fill(0)}],{closed:true});
  assert.equal(bad.ok,false);
  assert.deepEqual(bad.path,['R0']);
});
