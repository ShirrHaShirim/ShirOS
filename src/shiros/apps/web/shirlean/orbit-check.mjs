// Producer only. Check the complete envelope by the same path as an import.
import {FORMAT} from './core.mjs';
import {parseOrbitSource} from './orbit-source.mjs';
import {solveOrbit} from './orbit.mjs';
import {ORBIT_SYNTAX,orbitFailure,replayOrbitSource} from './orbit-program.mjs';

export function checkOrbitSource(source) {
  let parsed;
  try {
    parsed=parseOrbitSource(source);
    const result=solveOrbit(parsed.question);
    if(!result.ok)return orbitFailure(source,parsed,result,'check');
    const answer={kind:'orbit',syntax:ORBIT_SYNTAX,source,proof:result.certificate};
    return replayOrbitSource(source,{format:FORMAT,source,answers:[answer]},'check');
  } catch(error) {
    return orbitFailure(source,parsed,error,'check');
  }
}
