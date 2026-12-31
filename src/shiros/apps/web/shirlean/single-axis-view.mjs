export const axisGoalDrafts=[
  {title:'第 24 轴的混合取面',source:'axis-goal basic\n[a] : s^5(t^19((I^24(a) @24 I^24(a)))) == a\n'},
  {title:'第 4096 轴的紧凑推导',source:'axis-goal basic\n[a] : s^1(t^4095((I^4096(a) @4096 I^4096(a)))) == a\n'}
]

// Index only the verified blocks. Never expand their entire contents for display.
export function lookupAxisStep(c){
  let next=1
  const starts=c.blocks.map(([repeat,body])=>{
    const first=next
    next+=repeat*body.length
    return first
  })
  return step=>{
    if(!Number.isSafeInteger(step)||step<1||step>=next)return null
    let i=0,hi=starts.length
    while(i+1<hi){
      const j=Math.floor((i+hi)/2)
      if(starts[j]<=step)i=j
      else hi=j
    }
    const [repeat,body]=c.blocks[i],pos=step-starts[i]
    const k=Math.floor(pos/body.length),[rule,args,refs]=body[pos%body.length]
    const premises=refs.map(r=>typeof r==='number'?r:r[0]+k*r[2]*(r[1]==='+'?1:-1))
    return {step,block:i+1,repeat,iteration:k+1,rule,args,premises}
  }
}

export function constructionView(detail,row,report,{el,button,follow}){
  const {axis,faces,blocks,rows,terms,scope}=report.construction
  const lookup=lookupAxisStep(report.certificate)
  const view=el('div','judgment-tools')
  view.dataset.axisGoal=String(axis)
  const summary=el('div','judgment-conclusion')
  summary.append(el('strong','','第 '+axis+' 轴 · '+faces+' 次取面'),
    el('p','',blocks+' 个重复段，'+rows+' 个判断，'+terms+' 个不同的表达式。'))
  const form=el('div','judgment-tools'),label=el('label'),field=el('input'),current=el('div','judgment-conclusion')
  field.type='number';field.inputMode='numeric';field.min=1;field.max=rows;field.step=1
  field.id='shirlean-axis-step';field.value=String(rows)
  label.append(el('span','','判断号'),field)
  function show(n){
    const row=lookup(n)
    current.replaceChildren()
    delete current.dataset.proofStep
    if(!row){current.append(el('p','aside','请输入 1 至 '+rows+' 的整数。'));return}
    if(field.value!==String(n))field.value=String(n)
    current.dataset.proofStep=String(n)
    current.append(el('strong','','判断 '+n+' · '+row.rule+(row.args.length?' @'+row.args[0]:'')),
      el('p','','第 '+row.block+' 段，第 '+row.iteration+' 次，共 '+row.repeat+' 次。'))
    if(!row.premises.length)current.append(el('p','','无前提。'))
    for(const [j,h] of row.premises.entries()){
      const link=button('前提 '+(j+1)+' · 判断 '+h,()=>show(h),'link')
      link.dataset.premise=String(h)
      const item=el('div','judgment-premise')
      item.append(link)
      current.append(item)
    }
  }
  field.addEventListener('input',()=>show(/^[1-9][0-9]*$/u.test(field.value)?field.valueAsNumber:0))
  form.append(label,button('末判断',()=>show(rows)))
  show(rows)
  summary.append(form,current)
  if(rows<1000&&axis<=128){
    const a=button('展开为普通判断列',()=>follow(row,{expandGoal:true}))
    a.id='shirlean-expand-axis'
    summary.append(a)
    if(report.expansionIssue)summary.append(el('p','judgment-limit',report.expansionIssue))
  }else summary.append(el('p','aside','普通判断列含首行最多 1000 行，复合轴号最多为 128。'))
  summary.append(el('p','aside',scope))
  view.append(summary)
  detail.append(view)
}
