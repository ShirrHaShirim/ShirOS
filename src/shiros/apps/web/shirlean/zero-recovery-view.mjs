export const recoveryDrafts=[
  {title:'由两种表示恢复原式',
    source:'recoverZero\nfirst  s(I(a) @1 I(a)) @2 t(I(a) @1 I(a))\nsecond t(I(a) @1 I(a)) @2 s(I(a) @1 I(a))\n'},
  {title:'按两个固定轴恢复原式',
    source:'recoverZero axes 1 2\nfirst  s(I(a) @1 I(a))\nsecond s^2(I^2(a) @2 I^2(a))\n'},
  {title:'表示中输入不同的反例',
    source:'recoverZero\nfirst  s(I(a) @1 I(a))\nsecond t(I(a) @1 I(b))\n'}
]

export function recoveryView(detail,report,{el,button,grid,jump}){
  const r=report.recovery,yes=r.answer==='yes'
  const view=el('div','basis')
  view.dataset.recovery=r.answer
  function pair(title,text){
    const row=el('div','basis-item')
    row.append(el('strong','',title),el('code','',text))
    view.append(row)
  }
  function source(i,title,text){
    const row=el('div','basis-item')
    row.append(button(title,()=>jump(report.rows[i].line,report.rows[i].column),'link'),el('code','',text))
    view.append(row)
  }
  if(yes){
    pair('原式',r.original)
    if(r.zeros.length)view.append(grid(['原式位置','第一边界词','第二边界词'],r.zeros.map(z=>[z.address,z.first,z.second])))
    else view.append(el('p','aside','两个表示是同一个基本表达式。'))
  }else{
    pair('冲突位置',r.address)
    view.append(el('p','explain',r.reason))
    source(1,'第一表示',r.clash.first)
    source(2,'第二表示',r.clash.second)
    view.append(grid(['表示','最外层取面词','余式轴号'],r.clash.words.map((w,i)=>[i+1,w||'空词',r.clash.axes[i]])))
    if(r.trace.length)view.append(grid(['深度','构造','进入的输入'],r.trace.map(({op,child},i)=>[i,op,child])))
  }
  view.append(el('p','aside',r.scope+r.rule))
  detail.append(view)
}
