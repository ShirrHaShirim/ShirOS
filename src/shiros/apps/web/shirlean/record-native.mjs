// Shared validation, resource accounting and script construction. No search.
import {copyJSON as copy, demand, shape} from './corule-compile.mjs';
import {LIMITS,limit,Issue} from './core.mjs';
import {elaborate} from './elaborate.mjs';
export const need = (ok, why, code='invalid') => demand(ok,why,code);
export function copyJSON(input,max) {
  try { return copy(input,max); }
  catch(e) {
    if (e instanceof Issue && e.code==='limit')limit('有限记录超出 JSON 大小、项数或深度限制');
    throw e;
  }
}
export function budget(options) {
  const o=copyJSON(options,1024);
  shape(o,o && Object.hasOwn(o,'work')?['work']:[],'选项');
  let work=Object.hasOwn(o,'work')?o.work:LIMITS.work;
  need(Number.isSafeInteger(work) && work>0 && work<=LIMITS.work,'工作量预算超出允许范围');
  const spend=(n=1)=>{if((work-=n)<0)limit('有限记录变换超过工作量预算');};
  spend.remaining=()=>work;
  return spend;
}
export function safety(fn) {
  try {return fn();}
  catch(e) {
    const code=e instanceof Issue ? (e.code==='corule'?'invalid':e.code)
      : e instanceof RangeError?'limit':'invalid';
    const status=['limit','unsupported','unknown'].includes(code)?code:'invalid';
    const message=e instanceof Issue?e.message:'有限记录或证书无法读取';
    const issue={code,message};
    if(e instanceof Issue)for(const k of ['scope','symbolIndex','rowIndex'])
      if(Object.hasOwn(e,k))issue[k]=e[k];
    // Keep the existing symbol scope in the JSON API. The finer location
    // picks the endpoints clause for callers with a parsed source.
    if(issue.scope==='endpoints') {
      issue.scope='symbol';
      issue.part='endpoints';
    }
    return {ok:false,status,issue};
  }
}
// The outer source uses different row numbers from the generated local script.
// Attach only indices which identify an actual row of the submitted problem.
export function located(scope,symbolIndex,rowIndex,run) {
  try {return run();}
  catch(e) {
    if(e instanceof Issue && !Object.hasOwn(e,'scope')) {
      e.scope=scope;
      if(symbolIndex!=null)e.symbolIndex=symbolIndex;
      if(rowIndex!=null)e.rowIndex=rowIndex;
    }
    throw e;
  }
}

// Local programs have independent native budgets. Charge each observed
// difference once to the enclosing operation, across ALL admissions and
// both strict and weak proofs. Only the native budget of this call is capped.
export function localRun(source,supply,spend) {
  let meter=null, left=LIMITS.work, instructions=LIMITS.instructions;
  function settle() {
    if(!meter)return;
    spend(left-meter.left+instructions-meter.instructions);
    left=meter.left;
    instructions=meter.instructions;
  }
  const result=elaborate(source,(f,i)=>{
    if(!meter)meter=f.budget;
    need(meter===f.budget,'局部程序的计量对象发生改变');
    settle();
    const available=spend.remaining();
    if(left>available) {
      meter.spend(left-available);
      left=meter.left;
    }
    return supply(f,i);
  });
  settle();
  return result;
}
export function tuple(a,n) {
  need(Array.isArray(a) && a.length===n,'所给字段的数目不符，应为 '+n+' 项');
}
export function side(d) {
  need(d==='s'||d==='t','取面方向应为 s 或 t');
  return d;
}
export function axis(k) {
  need(Number.isSafeInteger(k) && k>0,'轴号须为正整数');
  if(k>LIMITS.axis)limit('轴号超过本机 ShirLean 的资源限制 '+LIMITS.axis);
  return k;
}
export function atOrigin(origins,line,run) {
  const at=origins?.[line];
  return at ? located(at.scope,at.symbolIndex,at.rowIndex,run) : run();
}
export function checkResult(result,where,origins) {
  if(!result.ok)atOrigin(origins,result.issue?.line,()=>{
    throw new Issue(result.issue?.code || 'invalid',
      where+'未通过。'+(result.issue?.message || '基本推导缺失'));
  });
  need(result.stats.separated===0,'基本证书使用了分离结论');
  return result.certificate;
}
export function generate(spend) {
  // Origins are rebuilt during replay. Nested admission substitutions can
  // emit instructions inside a main row, so restore the caller on return.
  const lines=[], origins=[];
  let bytes=0, current=null;
  return {
    at(scope,symbolIndex,rowIndex,run) {
      const saved=current;
      current={scope,symbolIndex,rowIndex};
      try {return located(scope,symbolIndex,rowIndex,run);}
      finally {current=saved;}
    },
    line(text) {
      spend(1+text.length);
      bytes+=text.length+1;
      if (bytes>LIMITS.source || lines.length>=LIMITS.lines || text.length>LIMITS.width)
        limit('生成的基本演算程序超过本机长度限制');
      lines.push(text);
      origins.push(current);
    },
    script:()=>({source:lines.join('\n'),origins})
  };
}
