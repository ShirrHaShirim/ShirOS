import {parseSpectrumTableSource} from './spectrum-table-source.mjs'
import {solveSpectrumTable} from './spectrum-table-solve.mjs'
import {SHIRLEAN_FORMAT,SPECTRUM_TABLE_SYNTAX,replaySpectrumTableSource,spectrumTableFailure} from './spectrum-table-program.mjs'

export function checkSpectrumTableSource(source,options) {
  let parsed
  try {
    parsed=parseSpectrumTableSource(source)
    const r=solveSpectrumTable(parsed.question,options)
    if (!r.ok) return spectrumTableFailure(source,parsed,r,'check')
    const entry={kind:'spectrum-table',syntax:SPECTRUM_TABLE_SYNTAX,mode:parsed.mode,source,proof:r.certificate}
    const checked=replaySpectrumTableSource(source,{format:SHIRLEAN_FORMAT,source,answers:[entry]},options)
    if (!checked.ok&&checked.status==='invalid') return spectrumTableFailure(source,parsed,{status:'error'},'check')
    return {...checked,mode:'check'}
  } catch (error) {
    return spectrumTableFailure(source,parsed,error,'check')
  }
}

