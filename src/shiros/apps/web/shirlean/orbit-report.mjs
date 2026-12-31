// Reports only consume data after verification. Keep derived axes as decimal strings.
import {axis} from './orbit-data.mjs';

export function verdict(q,refs,yes,A) {
  const {mode}=q;
  if(mode==='minimum')return {
    title:'逐位置逆谱的最小根轴号',label:yes?'谱族非空':'谱族为空',
    claim:yes?refs.A+' 的最小根轴号为 '+A.minimum:refs.A+' 不强制任何逐位置逆谱'
  };
  if(mode==='member')return {
    title:'差分最终周期轴列的判定',label:yes?'属于该族':'不属于该族',
    claim:'给定轴列'+(yes?'属于':'不属于')+' '+refs.A+' 强制的普通轴列族'
  };
  const family=mode==='full'?'逐位置逆谱族':'普通轴列族';
  return {title:family+'的包含',label:yes?'包含成立':'包含不成立',
    claim:refs.A+' 强制的'+family+(yes?'包含于':'不包含于')+' '+refs.B+' 强制的'+family};
}

export function explain(q,refs,s,p) {
  const {A,B}=s, left=refs.A, right=refs.B;
  const m=Math.min(...A.alpha);
  switch(p.kind) {
    case 'empty':
      return q.mode==='ordinary'?left+' 的第 '+A.alpha.indexOf(0)+' 相位缺第一轴平方，普通轴列族为空。':
        left+' 在每个相位都缺第一轴平方，逐位置逆谱族为空。';
    case 'minimum':
      return '从返回参数 '+q.A.rank+' 起，沿取面方向检验了 '+(BigInt(A.theta)-BigInt(q.A.rank)+1n)+
        ' 个相位。首个具有第一轴平方的相位给出有效返回参数 '+A.theta+'，根轴号取它加一。';
    case 'bounds': {
      const full=q.mode==='full';
      return (full?'有效返回参数':'根返回参数')+'满足 '+(full?B.theta:q.B.rank)+' ≤ '+(full?A.theta:q.A.rank)+
        '。按两周期的最大公因数分为 '+p.cuts.length+' 类，每类中左表的最大初段长度都不超过右表的最小初段长度。';
    }
    case 'tree':
      return '分离谱只取左侧。根取第 '+p.root+' 轴，顶位置取第 '+p.top+' 轴，其余各位置按 '+left+
        ' 的最小可用轴递推。'+left+' 强制这个谱，'+right+' 在根或顶位置不满足条件。';
    case 'sequence': {
      const u=BigInt(p.u);
      return '分离轴列首项为 '+(u+BigInt(p.l))+'，第二项为 '+(u+2n)+'，此后逐项加一。'+
        '参数 u = '+p.u+'，l = '+p.l+'。'+left+' 强制这条轴列，'+right+' 不强制它。';
    }
    case 'gap': return '第 '+p.phase+' 相位缺第一轴平方，普通轴列族为空。';
    case 'slope': return '步长 '+q.step+' 大于零且小于块长 '+q.block.length+'，尾段增速不足。';
    case 'prefix': return '从零编号的第 '+p.index+' 层，轴号 '+axis(q,p.index)+' 不大于所需返回参数 '+p.rank+'。';
    case 'bounded-rank':return '前段结束时的返回参数为 '+p.rank+'，后续轴号必须继续增长，不能接有界尾列。';
    case 'bounded-axis':return '块内下标 '+p.index+' 的轴号 '+q.block[p.index]+' 超过全表最短初段长度 '+m+'。';
    case 'bounded':return '前段结束时返回参数为零，块内每个轴号都不超过全表最短初段长度 '+m+'。';
    case 'tail-rank':return '从第 '+p.start+' 层起检验增长尾段。第 '+(p.start+p.index)+' 层的轴号 '+
      axis(q,p.start+p.index)+' 不满足尾段起始返回参数的要求。层号从零起。';
    case 'drop': {
      const i=p.start+p.from,j=p.start+p.to;
      const diff=axis(q,j)-axis(q,i)-BigInt(j-i);
      return '层号从零起。从第 '+i+' 层到第 '+j+' 层，轴号减去层号后的变化量为 '+diff+'，小于下界 '+(1-m)+'。';
    }
    case 'growing':return '从第 '+p.start+' 层起，进入尾段的返回参数为 '+p.rank+
      '。已核对起始约束及同一块内和相邻两块间的差值下界。层号从零起。';
    default:throw new Error('未知的核验依据');
  }
}

export function orbitReport(parsed,verified,certificate,mode) {
  const {question:q,refs,locations:loc}=parsed;
  const {answer,summary:s}=verified,yes=answer==='yes',status=yes?'proved':'refuted';
  const {title,label,claim}=verdict(q,refs,yes,s.A);
  const proof=certificate.answers[0].proof.proof;
  const reason=explain(q,refs,s,proof);
  const summary=claim+'。';
  const lines=parsed.source.split(/\r\n?|\n/u),rows=[],aliases=[];
  function add(at,kind,note,state='declared') {
    const {line,last,column}=at;
    const raw=lines.slice(line-1,last).join('\n');
    const row={kind,state,line,last,column,raw,note,checks:[],givens:[]};
    rows.push(row);
    if(kind!=='apply')aliases.push({line,text:raw.trim()});
    return row;
  }
  const goal=add(loc.header,'apply',reason,status);
  goal.judgment='orbit';
  goal.scope=title;
  goal.statement=goal.raw.replace(/(?:#|--|\/\/).*$/u,'').trim();
  for(const id of q.B?['A','B']:['A']) {
    const t=q[id],name=refs[id],where=loc[id],v=s[id];
    add(where.header,'orbitTable','表 '+name+' 的周期为 '+v.period+'。平方记录已按取面规则核对，空相位也参与计数。');
    add(where.phase,'orbitPhase','表 '+name+' 的根相位为 '+t.phase+'，相位从零起按周期 '+v.period+' 计算。');
    add(where.rank,'orbitRank','表 '+name+' 的根返回参数为 '+t.rank+'。'+
      (v.fullEmpty?'没有可用的根轴。':'有效返回参数为 '+v.theta+'，逐位置最小根轴号为 '+v.minimum+'。'));
    where.rows.forEach((at,i)=>{
      const count=t.rows[i].length,a=v.alpha[i];
      add(at,'orbitRow',name+' 的第 '+i+' 相位有 '+count+' 条平方记录。从第一轴起的连续初段长度为 '+a+
        '，首个缺失轴号为 '+(a+1)+'。'+(count>a?'后续平方记录仍与原表逐项绑定。':''));
    });
  }
  if(q.mode==='member') {
    const t=loc.sequence;
    add(t.header,'orbitSequence','同一层的所有位置取同一轴号。前段和各块的下标都从零起。');
    add(t.prefix,'orbitPrefix','前段有 '+q.prefix.length+' 项，随后从原块的第一项开始。');
    add(t.block,'orbitBlock','块长为 '+q.block.length+'。从第 '+q.prefix.length+' 层起使用这个块，层号从零起。');
    add(t.step,'orbitStep',q.step===0?'步长为零，每次重复原块。':'每经过一个完整块，块内各项都增加 '+q.step+'。');
  }
  const separated=Number(s.witness!==null);
  const stats={goals:1,steps:proof.cuts?.length??1,conditions:0,separated,trees:0,
    tables:q.B?2:1,phases:s.A.period+(s.B?.period??0)};
  const basis=[{kind:'orbit',header:title,line:goal.line,conditions:[],aliases,calls:[],
    refs:[{id:'SM114.16–21',title:'周期提升表的根资料与逐位置判据'}],
    result:summary+reason,resultLine:goal.line,goals:1,steps:stats.steps,separations:separated}];
  return {ok:true,mode,status,answer,judgment:'orbit',claim,summary,rows,basis,stats,certificate,
    orbit:{mode:q.mode,title,label,refs,question:q,summary:s,reason,evidence:proof}};
}
