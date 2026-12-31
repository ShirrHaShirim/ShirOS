// Verification of a complete input, independent of finite address requests.
// A corule is proved once for arbitrary substitutions satisfying its own
// premises. No local equation is ever added to the root presentation here.
import {Issue,LIMITS,limit} from './core.mjs';
import {parse} from './syntax.mjs';
import {replay} from './elaborate.mjs';
import {shape,sameJSON,compile} from './corule-compile.mjs';
import {verifyCoRules} from './corule.mjs';
import {prepareLazyProgram,commonGroundSuccess,materializeLazyProgram} from './common-candidate-input.mjs';
import {replayGradedGround} from './common-graded-ground.mjs';

function need(ok,msg,at) { if(!ok)throw new Issue('presentation',msg,at); }
export function unwrapRule(atom,result) {
  if(!result.ok) {
    const e=result.issue;
    const n=atom.q.rules.findIndex(r=>e.message.startsWith('规则 '+r.name+' '));
    throw new Issue(e.code,e.message,{line:atom.ruleLines[n]??atom.line,column:1});
  }
  need(!result.conditional,'完整输入不能附加未证的全称条件。',atom);
  return result;
}

function rulesOf(doc,session) {
  const rules=new Map();
  if(doc.producers.length>LIMITS.states)limit('带参见证变换的规则过多',doc.header);
  for(const r of doc.producers) {
    need(!rules.has(r.name),'带参见证变换的规则重名。',r);
    rules.set(r.name,r);
  }
  const seen=new Set(doc.trees.map(t=>t.producer).filter(p=>p!==null));
  for(const name of seen) {
    const r=rules.get(name);
    need(r,'没有定义指定的见证变换规则。',doc.header);
    for(const side of ['left','right']) {
      const edge=r[side];
      need(rules.has(edge.name),'后继所需的见证变换规则没有定义。',edge);
      seen.add(edge.name);
      function arrow(e) {
        session.spend();
        if(e.kind==='flip') {
          const [s,t]=arrow(e.arg);
          return [t,s];
        }
        if(e.kind==='compose') {
          const [s,t]=arrow(e.x), [p,q]=arrow(e.y);
          need(t===p,'见证复合的两个形式端点不相接。',edge);
          return [s,q];
        }
        need(e.kind===side&&e.param===r.param,'只能取本侧的收缩见证。',edge);
        return [0,1];
      }
      const [s,t]=arrow(edge.expr);
      need(s===0&&t===1,'变换后的收缩必须从原源指向原靶。',edge);
    }
  }
  need(rules.size===seen.size,'程序中含有未调用的生产规则。',doc.header);
  return rules;
}

// This is a trace of genuinely forced heads, not the proof of guardedness.
// Root order, address order and the export order do not depend on traversal.
function trace(session) {
  const rows=new Map();
  function note(input,address,stage,rule,params,main,candidate,left,right) {
    session.spend(1+address.length+params.length);
    const key=input+'/'+address+'!'+stage;
    const row={input,address,stage,rule,params:[...params],main,candidate,left,right};
    if(rows.has(key))need(sameJSON(rows.get(key),row),'同一输入地址出现了不同的读数。');
    else {
      if(rows.size>=120000)limit('读取的见证头部过多');
      rows.set(key,row);
    }
  }
  function bindings() {
    const ordered=[...rows.keys()].sort().map(k=>rows.get(k));
    const flat=[];
    for(const r of ordered)flat.push(...r.params,r.main,r.candidate,r.left,r.right);
    const dag=session.export(flat);
    let j=0;
    const one=()=>dag.roots[j++];
    const table=ordered.map(r=>({...r,params:r.params.map(one),
      main:one(),candidate:one(),left:one(),right:one()}));
    return {rows:table,dag};
  }
  return {note,bindings};
}

export function replayLazyCommonInput(parsed,session,certificate) {
  const p=prepareLazyProgram(parsed);
  const {doc}=p;
  need(doc.lazy===true&&doc.trees.length===2,'请按首行给出两份完整输入。',doc.header);
  shape(certificate,['ground','rules'],'完整输入的证书');
  const {ground,rules}=certificate;
  need(Array.isArray(rules)&&rules.length===2,'完整输入的规则证书数量不符。',doc.header);
  if(doc.graded) {
    try {replayGradedGround(p.source,ground,p.dims,session.spend);}
    catch(e) {
      if(!(e instanceof Issue))throw e;
      throw new Issue(e.code,e.message,p.locations[e.line-1]??doc.header);
    }
  } else {
    const r=replay(p.source,ground);
    commonGroundSuccess(p,r);
    need(!r.stats.separated&&sameJSON(ground,r.certificate),'输入的基本证明不符。',doc.header);
  }
  const names=materializeLazyProgram(p,session);
  const producers=rulesOf(doc,session);
  function get(n,at) {
    need(names.has(n),'输入见证使用了未声明的名字「'+n+'」。',at);
    return names.get(n);
  }
  function atomOf(a,at,i) {
    if(a.kind==='corule') {
      need(!doc.graded,'无底 corule 缺少分层参数资料。',at);
      const q=a.q;
      need(q.source===doc.ground.map(g=>g.text).join('\n')&&q.laws.length===0&&
        q.rules.every(r=>r.uses.length===0),'规则必须使用原呈示且不能附加全称律。',at);
      for(const state of q.spectrum)
        need(state.same&&state.sides.length===2&&state.sides.every((s,j)=>
          s.dir===['L','R'][j]&&s.k===1&&s.next.length===1),
          '只接收共用候选、依次给出左和右两个第一轴后继的规则。',at);
      const r=unwrapRule(a,verifyCoRules(q,rules[i]));
      session.spend(1+r.goals+r.steps);
      const {rules:table,rootTerm,entry}=compile(q,session.spend);
      function read(t) {
        session.spend();
        if(t.kind==='name')return get(t.name,at);
        if(t.kind==='M') {
          const y=read(t.y),x=read(t.x);
          if(t.k!==0)return session.M(t.k,y,x);
          session.assertEqual(y,x,'零轴缩写');return x;
        }
        need(['s','t','I'].includes(t.kind),'参数中使用了未核验的运算。',at);
        let u=read(t.arg);
        for(let j=0;j<t.count;j++)u=session[t.kind](u);
        return u;
      }
      const prefix=[...parse('check '+rootTerm)];
      need(prefix.length===1&&prefix[0].kind==='check','完整输入的根不是一个项。',at);
      return {kind:a.kind,root:read(prefix[0].a),rules:table,
        entry:{rule:entry.rule,args:entry.args.map(read)}};
    }
    need(rules[i]===null,'指定见证不能附带另一份共归纳规则证书。',at);
    if(a.kind==='node')return {kind:'node',main:get(a.main,at),candidate:get(a.candidate,at),
      left:atomOf(a.left,at,i),right:atomOf(a.right,at,i)};
    need(['identity','omegaK','omegaH','omegaJ'].includes(a.kind)&&
      a.args.length===(a.kind==='identity'?1:3),'指定见证的种类或参数数目不符。',at);
    const args=a.args.map(n=>get(n,at));
    if(doc.graded) {
      const d=session.dim(args[0]);
      if(a.kind!=='identity'&&(!d||args.some(n=>session.dim(n)!==d)))
        throw new Issue('unformed','比较的三个实际参数必须在同一正层。',at);
      if(!Number.isSafeInteger(d+1))limit('指定见证超出层号上限',at);
    }
    return {kind:a.kind,args};
  }
  const inputs=doc.trees.map((w,i)=>({name:w.name,producer:w.producer,atom:atomOf(w.atom,w,i),
    line:w.line,column:w.column}));
  const {operation,n,addresses,header}=doc;
  const request={operation,n,addresses,...(doc.graded?{graded:true}:{}),
    lazy:{inputs,producers,...trace(session)}};
  for(const k of header.keys.slice(0,3))request[k]=get(doc.refs[k],header);
  return request;
}

export function assertInputPair(session,request,first,second) {
  const {x,y,z,u,operation,lazy}=request;
  function verify(h,i,body) {
    try {
      session.assertHead(h);
      const edge=(s,t)=>{
        session.assertEqual(session.s(h.main),s,'输入主胞的源');
        session.assertEqual(session.t(h.main),t,'输入主胞的靶');
      };
      const original=b=>need(h.main===x&&h.candidate===b,'原见证的主胞和根候选须与首行逐字相合。');
      body(edge,original);
    } catch(e) {
      if(!(e instanceof Issue))throw e;
      throw new Issue(e.code,e.message,lazy.inputs[i]);
    }
  }
  const swapped=operation==='compare'||operation==='transport';
  verify(first,0,(edge,original)=>{
    if(swapped)original(y);
    else edge(session.M(1,y,x),session.I(session.s(x)));
  });
  verify(second,1,(edge,original)=>{
    if(operation==='compare')original(u);
    else if(operation==='transport')edge(u,y);
    else edge(session.M(1,x,z),session.I(session.t(x)));
  });
}
