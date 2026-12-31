// Only verified reports reach this view. All certificate fields used for
// opening a copy have already been checked against the current source.
import {LIMITS} from './core.mjs'
export function judgmentTools(el,button,report,run,open,save,jump){
  const root=el('details','disclosure')
  root.id='shirlean-judgment-tools'
  const zero=report.calculus==='zero',a=report.analysis
  root.open=!!a
  const title=el('summary')
  title.append(el('span','',zero?'最短推导与正轴表示':'查找最短推导'))
  root.append(title)
  const body=el('div','judgment-tools')
  root.append(body)
  function numeric(parent,label,id,value,min,max){
    const holder=el('label'),input=el('input')
    input.id='shirlean-'+id
    input.type='number';input.min=min;input.max=max;input.step='1'
    input.required=true;input.value=String(value)
    input.inputMode='numeric';input.autocomplete='off'
    holder.append(el('span','',label),input)
    parent.append(holder)
    input.addEventListener('input',()=>input.setCustomValidity(''))
    return ()=>{
      const valid=/^(?:0|[1-9][0-9]*)$/.test(input.value)&&input.validity.valid
      if(!valid){
        input.setCustomValidity('请输入 '+min+' 至 '+max+' 的整数。')
        input.reportValidity()
        return null
      }
      return input.valueAsNumber
    }
  }
  function action(label,id,fn){
    const b=button(label,fn)
    b.id='shirlean-'+id
    return b
  }
  const n=report.stats.steps,isMin=a?.judgment==='judgment-minimum'
  if(a){
    const result=el('div','judgment-conclusion')
    result.dataset.outcome=isMin?a.status:'positive'
    if(isMin){
      const low=a.excludedThrough+1
      const label=a.status==='minimum'?'已证最短':a.status==='excluded'?'已排除界内推导':'已证长度范围'
      const count=low===a.length?String(low):low+'–'+a.length
      result.append(el('strong','',label+' · '+count+' 个判断'))
      const answer=a.within===true?'候选推导符合 '+a.bound+' 个判断的上限。':a.within===false?'在 '+a.bound+' 个判断以内无推导。':'能否在 '+a.bound+' 个判断以内完成推导，尚未判定。'
      result.append(el('p','','原推导含 '+n+' 个判断，候选推导含 '+a.length+' 个。'+answer))
      if(a.resource==='exhausted')result.append(el('p','judgment-limit',a.issue.message))
      result.append(action('打开候选副本','open-candidate',()=>open(a.status==='minimum'?'最短推导':'候选推导',a.candidate,report.certificate.proof)))
    }else{
      result.append(el('strong','','第 '+a.axis+' 轴 · 两份推导及对应位置已核验'))
      result.append(el('p','','原推导含 '+n+' 个判断，改写后含 '+a.after+' 个。'))
      result.append(action('打开改写副本','open-candidate',()=>open('第 '+a.axis+' 轴表示',a.target,report.certificate.to)))
    }
    result.append(action(isMin?'导出最短查找证书':'导出双稿证书','save-analysis',save))
    const detail=el('details','judgment-preview')
    detail.append(el('summary','',isMin?'查看候选推导':'查看逐行对应'))
    if(isMin){
      const lines=a.candidate.split(/\r\n?|\n/u)
      for(const s of lines)detail.append(el('code','',s))
    }else{
      for(const [i,n] of report.certificate.ends.entries()){
        const row=report.rows[i]
        const jumpTo=button('判断 '+(i+1)+' → '+n,()=>jump(row.line,row.column,true),'link','转到原稿第 '+row.line+' 行')
        detail.append(jumpTo)
      }
    }
    result.append(detail)
    body.append(result)
  }
  const search=el('div','judgment-fields')
  const bound=numeric(search,'判断数上限','minimum-bound',isMin?a.bound:n,0,n)
  const states=numeric(search,'展开状态上限','minimum-states',a?.maxStates??4096,0,Number.MAX_SAFE_INTEGER)
  const runSearch=action('查找最短推导','minimum',()=>{
    const b=bound()
    if(b===null)return
    const s=states()
    if(s!==null)run({mode:'minimum',options:{bound:b,maxStates:s}})
  })
  search.append(runSearch)
  body.append(search)
  if(zero){
    const row=el('div','judgment-fields')
    const axis=numeric(row,'正轴号','positive-axis',a?.axis??1,1,LIMITS.axis)
    row.append(action('用正轴表示零阶复合','positive',()=>{
      const k=axis()
      if(k!==null)run({mode:'positive',axis:k})
    }))
    body.append(row)
  }
  return root
}
