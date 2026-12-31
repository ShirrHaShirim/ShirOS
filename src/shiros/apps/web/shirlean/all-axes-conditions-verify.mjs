import {perform,snapshot,check,ref,equal,keys} from './all-axes-data.mjs'
import {checkAllAxesMerges} from './all-axes-verify.mjs'
import {checkRealization} from './all-axes-separation.mjs'
import {finiteExpGraph} from './finite-exp-present.mjs'
import {CONDITIONS_FORMAT,conditions} from './all-axes-conditions-data.mjs'

export function verifyAllAxesConditions(input,certificate,options={}){
 return perform(options,(tick,stage)=>{
  const {question,graph:g,different}=conditions(input,finiteExpGraph,tick,stage)
  stage('certificate')
  const c=snapshot(certificate,tick,1200000)
  keys(c,['format','question','graph','steps','classes','realization','conflict'])
  check(c.format===CONDITIONS_FORMAT&&equal(question,c.question,tick),'附加条件的证据格式或原问题不符。')
  check(equal(g,c.graph,tick),'附加条件或有限表不符。')
  stage('merges')
  const q=checkAllAxesMerges(g,c.steps,c.classes,tick)
  if(c.conflict!==null){
   stage('conflict')
   check(c.realization===null&&ref(c.conflict,different.length),'无解证据需要不同对的下标，且不含代换。')
   const [x,y]=different[c.conflict]
   check(q[x]===q[y],'所指的不同对没有被已证步骤强制合并。')
   return {ok:true,status:'verified',answer:'no',conflict:c.conflict}
  }
  stage('substitution')
  const witness=checkRealization(g,q,c.realization,tick)
  tick(different.length+g.roots.length+q.length)
  for(const [x,y]of different)check(q[x]!==q[y],'代换未分离某一对要求不同的树。')
  const p=new Set(q).size-1
  check(witness.level<=p,'代换的构造级号上界超过非零类数。')
  const classes=g.roots.map(x=>q[x]),basic=classes.map(x=>x===g.size),hits=new Set(classes)
  const summary={...witness,levelBound:p,nonzero:p,vertices:g.size,zero:g.size,
   minimumSourceNames:Number(question.names.length>0),
   maximumShapes:hits.size,maximumNonbasicShapes:hits.size-Number(hits.has(g.size))}
  return {ok:true,status:'verified',answer:'yes',conflict:null,classes,basic,summary}
 })
}
