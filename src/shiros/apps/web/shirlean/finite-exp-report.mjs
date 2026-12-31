// Consume the independent proof checker’s output only. Class numbers in
// the finest partition need not distinguish values of the reconstruction.
export function imageText(dag,i,limit=96) {
  let left=limit;
  function render(j) {
    if(--left<0)return null;
    const [op,u,v]=dag[j];
    if(op==='e')return 'e';
    if(op==='K')return 'K(e)';
    const y=render(u);
    if(y===null)return null;
    if(op==='I')return 'identity('+y+')';
    const x=render(v);
    return x===null?null:'compose('+y+', '+x+', axis='+op+')';
  }
  const text=render(i);
  return text===null||text.length>limit?'项 #'+i:text;
}

export function finiteExpReport(parsed,certificate,mode) {
  const {question,locations:loc,refs}=parsed;
  const {graph,proof}=certificate.answers[0].proof;
  const {kind,merges,witness:w}=proof;
  const yes=kind==='eliminated',target=refs.A,judgment='finite-exp';
  const status=yes?'proved':'refuted',answer=yes?'yes':'no';
  const title='有限呈示的基本代表判据';
  const label=yes?'基本代表条件成立':'已核验一级反例';
  const claim=yes?'从任一有限基本呈示到 '+target+' 的每支箭都有基本代表':
    '有一支从单名源呈示 E_'+w.L+' 到给定靶呈示「'+target+'」的箭没有基本代表';
  const summary=claim+'。';
  const scope='结论适用于各正级和并演算。只判定指数定理的第 2 项。';
  const count=graph.size-merges.length;
  const intro='有限项表有 '+graph.size+' 个顶点，经 '+merges.length+' 次合并，';
  const detail=yes?(graph.size?intro+'全部归入零类。':'靶呈示为空，有限项表没有顶点。'):
    intro+'留下 '+count+' 个非零类。第一级反例中，名字 '+
    question.names[w.nonbasic]+' 的像为 '+imageText(w.dag,w.images[w.nonbasic])+'，其中含有比较 K(e)。';
  const lines=parsed.source.split(/\r\n?|\n/u),rows=[],aliases=[],conditions=[];
  function add(at,kind,note,state='declared') {
    const {line,column,last}=at,raw=lines.slice(line-1,last).join('\n');
    const row={kind,line,column,last,raw,state,note,givens:[],checks:[]};
    rows.push(row);
    if(kind==='presentationEquality')conditions.push({line,text:raw.trim().replace(/^assume\s+/u,'')});
    else if(kind!=='apply')aliases.push({line,text:raw.trim()});
    return row;
  }
  const goal=add(loc.header,'apply',scope+detail,status);
  goal.judgment=judgment;
  goal.statement=goal.raw.replace(/(?:#|--|\/\/).*$/u,'').trim();
  add(loc.A.header,'presentationHeader','以 '+target+' 为靶，按声明顺序检验各项的形成。');
  const names=new Set();
  for(const [i,[op]] of question.declarations.entries()) {
    const at=loc.A.declarations[i];
    if(op==='name') {
      if(!names.has(at.line))add(at,'presentationName','每个名字给出有限项表的一个顶点。');
      names.add(at.line);
    } else if(op==='let')add(at,'presentationLet','别名所指的项在此前的条件下形成。别名不增加同余条件。');
    else add(at,'presentationEquality','先核验两端的形成，再把这条同余加入呈示。');
  }
  const terms=w?.dag.length??0;
  const records=graph.B.length+graph.J.length+graph.M.length+graph.G.length+graph.H.length;
  const steps=records+merges.length+terms;
  const stats={goals:1,conditions:conditions.length,steps,separated:0,trees:0,vertices:graph.size,
    records,merges:merges.length,nonzeroClasses:count,terms};
  const basis=[{kind:judgment,header:title,line:goal.line,conditions,aliases,calls:[],
    refs:[{id:'1.1.262',title:'有限项表'},
      {id:'exp-all-basic-finite',title:'有限项表上的基本代表判据'},
      {id:'exp-finest-partition',title:'求最细容许分划'},
      ...(!yes?[{id:'exp-partition-substitution',title:'由分划构造没有基本代表的代换'}]:[]),
      {id:'exp-comparison-criterion',title:'结构比较代换类范畴中的指数定理第 2 项'}],
    result:summary+goal.note,resultLine:goal.line,goals:1,steps,separations:0}];
  return {ok:true,mode,status,answer,judgment,claim,summary,stats,basis,rows,certificate,
    finiteExp:{kind,target,title,label,question,locations:loc.A,graph,proof}};
}
