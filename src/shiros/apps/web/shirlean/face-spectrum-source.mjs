// The two name spaces are independent. All references, including references
// in unreachable states, are resolved before any search or proof is read.
import {logicalLines} from './syntax.mjs'
import {Issue,limit,LIMITS} from './core.mjs'

export const isFaceSpectrumSource=source=>isSheet(source,/^faceSpectrum(?=\s|$|#|--|\/\/|;)/u)
export const isFaceComparisonSource=source=>isSheet(source,/^faceComparison(?=\s|$|#|--|\/\/|;)/u)
export const isFaceProgramSource=source=>isFaceSpectrumSource(source)||isFaceComparisonSource(source)
function isSheet(source,pattern){
  if(typeof source!=='string')return false
  for(const line of source.slice(0,LIMITS.source).split(/\r\n?|\n/u)){
    const body=line.trimStart()
    if(body&&!/^(?:#|--|\/\/|;\s*(?:$|#|--|\/\/))/u.test(body))return pattern.test(body)
  }
  return false
}
function need(test,at,message){
  if(!test)throw new Issue('syntax',message,at)
}
function natural(r,label){
  if(label){r.need(label);r.assign()}
  const token=r.take(),s=token.text
  need(/^[0-9]+$/u.test(s),token,'这里需要自然数。')
  const n=Number(s)
  if(!Number.isSafeInteger(n))limit('数值超出可精确表示的整数范围',token)
  return n
}
function choice(r,values){
  const value=r.peek(),t=r.take()
  need(values.includes(value),t,'这里需要 '+values.join(' 或 ')+'。')
  return value
}
function readAddress(r){
  return r.list(()=>{
    const at=r.at(),side=choice(r,['left','right'])
    r.need('(')
    const slot=natural(r)
    r.need(')')
    return {at,side,slot}
  },'[',']')
}
function addressOf(q,path){
  let pos=q.root,axis=null
  return path.map(({at,side,slot})=>{
    if(typeof pos==='number'){
      const row=q.rows[pos]
      need(row[side],at,'当前状态没有这一侧。')
      need(slot<row[side].length,at,'位置号超出了这一侧的范围。')
      pos=row[side][slot]
    }else{
      const t=q.tails[pos[1]]
      need(t.sides==='both'||t.sides===side,at,'当前尾谱没有这一侧。')
      // Once the width exceeds all writable slots, its exact value is
      // immaterial here. Actual expansion has its own checked bounds.
      axis=axis??t.start
      need(Math.ceil(slot/2)<axis,at,'位置号超出了当前尾谱这一侧的范围。')
      axis=Math.min(Number.MAX_SAFE_INTEGER,axis+t.step)
    }
    return [side,slot]
  })
}
export function parseFaceSpectrumSource(source){
  const lines=[...logicalLines(source)],header=lines.shift()
  need(header,{},'缺少 faceSpectrum。')
  header.reader.need('faceSpectrum');header.reader.done()
  return faceBody(header,lines,source)
}
export function parseFaceComparisonSource(source){
  const [header,a,...body]=logicalLines(source)
  need(header,{},'缺少 faceComparison。')
  header.reader.need('faceComparison');header.reader.done()
  need(a,header,'请用 left 和 right 分别给出两张表。')
  a.reader.need('left');a.reader.done()
  const i=body.findIndex(line=>line.reader.peek()==='right')
  need(i>=0,body.at(-1)??a,'缺少以 right 开头的第二张表。')
  const b=body[i]
  b.reader.need('right');b.reader.done()
  const left=faceBody(a,body.slice(0,i),source,'左表')
  const right=faceBody(b,body.slice(i+1),source,'右表')
  const {line,column,last,raw}=header
  const places=[{line,column,last,raw,kind:'faceHeader',note:'比较左表和右表在各有限深度强制的逆谱。'},
    ...left.places,...right.places]
  const question={format:'shirlean.face-comparison/1',left:left.card,right:right.card}
  return {source,places,question,left,right,root:right.root}
}
function faceBody(header,lines,source,side){
  const q={names:[],s:[],t:[],J:[],M:[],rows:[]}
  const cells=new Map(),states=new Map(),values=[],pending=[],edges=[],tails=[]
  const places=[],rowNames=[],tailNames=[]
  let root,read,path,anchor,via,termText
  function ref(r){const at=r.at();return {at,name:r.name()}}
  function name(r){const v=ref(r);values.push(v);return v.name}
  function state(x){
    need(states.has(x.name),x.at,'未声明谱状态「'+x.name+'」。')
    return states.get(x.name)
  }
  function remember(line,kind,note){
    const {line:n,column,last,raw}=line
    places.push({line:n,column,last,raw,kind,note})
    return places.at(-1)
  }
  remember(header,'faceHeader',side?side+'的名字只在这张表内使用。':'分支逆谱。')
  function term(a,depth=0){
    if(depth>500)limit('展开次数后根项的嵌套过深',a.at)
    if(a.kind==='name'){values.push({at:a.at,name:a.name});return a.name}
    if(a.kind==='call')throw new Issue('syntax','根项只能使用表中的名字、源、靶、恒等提升和复合。',a.at)
    if(a.kind==='M'){
      if(!a.k)throw new Issue('unsupported','分支逆谱的根项只接受正轴复合。',a.at)
      return [a.k,term(a.y,depth+1),term(a.x,depth+1)]
    }
    let t=term(a.arg,depth+a.count)
    for(let i=0;i<a.count;i++)t=[a.kind,t]
    return t
  }
  for(const line of lines){
    const r=line.reader,at=r.at()
    if(side){
      need(!root,at,side+'的 root 必须放在这张表的末尾。')
      need(['cell','identity','compose','root'].includes(r.peek()),at,
        side+'只接受 cell、identity、compose 和 root。')
    }
    if(root){
      need(anchor===undefined,at,"classify 后不能另附状态或地址。")
      need(!read&&r.eat('read'),at,'root 后可以用一条 read 指定地址。')
      path=readAddress(r)
      read=remember(line,'faceRead','正证书沿所列地址逐步展开。')
    }else if(r.eat('cell')){
      const n=r.name()
      need(!cells.has(n),at,'取面表中的名字重复。')
      cells.set(n,q.names.length)
      q.names.push(n);q.J.push(null)
      r.need(':');q.s.push(name(r));r.need('->');q.t.push(name(r))
      remember(line,'faceData','依次给出 '+n+' 的源和靶。')
    }else if(r.eat('identity')){
      r.need('(');const a=name(r);r.need(')');r.need('=')
      pending.push({at,a,b:name(r)})
      remember(line,'faceData','恒等提升的取值。')
    }else if(r.eat('compose')){
      r.need('(');const b=name(r);r.need(',');const a=name(r);r.need(')');r.need('=')
      q.M.push([b,a,name(r)])
      remember(line,'faceData','先行 '+a+'，后行 '+b+'，沿第一轴复合。')
    }else if(r.peek()==='state'||r.peek()==='tail'){
      const tail=r.take().text==='tail',n=r.name()
      need(!states.has(n),at,'谱状态「'+n+'」重复。')
      if(tail){
        const sides=choice(r,['left','right','both']),spec={sides}
        if(sides==='both')spec.mode=choice(r,['same','sep'])
        spec.start=natural(r,'start');spec.step=natural(r,'step')
        need(spec.start>=2&&spec.step>=1,at,'尾谱的首轴至少为 2，步长至少为 1。')
        states.set(n,['tail',tails.length]);tails.push(spec);tailNames.push(n)
        remember(line,'faceState','从第 '+spec.start+' 轴开始，每层增加 '+spec.step+'。')
      }else{
        const row={},labels=[]
        if(r.peek()==='same'||r.peek()==='sep')row.mode=choice(r,['same','sep'])
        while(r.peek()){
          const side=choice(r,['left','right'])
          need(!row[side],at,'同一侧不能列出两次。')
          const children=r.list(()=>ref(r),'[',']')
          need(children.length%2===1,at,'每侧的后继数必须为正奇数。')
          labels.push((side==='left'?'左':'右')+'侧第 '+((children.length+1)/2)+' 轴')
          row[side]=[];edges.push([row[side],children])
        }
        need(labels.length,at,'每个状态至少给出一侧。')
        need(Boolean(row.mode)===(labels.length===2),at,'两侧同时出现时须在状态名后指定 same 或 sep。单侧省去此项。')
        states.set(n,q.rows.length);q.rows.push(row);rowNames.push(n)
        remember(line,'faceState',labels.join('，')+'。')
      }
    }else if(r.eat('classify')){
      need(!states.size,at,'classify 根据原表和根项自动构造测试谱，请省去 state 和 tail。')
      q.term=term(r.term());r.need('at');anchor=name(r)
      q.rows=[{left:[0]}];q.root=0
      root=remember(line,'apply','')
    }else if(r.eat('root')){
      const start=r.pos
      q.term=term(r.term())
      if(side){
        termText=r.tokens.slice(start,r.pos).map(x=>x.text).join(' ')
        r.need('at');anchor=name(r);r.need('via');via=name(r)
        root=remember(line,side==='左表'?'faceRoot':'apply',
          side+'的指定原值为 '+anchor+'，第一轴复合的左输入为 '+via+'。')
      }else{
        r.need('in')
        root=remember(line,'apply','')
        q.root=state(ref(r))
      }
    }else throw new Issue('syntax','这里需要 cell、identity、compose、state、tail、root 或 classify。',at)
    r.done()
  }
  need(root,lines.at(-1)??header,side?side+'应以 root 根项 at 原值 via 左输入 结束。':
    '请用 root 指定根项和谱状态，或用 classify 对根项分类。')
  need(cells.size,header,'取面表至少需要一个名字。')
  for(const x of values)need(cells.has(x.name),x.at,'取面表中没有名字「'+x.name+'」。')
  for(const {at,a,b} of pending){
    const i=cells.get(a)
    need(q.J[i]===null,at,'同一输入的恒等提升只能记录一次。')
    q.J[i]=b
  }
  if(side){
    const {names,s,t,J,M,term}=q
    const a=cells.get(anchor),b=cells.get(via)
    need(s[a]===anchor&&t[a]===anchor&&J[a]===anchor,root,
      side+'的 '+anchor+' 必须等于自身的源、靶和恒等提升。')
    need(s[b]===anchor&&t[b]===anchor&&M.some(([y,x,z])=>y===via&&x===anchor&&z===anchor),
      root,side+'中 '+via+' 的源和靶应为 '+anchor+'，且须列出 compose('+via+', '+anchor+') == '+anchor+'。')
    return {card:{table:{names,s,t,J,M},term,e:anchor,d:via},places,root,termText}
  }
  if(tails.length)q.tails=tails
  for(const [dst,refs] of edges)for(const x of refs)dst.push(state(x))
  const address=path&&addressOf(q,path)
  return {source,question:q,places,rowNames,tailNames,root,read,address,anchor}
}

export function formatFaceSpectrumSource(source){
  return formatFaceLines(source,parseFaceSpectrumSource(source))
}
export function formatFaceComparisonSource(source){
  return formatFaceLines(source,parseFaceComparisonSource(source))
}
function formatFaceLines(source,parsed){
  const lines=source.split(/\r\n?|\n/u)
  for(const {reader:r} of logicalLines(source)){
    const indent=parsed.left&&r.tokens.length>1?'  ':''
    const rows=new Map()
    for(const t of r.tokens){
      if(!rows.has(t.line))rows.set(t.line,[])
      rows.get(t.line).push(t)
    }
    let first=true
    for(const [n,tokens] of rows){
      const raw=lines[n-1],tail=raw.match(/(?:#|--|\/\/).*$/su)
      let pretty='',prev=''
      for(const {text:t} of tokens){
        const dense=/^[,;)\]]$/u.test(t)||prev==='['||prev==='('||t==='('&&prev!=='root'&&prev!=='classify'&&prev!==':'||
          (t==='='&&['start','step','axis','times'].includes(prev))||prev==='='&&/^\d/u.test(t)
        pretty+=(!pretty||dense?'':' ')+t
        prev=t
      }
      lines[n-1]=indent+(first?'':'  ')+pretty+(tail?' '+tail[0]:'')
      first=false
    }
  }
  return lines.join('\n').replace(/\n*$/u,'\n')
}