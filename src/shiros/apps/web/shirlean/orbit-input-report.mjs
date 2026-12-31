// All fields used here come from a successful independent verification.
import {verdict,explain} from './orbit-report.mjs';

function rootNote(label,t,q,cycle) {
  const i=q.phase,r=q.rank,n=cycle.length;
  const value=t.names[cycle[(n+i-r%n)%n]];
  const result=r===0?'根项在表内取值 '+value+'。':
    '根项在扩张中取 '+r+' 次面首次回到表内，所得表值为 '+value+'。';
  return '表 '+label+' 的根项所在的提升圈长为 '+n+'，根相位为 '+i+'，返回参数为 '+r+'。'+result;
}

export function orbitInputReport(parsed,verified,certificate,mode) {
  const {question,refs,locations:loc}=parsed;
  const {reduced:q,extraction,answer,summary:s}=verified;
  const yes=answer==='yes',status=yes?'proved':'refuted',judgment='orbit-input';
  const {title,label,claim}=verdict(q,refs,yes,s.A);
  const proof=certificate.answers[0].proof.orbit.proof;
  const reason=explain(q,refs,s,proof);
  const lines=parsed.source.split(/\r\n?|\n/u),rows=[],aliases=[],roots=[];
  const ids=q.B?['A','B']:['A'];
  let terms=0;
  function add(at,kind,note,state='declared'){
    const {line,column,last}=at;
    const raw=lines.slice(line-1,last).join('\n');
    const row={kind,line,column,last,raw,state,note,givens:[],checks:[]};
    rows.push(row);
    if(kind!=='apply')aliases.push({line,text:raw.trim()});
    return row;
  }
  const goal=add(loc.header,'apply','',status);
  goal.judgment=judgment;
  goal.statement=goal.raw.replace(/(?:#|--|\/\/).*$/u,'').trim();
  goal.scope=title;
  for(const id of ids) {
    const t=question[id],at=loc[id],name=refs[id],{cycle,trace}=extraction[id];
    const text=rootNote(name,t,q[id],cycle);
    roots.push(text);
    terms+=trace.length;
    add(at.header,'inputTable','表 '+name+' 有 '+t.names.length+' 个表值。提升是置换，源和靶都是它的逆。');
    const unique=new Map();
    for(const pos of at.names)if(!unique.has(pos.line))unique.set(pos.line,pos);
    for(const pos of unique.values())add(pos,'inputName','按声明次序给表值编号，从零起算。');
    for(const field of ['s','t','I']){
      const kind={s:'源',t:'靶',I:'恒等提升'}[field];
      at[field].forEach((pos,i)=>add(pos,'inputOperation',t.names[i]+' 的'+kind+'为 '+t.names[t[field][i]]+'。'));
    }
    at.compositions.forEach((pos,i)=>{
      const [k,y]=t.compositions[i];
      add(pos,'inputSquare',t.names[y]+' 有第 '+k+' 轴平方。'+(k>1?'取面后在 '+t.names[t.s[y]]+' 处有第 '+(k-1)+' 轴平方。':''));
    });
    for(const b of at.lets){
      const [x,r]=trace[b.index];
      add(b,'inputLet',b.name+' 对应项表第 '+b.index+' 项，与 '+t.names[x]+' 同相位，首次返回次数为 '+r+'。');
    }
    add(at.root,'inputRoot',text);
  }
  if(q.mode==='member'){
    const at=loc.sequence;
    add(at.header,'orbitSequence','逐层检查同层各位置共用的轴号。');
    add(at.prefix,'orbitPrefix','前段有 '+q.prefix.length+' 项。');
    add(at.block,'orbitBlock','从第 '+q.prefix.length+' 层起读原块，块长为 '+q.block.length+'。层号从零起。');
    add(at.step,'orbitStep','每经过一个完整块，各项轴号增加 '+q.step+'。');
  }
  rows.sort((a,b)=>a.line-b.line||a.column-b.column);
  const summary=claim+'。';
  goal.note='所判定的是各表的等式呈示在指定根项上强制的谱族。'+roots.join('')+reason;
  const separated=Number(s.witness!==null);
  const stats={goals:1,steps:terms+(proof.cuts?.length??1),conditions:0,separated,trees:0,
    tables:ids.length,phases:s.A.period+(s.B?.period??0),terms};
  const basis=[{kind:judgment,header:title,line:goal.line,conditions:[],aliases,calls:[],
    refs:[{id:'1.1.266–267',title:'有限表与待定运算的扩张'},
      {id:'SM114.21 后的推论',title:'有限表处处给定提升时的任意根项'},
      {id:'SM114.16–21',title:'周期提升表的根资料与逐位置判据'}],
    result:summary+goal.note,resultLine:goal.line,goals:1,steps:stats.steps,separations:separated}];
  return {ok:true,mode,status,answer,judgment,claim,summary,rows,basis,stats,certificate,
    orbitInput:{question,extraction,locations:Object.fromEntries(ids.map(id=>[id,{names:loc[id].names,terms:loc[id].terms}]))},
    orbit:{mode:q.mode,title,label,refs,question:q,summary:s,reason,evidence:proof}};
}
