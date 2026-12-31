// Display helpers only. Pass the owned, checked certificate, never a file.
// The small index stores one endpoint per encoded record, not the expansion.
import {bound,need,natural} from './proof-lines-data.mjs'
import {indexRuns} from './proof-lines-runs-address.mjs'
import {lineRuleTitle} from './proof-lines-display.mjs'
import {lineConclusion,lineWords} from './proof-lines-report.mjs'

export function runView(c){
  return indexRuns(c.contexts,c.steps,c.rows,()=>{})
}
function sourceAt(rows,n){
  let a=0,b=rows.length
  while(a<b){
    const m=(a+b)>>1
    if(rows[m][3]<n)a=m+1
    else b=m
  }
  const [start,last,kind]=rows[a],offset=start>65536?65536:0
  return {line:start-offset,lastLine:last-offset,builtin:offset!==0,kind}
}
export function inspectRunStep(c,index,n,words){
  need(natural(n)&&n>=1&&n<=index.length,'判断号须在 1 至 '+index.length+' 之间。')
  words??=lineWords(c.terms)
  const one=q=>{
    const record=index.record(q)
    const first=index.ends[record-1]+1,last=index.ends[record],raw=index.read(q)
    const v={number:q,record,first,last,...sourceAt(index.rows,q),raw,rule:lineRuleTitle(raw[0]),
      conclusion:lineConclusion(raw,words)}
    if(first<last){
      const [,to,[from],[base,ok]]=c.steps[record-1]
      v.span={from,to,base:index.ends[base],ok:index.ends[ok],previous:raw[2][0],current:raw[1]}
    }
    return v
  }
  const item=one(n)
  item.premises=item.raw[3].map(one)
  return item
}
export function describeRunStep(item){
  const line=x=>(x.builtin?'基础库 ':'')+(x.line?'L'+x.line:'开表')
  const part=x=>'K'+x.number+'  '+x.conclusion+'    '+x.rule+'  ['+x.raw[2].join(', ')+']  '+line(x)
  const out=[part(item)]
  if(item.span){
    const {from,to,base,ok,previous,current}=item.span
    out.push('记录 R'+item.record+'  连续弱化 K'+item.first+'–K'+item.last+'  Γ'+from+' → Γ'+to+
      '  起始判断 K'+base+'  终表合法 K'+ok,'本步 Γ'+previous+' → Γ'+current)
  }else out.push('记录 R'+item.record)
  if(item.premises.length)for(const x of item.premises)out.push('  前提 '+part(x))
  else out.push('  无前提')
  return out.join('\n')
}
export function renderRunText(c){
  const index=runView(c),words=lineWords(c.terms)
  const out=[];let used=0
  const add=s=>{
    used+=s.length+1
    bound(used<=16_777_216,'压缩文本超过显示容量。')
    out.push(s)
  }
  add('ShirLean 连续弱化记录')
  add(index.length+' 个基本判断，'+index.count+' 条记录，其中 '+index.spans+' 条连续弱化。')
  add('K 为展开后的判断号，R 为存储记录号。Γ 为声明表号，τ 为逐字项号。')
  add('连续弱化逐次通过一项声明。每一步引用前一判断和该步终表的合法性判断。')
  for(const [i,x] of words.entries())add('τ'+i+' = '+x)
  for(const [i,[op,p,x,y]] of c.contexts.entries()){
    const printed=op==='empty'?(p?'空表（局部）':'空表（全局）'):'Γ'+p+'，'+(op==='name'?words[x]:'('+words[x]+' ≡ '+words[y]+')')
    add('Γ'+i+' = '+printed)
  }
  let before=0,separation=0
  for(const [line,last,,end,roots] of c.rows){
    const b=line>65536?65536:0
    add('\n'+(line===0?'开表':(b?'基础库 ':'原稿 ')+'L'+(line-b)+(line===last?'':'–'+(last-b))))
    for(let n=before+1;n<=end;n++){
      const first=index.ends[n-1]+1,final=index.ends[n],record=c.steps[n-1],step=index.read(final)
      const head='  R'+n+'  K'+first
      if(first===final){
        add(head+'  '+lineConclusion(step,words)+'  '+lineRuleTitle(step[0])+' ['+step[2].join(', ')+'] '+
          (step[3].length?'由 '+step[3].map(q=>'K'+q).join('、'):'无前提'))
      }else{
        const [,to,[from],[base,ok]]=record
        add(head+'–K'+final+'  '+lineConclusion(step,words)+'  连续弱化 Γ'+from+' → Γ'+to+'  由 K'+
          index.ends[base]+' 起，终表合法 K'+index.ends[ok])
      }
    }
    if(roots.length)add('  本行依次核对 '+roots.map(q=>q?'K'+index.ends[q]:'分离表 '+(++separation)).join('、'))
    before=end
  }
  for(const [i,[,ctx,x,y,m]] of c.separations.entries()){
    add('分离表 '+(i+1)+' 在 Γ'+ctx+' 中分开 '+words[x]+' 与 '+words[y]+'。'+
      '表含 '+m.faces.length+' 个元素，'+m.lifts.length+' 条提升和 '+m.products.length+' 条复合。完整表见证书。')
  }
  return out.join('\n')+'\n'
}

