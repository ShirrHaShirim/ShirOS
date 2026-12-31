import {LIMITS} from './core.mjs'
import {bound,budget} from './proof-lines-data.mjs'
import {parseJudgments} from './judgment-source.mjs'

export function notation({T,tables},tick=()=>{},erase=false){
  const cache=new Map(),ctx=new Map([[0,'[]']])
  function term(id){
    tick()
    if(cache.has(id))return cache.get(id)
    const [d,x,y,z]=T.rows[id]
    let s
    if(d==='name')s=x
    else if(d==='M'&&erase&&x===0)s=term(z)
    else if(d==='M')s='compose('+term(y)+', '+term(z)+(x===1?'':', axis='+x)+')'
    else{
      let j=1,a=x
      while(j<LIMITS.axis&&T.rows[a][0]===d){tick();a=T.rows[a][1];j++}
      s=d+(j===1?'':'^'+j)+'('+term(a)+')'
    }
    bound(s.length<=LIMITS.source,'表达式超过源码容量。')
    cache.set(id,s)
    return s
  }
  const pair=(a,b)=>term(a)+' == '+term(b)
  function context(c){
    if(ctx.has(c))return ctx.get(c)
    const entries=[]
    let size=0
    for(let p=c;p;p=tables[p][0]){
      tick()
      const [,op,a,b]=tables[p]
      const t=op==='eq'?pair(a,b):term(a)
      bound((size+=t.length)<=LIMITS.source,'声明表超过源码容量。')
      entries.push(t)
    }
    const text='['+entries.reverse().join(', ')+']'
    ctx.set(c,text)
    return text
  }
  function judgment([c,op,a,b]){
    return op==='ok'?'ok '+context(c):context(c)+' : '+(op==='eq'?pair(a,b):'formed('+term(a)+')')
  }
  return {term,context,judgment}
}

export function renderJudgments(plan,calculus,goals,tick){
  const out=['judgments '+calculus],view=notation(plan,tick)
  let size=out[0].length
  for(const goal of goals){
    tick()
    const row=view.judgment(goal)
    bound((size+=row.length+1)<=LIMITS.source&&out.length<LIMITS.lines,'转换后的判断列超过源码容量。')
    out.push(row)
  }
  return out.join('\n')+(size<LIMITS.source&&out.length<LIMITS.lines?'\n':'')
}

export function formatJudgments(source){
  const tick=budget(),plan=parseJudgments(source,tick)
  // Keep user annotations. Do not silently change the number of judgments.
  if(/#|--|\/\//u.test(source))return source
  try{
    const text=renderJudgments(plan,plan.calculus,plan.rows.map(r=>r.goal),tick)
    parseJudgments(text,tick)
    return text
  }catch(e){
    if(e?.code==='limit'||e?.status==='exhausted')return source
    throw e
  }
}

const label={
  empty:'空表',extendName:'添加名字声明',extendEq:'添加同余声明',name:'引用末项名字',assumption:'引用末项同余',
  'direct.name':'直接引用名字','direct.assumption':'直接引用同余',weakTerm:'形成判断的弱化',weakEq:'同余判断的弱化',
  'form.s':'取源的形成','form.t':'取靶的形成','form.I':'恒等提升的形成','form.M':'复合的形成',
  'form.zero':'零阶复合的形成','value.zero':'零阶复合的取值','cong.zero':'零阶复合的相容性',
  refl:'自反性',symm:'对称性',trans:'传递性','cong.s':'取源的相容性','cong.t':'取靶的相容性',
  'cong.I':'恒等提升的相容性','cong.M':'复合的相容性','identity.s':'恒等提升的源','identity.t':'恒等提升的靶',
  'globe.s':'球状律（源）','globe.t':'球状律（靶）','main.s':'主层源','main.t':'主层靶',
  'shallow.s':'浅层源','shallow.t':'浅层靶'
}
export function recordNote([rule,p,refs],rows){
  const h=p.length?'，声明下标 '+p[0]:''
  const pre=refs.length?'，前提为判断 '+refs.join('、')+'（稿行 '+refs.map(n=>rows[n-1].line).join('、')+'）':'，无前提'
  return label[rule]+h+pre+'。'
}
export function gapNote(gaps,plan){
  const view=notation(plan)
  return gaps.map(({rule,repeated,missing})=>repeated!==undefined?
    '名字 '+view.term(repeated)+' 已在此前的声明中出现。':
    '使用“'+label[rule]+'”缺少前提 '+[...new Set(missing.map(view.judgment))].join('，')+'。').join('')
}
