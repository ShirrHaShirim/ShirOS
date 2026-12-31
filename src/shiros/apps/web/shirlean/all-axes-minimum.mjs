import {perform,bound} from './all-axes-data.mjs'
import {conditions} from './all-axes-conditions-data.mjs'
import {finiteExpGraph} from './finite-exp-graph.mjs'
import {partition} from './all-axes-partition.mjs'
import {realize} from './all-axes-realizer.mjs'
import {MINIMUM_FORMAT,verifyAllAxesMinimum} from './all-axes-minimum-verify.mjs'
export {verifyAllAxesMinimum}

// Optimize the number of distinct S trees among roots under all conditions.
// No bound on source size or grades is guessed by the search.
export function solveAllAxesMinimum(input,options={}){
 return perform(options,(tick,stage)=>{
  const {question,graph:g,different}=conditions(input,finiteExpGraph,tick,stage)
  stage('search')
  const H=g.H.slice(),graph={...g,H},pairs=[]
  function examine(){
   const state=partition(graph,tick)
   tick(different.length+g.roots.length+1)
   const bad=different.findIndex(([a,b])=>state.q[a]===state.q[b])
   if(bad!==-1)return {fail:['fail',bad,state.steps,state.q]}
   const positions=[],seen=new Set()
   for(const [i,v]of g.roots.entries()){
    const cl=state.q[v]
    if(seen.has(cl))continue
    seen.add(cl);positions.push(i)
   }
   return {state,positions}
  }
  const first=examine()
  let lower=[],upper=null,minimum=null
  if(first.fail)lower=[first.fail]
  else {
   let best={...first,pairs:[]}
   function append(a,b){
    H.push([g.roots[a],g.roots[b],'split',pairs.length])
    pairs.push([a,b])
   }
   function back(){H.pop();pairs.pop()}
   // Test all equal first. This includes arbitrary equations with an empty
   // list of disequalities and avoids a long chain of singleton collapses.
   if(first.positions.length>1){
    for(const i of first.positions.slice(1))append(first.positions[0],i)
    const unified=examine()
    if(!unified.fail)best={...unified,pairs:pairs.slice()}
    while(pairs.length)back()
   }
   while(best.positions.length>1){
    const goal=best.positions.length
    lower=[]
    let stored=0
    function write(record,cost){
     stored+=cost
     bound(lower.length<20000&&stored<=1200000,'最少树数的下界证据过大。')
     lower.push(record)
    }
    function branch(current){
     tick();bound(pairs.length<=512,'最少树数的证明分支过深。')
     if(current.fail){
      const [, ,steps,classes]=current.fail
      let length=classes.length+6
      for(const s of steps)length+=s[0]==='cycle'?4+5*s[1].length:s.length+1
      write(current.fail,length)
      return false
     }
     if(current.positions.length<goal){
      best={...current,pairs:pairs.slice()}
      return true
     }
     const selected=current.positions.slice(0,goal)
     write(['split',selected],goal+3)
     for(let j=1;j<goal;j++)for(let i=0;i<j;i++){
      append(selected[i],selected[j])
      const better=branch(examine())
      back()
      if(better)return true
     }
     return false
    }
    if(!branch(first))break
    lower=[]
   }
   minimum=best.positions.length
   stage('realization')
   upper={pairs:best.pairs,steps:best.state.steps,classes:best.state.q,realization:realize(g,best.state,tick)}
  }
  const certificate={format:MINIMUM_FORMAT,question,graph:g,minimum,upper,lower}
  stage('replay')
  const result=verifyAllAxesMinimum(question,certificate,options)
  if(result.ok)return {...result,certificate}
  return result.status==='invalid'?{ok:false,status:'error',issue:{...result.issue,origin:'replay'}}:result
 })
}
