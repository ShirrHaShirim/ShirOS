// A statement about a family of rows. No terms or unbounded declarations.
import {inputRequire as need,scanInput,renderInput} from './orbit-input-syntax.mjs'

export function isSpectrumTableSource(source) {
  if (typeof source!=='string') return false
  for (const raw of source.slice(0,65536).split(/\r\n?|\n/u)) {
    const line=raw.trimStart()
    if (line&&!/^(?:#|--|\/\/)/u.test(line)) return /^spectrumTable(?=\s|$|#|--|\/\/)/u.test(line)
  }
  return false
}
function parameter(row,name,positive=false) {
  need(row.peek()===name,row.at(),'请用 '+name+'= 指定参数')
  return row.param(name,positive)
}
function read(source) {
  const doc=scanInput(source)
  const [header,...body]=doc.rows
  need(header,doc.end,'缺少 spectrumTable 判断')
  header.need('spectrumTable')
  const mode=header.peek()
  need(mode==='exact'||mode==='complete',header.at(),'请指定 exact 或 complete')
  header.need(mode)
  const k=parameter(header,'k',true).value,G=parameter(header,'candidates').value
  header.done()
  const rows=[],forbidden=[],locations={header:header.loc,rows:[],forbidden:[],order:[]}
  for (const row of body) {
    const isBan=row.eat('forbid')
    need(!isBan||mode==='complete',row.loc,'只有 complete 可写 forbid')
    const side=row.peek()
    need(side==='left'||side==='right',row.at(),'请指定 left 或 right')
    row.need(side)
    const candidate=parameter(row,'g'),layer=parameter(row,'layer')
    const g=candidate.value,j=layer.value
    need(g<G,candidate.at,'候选号须小于 candidates')
    need(j<k,layer.at,'层号须小于 k')
    const at=row.at()
    const {values}=row.list()
    need((values.length+1)/2===k-j,at,'本行应有 2(k−layer)−1 个正整数')
    const kind=isBan?'forbidden':'rows'
    const list=isBan?forbidden:rows
    locations.order.push([kind,list.length])
    locations[kind].push(row.loc)
    list.push([side,g,j,values])
  }
  return {doc,parsed:{source,mode,question:{mode,k,G,rows,forbidden},locations}}
}
export function parseSpectrumTableSource(source) { return read(source).parsed }
export function formatSpectrumTableSource(source) { return renderInput(read(source).doc) }

