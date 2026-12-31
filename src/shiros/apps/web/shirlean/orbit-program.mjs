// Certificate-only path. The caller supplies the source. The work limit is local.
import {FORMAT,LIMITS} from './core.mjs';
import {parseOrbitSource,orbitLocation} from './orbit-source.mjs';
import {attempt,check,keys,snapshot,Fault} from './orbit-data.mjs';
import {verifyOrbit} from './orbit-verify.mjs';
import {orbitReport} from './orbit-report.mjs';

export const ORBIT_SYNTAX='shirlean.orbit-source/1';

export function orbitFailure(source,parsed,error,mode) {
  const kind=error?.status??error?.code;
  const code=kind==='exhausted'||kind==='limit'||error instanceof RangeError?'limit':
    kind==='unsupported'?'unsupported':kind==='syntax'?'syntax':
    kind==='invalid'?(mode==='replay'?'certificate':'presentation'):'unknown';
  const status=['limit','unsupported','unknown'].includes(code)?code:'invalid';
  const {line,column}=parsed?orbitLocation(parsed,error?.location):
    {line:error?.line??1,column:error?.column??1};
  const raw=typeof source==='string' && source.length<=LIMITS.source?
    source.split(/\r\n?|\n/u)[line-1]??'':'';
  const why=error?.reason??error?.message??'';
  const message=code==='unknown'?'周期提升表的判定未完成。':
    code==='certificate'?'周期提升表证书未通过核验。'+why:
    code==='limit'&&error instanceof RangeError?'本次计算超出运行环境的资源限制。':why;
  return {ok:false,mode,status,judgment:'orbit',issue:{code,line,column,message},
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
  check(a.kind==='orbit' && a.syntax===ORBIT_SYNTAX && a.source===source,
    '判断类别、语法版本或原文不符。');
  // Include the LF written by CLI check --out.
  if(new TextEncoder().encode(JSON.stringify(c)).length+1>LIMITS.fileBytes)
    throw new Fault('exhausted','完整证书超过文件大小限制。');
  return {ok:true,certificate:c};
}

export function replayOrbitSource(source,input,mode='replay') {
  let parsed;
  try {
    parsed=parseOrbitSource(source);
    const bound=attempt(()=>envelope(source,input));
    if(!bound.ok)return orbitFailure(source,parsed,bound,mode);
    const c=bound.certificate;
    const checked=verifyOrbit(parsed.question,c.answers[0].proof);
    if(!checked.ok)return orbitFailure(source,parsed,checked,mode);
    return orbitReport(parsed,checked,c,mode);
  } catch(error) {
    return orbitFailure(source,parsed,error,mode);
  }
}
