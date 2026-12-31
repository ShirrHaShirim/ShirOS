// Certificate-only entry. The current source fixes both the mode and question.
// No check, search or generation module belongs to this dependency graph.
import {FORMAT,LIMITS} from './core.mjs';
import {keys,check,Fault,snapshot} from './orbit-data.mjs';
import {parseAllAxesSource,allAxesLocation} from './all-axes-source.mjs';
import {decodeAllAxesJSON} from './all-axes-json.mjs';
import {replayAllAxes} from './all-axes-replay.mjs';
import {allAxesReport} from './all-axes-report.mjs';

export const ALL_AXES_SYNTAX='shirlean.all-axes-source/1';

export function allAxesFailure(source,parsed,error,mode) {
  const issue=error?.issue??error;
  const kind=error?.status??error?.code;
  const code=kind==='limit'||kind==='exhausted'||error instanceof RangeError?'limit':
    kind==='syntax'?'syntax':kind==='invalid'?
      (['presentation','conditions','question'].includes(issue.stage)?'presentation':'certificate'):'unknown';
  const status=['limit','unknown'].includes(code)?code:'invalid';
  const {line,column}=parsed?allAxesLocation(parsed,issue?.location):
    {line:issue?.line??1,column:issue?.column??1};
  const raw=typeof source==='string'&&source.length<=LIMITS.source?source.split(/\r\n?|\n/u)[line-1]??'':'';
  const message=code==='unknown'?'指定项的核验未完成。':
    (code==='limit'?'计算超限，未作判断。':code==='certificate'?'指定项证书未通过。':'')+
    (error instanceof RangeError?'':issue?.message??'请核对原稿。');
  return {ok:false,mode,status,judgment:'all-axes',issue:{code,line,column,message},
    rows:[{state:'failed',kind:'error',raw,line,column,note:message,givens:[],checks:[]}]};
}

function envelope(parsed,input) {
  const {source,mode}=parsed;
  if (typeof input==='string') {
    if (input.length>LIMITS.fileBytes||new TextEncoder().encode(input).length>LIMITS.fileBytes)
      throw new Fault('exhausted','证书文件超过 8 MiB。');
    const data=decodeAllAxesJSON(input);
    if (!data.ok) throw data;
    input=data.value;
  }
  const c=snapshot(input,()=>{},1200012);
  keys(c,['format','source','answers']);
  check(c.format===FORMAT&&c.source===source&&Array.isArray(c.answers)&&c.answers.length===1,
    '版本、原稿或判断数和当前稿不符。');
  const [entry]=c.answers;
  keys(entry,['kind','syntax','source','mode','proof']);
  check(entry.kind==='all-axes'&&entry.syntax===ALL_AXES_SYNTAX&&entry.source===source&&entry.mode===mode,
    '类别、语法、原稿或判断方式和当前稿不符。');
  if (new TextEncoder().encode(JSON.stringify(c)).length+1>LIMITS.fileBytes)
    throw new Fault('exhausted','完整证书超过 8 MiB。');
  return c;
}

export function replayAllAxesSource(source,input,mode='replay') {
  let parsed;
  try {
    parsed=parseAllAxesSource(source);
    const c=envelope(parsed,input);
    const result=replayAllAxes(parsed.mode,parsed.question,c.answers[0].proof);
    if (!result.ok) return allAxesFailure(source,parsed,result,mode);
    return allAxesReport(parsed,result,c,mode);
  } catch (error) {
    return allAxesFailure(source,parsed,error,mode);
  }
}
