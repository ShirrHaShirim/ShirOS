// A read-only view of an already checked result. A table condition belongs
// to its own presentation. Neither table is merged into the other.
const textOf=raw=>raw.split(/\r\n?|\n/u).map(x=>x.replace(/(?:\/\/|--|#).*$/u,'').trim()).filter(Boolean).join(' ');
const ref=i=>'#'+i;
export function axisExpression(row) {
  if(typeof row==='string')return row;
  const [k,y,x]=row;
  return typeof k==='number'?'compose('+ref(y)+', '+ref(x)+', axis='+k+')':
    (k==='I'?'identity':k)+'('+ref(y)+')';
}

function exclusion(proof) {
  if(proof==='empty')return {kind:'empty',steps:1,label:'源表没有名字，无法为非空目标指定像。'};
  if(proof.trace) {
    const total=proof.trace.length, leaves=proof.trace.filter(x=>x!==null).length;
    return {kind:'first',steps:total,leaves,
      label:'排除树有 '+total+' 个节点，已逐一核对 '+leaves+' 个末端的矛盾。'};
  }
  const pairs=proof.upper.length,seeds=proof.rejected.length;
  const states=proof.rejected.reduce((n,r)=>n+(r.cover?.length??0),0);
  return {kind:'unary',steps:seeds+pairs+states,cycle:proof.cycle,seeds,pairs,states,
    label:'圈首组 #'+proof.cycle+' 的 '+seeds+' 个候选首值均已排除。闭合关系有 '+pairs+' 对，状态覆盖共 '+states+' 项。'};
}

function evidence(exp,yes,proof) {
  // Existence of the exponent needs a negative certificate on every branch.
  // A single branch with a substitution disproves that existence claim.
  if((exp && yes) || (!exp && !yes)) {
    const exclusions=(exp?proof.all:[proof]).map(exclusion);
    return {steps:exclusions.reduce((n,x)=>n+x.steps,0),exclusions};
  }
  const {rows,roots}=exp?proof.mapping:proof;
  return {steps:rows.length+roots.length,component:exp?proof.component:null,rows,roots};
}

function scopeOf({mode,limit},{X,Y}) {
  if(mode==='exponent-first')return '第一轴呈示范畴中的指数 '+Y+' ^ '+X;
  if(mode==='exponent-unary')return '全轴基本呈示范畴中的指数 '+Y+' ^ '+X;
  const restriction=limit===null?'名字像可用任意正轴':limit===0?'名字像不含复合':'名字像的复合轴号至多为 '+limit;
  return X+' → '+Y+' 的代换（'+restriction+'）';
}

function mappingSummary(data,names) {
  const {rows,roots}=data;
  if(!roots.length)return '目标表没有名字，空代换满足全部条件。';
  let summary='已核对 '+roots.length+' 个名字像和 '+rows.length+' 行表达式。';
  if(rows.length+roots.length<=12) {
    const lines=rows.map((r,i)=>ref(i)+' = '+axisExpression(r));
    summary+=' '+lines.join('，')+'。'+roots.map((id,i)=>names[i]+' ↦ '+ref(id)).join('，')+'。';
  }
  return summary;
}

function describe(exp,yes,components,data,p) {
  if(!exp)return yes?mappingSummary(data,components[0]):data.exclusions[0].label;
  if(!yes) {
    const i=data.component;
    return '存在从 '+p.refs.X+' 到目标第 '+(i+1)+' 个连通分支的代换。'+mappingSummary(data,components[i]);
  }
  const reason=components.length?'目标的 '+components.length+' 个非空连通分支均无来自 '+p.refs.X+' 的代换。':
    '目标没有非空连通分支。';
  return reason+'指数对象可取 '+p.refs.Y+'。';
}

export function finiteAxisReport(p,result,certificate,mode) {
  const {answer,bounds,components}=result, q=p.question;
  const yes=answer==='yes',exp=q.mode.startsWith('exponent-');
  const status=yes?'proved':'refuted';
  const scope=scopeOf(q,p.refs);
  const claim=scope+(exp?' ':'')+(yes?'存在':'不存在');
  const summary=(yes?'已证明':'存在性已证伪')+' · '+claim;
  const proof=certificate.answers[0].proof.proof;
  const data=evidence(exp,yes,proof);
  const detail=describe(exp,yes,components,data,p);
  const axisText='源表和目标表的最大轴号分别为 '+bounds.sourceAxis+' 和 '+bounds.targetAxis+
    '。检验代换时，名字像的充分轴号上界为 '+bounds.representativeAxis+'。';
  const conclusion=(exp?'指数':'所求代换')+(yes?'存在。':'不存在。');
  const height=bounds.heights[0]?.height;
  const smallBound=!exp && yes && height && height.length<=24 && bounds.heights[0].kind!=='empty'?
    '所给名字像的高度都不超过 '+height+'。':'';
  const details=detail+axisText+smallBound;
  const conditions=[],aliases=[],rows=[],physical=p.source.split(/\r\n?|\n/u);
  function row(at,kind,state,note) {
    const {line,column,last}=at;
    const r={line,column,last,kind,state,raw:physical.slice(line-1,last).join('\n'),note,checks:[],givens:[]};
    rows.push(r);
    return r;
  }
  const goal=row(p.locations.header,'apply',status,conclusion+details);
  goal.judgment='finite-axis';
  goal.statement=textOf(p.raw);
  goal.scope=scope;
  for(const id of ['X','Y']) {
    const group=p.locations[id], name=p.refs[id];
    const role=id==='X'?'源表':'目标表';
    const statement=role+' '+name+' 有 '+q[id].names.length+' 个名字和 '+q[id].eqs.length+' 条同余条件。';
    const table=row(group.header,'axisTable','declared',statement);
    aliases.push({line:table.line,text:textOf(table.raw).replace(/\s*\{$/u,'')});
    const seen=new Set();
    for(const loc of group.names)if(!seen.has(loc.line)) {
      seen.add(loc.line);
      const r=row(loc,'axisNames','declared','在'+role+' '+name+' 中声明名字。');
      aliases.push({line:r.line,text:textOf(r.raw)});
    }
    for(const at of group.eqs) {
      const r=row(at,'assume','given',role+' '+name+' 内的同余条件。两端在加入该条件前已经形成。');
      const text=textOf(r.raw).replace(/^assume\s+/u,'');
      r.givens.push(text);
      conditions.push({table:id,line:at.line,text});
    }
  }
  const stats={goals:1,conditions:conditions.length,steps:data.steps,separated:0,trees:0,
    names:q.X.names.length+q.Y.names.length,sourceNames:q.X.names.length,targetNames:q.Y.names.length,
    sourceConditions:q.X.eqs.length,targetConditions:q.Y.eqs.length,
    expressionRows:data.rows?.length??0,images:data.roots?.length??0,
    exclusions:data.exclusions?.length??0};
  const refs=[{id:'1.1.23–25',title:'有限呈示、代换与呈示的范畴'},{id:'1.1.268',title:'有限呈示上的同余判定'}];
  if(exp)refs.push({id:'指数判据',title:'指数存在当且仅当每个非空目标分支都没有来自源表的代换'});
  const basis=[{kind:'finite-axis',header:scope,line:goal.line,conditions,aliases,calls:[],refs,
    result:summary+'。'+details,resultLine:goal.line,goals:1,steps:stats.steps,separations:0}];
  return {ok:true,mode,status,answer,judgment:'finite-axis',claim,summary,bounds,components,
    finiteAxis:{mode:q.mode,limit:q.limit,refs:p.refs,evidence:data},rows,basis,stats,certificate};
}
