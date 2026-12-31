// Verification imports no producer. Parse the caller's source string before
// checking the inner declaration table and every local merge justification.
import {FORMAT,LIMITS} from './core.mjs';
import {parseFiniteExpSource,orbitPresentationLocation} from './orbit-presentation-source.mjs';
import {check,keys,snapshot,Fault} from './orbit-data.mjs';
import {replayFiniteExp} from './finite-exp-replay.mjs';
import {finiteExpReport} from './finite-exp-report.mjs';

export const FINITE_EXP_SYNTAX='shirlean.finite-exp-source/1';

export function finiteExpFailure(source,parsed,error,mode) {
  const issue=error?.issue??error;
  const kind=error?.status??issue?.code;
  const code=['resourceLimit','exhausted','limit'].includes(kind)||error instanceof RangeError?'limit':
    kind==='syntax'?'syntax':kind==='invalid'?((issue?.stage==='certificate'||mode==='replay'&&issue?.stage!=='presentation')?'certificate':'presentation'):'unknown';
  const status=code==='limit'||code==='unknown'?code:'invalid';
  const {line,column}=parsed?orbitPresentationLocation(parsed,issue?.location):
    {line:issue?.line??1,column:issue?.column??1};
  const raw=typeof source==='string'&&source.length<=LIMITS.source?source.split(/\r\n?|\n/u)[line-1]??'':'';
  const message=code==='unknown'?'基本代表条件未完成核验。':
    code==='limit'?'计算超限，基本代表条件未判定。'+(error instanceof RangeError?'':issue.message??''):
    (code==='certificate'?'基本代表证书未通过核验。':'')+(issue.message??'请核对原呈示。');
  return {ok:false,mode,status,judgment:'finite-exp',issue:{code,line,column,message},
    rows:[{state:'failed',kind:'error',raw,line,column,note:message,givens:[],checks:[]}]};
}

export function finiteExpEnvelope(source,input) {
  const c=snapshot(input,()=>{},500012);
  keys(c,['format','source','answers']);
  check(c.format===FORMAT&&c.source===source&&Array.isArray(c.answers)&&c.answers.length===1,
    '总证书的版本、原文或判断数不符。');
  const [a]=c.answers;
  keys(a,['kind','syntax','source','proof']);
  check(a.kind==='finite-exp'&&a.syntax===FINITE_EXP_SYNTAX&&a.source===source,
    '判断类别、语法版本或原文不符。');
  if(new TextEncoder().encode(JSON.stringify(c)).length+1>LIMITS.fileBytes)
    throw new Fault('exhausted','完整证书超过文件大小限制。');
  return c;
}

export function replayFiniteExpSource(source,input,mode='replay') {
  let parsed;
  try {
    parsed=parseFiniteExpSource(source);
    const c=finiteExpEnvelope(source,input);
    const result=replayFiniteExp(parsed.question,c.answers[0].proof);
    if(!result.ok)return finiteExpFailure(source,parsed,result,mode);
    c.answers[0].proof=result.certificate;
    return finiteExpReport(parsed,c,mode);
  } catch(error) {
    return finiteExpFailure(source,parsed,error,mode);
  }
}
