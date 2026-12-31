// The producer constructs one candidate, then uses the public replay path.
import {FORMAT} from './core.mjs';
import {parseFiniteAxisSource} from './finite-axis-source.mjs';
import {solveFiniteAxis} from './finite-axis.mjs';
import {AXIS_SYNTAX,finiteAxisFailure,replayFiniteAxisSource} from './finite-axis-program.mjs';

export function checkFiniteAxisSource(source) {
  let parsed;
  try {
    parsed=parseFiniteAxisSource(source);
    const result=solveFiniteAxis(parsed.question);
    if(!result.ok)return finiteAxisFailure(source,parsed,result,'check');
    const answer={kind:'finite-axis',syntax:AXIS_SYNTAX,source,proof:result.certificate};
    return replayFiniteAxisSource(source,{format:FORMAT,source,answers:[answer]},'check');
  } catch(error) {
    return finiteAxisFailure(source,parsed,error,'check');
  }
}
