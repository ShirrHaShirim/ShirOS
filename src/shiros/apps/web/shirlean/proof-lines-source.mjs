// The only source grammar is the installed ShirLean parser. The projection
// supplies obligations, not proofs. It runs afresh on the external source.
import {parse} from './syntax.mjs'
import {isCoSource} from './co-syntax.mjs'
import {installed} from './proof-lines-library-text.mjs'
import {Stop,Terms,CAPS,need,bound} from './proof-lines-data.mjs'

export function project(source,tick){
  need(typeof source==='string','须另给原始稿件。')
  tick(source.length+1)
  const terms=new Terms(tick), contexts=[], actions=[], rows=[], blocks=new Map()
  let scope,row,stmt={line:0,last:0,kind:'start'}
  const at=()=>({line:stmt.line,column:stmt.column||1})
  const expect=(v,msg)=>need(v,msg,at())
  const unsupported=what=>{throw new Stop('unsupported','逐行基本推导未收录「'+what+'」。',at())}
  const u=(d,x,n)=>terms.face(d,x,n)
  const step=(kind,out,extra={})=>{
    tick();bound(actions.length<CAPS.actions,'原稿引起的义务过多。')
    const id=actions.length
    actions.push({kind,c:scope.c,out,...extra})
    return id
  }
  function open(s){stmt=s;row={line:s.line,last:s.last,kind:s.kind,start:actions.length};rows.push(row)}
  function close(){row.end=actions.length}
  function fresh(n){
    expect(!scope.env.has(n)&&!scope.facts.has(n),'名字「'+n+'」已经用过。')
  }
  function context(decl,requires){
    scope.c=contexts.length
    contexts.push(decl)
    scope.ok=step('context',['ok'],{requires})
  }
  function start(){
    scope={start:stmt,nameIds:new Map(),names:new Map(),assumptionList:[],env:new Map(),facts:new Map(),products:new Map(),assumptions:new Map(),closed:false}
    context(['empty',stmt.line],[])
    return scope
  }
  function declare(n){
    fresh(n)
    const x=terms.put('name',n)
    context(['name',scope.c,x],[scope.ok])
    scope.nameIds.set(x,step('name',['term',x],{requires:[scope.ok]}))
    scope.env.set(n,x);scope.names.set(n,x)
    return x
  }
  const form=x=>step('form',['term',x])
  function assume(a,b){
    context(['eq',scope.c,a,b],[scope.ok,form(a),form(b)])
    const id=step('assumption',['eq',a,b],{requires:[scope.ok]})
    scope.assumptionList.push({id,a,b})
    const key=a+','+b
    if(!scope.assumptions.has(key))scope.assumptions.set(key,id)
  }
  const auto=(a,b,seam=null)=>step('auto',['eq',a,b],{seam})
  function compose(y,k,x){
    const key=k+','+y+','+x
    if(!scope.products.has(key)){
      form(y);form(x)
      scope.products.set(key,auto(u('s',y,k),u('t',x,k),[k,y,x]))
    }else if(k===0){
      form(y);form(x)
      const id=scope.products.get(key)
      step('use',actions[id].out,{id})
    }
    // The evaluator represents a zero-axis composite by x AFTER the guard.
    const result=k===0?x:terms.mul(k,y,x)
    form(result)
    return result
  }
  function term(t){
    tick()
    switch(t.kind){
      case 'call':{
        const def=blocks.get(t.name)
        expect(def?.start.kind==='def','未定义的箭胞运算「'+t.name+'」。')
        const {params}=def.start
        expect(t.named||t.args.length===params.length,'定义的实参个数不符。')
        const args=t.named?t.args:t.args.map((a,i)=>[params[i],a])
        return instantiate(def,args).read(def.value)
      }
      case 'name':expect(scope.env.has(t.name),'尚未声明「'+t.name+'」。');return scope.env.get(t.name)
      case 'M':return compose(term(t.y),t.k,term(t.x))
      case 'I':case 's':case 't':{const x=term(t.arg);if(t.count===0)form(x);return u(t.kind,x,t.count)}
      default:return unsupported(t.kind==='call'?t.name:t.kind)
    }
  }
  function instantiate(block,args){
    const env=new Map(),premises=new Map()
    for(const [name,ast] of args){
      const x=block.names.get(name)
      expect(x!==undefined&&!env.has(x),'实参名重复或不在声明中。')
      expect(ast.kind!=='length','基本代换需要箭胞项。')
      const v=term(ast)
      env.set(x,v);premises.set(block.nameIds.get(x),form(v))
    }
    expect(env.size===block.names.size,'每个原始名字都需要一个实参。')
    function read(i){
      tick()
      if(env.has(i))return env.get(i)
      const [tag,a,b,c]=terms.rows[i]
      expect(tag!=='name','代换漏项。')
      const v=tag==='M'?compose(read(b),a,read(c)):u(tag,read(a))
      env.set(i,v)
      return v
    }
    for(const {id,a,b} of block.assumptionList)
      premises.set(id,auto(read(a),read(b)))
    return {read,premises}
  }
  function theorem(name){
    const th=blocks.get(name)
    expect(th?.start.kind==='theorem','尚未完成定理「'+name+'」。')
    return th
  }
  function proof(p){
    tick()
    const {rule:r,k,args=[]}=p
    const sub=i=>proof(args[i]), t=i=>term(args[i])
    function manual(rule,a,b,...requires){
      return step('manual',['eq',a,b],{rule,requires})
    }
    function refer(id){
      expect(id!==undefined,'所引用的事实未给出，或同余声明的方向不同。')
      return step('use',actions[id].out,{id})
    }
    switch(r){
      case 'lemma':{
        const th=theorem(p.name)
        expect(th.goal.op==='equal','手证只能代入已证的同余结论。')
        const {read,premises}=instantiate(th,args)
        const a=read(th.goal.a),b=read(th.goal.b)
        return step('instantiate',['eq',a,b],{premises,goal:th.goal.id})
      }
      case 'ref':return refer(scope.facts.get(p.name))
      case 'given':{const a=t(0),b=t(1);return refer(scope.assumptions.get(a+','+b))}
      case 'auto':return auto(t(0),t(1))
      case 'refl':{const a=t(0);return manual(r,a,a)}
      case 'symm':{const i=sub(0),[,a,b]=actions[i].out;return manual(r,b,a,i)}
      case 'trans':{
        const i=sub(0),j=sub(1),[,a,b]=actions[i].out,[,v,c]=actions[j].out
        expect(b===v,'传递两次使用的中项必须逐字相同。')
        return manual(r,a,c,i,j)
      }
      case 'mapSource':case 'mapTarget':case 'mapIdentity':{
        const i=sub(0),[,a,b]=actions[i].out,d=r==='mapSource'?'s':r==='mapTarget'?'t':'I'
        return manual('cong.'+d,u(d,a),u(d,b),i)
      }
      case 'mapCompose':{
        const i=sub(0),j=sub(1),[,y,w]=actions[i].out,[,x,v]=actions[j].out
        const a=compose(y,k,x),b=compose(w,k,v)
        return k===0?refer(j):manual('cong.M',a,b,i,j)
      }
      case 'sourceIdentity':case 'targetIdentity':{
        const x=t(0),d=r==='sourceIdentity'?'s':'t'
        return manual('identity.'+d,u(d,u('I',x)),x)
      }
      case 'sourceGlobular':case 'targetGlobular':{
        const x=t(0),d=r==='sourceGlobular'?'s':'t'
        return manual('globe.'+d,u(d,u(d,x)),u(d,u(d==='s'?'t':'s',x)))
      }
      case 'sourceCompose':case 'targetCompose':{
        expect(k>0,'零轴没有正轴的取面方程。')
        const y=t(0),x=t(1),d=r==='sourceCompose'?'s':'t',c=compose(y,k,x)
        const right=k===1?u(d,d==='s'?x:y):compose(u(d,y),k-1,u(d,x))
        return manual((k===1?'main.':'shallow.')+d,u(d,c),right)
      }
      default:return unsupported(r)
    }
  }
  function goal(g,p,read=term){
    const {op,k=1}=g
    if(!['type','equal','formed','parallel','reverse','frame'].includes(op))unsupported(op)
    if((op==='parallel'||op==='reverse')&&!k)unsupported(op+' 第 0 轴')
    const a=read(g.a),b=g.b===undefined?undefined:read(g.b),c=g.c===undefined?undefined:read(g.c)
    form(a)
    if(b!==undefined)form(b)
    if(c!==undefined)form(c)
    if(op==='equal'){
      if(!p)auto(a,b)
      else{
        const [,l,r]=actions[proof(p)].out
        expect(a===l&&b===r,'手写推导的结论与目标不同。')
      }
    }else if(op==='type'){
      auto(u('s',a),b);auto(u('t',a),c)
    }else if(op==='frame'){
      auto(u('s',a,k+1),b);auto(u('t',a,k+1),c)
      auto(u('s',b),u('s',c));auto(u('t',b),u('t',c))
    }else if(op==='parallel'||op==='reverse'){
      auto(u('s',a,k),u(op==='parallel'?'s':'t',b,k))
      auto(u('t',a,k),u(op==='parallel'?'t':'s',b,k))
    }
    return {op,k,a,b,c,id:actions.length-1}
  }
  function* program(){
    for(const s of parse(source)){
      yield s
      if(s.kind==='import'){
        for(const entry of parse(installed))
          yield {...entry,line:65536+entry.line,last:65536+entry.last,library:true}
      }
    }
  }
  if(isCoSource(source))unsupported('共归纳稿')
  open(stmt)
  const top=start()
  close()
  for(const s of program()){
    open(s)
    expect(!scope.closed||s.kind==='end','结论之后应结束定理。')
    if(scope.start.kind==='def')
      expect(['assume','let','return','end'].includes(s.kind),'定义不能增添原始名字或定理。')
    switch(s.kind){
      case 'import':expect(rows.length===2&&s.name==='ArrowCells','只支持在稿首导入 ArrowCells。');break
      case 'def':case 'theorem':
        expect(scope===top&&!blocks.has(s.name),'定理重名或嵌套。')
        start();s.params.forEach(declare);break
      case 'return':
        expect(scope.start.kind==='def','return 只能在定义内。')
        scope.value=term(s.a);form(scope.value);scope.closed=true;break
      case 'end':
        expect(scope!==top&&scope.closed,'定理或定义缺少结论。')
        blocks.set(scope.start.name,scope);scope=top;break
      case 'apply':{
        const th=theorem(s.name)
        goal(th.goal,null,instantiate(th,s.args).read)
        break
      }
      case 'cell':s.names.forEach(declare);break
      case 'arrow':case 'bridge':{
        const a=term(s.s),b=term(s.t)
        form(a);form(b)
        if(s.kind==='bridge'){auto(u('s',a),u('s',b));auto(u('t',a),u('t',b))}
        const x=declare(s.name)
        assume(u('s',x),a);assume(u('t',x),b)
        break
      }
      case 'let':{fresh(s.name);const x=term(s.a);form(x);scope.env.set(s.name,x);break}
      case 'assume':assume(term(s.a),term(s.b));break
      case 'check':form(term(s.a));break
      case 'compare':case 'separate':{
        const a=term(s.a),b=term(s.b)
        form(a);form(b)
        step('compare',['eq',a,b],{allowEqual:s.kind==='compare',line:s.line});break
      }
      case 'cylinder':{
        const a=term(s.a),b=term(s.b),h=s.cells.map(term),k=s.k
        form(a);form(b);h.forEach(form)
        auto(u('s',a,k),u('s',b,k));auto(u('t',a,k),u('t',b,k))
        // Original independent positions 0, 1−, 1+, ..., (k−1)−, (k−1)+.
        for(let depth=k-1;depth>=0;depth--){
          for(const d of depth?['s','t']:['s']){
            let l=u(d,a,depth),r=u(d,b,depth)
            for(let i=k-depth-1;i>=1;--i){
              const p=2*(depth+i)
              l=compose(u('I',h[p],i-1),i,l)
              r=compose(r,i,u('I',h[p-1],i-1))
            }
            const z=h[depth?2*depth-(d==='s'?1:0):0]
            auto(u('s',z),l);auto(u('t',z),r)
          }
        }
        break
      }
      case 'have':fresh(s.name);scope.facts.set(s.name,proof(s.proof));break
      case 'prove':case 'show':
        if(s.kind==='show'){expect(scope!==top,'show 需要局部定理。');scope.closed=true}
        {const g=goal(s.goal,s.proof);if(s.kind==='show')scope.goal=g}
        break
      default:unsupported(s.kind)
    }
    close()
  }
  expect(rows.length>1&&scope===top,'需要非空的完整原稿。')
  return {terms,contexts,rows,actions}
}

