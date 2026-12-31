import {FORMAT} from './core.mjs';
import {parseAllAxesSource} from './all-axes-source.mjs';
import {solveAllAxesQuery} from './all-axes-query.mjs';
import {ALL_AXES_SYNTAX,allAxesFailure,replayAllAxesSource} from './all-axes-program.mjs';

export function checkAllAxesSource(source) {
  let parsed;
  try {
    parsed=parseAllAxesSource(source);
    const {mode,question}=parsed;
    const r=solveAllAxesQuery(mode,question);
    if (!r.ok) return allAxesFailure(source,parsed,r,'check');
    const entry={kind:'all-axes',syntax:ALL_AXES_SYNTAX,mode,source,proof:r.certificate};
    // Discard every producer claim. Reparse and replay exactly what is exported.
    return replayAllAxesSource(source,{format:FORMAT,source,answers:[entry]},'check');
  } catch (error) {
    return allAxesFailure(source,parsed,error,'check');
  }
}
