// SM120.22, 31. The source language is deliberately the exact expansion of
// (15) and (16). No user-supplied declaration can be inserted into a proof.
import { LIMITS } from './core.mjs';
import { run, list, uint, need, fields, bound } from './lazy-axis-data.mjs';

export const MARKED_HEIGHT_FORMAT = 'shirlean/marked-height/1';
export const MAX_TRIPLES = 24000;
export const keyOf = ([q,h,L]) => q + '/' + h + '/' + L;
export function abstractState({marks},p,h,L) {
  let b=0;
  for(const r of marks) {
    if (r>L) break;
    b=r;
  }
  return [p,b,b===0 ? 0 : Math.min(2,h-b)];
}

function sourceOf(marks,h,L,budget) {
  list(marks);
  need(marks.length>0,'至少要指定一个第一轴平方');
  need(uint(L)<=uint(h),'起始界须在零与根层号之间');
  budget.axis(h);
  bound(h<=LIMITS.axis,'起始层号超出当前原始语法所支持的取面次数');
  const lines=['let a = cell()'];
  const lift = n => n ? 'identity(a, '+n+')' : 'a';
  let last = 0;
  for(const r of marks) {
    need(uint(r,1)>last,'平方的层号须严格递增');
    budget.axis(r);
    bound(r<=LIMITS.axis,'平方层号超出当前原始语法所支持的提升次数');
    budget.spend();
    const e=lift(r);
    lines.push('assume compose('+e+', '+e+', axis=1) == '+e);
    last=r;
  }
  lines.push('let z = cell()');
  for (let i=1;i<=h-L;i++) {
    budget.spend();
    lines.push('assume source(z, '+i+') == target(z, '+i+')');
  }
  lines.push('assume '+(h===L ? 'z' : 'source(z, '+(h-L)+')')+' == '+lift(L));
  return lines.join('\n')+'\n';
}

export function markedHeightSource(marks,h,L) {
  const result=run({maxAxis:256},[marks,h,L],(budget,B,H,A)=>sourceOf(B,H,A,budget));
  return typeof result==='string' ? result : '';
}

export function inspectQuestion(q,budget) {
  fields(q,['source','marks','h','L','states']);
  const expected=sourceOf(q.marks,q.h,q.L,budget);
  need(q.source===expected,'输入原文必须恰为给定平方与参数条件的规范展开');
  const marks=new Set(q.marks);
  list(q.states);
  need(q.states.length>0,'缺少根状态');
  bound(q.states.length<=128,'状态过多');
  const edges=[];
  let rowCount=0;
  for (const rows of q.states) {
    list(rows);
    bound((rowCount+=rows.length)<=2048,'可选行过多');
    const targets=new Set();
    for (const row of rows) {
      budget.spend();
      fields(row,['same','sides']);
      need(typeof row.same==='boolean','共用候选须用布尔值指定');
      list(row.sides);
      need(row.sides.length===1 || row.sides.length===2,'每行须有一侧或两侧');
      need(row.sides.length===2 || !row.same,'单侧没有共用候选约定，请用 same=false');
      let previous='';
      for (const side of row.sides) {
        fields(side,['dir','r','next']);
        need((side.dir==='L'||side.dir==='R') && previous<side.dir,'两侧按 L、R 排列且不可重复');
        previous=side.dir;
        need(marks.has(uint(side.r,1)),'该基准层没有给定的第一轴平方');
        list(side.next,6);
        for (const target of side.next) {
          need(uint(target)<q.states.length,'后继状态超出范围');
          targets.add(target);
        }
      }
    }
    edges.push(targets);
  }
  const seen=new Set([0]);
  for (const q0 of seen) for(const next of edges[q0]) seen.add(next);
  need(seen.size===q.states.length,'有状态未被任何可达行引用');
  return abstractState(q,0,q.h,q.L);
}
