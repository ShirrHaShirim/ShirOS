// Partition the remaining nonempty downsets as evenly as possible.
// Ties prefer the smaller row, then the larger column. The verifier has
// its own fixed question tree and checks coverage of all nine positions.
import {solveFaceSpectrum} from './face-spectrum.mjs'
import {verifyFaceClassDomain} from './face-spectrum-replay.mjs'

function probe(base,i,j){
  const row={},rows=[row],q={...base,root:0,rows}
  if(i===2||j===2)rows.push({left:[1]})
  if(i===1||j===1)q.tails=[{start:2,step:1,sides:'left'}]
  const child=d=>[d===2?1:['tail',0]]
  if(i)row.left=child(i)
  if(j)row.right=child(j)
  if(i&&j)row.mode='same'
  return q
}
function bisect(choices){
  let best=choices.length,pair
  for(let i=0;i<3;i++)for(let j=2;j>=0;j--){
    const yes=choices.filter(m=>m[i]>j).length
    const difference=Math.abs(2*yes-choices.length)
    if(difference<best){best=difference;pair=[i,j]}
  }
  return pair
}
export function produceProfile({question:q,anchor},options){
  const d=verifyFaceClassDomain(q,anchor,options)
  if(!d.ok)return d
  const tests=[]
  let choices=[]
  for(let a=1;a<=3;a++)for(let b=0;b<=a;b++)for(let c=0;c<=b;c++)choices.push([a,b,c])
  while(choices.length>1){
    const [i,j]=bisect(choices)
    const r=solveFaceSpectrum(probe(q,i,j),options)
    if(!r.ok)return r
    tests.push({i,j,proof:r.certificate})
    choices=choices.filter(m=>(m[i]>j)===(r.answer==='yes'))
  }
  return {ok:true,entry:{kind:'face-profile',syntax:'shirlean.face-profile/1',anchor,m:choices[0],tests}}
}
