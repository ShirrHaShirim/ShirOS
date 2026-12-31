import {dimensions,unaryDim,productDim,equalDim,callDim} from './record-grades.mjs';
import {need,tuple,axis,located} from './record-native.mjs';
import {list,idx,shape} from './corule-compile.mjs';
import {unary,product,equation} from './notation.mjs';
import {limit,LIMITS} from './core.mjs';

// The placeholder at a leaf of an index is a position, never a name in Γ.
export function basic(t,variable,un,mul,call) {
  const read=x=>basic(x,variable,un,mul,call);
  if (!Array.isArray(t)) return variable(t);
  if (t[0]==='M') {
    tuple(t,4);
    return mul(axis(t[1]),read(t[2]),read(t[3]));
  }
  if (t[0]==='K' && call) {
    tuple(t,3);
    return call(t[1],list(t[2],LIMITS.judgments,'比较实参',1).map(read));
  }
  need(['s','t','I'].includes(t[0]),'此处只允许基本演算表达式','unsupported');
  const count=t.length===3?axis(t[2]):1;
  if(t.length!==3)tuple(t,2);
  let z=read(t[1]);
  for(let i=0;i<count;i++)z=un(t[0],z);
  return z;
}
export const printBasic=(t,at)=>basic(t,at,(d,x)=>unary(d,x,1),(k,y,x)=>product(y,k,x));
export function prefix(names,conditions,out,at,index) {
  const local=index!=null;
  names.forEach((name,j)=>out.at(local?'symbol':'name',index,local?null:j,
    ()=>out.line('let '+name+' = cell()')));
  conditions.forEach((row,j)=>out.at(local?'condition':'assumption',index,j,()=>{
    tuple(row,2);
    out.line('assume '+equation(printBasic(row[0],at),printBasic(row[1],at)));
  }));
}
function iteratedFace(t) {
  if (!Array.isArray(t)) return;
  const d=t[0];
  need(d==='s'||d==='t','边界条件只能取同一方向的迭代面');
  while(Array.isArray(t)) {
    if(t.length===3)axis(t[2]);else tuple(t,2);
    need(t[0]===d,'边界条件中的取面方向不能改变');
    t=t[1];
  }
}
// Normalize all markers in one syntax table. Definition order alone does
// not imply a lower level: compute the maximum level inside each endpoint.
export function prepare(symbols,spend,graded) {
  const seen=new Set(), defs=[], marks=new Map();
  function mark(op,k,args) {
    spend(1+args.length);
    const key=JSON.stringify([op,k,...args.map(x=>x.id)]);
    if(!marks.has(key)) {
      const level=Math.max(op==='K'?defs[k].level:0,...args.map(x=>x.level));
      marks.set(key,{id:marks.size,level});
    }
    return marks.get(key);
  }
  function register(s) {
    need(s && typeof s==='object' && !Array.isArray(s),'比较指标须为对象');
    const {arity,conditions,u,v}=s;
    need(Number.isSafeInteger(arity) && arity>0,'比较符号的元数须为正整数');
    if(arity>LIMITS.judgments)limit('比较符号的位置过多');
    const at=i=>mark('name',idx(i,arity,'指标位置'),[]);
    const un=(d,x)=>mark(d,null,[x]), mul=(k,y,x)=>mark('M',k,[y,x]);
    function call(i,args) {
      const prev=defs[idx(i,defs.length,'先前指标')];
      tuple(args,prev.arity);
      return mark('K',i,args);
    }
    const eqs=list(conditions,LIMITS.judgments,'边界条件').map((eq,j)=>
      located('condition',defs.length,j,()=>{
        tuple(eq,2);
        eq.forEach(iteratedFace);
        return eq.map(t=>basic(t,at,un,mul).id);
      }));
    const [a,b]=located('endpoints',defs.length,null,()=>
      [basic(u,at,un,mul,call),basic(v,at,un,mul,call)]);
    const level=1+Math.max(a.level,b.level);
    const fields=['arity','conditions','u','v','strict'];
    if(graded)fields.push('dims');
    if(level>1)fields.push('admit');
    shape(s,fields,'比较指标');
    const dims=graded?dimensions(s.dims,arity):null;
    const key=JSON.stringify([arity,dims,eqs,a.id,b.id]);
    need(!seen.has(key),'重复的比较指标');
    seen.add(key);
    const names=Array.from({length:arity},(_,i)=>'p'+i);
    let endpoint=null, output=null;
    if(graded) {
      const dim=t=>basic(t,i=>dims[i],unaryDim,productDim,(i,args)=>callDim(defs[i],args));
      conditions.forEach(([l,r],j)=>located('condition',defs.length,j,()=>equalDim(dim(l),dim(r))));
      located('endpoints',defs.length,null,()=>{
        endpoint=equalDim(dim(u),dim(v));
        need(endpoint>0,'结构比较的两个端点必须在同一正层');
        output=unaryDim('I',endpoint);
      });
    }
    defs.push({...s,names,level,dims,endpoint,output});
  }
  for(const s of list(symbols,LIMITS.judgments,'比较符号表'))
    located('symbol',defs.length,null,()=>register(s));
  return defs;
}

// Syntax nodes use exact argument identity. Distinct symbols can have equal
// endpoint records, so equality of records cannot check a source premise.
export function syntax(names,spend,dims=null,symbols=[],index) {
  const grades=dims===null?null:new Map(names.map((n,i)=>[n,dims[i]]));
  const table=new Map(), declared=new Set();
  function node(op,k,args) {
    spend(1+args.length);
    const key=JSON.stringify([op,k,...args.map(x=>x.id)]);
    if(!table.has(key)) {
      const depth=1+Math.max(0,...args.map(x=>x.depth));
      if(depth>LIMITS.depth || table.size>=LIMITS.pool)limit('原推导的表达式深度或节点数超限');
      let d=null;
      if(grades) {
        if(op==='name')d=grades.get(k);
        else if(op==='M')d=productDim(k,args[0].d,args[1].d);
        else if(op==='K')d=callDim(symbols[k],args.map(x=>x.d));
        else d=unaryDim(op,args[0].d);
      }
      table.set(key,{id:table.size,op,k,args,depth,d});
    }
    return table.get(key);
  }
  list(names,LIMITS.judgments,'名字').forEach((x,j)=>located(index==null?'name':'symbol',index,index==null?j:null,()=>{
    need(typeof x==='string' && /^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(x),'只支持由英文字母开头的短名字','unsupported');
    need(!declared.has(x),'同一名字不能重复声明');
    declared.add(x);
  }));
  function name(x) {
    need(declared.has(x),'名字没有在当前呈示中声明');
    return x;
  }
  const variable=x=>node('name',name(x),[]);
  const un=(d,x)=>node(d,null,[x]);
  const mul=(k,y,x)=>node('M',k,[y,x]);
  const old=t=>basic(t,variable,un,mul);
  const subst=(t,args)=>basic(t,i=>args[i],un,mul,(i,params)=>node('K',i,params));
  function iter(d,x,j) {
    for(let i=0;i<j;i++)x=un(d,x);
    return x;
  }
  return {name,variable,un,mul,node,old,subst,iter};
}
