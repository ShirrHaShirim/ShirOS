import {check,keys,ref,row,snapshot,problem,Fault} from './all-axes-data.mjs'
export const CONDITIONS_FORMAT='shirlean.all-axes-conditions/1'

// Additional equalities may constrain an existing substitution. They may
// never be used to form an expression in the initial presentation.
export function conditions(input,compile,tick,stage){
 const question=snapshot(input,tick,200000)
 keys(question,['names','terms','declarations','roots','same','congruent','different'])
 const {names,terms,declarations,roots}=question
 const {g}=problem({names,terms,declarations,roots,tests:[]},compile,tick,stage)
 stage('conditions')
 const records={}
 for(const field of ['same','congruent','different']){
  const list=question[field]
  check(Array.isArray(list),'附加条件须为二元对列表。')
  records[field]=list.map((a,index)=>{
   tick()
   if(!row(a,2)||!a.every(x=>ref(x,roots.length)||x===null&&field!=='congruent')){
    const e=new Fault('invalid','附加条件的位置越界，或实际同余中出现了空标记。')
    e.location={field,index};throw e
   }
   return a.map(i=>i===null?g.size:g.roots[i])
  })
 }
 const H=[...g.H]
 for(const field of ['same','congruent'])
  for(const [i,[a,b]]of records[field].entries())H.push([a,b,field,i])
 return {question,graph:{...g,H},different:records.different}
}
