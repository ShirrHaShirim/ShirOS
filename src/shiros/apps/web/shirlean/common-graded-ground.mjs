// Sort checking for the actual native program and each finite derivation.
// The caller reconstructs the program (including the sort header) and the
// declaration map from the outer source before reading any certificate.
import {FORMAT,Issue,LIMITS} from './core.mjs';
import {parse} from './syntax.mjs';
import {dimension,unaryDim,productDim,equalDim} from './record-grades.mjs';
import {need,localRun} from './record-native.mjs';
import {shape,sameJSON} from './corule-compile.mjs';

function checkSource(source,declared,spend) {
  need(declared instanceof Map,'缺少基本名字的层号。');
  const dims=Array.from(declared.values()),header=[];
  for(let j=0;j<dims.length;j+=100)header.push('// common graded dims '+dims.slice(j,j+100).join(','));
  need(header.length&&source.startsWith(header.join('\n')+'\n'),'分层基本原文的层号与声明不合。');
  const names=new Map(),next=declared.keys();
  function name(a) {
    need(next.next().value===a,'分层名字的顺序与输入不合。');
    const d=dimension(declared.get(a));
    names.set(a,d);
    return d;
  }
  function term(a) {
    spend();
    if(a.kind==='name')return dimension(names.get(a.name));
    if(a.kind==='M') {
      const y=term(a.y),x=term(a.x);
      // At axis zero the native derivation must still prove equality.
      return a.k===0?equalDim(y,x):productDim(a.k,y,x);
    }
    need(['s','t','I'].includes(a.kind),'分层基本项中出现未展开的运算。');
    const d=term(a.arg);
    return a.count===0?d:unaryDim(a.kind,d,a.count);
  }
  for(const row of parse(source)) {
    try {
      spend();
      switch(row.kind) {
        case 'cell':for(const a of row.names)name(a);break;
        case 'let':names.set(row.name,term(row.a));break;
        case 'arrow':case 'bridge': {
          const d=equalDim(term(row.s),term(row.t));
          need(row.kind==='arrow'||d>0,'零胞之间的名字声明应省去取面判断。');
          equalDim(name(row.name),unaryDim('I',d));break;
        }
        case 'check':term(row.a);break;
        case 'assume':equalDim(term(row.a),term(row.b));break;
        case 'prove':
          need(!row.proof&&row.goal.op==='equal','这里只核验实树的基本同余。');
          equalDim(term(row.goal.a),term(row.goal.b));break;
        default:need(false,'实树的基本程序中有其他语句。');
      }
    } catch(e) {
      if(e instanceof Issue&&e.line===undefined){e.line=row.line;e.column=row.column}
      throw e;
    }
  }
  need(next.next().done,'分层基本程序漏掉名字声明。');
}

// The weak closure has no row projecting a face at dimension zero. In
// particular, a parallelism between two objects cannot generate a face.
function tableDimensions(f,declared,spend) {
  const cache=new Map();
  function dim(t) {
    if(cache.has(t))return cache.get(t);
    spend();
    const d=t.op==='name'?dimension(declared.get(t.name)):
      t.op==='M'?productDim(t.k,dim(t.a),dim(t.b)):unaryDim(t.op,dim(t.a));
    cache.set(t,d);return d;
  }
  const ds=f.D.map(dim);
  spend(f.B.length+f.J.length+f.M.length+f.H.length+f.G.length);
  for(const [x,s,t] of f.B)equalDim(unaryDim('s',ds[x]),equalDim(ds[s],ds[t]));
  for(const [x,y] of f.J)equalDim(unaryDim('I',ds[x]),ds[y]);
  for(const [k,y,x,z] of f.M)equalDim(productDim(k,ds[y],ds[x]),ds[z]);
  for(const [x,y] of f.H)equalDim(ds[x],ds[y]);
  for(const [x,y,c] of f.G)equalDim(equalDim(ds[x],ds[y]),unaryDim('s',ds[c],f.D[c].k));
  equalDim(ds[f.left],ds[f.right]);
  return ds;
}

export function replayGradedGround(source,cert,declared,spend) {
  shape(cert,['format','source','answers'],'分层输入的基本证书');
  need(cert.format===FORMAT&&cert.source===source&&Array.isArray(cert.answers)&&
    cert.answers.length<=LIMITS.judgments,'分层基本证书版本、原文或证明数不符。','certificate');
  checkSource(source,declared,spend);
  const tables=[];
  const result=localRun(source,(f,i)=>{
    need(i===tables.length&&i<cert.answers.length,'分层基本证明遗漏了同余推导。','certificate');
    shape(cert.answers[i],['proof'],'分层基本同余');
    tables.push(tableDimensions(f,declared,spend));
    return cert.answers[i];
  },spend);
  if(!result.ok)throw new Issue(result.issue.code,result.issue.message,result.issue);
  need(!result.stats.separated&&sameJSON(cert,result.certificate),'分层基本推导与输入证书不同。','certificate');
  let n=0;
  for(const row of result.rows)for(const check of row.checks) {
    if(check.explicit)continue;
    const ds=tables[n++];
    need(ds&&ds.length===check.terms&&Array.isArray(check.steps),'实树中的同余与有限表不合。');
    for(const step of check.steps) {
      spend();
      need(step.kind==='E'||step.kind==='P','实树只接受基本同余与平行步骤。');
      equalDim(dimension(ds[step.a]),dimension(ds[step.b]));
    }
  }
  need(n===tables.length,'实树中遗漏了同余的层号检验。');
  return result;
}
