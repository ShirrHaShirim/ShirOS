// Reconstruct strict proofs in an isolated presentation. Only a checked
// strict law can add an equation, after all its inputs, joins and outputs.
import {axis,need,tuple,generate,located} from './record-native.mjs';
import {list,idx} from './corule-compile.mjs';
import {LIMITS} from './core.mjs';
import {unary,product,equation} from './notation.mjs';
import {syntax,prefix,basic} from './record-language.mjs';
import {equalDim} from './record-grades.mjs';

export function strictPlan(symbol,defs,spend,index) {
  const {names,conditions,strict,u,v}=symbol;
  const T=syntax(names,spend,symbol.dims,[],index), out=generate(spend), projections=new Map();
  const {un,mul,iter}=T, I=x=>un('I',x);
  const at=i=>names[idx(i,names.length,'严格推导中的位置')];
  const variable=i=>T.variable(at(i));
  const read=t=>basic(t,variable,un,mul);
  prefix(names,conditions,out,at,index);
  function project(i,args) {
    spend(1+args.length);
    const key=[i,...args.map(x=>x.id)].join(':');
    if(!projections.has(key))
      projections.set(key,I(basic(defs[i].u,j=>args[j],un,mul,project)));
    return projections.get(key);
  }
  const [a,b]=located('endpoints',index,null,()=>
    [basic(u,variable,un,mul,project),basic(v,variable,un,mul,project)]);
  equalDim(symbol.endpoint,equalDim(a.d,b.d));
  const aliases=new Map();
  function term(x) {
    if(x.op==='name')return x.k;
    if(!aliases.has(x.id)) {
      const args=x.args.map(term), name='_strict'+x.id;
      out.line('let '+name+' = '+(x.op==='M'?product(args[0],x.k,args[1]):unary(x.op,args[0],1)));
      aliases.set(x.id,name);
    }
    return aliases.get(x.id);
  }
  function prove(l,r) {equalDim(l.d,r.d);out.line('prove '+equation(term(l),term(r)));}
  function join(k,y,x) {prove(iter('s',y,k),iter('t',x,k));}
  function schema(op,k,x) {
    return op==='leftUnit'?mul(k,iter('I',iter('t',x,k),k),x)
      :mul(k,x,iter('I',iter('s',x,k),k));
  }
  // Both alias definitions (or variable declarations) establish formation.
  const axiom=(l,r)=>{
    equalDim(l.d,r.d);
    out.line('assume '+equation(term(l),term(r)));
    return [l,r];
  };
  const rows=[];
  const prev=i=>rows[idx(i,rows.length,'严格推导的前提行')];
  function step(row) {
    spend();
    need(Array.isArray(row),'严格推导行须为数组');
    const [op,f,g,h]=row;
    switch(op) {
      case 'assoc': {
        tuple(row,5);
        const k=axis(f), [z,y,x]=row.slice(2).map(read);
        join(k,y,x);join(k,z,y);
        return axiom(mul(k,mul(k,z,y),x),mul(k,z,mul(k,y,x)));
      }
      case 'leftUnit': case 'rightUnit': {
        tuple(row,3);
        const k=axis(f), x=read(g);
        return axiom(schema(op,k,x),x);
      }
      case 'lift': {
        tuple(row,4);
        const k=axis(f), y=read(g), x=read(h);
        axis(k+1);join(k,y,x);
        return axiom(I(mul(k,y,x)),mul(k+1,I(y),I(x)));
      }
      case 'interchange': {
        tuple(row,7);
        const i=axis(f), j=axis(g);
        need(i<j,'互换律的两个轴号须严格递增');
        const [w,z,y,x]=row.slice(3).map(read);
        join(i,w,z);join(i,y,x);join(j,w,y);join(j,z,x);
        return axiom(mul(j,mul(i,w,z),mul(i,y,x)),mul(i,mul(j,w,y),mul(j,z,x)));
      }
      case 'base': tuple(row,3); return [read(f),read(g)];
      case 'refl': {
        tuple(row,2); const x=read(f); return [x,x];
      }
      case 'sym': {
        tuple(row,2); const [x,y]=prev(f);return [y,x];
      }
      case 'trans': {
        tuple(row,3);
        const [x,y]=prev(f),[p,z]=prev(g);
        need(y===p,'严格推导传递规则的中项不符');
        return [x,z];
      }
      case 'map':
        tuple(row,3);
        need(['s','t','I'].includes(f),'严格相容性需要一个基本一元操作');
        return prev(g).map(x=>un(f,x));
      case 'mapM': {
        tuple(row,4);
        const k=axis(f), ys=prev(g), xs=prev(h);
        return ys.map((y,i)=>mul(k,y,xs[i]));
      }
      default: need(false,'严格证明不支持该规则','unsupported');
    }
  }
  if(strict==='leftUnit'||strict==='rightUnit') {
    need(a.op==='M' && a===schema(strict,a.k,b),'严格单位律的实例不符');
    out.at('strict',index,null,()=>axiom(a,b));
  } else if (strict!=='basic') {
    need(Array.isArray(strict),'缺少严格同余推导','unsupported');
    for (const row of list(strict,LIMITS.judgments,'严格推导',1)) {
      out.at('strict',index,rows.length,()=>{
        const line=step(row);
        prove(...line);
        rows.push(line);
      });
    }
    const [l,r]=rows.at(-1);
    located('strict',index,rows.length-1,()=>need(l===a && r===b,'严格推导的末行与实际投影不符'));
  }
  out.at('strict',index,rows.length?rows.length-1:null,()=>prove(a,b));
  return out.script();
}
