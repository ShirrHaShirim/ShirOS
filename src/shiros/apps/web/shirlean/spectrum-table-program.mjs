// Standalone replay from an externally supplied source. Keep this import
// graph free of the producer, including when packaged in an offline worker.
import {fields,list,meter,readCertificate,requireThat} from './spectrum-table-data.mjs'
import {parseSpectrumTableSource} from './spectrum-table-source.mjs'
import {verifySpectrumTable} from './spectrum-table-verify.mjs'
import {spectrumTableReport} from './spectrum-table-report.mjs'

export const SPECTRUM_TABLE_SYNTAX='shirlean.spectrum-table-source/1'
export const SHIRLEAN_FORMAT='shirlean/1'

export function spectrumTableFailure(source,parsed,error,mode) {
  const kind=error?.status??error?.code
  const code=kind==='exhausted'||kind==='limit'||error instanceof RangeError?'limit':
    kind==='syntax'?'syntax':kind==='invalid'?(mode==='check'?'presentation':'certificate'):'unknown'
  const status=code==='unknown'?'error':code==='limit'?'exhausted':'invalid'
  const {line,column}=error?.line?error:parsed?.locations.header??{line:1,column:1}
  const raw=typeof source==='string'&&source.length<=65536?source.split(/\r\n?|\n/u)[line-1]??'':''
  const reason=error?.issue??error?.message??'请核对输入。'
  const message=code==='unknown'?'未能完成后续轴号表的核验。':
    (code==='limit'?'计算超限，未作判断。':code==='certificate'?'后续轴号表证书未通过。':'')+
      (error instanceof RangeError?'':reason)
  return {ok:false,mode,status,judgment:'spectrum-table',issue:{code,line,column,message},
    rows:[{state:'failed',kind:'error',raw,line,column,note:message,givens:[],checks:[]}]}
}

export function replaySpectrumTableSource(source,input,options) {
  let parsed
  try {
    parsed=parseSpectrumTableSource(source)
    const c=readCertificate(input,meter(options))
    fields(c,['format','source','answers'])
    requireThat(c.format===SHIRLEAN_FORMAT&&c.source===source,'版本或所附原稿与给定原稿不符')
    const [a]=list(c.answers,1)
    fields(a,['kind','syntax','source','mode','proof'])
    requireThat(a.kind==='spectrum-table'&&a.syntax===SPECTRUM_TABLE_SYNTAX&&
      a.source===source&&a.mode===parsed.mode,'判断类别、语法、原稿或方式不符')
    const result=verifySpectrumTable(parsed.question,a.proof,options)
    if (!result.ok) return spectrumTableFailure(source,parsed,result,'replay')
    return spectrumTableReport(parsed,result,c)
  } catch (error) {
    return spectrumTableFailure(source,parsed,error,'replay')
  }
}

