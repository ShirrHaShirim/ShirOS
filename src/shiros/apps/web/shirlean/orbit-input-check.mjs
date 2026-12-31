// Producer only. Check the complete envelope by the same path as an import.
import {FORMAT} from './core.mjs';
import {parseOrbitInputSource} from './orbit-input-source.mjs';
import {solveOrbitInput} from './orbit-input.mjs';
import {ORBIT_INPUT_SYNTAX,orbitInputFailure,replayOrbitInputSource} from './orbit-input-program.mjs';

export function checkOrbitInputSource(source) {
  let parsed;
  try {
    parsed=parseOrbitInputSource(source);
    const result=solveOrbitInput(parsed.question);
    if(!result.ok)return orbitInputFailure(source,parsed,result,'check');
    const answer={kind:'orbit-input',syntax:ORBIT_INPUT_SYNTAX,source,proof:result.certificate};
    return replayOrbitInputSource(source,{format:FORMAT,source,answers:[answer]},'check');
  } catch(error) {
    return orbitInputFailure(source,parsed,error,'check');
  }
}
