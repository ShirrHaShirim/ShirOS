// Rebuild each spectrum independently of the producer. Fill downward
// rectangles for positive answers and upward rectangles for negative ones.
// Check coverage, the exact adaptive query order, and every proof.
import {fields,list,requireThat as need} from './spectrum-table-data.mjs'
import {verifyFaceClassDomain,verifyFaceSpectrum} from './face-spectrum-replay.mjs'

// Keys are the preceding answers, 0 for no and 1 for yes.
const queries=new Map([
  ['', [0,2]],
  ['0',[2,0]], ['1',[1,2]],
  ['00',[0,1]], ['01',[1,1]], ['10',[1,1]], ['11',[2,1]],
  ['000',[1,0]], ['001',[1,1]], ['010',[0,1]], ['011',[2,1]],
  ['100',[1,0]], ['101',[2,1]], ['110',[2,0]], ['111',[2,2]],
  ['0010',[1,0]], ['1001',[2,0]], ['1010',[2,0]]
])

function spectrum({names,s,t,J,M,term},a,b){
  const root={}
  if(a!==0)root.left=a===1?[['tail',0]]:[1]
  if(b!==0)root.right=b===1?[['tail',0]]:[1]
  if(a!==0&&b!==0)root.mode='same'
  const q={names,s,t,J,M,term,root:0,rows:[root]}
  if(Math.max(a,b)===2)q.rows.push({left:[1]})
  if([a,b].includes(1))q.tails=[{sides:'left',step:1,start:2}]
  return q
}
export function verifyProfile(p,c,entry,options){
  const domain=verifyFaceClassDomain(p.question,p.anchor,options)
  if(!domain.ok)return domain
  fields(entry,['kind','syntax','anchor','m','tests'])
  need(entry.kind==='face-profile'&&entry.syntax==='shirlean.face-profile/1'&&entry.anchor===p.anchor,
    '根项分类的判断、版本或原值不符。')
  list(entry.m,3)
  need(list(entry.tests).length<=5,'分类的测试谱超过五份。')
  const table=[[1,-1,-1],[-1,-1,-1],[-1,-1,-1]]
  const tests=[]
  let nodes=0,word=''
  for(const step of entry.tests){
    fields(step,['i','j','proof'])
    const next=queries.get(word)
    need(next&&next[0]===step.i&&next[1]===step.j,'测试位置不符或已有完整的分类结果。')
    const [r,col]=next
    need(table[r][col]===-1,'同一位置已经确定。')
    const ans=verifyFaceSpectrum(spectrum(p.question,r,col),step.proof,options)
    if(!ans.ok)return ans
    const n=step.proof.proof.nodes.length,yes=ans.answer==='yes'
    word+=yes?'1':'0'
    nodes+=n
    tests.push({i:r,j:col,answer:ans.answer,nodes:n})
    for(let i=0;i<3;i++)for(let j=0;j<3;j++){
      if(yes?i<=r&&j<=col:i>=r&&j>=col){
        need(table[i][j]===-1||table[i][j]===Number(yes),'各次测试的结果相互矛盾。')
        table[i][j]=Number(yes)
      }
    }
  }
  need(!queries.has(word),'未完成规定的询问。')
  const m=table.map(row=>row.reduce((a,b)=>a+b,0))
  need(table.every(row=>!row.includes(-1)),'分类证书遗漏了尚未确定的位置。')
  need(m.every((n,i)=>n===entry.m[i]),'所报分类与核验所得表不符。')
  return report(p,c,{tests,m,table,nodes,anchor:p.anchor})
}
function report(p,certificate,profile){
  const {tests,m,nodes,anchor}=profile,judgment='face-spectrum',status='verified'
  const title='根项的分支逆谱分类'
  const rule='原值 '+anchor+' 的两面、提升和第一轴自复合都等于自身。根项的两面均为该原值，与它双向可达的原值只有它自身。'
  const claim='三行长度为 ('+m.join(', ')+')。'
  const summary=claim+'已核验 '+tests.length+' 份测试谱，共 '+nodes+' 个证书节点。'
  const aliases=[],rows=p.places.map(place=>{
    const row={...place,givens:[],checks:[],state:'declared'}
    if(place===p.root)Object.assign(row,{judgment,state:status,note:summary,statement:place.raw})
    if(place.kind==='faceData')aliases.push({line:place.line,text:place.raw})
    return row
  })
  const stats={goals:1,conditions:aliases.length,steps:nodes,nodes,heads:0,separated:0}
  const basis=[{kind:judgment,header:title,line:p.root.line,conditions:[],aliases,refs:[],calls:[],
    goals:1,steps:nodes,separations:0,result:rule+summary,resultLine:p.root.line}]
  return {ok:true,mode:'replay',judgment,profile,status,claim,summary,rows,basis,stats,certificate,
    faceSpectrum:{title,rule,root:p.root}}
}
