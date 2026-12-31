// This checker consumes only the external source and primitive instances.
// No search instructions, B/G rows, presentation engine, rendered text or verdict.
import {RUN_FORMAT as FORMAT,indexRuns} from './proof-lines-runs-address.mjs'
import {CAPS,budget,bound,need,natural,same,read,fail} from './proof-lines-data.mjs'
import {project} from './proof-lines-source.mjs'
import {separation} from './proof-lines-separation.mjs'

const ok=['ok'], formed=x=>['term',x], eq=(a,b)=>['eq',a,b]
const range=(i,n)=>natural(i)&&i<n
const positive=k=>natural(k)&&k>0&&k<=CAPS.axis
const list=(v,n)=>Array.isArray(v)&&v.length===n
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)
  &&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))

function syntax(plan,cert,tick){
  const {terms:T,contexts}=plan
  need(list(cert.contexts,contexts.length)&&Array.isArray(cert.terms),'表或项的清单有误。')
  bound(cert.terms.length<=CAPS.terms)
  for(let i=0;i<contexts.length;i++){
    tick();need(same(cert.contexts[i],contexts[i]),'声明次序、方向或作用域有误。',{context:i})
  }
  const base=T.rows.length
  need(cert.terms.length>=base,'缺少原稿所列的项。')
  for(let i=0;i<cert.terms.length;i++){
    const v=cert.terms[i]
    tick()
    if(i<base){need(same(v,T.rows[i]),'原稿中的逐字项已改变。',{term:i});continue}
    const prior=x=>range(x,i)
    need((list(v,2)&&['s','t','I'].includes(v[0])&&prior(v[1]))
      ||(list(v,4)&&v[0]==='M'&&positive(v[1])&&prior(v[2])&&prior(v[3])),
      '补列的项只能由此前的项作正轴复合、取面或提升。',{term:i})
    need(T.put(...v)===i,'逐字相同的项重复编号。',{term:i})
  }
}

// Verify the exact written theorem use, even when an unrelated proof of
// the same equality could be given. The caller has independently checked
// the terms and all images of the local assumptions.
function instance(action,n,refs,step,terms,tick,check,terminal){
  const leaves=new Map(),theta=new Map(),pairs=new Set(),seen=new Set()
  for(const [left,right] of action.premises){
    const src=refs[left],dst=refs[right]
    leaves.set(src,dst)
    if(step(src)[0]==='name')theta.set(step(src)[4][1],step(dst)[4][1])
  }
  function matches(x,y){
    tick()
    const pair=x+','+y
    if(pairs.has(pair))return true
    const [tag,p,q,r]=terms[x],[op,u,v,w]=terms[y]
    const yes=tag==='name'?theta.get(x)===y:tag===op&&
      (tag==='M'?p===u&&matches(q,v)&&matches(r,w):matches(p,u))
    if(yes)pairs.add(pair)
    return yes
  }
  const todo=[[refs[action.goal],n]]
  while(todo.length){
    tick()
    const [old,now]=todo.pop(),key=old+','+now
    // Hidden steps have exactly one successor. They are visited through
    // that successor and never need an entry in the memo of proof pairs.
    if(terminal.has(old)){
      if(seen.has(key))continue
      seen.add(key)
    }
    if(leaves.has(old)){
      check(leaves.get(old)===now,'代入所用的名字或同余声明不是已指定的实参。')
      continue
    }
    const [r,,p,pre]=step(old)
    if(r==='weakTerm'||r==='weakEq'){
      todo.push([pre[0],now])
      continue
    }
    const [s,c,q,args]=step(now)
    check(!['empty','extendName','extendEq','name','assumption'].includes(r)
      &&c===action.c&&s===r&&p.length===q.length&&pre.length===args.length,
      '手写定理代入的规则与原推导不相符。')
    const axes=r.startsWith('shallow.')?2:r.startsWith('main.')||r==='form.M'||r==='cong.M'?1:0
    for(let i=0;i<p.length;++i)check(i<axes?p[i]===q[i]:matches(p[i],q[i]),
      '手写定理代入的轴号或实参不相符。')
    for(let i=0;i<pre.length;++i)todo.push([pre[i],args[i]])
  }
}

// Validate a rule index with ONE parameter record at all premise positions.
// A formation rule uses x, y; binary congruence uses the syntax order y, x.
function verify(plan,cert,tick){
  const {terms:T,contexts,actions}=plan,{steps,rows:encoded}=cert
  need(Array.isArray(steps)&&steps.length>0&&list(encoded,plan.rows.length),'缺少推导或稿行。')
  bound(steps.length<=CAPS.steps)
  syntax(plan,cert,tick)
  const index=indexRuns(contexts,steps,encoded,tick),rows=index.rows
  const step=n=>index.read(n,tick)
  const prior=new Set(),hits=new Set(),okIds=[],references=[],names=new Map()
  const arity=cert.terms.length
  const term=x=>range(x,arity)
  const face=(d,x,k=1)=>T.face(d,x,k)
  const mul=(k,y,x)=>T.mul(k,y,x)
  need(Array.isArray(cert.separations),'缺少分离表列。')
  let cutoff=0,negative=0
  for(const [rix,row] of plan.rows.entries()){
    const s=rows[rix]
    const at={line:row.line}
    need(list(s,5)&&s[0]===row.line&&s[1]===row.last&&s[2]===row.kind&&
      natural(s[3])&&s[3]>=cutoff&&s[3]<=index.length&&list(s[4],row.end-row.start),
      '原稿行、推导分段或义务数有误。',at)
    const end=s[3],roots=s[4]
    for(let n=cutoff+1;n<=end;n++){
      const raw=step(n),where={line:row.line,step:n}
      const check=(test,text='规则、参数或前提不合。')=>need(test,text,where)
      tick();check(list(raw,5))
      const [rule,c,p,pre,out]=raw
      check(typeof rule==='string'&&range(c,contexts.length)&&Array.isArray(p)&&p.length<=5
        &&p.every(natural)&&Array.isArray(pre)&&pre.length<=5&&Array.isArray(out)&&out.length<=3)
      const decl=contexts[c], [tag,parent,a,b]=decl
      const req=(count,params,v)=>{
        check(pre.length===count&&same(p,params)&&same(out,v),'实例的参数、元数或结论不符。')
        for(const val of v.slice(1)){check(term(val));hits.add(val)}
      }
      const get=(i,v,ctx=c)=>{
        const q=pre[i]
        check(natural(q)&&q>=1&&q<n,'前提必须严格指向此前的一行。')
        const premise=step(q)
        check(premise[1]===ctx&&same(premise[4],v),'前提的表、判断种类或表达式不符。')
        // An interior judgment is used by its immediate successor.
        // Every other reference targets an encoded endpoint.
        if(index.terminal.has(q))prior.add(q)
      }
      const vars=count=>check(p.length===count&&p.every(term))
      if(['empty','extendName','extendEq'].includes(rule)){
        let owner
        check(c===okIds.length,'空表或扩张的次序有误。')
        if(rule==='empty'){
          check(tag==='empty'&&parent===row.line)
          req(0,[],ok)
          owner=c;names.set(owner,new Set())
        }else{
          check(range(parent,c),'扩张的前缀不在此前的表中。')
          owner=okIds[parent].owner
          const fresh=names.get(owner)
          if(rule==='extendName'){
            req(1,[parent,a],ok)
            check(tag==='name'&&T.rows[a][0]==='name'&&!fresh.has(a),'名字必须新鲜。')
            fresh.add(a)
          }else{
            req(3,[parent,a,b],ok);check(tag==='eq')
            get(1,formed(a),parent);get(2,formed(b),parent)
          }
          get(0,ok,parent)
        }
        okIds.push({n,owner})
        continue
      }
      check(c<okIds.length,'判断使用了尚未生成的表。')
      const [x,y,z]=p
      const d=rule.endsWith('.s')?'s':'t'
      switch(rule){
        case 'name':case 'assumption':{
          check(tag===(rule==='name'?'name':'eq'),'引用的不是末项声明。')
          req(1,decl.slice(1),tag==='name'?formed(a):eq(a,b));get(0,ok)
          break
        }
        case 'weakTerm':case 'weakEq':{
          check(tag!=='empty'&&x===parent,'弱化只能跨过一项声明。')
          const v=rule==='weakTerm'?formed(y):eq(y,z)
          req(2,[parent,...v.slice(1)],v);get(0,v,parent);get(1,ok);break
        }
        case 'form.s':case 'form.t':case 'form.I':{
          vars(1);req(1,[x],formed(face(rule.at(-1),x)));get(0,formed(x));break
        }
        case 'form.M':{
          const [k,v,w]=p
          check(positive(k)&&term(v)&&term(w))
          req(3,[k,v,w],formed(mul(k,v,w)))
          get(0,formed(w));get(1,formed(v));get(2,eq(face('s',v,k),face('t',w,k)));break
        }
        case 'refl':vars(1);req(1,[x],eq(x,x));get(0,formed(x));break
        case 'symm':vars(2);req(1,[x,y],eq(y,x));get(0,eq(x,y));break
        case 'trans':vars(3);req(2,[x,y,z],eq(x,z));get(0,eq(x,y));get(1,eq(y,z));break
        case 'cong.s':case 'cong.t':case 'cong.I':{
          vars(2)
          const l=face(rule.at(-1),x),r=face(rule.at(-1),y)
          req(3,[x,y],eq(l,r));get(0,eq(x,y));get(1,formed(l));get(2,formed(r));break
        }
        case 'cong.M':{
          const [k,v,w,m,h]=p
          check(positive(k)&&[v,w,m,h].every(term))
          const l=mul(k,v,m),r=mul(k,w,h)
          req(4,[k,v,w,m,h],eq(l,r));get(0,eq(v,w));get(1,eq(m,h))
          get(2,formed(l));get(3,formed(r));break
        }
        case 'identity.s':case 'identity.t':case 'globe.s':case 'globe.t':{
          vars(1)
          const id=rule.startsWith('identity')
          const l=face(d,face(id?'I':d,x)),r=id?x:face(d,face(d==='s'?'t':'s',x))
          req(3,[x],eq(l,r));get(0,formed(x));get(1,formed(l));get(2,formed(r));break
        }
        case 'main.s':case 'main.t':case 'shallow.s':case 'shallow.t':{
          const sh=rule.startsWith('shallow')
          const [k,j,v,w]=sh?p:[x,x,y,z]
          check(positive(k)&&term(v)&&term(w)&&(!sh||positive(j)&&j<k),'复合轴号、浅层阶数或复合元不符。')
          const t=mul(k,v,w),l=face(d,t,j)
          const r=sh?mul(k-j,face(d,v,j),face(d,w,j)):face(d,d==='s'?w:v,k)
          req(5,sh?[k,j,v,w]:[k,v,w],eq(l,r))
          get(0,formed(w));get(1,formed(v));get(2,formed(t));get(3,formed(l));get(4,formed(r));break
        }
        default:check(false,'没有这样的基本规则。')
      }
      check(T.rows.length===arity,'未登记规则生成的项。')
    }
    for(let j=row.start;j<row.end;++j){
      const action=actions[j],n=roots[j-row.start]
      const check=(v,text)=>need(v,text,{line:row.line,step:n})
      if(action.kind==='compare'){
        if(n===0){
          separation(plan,cert.separations[negative++],action,tick)
          references.push(0);continue
        }
        check(action.allowEqual,'separate 必须提交分离表。')
      }
      tick();check(natural(n)&&n>=1&&n<=end,'原稿义务未在此处完成。')
      const [r,c,,pre,out]=step(n)
      check(c===action.c&&same(out,action.out),'证步没有给出原稿所需表中的判断。')
      if(action.kind==='context'){
        check(okIds[c]?.n===n&&n>cutoff,'此项声明未在相应的原稿行引入。')
      }else if(action.kind==='name'||action.kind==='assumption'){
        check(r===action.kind&&n>cutoff,'必须直接引用新增的末项。')
      }else if(action.kind==='instantiate'){
        instance(action,n,references,step,T.rows,tick,check,index.terminal)
      }else if(action.kind==='manual'){
        check(r===action.rule,'手写规则已改变。')
      }else if(action.kind==='use'){
        let q=n
        while(q!==references[action.id]){
          tick();const [rule,,,earlier]=step(q)
          check(rule==='weakEq','所用的给定条件或先前事实不符。')
          q=earlier[0]
        }
      }
      if(action.requires)for(let m=0;m<action.requires.length;++m)
        check(pre[m]===references[action.requires[m]],'实际引用的前提不是原稿指定的证步。')
      prior.add(n);references.push(n)
    }
    // Each interior use stays inside this record. All endpoints in
    // the current prefix must already be used by this row or earlier.
    need(prior.size===encoded[rix][3],'该稿行含未用于本行判断的证步。',at)
    cutoff=end
  }
  need(negative===cert.separations.length,'分离表列有多余记录。')
  need(cutoff===index.length&&prior.size===steps.length&&okIds.length===contexts.length,
    '有未使用的证步、不完整的分段或未核的表。')
  // Every auxiliary term must occur in a judgment or under one that does.
  for(let n=arity-1;n>=0;--n){
    const v=T.rows[n]
    need(hits.has(n),'项表有未使用的项。',{term:n})
    if(v[0]==='M'){hits.add(v[2]);hits.add(v[3])}else if(v[0]!=='name')hits.add(v[1])
  }
  const libraryRows=rows.filter(r=>r[0]>65536).length
  return {index,summary:{sourceRows:rows.length-1-libraryRows,libraryRows,separated:negative,scopes:contexts.filter(v=>v[0]==='empty').length,
    contexts:contexts.length,terms:arity,steps:index.length,records:index.count,spans:index.spans,withinSpans:index.lifted,obligations:actions.length}}
}
function replay(source,certificate,options,open){
  let stage='source'
  try{
    const tick=budget(options),plan=project(source,tick)
    stage='certificate'
    const c=read(certificate,tick)
    need(exact(c,['format','source','contexts','terms','steps','rows','separations'])&&c.format===FORMAT&&c.source===source,
      '需要与外给原稿逐字相同的逐行证书。')
    const {summary,index}=verify(plan,c,tick)
    const verified={ok:true,status:'verified',summary}
    if(!open)return verified
    const clone=a=>a.map(x=>Array.isArray(x)?x.slice():x)
    return {...verified,
      step:n=>clone(index.read(n)),
      record:n=>index.record(n),
      end:n=>{need(natural(n)&&n<=index.count,'记录号不在范围内。');return index.ends[n]},
      row:i=>{need(range(i,index.rows.length),'稿段号不在范围内。');return clone(index.rows[i])}
    }
  }catch(e){return fail(e,stage)}
}


export function replayRuns(source,certificate,options){return replay(source,certificate,options,false)}
export function openRuns(source,certificate,options){return replay(source,certificate,options,true)}
