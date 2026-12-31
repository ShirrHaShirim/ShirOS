// Only the independently reconstructed readings and checked input are displayed.
const titles={common:'左右收缩的共用候选',keepLeft:'保留左候选和左收缩',keepRight:'保留右候选和右收缩',
  transport:'沿比较变换根候选',compare:'从两份见证构造比较'};

export function termText([op,a,b,c]) {
  if(op==='name')return a;
  if(op==='K')return 'κ'+a+'('+b.map(id=>'#'+id).join(', ')+')';
  if(op==='M')return 'compose(#'+b+', #'+c+', axis='+a+')';
  return (op==='I'?'identity':op)+'(#'+a+')';
}

// Presence of a finite reading does not certify the inputs. This report is
// constructed only after replaying both witness constructions and their roots.
function verifiedInputs(p,bindings) {
  const inputs=p.trees.map(({name,line,producer,atom},input)=>{
    const rules=atom.kind==='corule'?atom.q.rules.map((r,i)=>({name:r.name,line:atom.ruleLines[i]})):[];
    const rows=bindings.rows.filter(r=>r.input===input);
    const heads=rows.filter(r=>r.stage==='input').length;
    return {name,line,producer,kind:atom.kind,complete:true,rules,heads,calls:rows.length-heads};
  });
  const heads=inputs[0].heads+inputs[1].heads;
  const producers=p.producers.map(({name,line})=>({name,line}));
  return {inputs,bindings,heads,calls:bindings.rows.length-heads,producers};
}

export function commonCandidateReport(p,mode,certificate,sourceDimension) {
  const {operation,query,refs}=p;
  const {output,seedCertificate}=certificate.answers[0].proof;
  const {depth,readings,dag}=output;
  const graded=p.graded===true;
  const rootDimension=graded?sourceDimension+Number(operation==='compare'):null;
  const lazy=p.lazy===true?verifiedInputs(p,certificate.answers[0].proof.bindings):null;
  const title=(lazy?'完整见证 · ':'')+(graded?'分层演算 · ':'')+titles[operation],judgment='common-candidate';
  const heads=readings.filter(a=>Object.hasOwn(a,'candidate')).length;
  const count=readings.length,mainOnly=count-heads;
  const result=query.kind==='cut'?'已构造深度为 '+depth+' 的截断':
    query.kind==='heads'?'已核验 '+count+' 个所列地址的头部':'已读取深度 '+depth+' 处的 '+count+' 个主胞';
  const claim=(lazy?'两份完整输入见证已核验 · ':'')+(graded?'分层演算 · 输出根主胞在第 '+rootDimension+' 层 · '+result:result);
  const summary=claim+'。';
  const first=readings[0];
  const place=first.address?'地址 '+first.address+' 处':'根处';
  const read=id=>'#'+id+'（'+termText(dag.terms[id])+'）';
  const detail=place+'的主胞为 '+read(first.main)+'。'+(Object.hasOwn(first,'candidate')?
    '候选为 '+read(first.candidate)+'，左、右收缩分别为 #'+first.left+'、#'+first.right+'。':'');
  const purpose=operation==='compare'?'所得比较从 '+refs.u+' 指向 '+refs.y+'。':
    depth===0?'深度为零，仅含根主胞。':
    operation==='common'?'根候选取 compose('+refs.y+', compose('+refs.x+', '+refs.z+'))。':
    operation==='transport'?'用从 '+refs.u+' 到 '+refs.y+' 的比较将根候选换为 '+refs.u+'。':
    operation==='keepLeft'?'保留根候选 '+refs.y+' 和左收缩的给定截断。':'保留根候选 '+refs.z+' 和右收缩的给定截断。';
  const note=(lazy?'本次读取输入头部 '+lazy.heads+' 个，核对原规则调用 '+lazy.calls+' 次。输出按查询列出 '+count+' 条读数。':'')+
    (lazy?purpose.replace('给定截断','给定见证'):purpose)+detail+(graded?'该处主胞在第 '+dag.dims[first.main]+' 层。':'');
  const states=lazy?0:p.trees.reduce((n,t)=>n+t.nodes.length,0);
  const aliases=[],conditions=[],rows=[];
  const notes={witness:'已核验这份完整见证的构造和根处条件。',
    producer:'对给定见证保留根主胞和候选，按两条规则产生后继。',
    successor:'已核验本侧后继的边界和调用。',
    corule:'已核验局部前提下的头部和两侧后继调用。',coinduct:'根调用及其实参已核验。',
    rule:'已核验这份谱或规则中的声明。',tree:'按首行指定的次序读取见证。首个状态是根。',state:'本状态给出的项、边界和后继引用已逐项核对。',
    cell:'引入基本名字。',arrow:'给出箭胞的源和靶。',bridge:'核对两端的平行性，再引入比较胞。',
    let:'在已有声明下展开别名。',assume:'核验两端的形成，再加入同余条件。'};
  for(const row of p.rows) {
    const {kind,line,column,last,raw,text}=row;
    if(kind==='end')continue;
    const goal=kind==='header';
    rows.push({kind:goal?'apply':'commonInput',line,column,last,raw,givens:[],checks:[],
      state:goal?'proved':'declared',note:goal?note:notes[kind],
      ...(goal?{statement:text,scope:title,judgment}:{})});
    if(kind==='assume')conditions.push({line,text:text.slice(7)});
    else if(!goal)aliases.push({line,text});
  }
  const stats={goals:1,conditions:conditions.length,trees:p.trees.length,states,heads,mainOnly,
    steps:count+dag.terms.length+seedCertificate.trace.length,separated:0,
    terms:dag.terms.length,symbols:dag.symbols.length,admissions:seedCertificate.admissions.length};
  const basis=[{kind:judgment,header:title,line:p.line,conditions,aliases,calls:[],
    refs:[{id:'1.1.34',title:'标准弱逆见证'},
      {id:'core-inverse-composition',title:'标准可逆性对各轴复合的封闭性'},
      {id:'core-common-candidate',title:'左右收缩的共用候选'},
      ...(['keepLeft','keepRight','compare'].includes(operation)?
        [{id:'core-keep-candidate',title:'保留原候选和单侧收缩'}]:[]),
      ...(['transport','compare'].includes(operation)?
        [{id:'core-root-candidate-test',title:'给定根处反向候选的判据'}]:[])],
    result:summary+note,resultLine:p.line,goals:1,steps:stats.steps,separations:0}];
  const commonCandidate={operation,query,refs,title,depth,readings,dag};
  if(lazy) {
    commonCandidate.lazy=true;
    commonCandidate.inputs=lazy.inputs;
    commonCandidate.producers=lazy.producers;
    commonCandidate.bindings=lazy.bindings;
    Object.assign(stats,{completeInputs:lazy.inputs.length,inputHeads:lazy.heads,ruleCalls:lazy.calls,producers:p.producers.length});
  }
  if(graded) {
    commonCandidate.graded=true;
    commonCandidate.sourceDimension=sourceDimension;
    commonCandidate.rootDimension=rootDimension;
    // The admission order is independent of the numbering in the output DAG.
    commonCandidate.admissions=seedCertificate.admissions.map(({level},i)=>{
      const {inputs,output}=seedCertificate.grading.symbols[i];
      return {level,inputs,output};
    });
  }
  return {ok:true,mode,status:'proved',judgment,claim,summary,stats,basis,rows,certificate,commonCandidate};
}
