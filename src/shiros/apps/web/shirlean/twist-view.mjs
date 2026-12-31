export const twistDrafts=[
  {title:'相互到达的距离',source:'twist distance 1\nphi [1, 0, 1]\nfirst [2] []\nsecond [1] []\n'},
  {title:'扭转方程的正向配对',source:'twist forward\nphi [1, 2, 2]\nleft [0, 1]\nright [2, 0]\n'},
  {title:'扭转方程的共同后继',source:'twist common\nphi [1, 1]\nleft [1]\nright [0]\n'},
  {title:'扭转方程的反例',source:'twist forward\nphi [1, 1]\nleft [1]\nright [0]\n'},
  {title:'正负记录的扭转等价',source:'twist records\nphi [1, 1]\nfirst [0, 1] [1]\nsecond [1] []\n'},
  {title:'反向排列与距离',source:'twist map distanceEq\nphi [1, 2, 2]\npsi [1, 2, 2]\nbeta [2, 1, 0]\n'},
  {title:'单项检验遗漏的反例',source:'twist map distanceLe\nphi [1, 2, 2]\npsi [1, 2, 2]\nbeta [1, 0, 2]\n'},
  {title:'标记映射与正向最少未配数',source:'twist map nuLe\nphi [1, 1, 1]\npsi [1, 1]\nbeta [0, 1, 0]\n'}
]

const indices=xs=>'['+xs.join(', ')+']'
export function twistView(detail,report,{el,button,grid,jump}){
  const t=report.twist,yes=report.answer==='yes'
  const view=el('div','basis')
  view.dataset.twist=report.answer
  function pair(title,text,line){
    const row=el('div','basis-item')
    row.append(line?button(title,()=>jump(report.rows[line].line,report.rows[line].column),'link'):
      el('strong','',title),el('code','',text))
    view.append(row)
  }
  view.append(el('p','explain',report.summary))
  function part(label,w){
    pair(label,'未配位置　左 '+w.u+'，右 '+w.v)
    if(w.rows.length)view.append(grid(['左下标','标记','迭代次数','右下标','标记'],w.rows))
    else view.append(el('p','aside','这份部分配对没有使用任何位置。'))
    pair('封闭标记表',indices(w.labels))
    pair('表内左下标',indices(w.from))
    pair('表内右下标',indices(w.to))
    pair('计数等式',w.from.length+' = '+w.to.length+' + '+w.u)
  }
  function evaluate(value){
    const {ab,ba}=value
    if(ba)pair('距离',ab.u+' + '+ba.u+' = '+value.value)
    else pair('最少未配数',String(ab.u))
    part('A → B',ab)
    if(ba)part('B → A',ba)
  }
  if(t.map){
    const m=t.map
    pair('源的后继表',report.rows[1].raw,1)
    pair('目标的后继表',report.rows[2].raw,2)
    pair('标记映射',report.rows[3].raw,3)
    if(yes){
      pair(m.distance?'已核对的有序三元组数':'已核对的有序对数',String(m.count))
      for(const [label,rows] of [['源的轨道',m.source],['目标的轨道',m.target]]){
        view.append(el('strong','',label))
        if(rows.length)view.append(grid(['起点','进入周期前的步数','周期长','周期首项'],rows))
        else view.append(el('p','aside','标记表为空。'))
      }
    }else{
      for(const [label,L,R,value] of [['映射前',m.L,m.R,m.before],['映射后',m.M,m.N,m.after]]){
        view.append(el('strong','',label))
        pair('正列 A',indices(L))
        pair('正列 B',indices(R))
        evaluate(value)
      }
    }
    view.append(el('p','aside',t.scope+t.rule))
    detail.append(view)
    return
  }
  pair('后继表',report.rows[1].raw,1)
  const records=t.kind==='records'||t.kind==='distance'
  if(records){
    pair('第一份记录',report.rows[2].raw,2)
    pair('第二份记录',report.rows[3].raw,3)
  }
  pair('左列 A',indices(t.A),records?0:2)
  pair('右列 B',indices(t.B),records?0:3)
  if(t.distance){
    evaluate(t.distance)
  }else if(yes){
    if(t.pairs.length){
      view.append(grid(['左下标','标记','次数','右下标','标记','次数'],t.pairs))
      view.append(el('p','aside','下标从 0 开始。每行两侧的标记分别迭代所列次数后相等。'))
    }else view.append(el('p','aside','两列都是空列，空位置表给出配对。'))
    pair('方程',t.mode==='forward'?'A ⊔ φH ≈ B ⊔ H':'A ⊔ φH ⊔ K ≈ B ⊔ H ⊔ φK')
    pair('附加列长','H = '+t.H+(t.mode==='common'?'，K = '+t.K:''))
  }else if(t.cut){
    pair('闭合标记表',indices(t.cut.labels))
    pair('左列中的下标',indices(t.cut.left))
    pair('右列中的下标',indices(t.cut.right))
  }
  view.append(el('p','aside',t.scope+t.rule))
  detail.append(view)
}
