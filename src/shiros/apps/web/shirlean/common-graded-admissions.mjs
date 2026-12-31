// A graded comparison is a separate symbol for each tuple of parameter
// dimensions. The very same declarations must be reconstructed by replay.
// All admissions below are checked by the native record-v3 weak and strict
// derivations. No projected equality is installed as a weak fact in Γ.
import {LIMITS,limit} from './core.mjs';
import {need} from './record-native.mjs';
import {seed,projection} from './common-admissions.mjs';
import {sameJSON} from './corule-compile.mjs';
import {dimension} from './record-grades.mjs';

const s=a=>['s',a],t=a=>['t',a],I=a=>['I',a],M=(y,x)=>['M',1,y,x];
const children=['candidate','left','right'];
const strictForm=(left,p,q)=>left?
  [['leftUnit',1,p],['base',p,I(s(p))],['trans',0,1]]:
  [['base',M(p,q),M(p,I(s(p)))],['rightUnit',1,p],['trans',0,1],
   ['base',p,I(t(p))],['trans',2,3]];

// A context and its descendants share precisely the original face
// conditions. A reference to an older comparison explicitly repeats its
// arguments, condition proofs and both weak endpoint derivations.
function weak(defs,ctx,kind,P,Q,spend) {
  const lines=[],memo=new Map();
  function line(...args) {
    spend(1+args.length);
    if(lines.length>=LIMITS.judgments)limit('单个分层指标的低级准入推导过长');
    lines.push(args);
    return lines.length-1;
  }
  function ordinary(e) {
    if(typeof e==='number')return 'p'+e;
    need(e[0]!=='K','基本前提不能引用结构比较。');
    if(e[0]==='M')return ['M',e[1],ordinary(e[2]),ordinary(e[3])];
    return [e[0],ordinary(e[1]),...e.slice(2)];
  }
  const base=(x,y)=>line('base',ordinary(x),ordinary(y));
  function read(e) {
    // Here e is a weak expression with K leaves, never a recursively
    // expanded projection. Each row can be reused only in this proof.
    const key=JSON.stringify(e);
    spend(1+key.length);
    if(memo.has(key))return memo.get(key);
    const i=build(e);
    memo.set(key,i);
    return i;
  }
  function build(e) {
    if(typeof e==='number')return line('name','p'+e);
    if(e[0]==='K') {
      const d=defs[e[1]];
      need(d&&sameJSON(d.conditions,ctx.conditions)&&sameJSON(d.dims,ctx.dims),
        '结构比较的父指标使用了不同边界或层号。');
      return line('K',e[1],e[2].map(read),d.conditions.map(([x,y])=>base(x,y)),read(d.u),read(d.v));
    }
    if(e[0]==='M') {
      const [,k,y,x]=e,a=read(y),b=read(x);
      let guard;
      if(k===1&&y?.[0]==='K'&&sameJSON(defs[y[1]].u,t(x)))guard=line('edge','s',a);
      else if(k===1&&x?.[0]==='K'&&sameJSON(defs[x[1]].v,s(y)))
        guard=line('sym',line('edge','t',b));
      else guard=base(k===1?s(y):['s',y,k],k===1?t(x):['t',x,k]);
      return line('M',k,a,b,guard);
    }
    let i=read(e[1]);
    for(let j=0;j<(e[2]??1);j++)i=line(e[0],i);
    return i;
  }
  const a=read(ctx.u),b=read(ctx.v);
  const refs=[a,b];
  if(kind==='candidate') {
    refs.push(line('sym',line('glob','s',read(P))),line('glob','t',read(P)));
  } else for(const face of ['s','t']) {
    let j=line('boundary',face,a,1);
    if((kind==='left'&&face==='t')||(kind==='right'&&face==='s'))
      j=line('trans',j,line('edge',face,read(Q)));
    refs.push(line('trans',j,line('sym',line('unit',face,read(ctx.v[1])))));
  }
  return {lines,refs};
}

// Lexicographic prefix order fixes the disposition of a parent and its
// descendants without depending on the traversal order of different queries.
// In each family the candidate (0) precedes the two contractions (1,2).
function ordered(symbols,spend) {
  const paths=[],items=[];
  for(const [id,[kind,k,base]] of symbols.entries()) {
    spend();
    const pos=children.indexOf(kind);
    dimension(base);
    let path;
    if(pos<0)path=base+'/'+kind+'/'+k+'/';
    else {
      need(k===null||(Number.isSafeInteger(k)&&k>=0&&k<id&&symbols[k][2]===base),
        '递归比较必须使用同一层号的在先父指标。');
      path=(k===null?base+'/identity/':paths[k])+pos;
    }
    spend(path.length);
    paths.push(path);
    items.push({id,kind,k,base,path});
  }
  return items.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
}

export function gradedAdmissions(symbols,spend) {
  if(symbols.length>LIMITS.judgments)limit('分层比较的指标过多');
  const defs=[],entries=new Map(),reverse=new Map();
  for(const {id,kind,k,base,path} of ordered(symbols,spend)) {
    let def,projected,size;
    if(!children.includes(kind)) {
      const root=seed(kind,k);
      def={...root,dims:Array(root.arity).fill(base)};
      projected=I(def.u);
      size=JSON.stringify(projected).length;
    } else {
      const parent=k===null?null:entries.get(k);
      need(k===null||parent,'低级结构比较尚未登记。');
      const root=parent?defs[parent.index]:{arity:1,conditions:[],dims:[base]};
      const {arity,conditions}=root,dims=root.dims.slice();
      const P=parent?parent.term:I(0),p=parent?parent.projected:I(0);
      const parentPath=path.slice(0,-1);
      const left=kind==='left';
      const q=I(t(p)),weight=parent?parent.size:7;
      if(k===null&&base===0) {
        need(kind!=='candidate','不能在零层端点间引入反向结构比较。');
        // These are direct basic endpoints. No K and no face of a zero
        // cell is used. Their reverse candidate is I(t(Ia)).
        def={...projection(kind),dims};
        projected=I(def.u);size=JSON.stringify(projected).length;
      } else if(kind==='candidate') {
        def={arity,dims,conditions,u:t(P),v:s(P),strict:'basic'};
        if(parent)def.admit=weak(defs,def,kind,P,null,spend);
        projected=q;size=weight+12;
        reverse.set(parentPath,defs.length);
      } else {
        const r=reverse.get(parentPath);
        need(r!==undefined,'收缩指标缺少已准入的反向候选。');
        const Q=['K',r,Array.from({length:arity},(_,i)=>i)];
        def={arity,dims,conditions,u:left?M(Q,P):M(P,Q),v:I(left?s(P):t(P)),strict:strictForm(left,p,q)};
        def.admit=weak(defs,def,kind,P,Q,spend);
        projected=I(left?M(q,p):M(p,q));size=2*weight+30;
      }
    }
    // Projection can duplicate a subtree. Charge the unfolded size before
    // any JSON conversion or native proof elaboration traverses it.
    spend(10*size);
    entries.set(id,{index:defs.length,term:['K',defs.length,Array.from({length:def.arity},(_,i)=>i)],projected,size});
    defs.push(def);
  }
  return {mode:'graded',names:[],dims:[],assumptions:[],symbols:defs,lines:[],goal:['ok']};
}
