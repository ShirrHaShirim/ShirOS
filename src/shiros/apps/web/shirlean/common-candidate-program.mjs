// Replay never imports the input builder, output producer or seed solver.
import {FORMAT,LIMITS,Issue} from './core.mjs';
import {replayLazyCommonInput} from './lazy-common-input.mjs';
import {shape,sameJSON} from './corule-compile.mjs';
import {budget,copyJSON} from './record-native.mjs';
import {replayLazyAdmissions} from './lazy-admission-replay.mjs';
import {replayElimination} from './record-replay.mjs';
import {parseCommonCandidateSource} from './common-candidate-source.mjs';
import {replayCommonCandidateInput} from './common-candidate-input.mjs';
import {createCommonSession} from './common-weak.mjs';
import {replayCommon} from './common-replay.mjs';
import {commonCandidateReport} from './common-candidate-report.mjs';

export const COMMON_FORMAT='shirlean/common-candidate/1';

export function commonCandidateFormat(p) {
  if(p.lazy===true)return p.graded===true?'shirlean/common-candidate/graded/lazy/1':'shirlean/common-candidate/lazy/1';
  return p.graded===true?'shirlean/common-candidate/graded/1':COMMON_FORMAT;
}

export function commonCandidateFailure(source,p,error,mode,imported=false) {
  const type=error?.code??(error instanceof RangeError?'limit':'unknown');
  const status=['limit','unsupported','unknown','insufficient'].includes(type)?type:'invalid';
  const code=status!=='invalid'?status:imported||type==='certificate'?'certificate':
    type==='syntax'?'syntax':type==='unformed'?'unformed':'presentation';
  const line=error?.line??p?.line??1,column=error?.column??p?.header?.column??1;
  const raw=typeof source==='string'&&source.length<=LIMITS.source?source.split(/\r\n?|\n/u)[line-1]??'':'';
  const message=type==='unknown'?'未完成见证变换。':error instanceof RangeError?
    '见证变换超出运行环境的容量。':error?.message??'未通过核验。';
  return {ok:false,mode,status,judgment:'common-candidate',issue:{code,line,column,message,...(p?.graded===true?{graded:true}:{}),...(p?.lazy===true?{lazy:true}:{})},
    rows:[{kind:'error',state:'failed',line,column,raw,note:message,givens:[],checks:[]}]};
}

function envelope(p,source,input) {
  // Leave one byte for the newline in the CLI export.
  const c=copyJSON(input,LIMITS.fileBytes-1);
  shape(c,['format','source','answers'],'见证变换总证书');
  if(c.format!==FORMAT||c.source!==source||!Array.isArray(c.answers)||c.answers.length!==1)
    throw new Issue('certificate','总证书版本、原文或判断数不符。');
  const [a]=c.answers;
  shape(a,['kind','source','proof'],'见证变换判断');
  if(a.kind!=='common-candidate'||a.source!==source)
    throw new Issue('certificate','判断类别或原文不符。');
  shape(a.proof,['format','inputCertificate','output','seedCertificate',...(p.lazy===true?['bindings']:[])],'见证变换证书');
  if(a.proof.format!==commonCandidateFormat(p))throw new Issue('certificate','见证变换证书版本不符。');
  return c;
}

export function replayCommonCandidateSource(source,input,mode='replay') {
  let p;
  try {
    p=parseCommonCandidateSource(source);
    const c=envelope(p,source,input),proof=c.answers[0].proof;
    const session=createCommonSession(budget({}),p.graded===true);
    const replayInput=p.lazy===true?replayLazyCommonInput:replayCommonCandidateInput;
    const request=replayInput(p,session,proof.inputCertificate);
    session.seal();
    const output=replayCommon(session,request,proof.output);
    if(p.lazy===true) {
      const bindings=request.lazy.bindings();
      if(!sameJSON(proof.bindings,bindings))
        throw new Issue('certificate','输入见证的地址、调用实参、头部或项表不符。');
      proof.bindings=bindings;
    }
    const seeds=p.lazy===true&&p.graded===true?replayLazyAdmissions(session,proof.seedCertificate):
      replayElimination(session.seeds(),proof.seedCertificate);
    if(!seeds.ok)return commonCandidateFailure(source,p,seeds.issue,mode,true);
    proof.output=output;
    proof.seedCertificate=seeds.certificate;
    return commonCandidateReport(p,mode,c,p.graded===true?session.dim(request.x):null);
  } catch(error) {
    return commonCandidateFailure(source,p,error,mode,!!p);
  }
}
