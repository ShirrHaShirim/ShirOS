// Generation is isolated here. No producer result is used as a verdict.
import {FORMAT} from './core.mjs';
import {eliminate} from './record-index.mjs';
import {parseRecordSource} from './record-source.mjs';
import {recordFailure, replayRecordSource} from './record-program.mjs';

export function checkRecordSource(source) {
  let p;
  try {
    p=parseRecordSource(source);
    const candidate=eliminate(p.problem);
    if(!candidate.ok)return recordFailure(source,p,candidate.issue,'check');
    const answer={kind:'eliminate',source,proof:candidate.certificate};
    return replayRecordSource(source,{format:FORMAT,source,answers:[answer]},'check');
  } catch(error) {
    return recordFailure(source,p,error,'check');
  }
}
