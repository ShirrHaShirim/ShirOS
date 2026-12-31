// Z26, Z30–33. Numbering is local to the original manuscript. A term ID
// is a syntax reference only. Every premise is checked in the actual state.
import {bound,bug,CAPS} from './proof-lines-data.mjs'

const bare=g=>g.slice(1).join(',')
const key=g=>g.join(',')
const MAX_DICTIONARY_ROWS=Math.floor(1_400_010/3)

export function makeProblem(plan,tick){
  const {calculus,T,tables,rows}=plan,zero=calculus==='zero',direct=calculus==='direct'
  const last=rows.at(-1),path=[0,...last.path],q=path.length-1
  const target=[q,...last.goal.slice(1)],goalKey=key(target)
  const terms=T.rows.slice(),base=terms.length,index=new Map(T.map)
  const goals=[],goalIndex=new Map(),tags=[]
  const lookup=(...v)=>index.get(JSON.stringify(v))
  function put(...v){
    tick()
    const k=JSON.stringify(v),old=index.get(k)
    if(old!==undefined)return old
    bound(terms.length<CAPS.terms,'新增表达式超过查找容量。')
    const n=terms.length
    index.set(k,n);terms.push(v)
    return n
  }
  function face(d,w,j){
    for(let i=0;i<j&&w!==undefined;i++){tick();w=lookup(d,w)}
    return w
  }
  // The original proof was verified before entering here. Check membership
  // in the prefix spine and name freshness once, without assuming any
  // judgment at a later prefix is available in a particular search state.
  const decl=[null],seen=new Set(),a=new Set([goalKey,'0,ok']),roots=[...target.slice(2)]
  const r=new Set(),projectA=new Set()
  if(target[1]!=='ok')projectA.add(bare(target))
  function visit(u){
    const stack=[u]
    while(stack.length){
      tick()
      const x=stack.pop()
      if(seen.has(x))continue
      seen.add(x)
      const [op,p,y,z]=terms[x]
      if(op==='M')stack.push(y,z)
      else if(op!=='name')stack.push(p)
    }
  }
  for(let p=1;p<=q;++p){
    tick()
    const [parent,kind,u,v]=tables[path[p]]
    bug(parent===path[p-1],'末判断的前缀不连贯。')
    a.add(p+',ok')
    if(kind==='name'){
      bug(!seen.has(u),'已核验的扩张中出现重名。')
      decl.push(['term',u]);visit(u)
    }else{
      decl.push(['eq',u,v])
      for(const x of [u,v]){
        visit(x);roots.push(x);a.add((p-1)+',term,'+x);projectA.add('term,'+x)
      }
    }
  }
  const processed=new Set()
  while(roots.length){
    tick()
    const w=roots.pop()
    if(processed.has(w))continue
    processed.add(w);r.add('term,'+w)
    const [op,k,y,x]=terms[w]
    if(op==='name')continue
    if(op!=='M'){roots.push(k);continue}
    roots.push(y,x)
    let u=y,v=x
    for(let i=0;i<k;++i){
      tick()
      u=lookup('s',u);v=lookup('t',v)
      // Z30 forces each of these to have actually occurred in the input.
      bug(u!==undefined&&v!==undefined,'已核验的复合缺少接合所需的取面式。')
      r.add('term,'+u);r.add('term,'+v)
    }
    r.add('eq,'+u+','+v)
  }
  for(const k of projectA)r.delete(k)
  const initial=a.size+r.size
  function intern(g){
    const k=key(g)
    if(goalIndex.has(k))return goalIndex.get(k)
    bound(goals.length<MAX_DICTIONARY_ROWS,'查找所用判断超过容量。')
    const i=goals.length,b=bare(g)
    goals.push(g);goalIndex.set(k,i)
    // Exact and projected obligations are disjoint. Several judgments at
    // different tables can discharge the very same projected obligation.
    tags.push(a.has(k)?'a,'+k:r.has(b)?'r,'+b:undefined)
    return i
  }
  function missing(s){
    tick(1+s.length)
    const paid=new Set()
    for(const id of s)if(tags[id]!==undefined)paid.add(tags[id])
    return initial-paid.size
  }
  function localRows(s){
    const groups=[]
    for(const i of s){
      tick()
      const [p,op,u,v]=goals[i]
      let row=groups[p]
      if(!row){
        row={ok:false,rows:[],forms:new Set(),edges:[],byLeft:new Map()}
        groups[p]=row
      }
      if(op==='ok'){row.ok=true;continue}
      row.rows.push(i)
      if(op==='term')row.forms.add(u)
      else{
        row.edges.push([u,v])
        if(!row.byLeft.has(u))row.byLeft.set(u,[])
        row.byLeft.get(u).push(v)
      }
    }
    return groups
  }
  // Process a reachable state only. By Z30 every non-legality row has
  // its ok in this state. All permitted contexts are exactly prefixes.
  function* raw(s){
    const groups=localRows(s)
    for(let p=0;p<=q;++p){
      tick()
      const here=groups[p],prev=groups[p-1]
      if(!here?.ok){
        if(p===0)yield [0,'ok']
        else if(prev?.ok){
          const [kind,x,y]=decl[p]
          if(kind==='term'||(prev.forms.has(x)&&prev.forms.has(y)))yield [p,'ok']
        }
        // An absent prefix prevents all longer prefixes in this state.
        break
      }
      for(let h=direct?1:p;h>0&&h<=p;++h){
        tick()
        yield [p,...decl[h]]
      }
      if(!direct&&p)for(const i of prev.rows){tick();yield [p,...goals[i].slice(1)]}
      const {forms,edges,byLeft}=here
      for(const u of forms){
        tick()
        for(const d of ['s','t','I'])yield [p,'term',put(d,u)]
        yield [p,'eq',u,u]
      }
      for(const [u,v] of edges){
        tick()
        yield [p,'eq',v,u]
        for(const w of byLeft.get(v)||[]){tick();yield [p,'eq',u,w]}
        if(zero&&forms.has(u)&&forms.has(v))yield [p,'term',put('M',0,u,v)]
        let y=u,x=v,k=0
        while(terms[y][0]==='s'&&terms[x][0]==='t'){
          tick()
          y=terms[y][1];x=terms[x][1];k++
          if(forms.has(y)&&forms.has(x))yield [p,'term',put('M',k,y,x)]
        }
      }
      for(const u of forms){
        tick()
        const [op,a,b,c]=terms[u]
        if(op==='name')continue
        if(op==='M'){
          const left=byLeft.get(b),right=byLeft.get(c)
          if(!left||!right)continue
          for(const y of left)for(const x of right){
            tick()
            const v=lookup('M',a,y,x)
            if(forms.has(v))yield [p,'eq',u,v]
          }
        }else for(const y of byLeft.get(a)||[]){
          tick()
          const v=lookup(op,y)
          if(forms.has(v))yield [p,'eq',u,v]
        }
      }
      for(const u of forms){
        tick()
        const [d,x,,z]=terms[u]
        if(d==='M'&&zero&&x===0&&forms.has(z))yield [p,'eq',u,z]
        if(d!=='s'&&d!=='t')continue
        const [inner,a]=terms[x]
        if(inner==='I'&&forms.has(a))yield [p,'eq',u,a]
        if(inner===d&&forms.has(a)){
          const v=lookup(d,lookup(d==='s'?'t':'s',a))
          if(forms.has(v))yield [p,'eq',u,v]
        }
        // A left hand side such as ss(y ∘₂ x) also needs this test.
        let j=0,w=u
        while(terms[w][0]===d){tick();j++;w=terms[w][1]}
        const [kind,k,y,r]=terms[w]
        if(kind!=='M'||j>k||!forms.has(w)||!forms.has(r)||!forms.has(y))continue
        const v=j===k?face(d,d==='s'?r:y,k):lookup('M',k-j,face(d,y,j),face(d,r,j))
        if(forms.has(v))yield [p,'eq',u,v]
      }
    }
  }
  function* extensions(s){
    const known=new Set(s)
    for(const g of raw(s)){
      tick()
      const id=intern(g)
      if(!known.has(id)){known.add(id);yield id}
    }
  }
  return {path,target,terms,goals,initial,base,missing,extensions,
    isTarget:id=>key(goals[id])===goalKey}
}
