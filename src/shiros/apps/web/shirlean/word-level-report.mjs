// Only called after independent verification. In the lifted case the vector
// in upper.weights is an indicator, not a solution of the weight equations.
export function wordLevelReport(parsed,result,certificate) {
  const {source,question:q,names,locations:loc}=parsed;
  const {level,attainableAtN}=result;
  const {lower,upper}=certificate.answers[0].proof;
  const kind=lower.kind,zero=kind==='zero',lift=kind==='elimination';
  const title='词呈示的最低级号',label='最低级号 '+level;
  const claim='第 '+q.n+' 级'+(attainableAtN?'有解。':'无解。');
  const summary='最低级号为 '+level+'。'+claim;
  const scope='各列共用一个基本名字。代换的源在所有无底有限基本呈示中变化。达到最低级号的代换可取同一个单名源呈示。';
  const bound=zero?'所有初项的像都应有基本代表。级号至少为零。':
    '列 '+names[lift?lower.forced:lower.i]+' 的初项的像没有基本代表，所需级号至少为 '+q.n+'。'+
    (lift?'依次处理 '+q.pairs.length+' 对词后，保留的向量在这一列的坐标全为零。满足等权条件和零权要求的各组权数在此处也只能取零。':'');
  const construction=zero?'把所有名字都换成共用的基本名字，得到第零级代换。':
    lift?'核验逐列的提升及每一对词所需的比较，得到第 '+level+' 级代换。':
      '核验末项的权数、各列的代换和每一对词两端的权数和，得到第 '+level+' 级代换。';
  const judgment='word-level',status='verified',lines=source.split(/\r\n?|\n/u);
  const rows=[],aliases=[];
  function add(at,kind,note) {
    const {line,column,last}=at,raw=lines.slice(line-1,last).join('\n');
    const row={kind,line,column,last,raw,state:kind==='apply'?status:'declared',note,givens:[],checks:[]};
    rows.push(row);
    if (kind!=='apply') aliases.push({line,text:raw.trim()});
    return row;
  }
  const goal=add(loc.header,'apply',bound+construction);
  goal.judgment=judgment;
  goal.statement=title+' · n = '+q.n;
  add(loc.branches,'wordBranches','给定 '+q.d+' 列，每列有 '+q.n+' 项。last 只取一列的末项。');
  add(loc.initial,'wordInitial','恰有列出的 '+q.A.length+' 列要求初项的像没有基本代表。其余初项的像都须有基本代表。');
  for (const at of loc.definitions)
    add(at,'wordDefinition','给已形成的词取名。一个词在复合中出现几次，就计算几次权数。');
  for (const [j,at] of loc.pairs.entries())
    add(at,'wordPair','第 '+(j+1)+' 对词依次给出一个新名字的源和靶。'+
      (lift?'所给比较在第 '+level+' 级实现这两道边界。':
        '两端的权数和都等于 '+(zero?'0':upper.f[j][3])+'。'));
  const stats={goals:1,conditions:0,steps:1+upper.columns.length+upper.f.length+
    upper.columns.reduce((s,c)=>s+(c.steps?.length??0),0)+(lower.rows?.length??0),
    separated:0,branches:q.d,initialNonbasic:q.A.length,words:q.words.length,pairs:q.pairs.length};
  const basis=[{kind:judgment,header:title,line:goal.line,conditions:[],aliases,calls:[],refs:[],
    result:scope+summary+bound+construction,resultLine:goal.line,goals:1,steps:stats.steps,separations:0}];
  return {ok:true,mode:'replay',status,judgment,level,attainableAtN,claim,summary,stats,basis,rows,certificate,
    wordLevel:{title,label,kind,scope,names,locations:loc,bound,construction}};
}
