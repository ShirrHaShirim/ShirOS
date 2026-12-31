// Search for the common representation record in prefix order. On failure
// keep only an address, never the partially constructed record.
import {FORMAT} from './core.mjs'
import {meter} from './spectrum-table-data.mjs'
import {parseZeroRecovery} from './zero-recovery-source.mjs'
import {RECOVERY_SYNTAX,recoveryFailure,replayZeroRecovery} from './zero-recovery-replay.mjs'

function search(p,m){
  const record=[],path=[]
  const required=p.axes?.map(k=>'s'.repeat(k))
  function front(x){
    let w=''
    while(x.op==='s'||x.op==='t'){m.cost();w+=x.op;x=x.a}
    return {word:w,remainder:x,matches:w.length===(x.k??0)}
  }
  function inputs(x){
    let {a,b}=x
    for(let i=0;i<x.k;i++){
      m.cost()
      if(a.op!=='I'||b.op!=='I')return
      a=a.a;b=b.a
    }
    return [a,b]
  }
  function descend(i,x,y){
    path.push(i)
    if(!read(x,y))return false
    path.pop()
    return true
  }
  function read(x,y){
    m.cost()
    const f=front(x),g=front(y)
    if(f.word!==g.word&&f.matches&&g.matches){
      if(!f.word||!g.word)return false
      if(required&&(required[0]!==f.word||required[1]!==g.word))return false
      const a=inputs(f.remainder),b=inputs(g.remainder)
      if(!a||!b)return false
      record.push(['zero',f.word,g.word])
      return descend(1,a[0],b[0])&&descend(2,a[1],b[1])
    }
    if(x.op!==y.op)return false
    if(x.op==='name'){
      if(x.name!==y.name)return false
      record.push(['name',x.name])
      return true
    }
    if(x.op==='M'){
      if(x.k!==y.k)return false
      record.push(['@',x.k])
      return descend(1,x.a,y.a)&&descend(2,x.b,y.b)
    }
    record.push([x.op])
    return descend(1,x.a,y.a)
  }
  return read(p.first,p.second)?{answer:'yes',record}:{answer:'no',path}
}
export function checkZeroRecovery(source,options){
  let p
  try{
    const m=meter(options)
    p=parseZeroRecovery(source,m)
    const proof=search(p,m)
    const entry={kind:'zero-recovery',syntax:RECOVERY_SYNTAX,proof}
    const result=replayZeroRecovery(source,{format:FORMAT,source,answers:[entry]},options)
    if(result.status==='invalid'||result.ok&&result.answer!==proof.answer)
      return recoveryFailure(source,p,{status:'error'},'check')
    return {...result,mode:'check'}
  }catch(error){return recoveryFailure(source,p,error,'check')}
}
