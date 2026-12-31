// Z34–90 and H0–H11. The search never treats a resource ceiling as a logical rule.
// All witnesses returned here are checked by the ordinary judgment replayer.
import {CAPS,Stop,bound,budget,bug,bytes,fail,natural,need,same} from './proof-lines-data.mjs'
import {JUDGMENTS} from './judgment-source.mjs'
import {recoverJudgments} from './judgment-produce.mjs'
import {verifyJudgments} from './judgment-replay.mjs'
import {notation} from './judgment-view.mjs'
import {makeProblem} from './judgment-minimum-steps.mjs'
import {prepareMinimumBounds} from './judgment-minimum-search-bound.mjs'

export const JUDGMENT_MINIMUM='shirlean.judgments.minimum/2'
const DEFAULT_STATES=4096
const id=g=>g.join(',')
const cmp=(x,y)=>x-y

function settings(value){
  need(value&&typeof value==='object'&&!Array.isArray(value)&&
    [Object.prototype,null].includes(Object.getPrototypeOf(value)),'查找选项需要普通记录。')
  const out={work:CAPS.work,maxStates:DEFAULT_STATES}
  for(const k of Reflect.ownKeys(value)){
    const d=Object.getOwnPropertyDescriptor(value,k)
    need(['bound','maxStates','work'].includes(k)&&d?.enumerable&&Object.hasOwn(d,'value')&&
      natural(d.value),'选项只接受非负安全整数 bound、maxStates 和 work。')
    out[k]=d.value
  }
  need(out.work>0&&out.work<=CAPS.maxWork,'工作量上限不在允许的范围。')
  return out
}

function checkProof(source,record,options){
  const replay=verifyJudgments(source,record,options)
  if(!replay.ok){
    if(replay.status==='exhausted')throw new Stop('exhausted',replay.issue.message)
    throw new Stop('error','恢复的逐行记录未通过核验。')
  }
  return replay
}

// Re-intern both arguments of an equation in order; syntax numbers from
// different manuscripts have no meaning until their inputs have been matched.
function checkTarget(original,proposed,tick){
  const map=[]
  for(const [op,a,b,c] of proposed.T.rows){
    tick()
    const row=op==='name'?[op,a]:op==='M'?[op,a,map[b],map[c]]:[op,map[a]]
    map.push(original.T.map.get(JSON.stringify(row))??-1)
  }
  const r=original.rows.at(-1),s=proposed.rows.at(-1)
  const equal=(g,h)=>same(g.slice(1),[h[1],...h.slice(2).map(k=>map[k])])
  bug(original.calculus===proposed.calculus&&r.path.length===s.path.length&&equal(r.goal,s.goal),
    '候选稿的演算或末判断改变。')
  for(let i=0;i<r.path.length;++i){
    tick()
    bug(equal(original.tables[r.path[i]],proposed.tables[s.path[i]]),'候选稿的末表改变。')
  }
}

// Z34. Keep original slices, including multiline syntax. Reuse each retained
// rule with freshly numbered premises instead of copying its old positions.
function trim(plan,upper,tick,options){
  const {rows,header}=plan,{steps}=upper
  const at=rows.findIndex(r=>same(r.goal,rows.at(-1).goal)),mark=new Set([at])
  for(let i=at;i>=0;--i){
    tick()
    if(mark.has(i))for(const p of steps[i][2])mark.add(p-1)
  }
  const pos=new Map(),out=[],lines=[header.raw]
  for(let i=0;i<=at;++i){
    tick()
    if(!mark.has(i))continue
    const key=id(rows[i].goal)
    if(pos.has(key))continue
    const [rule,params,premises]=steps[i]
    const refs=premises.map(j=>pos.get(id(rows[j-1].goal)))
    bug(refs.every(n=>n>0),'删行后缺少实际使用的前提。')
    lines.push(rows[i].raw);out.push([rule,params,refs]);pos.set(key,out.length)
  }
  if(out.length===steps.length)return upper
  const source=lines.join('\n')
  const result=checkProof(source,{format:JUDGMENTS,source,failed:0,steps:out},options)
  checkTarget(plan,result.plan,tick)
  return result.proof
}

function witness(plan,problem,state,tick,options){
  const {goals,terms,path}=problem,sourceRow=new Map()
  for(const r of plan.rows){tick();sourceRow.set(id(r.goal),r.raw)}
  const view=notation({T:{rows:terms},tables:plan.tables},tick)
  const lines=[plan.header.raw]
  let total=lines[0].length
  for(const i of state){
    tick()
    const [p,...rest]=goals[i],goal=[path[p],...rest]
    const row=sourceRow.get(id(goal))??view.judgment(goal)
    bound((total+=row.length+1)<=65536,'候选判断稿超出可打印容量。')
    lines.push(row)
  }
  const source=lines.join('\n'),proof=recoverJudgments(source,options)
  bug(!proof.failed,'新生成的判断列不满足逐行推导条件。')
  const checked=checkProof(source,proof,options)
  checkTarget(plan,checked.plan,tick)
  return checked.proof
}

// Match the existing strict JSON reader. The scaffold reserves up to B+1
// empty layers. Dictionary entries and actual states add only ASCII tokens.
// Include the separating comma even for the first newly stored entry.
const MAX_NODES=1_400_010
function nodes(x){
  if(!x||typeof x!=='object')return 1
  let n=1
  for(const y of Array.isArray(x)?x:Object.values(x))n+=nodes(y)
  return n
}
function wireMeter(upper,proof,B,problem){
  const layers=Array.from({length:B+1},()=>[])
  layers[0].push([])
  const skeleton={format:JUDGMENT_MINIMUM,status:'excluded',bound:B,upper,proof,
    negative:{terms:[],goals:[],layers}}
  let room=MAX_NODES-nodes(skeleton)
  let space=CAPS.bytes-new TextEncoder().encode(JSON.stringify(skeleton)).length
  let t=problem.base,g=0
  function add(row){
    room-=row.length+1
    space-=JSON.stringify(row).length+1
  }
  return s=>{
    while(t<problem.terms.length)add(problem.terms[t++])
    while(g<problem.goals.length)add(problem.goals[g++])
    add(s)
    return room>=0&&space>=0
  }
}

function publication(upper,proof,B,negative,stats,issue){
  const length=proof.steps.length,excludedThrough=negative.layers.length-1
  bug(excludedThrough<=B&&excludedThrough<length,'上下界不相容。')
  const status=excludedThrough===length-1?'minimum':excludedThrough===B?'excluded':'partial'
  const within=length<=B?true:excludedThrough===B?false:'unknown'
  const certificate={format:JUDGMENT_MINIMUM,status,bound:B,upper,proof,negative}
  bound(nodes(certificate)<=MAX_NODES,'查找证书的资料节点过多。')
  bytes(JSON.stringify(certificate))
  const result={ok:true,status,bound:B,length,excludedThrough,within,certificate,stats,
    resource:issue?'exhausted':'complete'}
  if(issue)result.issue=issue
  return result
}

export function produceJudgmentMinimum(source,options={}){
  let stage='options',upper,proof,B,problem,ready=false
  let layers=[[[]]]
  const stats={expanded:0,generated:0,retained:0,merged:0,pruned:0,passes:0,
    largestLayer:1,lastComplete:0,searchWork:0}
  // Any verified upper bound admits the zero-height negative certificate.
  let saved={depth:0,through:0,goals:0,extra:0,layers}
  function finish(issue){
    const L=saved.layers.slice(0,saved.depth+1)
    while(L.length<=saved.through)L.push([])
    const terms=problem?problem.terms.slice(problem.base,problem.base+saved.extra):[]
    const goals=problem?problem.goals.slice(0,saved.goals):[]
    return publication(upper,proof,B,{terms,goals,layers:L},stats,issue)
  }
  try{
    const {work,maxStates,bound:requested}=settings(options),ordinary={work}
    const charge=budget(ordinary)
    const tick=(n=1)=>{charge(n);stats.searchWork+=n}
    stage='source'
    need(typeof source==='string','判断稿必须是字串。')
    const recovered=recoverJudgments(source,ordinary)
    stage='upper'
    const checked=checkProof(source,recovered,ordinary)
    const {plan}=checked
    upper=checked.proof
    if(upper.failed){
      return {ok:false,status:'notDerivation',record:upper,
        issue:{stage,step:upper.failed,line:plan.rows[upper.failed-1].line,
          message:'所给判断列没有通过逐行核验。'}}
    }
    B=requested??upper.steps.length
    need(B<=upper.steps.length,'查找界不得超过原判断列行数。')
    proof=upper;ready=true
    stats.inputLength=upper.steps.length
    stage='trim'
    proof=trim(plan,upper,tick,ordinary)
    stats.trimmedLength=proof.steps.length
    const ceiling=Math.min(B,proof.steps.length-1)
    stats.searchBound=ceiling
    if(!ceiling)return finish()
    stage='obligations'
    problem=makeProblem(plan,tick)
    stats.basicLower=problem.initial
    stats.initialLower=problem.initial
    bug(problem.initial<=proof.steps.length,'初始下界超过已核验的推导长度。')
    // A checked weaker bound already certifies an initial run of empty layers.
    // Preserve it before attempting any optional, more expensive strengthening.
    saved={depth:0,through:Math.min(ceiling,problem.initial-1),goals:0,extra:0,layers}
    if(saved.through===ceiling)return finish()
    stage='strongBound'
    let strong
    try{
      stats.optimization={}
      strong=prepareMinimumBounds(plan,tick,stats.optimization)
    }catch(error){
      if(!(error instanceof Stop&&error.status==='exhausted'))throw error
      // A local memory or arithmetic limit need not prevent the old, sound
      // search. If work itself is spent the next charge terminates this pass.
      stats.boundFallback=error.message
    }
    if(strong){
      bug(strong.initial>=problem.initial&&strong.initial<=proof.steps.length,
        '加强后的初始下界与已核验推导不相容。')
      stats.initialLower=strong.initial
      saved.through=Math.min(ceiling,strong.initial-1)
      if(saved.through===ceiling)return finish()
    }
    const remaining=s=>{
      if(!strong)return problem.missing(s)
      if(!s.length)return strong.initial
      tick(s.length)
      return strong.missing(s.map(i=>problem.goals[i]))
    }
    // Try the smallest bound still open. Each pass is an independent Z40
    // search. A looser incumbent need not make the first frontier larger.
    for(let b=Math.min(ceiling,stats.initialLower);b<=ceiling;++b){
      layers=[[[]]]
      stats.passes++;stats.retained++;stats.lastComplete=0;stats.passBound=b
      const fits=wireMeter(upper,proof,B,problem)
      for(let d=0;d<=b;++d){
        stage='layer'
        const layer=layers[d]
        const left=[]
        // Z45. A completed layer that contains no target can justify extra
        // empty layers. Keep the earliest snapshot attaining the current bound.
        let e=b
        for(const s of layer){
          const gap=remaining(s)
          bug(gap>=1,'当前层中不应含有目标。')
          left.push(gap);e=Math.min(e,d+gap-1)
        }
        if(e>saved.through)saved={depth:d,through:e,layers,goals:problem.goals.length,
          extra:problem.terms.length-problem.base}
        if(saved.through===b)break
        stage='successors'
        const signatures=new Set(),next=[]
        let printFailure,capacityFailure
        for(let i=0;i<layer.length;++i){
          const s=layer[i]
          if(d+left[i]>b){stats.pruned++;continue}
          bound(stats.expanded<maxStates,'后继列举达到状态数上限。')
          for(const h of problem.extensions(s)){
            tick(s.length+1)
            stats.generated++
            const w=[...s,h]
            if(problem.isTarget(h)){
              bug(saved.through===d,'已找到的推导与排除界不相容。')
              stage='witness'
              try{
                proof=witness(plan,problem,w,tick,ordinary)
              }catch(err){
                const failure=fail(err,stage)
                if(failure.status!=='exhausted')throw err
                // Do not drop an actual shortest proof just because its text
                // cannot be printed. Other witnesses in the same layer may fit.
                printFailure=failure.issue
                stage='successors'
                continue
              }
              return finish()
            }
            if(printFailure||capacityFailure)continue
            const signature=w.slice().sort(cmp).join(',')
            if(signatures.has(signature)){stats.merged++;continue}
            if(!fits(w)){
              // A positive answer in this same pass needs only the earlier
              // layers, so finish scanning its candidates before stopping.
              capacityFailure={stage,message:'下一完整层超出逐行证书的节点数或字节数上限。'}
              continue
            }
            signatures.add(signature);next.push(w)
          }
          stats.expanded++
        }
        if(printFailure||capacityFailure)return finish(printFailure??capacityFailure)
        layers.push(next);stats.retained+=next.length
        stats.lastComplete=d+1
        stats.largestLayer=Math.max(stats.largestLayer,next.length)
        // The previous complete layer already proves absence through d. The
        // new layer was fully scanned for the goal, even before scoring it.
        if(d+1>saved.through)saved={depth:d+1,through:d+1,layers,goals:problem.goals.length,
          extra:problem.terms.length-problem.base}
      }
      bug(saved.through===b,'查找未按层数界终止。')
    }
    return finish()
  }catch(err){
    const failure=fail(err,stage)
    if(ready&&failure.status==='exhausted'){
      try{return finish(failure.issue)}
      catch(e){
        if(fail(e,'serialization').status!=='exhausted')return fail(e,'serialization')
        // Even the fallback is replayable, and makes no claim about an
        // interrupted update. It still retains the checked upper proof.
        saved={depth:0,through:problem?Math.min(B,proof.steps.length-1,stats.initialLower-1):0,goals:0,extra:0,layers:[[[]]]}
        try{return finish(failure.issue)}catch(other){return fail(other,'serialization')}
      }
    }
    return failure
  }
}
