// Finite formation and equality in W, in a single, replayed presentation.
// Strict proofs occur exclusively in the separate symbol-admission certificate.
// This module contains neither equality search in Γ nor an inverse planner.
import {Issue, LIMITS, limit} from './core.mjs';
import {seed, admissionProblem} from './common-admissions.mjs';
import {gradedAdmissions} from './common-graded-admissions.mjs';
import {dimension,equalDim,unaryDim,productDim,callDim} from './record-grades.mjs';

const demand=(yes,msg)=>{if(!yes)throw new Issue('weak',msg)};
function axis(k) {
  demand(Number.isSafeInteger(k)&&k>0,'复合轴号须为正整数。');
  if(k>LIMITS.axis)limit('复合轴号超过弱演算的上限');
}

// E is derivable equality, P is a shared ordered pair of faces. E implies P.
// The converse is never used. Each entry here is a local inference on already
// formed terms. In particular, congruence never needs to guess a missing join.
function equalities(spend) {
  const E=[],P=[],rankE=[],rankP=[],faces=[],todo=[],uses=[],dirty=[];
  function put(i) {
    E.push(i);P.push(i);rankE.push(1);rankP.push(1);
    faces.push([null,null]);uses.push([]);
  }
  function find(table,a) {
    while(a!==table[a]){spend();a=table[a]=table[table[a]]}
    return a;
  }
  const eq=a=>find(E,a), pair=a=>find(P,a);
  function schedule(i,d,value) {
    const row=faces[pair(i)];
    if(row[d]!==null)todo.push([true,row[d],value]);
    else {
      row[d]=value;
      // Globularity makes both faces of an arrow parallel.
      if(row[1-d]!==null)todo.push([false,row[0],row[1]]);
    }
  }
  function close() {
    while(todo.length) {
      spend();
      const [same,i,j]=todo.pop();
      const parent=same?E:P, size=same?rankE:rankP;
      let a=find(parent,i),b=find(parent,j);
      if(a===b)continue;
      if(size[a]<size[b])[a,b]=[b,a];
      size[a]+=size[b];parent[b]=a;
      if(same) {
        todo.push([false,a,b]);
        // Only parents whose argument representative just changed need
        // a new signature. Union by size bounds moves of each reference.
        spend(uses[b].length);
        for(const i of uses[b]){uses[a].push(i);dirty.push(i)}
        uses[b]=null;
      }
      else for(let d=0;d<2;d++)if(faces[b][d]!==null)schedule(a,d,faces[b][d]);
    }
  }
  function merge(i,j){todo.push([true,i,j]);close()}
  function edge(i,d,value){schedule(i,d,value);close()}
  function watch(i,args){for(const a of args)uses[eq(a)].push(i)}
  return {put,eq,merge,edge,watch,dirty};
}

export function createCommonSession(spend,graded=false) {
  demand(typeof graded==='boolean','共用候选的层号模式无效。');
  const sorts=[];
  demand(typeof spend==='function','缺少弱演算工作量计数器。');
  const nodes=[], ids=new Map(), signatures=new Map();
  const symbols=[], symbolIds=new Map(), shapes=new Map(), heads=new Map();
  const {put,eq,merge,edge,watch,dirty}=equalities(spend);
  let sealed=false, exported=null;
  function check(i) {
    demand(Number.isSafeInteger(i)&&i>=0&&i<nodes.length,'弱演算的前提项号无效。');
    return nodes[i];
  }
  function dim(i) {return check(i).dim}
  function congruent(i) {
    const {op,k,args}=nodes[i];
    spend(1+args.length);
    const key=[op,k,...args.map(eq)].join('/');
    const prev=signatures.get(key);
    if(prev===undefined)signatures.set(key,i);
    else if(eq(prev)!==eq(i)){merge(i,prev);return true}
    return false;
  }
  function match(a,b,label) {
    spend();equalDim(dim(a),dim(b));
    if(eq(a)===eq(b))return;
    // A late input equation can enable a new application of congruence.
    // Re-index only existing operations. No unformed expression is inserted.
    while(dirty.length) {
      congruent(dirty.pop());
      if(eq(a)===eq(b))return;
    }
    throw new Issue('weak',label+'所需的同余缺少推导。');
  }
  function intern(op,k,args,d=null) {
    spend(1+args.length);
    const key=JSON.stringify([op,k,...args]);
    if(ids.has(key))return ids.get(key);
    const id=nodes.length;
    if(id>=120000)limit('弱演算的共享项表过大');
    const depth=1+Math.max(0,...args.map(i=>check(i).depth));
    if(depth>512)limit('弱演算的项嵌套过深');
    if(graded) {
      if(op==='name')d=dimension(d);
      else if(op==='K')d=callDim(sorts[k],args.map(dim));
      else if(op==='M')d=productDim(k,dim(args[0]),dim(args[1]));
      else d=unaryDim(op,dim(args[0]));
    }
    nodes.push({op,k,args,depth,dim:graded?d:null});
    ids.set(key,id); put(id);
    if(op==='s'||op==='t')edge(args[0],op==='s'?0:1,id);
    if(op==='I'){edge(id,0,args[0]);edge(id,1,args[0])}
    if(op==='I'||op==='M'||op==='K'){watch(id,args);congruent(id)}
    return id;
  }
  const names=new Map();
  function name(text,d) {
    if(!names.has(text)) {
      demand(!sealed&&typeof text==='string'&&text.length>0,'名字不在输入呈示中。');
      names.set(text,intern('name',text,[],d));
    } else if(graded&&d!==undefined) {
      equalDim(dim(names.get(text)),dimension(d));
    }
    return names.get(text);
  }
  const s=a=>intern('s',null,[a]), t=a=>intern('t',null,[a]), I=a=>intern('I',null,[a]);
  function assume(a,b) {
    demand(!sealed,'不能向已核的呈示增加同余条件。');
    equalDim(dim(a),dim(b));merge(a,b);
  }
  function seal() {demand(!sealed,'输入呈示已封闭。');sealed=true}
  const products=new Map();
  function tower(x,k) {
    const S=[x],T=[x];
    for(let j=0;j<k;j++){S.push(s(S[j]));T.push(t(T[j]))}
    return [S,T];
  }
  function M(k,y,x) {
    axis(k); check(y);check(x);spend();
    if(graded)productDim(k,dim(y),dim(x));
    const key=k+':'+y+':'+x;
    if(products.has(key))return products.get(key);
    const Y=tower(y,k),X=tower(x,k);
    match(Y[0][k],X[1][k],'第 '+k+' 轴接合');
    // 1.1.19. Every lesser product below is formed: its seam reduces,
    // by globularity, to the seam just proved. Register only pure face words.
    let a=X[0][k], b=Y[1][k];
    for(let j=k-1;j>=0;j--) {
      const putLower=d=>{
        const id=intern('M',k-j,[Y[d][j],X[d][j]]);
        edge(id,0,a);edge(id,1,b);
        products.set((k-j)+':'+Y[d][j]+':'+X[d][j],id);
        return id;
      };
      const u=putLower(0), v=j?putLower(1):u;
      a=u;b=v;
    }
    return a;
  }
  function symbol(kind,k,base) {
    const key=kind+':'+k+(graded?':'+base:'');
    if(!symbolIds.has(key)) {
      if(symbols.length>=10000)limit('结构比较的指标过多');
      if(!graded)symbols.push([kind,k]);
      else {
        if(symbols.length>=LIMITS.judgments)limit('分层比较的完整准入表过大');
        const derived=['candidate','left','right'].includes(kind);
        let arity,endpoint;
        if(derived) {
          const original=k===null?null:sorts[k];
          demand(k===null||original,'低级指标尚未引入。');
          if(original)equalDim(original.dims[0],base);
          arity=original?original.arity:1;
          const d=original?original.output:unaryDim('I',base);
          endpoint=kind==='candidate'?unaryDim('s',d):d;
        } else {
          arity=shapes.get(kind+':'+k).arity;
          endpoint=base;
          demand(k<=base,'结构比较中复合的轴号超过输入层号。');
        }
        demand(endpoint>0,'结构比较的端点必须在同一正层。');
        sorts.push({arity,dims:Array(arity).fill(base),endpoint,output:unaryDim('I',endpoint)});
        symbols.push([kind,k,base]);
      }
      // A rejected declaration cannot reserve the number of a future family.
      symbolIds.set(key,symbols.length-1);
    }
    return symbolIds.get(key);
  }
  function introduce(mark,args,u,v) {
    match(s(u),s(v),'比较的同源条件');match(t(u),t(v),'比较的同靶条件');
    if(graded)equalDim(sorts[mark].endpoint,equalDim(dim(u),dim(v)));
    const id=intern('K',mark,args);
    // Application of the two boundary rules, never equality of u and v.
    edge(id,0,u);edge(id,1,v);
    return id;
  }
  function K(kind,k,args) {
    demand(sealed,'结构比较须在输入呈示核验完毕后构造。');
    axis(k);
    const key=kind+':'+k;
    if(!shapes.has(key))shapes.set(key,seed(kind,k));
    const spec=shapes.get(key);
    demand(Array.isArray(args)&&args.length===spec.arity,'实参个数与结构比较不符。');
    args=args.map(i=>{check(i);return i});
    function subst(x) {
      if(!Array.isArray(x))return args[x];
      if(x[0]==='M')return M(x[1],subst(x[2]),subst(x[3]));
      let a=subst(x[1]);
      const op=x[0]==='I'?I:x[0]==='s'?s:t;
      for(let j=0;j<(x[2]??1);j++)a=op(a);
      return a;
    }
    for(const [a,b] of spec.conditions)match(subst(a),subst(b),'比较指标的实参');
    return introduce(symbol(kind,k,dim(args[0])),args,subst(spec.u),subst(spec.v));
  }
  function boundary(z,a,b) {
    match(s(z),a,'收缩的源');match(t(z),b,'收缩的靶');
  }
  function assertHead({main:x,candidate:y,left,right}) {
    demand(sealed,'见证头部须以已核的呈示为前提。');
    match(s(y),t(x),'反向候选的源');match(t(y),s(x),'反向候选的靶');
    boundary(left,M(1,y,x),I(s(x)));boundary(right,M(1,x,y),I(t(x)));
  }
  function struct(P) {
    spend();
    demand(sealed,'结构见证须以已核的呈示为前提。');
    if(heads.has(P))return heads.get(P);
    const {op,k,args}=check(P);
    demand(op==='K'||op==='I','只对恒等提升和结构比较取指定见证。');
    // The symbol is selected over its ORIGINAL boundary context. For Ia
    // this is [a]. For a comparison this is the context of its marker.
    const parent=op==='I'?null:k;
    const A=s(P),B=t(P);
    const base=dim(args[0]);
    // For a zero-cell a the boundaries of Ia are not eligible endpoints.
    // I(t(Ia)) already has both required faces; only its two contractions
    // need comparison symbols, and their endpoints are one-dimensional.
    const Q=graded&&op==='I'&&base===0?I(B):
      introduce(symbol('candidate',parent,base),args,B,A);
    const left=introduce(symbol('left',parent,base),args,M(1,Q,P),I(A));
    const right=introduce(symbol('right',parent,base),args,M(1,P,Q),I(B));
    const h=Object.freeze({candidate:Q,left,right});
    assertHead({main:P,...h});
    heads.set(P,h);
    return h;
  }
  function exportDag(list) {
    demand(sealed&&Array.isArray(list),'缺少查询的根项列。');
    const terms=[], dims=[], ordered=[], termIds=new Map(), sids=new Map();
    function marker(i) {
      spend();
      if(sids.has(i))return sids.get(i);
      const [kind,k]=symbols[i];
      let ref=k;
      if(k!==null&&['candidate','left','right'].includes(kind))ref=marker(k);
      const j=ordered.length;
      ordered.push(graded?[kind,ref,symbols[i][2]]:[kind,ref]);sids.set(i,j);
      return j;
    }
    function visit(i) {
      spend();
      if(termIds.has(i))return termIds.get(i);
      const {op,k,args}=check(i),a=args.map(visit);
      const row=op==='name'?[op,k]:op==='M'?[op,k,...a]:op==='K'?[op,marker(k),a]:[op,a[0]];
      if(graded)dims.push(dim(i));
      const j=terms.length;
      terms.push(row);termIds.set(i,j);
      return j;
    }
    const roots=list.map(visit);
    exported=symbols.slice();
    return {roots,terms,symbols:ordered,...(graded?{dims}:{})};
  }
  function admissionSymbols() {
    demand(graded&&exported!==null,'分层比较表只能在导出见证后读取。');
    spend(1+exported.length);
    return exported.map(s=>s.slice());
  }
  function seeds() {
    demand(exported!==null,'尚未给出输出见证。');
    return graded?gradedAdmissions(exported,spend):admissionProblem(exported);
  }
  return Object.freeze({name,s,t,I,M,assume,seal,K,struct,assertHead,assertEqual:match,export:exportDag,seeds,admissionSymbols,spend,dim});
}
