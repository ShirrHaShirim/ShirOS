// Producer only. Check the complete envelope by the same path as an import.
import {FORMAT} from './core.mjs';
import {parseOrbitPresentationSource} from './orbit-presentation-source.mjs';
import {solveOrbitPresentation} from './orbit-presentation.mjs';
import {ORBIT_PRESENTATION_SYNTAX,orbitPresentationFailure,replayOrbitPresentationSource} from './orbit-presentation-program.mjs';

export function checkOrbitPresentationSource(source) {
  let parsed;
  try {
    parsed=parseOrbitPresentationSource(source);
    const result=solveOrbitPresentation(parsed.question);
    if(!result.ok)return orbitPresentationFailure(source,parsed,result,'check');
    const answer={kind:'orbit-presentation',syntax:ORBIT_PRESENTATION_SYNTAX,source,proof:result.certificate};
    return replayOrbitPresentationSource(source,{format:FORMAT,source,answers:[answer]},'check');
  } catch(error) {
    return orbitPresentationFailure(source,parsed,error,'check');
  }
}
