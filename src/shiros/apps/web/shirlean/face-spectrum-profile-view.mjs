import {logicalLines} from './syntax.mjs'
import {formatFaceSpectrumSource} from './face-spectrum-source.mjs'

export function profileSource(source,i,j){
  const line=[...logicalLines(source)].at(-1)
  const head=line.reader.tokens
  if(head[0].text!=='classify'||head.at(-2).text!=='at'||
     ![0,1,2].includes(i)||![0,1,2].includes(j)||!(i||j))
    throw new Error('无效的根项测试。')
  const rows=source.split(/\r\n?|\n/u).slice(0,line.line-1)
  const term=head.slice(1,-2).map(t=>t.text).join(' ')
  const state=['state test']
  if(i&&j)state.push('same')
  if(i)state.push(i===1?'left [rise]':'left [first]')
  if(j)state.push(j===1?'right [rise]':'right [first]')
  rows.push(state.join(' '))
  if(i===2||j===2)rows.push('state first left [first]')
  if(i===1||j===1)rows.push('tail rise left start=2 step=1')
  rows.push('root '+term+' in test')
  return formatFaceSpectrumSource(rows.join('\n'))
}
export function profileView(body,row,report,{el,button,grid,follow}){
  const {table,tests}=report.profile
  const box=el('div','orbit-proof')
  box.dataset.faceSpectrum='profile'
  body.append(box)
  const note=s=>box.append(el('p','aside',s))
  note(report.faceSpectrum.rule)
  note('行号表示左侧的要求，列号表示右侧的要求。某侧不在这组中或使用高轴时记 0。组内使用第一轴的侧，若进入其顶位置后至少有一侧使用第一轴，记 2，否则记 1。')
  const tab=grid(['左 ＼ 右','0','1','2'],table.map((a,i)=>[i,...a.map(x=>x?'有':'无')]))
  tab.dataset.profile='matrix'
  box.append(tab)
  note('根处每个候选组的坐标都须标为“有”。沿第 k 轴（k ≥ 2）进入深度 j 的位置时，除最深靶面外，下一步各侧的轴号还须大于 k−j。这两项条件一起判定强制性。')
  const result=grid(['已验坐标','呈示的结论','证书'],tests.map(t=>[
    '('+t.i+', '+t.j+')',t.answer==='yes'?'已证明':'不足以推出',
    t.nodes+(t.answer==='yes'?' 个节点':' 条删除记录')
  ]))
  result.dataset.profile='tests'
  box.append(result)
  note('表总含 (0, 0)。已证明的格子向左、向上都在表内，已排除的格子向右、向下都在表外。')
  if(!follow)return
  note('选择 (0, 0) 以外的任一格，可在新稿中单独检验相应的谱。')
  for(let i=0;i<3;i++)for(let j=0;j<3;j++){
    if(!i&&!j)continue
    const cell=tab.tBodies[0].rows[i].cells[j+1]
    const action=button(cell.textContent,()=>follow(row,{profile:[i,j]}),'link',
      '新建测试谱 ('+i+', '+j+')')
    action.dataset.probe=i+','+j
    cell.replaceChildren(action)
  }
}
