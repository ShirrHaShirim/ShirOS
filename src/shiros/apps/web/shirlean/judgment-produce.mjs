// Recover one ordered record. Premises need not occur in numerical order
// and different premise positions may cite the same line.
import {JUDGMENTS,parseJudgments} from './judgment-source.mjs'
import {budget} from './proof-lines-data.mjs'

export function recoverJudgments(source,options){
  const tick=budget(options),{calculus,rows,T,tables}=parseJudgments(source,tick)
  const direct=calculus==='direct',first=new Map(),edges=new Map(),steps=[]
  function present(...fields){
    tick()
    if(fields.includes(undefined))return undefined
    return first.get(fields.join(','))
  }
  function faces(op,x,n=1){
    while(n--&&x!==undefined){
      tick()
      x=T.map.get(JSON.stringify([op,x]))
    }
    return x
  }
  function occurs(path,target){
    const stack=[],seen=new Set()
    for(let i=0;i<path.length-1;++i){
      tick()
      stack.push(...tables[path[i]].slice(2))
    }
    while(stack.length){
      tick()
      const x=stack.pop()
      if(x===target)return true
      if(seen.has(x))continue
      seen.add(x)
      const [kind,p,q,r]=T.rows[x]
      if(kind==='M')stack.push(q,r)
      else if(kind!=='name')stack.push(p)
    }
    return false
  }
  // Conditional yields follow the book's order. The transitivity index
  // preserves the order of the earlier occurrences of the left endpoint.
  function* candidates({goal,path}){
    const [c,op,a,b]=goal,[parent,decl,x,y]=tables[c]
    const f=id=>present(c,'term',id),eq=(u,v)=>present(c,'eq',u,v)
    if(op==='ok'){
      if(!c)yield ['empty',[],[]]
      else if(decl==='eq')yield ['extendEq',[],[present(parent,'ok'),present(parent,'term',x),present(parent,'term',y)]]
      else if(!occurs(path,x))yield ['extendName',[],[present(parent,'ok')]]
      return
    }
    const formation=op==='term',ok=present(c,'ok')
    for(let h=direct?0:path.length-1;h>=0&&h<path.length;++h){
      tick()
      const [,kind,u,v]=tables[path[h]]
      if(u===a&&v===b&&kind===(formation?'name':'eq')){
        const rule=formation?'name':'assumption'
        yield [direct?'direct.'+rule:rule,direct?[h]:[],[ok]]
      }
    }
    if(!direct&&c)yield [formation?'weakTerm':'weakEq',[],[present(parent,...goal.slice(1)),ok]]
    const [d,p,q,r]=T.rows[a]
    if(formation){
      if(d==='M'&&p===0)yield ['form.zero',[],[f(r),f(q),eq(q,r)]]
      else if(d==='M')yield ['form.M',[],[f(r),f(q),eq(faces('s',q,p),faces('t',r,p))]]
      else if(d!=='name')yield ['form.'+d,[],[f(p)]]
      return
    }
    if(d==='M'&&p===0&&r===b)yield ['value.zero',[],[f(a),f(r)]]
    if(a===b)yield ['refl',[],[f(a)]]
    yield ['symm',[],[eq(b,a)]]
    for(const z of edges.get(c+','+a)??[]){
      tick()
      yield ['trans',[],[eq(a,z),eq(z,b)]]
    }
    const [e,l,m,n]=T.rows[b]
    if(d===e&&d!=='name'){
      if(d==='M'){
        if(p===l)yield [p===0?'cong.zero':'cong.M',[],[eq(q,m),eq(r,n),f(a),f(b)]]
      }else yield ['cong.'+d,[],[eq(p,l),f(a),f(b)]]
    }
    if(d!=='s'&&d!=='t')return
    const [inner,arg]=T.rows[p]
    if(inner===d&&b===faces(d,faces(d==='s'?'t':'s',arg)))
      yield ['globe.'+d,[],[f(arg),f(a),f(b)]]
    if(inner==='I'&&arg===b)yield ['identity.'+d,[],[f(arg),f(a),f(b)]]
    let j=0,z=a
    while(T.rows[z][0]===d){tick();++j;z=T.rows[z][1]}
    const [mul,k,left,right]=T.rows[z]
    if(mul!=='M'||j>k)return
    if(j===k){
      if(b===faces(d,d==='s'?right:left,k))
        yield ['main.'+d,[],[f(right),f(left),f(z),f(a),f(b)]]
    }else if(e==='M'&&l>0&&l===k-j&&m===faces(d,left,j)&&n===faces(d,right,j)){
      yield ['shallow.'+d,[],[f(right),f(left),f(z),f(a),f(b)]]
    }
  }
  for(const row of rows){
    tick()
    let hit
    for(const record of candidates(row)){
      tick()
      if(record[2].every(x=>x!==undefined)){hit=record;break}
    }
    if(!hit)break
    steps.push(hit)
    const id=row.goal.join(',')
    if(!first.has(id))first.set(id,steps.length)
    const [c,op,a,b]=row.goal
    if(op==='eq'){
      const k=c+','+a
      if(!edges.has(k))edges.set(k,[])
      edges.get(k).push(b)
    }
  }
  return {format:JUDGMENTS,source,steps,failed:steps.length===rows.length?0:steps.length+1}
}
