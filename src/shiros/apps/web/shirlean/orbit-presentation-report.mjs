// Reports only consume the independent verifier's output.
import {verdict,explain} from './orbit-report.mjs';

export function operationText(r) {
  const [op,a,b,c]=r;
  return op==='I'?'identity(v'+a+') = v'+b:
    'compose(v'+a+', v'+b+', axis='+op+') = v'+c;
}

function proofText(name,r) {
  const p=r.proof,prefix='呈示 '+name+' 的';
  switch(p.kind) {
    case 'replace':return prefix+'提升圈上共有 '+r.W.length+' 个顶点，组成有限表。圈内输出只用圈内输入，'+
      (p.order.length?'其余 '+p.order.length+' 个顶点各有一个产生记录，按输入在先的次序逐个构造。':'没有圈外顶点。');
    case 'inflow':return prefix+'记录 '+operationText(p.record)+' 的输出在提升圈上，至少一个输入在圈外。';
    case 'missing':return prefix+'圈外顶点 v'+p.vertex+' 没有产生记录。';
    case 'multiple':return prefix+'两条记录 '+p.records.map(operationText).join(' 和 ')+' 产生同一个圈外顶点。';
    case 'cycle':return prefix+'圈外依赖图有圈，从 v'+p.path[0]+' 经 '+p.path.length+' 条边回到该点。';
  }
}

export function orbitPresentationReport(parsed,verified,certificate,mode) {
  const {question,refs,locations:loc}=parsed;
  const {replacements,compiled,reduced:q,extraction,answer,summary:s}=verified;
  const blocked=verified.status==='blocked',yes=answer==='yes';
  const status=blocked?'blocked':yes?'proved':'refuted',judgment='orbit-presentation';
  const ids=question.B?['A','B']:['A'];
  const proof=certificate.answers[0].proof.input?.orbit.proof;
  const notes=ids.map(id=>proofText(refs[id],replacements[id]));
  const {title,label,claim}=blocked?
    {title:'指定根项的判定',label:'根项未判定',claim:'完整替换不成立，指定根项未判定'}:
    question.mode==='replace'?{title:'有限呈示的完整替换',label:yes?'可完整替换':'不可完整替换',
      claim:'呈示 '+refs.A+' 的完整替换'+(yes?'成立':'不成立')}:
    verdict(q,refs,yes,s.A);
  const reason=q?explain(q,refs,s,proof):'';
  const lines=parsed.source.split(/\r\n?|\n/u),rows=[],aliases=[],conditions=[];
  function add(at,kind,note,state='declared') {
    const {line,column,last}=at;
    const raw=lines.slice(line-1,last).join('\n');
    const row={kind,line,column,last,raw,state,note,givens:[],checks:[]};
    rows.push(row);
    if(kind==='presentationEquality')conditions.push({line,text:raw.trim().replace(/^assume\s+/u,'')});
    else if(kind!=='apply')aliases.push({line,text:raw.trim()});
    return row;
  }
  const goal=add(loc.header,'apply','',status);
  goal.judgment=judgment;
  goal.statement=goal.raw.replace(/(?:#|--|\/\/).*$/u,'').trim();
  goal.scope=title;
  let vertices=0,records=0,terms=0;
  for(const [i,id] of ids.entries()) {
    const t=question[id],at=loc[id],r=replacements[id];
    vertices+=r.stats.vertices;
    records+=r.stats.records;
    add(at.header,'presentationHeader',notes[i]);
    const names=new Set();
    for(const [j,[kind,index]] of t.declarations.entries()) {
      const pos=at.declarations[j];
      if(kind==='name') {
        if(!names.has(pos.line))add(pos,'presentationName','所有声明的名字都参与完整替换的判定。');
        names.add(pos.line);
      } else if(kind==='let')add(pos,'presentationLet','别名所指的项（下标 '+index+'）在先前条件下形成。别名不增加条件。');
      else add(pos,'presentationEquality','先在已有条件下检验两端的形成，再加入这条同余条件。');
    }
    if(at.root) {
      let text='根项在全部声明下形成。';
      if(q) {
        const {rank,phase}=q[id],n=extraction[id].cycle.length;
        terms+=extraction[id].trace.length;
        text='呈示 '+refs[id]+' 的根项经替换后，提升圈长为 '+n+'，根相位为 '+phase+'，返回参数为 '+rank+'。';
        notes.push(text);
      }
      add(at.root,'presentationRoot',text);
    }
  }
  if(question.mode==='member') {
    const at=loc.sequence;
    add(at.header,'orbitSequence','同层各位置共用一个轴号。');
    add(at.prefix,'orbitPrefix','前段有 '+question.prefix.length+' 项。');
    add(at.block,'orbitBlock','原块有 '+question.block.length+' 项。');
    add(at.step,'orbitStep','每经过一个完整块，各项轴号增加 '+question.step+'。');
  }
  const summary=claim+'。';
  goal.note=notes.join('')+reason;
  const separated=Number(s?.witness!=null);
  const stats={goals:1,steps:vertices+records+terms+(proof?(proof.cuts?.length??1):0),
    conditions:conditions.length,separated,trees:0,vertices,records,terms};
  const basis=[{kind:judgment,header:title,line:goal.line,conditions,aliases,calls:[],
    refs:[{id:'SM114a.99–103',title:'有限呈示的运算记录与完整替换判据'},
      ...(q?[{id:'SM114a.104',title:'指定根项的代换'},{id:'SM114.16–21',title:'周期提升表的根资料与逐位置判据'}]:[]),
      ...(blocked?[{id:'SM114a.106、109',title:'完整替换失败时的指定根项'}]:[])],
    result:summary+goal.note,resultLine:goal.line,goals:1,steps:stats.steps,separations:separated}];
  return {ok:true,mode,status,...(blocked?{}:{answer}),judgment,claim,summary,rows,basis,stats,certificate,
    presentation:{mode:question.mode,title,label,refs,question,replacements,compiled,extraction,
      locations:Object.fromEntries(ids.map(id=>[id,{names:loc[id].names,terms:loc[id].terms}]))},
    ...(q?{orbit:{mode:q.mode,title,label,refs,question:q,summary:s,reason,evidence:proof}}:{})};
}
