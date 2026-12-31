// The report is derived from the checked source and the verifier's return.
// A universal family may contain both answers. Never collapse it to one bit.
const titles={universal:'指定项的普遍同树检验',conditions:'指定项的共同代换',minimum:'指定项的最少树数'};
export const treeMeaning='将第零级约化树的每个基本叶改为星号，保留运算标记和输入次序。所得树相同称为同树。整棵树是星号时，像有基本代表。';
export function allAxesReport(parsed,r,certificate,mode) {
  const {question:q,mode:kind,target,labels,locations:loc,actions,source}=parsed;
  const universal=kind==='universal',minimum=kind==='minimum',negative=r.answer==='no';
  const title=titles[kind],judgment='all-axes';
  const proof=certificate.answers[0].proof;
  const {graph:g}=proof;
  const steps=minimum?(negative?proof.lower[0][2]:proof.upper.steps):proof.steps;
  const s=r.summary;
  const max=s?.maximumShapes;
  const yes=r.answers?.filter(a=>a==='yes').length;
  const where=negative?loc.different[r.conflict]:null;
  const display=id=>id===null?'basic':labels[id];
  const pair=([a,b])=>display(a)+' 与 '+display(b);
  const claim=universal?(q.tests.length?
    '恒同树 '+yes+' 对，可分离 '+(q.tests.length-yes)+' 对。':
    '已核验 '+labels.length+' 个指定位置。'):
    negative?'没有同时满足全部条件的代换。':
    minimum?'指定列最少有 '+r.minimum+' 棵不同的树。':'有一支代换同时满足全部条件。';
  const label=universal?'同树检验已完成':negative?'条件无解':minimum?'最少 '+r.minimum+' 棵树':'条件有解';
  const status=universal?'verified':negative?'refuted':'proved';
  const bound=negative?'第 '+where.line+' 行要求 '+pair(q.different[r.conflict])+' 异树，'+
    '而已核验的合并迫使两者同树。':
    minimum?(r.minimum===0?'指定列为空，辅助标记不计入树数。':
      r.minimum===1?'指定列非空，至少出现一棵树。给出的代换达到这个数。':
      '给出的代换达到上界。下界共有 '+s.branches+' 处分支和 '+s.leaves+' 处冲突，逐支排除了更少的树。'):
    '指定列最多同时出现 '+max+' 棵不同的树，其中非基本树最多 '+s.maximumNonbasicShapes+' 棵。'+
    (universal&&q.tests.length>yes?'所有可分离的对由同一支代换分开。':'');
  const summary=claim+bound;
  const detail='有限项表有 '+g.size+' 个顶点。'+(negative?'冲突推导用了 ':minimum?'上界用了 ':'用了 ')+
    steps.length+' 次合并。'+(negative?'': '这支代换的构造级号上界为 '+s.level+'。');
  const scope='对象为无底有限基本呈示中的指定基本项。'+
    (universal?'每一对都在所有并演算代换下检验。':minimum?'只计指定位置实际命中的树，同树只计一次。':'附加条件作用于同一支并演算代换。');
  const lines=source.split(/\r\n?|\n/u),rows=[],aliases=[],conditions=[];
  function add(at,type,note,state='declared') {
    const {line,column,last}=at,raw=lines.slice(line-1,last).join('\n');
    const row={kind:type,line,column,last,raw,state,note,givens:[],checks:[]};
    rows.push(row);
    if (type==='presentationEquality') conditions.push({line,text:raw.trim().replace(/^assume\s+/u,'')});
    else if (type!=='apply') aliases.push({line,text:raw.trim()});
    return row;
  }
  const goal=add(loc.header,'apply',summary+detail,status);
  goal.judgment=judgment;
  goal.statement=title+' · '+target;
  add(loc.presentation,'presentationHeader','按书写次序检验 '+target+' 中每一行的形成。');
  const seen=new Set();
  for (const [i,[op]] of q.declarations.entries()) {
    const at=loc.declarations[i];
    if (op==='name') {
      if (!seen.has(at.line)) add(at,'presentationName','在此处引入新名字。');
      seen.add(at.line);
    } else if (op==='let') add(at,'presentationLet','先检验此项在当前前缀中的形成。别名不增加等式。');
    else add(at,'presentationEquality','两端形成后才把这项同余写入呈示。');
  }
  for (const [i,name] of labels.entries())
    add(loc.roots[i],'selection','指定位置 '+name+'。同一项可以在不同位置再次指定。');
  for (const {field,index} of actions) {
    const pos=loc[field][index],items=q[field][index],name=pair(items);
    const msg=field==='tests'?(r.answers[index]==='yes'?'在每一支代换下同树。':'给出的代换使两树不同。'):
      field==='different'?'要求异树。':field==='same'?'要求同树。':'要求两项的像实际同余。';
    add(pos,'selectionRelation',name+' '+msg+(pos===where?'这一对与强制合并冲突。':''));
  }
  const records=g.B.length+g.G.length+g.H.length+g.J.length+g.M.length;
  const lower=minimum&&!negative?proof.lower.reduce((n,row)=>n+1+(row[0]==='fail'?row[2].length:0),0):0;
  const stats={goals:1,conditions:conditions.length,steps:records+steps.length+lower+(s?.generatedTerms??0),
    separated:universal?q.tests.length-yes:0,vertices:g.size,merges:steps.length,records,
    extra:universal?0:actions.length,selected:labels.length};
  const basis=[{kind:judgment,header:title,line:goal.line,conditions,aliases,calls:[],refs:[],
    result:scope+treeMeaning+summary+detail,resultLine:goal.line,goals:1,steps:stats.steps,separations:stats.separated}];
  const answers=universal?{answers:r.answers}:minimum?{answer:r.answer,minimum:r.minimum}:{answer:r.answer};
  return {ok:true,mode,status,judgment,...answers,claim,summary,stats,basis,rows,certificate,
    allAxes:{kind,title,label,target,scope,labels,actions,locations:loc,result:r}};
}
