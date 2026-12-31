import {runView} from './proof-lines-runs-view.mjs'
import {lineConclusion,lineWords} from './proof-lines-report.mjs'
import {lineRuleTitle} from './proof-lines-display.mjs'

const cache=new WeakMap(),indexes=new WeakMap()
function wordsFor(c){
  if(!cache.has(c))cache.set(c,lineWords(c.terms))
  return cache.get(c)
}

// At most 16 records per open list, even for long chains of weakening.
export function lineProofView(body,row,report,{el,button,group,jump}){
  const c=report.certificate,word=wordsFor(c),size=16
  if(report.compact&&!indexes.has(c))indexes.set(c,runView(c))
  const index=indexes.get(c),rows=index?index.rows:c.rows
  const read=n=>index?index.read(n):c.steps[n-1]
  const block=el('div','proof-lines')
  const note=text=>el('p','aside',text)
  const link=(label,visit,hint)=>button(label,visit,'link',hint)
  function pages(label,length,show,host=block,open=false){
    if(!length)return null
    const details=group(label,length+' 项'),items=el('div','line-body')
    details.append(items);host.append(details)
    function view(i=0){
      const start=Math.floor(i/size)*size,end=Math.min(length,start+size)
      const controls=el('div','line-refs')
      if(start)controls.append(link('上一页',()=>view(start-size)))
      controls.append(el('small','',String(start+1)+'–'+end+' / '+length))
      if(end<length)controls.append(link('下一页',()=>view(end)))
      items.replaceChildren()
      if(length>size)items.append(controls)
      for(let j=start;j<end;j++)items.append(show(j))
      details.open=true
    }
    details.addEventListener('toggle',()=>{if(details.open&&!items.childElementCount)view()})
    if(open)view()
    return view
  }
  function position(n){
    let a=0,b=rows.length
    while(a<b){
      const mid=(a+b)>>1
      if(rows[mid][3]<n)a=mid+1
      else b=mid
    }
    const line=rows[a][0]
    if(line>65536)return el('small','','基础库 L'+(line-65536))
    if(!line)return el('small','','开表')
    return link('L'+line,()=>jump(line,1),'定位到原稿')
  }
  const focus=el('div','line-focus')
  function reveal(n){
    focus.replaceChildren(step(n,true))
    focus.scrollIntoView({block:'nearest'})
  }
  function step(n,selected=false){
    const record=read(n),[rule,ctx,parameters,reasons]=record
    const item=el('div','line-fact'),refs=el('div','line-refs')
    item.dataset.step=String(n)
    refs.append(el('strong','','K'+n),position(n),el('span','',lineRuleTitle(rule)))
    item.append(refs,el('code','',lineConclusion(record,word)))
    if(index){
      const k=index.record(n),first=index.ends[k-1]+1,last=index.ends[k]
      item.dataset.record=String(k)
      if(first<last){
        const [,to,[from]]=c.steps[k-1],nav=el('div','line-refs')
        nav.append(el('small','','R'+k+' · 连续弱化'),link('K'+first,()=>reveal(first),'查看首步'),
          el('span','','至'),link('K'+last,()=>reveal(last),'查看末步'),
          el('span','','Γ'+from+' → Γ'+to+' · 本步 Γ'+parameters[0]+' → Γ'+ctx))
        if(n>first)nav.append(link('前一步',()=>reveal(n-1)))
        if(n<last)nav.append(link('后一步',()=>reveal(n+1)))
        item.append(nav)
      }else refs.append(el('small','','R'+k))
    }
    const args=el('div','line-refs')
    args.append(link('Γ'+ctx,()=>{contexts(ctx);contextsHost.scrollIntoView({block:'nearest'})},'查看声明表'),
      el('small','','参数 ['+parameters.join(', ')+']'),el('small','',reasons.length?'前提':'无前提'))
    for(const p of reasons)args.append(link('K'+p,()=>reveal(p),'核对前提 K'+p))
    if(selected)args.append(link('收起',()=>focus.replaceChildren()))
    item.append(args)
    return item
  }
  const nonzero=row.roots.filter(Boolean),context=c.contexts
  if(index){
    const seek=el('div','line-refs'),number=el('input','line-number'),error=el('span','line-error')
    number.type='text';number.inputMode='numeric';number.maxLength=16;number.autocomplete='off'
    number.setAttribute('aria-label','展开判断号')
    number.placeholder='1–'+index.length
    error.setAttribute('role','alert')
    function locate(){
      const n=Number(number.value)
      if(!/^[1-9][0-9]*$/.test(number.value)||!Number.isSafeInteger(n)||n>index.length){
        error.textContent='判断号须在 1 至 '+index.length+' 之间。'
        focus.replaceChildren()
        return
      }
      error.textContent='';reveal(n)
    }
    number.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();locate()}})
    seek.append(el('span','','判断 K'),number,link('定位判断',locate),error)
    block.append(note(index.count+' 条记录，逐项核对 '+index.length+' 个判断。连续弱化 '+index.spans+' 段。'),seek)
  }
  block.append(focus)
  if(row.separation){
    const [,q,x,y,m]=c.separations[row.separation-1]
    block.append(note('在 Γ'+q+' 的条件下，'+word[x]+' 与 '+word[y]+' 在有限部分表中取值不同。分离只用于这个声明前缀。'))
    const assigned=[]
    for(let j=q;context[j][0]!=='empty';j=context[j][1])if(context[j][0]==='name')assigned.push(context[j][2])
    assigned.reverse()
    const facts=group('分离表 '+row.separation,m.faces.length+' 个元素')
    block.append(facts)
    for(const [title,rows,fields] of [
      ['名字赋值',m.names,i=>word[assigned[i]]+' ↦ '+m.names[i]],
      ['元素的源与靶',m.faces,i=>i+' ↦ ('+m.faces[i].join(', ')+')'],
      ['提升',m.lifts,i=>'I('+m.lifts[i][0]+') = '+m.lifts[i][1]],
      ['复合',m.products,i=>{const [k,v,u,z]=m.products[i];return 'compose('+v+', '+u+', axis='+k+') = '+z}]
    ])pages(title,rows.length,i=>el('code','',fields(i)),facts)
  }
  const contextsHost=el('div','line-contexts')
  const contexts=pages('声明表 Γ',context.length,i=>{
    const [kind,p,x,y]=context[i]
    const val=kind==='empty'?(p?'空表（局部）':'空表（全局）'):
      'Γ'+p+'，'+(kind==='name'?word[x]:word[x]+' ≡ '+word[y])
    return el('code','','Γ'+i+' = '+val)
  },contextsHost)
  pages('本行所引判断',nonzero.length,i=>{
    const n=nonzero[i],a=el('div','line-refs')
    a.append(link('K'+n,()=>reveal(n)),el('code','',lineConclusion(read(n),word)))
    return a
  },block,nonzero.length<=5)
  pages('逐行推导',Math.max(0,row.proofEnd-row.proofStart+1),i=>step(row.proofStart+i),block,true)
  block.append(contextsHost)
  pages('逐字项 τ',c.terms.length,i=>el('code','','τ'+i+' = '+word[i]))
  block.append(note('Γ、τ 从 0 编号，判断 K 从 1 编号。选取前提编号可查原判断，选取 L 可回到原稿。'))
  body.append(block)
}

