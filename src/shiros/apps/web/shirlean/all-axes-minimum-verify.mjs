import {perform,ref,nat,keys,check,row,snapshot,equal,bound} from './all-axes-data.mjs'
import {conditions} from './all-axes-conditions-data.mjs'
import {finiteExpGraph} from './finite-exp-present.mjs'
import {checkAllAxesMerges} from './all-axes-verify.mjs'
import {checkRealization} from './all-axes-separation.mjs'
export const MINIMUM_FORMAT='shirlean.all-axes-minimum/1'

// For a strict lower bound, a split lists k selected positions. Any solution
// with fewer than k shapes identifies at least one of their unordered pairs.
// Replay must verify *every* such alternative under its own local equations.
export function verifyAllAxesMinimum(input,certificate,options={}){
 return perform(options,(tick,stage)=>{
  const {question,graph:g,different}=conditions(input,finiteExpGraph,tick,stage)
  const {roots}=g
  stage('certificate')
  const c=snapshot(certificate,tick,1200000)
  keys(c,['format','question','graph','minimum','upper','lower'])
  check(c.format===MINIMUM_FORMAT&&equal(c.question,question,tick)&&equal(c.graph,g,tick),'最小值证据与输入不符。')
  const {minimum:k,upper,lower}=c
  check(Array.isArray(lower),'下界证明须为数组。')
  bound(lower.length<=20000,'下界证明的节点过多。')
  const H=g.H.slice(),graph={...g,H},base=H.length
  // Lower branches begin with exactly the original table. The upper witness
  // owns a separate list, so voluntary identifications can never reach them.
  function conflict(line){
   check(row(line,4)&&line[0]==='fail'&&ref(line[1],different.length),'冲突证据不完整。')
   const q=checkAllAxesMerges(graph,line[2],line[3],tick)
   const [a,b]=different[line[1]]
   check(q[a]===q[b],'冲突对应的两项未被强制合并。')
  }
  if(k===null){
   stage('conflict')
   check(upper===null&&lower.length===1,'无解时只给原条件下的一支冲突证据。')
   conflict(lower[0])
   return {ok:true,status:'verified',answer:'no',minimum:null,conflict:lower[0][1]}
  }
  stage('upper')
  check(nat(k)&&k<=roots.length&&(k===0)===(roots.length===0),'最小树数与指定族长度不合。')
  keys(upper,['pairs','steps','classes','realization'])
  check(Array.isArray(upper.pairs),'实现上界的附加同树对缺失。')
  bound(upper.pairs.length<=5000,'上界用到的附加同树对过多。')
  const upperGraph={...g,H:g.H.slice()}
  for(const pair of upper.pairs){
   tick()
   check(row(pair,2)&&pair.every(i=>ref(i,roots.length)),'实现上界时选取的位置越界。')
   upperGraph.H.push([roots[pair[0]],roots[pair[1]],'upper',upperGraph.H.length-base])
  }
  const q=checkAllAxesMerges(upperGraph,upper.steps,upper.classes,tick)
  const witness=checkRealization(upperGraph,q,upper.realization,tick)
  tick(roots.length+different.length+q.length)
  for(const [x,y]of different)check(q[x]!==q[y],'实现上界时未满足不同条件。')
  const images=roots.map(r=>q[r])
  check(new Set(images).size===k,'上界代换的树数不符。')
  const p=new Set(q).size-1
  check(witness.level<=p,'上界代换的构造级号超过非零类数。')
  stage('lower')
  let cursor=0,leaves=0
  function visit(depth){
   tick();bound(depth<=512,'下界证明的嵌套过深。')
   const line=lower[cursor++]
   check(Array.isArray(line),'下界证明缺少分支。')
   if(line[0]==='fail'){conflict(line);leaves++;return}
   check(row(line,2)&&line[0]==='split'&&row(line[1],k),'下界的分支应恰好给出所称最小数个位置。')
   const points=line[1]
   tick(k)
   check(points.every(i=>ref(i,roots.length))&&new Set(points).size===k,'下界分支的位置缺失、越界或重复。')
   // Column-first order is part of the evidence format.
   for(let j=1;j<k;j++)for(let i=0;i<j;i++){
    H.push([roots[points[i]],roots[points[j]],'split',depth])
    try{visit(depth+1)}finally{H.pop()}
   }
  }
  if(k>1)visit(0)
  check(cursor===lower.length,'下界证据有多余的节点。')
  return {ok:true,status:'verified',answer:'yes',minimum:k,images,summary:{
   ...witness,levelBound:p,vertices:g.size,zero:g.size,branches:lower.length-leaves,leaves,
   minimumSourceNames:Number(question.names.length>0)
  }}
 })
}
