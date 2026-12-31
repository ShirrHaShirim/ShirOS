// Only source syntax and the wire format are shared with the producer.
// A supplied proof is checked at its cited positions. For a claimed first
// failure we test all primitive rules against the whole preceding prefix.
import {budget,read,need,natural,same,fail} from './proof-lines-data.mjs'
import {parseJudgments,JUDGMENTS} from './judgment-source.mjs'

function validate({calculus,tables,rows,T},proof,tick){
  const gaps=[]
  const {steps,failed}=proof,direct=calculus==='direct',terms=T.rows
  need(Array.isArray(steps)&&natural(failed)&&steps.length<=rows.length&&
    (steps.length===rows.length?failed===0:failed===steps.length+1),
    '记录长度与所报的首个失败行不符。')
  function strip(x,d,n){
    for(let j=0;j<n;++j){
      tick()
      if(terms[x][0]!==d)return -1
      x=terms[x][1]
    }
    return x
  }
  function contains(term,target){
    tick()
    if(term===target)return true
    const [kind,a,b,c]=terms[term]
    if(kind==='name')return false
    return kind==='M'?contains(b,target)||contains(c,target):contains(a,target)
  }
  function admits(i,record){
    const {goal,path}=rows[i],[ctx,kind,a,b]=goal
    const [parent,decl,left,right]=tables[ctx]
    const ok=[ctx,'ok'],eq=(u,v)=>[ctx,'eq',u,v],formed=u=>[ctx,'term',u]
    const previous=new Set()
    if(!record)for(let j=0;j<i;j++){tick();previous.add(JSON.stringify(rows[j].goal))}
    function instance(rule,parameters,...premises){
      tick()
      if(!record){
        const missing=premises.filter(v=>!previous.has(JSON.stringify(v)))
        if(!missing.length)return true
        if(gaps.length<3)gaps.push({rule,missing})
        return false
      }
      const [name,p,refs]=record
      return name===rule&&same(p,parameters)&&refs.length===premises.length&&
        refs.every((n,j)=>same(rows[n-1].goal,premises[j]))
    }
    function* at(j){
      if(record){
        if(j<record[2].length)yield rows[record[2][j]-1].goal
        return
      }
      for(let h=0;h<i;h++){tick();yield rows[h].goal}
    }
    if(kind==='ok'){
      if(ctx===0)return instance('empty',[])
      if(decl==='eq')return instance('extendEq',[],[parent,'ok'],[parent,'term',left],[parent,'term',right])
      for(let h=parent;h!==0;h=tables[h][0]){
        tick()
        if(tables[h].slice(2).some(x=>contains(x,left))){
          if(!record)gaps.push({rule:'extendName',repeated:left})
          return false
        }
      }
      return instance('extendName',[],[parent,'ok'])
    }
    const isTerm=kind==='term'
    if(ctx!==0&&!direct){
      if(instance(isTerm?'weakTerm':'weakEq',[],[parent,...goal.slice(1)],ok))return true
      if(isTerm&&decl==='name'&&left===a&&instance('name',[],ok))return true
      if(!isTerm&&decl==='eq'&&a===left&&b===right&&instance('assumption',[],ok))return true
    }
    if(direct)for(let j=path.length-1;j>=0;--j){
      tick()
      const [,tag,v,w]=tables[path[j]]
      if(tag==='name'&&isTerm&&a===v&&instance('direct.name',[j],ok))return true
      if(tag==='eq'&&!isTerm&&a===v&&b===w&&instance('direct.assumption',[j],ok))return true
    }
    const [d,x,y,z]=terms[a]
    if(isTerm){
      if(d==='name')return false
      if(d!=='M')return instance('form.'+d,[],formed(x))
      if(x===0)return calculus==='zero'&&instance('form.zero',[],formed(z),formed(y),eq(y,z))
      // The third cited premise must display the joining faces themselves.
      for(const [c,op,u,v] of at(2)){
        if(c===ctx&&op==='eq'&&strip(u,'s',x)===y&&strip(v,'t',x)===z&&
           instance('form.M',[],formed(z),formed(y),eq(u,v)))return true
      }
      return false
    }
    if(calculus==='zero'&&d==='M'&&x===0&&z===b&&instance('value.zero',[],formed(a),formed(b)))return true
    if(a===b&&instance('refl',[],formed(a)))return true
    if(instance('symm',[],eq(b,a)))return true
    for(const [c,op,u,v] of at(0)){
      if(c===ctx&&op==='eq'&&u===a&&instance('trans',[],eq(a,v),eq(v,b)))return true
    }
    const [e,p,q,r]=terms[b]
    if(d==='M'&&e==='M'&&x===p&&instance(x===0?'cong.zero':'cong.M',[],eq(y,q),eq(z,r),formed(a),formed(b)))return true
    if(d===e&&['s','t','I'].includes(d)&&instance('cong.'+d,[],eq(x,p),formed(a),formed(b)))return true
    for(const face of ['s','t']){
      if(d!==face)continue
      const [inner,u]=terms[x]
      if(inner==='I'&&u===b&&instance('identity.'+face,[],formed(b),formed(a),formed(b)))return true
      if(inner===face&&e===face&&strip(p,face==='s'?'t':'s',1)===u&&
         instance('globe.'+face,[],formed(u),formed(a),formed(b)))return true
      // Start with an actual formation of the composite, not a guessed
      // leading run. In a shallow equation the two axes determine j.
      for(const [c,op,v] of at(2)){
        if(c!==ctx||op!=='term'||terms[v][0]!=='M')continue
        const [,k,l,h]=terms[v]
        if(k===0)continue
        const args=[formed(h),formed(l),formed(v),formed(a),formed(b)]
        if(strip(a,face,k)===v&&strip(b,face,k)===(face==='s'?h:l)&&
           instance('main.'+face,[],...args))return true
        if(e==='M'&&p>0&&p<k&&strip(a,face,k-p)===v&&strip(q,face,k-p)===l&&strip(r,face,k-p)===h&&
           instance('shallow.'+face,[],...args))return true
      }
    }
    return false
  }
  for(let i=0;i<steps.length;++i){
    tick()
    const v=steps[i],at={step:i+1,line:rows[i].line}
    need(Array.isArray(v)&&v.length===3&&typeof v[0]==='string'&&Array.isArray(v[1])&&
      v[1].length<=1&&v[1].every(natural)&&Array.isArray(v[2])&&v[2].length<=5&&
      v[2].every(n=>natural(n)&&n>0&&n<=i),'规则记录不完整，或前提没有指向此前的判断。',at)
    need(admits(i,v),'所给规则、参数与前提不能得出此判断。',at)
  }
  if(failed)need(!admits(failed-1,null),'所报失败行有适用的规则实例。',{line:rows[failed-1].line,step:failed})
  return gaps
}

export function verifyJudgments(source,input,options){
  let stage='source'
  try{
    const tick=budget(options),plan=parseJudgments(source,tick)
    stage='certificate'
    const proof=read(input,tick)
    need(proof?.format!=='shirlean.axis-construction/1','按指令段核对单名表的正轴推导。',{code:'axis-construction'})
    need(!['shirlean.judgments.minimum/1','shirlean.judgments.minimum/2'].includes(proof?.format),'需要核验两份推导和排除证书。',{code:'minimum'})
    need(!['shirlean.judgments.translation/1','shirlean.judgments.positive/1'].includes(proof?.format),'转换证书需要同时核对原稿和转换稿。',{code:'translation'})
    need(proof&&typeof proof==='object'&&!Array.isArray(proof)&&
      same(Object.keys(proof).sort(),['failed','format','source','steps'])&&
      proof.format===JUDGMENTS&&proof.source===source,'证书格式有误或原稿不符。')
    const gaps=validate(plan,proof,tick)
    return {ok:true,plan,proof,gaps}
  }catch(e){return fail(e,stage)}
}
