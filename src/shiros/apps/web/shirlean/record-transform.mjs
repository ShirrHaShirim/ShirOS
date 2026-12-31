import {equalDim,dimensions,callDim} from './record-grades.mjs';
import {need,tuple,axis,side,generate,located} from './record-native.mjs';
import {list,idx,shape} from './corule-compile.mjs';
import {equation,unary} from './notation.mjs';
import {Issue,LIMITS} from './core.mjs';
import {basic,syntax,prefix,prepare,printBasic} from './record-language.mjs';
import {relativeContext} from './record-relative.mjs';
import {strictPlan} from './record-strict.mjs';
import {algebra} from './record-records.mjs';

export function transform(problem,spend) {
  const fields=['mode','names','assumptions','symbols','lines','goal'];
  const graded=problem?.mode==='graded';
  need(graded || problem?.mode==='bottomless','必须指定 graded 或 bottomless');
  if(graded)fields.push('dims');
  if(problem && Object.hasOwn(problem,'target'))fields.push('target');
  shape(problem,fields,'结构比较问题');
  list(problem.names,LIMITS.judgments,'名字');
  const dims=graded?dimensions(problem.dims,problem.names.length):null;
  const {target=0}=problem;
  need(Number.isSafeInteger(target) && target>=0,'目标级号应为非负整数');
  const symbols=prepare(problem.symbols,spend,graded);
  // Bind the erased local program to its exact ordered list of sorts.
  function bind(script,ds) {
    if(!script.source)return script;
    const headers=['// record-v3 '+problem.mode];
    if(graded)for(let i=0;i<ds.length;i+=100)headers.push('// dims '+ds.slice(i,i+100).join(','));
    // Native diagnostics use one-based physical lines, including comments.
    return {...script,source:headers.join('\n')+'\n'+script.source,
      origins:[...Array(headers.length+1).fill(null),...script.origins]};
  }
  const indices=symbols.map((symbol,index)=>located('admit',index,null,()=>{
    const {names,conditions,level,admit}=symbol;
    let weak;
    if(level===1) {
      const out=generate(spend), at=i=>names[i];
      prefix(names,conditions,out,at,index);
      out.at('endpoints',index,null,()=>{
        const a=printBasic(symbol.u,at), b=printBasic(symbol.v,at);
        for(const x of [a,b])out.line('prove formed('+x+')');
        for(const d of ['s','t'])out.line('prove '+equation(unary(d,a,1),unary(d,b,1)));
      });
      weak={...out.script(),trace:[],comparisons:[],records:[],grades:{records:[],comparisons:[],rows:[]}};
    } else {
      shape(admit,['lines','refs'],'低级准入推导');
      located('return',index,null,()=>tuple(admit.refs,4));
      const args=names.map(x=>x);
      const replace=t=>basic(t,i=>args[i],(d,x)=>[d,x],(k,y,x)=>['M',k,y,x]);
      const assumptions=conditions.map(eq=>eq.map(replace));
      weak=derive({names,dims:symbol.dims,assumptions,symbols,lines:admit.lines},spend,{symbol,index});
    }
    const strict=located('strict',index,null,()=>bind(strictPlan(symbol,symbols,spend,index),symbol.dims));
    const spec={level,...bind(weak,symbol.dims),strict:strict.source,strictOrigins:strict.origins};
    if(graded)spec.grades={inputs:symbol.dims,endpoint:symbol.endpoint,output:symbol.output,...weak.grades};
    return spec;
  }));
  const p={...problem,dims,symbols};
  const original=target?bind(derive({...p,validateOnly:true},spend),dims):null;
  const main=derive(p,spend,null,target);
  const locals=graded?main.actions.filter(a=>a[0]==='name').map(a=>main.grades.records[a[3]]):[];
  const converted=bind(main,graded?[...dims,...locals]:null);
  const grading=graded?{names:dims,...main.grades,symbols:indices.map(s=>s.grades),
    goal:main.grades.rows.at(-1)??null}:null;
  return {indices,sourceCheck:original?.source??null,sourceCheckOrigins:original?.origins,...converted,grading};
}

function derive({names,dims,assumptions,symbols,lines,goal,target=0,validateOnly},spend,admission,keep=0,bound) {
  const T=syntax(names,spend,dims,symbols,admission?.index), out=bound?.out??generate(spend);
  if(!bound) {
    prefix(names,list(assumptions,LIMITS.judgments,'基本呈示的同余条件'),out,T.name,admission?.index);
    if(dims)assumptions.forEach(([x,y],j)=>
      located(admission?'condition':'assumption',admission?.index,j,()=>equalDim(T.old(x).d,T.old(y).d)));
  }
  const A=bound?.A??algebra(out,spend), rows=[], trace=[];
  const actions=bound?.actions??[], old=bound?.old??relativeContext(A,out,actions);
  const operate=(d,x)=>d==='I'?A.lift(x):A.face(d,x);
  // A symbol may occur arbitrarily often in actual arguments. Only the
  // operations in the endpoint templates must have strictly lower levels.
  const values=bound?.values??new Map(), proofs=bound?.proofs??new Map();
  const lower=(i,args)=>evaluate(i,args).z;
  function evaluate(i,args) {
    spend(1+args.length);
    const key=[i,...args.map(x=>x.id)].join(':');
    if(!values.has(key)) {
      const at=t=>basic(t,j=>args[j],operate,A.mul,lower);
      const symbol=symbols[i], {u,v,level,conditions}=symbol;
      if(symbol.dims)callDim(symbol,args.map(x=>x.d));
      const eqs=conditions.map(([l,r])=>A.prove(at(l),at(r)));
      // A strict lower-level admission may itself use congruence of a
      // retained symbol. Transport its proof before checking the new pair.
      if(keep && level>1) {
        const inputs=new Map(symbol.names.map((x,j)=>[x,args[j]]));
        derive({names:symbol.names,dims:symbol.dims,symbols,lines:symbol.admit.lines},spend,
          {symbol,index:i},keep,{out,A,old,values,proofs,actions,inputs});
      }
      const a=at(u), b=at(v);
      equalDim(symbol.endpoint,equalDim(a.d,b.d));
      let z;
      if(level<=keep && args.every(x=>x.text)) {
        z=old.retain(i,args,a,b,eqs);
      } else z=A.pair(a,b);
      equalDim(symbol.output,z.d);
      values.set(key,{z,a,b});
    }
    return values.get(key);
  }
  function preserve(i,ps) {
    spend(1+ps.length);
    const key=[i,...ps.map(p=>p.id)].join(':');
    if(!proofs.has(key)) {
      const a=lower(i,ps.map(p=>p.a)), b=lower(i,ps.map(p=>p.b));
      const at=t=>basic(t,j=>ps[j],A.map,A.mapMul,preserve);
      const {u,v}=symbols[i];
      proofs.set(key,a.text?old.preserve(i,a,b,ps):A.both(a,b,at(u),at(v)));
    }
    return proofs.get(key);
  }
  function rec(x) {
    spend();
    if(x.record)return x.record;
    const args=x.args.map(rec);
    switch(x.op) {
      case 'name': x.record=bound?bound.inputs.get(x.k):A.name(x.k,x.d); break;
      case 'M': x.record=A.mul(x.k,...args); break;
      case 'K': {
        const {u,v}=symbols[x.k];
        const {z,a,b}=evaluate(x.k,args);
        need(a===rec(T.subst(u,x.args)) && b===rec(T.subst(v,x.args)),
          '先代入再计算与按记录代入的结果不同');
        x.record=z;
        break;
      }
      default: x.record=operate(x.op,args[0]);
    }
    equalDim(x.d,x.record.d);
    return x.record;
  }
  function formed(term) {
    const r=rec(term);
    if(r.text)void r.short;
    trace.push(['formed',r.id]);
    return {term};
  }
  function equality(left,right,proof) {
    equalDim(left.d,right.d);
    need(proof.a===rec(left) && proof.b===rec(right),'两端的记录与比较证据不符');
    trace.push(['eq',proof.id]);
    return {left,right,proof};
  }
  const previous=i=>rows[idx(i,rows.length,'前提行号')];
  function term(i) {
    const t=previous(i).term;
    need(t,'需要形成判断');
    return t;
  }
  function eq(i) {
    const p=previous(i);
    need(p.proof,'需要同余判断');
    return p;
  }
  function match(i,left,right) {
    const p=eq(i);
    need(p.left===left && p.right===right,'前提的表达式、位置或方向不符');
    return p.proof;
  }
  function congruence(x,y,refs) {
    need(x.op===y.op && x.k===y.k && x.op!=='name','相容性要求相同的运算符号和轴号');
    tuple(refs,x.args.length);
    const ps=refs.map((i,j)=>match(i,x.args[j],y.args[j]));
    if(x.op==='M')return A.mapMul(x.k,...ps);
    if(x.op!=='K')return A.map(x.op,ps[0]);
    return preserve(x.k,ps);
  }
  function deriveRow(row) {
    need(Array.isArray(row),'推导的每一行都须为数组');
    const [op,a,b,c,e,f]=row;
    switch(op) {
      case 'name': tuple(row,2); return formed(T.variable(a));
      case 's': case 't': case 'I':
        tuple(row,2); return formed(T.un(op,term(a)));
      case 'M': {
        tuple(row,5);
        const k=axis(a), y=term(b), x=term(c);
        match(e,T.iter('s',y,k),T.iter('t',x,k));
        return formed(T.mul(k,y,x));
      }
      case 'K': {
        tuple(row,6);
        const symbol=symbols[idx(a,symbols.length,'比较符号')];
        if(admission)need(a<admission.index && symbol.level<admission.symbol.level,
          '准入推导只能使用先前已核验且级号严格较低的指标');
        tuple(b,symbol.arity);
        tuple(c,symbol.conditions.length);
        const inputs=b.map(term), at=t=>T.subst(t,inputs);
        symbol.conditions.forEach(([l,r],j)=>match(c[j],at(l),at(r)));
        need(term(e)===at(symbol.u) && term(f)===at(symbol.v),'端点的形成根据与实际代入不符');
        return formed(T.node('K',a,inputs));
      }
      case 'base': {
        tuple(row,3);
        const x=T.old(a), y=T.old(b);
        return equality(x,y,A.prove(rec(x),rec(y)));
      }
      case 'edge': {
        tuple(row,3);
        const d=side(a), x=term(b);
        need(x.op==='K','只可对已形成的比较项引用边界方程');
        const symbol=symbols[x.k], y=T.subst(d==='s'?symbol.u:symbol.v,x.args);
        return equality(T.un(d,x),y,A.prove(A.face(d,rec(x)),rec(y)));
      }
      case 'refl': {
        tuple(row,2);
        const x=term(a);
        return equality(x,x,A.prove(rec(x),rec(x)));
      }
      case 'sym': {
        tuple(row,2);
        const p=eq(a);
        return equality(p.right,p.left,A.sym(p.proof));
      }
      case 'trans': {
        tuple(row,3);
        const p=eq(a), q=eq(b);
        need(p.right===q.left,'传递规则的中项没有逐字相同');
        return equality(p.left,q.right,A.trans(p.proof,q.proof));
      }
      case 'cong': {
        tuple(row,4);
        const x=term(a), y=term(b);
        return equality(x,y,congruence(x,y,c));
      }
      case 'glob': {
        tuple(row,3);
        const d=side(a), x=term(b);
        return equality(T.iter(d,x,2),T.un(d,T.un(d==='s'?'t':'s',x)),A.glob(d,rec(x)));
      }
      case 'unit': {
        tuple(row,3);
        const d=side(a), x=term(b);
        return equality(T.un(d,T.un('I',x)),x,A.unit(d,rec(x)));
      }
      case 'boundary': {
        tuple(row,4);
        const d=side(a), z=term(b), j=axis(c);
        need(z.op==='M' && j<=z.k,'复合项的取面次数应在 1 和轴号之间');
        const [y,x]=z.args, iter=t=>T.iter(d,t,j);
        const rhs=j===z.k ? iter(d==='s'?x:y) : T.mul(z.k-j,iter(y),iter(x));
        return equality(iter(z),rhs,A.boundary(d,z.k,rec(y),rec(x),j));
      }
      default: need(false,'不支持的推导规则','unsupported');
    }
  }
  const ok=!admission && Array.isArray(goal) && goal[0]==='ok';
  if(ok) {tuple(goal,1);tuple(lines,0);}
  for(const row of list(lines,LIMITS.instructions,'有限推导',ok?0:1)) {
    spend();
    try {
      rows.push(out.at(admission?'admit':'main',admission?.index,rows.length,()=>deriveRow(row)));
    }
    catch(e) {
      if(e instanceof Issue) e.message='第 '+rows.length+' 行（从 0 起）'+e.message;
      throw e;
    }
  }
  function finish() {
    const grades={records:A.recordDims,comparisons:A.comparisonDims,
      rows:rows.map(row=>(row.term??row.left).d)};
    return {...out.script(),records:A.records,comparisons:A.comparisons,trace,actions,grades};
  }
  if(ok)return finish();
  if(admission) {
    const {u,v,admit}=admission.symbol;
    const [i,j,s,t]=admit.refs, args=names.map(T.variable);
    const a=T.subst(u,args), b=T.subst(v,args);
    located('return',admission.index,null,()=>{
      need(term(i)===a && term(j)===b,'准入推导没有给出两个指定端点的形成');
      match(s,T.un('s',a),T.un('s',b));
      match(t,T.un('t',a),T.un('t',b));
    });
    if(bound)return;
    return finish();
  }
  const last=rows.at(-1);
  const targetTerm=t=>basic(t,T.variable,T.un,T.mul,(i,args)=>{
    const symbol=symbols[idx(i,symbols.length,'目标中的比较指标')];
    need(symbol.level<=target,'目标使用了超过所选级号的比较符号');
    tuple(args,symbol.arity);
    return T.node('K',i,args);
  });
  need(Array.isArray(goal),'缺少基本演算结论');
  if(goal[0]==='formed') {
    tuple(goal,2);
    need(last.term===targetTerm(goal[1]),'末行与要求还原的形成判断不符');
    if(!validateOnly) {
      need(rec(last.term).text,'目标没有还原为旧项');
      out.at('goal',null,null,()=>out.line('prove formed('+rec(last.term).text+')'));
    }
  } else {
    tuple(goal,3);
    need(goal[0]==='eq' && last.left===targetTerm(goal[1]) && last.right===targetTerm(goal[2]),
      '末行与要求还原的基本同余不符');
    const {a,b,ref}=last.proof;
    if(!validateOnly) {
      need(ref && a.text && b.text,'目标不是两个旧项之间的同余');
      out.at('goal',null,null,()=>out.line('prove '+equation(a.text,b.text)+' by '+ref));
    }
  }
  return finish();
}
