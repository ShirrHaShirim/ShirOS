// Untrusted translation. The checker does not depend on this module.
// No EM/PM forest node, precomputed face or seam survives as an axiom.
import {installed} from './proof-lines-library-text.mjs'
import {RUN_FORMAT as FORMAT} from './proof-lines-runs-address.mjs'
import {CAPS,bug,bound} from './proof-lines-data.mjs'

const key=(k,y,x)=>k+','+y+','+x
const opposite=d=>d==='s'?'t':'s'
class Builder{
  separations=[];shared=new Map();steps=[];rows=[];roots=[];ok=[];scopes=[];weakCache=new Map();lineage=new Map()
  constructor(plan,tick){
    this.plan=plan
    this.T=plan.terms
    this.t=this.T.rows
    this.tick=tick
  }
  u(d,x,n=1){return this.T.face(d,x,n)}
  mul(k,y,x){return this.T.mul(k,y,x)}
  push(r,p,pre,v,c=this.c){
    this.tick(1+pre.length)
    const key=JSON.stringify([r,c,p,pre])
    if(this.shared.has(key))return this.shared.get(key)
    bound(this.steps.length<CAPS.steps,'压缩记录超过 '+CAPS.steps+' 条。')
    const n=this.steps.push([r,c,p,pre,v])
    this.shared.set(key,n)
    return n
  }
  out(n){return this.steps[n-1][4]}
  eq(r,p,pre,a,b){return this.push(r,p,pre,['eq',a,b])}
  context(c,args){
    const decl=this.plan.contexts[c],[op,parent]=decl
    const r=op==='empty'?'empty':op==='name'?'extendName':'extendEq'
    const n=this.push(r,op==='empty'?[]:decl.slice(1),args,['ok'])
    this.ok[c]=n
    this.scopes[c]=op==='empty'?{forms:new Map(),guards:new Map(),names:[],hyps:[]}:this.scopes[parent]
    return n
  }
  // Cache the latest endpoint for this exact evidence, not merely
  // the same proposition. Earlier endpoints can still be cited directly.
  weaken(n){
    this.tick()
    const origin=this.lineage.get(n)??n, to=this.c
    n=this.weakCache.get(origin)??origin
    const from=this.steps[n-1][1]
    if(from===to)return n
    bug(this.scopes[to]===this.scopes[from],'弱化跨越了作用域。')
    let c=to,length=0
    while(c!==from){
      this.tick()
      const [tag,parent]=this.plan.contexts[c]
      bug(tag!=='empty','找不到原判断的声明前缀。')
      c=parent;length++
    }
    const v=this.out(n)
    const rule=(v[0]==='term'?'weakTerm':'weakEq')+(length===1?'':'Span')
    const end=this.push(rule,[from,...v.slice(1)],[n,this.ok[to]],v,to)
    this.weakCache.set(origin,end)
    this.lineage.set(end,origin)
    return end
  }
  form(x){
    const cache=this.s.forms
    this.tick()
    let n=cache.get(x)
    if(n!==undefined&&this.steps[n-1][1]!==this.c&&['s','t','I'].includes(this.t[x][0]))n=undefined
    if(n!==undefined)n=this.weaken(n)
    else{
      const [op,a,b,d]=this.t[x]
      bug(op!=='name','缺少名字引用。')
      if(op==='M'){
        const left=this.form(b),right=this.form(d),guard=this.guard(a,b,d)
        n=this.push('form.M',[a,b,d],[right,left,guard],['term',x])
      }else n=this.push('form.'+op,[a],[this.form(a)],['term',x])
    }
    cache.set(x,n)
    return n
  }
  guard(k,y,x){
    // The extra table products are obtained by stripping a common string
    // of faces from a product whose exact seam has already been proved.
    let h=k,v=y,w=x
    const guards=this.s.guards
    while(!guards.has(key(h,v,w))){
      this.tick()
      const [a,b]=this.t[v],[d,e]=this.t[w]
      bug((a==='s'||a==='t')&&a===d&&h<CAPS.axis,'未找到浅层复合的原接合。')
      v=b;w=e;h++
    }
    const root=this.weaken(guards.get(key(h,v,w)))
    if(h===k)return root
    // s^k y ≡ s^h v ≡ t^h w ≡ t^k x. Mixed words are reduced by 1.1.9.
    const l=this.normalize('s',y,k,h-k),r=this.normalize('t',x,k,h-k)
    let n=root
    if(l)n=this.trans(l,n)
    if(r)n=this.trans(n,this.symm(r))
    guards.set(key(k,y,x),n)
    return n
  }
  refl(x){return this.eq('refl',[x],[this.form(x)],x,x)}
  symm(n){
    const [,a,b]=this.out(n)
    if(this.compact){
      if(a===b)return n
      if(this.steps[n-1][0]==='symm')return this.steps[n-1][3][0]
    }
    return this.eq('symm',[a,b],[n],b,a)
  }
  trans(i,j){
    const [,a,b]=this.out(i),[,v,c]=this.out(j)
    bug(b===v,'传递中项未对齐。')
    if(this.compact){
      if(a===b)return j
      if(b===c)return i
      if(a===c)return this.refl(a)
    }
    return this.eq('trans',[a,b,c],[i,j],a,c)
  }
  chain(...ids){return ids.reduce((i,j)=>this.trans(i,j))}
  unary(d,i){
    const [,a,b]=this.out(i),l=this.u(d,a),r=this.u(d,b)
    if(this.compact&&l===r)return this.refl(l)
    return this.eq('cong.'+d,[a,b],[i,this.form(l),this.form(r)],l,r)
  }
  binary(k,i,j){
    const [,y,w]=this.out(i),[,x,v]=this.out(j),l=this.mul(k,y,x),r=this.mul(k,w,v)
    if(this.compact&&l===r)return this.refl(l)
    return this.eq('cong.M',[k,y,w,x,v],[i,j,this.form(l),this.form(r)],l,r)
  }
  axiom(tag,d,x){
    const id=tag==='identity',l=this.u(d,this.u(id?'I':d,x)),r=id?x:this.u(d,this.u(opposite(d),x))
    return this.eq(tag+'.'+d,[x],[this.form(x),this.form(l),this.form(r)],l,r)
  }
  boundary(d,z,j){
    const [,k,y,x]=this.t[z],sh=j<k
    const l=this.u(d,z,j)
    const r=sh?this.mul(k-j,this.u(d,y,j),this.u(d,x,j)):this.u(d,d==='s'?x:y,k)
    return this.eq((sh?'shallow.':'main.')+d,sh?[k,j,y,x]:[k,y,x],
      [this.form(x),this.form(y),this.form(z),this.form(l),this.form(r)],l,r)
  }
  // Returns no step for literal identity, otherwise a proof that d^k u
  // equals the pure word of length k+n on the remainder of u.
  normalize(d,u,k,n){
    let total=null
    for(let j=0;j<n;j++){
      this.tick()
      const [op,x]=this.t[u]
      bug(op==='s'||op==='t','混合面词的长度不符。')
      if(op!==d){
        let piece=this.symm(this.axiom('globe',d,x))
        for(let i=1;i<k;i++)piece=this.unary(d,piece)
        total=total?this.trans(total,piece):piece
      }
      k++;u=x
    }
    return total
  }
  faces(a,b){
    if(a===b)return this.refl(a)
    const [d,u]=this.t[a],[e,v]=this.t[b]
    bug((d==='s'||d==='t')&&d===e,'面词的最外层不同。')
    let x=u,y=v,j=0
    while(x!==y){
      this.tick()
      const [p,m]=this.t[x],[q,n]=this.t[y]
      bug((p==='s'||p==='t')&&(q==='s'||q==='t'),'面词没有共同的起点。')
      ++j;x=m;y=n
    }
    const left=this.normalize(d,u,1,j),right=this.normalize(d,v,1,j)
    return left?(right?this.trans(left,this.symm(right)):left):this.symm(right)
  }
  // Every B row is discharged as an equality d(z)=a on the actual term.
  edge(d,z,a){
    const left=this.u(d,z)
    if(left===a)return this.refl(left)
    if(this.t[z][0]==='I')return this.axiom('identity',d,this.t[z][1])
    if(this.t[z][0]!=='M')return this.faces(left,a)
    const n=this.boundary(d,z,1),r=this.out(n)[2]
    if(r===a)return n
    const [op,k,y,x]=this.t[r],[op2,h,v,w]=this.t[a]
    if(op!=='M')return this.trans(n,this.faces(r,a))
    bug(op2==='M'&&k===h,'浅层代表复合的轴号不同。')
    return this.trans(n,this.binary(k,this.faces(y,v),this.faces(x,w)))
  }


  program(action,f,evidence){
    const {B,G,H,M,D,N}=f
    const values=new Map()
    const id=t=>{
      if(values.has(t))return values.get(t)
      const v=t.op==='name'?this.T.put('name',t.name):
        t.op==='M'?this.mul(t.k,id(t.a),id(t.b)):this.u(t.op,id(t.a))
      values.set(t,v);return v
    }
    const node=i=>id(D[i])
    this.tick(N.length+H.length+1)
    bug(!f.query&&node(f.left)===action.out[1]&&node(f.right)===action.out[2]&&
      N.length===this.s.names.length&&H.length===this.s.hyps.length,'原查询与待证判断或声明前缀不相符。')
    for(const [i,[,t]] of N.entries())
      bug(node(t)===this.s.names[i],'原声明名次序不相符。')
    for(const [i,[a,b]] of H.entries()){
      const [,x,y]=this.out(this.s.hyps[i])
      bug(node(a)===x&&node(b)===y,'原同余声明与声明表不相符。')
    }
    if(action.kind==='compare'&&evidence?.model){
      this.separations.push([action.line,action.c,action.out[1],action.out[2],evidence.model])
      return 0
    }
    bug(Array.isArray(evidence?.proof),'自动义务没有给出同余证明。')
    const seq=[]
    // Only build the component(s) of each P which will be used by the
    // resulting E proof. Dependencies still refer to the original program.
    const used=new Uint8Array(evidence.proof.length)
    used[used.length-1]=3
    for(let j=used.length-1;j>=0;--j){
      this.tick()
      const [r,x,y]=evidence.proof[j]
      if(r==='source'||r==='target')used[x]|=r==='source'?1:2
      else if(r==='sym'||r==='trans'){
        used[x]|=used[j];if(r==='trans')used[y]|=used[j]
      }else if(r==='forget'||r==='I'||r==='M'){
        used[x]|=3;if(r==='M')used[y]|=3
      }
    }
    this.compact=true
    const eq=n=>{const e=seq[n];bug(e?.kind==='E','原指令需要同余。');return e.i}
    const par=n=>{const p=seq[n];bug(p?.kind==='P','原指令需要平行。');return p}
    const E=i=>({kind:'E',i})
    const P=fn=>({kind:'P',s:used[seq.length]&1?fn('s'):0,t:used[seq.length]&2?fn('t'):0})
    const bnd=(d,i)=>this.edge(d,node(B[i][0]),node(B[i][d==='s'?1:2]))
    for(const [op,p,q,r,v] of evidence.proof){
      this.tick()
      let o
      switch(op){
        case 'hyp':o=E(this.weaken(this.s.hyps[p]));break
        case 'formed':{
          const [,k,y,x]=this.t[node(G[p][2])]
          o=E(this.guard(k,y,x));break
        }
        case 'refl':o=E(this.refl(node(p)));break
        case 'same':o=P(d=>this.refl(this.u(d,node(p))));break
        case 'sym':o=seq[p].kind==='E'?E(this.symm(eq(p))):
          P(d=>this.symm(par(p)[d]));break
        case 'trans':o=seq[p].kind==='E'?E(this.trans(eq(p),eq(q))):
          P(d=>this.trans(par(p)[d],par(q)[d]));break
        case 'forget':o=P(d=>this.unary(d,eq(p)));break
        case 'globe':{
          const a=bnd('s',p),b=bnd('t',p),z=node(B[p][0])
          const one=d=>{
            const g=this.axiom('globe',d,z)
            return this.chain(this.symm(this.unary(d,a)),d==='s'?g:this.symm(g),this.unary(d,b))
          }
          o=P(one);break
        }
        case 'source':case 'target':{
          const d=op==='source'?'s':'t'
          o=E(this.chain(this.symm(bnd(d,q)),par(p)[d],bnd(d,r)));break
        }
        case 'I':o=E(this.unary('I',eq(p)));break
        case 'M':bug(M[r][0]===M[v][0],'不能跨轴使用复合同余。')
          o=E(this.binary(M[r][0],eq(p),eq(q)));break
        default:bug(false,'原程序含未支持的指令。')
      }
      seq.push(o)
    }
    this.compact=false
    const result=eq(seq.length-1)
    if(action.seam?.[0]>0)this.s.guards.set(key(...action.seam),result)
    return result
  }
  instantiate(action){
    // Substitute through the already expanded derivation. Its name references
    // are replaced by proofs of the actual arguments; assumptions are replaced
    // by the separate checks in the caller. No new inference form is emitted.
    const env=new Map(),mapped=new Map()
    for(const [src,dst] of action.premises){
      const i=this.roots[src],j=this.roots[dst]
      mapped.set(i,j)
      if(this.steps[i-1][0]==='name')env.set(this.out(i)[1],this.out(j)[1])
    }
    const term=i=>{
      this.tick()
      if(env.has(i))return env.get(i)
      const [op,a,b,c]=this.t[i]
      bug(op!=='name','定理代入漏了一个原始名字。')
      const t=op==='M'?this.mul(a,term(b),term(c)):this.u(op,term(a))
      env.set(i,t);return t
    }
    const goal=this.roots[action.goal],pending=[goal]
    while(pending.length){
      this.tick()
      const n=pending.at(-1)
      if(mapped.has(n)){pending.pop();continue}
      const [r,,p,pre,[kind,...v]]=this.steps[n-1]
      bug(!['name','assumption','empty','extendName','extendEq'].includes(r),'定理引用没有实参。')
      const weak=['weakEq','weakTerm','weakEqSpan','weakTermSpan'].includes(r)
      const sub=weak?pre.slice(0,1):pre
      const missing=sub.find(i=>!mapped.has(i))
      if(missing!==undefined){pending.push(missing);continue}
      if(weak)mapped.set(n,mapped.get(pre[0]))
      else{
        const skip=r.startsWith('shallow.')?2:r.startsWith('main.')||r.endsWith('.M')?1:0
        const params=[...p.slice(0,skip),...p.slice(skip).map(term)]
        mapped.set(n,this.push(r,params,pre.map(i=>mapped.get(i)),[kind,...v.map(term)]))
      }
      pending.pop()
    }
    return mapped.get(goal)
  }
  manual(a,refs){
    const [,x]=a.out,rule=a.rule,d=rule.at(-1)
    if(rule==='refl')return this.refl(x)
    if(rule==='symm')return this.symm(refs[0])
    if(rule==='trans')return this.trans(...refs)
    if(rule==='cong.M')return this.binary(this.t[x][1],...refs)
    if(rule.startsWith('cong.'))return this.unary(d,refs[0])
    if(rule.startsWith('identity.')||rule.startsWith('globe.'))
      return this.axiom(rule.split('.')[0],d,this.t[this.t[x][1]][1])
    return this.boundary(d,this.t[x][1],1)
  }
  *run(){
    for(const row of this.plan.rows){
      const ids=[]
      for(let i=row.start;i<row.end;i++){
        const a=this.plan.actions[i],c=a.c
        this.c=c;this.s=this.scopes[c]
        const refs=(a.requires??[]).map(j=>this.roots[j])
        let n
        switch(a.kind){
          case 'context':n=this.context(c,refs);break
          case 'name':case 'assumption':{
            n=this.push(a.kind,this.plan.contexts[c].slice(1),refs,a.out)
            if(a.kind==='name'){
              this.s.names.push(a.out[1]);this.s.forms.set(a.out[1],n)
            }else this.s.hyps.push(n)
            break
          }
          case 'form':n=this.form(a.out[1]);break
          case 'instantiate':n=this.instantiate(a);break
          case 'manual':n=this.manual(a,refs);break
          case 'use':n=this.weaken(this.roots[a.id]);break
          case 'compare':case 'auto':{
            const {f,evidence}=yield a
            n=this.program(a,f,evidence);break
          }
          default:bug(false,'未知的原稿义务。')
        }
        bug(n===0?a.kind==='compare':this.steps[n-1][1]===c&&JSON.stringify(this.out(n))===JSON.stringify(a.out),'记录与原稿义务不符。')
        this.roots.push(n);ids.push(n)
      }
      this.rows.push([row.line,row.last,row.kind,this.steps.length,ids])
    }
  }
  finish(source){
    // A P witness has two component proofs. A caller taking only the source
    // may leave the target unused. Drop it, then reindex terms and steps.
    // A cached helper can be computed speculatively and first needed
    // several rows later. Propagate each first use to all its premises.
    // Zero denotes a dead step; row indices here are one-based.
    const first=new Uint32Array(this.steps.length+1),terms=new Set()
    const groups=this.rows.map(()=>[])
    this.tick(this.roots.length+this.rows.length+this.steps.length)
    for(const [i,row] of this.rows.entries())
      for(const n of row[4])if(n&&!first[n])first[n]=i+1
    for(let n=this.steps.length;n>0;--n){
      const due=first[n]
      if(!due)continue
      const step=this.steps[n-1]
      for(const p of step[3])if(!first[p]||due<first[p])first[p]=due
      for(const t of step[4].slice(1))terms.add(t)
    }
    for(let i=this.t.length-1;i>=0;--i)if(terms.has(i)){
      const [op,x,y,z]=this.t[i]
      if(op==='M'){terms.add(y);terms.add(z)}
      else if(op!=='name')terms.add(x)
    }
    const numbers=[],tuples=[]
    this.tick(this.steps.length+this.t.length)
    for(const [i,v] of this.t.entries())if(terms.has(i)){
      const [op,x,y,z]=v
      numbers[i]=tuples.length
      tuples.push(op==='name'?v:op==='M'?[op,x,numbers[y],numbers[z]]:[op,numbers[x]])
    }
    // Stable within each row: every premise is earlier than its user.
    for(let n=1;n<=this.steps.length;n++)if(first[n])groups[first[n]-1].push(n)
    const rows=[],steps=[],renum=[0],tn=i=>numbers[i]
    for(const [i,[a,b,k,,rs]] of this.rows.entries()){
      for(const n of groups[i]){
        const [r,c,p,pre,[tag,...v]]=this.steps[n-1]
        const skip=r==='empty'||r.startsWith('extend')||r==='name'||r==='assumption'?
          p.length:r.startsWith('shallow.')?2:r.startsWith('main.')||r.endsWith('.M')||r.startsWith('weak')?1:0
        steps.push([r,c,[...p.slice(0,skip),...p.slice(skip).map(tn)],pre.map(i=>renum[i]),[tag,...v.map(tn)]])
        renum[n]=steps.length
      }
      rows.push([a,b,k,steps.length,rs.map(n=>renum[n])])
    }
    return {format:FORMAT,source,terms:tuples,contexts:this.plan.contexts,steps,rows,separations:this.separations}
  }
}

export function expand(source,plan,native,elaborate,tick){
  if(native.library)bug(native.library.source===installed,'实际基础库已改变，请对照新库。')
  const library=native.library?.answers??[]
  const builder=new Builder(plan,tick)
  const run=builder.run()
  let result=run.next(),count=0
  const second=elaborate(source,(f,i)=>{
    const inside=count<library.length
    bug(!result.done&&i===(inside?count:count-library.length),'原查询多于原稿义务。')
    const evidence=(inside?library:native.answers)[i];count++
    result=run.next({f,evidence})
    return evidence
  })
  bug(second.ok&&result.done&&library.length+native.answers.length===count,'原证书与原稿未逐项同步。')
  return builder.finish(source)
}

