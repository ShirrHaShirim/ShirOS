// Presentation only. The caller gives an owned certificate already checked
// against the external source. Source rows and audit text are never replay data.
import {product,unary} from './notation.mjs'
import {installed} from './proof-lines-library-text.mjs'
import {lineRuleTitle} from './proof-lines-display.mjs'

const labels=new Map([
  [1,'语法等价 · 声明与同余规则'],[6,'取面形成'],[7,'箭胞的表示'],[8,'平行与反向'],[9,'球状公理'],
  [13,'沿边界复合'],[14,'主层边界'],[15,'浅层分配'],[17,'恒等提升'],
  [23,'有限呈示'],[24,'代换'],[45,'比较筒'],[261,'基本演算的可靠性'],
  [266,'基本运算的有限部分表'],[267,'有限部分表的延拓'],[268,'有限部分表中的分离']
])
const unnumbered=new Map([[261,'命题'],[266,'定义'],[267,'引理'],[268,'推论']])
const goals=new Set(['show','prove','check','apply','compare','separate','cylinder','have'])
const sourceLine=line=>line>65536?line-65536:line
const opRef=r=>r==='form.M'?13:r==='form.I'||r.startsWith('identity.')?17:r.startsWith('form.')?6:
  r.startsWith('globe.')?9:r.startsWith('main.')?14:r.startsWith('shallow.')?15:1
const perRow={arrow:[7,23],bridge:[7,8,23],assume:[23],apply:[24],cylinder:[45]}
export function lineWords(terms){
  const out=[]
  for(const [op,a,b,c] of terms){
    let text=op==='name'?a:op==='M'?product(out[b],a,out[c]):unary(op,out[a],1)
    if(op!=='name'&&text.length>112)text=op==='M'?product('⟦τ'+b+'⟧',a,'⟦τ'+c+'⟧'):unary(op,'⟦τ'+a+'⟧',1)
    out.push(text)
  }
  return out
}
export function lineConclusion(row,word){
  const [,c,,,[kind,x,y]]=row
  return kind==='ok'?'ok(Γ'+c+')':'Γ'+c+' ⊢ '+word[x]+(kind==='term'?' ↓':' ≡ '+word[y])
}
export function lineReport(source,c,summary,mode,index=null){
  const number=n=>index?index.ends[n]:n
  const words=lineWords(c.terms),rows=[],basis=[],sections=new Map()
  const original=source.split(/\r\n?|\n/u),library=installed.split('\n')
  const location=(line,last)=>line===0?'':(line>65536?library:original).slice(sourceLine(line)-1,sourceLine(last)).join('\n').trim()
  const section=(owner,header)=>{
    const line=sourceLine(owner),body={kind:'proof-lines',name:'',header:header||'当前呈示',line,
      builtin:owner>65536,conditions:[],calls:[],refs:[],goals:0,steps:0,separations:0,derivation:[]}
    const entry={body,refs:new Set(),rules:new Map()}
    sections.set(owner,entry);basis.push(body)
    return entry
  }
  const top=section(0,'当前呈示')
  let block=top,prev=0,negative=0,totalGoals=0,conditions=0
  const owner=[]
  for(const [i,[op,p]] of c.contexts.entries())owner[i]=op==='empty'?p:owner[p]
  for(const [i,[line,last,kind,stored,ids]] of c.rows.entries()){
    const end=number(stored),roots=index?index.rows[i][4]:ids
    const raw=location(line,last),builtin=line>65536
    if(kind==='theorem'||kind==='def')block=section(line,raw)
    const givens=[]
    for(let n=prev;n<stored;n++){
      const [tag,ctx]=c.steps[n],b=sections.get(owner[ctx])
      const width=number(n+1)-number(n),rule=width===1?tag:tag.slice(0,-4)
      b.refs.add(opRef(rule));b.body.steps+=width
      b.rules.set(rule,(b.rules.get(rule)||0)+width)
      if(rule==='extendEq'){
        const [,,x,y]=c.contexts[ctx],text=words[x]+' == '+words[y]
        b.body.conditions.push({line:sourceLine(line),text})
        givens.push(text);conditions++
      }
    }
    if(kind==='start'){prev=stored;continue}
    const sep=roots.includes(0)?++negative:0
    if(sep){
      for(const n of [261,266,267,268])block.refs.add(n)
      block.body.separations++
    }
    for(const n of perRow[kind]||[])block.refs.add(n)
    const goal=goals.has(kind)
    if(goal){block.body.goals++;if(!builtin)totalGoals++}
    if(builtin){
      // The single import row is selectable in the user's own document.
      // The local positions remain visible in the proof browser.
      rows.at(-1).proofEnd=end
      rows.at(-1).note='基础库中各声明从独立的空表开始。'
    }else{
      const start=rows.length?number(prev)+1:1
      const state=sep?'separated':givens.length?'given':kind==='cell'?'declared':
        ['let','return'].includes(kind)?'alias':'proved'
      const note=sep?'分离表 '+sep+' 的两端取值不同。':roots.length?
        '核验 '+roots.length+' 项，列出 '+(end-start+1)+' 个新判断。':end>=start?'列出 '+(end-start+1)+' 个新判断。':'此行没有新增判断。'
      rows.push({judgment:'proof-lines',line,last,column:1,raw,statement:raw,kind,state,note,givens,checks:[],
        proofStart:start,proofEnd:end,roots,separation:sep,goal,scope:block===top?'':block.body.header})
    }
    if(kind==='end')block=top
    prev=stored
  }
  if(!rows.length)rows.push({judgment:'proof-lines',line:1,last:1,column:1,raw:'空表',statement:'空表',kind:'start',state:'declared',note:'没有声明。',givens:[],checks:[],proofStart:1,proofEnd:1,roots:[1],separation:0,goal:false,scope:''})
  for(const {body,refs,rules} of sections.values()){
    body.refs=[...refs].sort((a,b)=>a-b).map(n=>({id:unnumbered.get(n)||'1.1.'+n,title:labels.get(n)}))
    body.derivation=[...rules].map(([r,count])=>lineRuleTitle(r)+' × '+count)
    body.result=body.steps+' 个基本判断'+(body.separations?'，另核 '+body.separations+' 张分离表':'')
  }
  const claim=(index?summary.records+' 条记录 · ':'')+summary.steps+' 个基本判断 · '+summary.contexts+' 张声明表'+
    (negative?' · '+negative+' 张分离表':'')
  const stats={goals:totalGoals,conditions,steps:summary.steps,separated:negative,terms:summary.terms}
  return {ok:true,mode,judgment:'proof-lines',status:mode==='check'?'derived':'verified',
    claim,summary:claim,lineProof:summary,stats,basis,rows,certificate:c}
}

