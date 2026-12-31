// Canonical order from an ordered forest. No producer, path strings for
// descendants, or expanded strict expressions are needed during replay.
import {LIMITS,limit} from './core.mjs';
import {copyJSON,need,safety,axis} from './record-native.mjs';
import {sameJSON} from './corule-compile.mjs';
import {seed,projection} from './common-admissions.mjs';
import {replayElimination} from './record-replay.mjs';

const format='shirlean/common-candidate/lazy-graded-admission/1';
const tags=['candidate','left','right'];
const check=(p,msg)=>need(p,msg,'certificate');
function successor(d) {
  if(!Number.isSafeInteger(d+1))limit('准入所需的层号或级号超出安全整数范围');
  return d+1;
}

// A virtual root for Ia has no marker of its own. Only this root can
// have height one. Each real node inherits the complete original context
// by reference, even when a second root has the same list of dimensions.
function forest(rows,spend) {
  check(Array.isArray(rows),'缺少原指标表。');
  if(rows.length>LIMITS.judgments)limit('分层比较的指标过多');
  const roots=new Map(), nodes=[];
  for(const row of rows) {
    check(Array.isArray(row)&&row.length===3,'分层指标的字段不全。');
    const [kind,k,base]=row, slot=tags.indexOf(kind);
    check(Number.isSafeInteger(base)&&base>=0&&!Object.is(base,-0),'原指标层号无效。');
    let node;
    if(slot===-1) {
      axis(k);
      check(k<=base,'初始比较的轴号越底。');
      const key=base+'/'+kind+'/'+k+'/';
      check(!roots.has(key),'同一初始指标出现多次。');
      const spec=seed(kind,k);
      const ctx={...spec,dims:Array(spec.arity).fill(base)};
      node={kind,k,base,slot,ctx,length:key.length,output:successor(base),level:1,children:[]};
      roots.set(key,node);
    } else {
      let parent;
      if(k===null) {
        const key=base+'/identity/';
        if(!roots.has(key))roots.set(key,{base,ctx:{arity:1,dims:[base],conditions:[]},
          length:key.length,output:successor(base),level:0,index:null,children:[]});
        parent=roots.get(key);
      } else {
        check(Number.isSafeInteger(k)&&k>=0&&k<nodes.length&&nodes[k].base===base,
          '后继须复用同一原表中的在先父指标。');
        parent=nodes[k];
      }
      check(!parent.children[slot],'同一父项的分支重复。');
      const h=parent.output;
      if(h===1)check(k===null&&base===0&&slot!==0,'一层恒等提升只使用左右收缩。');
      const output=slot===0?h:successor(h);
      const level=slot===0||h===1?successor(parent.level):successor(successor(parent.level));
      node={kind,base,slot,ctx:parent.ctx,parent,length:parent.length+1,output,level,children:[]};
      parent.children[slot]=node;
    }
    spend(1+node.length);
    nodes.push(node);
  }
  const stack=[...roots.keys()].sort().reverse().map(key=>roots.get(key));
  const order=[];
  while(stack.length) {
    const node=stack.pop();
    if(node.level>0) {
      node.index=order.length;
      order.push(node);
    }
    if(!node.children.length)continue;
    for(let i=2;i>=(node.output===1?1:0);i--) {
      check(node.children[i],'同一父项的反向候选或左右收缩不全。');
      stack.push(node.children[i]);
    }
  }
  return order;
}

const blank=symbols=>({mode:'graded',names:[],dims:[],assumptions:[],symbols,lines:[],goal:['ok']});
function local(h) {
  // Projection templates use a single strict argument a of dimension h-1.
  // The weak judgments instead start with arbitrary P, then P and Q.
  const spec=tag=>({...projection(tag),dims:[h-1]});
  const both=blank([spec('left'),spec('right')]);
  if(h===1)return [both];
  const p='P',q='Q',s=x=>['s',x],t=x=>['t',x],I=x=>['I',x];
  const first={...blank([spec('candidate')]),names:[p],dims:[h],
    lines:[['name',p],['glob','s',0],['glob','t',0]],goal:['eq',t(t(p)),t(s(p))]};
  const lines=[];
  for(const [y,x,b] of [[q,p,s(p)],[p,q,t(p)]]) {
    const u=['M',1,y,x],v=I(b);
    lines.push(['base',s(u),s(v)],['base',t(u),t(v)]);
  }
  return [first,{...both,names:[p,q],dims:[h,h],assumptions:[[s(q),t(p)],[t(q),s(p)]],
    lines,goal:['eq',...lines[3].slice(1)]}];
}

function reconstruct(order) {
  const initial=[],problems=[blank(initial)],starts=new Map();
  const heights=new Set(order.filter(r=>r.parent).map(r=>r.parent.output));
  for(const h of [...heights].sort((a,b)=>a-b)) {
    starts.set(h,problems.length);
    problems.push(...local(h));
  }
  const admissions=[],symbols=[],trace=[];
  for(const node of order) {
    const {index:i,kind,base,level,slot,ctx,output,parent}=node;
    let block=0,position=initial.length,k=node.k,reverse=null;
    if(!parent)initial.push(ctx);
    else {
      k=parent.index;
      const h=parent.output;
      block=starts.get(h);
      position=slot===0?0:slot-1;
      if(slot!==0&&h!==1) {
        // For contractions the actual Q is the sibling checked in this
        // same context, never a reverse in another copy of its layer.
        const q=parent.children[0];
        check(q.index<i&&q.ctx===ctx&&q.output===h,'同一父项的候选缺少在先准入依据。');
        reverse=q.index;
        block++;
      }
    }
    admissions.push({kind,k,base,level});
    symbols.push({inputs:ctx.dims.slice(),endpoint:output-1,output});
    trace.push([i,block,position,parent?k:null,reverse,ctx.dims.map((_,j)=>j)]);
  }
  return {admissions,grading:{symbols},trace,problems};
}

export function replayLazyAdmissions(session,certificate) {
  return safety(()=>{
    const c=copyJSON(certificate),{blocks,...given}=c??{};
    const {problems,...expected}=reconstruct(forest(session.admissionSymbols(),session.spend));
    check(sameJSON(given,{format,...expected}),'指标、层号、原参数代换或局部证明索引不符。');
    check(Array.isArray(blocks)&&blocks.length===problems.length,'分层准入的局部证明块数不符。');
    for(let j=0;j<problems.length;j++) {
      session.spend(1+JSON.stringify(blocks[j]).length);
      const result=replayElimination(problems[j],blocks[j]);
      if(!result.ok)return result;
    }
    return {ok:true,status:'proved',certificate:c};
  });
}
