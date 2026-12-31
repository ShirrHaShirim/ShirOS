// Verification entry. Only the source argument determines the mathematical
// question. Neither the budget nor a verdict is taken from an uploaded file.
import {FORMAT,LIMITS,Issue} from './core.mjs';
import {shape} from './corule-compile.mjs';
import {parseFiniteAxisSource,finiteAxisLocation} from './finite-axis-source.mjs';
import {snapshot,attempt} from './finite-axis-question.mjs';
import {verifyFiniteAxis} from './finite-axis-verify.mjs';
import {finiteAxisReport} from './finite-axis-report.mjs';

export const AXIS_SYNTAX='shirlean.finite-axis-source/1';

export function finiteAxisFailure(source,parsed,error,mode) {
  const kind=error?.status??error?.code;
  const code=kind==='exhausted'||kind==='limit'||error instanceof RangeError?'limit':
    kind==='unsupported'?'unsupported':kind==='error'||kind==='unknown'?'unknown':
    kind==='syntax'?'syntax':kind==='invalid'||kind==='certificate'||kind==='corule'?
    (mode==='replay'?'certificate':parsed && kind==='invalid'?'presentation':'unknown'):'unknown';
  const status=['limit','unsupported','unknown'].includes(code)?code:'invalid';
  const {line,column}=parsed?finiteAxisLocation(parsed,error?.location):
    {line:error?.line??1,column:error?.column??1};
  const raw=typeof source==='string'&&source.length<=LIMITS.source?source.split(/\r\n?|\n/u)[line-1]??'':'';
  let message=error?.reason??error?.message;
  if(code==='unknown')message='未能完成有限轴判定。';
  else if(code==='limit')message='计算超出资源上限。'+(error instanceof RangeError?'':message??'');
  else if(code==='unsupported')message='当前规则不支持所给的判定范围。'+(message??'');
  else if(code==='certificate')message='有限轴证书未通过核验。'+(message??'');
  const issue={line,column,code,message};
  return {ok:false,mode,status,judgment:'finite-axis',issue,
    rows:[{kind:'error',state:'failed',line,column,raw,note:message,checks:[],givens:[]}]};
}

function envelope(source,c) {
  shape(c,['format','source','answers'],'有限轴总证书');
  if(c.format!==FORMAT || c.source!==source || !Array.isArray(c.answers) || c.answers.length!==1)
    throw new Issue('certificate','总证书的格式、原文或判断数不符。');
  const [answer]=c.answers;
  shape(answer,['kind','syntax','source','proof'],'有限轴判断');
  if(answer.kind!=='finite-axis' || answer.syntax!==AXIS_SYNTAX || answer.source!==source)
    throw new Issue('certificate','判断类别、语法版本或原文不符。');
  // CLI --out appends LF. Every successful export must be importable again.
  if(new TextEncoder().encode(JSON.stringify(c)).length+1>LIMITS.fileBytes)
    throw new Issue('limit','完整证书超过文件大小限制。');
  return c;
}

export function replayFiniteAxisSource(source,input,mode='replay') {
  let parsed;
  try {
    parsed=parseFiniteAxisSource(source);
    // A source term may have 280 nested operations. Use the kernel's JSON
    // snapshot and leave twelve entries for the wrapper and its scalar fields.
    const cloned=attempt(()=>({ok:true,certificate:snapshot(input,()=>{},500_012)}));
    if(!cloned.ok)return finiteAxisFailure(source,parsed,cloned,mode);
    const c=envelope(source,cloned.certificate);
    const result=verifyFiniteAxis(parsed.question,c.answers[0].proof);
    if(!result.ok)return finiteAxisFailure(source,parsed,result,mode);
    return finiteAxisReport(parsed,result,c,mode);
  } catch(error){
    return finiteAxisFailure(source,parsed,error,mode);
  }
}
