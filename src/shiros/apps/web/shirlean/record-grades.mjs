import {need,tuple,checkResult,localRun,atOrigin} from './record-native.mjs';
import {limit,FORMAT} from './core.mjs';
import {sameJSON,shape} from './corule-compile.mjs';

import {parse} from './syntax.mjs';

export function dimension(d) {
  need(Number.isSafeInteger(d) && d>=0,'层号须为非负安全整数');
  return d;
}
export function dimensions(vector,count) {
  tuple(vector,count);
  return vector.map(dimension);
}
export function equalDim(d,e) {
  need(d===e,'同余或平行判断要求同层');
  return d;
}
export function unaryDim(op,d,n=1) {
  if(d===null)return null;
  dimension(d);
  need(Number.isSafeInteger(n) && n>0,'迭代次数须为正整数');
  if(op==='I') {
    if(!Number.isSafeInteger(d+n))limit('恒等提升的输出层号超出安全整数范围');
    return d+n;
  }
  need((op==='s'||op==='t') && d>=n,'取面次数超过项的层号');
  return d-n;
}
export function productDim(k,y,x) {
  equalDim(y,x);
  if(x===null)return null;
  need(Number.isSafeInteger(k) && k>0 && k<=dimension(x),'复合轴号须为正且不超过输入层号');
  return x;
}
export function callDim(symbol,args) {
  tuple(args,symbol.arity);
  args.forEach((x,j)=>equalDim(x,symbol.dims[j]));
  return symbol.output;
}
export function gradeTable(names,dims) {
  return new Map(names.map((x,i)=>[x,dims[i]]));
}

// Type the entire restricted generated program, including instructions with
// no equality search (in particular assumptions, aliases and hand proofs).
function checkProgram(source,declared,spend,origins) {
  const names=new Map(), facts=new Map();
  const get=(map,x)=>{
    need(map.has(x),'程序中的名字或证明没有层号依据');
    return map.get(x);
  };
  function term(t) {
    spend();
    if(t.kind==='name')return get(names,t.name);
    if(t.kind==='M')return productDim(t.k,term(t.y),term(t.x));
    return unaryDim(t.kind,term(t.arg),t.count);
  }
  function proof(p) {
    spend();
    const {rule,args,k}=p;
    switch(rule) {
      case 'ref': return get(facts,p.name);
      case 'refl': return term(args[0]);
      case 'auto': case 'given': return equalDim(term(args[0]),term(args[1]));
      case 'symm': return proof(args[0]);
      case 'trans': return equalDim(proof(args[0]),proof(args[1]));
      case 'mapSource': case 'mapTarget': return unaryDim('s',proof(args[0]));
      case 'mapIdentity': return unaryDim('I',proof(args[0]));
      case 'mapCompose': return productDim(k,proof(args[0]),proof(args[1]));
      case 'sourceIdentity': case 'targetIdentity': return unaryDim('s',unaryDim('I',term(args[0])));
      case 'sourceGlobular': case 'targetGlobular': return unaryDim('s',term(args[0]),2);
      case 'sourceCompose': case 'targetCompose':
        return unaryDim('s',productDim(k,term(args[0]),term(args[1])));
      default: need(false,'不能为此证明规则检查层号','unsupported');
    }
  }
  for(const stmt of parse(source))atOrigin(origins,stmt.line,()=>{
    spend();
    switch(stmt.kind) {
      case 'cell':
        for(const n of stmt.names)names.set(n,dimension(get(declared,n)));
        break;
      case 'let': names.set(stmt.name,term(stmt.a));break;
      case 'assume': equalDim(term(stmt.a),term(stmt.b));break;
      case 'have': facts.set(stmt.name,proof(stmt.proof));break;
      case 'prove': {
        const d=term(stmt.goal.a);
        if(stmt.goal.op==='equal')equalDim(d,term(stmt.goal.b));
        else need(stmt.goal.op==='formed','仅接受形成和同余目标');
        if(stmt.proof)equalDim(d,proof(stmt.proof));
        break;
      }
      default: need(false,'生成的分层程序含有范围外的语句','unsupported');
    }
  });
  for(const n of declared.keys())need(names.has(n),'局部程序遗漏了已指定层号的名字');
}

// Check the actual finite table used by each native proof. A relation P
// between objects carries no face data and permits no projection at level 0.
function fragmentDims(f,declared,spend) {
  const cache=new Map();
  function dim(t) {
    if(!cache.has(t)) {
      spend();
      const d=t.op==='name'?dimension(declared.get(t.name)):
        t.op==='M'?productDim(t.k,dim(t.a),dim(t.b)):unaryDim(t.op,dim(t.a));
      cache.set(t,d);
    }
    return cache.get(t);
  }
  const ds=f.D.map(dim);
  for(const [x,s,t] of f.B)equalDim(unaryDim('s',ds[x]),equalDim(ds[s],ds[t]));
  for(const [x,y] of f.J)equalDim(unaryDim('I',ds[x]),ds[y]);
  for(const [k,y,x,z] of f.M)equalDim(productDim(k,ds[y],ds[x]),ds[z]);
  for(const [x,y] of f.H)equalDim(ds[x],ds[y]);
  for(const [x,y,c] of f.G)equalDim(equalDim(ds[x],ds[y]),unaryDim('s',ds[c],f.D[c].k));
  equalDim(ds[f.left],ds[f.right]);
  return ds;
}
// Only the freshly regenerated script determines the reported location.
export function checkLocalSource(source,certificate,origins) {
  if(typeof certificate?.source!=='string')return;
  if(certificate.source!==source) {
    let offset=0,line=1;
    while(offset<source.length && certificate.source[offset]===source[offset]) {
      if(source[offset]==='\n')line++;
      offset++;
    }
    // A complete line prefix without the final LF omits the next instruction.
    if(offset===certificate.source.length && source[offset]==='\n')line++;
    atOrigin(origins,line,()=>need(false,'基本证书的原文或格式不符','certificate'));
  }
}
export function replayLocal(source,certificate,declared,spend,label,origins) {
  need(certificate.format===FORMAT && typeof certificate.source==='string','基本证书的原文或格式不符','certificate');
  checkLocalSource(source,certificate,origins);
  if(declared)checkProgram(source,declared,spend,origins);
  const tables=[];
  const result=localRun(source,(f,i)=>{
    need(i===tables.length && i<certificate.answers.length,'基本证明的指令数目不符','certificate');
    // Let the native kernel identify the instruction requesting this answer.
    shape(certificate.answers[i],['proof'],'基本同余推导');
    tables.push(declared?fragmentDims(f,declared,spend):null);
    return certificate.answers[i];
  },spend);
  checkResult(result,label,origins);
  need(sameJSON(certificate,result.certificate),'基本证明与程序不符','certificate');
  if(!declared)return result;
  let count=0;
  for(const row of result.rows)for(const check of row.checks) {
    if(check.explicit)continue;
    atOrigin(origins,row.line,()=>{
      const ds=tables[count++];
      need(ds && check.steps && ds.length===check.terms,'分层基本证明的有限表与步骤不对应');
      for(const step of check.steps) {
        spend();
        need(step.kind==='E'||step.kind==='P','只核对同余与平行步骤');
        equalDim(dimension(ds[step.a]),dimension(ds[step.b]));
      }
    });
  }
  need(count===tables.length,'分层基本证明遗漏有限表');
  return result;
}
