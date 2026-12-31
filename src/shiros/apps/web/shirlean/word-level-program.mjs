// Standalone replay. The external source determines the grammar and question.
// Never import a producer here and never take a budget from the envelope.
import {FORMAT,LIMITS} from './core.mjs';
import {fields,requireThat,capacity,readCertificate,meter,byteLengthOf} from './word-level-data.mjs';
import {replayLevels} from './word-level-replay.mjs';
import {parseWordLevelSource} from './word-level-source.mjs';
import {wordLevelReport} from './word-level-report.mjs';

export const WORD_LEVEL_SYNTAX='shirlean.word-level-source/1';

export function wordLevelFailure(source,parsed,error,mode) {
  const kind=error?.status??error?.code;
  const code=kind==='exhausted'||kind==='limit'||error instanceof RangeError?'limit':
    kind==='syntax'?'syntax':kind==='invalid'?(mode==='check'?'presentation':'certificate'):'unknown';
  const status=code==='unknown'||code==='limit'?code:'invalid';
  const {line,column}=error?.line?error:parsed?.locations.header??{line:1,column:1};
  const raw=typeof source==='string'&&source.length<=LIMITS.source?source.split(/\r\n?|\n/u)[line-1]??'':'';
  const reason=error?.issue??error?.message??'请核对原稿。';
  const message=code==='unknown'?'未能完成最低级号的核验。':
    (code==='limit'?'计算超限，未作判断。':code==='certificate'?'词呈示证书未通过。':'')+
      (error instanceof RangeError?'':reason);
  return {ok:false,mode,status,judgment:'word-level',issue:{code,line,column,message},
    rows:[{state:'failed',kind:'error',raw,line,column,note:message,givens:[],checks:[]}]};
}
function envelope(parsed,input,options) {
  const {source,mode}=parsed;
  const text=typeof input==='string',bytes=input instanceof Uint8Array;
  if (text) capacity(input.length<=LIMITS.fileBytes&&new TextEncoder().encode(input).length<=LIMITS.fileBytes,
    '证书文件超过 8 MiB。');
  if (bytes) capacity(byteLengthOf(input)<=LIMITS.fileBytes,'证书文件超过 8 MiB。');
  const c=readCertificate(input,text||bytes,meter(options));
  fields(c,['format','source','answers']);
  requireThat(c.format===FORMAT&&c.source===source&&Array.isArray(c.answers)&&c.answers.length===1,
    '版本、原稿或判断数和当前稿不符。');
  const [a]=c.answers;
  fields(a,['kind','syntax','source','mode','proof']);
  requireThat(a.kind==='word-level'&&a.syntax===WORD_LEVEL_SYNTAX&&a.source===source&&a.mode===mode,
    '类别、语法、原稿或判断方式和当前稿不符。');
  capacity(new TextEncoder().encode(JSON.stringify(c)).length+1<=LIMITS.fileBytes,'完整证书超过 8 MiB。');
  return c;
}
export function replayWordLevelSource(source,input,options) {
  let parsed;
  try {
    parsed=parseWordLevelSource(source);
    const c=envelope(parsed,input,options);
    const result=replayLevels(parsed.question,c.answers[0].proof,options);
    if (!result.ok) return wordLevelFailure(source,parsed,result,'replay');
    return wordLevelReport(parsed,result,c);
  } catch (error) {
    return wordLevelFailure(source,parsed,error,'replay');
  }
}
