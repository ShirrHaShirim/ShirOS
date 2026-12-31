// Reconstruct ground proofs from the original document. Only replayed
// judgments enter the weak calculus. This module does not import search.
import {Issue,limit} from './core.mjs';
import {parse} from './syntax.mjs';
import {replay} from './elaborate.mjs';
import {commonTerm,parseCommonCandidateSource} from './common-candidate-source.mjs';
import {replayGradedGround} from './common-graded-ground.mjs';

// This pass checks dimensions and scope, not equality. All equalities and
// joining conditions are proved again in the original declaration order.
function gradeInput(doc) {
  const dims=new Map(),scope=new Map(),lines=[];
  const need=(ok,msg,at)=>{if(!ok)throw new Issue('presentation',msg,at);};
  function declare(name,d,row,alias=false) {
    need(!scope.has(name),'名字或别名「'+name+'」已经声明',row);
    scope.set(name,d);
    if(!alias)dims.set(name,d);
  }
  function lookup(name,at) {
    need(scope.has(name),'此前未声明名字或别名「'+name+'」',at);
    return scope.get(name);
  }
  function up(d,n,at) {
    if(!Number.isSafeInteger(d+n))limit('所得层号超过安全整数范围',at);
    return d+n;
  }
  function dim(t,at) {
    if(t.kind==='name')return lookup(t.name,at);
    if(t.kind==='M') {
      const y=dim(t.y,at),x=dim(t.x,at);
      need(y===x,'复合的两个输入须在同一层，实际层号为 '+y+' 和 '+x,at);
      // Axis zero abbreviates the earlier input after an equality proof.
      if(t.k>x)throw new Issue('unformed','第 '+t.k+' 轴复合超出输入层号 '+x,at);
      return x;
    }
    const d=dim(t.arg,at);
    if(t.kind==='I')return up(d,t.count,at);
    if(t.count>d)throw new Issue('unformed','第 '+d+' 层的项不能连续取 '+t.count+' 次面',at);
    return d-t.count;
  }
  for(const row of doc.ground) {
    let text=row.text;
    if(row.kind==='cell') {
      for(const key of row.names)declare(key,row.dim,row);
      text='let '+row.names.join(', ')+' = '+(row.names.length===1?'cell()':'cells()');
    } else if(row.kind==='let') {
      declare(row.name,dim(row.a,row),row,true);
    } else if(row.kind==='assume') {
      need(dim(row.a,row)===dim(row.b,row),'同余条件的两端须在同一层',row);
    } else {
      const d=dim(row.s,row);
      need(d===dim(row.t,row),'箭胞的源和靶须在同一层',row);
      declare(row.name,up(d,1,row),row);
      // At dimension zero there are no face obligations to check before
      // declaring a bridge. At all higher dimensions keep both obligations.
      if(row.kind==='bridge' && d===0)
        text='let '+row.name+' = arrow('+commonTerm(row.s)+', '+commonTerm(row.t)+')';
    }
    lines.push(text);
  }
  const d=lookup(doc.refs.x,doc.header);
  need(d>0,'根主胞须在正层',doc.header);
  for(const k of doc.header.keys.slice(1,3))
    need(lookup(doc.refs[k],doc.header)===d,'首行的主胞和两个反向候选须在同一正层',doc.header);
  if(doc.lazy)return {dims,lines};
  for(const [i,tree] of doc.trees.entries()) {
    for(const [,t] of tree.params)dim(t,tree);
    const actual=tree.nodes.map(v=>{
      const main=dim(v.main,v);
      if(v.candidate)need(dim(v.candidate,v)===main,'反向胞与本状态主胞须在同一层',v);
      return main;
    });
    const key=doc.header.keys[i+3];
    const expected=key==='base'||key==='other'?d:up(d,1,tree.nodes[0]);
    need(actual[0]===expected,'见证「'+tree.name+'」的根主胞应在第 '+expected+' 层，实际在第 '+actual[0]+' 层',tree.nodes[0]);
    for(const [j,v] of tree.nodes.entries())if(v.left!==null) {
      const next=up(actual[j],1,v);
      for(const side of ['left','right']) {
        const k=v[side];
        need(actual[k]===next,'状态「'+v.name+'」的'+(side==='left'?'左':'右')+
          '后继「'+tree.nodes[k].name+'」应在第 '+next+' 层，实际在第 '+actual[k]+' 层',v);
      }
    }
  }
  return {dims,lines};
}

export function commonGroundProgram(parsed) {return groundProgram(parsed,false);}
export function prepareLazyProgram(parsed) {return groundProgram(parsed,true);}

function groundProgram(parsed,lazy) {
  const doc=parseCommonCandidateSource(parsed.source);
  if((doc.lazy===true)!==lazy)throw new Issue('presentation','原文与所用的见证模式不合',doc.header);
  const {refs,header,trees,operation}=doc;
  const lines=[],locations=[];
  let size=0;
  function add(text,at) {
    size+=text.length+(lines.length>0?1:0);
    if(size>65536 || lines.length>=1000)
      throw new Issue('limit','展开后的基本演算核验超出源码上限，本项未作数学判定。',at);
    lines.push(text);locations.push(at);
  }
  const grades=doc.graded?gradeInput(doc):null;
  if(grades) {
    const degrees=Array.from(grades.dims.values());
    for(let i=0;i<degrees.length;i+=100)
      add('// common graded dims '+degrees.slice(i,i+100).join(','),header);
  }
  for(const [i,row] of doc.ground.entries())add(grades?grades.lines[i]:row.text,row);
  if(!lazy)for(const tree of trees)for(const [,value] of tree.params)add('check '+commonTerm(value),tree);
  const {x,y}=refs,third=refs.z??refs.u;
  const s=a=>'source('+a+')',t=a=>'target('+a+')',I=a=>'identity('+a+')';
  const M=(b,a)=>'compose('+b+', '+a+')';
  function edge(a,b,c,at) {
    add('prove '+s(a)+' == '+b,at);
    add('prove '+t(a)+' == '+c,at);
  }
  edge(y,t(x),s(x),header);
  edge(third,t(x),s(x),header);
  if(lazy)return {doc,source:lines.join('\n'),locations,...(grades?{dims:grades.dims}:{})};
  const root=i=>commonTerm(trees[i].nodes[0].main);
  if(operation==='transport')edge(root(1),third,y,trees[1].nodes[0]);
  else if(operation!=='compare') {
    edge(root(0),M(y,x),I(s(x)),trees[0].nodes[0]);
    edge(root(1),M(x,third),I(t(x)),trees[1].nodes[0]);
  }
  for(const tree of trees)for(const v of tree.nodes) {
    const a=commonTerm(v.main);
    // Even a bare main, an unused reverse, or a closing edge is checked.
    add('check '+a,v);
    if(!v.candidate)continue;
    const b=commonTerm(v.candidate);
    edge(b,t(a),s(a),v);
    if(v.left!==null) {
      edge(commonTerm(tree.nodes[v.left].main),M(b,a),I(s(a)),v);
      edge(commonTerm(tree.nodes[v.right].main),M(a,b),I(t(a)),v);
    }
  }
  return {doc,source:lines.join('\n'),locations,...(grades?{dims:grades.dims}:{})};
}

export function commonGroundSuccess(program,result) {
  if(result.ok)return;
  const e=result.issue;
  const pos=program.locations[e?.line-1]??program.doc.header;
  throw new Issue(e?.code??'presentation',e?.message??'输入见证未通过基本演算检查',pos);
}

function checkDepth(tree,depth,graded) {
  if(depth<=0)return;
  const seen=new Set([0]),queue=[[0,0]];
  // Breadth first visits each state at its shortest occurrence. That
  // occurrence has the largest remaining obligation in the finite cut.
  for(let j=0;j<queue.length;j++) {
    const [index,level]=queue[j],v=tree.nodes[index];
    if(level===depth)continue;
    if(v.left===null) {
      const given=v.candidate?'主胞和反向胞':'主胞';
      const message=graded?
        '见证「'+tree.name+'」在深度 '+level+' 处只有'+given+'，这次读取要求该见证达到深度 '+depth:
        '见证「'+tree.name+'」在第 '+level+' 层只有'+given+'，给定的读取需要该见证到第 '+depth+' 层';
      throw new Issue('insufficient',message,v);
    }
    for(const i of [v.left,v.right])if(!seen.has(i)) {
      seen.add(i);queue.push([i,level+1]);
    }
  }
}
function reverse(tree,i) {
  const node=tree.nodes[i];
  if(!node.candidate)throw new Issue('insufficient',
    '此处还需「'+tree.name+'」中 '+node.name+' 的反向胞，可写 reverse(主胞, 反向胞)',node);
}
function depths(doc) {
  const [a,b]=doc.trees,{operation:op,n}=doc;
  if(op==='compare'||op==='transport') {
    checkDepth(a,Math.max(1,n+1),doc.graded);
    if(op==='compare') {
      checkDepth(b,n+1,doc.graded);
      if(n===0)reverse(a,a.nodes[0].right);
    } else checkDepth(b,n,doc.graded);
  } else {
    checkDepth(a,n,doc.graded);checkDepth(b,n,doc.graded);
    if(op==='keepLeft'&&n===0)reverse(b,0);
    if(op==='keepRight'&&n===0)reverse(a,0);
  }
}

// Called by the lazy verifier only after replay of the ordered ground proof.
export function materializeLazyProgram(program,session) {
  if(!program.doc.lazy)throw new Issue('presentation','此处需要完整见证的输入',program.doc.header);
  return materialize(program,session);
}
function materialize(program,session) {
  const {doc,source}=program;
  const names=new Map();
  function declare(name) {
    if(!doc.graded)return session.name(name);
    const d=program.dims.get(name),id=session.name(name,d);
    if(session.dim(id)!==d)throw new Issue('presentation','分层会话的名字层号与原声明不合',doc.header);
    return id;
  }
  function term(t) {
    if(t.kind==='name') {
      if(!names.has(t.name))throw new Issue('presentation','未声明的名字「'+t.name+'」',doc.header);
      return names.get(t.name);
    }
    if(t.kind==='M') {
      const y=term(t.y),x=term(t.x);
      let a=y,b=x;
      for(let i=0;i<t.k;i++) {a=session.s(a);b=session.t(b);}
      // The old checker proved exactly this guard in the original prefix.
      session.assume(a,b);
      return t.k===0?x:session.M(t.k,y,x);
    }
    if(!['s','t','I'].includes(t.kind))throw new Issue('syntax','基本项中含有未展开的运算',doc.header);
    let a=term(t.arg);
    for(let i=0;i<t.count;i++)a=session[t.kind](a);
    return a;
  }
  for(const row of parse(source)) {
    if(row.kind==='cell')for(const x of row.names)names.set(x,declare(x));
    else if(row.kind==='arrow'||row.kind==='bridge') {
      const a=term(row.s),b=term(row.t),x=declare(row.name);
      names.set(row.name,x);
      session.assume(session.s(x),a);session.assume(session.t(x),b);
    } else if(row.kind==='let')names.set(row.name,term(row.a));
    else if(row.kind==='assume')session.assume(term(row.a),term(row.b));
    else if(row.kind==='prove' && row.goal.op==='equal')session.assume(term(row.goal.a),term(row.goal.b));
    else if(row.kind==='check')term(row.a);
    else throw new Issue('syntax','输入核验中出现其他判断',doc.header);
  }
  if(doc.lazy)return names;
  const {operation,n,addresses,header}=doc;
  const request={operation,n,addresses,...(doc.graded?{graded:true}:{})};
  for(const k of header.keys.slice(0,3))request[k]=names.get(doc.refs[k]);
  for(const [i,tree] of doc.trees.entries()) {
    const nodes=tree.nodes.map(v=>({main:term(v.main),
      candidate:v.candidate?term(v.candidate):null,left:null,right:null}));
    for(const [j,v] of tree.nodes.entries())if(v.left!==null) {
      nodes[j].left=nodes[v.left];nodes[j].right=nodes[v.right];
    }
    const key=header.keys[i+3],root=nodes[0];
    if(key==='base'||key==='other') {
      if(root.main!==request.x || (root.candidate!==null &&
          root.candidate!==(key==='base'?request.y:request.u)))
        throw new Issue('presentation','见证「'+tree.name+'」的根主胞和候选需在展开别名后逐字对应首行',tree.nodes[0]);
    }
    request[key]=root;
  }
  return request;
}

export function replayCommonCandidateInput(parsed,session,inputCertificate) {
  const program=commonGroundProgram(parsed);
  if(program.doc.graded) {
    try {
      replayGradedGround(program.source,inputCertificate,program.dims,session.spend);
    } catch(e) {
      if(!(e instanceof Issue))throw e;
      throw new Issue(e.code,e.message,program.locations[e.line-1]??program.doc.header);
    }
  } else {
    const result=replay(program.source,inputCertificate);
    commonGroundSuccess(program,result);
  }
  const request=materialize(program,session);
  depths(program.doc);
  return request;
}
