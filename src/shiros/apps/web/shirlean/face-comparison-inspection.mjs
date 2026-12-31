import {delayExample} from './face-comparison-drafts.mjs'
function record(t) {
  if(t[0]==='T')return '取靶 '+t[1]+' 次得 '+t[2]
  if(t[0]==='B')return '候选 '+t[1]
  if(t[0]==='C'&&t.length===2)return '叶 '+t[1]
  return t[1]+' → '+t[2]+' · '+(t[3]===null?'非叶':'叶 '+t[3])+' · 可达 '+(t[4].join('、')||'∅')
}
function higher({table,e}){
  const face=new Map(table.names.map((a,i)=>[a,table.t[i]]))
  return table.names.filter(a=>{
    for(let i=0;i<face.size;i++){
      if(a===e)return true
      a=face.get(a)
    }
    return false
  })
}
export function faceComparisonView(body,row,report,{el,button,grid,group,jump,follow}){
  const {faceComparison:info}=report
  const cert=report.certificate.answers[0].proof
  const q=cert.question,p=report.answer==='unbounded'?cert:cert.proof
  const box=el('div','orbit-proof')
  box.dataset.comparison=report.answer
  body.append(box)
  const note=s=>box.append(el('p','aside',s))
  const link=(s,fn)=>button(s,fn,'link')
  const bar=el('div','axis-nav')
  bar.append(link('左表根项',()=>jump(info.leftRoot,1)),link('右表根项',()=>jump(info.rightRoot,1)))
  if(report.delaySearchError)note(report.delaySearchError+' 当前可导出的是有限深度的比较证书。')
  note(info.rule)
  box.append(bar)
  function pages(title,columns,list,render,open=false,last=false){
    const block=group(title,list.length+' 项'),dest=el('div'),nav=el('div','axis-nav')
    let first=last?Math.floor((list.length-1)/5)*5:0
    const prev=link('上一页',()=>show(first-5)),next=link('下一页',()=>show(first+5)),pos=el('span')
    function show(i){
      first=i
      const rows=list.slice(i,i+5).map((v,j)=>render(v,i+j))
      dest.replaceChildren(grid(columns,rows))
      prev.disabled=i===0;next.disabled=i+rows.length===list.length
      pos.textContent=(i+1)+'–'+(i+rows.length)+' / '+list.length
    }
    block.open=open
    if(list.length>5){nav.append(prev,pos,next);block.append(nav)}
    block.append(dest);box.append(block)
    show(first)
  }
  if(follow&&report.answer!=='unbounded'){
    const wrap=group('查找预读层数无界的证书','有限搜索')
    wrap.dataset.delayTools='search'
    const controls=el('div','axis-nav')
    const number=(name,value)=>{
      const label=el('label','',name+' '),input=el('input')
      input.type='number';input.value=String(value);input.min='1';input.required=true
      input.setAttribute('aria-label',name);input.style.width='5em'
      label.append(input);controls.append(label);return input
    }
    const k=number('轴号上界',2),w=number('列宽',2)
    k.max='8192'
    const submit=button('查找证书',()=>{
      for(const v of [k,w])if(!v.reportValidity()||!Number.isSafeInteger(v.valueAsNumber))return
      follow(row,{delay:{maxAxis:k.valueAsNumber,width:w.valueAsNumber}})
    })
    submit.dataset.delaySearch='true'
    controls.append(submit)
    wrap.append(el('p','aside','给定轴号上界和列宽，查找一份排除所有统一预读上界的证书。'),controls)
    box.append(wrap)
  }
  if(follow&&report.answer==='unbounded'&&report.certificate.source!==delayExample)
    bar.append(link('核对有限深度的包含',()=>follow(row,{finite:true})))
  if(follow&&report.certificate.source===delayExample){
    const example=group('只在末层不同的两份输入','九值与十四值')
    const choose=el('div','axis-nav'),height=el('input')
    height.type='number';height.value='4';height.min='2';height.max='1000';height.step='1';height.required=true
    height.setAttribute('aria-label','检验高度')
    height.style.width='5em'
    const hint=el('p','aside','根取左侧第一轴，中间各层取右侧第一轴。末层共用候选，左侧取第一轴，右侧依次试第一轴和第二轴。')
    const action=report.answer==='unbounded'?link('核对有限深度的包含',()=>follow(row,{finite:true})):
      link('重放五行无界证书',()=>follow(row,{obstruction:true}))
    action.dataset.delayExample='true'
    choose.append(el('span','','高度'),height,action)
    const capacity=el('p','aside')
    const showLimit=()=>{
      capacity.textContent=height.valueAsNumber>566?
        '高度超过 566 时，部分例稿可能超过默认工作量或每篇 1000 行的上限。':''
      capacity.hidden=!capacity.textContent
    }
    height.addEventListener('input',showLimit)
    showLimit()
    example.append(choose,capacity,hint)
    for(const side of ['left','right']){
      const tests=el('div','axis-nav')
      for(const i of [0,1]){
        const b=link((side==='left'?'九值表':'十四值表')+' · 末层右轴 '+(i+1),()=>{
          if(!height.reportValidity()||!Number.isSafeInteger(height.valueAsNumber))return
          follow(row,{terminal:{h:height.valueAsNumber,i,side}})
        })
        b.dataset.terminal=side+i
        tests.append(b)
      }
      example.append(tests)
    }
    example.open=true
    box.append(example)
  }
  if(report.answer==='unbounded'){
    note('根行编号为 #'+p.root+'。终止检验允许各列分别引用秩较低的行。延长一步时，同一位置上的各列必须引用同一行，并保留各自的列号。')
    const token=t=>t===null?'∅':'#'+t
    pages('各行的排除条件',['行号','秩','左表输入','右表各列排除的输入'],p.rows,
      (v,i)=>['#'+i,String(v.rank),record(v.input),v.deny.map((list,j)=>j+' · '+(list.map(record).join(' / ')||'∅')).join(' | ')],true)
    function head(v,step){
      if(v.refs)return '引用 '+v.refs.map(token).join(', ')
      const label=v.head.mode==='same'?'共用':v.head.mode==='sep'?'分选':'单侧'
      const summary=[label+' '+v.picks.map(record).join(' / ')]
      for(const [k,text] of [['left','左'],['right','右']]){
        if(v.head[k])summary.push(text+' ['+v.head[k].map(x=>step?record(x[0])+' → '+token(x[1]):String(x)).join(', ')+']')
      }
      return summary.join(' · ')
    }
    pages('终止检验与延长一步',['行号','终止检验的节点','延长一步'],p.rows,
      (v,i)=>['#'+i,v.stop.map((x,j)=>j+' '+record(x.input)+' · '+head(x,false)).join(' | '),head(v.step,true)])
    return
  }
  if(report.answer==='yes'){
    note('左表和右表的位串依次给出各自的记录。1 表示该行含有相应的记录。次数大于 1 时，起始次数是该行开始适用的下界。')
    const dict=[...p.left.map((v,i)=>['左',i,record(v)]),...p.right.map((v,i)=>['右',i,record(v)])]
    const a=higher(q.left),b=higher(q.right)
    pages('次数为 1 时的位序',['表','位号','记录'],dict,x=>x.map(String))
    pages('次数为 1 时的封闭表',['行号','左表','右表'],p.F,
      (w,i)=>[String(i),w.slice(0,p.left.length),w.slice(p.left.length)],true)
    pages('较高次数的位序',['表','位号','取靶所得原值'],
      [...a.map((v,i)=>['左',i,v]),...b.map((v,i)=>['右',i,v])],x=>x.map(String))
    pages('较高次数的封闭表',['起始次数','左表','右表'],p.G,
      ([k,w])=>[String(k),w.slice(0,a.length),w.slice(a.length)],true)
    return
  }
  if(follow){
    const side=(id,label)=>{
      const b=link(label,()=>follow(row,{separation:id}))
      b.dataset.separation=id
      return b
    }
    bar.append(side('left','打开左表的完整见证'),side('right','打开右表的删除记录'))
  }
  note('根节点为 #'+info.root+'。每侧先列顶位置，再按深度依次列出源面和靶面的节点号。两份原稿在相同的未展开位置接入同一尾谱。')
  function children(head){
    if(!head)return '未展开'
    const text=head.mode==='same'?['共用候选']:head.mode==='sep'?['分别选取']:[]
    for(const [side,label] of [['left','左'],['right','右']]){
      const a=head[side]
      if(a)text.push(label+'轴 '+(a.length+1)/2+' ['+a.join(', ')+']')
    }
    return text.join(' · ')
  }
  pages('分离谱的有限截断',['编号','次数','左表输入及候选','各位置的后继','右表拒绝数'],p.nodes,
    (v,i)=>['#'+i,String(v.r),[v.input,...(v.picks??[])].map(record).join(' · '),
      children(v.head),String(v.reject.length)],true,true)
  pages('右表拒绝的记录',['编号','记录'],p.nodes,
    (v,i)=>['#'+i,v.reject.map(record).join(' / ')||'无'])
}
