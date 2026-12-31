// Render the replayed finite strategy and, separately, the actual cells of
// a single path. Identical item numbers in different slots stay clickable.
import {profileView} from './face-spectrum-profile-view.mjs'
import {keyLabel,slotLabel,addressLabel,stateName} from './face-spectrum-report.mjs'
import {product,unary} from './notation.mjs'

const id=i=>'#'+i
function termText(t){
  if(typeof t==='string')return t
  const [op,y,x]=t
  return typeof op==='number'?product(id(y),op,id(x)):unary(op,id(y),1)
}
export function faceSpectrumView(body,row,report,{el,button,group,grid,jump,follow}){
  if(report.profile)return profileView(body,row,report,{el,button,grid,follow})
  const info=report.faceSpectrum,{proof,expansion:path}=report.certificate.answers[0]
  const nodes=proof.proof.nodes,yes=proof.answer==='yes'
  const box=el('div','orbit-proof')
  box.dataset.faceSpectrum=proof.answer
  body.append(box)
  const note=(text,dest=box)=>dest.append(el('p','aside',text))
  note(info.rule)
  const link=(name,fn,hint=name)=>button(name,fn,'link',hint)
  function pages(dest,title,headings,items,line,open=false,initial=0){
    const wrap=group(title,items.length+' 项'),holder=el('div'),nav=el('div','axis-nav')
    wrap.open=open
    let start=0
    const prev=link('上一页',()=>show(start-6)),next=link('下一页',()=>show(start+6)),counter=el('span')
    if(items.length>6){nav.append(prev,counter,next);wrap.append(nav)}
    wrap.append(holder)
    dest.append(wrap)
    function show(n,select){
      start=6*Math.floor(n/6)
      const entries=items.slice(start,start+6).map((v,i)=>line(v,i+start))
      const table=grid(headings,entries.map(r=>r.map(v=>v instanceof Element?'':v)))
      entries.forEach((r,i)=>r.forEach((v,j)=>{
        const tr=table.tBodies[0].rows[i]
        if(v instanceof Element)tr.cells[j].append(v)
        if(i+start===select)tr.setAttribute('aria-current','true')
      }))
      prev.disabled=start===0;next.disabled=start+entries.length>=items.length
      counter.textContent=(start+1)+'–'+(start+entries.length)+' / '+items.length
      holder.replaceChildren(table)
    }
    show(initial)
    return n=>{
      wrap.open=true;show(n,n)
      holder.querySelector('tr[aria-current]')?.scrollIntoView({block:'nearest'})
    }
  }
  function request(name,address){
    const b=link(name,()=>follow(row,address),'将 read '+addressLabel(address)+' 写入当前稿并重新检查')
    b.dataset.read=addressLabel(address)
    return b
  }
  if(yes&&follow){
    const actions=el('div','axis-nav')
    if(!path)actions.append(request('写入 read 并展开根头部',[]))
    if(info.read)actions.append(link('定位 read',()=>jump(info.read.line,info.read.column)))
    if(path?.address.length)actions.append(request('回到上一级',path.address.slice(0,-1)),request('回到根',[]))
    box.append(actions)
  }
  if(path){
    const {heads,address,terms}=path
    const n=heads.length-1,last=heads[n],axes=info.axes[n]
    const items=[],axesLabel=a=>a.map(([side,k])=>(side==='left'?'左':'右')+' '+k).join('，')
    for(const [side,k] of axes)for(let i=0;i<2*k-1;i++)items.push([side,i])
    note('当前头部 · '+stateName(info,last.at[0])+' · '+axesLabel(axes)+'。项号按本次展开的项表编排。')
    let point
    const term=i=>link(id(i),()=>point(i),'查看 '+id(i)+' 的直接输入')
    const jumpers=el('div','axis-nav')
    jumpers.append(el('span','','主项'),term(last.main))
    last.picks.forEach((p,index)=>{
      const label=last.picks.length===1?(axes.length===2?'共用候选':'候选'):index?'右候选':'左候选'
      jumpers.append(el('span','',label),term(p))
    })
    box.append(jumpers)
    if(follow)note('选择“进入”会更新当前稿的 read 地址，重新检查全部位置。')
    pages(box,'当前头部的协调胞',['位置','项号','下一步'],items,([side,slot],i)=>[
      slotLabel(side,slot),term(last.cells[i]),follow?request('进入',address.concat([[side,slot]])):''
    ],true)
    pages(box,'沿地址读取的各个头部',['步','所在位置','轴号','主项'],heads,(h,i)=>[
      i,i?slotLabel(...address[i-1]):'根',axesLabel(info.axes[i]),term(h.main)
    ],false,n)
    point=pages(box,'展开所用的项',['项号','表达式','直接输入'],terms,(t,i)=>{
      const inputs=el('div','face-links')
      if(typeof t!=='string')for(const k of t.slice(1))inputs.append(term(k))
      return [id(i),termText(t),inputs]
    })
  }
  const root=proof.question.root
  note('根状态为 '+stateName(info,root)+'。'+(yes?(proof.question.tails?
    '尾谱的宽度只用于检验各深度的取靶值，实际展开保留每一侧的全部位置。':''):
    '秩为 1 的记录没有合法输出。其余记录按严格下降的秩核对失败原因。'))
  if(!yes){
    pages(box,'删除记录',['秩','状态与输入'],nodes,n=>[n.rank,keyLabel(info,n.at)],true)
    return
  }
  const ix=new Map(nodes.map((node,i)=>[JSON.stringify(node.at),i]))
  const detail=el('div'),selectNode=i=>{
    const n=nodes[i],q=proof.question,r=n.at[0]
    const t=typeof r==='number'?null:q.tails[r[1]]
    const dest=el('div')
    note('节点 '+i+' · '+keyLabel(info,n.at),dest)
    n.picks.forEach((pick,j)=>{
      const label=n.picks.length===1?'候选':j?'右候选':'左候选'
      const content=pick[0]==='B'?'用于提升的原值 '+pick[1]:keyLabel(info,[r,pick])
      note(label+' · '+content,dest)
    })
    const labels=[]
    for(const side of ['left','right']){
      if(t){
        if(t.sides==='both'||t.sides===side)
          for(let j=0;j<n.at[1][1];j++)labels.push((side==='left'?'左':'右')+' · 深度 '+j)
      }else{
        const list=q.rows[r][side]??[]
        for(let j=0;j<list.length;j++)labels.push(slotLabel(side,j))
      }
    }
    pages(dest,'节点 '+i+' 的后继',[t?'侧与代表深度':'位置','后继节点'],n.children,(c,j)=>{
      const k=ix.get(JSON.stringify(c))
      return [labels[j],link('节点 '+k,()=>{goto(k);selectNode(k)})]
    },true)
    detail.replaceChildren(dest)
  }
  const goto=pages(box,'见证图',['节点','状态与输入'],nodes,(n,i)=>[
    link('节点 '+i,()=>selectNode(i)),keyLabel(info,n.at)
  ],!path)
  box.append(detail)
  if(!path)selectNode(0)
}
