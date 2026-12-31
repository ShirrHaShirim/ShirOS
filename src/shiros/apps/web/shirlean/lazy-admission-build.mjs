// Reusable local proofs for the designated graded structural witnesses.
// No global equality assumption identifies an arbitrary P with an identity.
// Only its strict projection is a literal I(w). Replay checks the parent
// substitution for every single symbol, including non-exported dependencies.
import {Issue,LIMITS,limit} from './core.mjs';
import {seed,projection} from './common-admissions.mjs';
import {eliminate} from './record-index.mjs';
import {dimension,unaryDim} from './record-grades.mjs';

const format='shirlean/common-candidate/lazy-graded-admission/1';
const branch=['candidate','left','right'];
const S=x=>['s',x],T=x=>['t',x],I=x=>['I',x],M=(y,x)=>['M',1,y,x];
function need(ok,s){if(!ok)throw new Issue('presentation',s)}
const lift=d=>unaryDim('I',d);
function problem(symbols,names=[],dims=[],assumptions=[],lines=[],goal=['ok']) {
  return {mode:'graded',names,dims,assumptions,symbols,lines,goal};
}

function localProofs(h) {
  const strict=kind=>({...projection(kind),dims:[h-1]});
  const contractions=[strict('left'),strict('right')];
  if(h===1)return [problem(contractions)];
  const P='P',Q='Q';
  const reverse=problem([strict('candidate')],[P],[h],[],
    [['name',P],['glob','s',0],['glob','t',0]],['eq',T(T(P)),T(S(P))]);
  const lines=[];
  for(const [u,v] of [[M(Q,P),I(S(P))],[M(P,Q),I(T(P))]])
    for(const F of [S,T])lines.push(['base',F(u),F(v)]);
  return [reverse,problem(contractions,[P,Q],[h,h],
    [[S(Q),T(P)],[T(Q),S(P)]],lines,['eq',...lines.at(-1).slice(1)])];
}

// Canonical order always places a parent first and a reverse before either
// contraction. Identical tags over different lists of layers are distinct.
function canonical(table,spend) {
  if(table.length>LIMITS.judgments)limit('分层比较的指标过多');
  const entries=[],seen=new Set();
  for(const [id,row] of table.entries()) {
    need(Array.isArray(row)&&row.length===3,'比较的种类、上级和层号不全。');
    const [kind,k,base]=row;
    dimension(base);
    need(!Object.is(base,-0)&&!Object.is(k,-0),'比较编号和层号不能是负零。');
    const pos=branch.indexOf(kind);
    let path;
    if(pos<0) {
      need(Number.isSafeInteger(k)&&k>=1&&k<=base,'初始比较的轴号越界。');
      if(k>LIMITS.axis)limit('比较的轴号超出上限');
      path=base+'/'+kind+'/'+k+'/';
    } else {
      need(k===null||Number.isSafeInteger(k)&&k>=0&&k<id&&entries[k].base===base,
        '导出指标的父项或实际层号不符。');
      path=(k===null?base+'/identity/':entries[k].path)+pos;
    }
    spend(1+path.length);
    need(!seen.has(path),'同一输入表上的比较指标重复。');
    seen.add(path);
    entries.push({kind,k,base,path,id,pos});
  }
  for(const p of entries)if(p.pos>=0) {
    const parent=p.path.slice(0,-1);
    const first=p.k===null&&p.base===0?1:0;
    for(let i=first;i<=2;i++)need(seen.has(parent+i),'同一父项的指定见证未列全。');
    need(p.pos>=first,'零层端点之间不能引入比较符号。');
  }
  return entries.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
}

export function buildLazyAdmissions(session) {
  const ordered=canonical(session.admissionSymbols(),session.spend);
  const admissions=[],symbols=[],trace=[],blocks=[],initial=[],parents=new Map();
  const numbered=new Map(),reverses=new Map();
  for(const {kind,k,base,path,id,pos} of ordered) {
    const i=admissions.length;
    let level,inputs,endpoint,slot,block=null,reverse=null,parent=null;
    if(pos<0) {
      const def=seed(kind,k);
      endpoint=base;
      inputs=Array(def.arity).fill(base);
      slot=initial.length;block=0;level=1;
      initial.push({...def,dims:inputs.slice()});
    } else {
      parent=k===null?null:numbered.get(k);
      const h=k===null?lift(base):symbols[parent].output;
      const previous=parent===null?0:admissions[parent].level;
      inputs=parent===null?[base]:symbols[parent].inputs.slice();
      endpoint=pos===0?h-1:h;
      level=previous+(pos===0||h===1?1:2);
      need(endpoint>0&&Number.isSafeInteger(level),'比较的端点层号或级号不合法。');
      const prefix=path.slice(0,-1);
      if(pos===0)reverses.set(prefix,i);
      else if(h>1) {
        reverse=reverses.get(prefix);
        need(Number.isSafeInteger(reverse)&&reverse<i,'缺少同一父项的反向比较。');
      }
      slot=pos===2?1:0;
      if(!parents.has(h))parents.set(h,[]);
      parents.get(h).push(i);
    }
    admissions.push({kind,k:pos<0?k:parent,base,level});
    symbols.push({inputs,endpoint,output:lift(endpoint)});
    const args=inputs.map((_,j)=>j);
    trace.push([i,block,slot,parent,reverse,args]);
    numbered.set(id,i);
  }
  function append(p) {
    const proof=eliminate(p);
    if(!proof.ok)throw new Issue(proof.issue.code,proof.issue.message);
    session.spend(1+JSON.stringify(proof.certificate).length);
    blocks.push(proof.certificate);
  }
  append(problem(initial));
  for(const h of [...parents.keys()].sort((a,b)=>a-b)) {
    const start=blocks.length;
    for(const p of localProofs(h))append(p);
    for(const i of parents.get(h))trace[i][1]=start+Number(h>1&&admissions[i].kind!=='candidate');
  }
  const certificate={format,admissions,grading:{symbols},trace,blocks};
  return {ok:true,status:'proved',certificate};
}
