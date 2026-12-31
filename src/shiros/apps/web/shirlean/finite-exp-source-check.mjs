import {FORMAT} from './core.mjs';
import {parseFiniteExpSource} from './orbit-presentation-source.mjs';
import {checkFiniteExp} from './finite-exp-check.mjs';
import {finiteExpReport} from './finite-exp-report.mjs';
import {FINITE_EXP_SYNTAX,finiteExpFailure,finiteExpEnvelope} from './finite-exp-program.mjs';

export function checkFiniteExpSource(source) {
  let parsed;
  try {
    parsed=parseFiniteExpSource(source);
    const r=checkFiniteExp(parsed.question);
    if(!r.ok)return finiteExpFailure(source,parsed,r,'check');
    const answer={kind:'finite-exp',syntax:FINITE_EXP_SYNTAX,source,proof:r.certificate};
    const c=finiteExpEnvelope(source,{format:FORMAT,source,answers:[answer]});
    return finiteExpReport(parsed,c,'check');
  } catch(error) {
    return finiteExpFailure(source,parsed,error,'check');
  }
}
