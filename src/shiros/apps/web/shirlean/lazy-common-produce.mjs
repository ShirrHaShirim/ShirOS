// Apply previously verified rules in the sealed weak session. The exact
// incoming main and the formal substitution are independent pieces of data.
import {Issue} from './core.mjs';
import {assertInputPair} from './lazy-common-input.mjs';

function actualTerm(session, env, t) {
  session.spend();
  if (t.kind === 'name') {
    if (!env.has(t.name)) throw new Issue('corule','实际代换缺少参数「'+t.name+'」');
    return env.get(t.name);
  }
  if (t.kind === 'M') {
    const y = actualTerm(session,env,t.y), x = actualTerm(session,env,t.x);
    if (t.k !== 0) return session.M(t.k,y,x);
    session.assertEqual(y,x,'零轴复合的两个输入');
    return x;
  }
  if (!['s','t','I'].includes(t.kind)) throw new Issue('corule','规则实参含有未知运算');
  let value = actualTerm(session,env,t.arg);
  for (let i=0;i<t.count;i++) value=session[t.kind](value);
  return value;
}

function ruleSource(session, lazy, index, atom, supply) {
  // A call checks its requirements and its interface now. Both child calls
  // are prepared when the parent is forced, without computing their heads.
  function call(address,main,name,args) {
    const rule = atom.rules.get(name);
    if (!rule || rule.params.length !== args.length)
      throw new Issue('corule','调用「'+name+'」时没有相应的规则或实参个数不符');
    session.spend(1+args.length);
    const env = new Map(rule.params.map((p,i)=>[p,args[i]]));
    const value = t => actualTerm(session,env,t);
    for (const [a,b] of rule.requires)
      session.assertEqual(value(a),value(b),'规则「'+name+'」的实参条件');
    session.assertEqual(value(rule.main),main,'规则「'+name+'」的主胞与所给输入');
    return supply(main,()=>{
      const [L,R] = rule.sides;
      const candidate = value(L.candidate);
      if (candidate !== value(R.candidate))
        throw new Issue('corule','实际代入后两侧没有共用同一候选项');
      const child = (side,slot) =>
        call(address+side,value(slot.term),slot.call.rule,slot.call.args.map(value));
      const left = child('L',L.slots[0]), right = child('R',R.slots[0]);
      lazy.note(index,address,'corule',name,args,main,candidate,left.main,right.main);
      return {candidate,left,right};
    });
  }
  return call('',atom.root,atom.entry.rule,atom.entry.args);
}

export function prepareProducerInputs(session,request,algebra) {
  const {supply,specified,head,flip,first} = algebra;
  const {lazy,operation} = request;
  if (lazy.inputs.length !== 2) throw new Issue('insufficient','需要两份完整的输入见证');

  function atomSource(index,a) {
    if (a.kind === 'corule') return ruleSource(session,lazy,index,a,supply);
    if (a.kind === 'node') {
      const left = atomSource(index,a.left), right = atomSource(index,a.right);
      return supply(a.main,()=>({candidate:a.candidate,left,right}));
    }
    if (a.kind === 'identity') return specified(session.I(a.args[0]));
    return specified(session.K(a.kind,1,a.args));
  }

  // Every occurrence of a side variable refers to its actual witness state.
  // The producer call surrounding this expression is delayed by one letter.
  function expression(e,side,v) {
    session.spend();
    if (e.kind === side) return v;
    if (e.kind === 'flip') return flip(expression(e.arg,side,v));
    if (e.kind === 'compose') return first(expression(e.y,side,v),expression(e.x,side,v));
    throw new Issue('presentation','见证变换引用了另一侧的收缩');
  }
  function apply(index,address,name,v) {
    return supply(v.main,()=>{
      const rule = name === null ? null : lazy.producers.get(name);
      if (name !== null && !rule) throw new Issue('presentation','缺少见证变换「'+name+'」');
      const {candidate,children} = head(v);
      function next(i,letter,side) {
        const edge = rule?.[side];
        const w = edge ? expression(edge.expr,side,children[i]) : children[i];
        return apply(index,address+letter,edge ? edge.name : null,w);
      }
      const left = next(0,'L','left'), right = next(1,'R','right');
      lazy.note(index,address,'input',name,[v.main],v.main,candidate,left.main,right.main);
      return {candidate,left,right};
    });
  }

  // Force both roots even for a main-only depth-zero query. Internal checks
  // of corule and node heads are performed by the same sealed-session reader.
  const roots = lazy.inputs.map(({atom,producer},i)=>{
    try {
      return head(apply(i,'',producer,atomSource(i,atom)));
    } catch (e) {
      if (e instanceof Issue && e.line == null)
        throw new Issue(e.code,e.message,lazy.inputs[i]);
      throw e;
    }
  });
  const pair = roots.map(({main,candidate,children:[l,r]})=>
    ({main,candidate,left:l.main,right:r.main}));
  assertInputPair(session,request,pair[0],pair[1]);
  const [a,b] = roots;
  if (operation === 'compare') return {base:a,other:b};
  if (operation === 'transport') return {base:a,S:b};
  return {L:a,R:b};
}
