// Replay-only entry. Reconstruct source positions from the caller's own text.
// Every field displayed as a result comes from the parser and verified proof.
import {FORMAT,Issue,LIMITS} from './core.mjs';
import {shape} from './corule-compile.mjs';
import {copyJSON} from './record-native.mjs';
import {replayElimination} from './record-replay.mjs';
import {parseRecordSource} from './record-source.mjs';

const linesOf=source=>source.split(/\r\n?|\n/u);
const textOf=raw=>linesOf(raw).map(x=>x.replace(/(?:\/\/|--|#).*$/u,'').trim()).filter(Boolean).join(' ');
const unresolved=new Set(['limit','unknown','unsupported']);

function location(p,error) {
  const loc=p?.locations;
  if(!loc)return {line:error.line??1,column:error.column??1};
  if(error.scope==='name')return loc.names[error.rowIndex]??loc.header;
  if(error.scope==='assumption')return loc.assumptions[error.rowIndex]??loc.goal;
  const symbol=loc.symbols[error.symbolIndex];
  if(symbol) {
    if(error.part==='endpoints')return symbol.endpoints;
    if(error.scope==='condition')return symbol.conditions[error.rowIndex]??symbol;
    if(error.scope==='return')return symbol.return??symbol.admitHeader??symbol;
    if(error.scope==='strict')return symbol.strict[error.rowIndex]??symbol.strictHeader;
    if(error.scope==='admit')return symbol.admit[error.rowIndex]??symbol.admitHeader??symbol;
    return symbol;
  }
  if(error.scope==='main')return loc.lines[error.rowIndex]??loc.goal;
  return loc.goal;
}

export function recordFailure(source,p,error,mode) {
  const original=error?.code??(error instanceof RangeError?'limit':'unknown');
  const status=unresolved.has(original)?original:'invalid';
  const code=status!=='invalid'?status:mode==='replay'?'certificate':
    original==='syntax'?'syntax':original==='certificate'?'certificate':'proof';
  const {line,column}=location(p,error??{});
  const raw=typeof source==='string'&&source.length<=LIMITS.source?linesOf(source)[line-1]??'':'';
  const message=error?.code&&error?.message?error.message:status==='limit'?
    '有限记录超出运行环境的容量。':'未能完成有限记录核验。';
  // Use the source coordinates, not the generated script's zero-based row.
  const prefix='第 '+error?.rowIndex+' 行（从 0 起）';
  const detail=Number.isInteger(error?.rowIndex)&&message.startsWith(prefix)?message.slice(prefix.length):message;
  const issue={code,line,column,message:detail};
  return {ok:false,mode,status,judgment:'eliminate',issue,
    rows:[{kind:'error',state:'failed',line,column,raw,note:detail,checks:[],givens:[]}]};
}

function report(p,mode,certificate) {
  const proof=certificate.answers[0].proof;
  const {goal,target=0}=p.problem;
  const graded=p.problem.mode==='graded', legal=goal[0]==='ok';
  const {locations:loc,refs}=p;
  const levels=proof.admissions.map(a=>a.level);
  const dimension=graded?proof.grading.goal:null;
  const maxLevel=levels.reduce((a,b)=>Math.max(a,b),0);
  const retained=proof.relative?.actions.filter(a=>a[0]==='name').length??0;
  const stats={
    goals:1,conditions:p.problem.assumptions.length,steps:proof.trace.length,
    equal:proof.trace.filter(([kind])=>kind==='eq').length,separated:0,trees:0,
    names:p.problem.names.length,symbols:levels.length,records:proof.records.length,
    comparisons:proof.comparisons.length,retained,
    admissionSteps:proof.admissions.reduce((sum,a)=>sum+a.trace.length,0),
    strictSteps:loc.symbols.reduce((sum,s)=>sum+s.strict.length,0)
  };
  const record={mode:p.problem.mode,target,goal,dimension,levels,maxLevel};
  const calculus=graded?'分层演算':'无底演算';
  const scope=calculus+' · 目标级号 '+target+(dimension===null?'':' · 目标层号 '+dimension);
  const kind=legal?'呈示和比较指标表合法':goal[0]==='formed'?'形成判断成立':'同余判断成立';
  const result=legal?kind:(target?'第 '+target+' 级':'基本演算')+'中的'+kind;
  const claim=scope+' · '+(stats.conditions?'在所列 '+stats.conditions+' 条条件下，':'')+result;
  const summary='已证明 · '+claim;
  const total=(stats.symbols?stats.symbols+' 个比较符号，最高级号 '+maxLevel+'，':'')+
    stats.steps+' 行主推导，'+stats.admissionSteps+' 行准入推导，'+stats.strictSteps+' 行显式严格推导，'+
    stats.records+' 项记录，'+stats.comparisons+' 项比较证据。';
  const note=(legal?'已核对全部声明、条件和指标。':target?
    '已核对原推导和相对消去，保留 '+retained+' 个旧比较应用。':
    '消去后已在基本演算中核对原目标。')+total;
  const physical=linesOf(p.source), rows=[];
  const rawAt=at=>physical.slice(at.line-1,at.last).join('\n');
  function row(at,kind,state,note) {
    const {line,column,last}=at;
    const entry={line,column,last,kind,state,raw:rawAt(at),note,checks:[],givens:[]};
    rows.push(entry);
    return entry;
  }
  const conditions=[],aliases=[];
  row(loc.header,'recordHeader','declared',scope+'。'+total);
  const named=new Set();
  for(const at of loc.names)if(!named.has(at.line)) {
    named.add(at.line);
    const r=row(at,'recordName','declared',graded?'按声明的层号引入名字。':'引入无底呈示中的名字。');
    aliases.push({line:r.line,text:textOf(r.raw)});
  }
  for(const at of loc.assumptions) {
    const r=row(at,'assume','given','条件两端在加入本条件之前均已形成。');
    const text=textOf(r.raw).replace(/^assume\s+/u,'');
    r.givens.push(text);
    conditions.push({line:r.line,text});
  }
  for(const [i,s] of loc.symbols.entries()) {
    const level=levels[i], d=proof.grading?.symbols[i];
    const desc='级号 '+level+(d?' · 端点层号 '+d.endpoint+' · 输出层号 '+d.output:'');
    const r=row(s,'recordSymbol','declared',refs.symbols[i]+' · '+desc+'。已核验端点形成、平行及严格投影同余。');
    aliases.push({line:s.line,text:textOf(r.raw).replace(/\s*\{$/u,'')+' · '+desc});
    for(const a of s.conditions) {
      const local=row(a,'recordLocal','declared','此条件限于该比较指标的边界呈示。');
      aliases.push({line:a.line,text:refs.symbols[i]+' · '+textOf(local.raw)});
    }
    row(s.endpoints,'recordLocal','declared','两个端点都已形成且平行。');
    row(s.strictHeader,'recordLocal','declared','在严格演算中，两个端点的投影同余。');
    for(const a of s.strict)row(a,'recordLocal','proved','严格投影推导的这一步已通过核验。');
    if(s.admitHeader) {
      row(s.admitHeader,'recordLocal','declared','准入推导只引用已声明且级号严格较低的比较符号。');
      for(const a of s.admit)row(a,'recordLocal','proved','已核验这一步的前提和结论。');
      row(s.return,'recordLocal','proved','依次给出两端形成及两组面同余。');
    }
  }
  for(const [i,at] of loc.lines.entries()) {
    const [type,id]=proof.trace[i];
    const step=type==='eq'?'同余判断 · 比较证据 ':'形成判断 · 记录 ';
    const dim=graded?' · 层号 '+proof.grading.rows[i]:'';
    const r=row(at,'recordLine','proved',refs.lines[i]+' · '+step+'#'+id+dim);
    r.statement=textOf(r.raw);
  }
  // "apply" is the existing general judgment view in the workbench and CLI.
  const end=row(loc.goal,'apply','proved',textOf(p.raw)+'。'+note);
  end.judgment='eliminate';
  end.statement=textOf(p.raw);
  end.scope=scope;
  end.record=record;
  const basis=[{kind:'eliminate',header:scope,line:p.first,conditions,aliases,calls:[],
    refs:[{id:'1.1 · §2.1a',title:'结构比较的引入级号与判断的保守性'}],
    result:summary+' · '+textOf(p.raw)+'。'+total,resultLine:p.line,goals:1,steps:stats.steps,separations:0}];
  return {ok:true,mode,status:'proved',judgment:'eliminate',claim,summary,record,rows,basis,stats,certificate};
}

function envelope(source,input) {
  const c=copyJSON(input,LIMITS.fileBytes);
  shape(c,['format','source','answers'],'有限记录总证书');
  if(c.format!==FORMAT || c.source!==source || !Array.isArray(c.answers) || c.answers.length!==1)
    throw new Issue('certificate','有限记录证书的格式、原文或判断数目不符。');
  const [a]=c.answers;
  shape(a,['kind','source','proof'],'消去判断');
  if(a.kind!=='eliminate' || a.source!==source)
    throw new Issue('certificate','消去判断与所核对的原文不符。');
  return c;
}

export function replayRecordSource(source,input,mode='replay') {
  let p;
  try {
    const c=envelope(source,input);
    p=parseRecordSource(source);
    const result=replayElimination(p.problem,c.answers[0].proof);
    if(!result.ok)return recordFailure(source,p,result.issue,mode);
    c.answers[0].proof=result.certificate;
    return report(p,mode,c);
  } catch(e) {
    return recordFailure(source,p,e,mode);
  }
}
