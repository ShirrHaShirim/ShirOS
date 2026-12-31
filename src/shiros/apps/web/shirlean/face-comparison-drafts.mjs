import {sharpPair,decisive,fiveRows} from './face-delay-examples.mjs'
export {fiveRows}
const small=[
  '  cell e : e -> e',
  '  cell p : e -> e',
  '  identity(e) == e',
  '  compose(p, e) == e',
  '  root e @1 e at e via p'
]
const large=small.slice()
large.splice(2,0,'  cell x : p -> e')
function pair(a,b){return ['faceComparison','left',...a,'right',...b,''].join('\n')}
function lines({names,s,t,J,M}){
  const out=names.map((x,i)=>'cell '+x+' : '+s[i]+' -> '+t[i])
  J.forEach((v,i)=>{if(v!==null)out.push('identity('+names[i]+') == '+v)})
  for(const [y,x,z] of M)out.push('compose('+y+', '+x+') == '+z)
  return out
}
function delayPair(reverse){
  const unit=spec=>[...lines(spec.table),'root x at e via e'].map(x=>'  '+x)
  const {left,right}=sharpPair(reverse)
  return pair(unit(left),unit(right))
}
export const delayExample=delayPair(false)
export function terminalExample(h,i,side){
  if(!['left','right'].includes(side))throw Error('请选择左表或右表。')
  const q=decisive(h,i,sharpPair()[side])
  const out=['faceSpectrum',...lines(q)]
  q.tails.forEach((t,k)=>out.push('tail end'+k+' left start='+t.start+' step=1'))
  q.rows.forEach((r,k)=>{
    let name='state d'+k+(r.mode?' '+r.mode:'')
    for(const s of ['left','right'])if(r[s])name+=' '+s+' ['+r[s].map(x=>typeof x==='number'?'d'+x:'end'+x[1]).join(', ')+']'
    out.push(name)
  })
  const address=['left(0)',...Array(h-2).fill('right(0)')]
  out.push('root x in d0','read ['+address.join(', ')+']','')
  return out.join('\n')
}
export const faceComparisonDrafts=[
  {title:'两表比较 · 第二轴最深靶面的分离',source:pair(large,small)},
  {title:'两表比较 · 逐个有限深度的包含',source:pair(small,large)},
  {title:'两表比较 · 九个原值到十四个原值',source:delayExample},
  {title:'两表比较 · 十四个原值到九个原值',source:delayPair(true)}
]
