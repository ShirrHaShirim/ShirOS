import {FORMAT} from './core.mjs';
import {parseWordLevelSource} from './word-level-source.mjs';
import {solveLevels} from './word-level-solve.mjs';
import {WORD_LEVEL_SYNTAX,wordLevelFailure,replayWordLevelSource} from './word-level-program.mjs';

export function checkWordLevelSource(source,options) {
  let parsed;
  try {
    parsed=parseWordLevelSource(source);
    const {mode,question}=parsed;
    const r=solveLevels(question,options);
    if (!r.ok) return wordLevelFailure(source,parsed,r,'check');
    const entry={kind:'word-level',syntax:WORD_LEVEL_SYNTAX,mode,source,proof:r.certificate};
    // Discard every proposed result. Recompute from the original and the export.
    const checked=replayWordLevelSource(source,{format:FORMAT,source,answers:[entry]},options);
    if (!checked.ok&&checked.status==='invalid')
      return wordLevelFailure(source,parsed,{status:'error'},'check');
    return {...checked,mode:'check'};
  } catch (error) {
    return wordLevelFailure(source,parsed,error,'check');
  }
}
