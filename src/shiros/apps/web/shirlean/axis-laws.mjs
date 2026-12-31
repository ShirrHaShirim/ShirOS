// Construct local paths, with no search over trees. Replay is in axis-rules.mjs.
import { treeAt, axisStep, admitAxes, replayAxes } from './axis-rules.mjs';

const atom = t => t==='z' || t[0]==='I';
const axis = t => atom(t)?0:t[0];
const width = t => atom(t)?1:width(t[1])+width(t[2]);
const opposite = {swap:'swap',square:'square',assoc:'back',back:'assoc'};
function reverse(steps){
  return steps.slice().reverse().map(([at,rule])=>{
    if(!opposite[rule]) throw Error('只能反向搬运平树上的改写。');
    return [at,opposite[rule]];
  });
}
const fail = () => {throw Object.assign(new RangeError('这对树的改写太长，请缩小输入。'),{code:'limit'})};
function tape(tree,mode='M'){
  const steps=[];
  function move(at,rule){
    if(steps.length>=2048)fail();
    const step=[at,rule];
    tree=axisStep(tree,step,mode).tree;
    steps.push(step);
  }
  function play(seq,prefix=''){
    for(const [p,r] of seq)move(prefix+p,r);
  }
  return {steps,move,play,at:(p='')=>treeAt(tree,p)};
}

// SM27.9–11. The tail above the joining axis is common to both combs.
// If it is nonempty, peel off one common outer root by a typed square.
function mergeN(t,p){
  const [k,a,b]=t.at(p);
  if(Math.max(axis(a),axis(b))>k){
    if(axis(a)!==axis(b)) throw Error('两把梳的高轴前段不同。');
    t.move(p,'square');
    mergeN(t,p+'r');
    mergeN(t,p);
    return;
  }
  if(atom(a))return;
  if(atom(b)||axis(a)<axis(b)){
    t.move(p,'swap');
    if(atom(b))return;
  }
  t.move(p,t.at(p)[1][0]===k?'assoc':'shift');
  mergeN(t,p+'r');
}

// When the tree is in column form, its one-face is obtained by lowering
// all roots above the first axis and contracting each nonempty first column.
function base(t){
  if(atom(t))return t[1];
  if(t[0]===1)return base(t[1]);
  return [t[0]-1,base(t[1]),base(t[2])];
}
function column(t,p){
  let i=0;
  while(axis(t)>1){
    t=t[p[i]==='l'?1:2];i++;
  }
  return {at:p.slice(0,i),size:width(t),index:p.slice(i).split('r').length-1};
}
// A right comb has positions 0,...,m-1. These transpositions preserve its shape.
function adjacent(seq,root,m,index){
  const p=root+'r'.repeat(index);
  if(index+2===m)seq.push([p,'swap']);
  else seq.push([p,'back'],[p+'l','swap'],[p,'assoc']);
}
function moveFirst(seq,root,c){
  for(let i=c.index-1;i>=0;i--)adjacent(seq,root,c.size,i);
}

// SM28.5. Locate *these* two leaf positions as an ordered sibling pair.
// Do not cancel a syntactically invisible swap: after lifting it can move
// columns of different heights. All paths in this routine are in a flat tree.
function expose(w,p,q){
  const a=column(w,p), b=column(w,q);
  if(a.at===b.at){
    const steps=[],m=a.size;
    const indexes=Array.from({length:m},(_,i)=>i);
    for(const ix of [a.index,b.index]){
      for(let j=indexes.indexOf(ix);j<m-1;j++){
        adjacent(steps,a.at,m,j);
        [indexes[j],indexes[j+1]]=[indexes[j+1],indexes[j]];
      }
    }
    return {steps,at:a.at+'r'.repeat(m-2)};
  }
  const r=expose(base(w),a.at,b.at);
  if(a.size===1&&b.size===1)return r;
  if(a.size<2||b.size<2)throw Error('两叶经过的轴集不同。');
  moveFirst(r.steps,r.at+'l',a);
  moveFirst(r.steps,r.at+'r',b);
  r.steps.push([r.at,'square']);
  return {steps:r.steps,at:r.at+'l'};
}

// C1(col(a),col(b)) -> col(a+b), and its inverse by reverse().
function combine(p,a){
  return Array.from({length:a-1},(_,j)=>[p+'r'.repeat(j),'assoc']);
}
function zip(t,p){
  const [,a]=t.at(p);
  if(axis(a)>1){
    t.move(p,'square');zip(t,p+'l');zip(t,p+'r');
  }else t.play(combine(p,width(a)));
}
function redistribute(t,w,donor,receiver,swap){
  const {steps,at:p}=expose(w,donor,receiver);
  t.play(steps);
  if(swap)t.move(p,'swap');
  else{
    const [,x,y]=t.at(p), a=width(x), b=width(y);
    if(a<3||b<2)throw Error('给出一叶以后两列必须仍各有至少两叶。');
    // Split into (a-2,2) and (b-1,1). Transpose, swap a single row, transpose back.
    t.play(reverse(combine(p+'l',a-2)));
    t.play(reverse(combine(p+'r',b-1)));
    t.move(p,'square');t.move(p+'r','swap');t.move(p,'square');
    t.play(combine(p+'l',a-2));
    t.play(combine(p+'r',b-1));
  }
  t.play(reverse(steps));
}
function orderColumns(t){
  const w=base(t.at()), groups=new Map();
  function walk(x,at,mask){
    if(atom(x)){
      if(!groups.has(mask))groups.set(mask,[]);
      groups.get(mask).push(at);
    }else{
      const m=mask|(1<<(x[0]-1));
      walk(x[1],at+'l',m);walk(x[2],at+'r',m);
    }
  }
  walk(w,'',0);
  for(const g of groups.values()){
    if(g.length<=1)continue;
    const singleton=g.filter(p=>atom(t.at(p)));
    const crowded=g.slice(0,singleton.length).filter(p=>!atom(t.at(p)));
    const tail=g.slice(singleton.length), misplaced=tail.filter(p=>atom(t.at(p)));
    crowded.forEach((p,i)=>redistribute(t,w,p,misplaced[i],true));
    for(const p of tail.slice(0,-1)){
      while(width(t.at(p))>2)redistribute(t,w,p,tail.at(-1),false);
    }
  }
}

// SM28.2–6. The children are already in the chosen normal form.
// On a higher axis normalize the base first, carrying its columns along.
// Every operation on the base remains at the same address when lifted.
function mergeM(k,a,b){
  const t=tape([k,a,b]);
  if(k===1)zip(t,'');
  else t.play(mergeM(k-1,base(a),base(b)));
  orderColumns(t);
  return t.steps;
}

function plan(tree,mode){
  const t=tape(tree,mode);
  function push(p){
    if(atom(t.at(p)[1]))return;
    t.move(p,'push');push(p+'l');push(p+'r');
  }
  function normalize(p){
    const x=t.at(p);
    if(x==='z')return;
    if(x[0]==='I'){normalize(p+'i');push(p);return;}
    normalize(p+'l');normalize(p+'r');
    if(mode==='N')mergeN(t,p);
    else t.play(mergeM(...t.at(p)),p);
  }
  normalize('');
  return t.steps;
}

export function axisLaws(left,right,mode='M'){
  admitAxes(left,right,mode);
  const certificate={format:'shirmath/axes/1',mode,input:JSON.parse(JSON.stringify([left,right])),left:plan(left,mode),right:plan(right,mode)};
  return {certificate,...replayAxes(left,right,certificate)};
}

// SM48–49. Both children must already be in the chosen flat form.
// Consumers must check each step on actual trees in its own context.
export function rawJoinSteps(k,a,b,mode='M'){
  if(mode==='M')return mergeM(k,a,b);
  if(mode!=='N')throw Object.assign(new TypeError('请选择 M 或 N。'),{code:'mode'});
  const t=tape([k,a,b],mode);
  mergeN(t,'');
  return t.steps;
}

export function rawOrderSteps(tree){
  const t=tape(tree);
  orderColumns(t);
  return t.steps;
}
