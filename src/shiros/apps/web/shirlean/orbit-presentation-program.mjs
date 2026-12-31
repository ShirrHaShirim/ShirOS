// Certificate-only path. The caller supplies the source. The work limit is local.
import {FORMAT,LIMITS} from './core.mjs';
import {parseOrbitPresentationSource,orbitPresentationLocation} from './orbit-presentation-source.mjs';
import {attempt,check,keys,snapshot,Fault} from './orbit-data.mjs';
import {verifyOrbitPresentation} from './orbit-presentation-verify.mjs';
import {orbitPresentationReport} from './orbit-presentation-report.mjs';

export const ORBIT_PRESENTATION_SYNTAX='shirlean.orbit-presentation-source/1';

export function orbitPresentationFailure(source,parsed,error,mode) {
  const kind=error?.status??error?.code;
  const code=kind==='exhausted'||kind==='limit'||error instanceof RangeError?'limit':
    kind==='unsupported'?'unsupported':kind==='syntax'?'syntax':
    kind==='invalid'?(mode==='replay'?'certificate':'presentation'):'unknown';
  const status=['limit','unsupported','unknown'].includes(code)?code:'invalid';
  const {line,column}=parsed?orbitPresentationLocation(parsed,error?.location):
    {line:error?.line??1,column:error?.column??1};
  const raw=typeof source==='string' && source.length<=LIMITS.source?
    source.split(/\r\n?|\n/u)[line-1]??'':'';
  const why=error?.reason??error?.message??'';
  const message=code==='unknown'?'有限呈示的判定未完成。':
    code==='certificate'?'有限呈示证书未通过核验。'+why:
    code==='limit'&&error instanceof RangeError?'本次计算超出运行环境的资源限制。':why;
  return {ok:false,mode,status,judgment:'orbit-presentation',issue:{code,line,column,message},
    rows:[{state:'failed',kind:'error',raw,line,column,note:message,givens:[],checks:[]}]};
}

function envelope(source,input) {
  // Use a detached snapshot before examining any untrusted field. The kernel
  // applies its own size, depth and work checks again to the enclosed proof.
  const c=snapshot(input,()=>{},500_012);
  keys(c,['format','source','answers']);
  check(c.format===FORMAT && c.source===source && Array.isArray(c.answers) && c.answers.length===1,
    '总证书的版本、原文或判断数不符。');
  const [a]=c.answers;
  keys(a,['kind','syntax','source','proof']);
  check(a.kind==='orbit-presentation' && a.syntax===ORBIT_PRESENTATION_SYNTAX && a.source===source,
    '判断类别、语法版本或原文不符。');
  // Include the LF written by CLI check --out.
  if(new TextEncoder().encode(JSON.stringify(c)).length+1>LIMITS.fileBytes)
    throw new Fault('exhausted','完整证书超过文件大小限制。');
  return {ok:true,certificate:c};
}

export function replayOrbitPresentationSource(source,input,mode='replay') {
  let parsed;
  try {
    parsed=parseOrbitPresentationSource(source);
    const bound=attempt(()=>envelope(source,input));
    if(!bound.ok)return orbitPresentationFailure(source,parsed,bound,mode);
    const c=bound.certificate;
    const checked=verifyOrbitPresentation(parsed.question,c.answers[0].proof);
    if(!checked.ok)return orbitPresentationFailure(source,parsed,checked,mode);
    return orbitPresentationReport(parsed,checked,c,mode);
  } catch(error) {
    return orbitPresentationFailure(source,parsed,error,mode);
  }
}
