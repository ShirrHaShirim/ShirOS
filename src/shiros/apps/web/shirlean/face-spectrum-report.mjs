// Presentation rows and spectrum rows are kept separate from proof nodes.
// Proof node order is arbitrary. In particular the first node need not be the root.
export function stateName(info,row){
  return typeof row==='number'?info.rowNames[row]:info.tailNames[row[1]]
}
export function keyLabel(info,[row,r]){
  const id=stateName(info,row)
  if(r[0]==='T')return id+' · 第 '+r[1]+' 次靶为 '+r[2]
  if(r[0]==='A')return id+' · 宽 '+r[1]+'，'+(r[2]===null?'取靶次数不足':'取靶值 '+r[2])
  return id+' · '+r[1]+' → '+r[2]+'，'+(r[3]===null?'非叶':'叶 '+r[3])+'，可达 '+r[4].join('、')
}
export function addressLabel(address){
  return '['+address.map(([side,slot])=>side+'('+slot+')').join(', ')+']'
}
export function headAxes(q,path){
  let k
  return path.heads.map(({at:[row]})=>{
    if(typeof row==='number'){
      const r=q.rows[row]
      return ['left','right'].filter(s=>r[s]).map(s=>[s,(r[s].length+1)/2])
    }
    const t=q.tails[row[1]]
    k=k===undefined?t.start:k+t.step
    return (t.sides==='both'?['left','right']:[t.sides]).map(s=>[s,k])
  })
}
export function slotLabel(s,i){
  return (s==='left'?'左':'右')+' '+i+' · '+(!i?'顶':(i%2?'源面 ':'靶面 ')+Math.ceil(i/2))
}
export function faceSpectrumReport(p,certificate){
  const {proof,expansion}=certificate.answers[0]
  const {answer,proof:{nodes}}=proof,yes=answer==='yes',q=p.question
  const judgment='face-spectrum',status=yes?'proved':'insufficient'
  const title='有限取面表上的分支逆谱'
  const claim=yes?'已证明所给呈示强制根项具有指定的完整逆谱。':
    '当前呈示不足以推出根项具有指定的完整逆谱。'
  const scope='取面表给出全部源和靶。提升和第一轴复合只采用列出的等式。判断范围是满足这些条件的全轴模型中的全部赋值。'
  const rule=yes?'逐个核对候选和各位置的后继，所有后继均有记录。':
    '在这张表的正规式模型中，列出的每个记录都没有合法选择，或每种合法选择都有一个位置只能转入严格低秩的失败记录。'
  const info={title,scope,rule,rowNames:p.rowNames,tailNames:p.tailNames,
    root:p.root,read:p.read,address:p.address,axes:expansion?headAxes(q,expansion):[]}
  const counts=nodes.length+(yes?' 个见证节点。':' 条删除记录。')
  const extra=expansion?'已核验地址 '+addressLabel(p.address)+' 上的 '+expansion.heads.length+
    ' 个头部和 '+expansion.terms.length+' 个项。':p.read?'未取得正证书，未展开地址。':''
  const summary=claim+'证书含 '+counts+extra
  const aliases=[],rows=p.places.map(place=>{
    const item={...place,givens:[],checks:[],state:'declared'}
    if(place===p.root)Object.assign(item,{judgment,status,state:status,statement:place.raw,note:summary})
    else if(place===p.read)item.note=extra
    if(place.kind==='faceData'||place.kind==='faceState')aliases.push({line:place.line,text:place.raw})
    return item
  })
  const stats={goals:1,conditions:p.places.filter(x=>x.kind==='faceData').length,separated:0,
    nodes:nodes.length,heads:expansion?.heads.length??0,steps:nodes.length+(expansion?.heads.length??0)}
  const basis=[{kind:judgment,header:title,line:p.root.line,goals:1,steps:stats.steps,separations:0,
    conditions:[],aliases,calls:[],refs:[],result:scope+summary+rule,resultLine:p.root.line}]
  return {ok:true,mode:'replay',judgment,status,answer,claim,summary,rows,basis,stats,certificate,faceSpectrum:info}
}
