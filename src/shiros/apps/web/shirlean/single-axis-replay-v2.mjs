// Independent interpreter for a small, explicit fragment of the basic calculus.
// It checks actual earlier rows and infers the judgment of each instruction.
// It does not derive, call or trust an optimality claim.
import {readAxisTarget,WIRE,LIMIT} from './single-axis-goal.mjs'
import {verifyJudgments,JUDGMENTS,need,bound,read,natural,budget,fail} from './axis-studio-adapter.mjs'

// These bounds are computed from the cited manuscript results. No independent lower proof is issued.
function bookCalculation({kind,word,k}){
  const common={basis:'按书中公式计算',lowerReplay:'未独立核验长度下界'}
  if(kind==='term'){
    const n=11*k+word.length
    return {...common,minimumRows:n,lowerRows:n,by:'K19'}
  }
  let m=0
  for(let i=1;i<k;i++)if(word[i]!==word[0])m=i+1
  if(!m)return {...common,minimumRows:12*k+2,lowerRows:12*k+2,minimumOffsetIsSeven:false,by:'K20'}
  if(m===2)return {...common,minimumRows:12*k+7,lowerRows:12*k+7,minimumOffsetIsSeven:true,by:'K32、K39'}
  let j=k-1
  while(j>0&&word[j-1]===word[k-1])j--
  return {...common,lowerRows:12*k+Math.max(8,j+2),minimumOffsetIsSeven:false,by:'K29、K32、K39'}
}

function validate(source,input,tick,full){
  const goal=readAxisTarget(source,tick)
  const cert=read(input,tick)
  need(cert&&!Array.isArray(cert)&&typeof cert==='object'&&
    Object.keys(cert).sort().join('|')==='blocks|format|rows|source'&&Object.keys(cert).length===4&&
    cert.format===WIRE&&cert.source===source&&natural(cert.rows)&&cert.rows>0&&Array.isArray(cert.blocks),
    '证书字段、格式、原文或所报行数有误。')
  bound(cert.rows<=LIMIT.rows&&cert.blocks.length<=LIMIT.blocks,'程序的行数或段数超过容量。')
  if(full)bound(cert.rows<1000&&goal.k<=128,'普通原稿须连同首行不超过 1000 行，且轴号不超过 128。')
  const T=[['name',goal.name]],pool=new Map(),rows=[null],steps=[]
  // Index 0 in T is the unique name. It carries no formation judgment.
  function put(d,a,b,c){
    tick()
    const key=d==='M'?[d,a,b,c].join(':'):d+':'+a
    if(pool.has(key))return pool.get(key)
    const id=T.length
    T.push(d==='M'?[d,a,b,c]:[d,a])
    pool.set(key,id)
    return id
  }
  function strip(x,d,n){
    for(let i=0;i<n;i++){
      tick()
      if(T[x][0]!==d)return -1
      x=T[x][1]
    }
    return x
  }
  const term=x=>[1,'term',x],eq=(x,y)=>[1,'eq',x,y]
  function step(op,parameters,indices,at){
    const valid=(v,msg='规则或前提不能得到这一行。')=>need(v,msg,at)
    const ps=indices.map(i=>rows[i])
    function shape(...kinds){
      valid(ps.length===kinds.length&&ps.every((q,i)=>q[1]===kinds[i]),'前提数目或判断种类不符。')
    }
    const [a,b,c,r,s]=ps
    valid(parameters.length===(op==='form.M'?1:0),'规则参数数量有误。')
    switch(op){
      case 'empty':shape();return [0,'ok']
      case 'extendName':shape('ok');valid(a[0]===0);return [1,'ok']
      case 'name':shape('ok');valid(a[0]===1);return term(0)
      case 'form.s':case 'form.t':case 'form.I':
        shape('term');return term(put(op.at(-1),a[2]))
      case 'form.M':{
        shape('term','term','eq')
        const k=parameters[0]
        valid(natural(k)&&k>0,'正轴号必须是正整数。')
        bound(k<=LIMIT.axis,'轴号超过容量。')
        valid(strip(c[2],'s',k)===b[2]&&strip(c[3],'t',k)===a[2],'复合接合的次数、两端或方向有误。')
        return term(put('M',k,b[2],a[2]))
      }
      case 'symm':shape('eq');return eq(a[3],a[2])
      case 'trans':shape('eq','eq');valid(a[3]===b[2],'传递的中项逐字不同。');return eq(a[2],b[3])
      case 'cong.s':case 'cong.t':{
        shape('eq','term','term')
        const f=op.at(-1)
        valid(strip(b[2],f,1)===a[2]&&strip(c[2],f,1)===a[3])
        return eq(b[2],c[2])
      }
      case 'identity.s':case 'identity.t':{
        shape('term','term','term')
        const t=strip(b[2],op.at(-1),1)
        valid(t>=0&&strip(t,'I',1)===a[2]&&a[2]===c[2])
        return eq(b[2],c[2])
      }
      case 'globe.s':case 'globe.t':{
        shape('term','term','term')
        const d=op.at(-1),e=d==='s'?'t':'s'
        const t=strip(c[2],d,1)
        valid(t>=0&&strip(t,e,1)===a[2]&&strip(b[2],d,2)===a[2])
        return eq(b[2],c[2])
      }
      case 'main.s':case 'main.t':case 'shallow.s':case 'shallow.t':{
        shape('term','term','term','term','term')
        const [m,k,y,x]=T[c[2]],d=op.at(-1)
        valid(m==='M'&&k>0&&x===a[2]&&y===b[2],'方程的原复合、正轴或两个先行形成判断有误。')
        if(op.startsWith('main.')){
          valid(strip(r[2],d,k)===c[2]&&strip(s[2],d,k)===(d==='s'?x:y),'主层取面的次数、形成判断或输入位置有误。')
        }else{
          const [h,l,v,u]=T[s[2]]
          valid(h==='M'&&l>0&&l<k,'浅层方程右端的轴号有误。')
          const p=k-l
          valid(strip(r[2],d,p)===c[2]&&strip(v,d,p)===y&&strip(u,d,p)===x,'浅层方程的两端或次数有误。')
        }
        return eq(r[2],s[2])
      }
      default: valid(false,'不在本重放器所支持的基本规则范围内。')
    }
  }
  for(let h=0;h<cert.blocks.length;h++){
    const block=cert.blocks[h]
    need(Array.isArray(block)&&block.length===2&&natural(block[0])&&block[0]>0&&Array.isArray(block[1])&&block[1].length>0,'重复段格式有误。')
    const [n,body]=block
    bound(n<=LIMIT.rows&&body.length<=LIMIT.body&&n*body.length<=LIMIT.rows-rows.length+1,'重复段展开后超过容量。')
    need(n*body.length<=cert.rows-rows.length+1,'所报行数小于各段的展开总长。')
    for(const cmd of body){
      need(Array.isArray(cmd)&&cmd.length===3&&typeof cmd[0]==='string'&&Array.isArray(cmd[1])&&cmd[1].length<=1&&Array.isArray(cmd[2])&&cmd[2].length<=5,'指令格式或参数长度有误。')
      for(const x of cmd[2]){
        if(natural(x))continue
        need(Array.isArray(x)&&x.length===3&&natural(x[0])&&x[0]>0&&x[0]<=LIMIT.rows&&(x[1]==='+'||x[1]==='-')&&natural(x[2])&&x[2]>0&&x[2]<=LIMIT.rows,'前提位置的递推式有误。')
      }
    }
    for(let i=0;i<n;i++)for(const [op,args,refs] of body){
      tick(1+refs.length)
      const at={block:h+1,iteration:i+1,step:rows.length}
      // Both factors are at most LIMIT.rows. Thus the entire affine expression is exact.
      const positions=refs.map(r=>natural(r)?r:r[0]+(r[1]==='+'?1:-1)*i*r[2])
      need(positions.every(p=>natural(p)&&p>0&&p<rows.length),'引用必须逐次指向严格在先的实际行。',at)
      const judgment=step(op,args,positions,at)
      rows.push(judgment)
      if(full)steps.push([op,[],positions])
    }
  }
  need(rows.length===cert.rows+1,'重放行数不等于证书所报行数。')
  const last=rows.at(-1)
  need(last[0]===1&&last[1]===goal.kind&&(goal.kind==='term'||last[3]===0),'末判断的表、种类或右端不符。')
  let termId=last[2]
  for(const d of goal.word){
    termId=strip(termId,d,1)
    need(termId>=0,'末判断的边界词不符。')
  }
  const [op,k,y,x]=T[termId]
  need(op==='M'&&k===goal.k&&x===y&&strip(x,'I',k)===0,'末判断的两次输入、提升次数或正轴号不符。')
  const result={ok:true,certificate:cert,target:goal,positive:{status:'已逐实例重放',rows:cert.rows,blocks:cert.blocks.length,terms:T.length},calculated:bookCalculation(goal)}
  if(!full)return result
  const name=goal.name,context='['+name+']'
  function render(id,depth=0){
    tick()
    bound(depth<=280,'展开结果的书写层数超过普通原稿容量。')
    const [d,l,v,u]=T[id]
    if(d==='name')return name
    if(d==='M'){
      bound(l<=128,'中间轴号超过普通原稿容量。')
      const a=render(v,depth+1),b=render(u,depth+1)
      bound(a.length+b.length+5+String(l).length<=65536,'单个复合式超过普通原稿容量。')
      return '('+a+' @'+l+' '+b+')'
    }
    let q=1,x=l
    // The ordinary lexer limits each exponent separately, not the entire run.
    while(q<128&&T[x][0]===d){tick();q++;x=T[x][1]}
    const a=render(x,depth+1),prefix=d+(q===1?'':'^'+q)
    bound(prefix.length+2+a.length<=65536,'单个一元式超过普通原稿容量。')
    return prefix+'('+a+')'
  }
  const lines=['judgments basic']
  let chars=lines[0].length
  for(let i=1;i<rows.length;i++){
    const [ctx,h,u,v]=rows[i]
    const line=h==='ok'?'ok '+(ctx?context:'[]'):context+' : '+(h==='term'?'formed('+render(u)+')':render(u)+' == '+render(v))
    chars+=1+line.length
    bound(chars<=65536,'展开全文超过普通原稿容量。')
    lines.push(line)
  }
  const expanded=lines.join('\n')
  return {...result,expanded,record:{format:JUDGMENTS,source:expanded,failed:0,steps}}
}

export function verifyAxisConstruction(source,input,options){
  try{return validate(source,input,budget(options),false)}
  catch(e){return fail(e,'replay')}
}
export function materializeAxisConstruction(source,input,options){
  try{
    const verified=validate(source,input,budget(options),true)
    const rep=verifyJudgments(verified.expanded,verified.record,options)
    if(!rep.ok)return rep
    return {...verified,ordinaryReplay:'普通原稿与逐行记录已重放'}
  }catch(e){return fail(e,'ordinary')}
}
