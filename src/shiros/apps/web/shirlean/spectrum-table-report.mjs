// Text for the workbench and command line, constructed after replay only.
export function tableRowLabel([side,g,j,axes]) {
  return (side==='left'?'左':'右')+'侧，候选 '+g+'，第 '+j+' 层，['+axes.join(', ')+']'
}
export function tableReasonLabel([op,id,active]) {
  if (op==='share') return '行 '+active+' 已使目标末层表非空，故须收录行 '+id+' 的轴号'
  return '由行 '+id+({source:' 取源面',target:' 取靶面',decrement:' 把首位减一并保留下一层所需的各对轴号',
    one:' 在同一末层表由 [2] 得到 [1]'})[op]
}
export function spectrumTableReport(parsed,result,certificate) {
  const {question:q,locations:loc,source,mode}=parsed
  const proof=certificate.answers[0].proof.proof
  const exact=mode==='exact',yes=result.answer==='yes',details=result.summary
  const title=exact?'有限后续轴号表的精确实现':'有限后续轴号表的最小补全'
  const scope='在源和靶相同的全轴模型中，同时指定各侧、各候选和各层的表。比较表时只看行的成员关系。'
  const rules='逐层检查源面、靶面和正的首位减一结果。各非空末层表须相同，包含 [2] 时还须包含 [1]。'
  const claim=exact?(yes?'所给各表可同时精确实现。':'所给各表不能同时精确实现。'):
    yes?'存在满足所给条件的最小补全。':'不存在满足所给条件的补全。'
  const steps=(proof.additions??[]).map(([row,reason],i)=>'行 '+(q.rows.length+i)+'　'+
    tableRowLabel(row)+'。'+tableReasonLabel(reason)+'。')
  const projection=proof.kind==='projection'?result.witness:null
  if (projection) {
    const {depth,drop,position,from,one,active,other}=projection
    if (depth>0) steps.push('从行 '+from+' 取 '+(depth-1)+' 次源面，再取一次'+(position%2?'源':'靶')+'面。')
    if (drop) steps.push('从行 '+from+' 的位置 '+position+' 所给的轴号起，逐层将首位减一，共 '+drop+' 次。')
    if (one) steps.push('末层已有 [2]，所以同表须有 [1]。')
    if (active.length) steps.push('原行 '+active[0]+' 取 '+other+' 次源面使目标末层表非空，故所求行也在此表中。')
  }
  let note
  if (yes) {
    note=rules+(exact?'':'每条补行均由此前的行强制，补全后避开全部禁行。')+
      '共 '+details.distinct+' 个不同成员，新增 '+details.added+' 个。'+
      '有限字模型有 '+details.alphabetSize+' 个字母，按 '+details.occurrences+' 次出现构造 '+details.positions+
      ' 个协调胞位置。'+(details.extraOne?'各非空末层还可用两次提升所得的顶胞实现 [1]。':'')
  } else if (projection) {
    note='由行 '+proof.from+' 的位置 '+proof.position+' 推出的行与禁行 '+proof.ban+
      ' 相同，位置为'+tableRowLabel(projection.required)+'。'+steps.join('')
  } else if (proof.kind==='gap') {
    note=tableReasonLabel(proof.reason)+'。原表缺少必需行，位置为'+tableRowLabel(result.witness.missing)+'。'
  } else {
    note='必需行 '+proof.at+' 与禁行 '+proof.ban+' 相同，位置为'+tableRowLabel(result.witness.required)+'。'
  }
  const judgment='spectrum-table',status='verified',text=source.split(/\r\n?|\n/u)
  const rows=[],aliases=[]
  function add(at,kind,note) {
    const {line,column,last}=at,raw=text.slice(line-1,last).join('\n')
    const row={kind,line,column,last,raw,state:kind==='apply'?status:'declared',note,givens:[],checks:[]}
    rows.push(row)
    if (kind!=='apply') aliases.push({line,text:raw.trim()})
    return row
  }
  const goal=add(loc.header,'apply',claim+note)
  goal.judgment=judgment
  goal.statement=title+' · k = '+q.k+'，G = '+q.G
  for (const [key,i] of loc.order) {
    const ban=key==='forbidden'
    add(loc[key][i],ban?'spectrumBan':'spectrumRow',
      (ban?'禁行 ':'行 ')+i+'　'+tableRowLabel(q[key][i])+'。')
  }
  const stats={goals:1,conditions:q.forbidden.length,steps:1+(projection?.inferences??steps.length)+(details?.positions??0),
    separated:0,given:q.rows.length,inferences:projection?.inferences??steps.length}
  if (yes) stats.added=details.added
  const basis=[{kind:judgment,header:title,line:goal.line,conditions:[],aliases,calls:[],refs:[],
    inferences:stats.inferences,derivation:projection?[]:steps,
    result:scope+claim+note,resultLine:goal.line,goals:1,steps:stats.steps,separations:0}]
  const info={title,label:claim,scope,rules,note,steps,locations:loc}
  if (yes) Object.assign(info,{counts:details,completed:result.completed})
  else info.witness=result.witness
  return {ok:true,mode:'replay',status,judgment,answer:result.answer,claim,summary:claim+note,
    stats,basis,rows,certificate,spectrumTable:info}
}

