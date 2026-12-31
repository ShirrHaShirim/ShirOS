// Schemas for the two independent record proofs (weak parallelism and strict
// projection). No strict equality is imported into a caller's presentation.
import {Issue} from './core.mjs';

const s=(a,k=1)=>k===1?['s',a]:['s',a,k];
const t=(a,k=1)=>k===1?['t',a]:['t',a,k];
const I=a=>['I',a], M=(y,x,k=1)=>['M',k,y,x];
const [x,y,p,q]=[0,1,2,3], z=2;
function unit(left,u,v) {
  const schema=left?M(I(t(v)),v):M(v,I(s(v)));
  return [['base',u,schema],[left?'leftUnit':'rightUnit',1,v],['trans',0,1]];
}

export function seed(kind,k) {
  const omega=[[s(y),t(x)],[t(y),s(x)],[s(z),t(x)],[t(z),s(x)]];
  if(kind==='omegaK' && k===1)return {
    arity:3,conditions:omega,u:M(y,M(x,z)),v:M(M(y,x),z),
    strict:[['assoc',1,y,x,z],['sym',0]]};
  if(kind==='omegaH' && k===1) {
    const u=M(I(s(x)),z);
    return {arity:3,conditions:omega,u,v:z,strict:unit(true,u,z)};
  }
  if(kind==='omegaJ' && k===1) {
    const u=M(y,I(t(x)));
    return {arity:3,conditions:omega,u,v:y,strict:unit(false,u,y)};
  }
  const A={arity:4,conditions:[[s(y,k),t(x,k)],[s(p),t(x)],[t(p),s(x)],[s(q),t(y)],[t(q),s(y)]]};
  if(kind==='joinK') return k===1
    ? {...A,u:M(M(p,q),M(y,x)),v:M(M(p,M(q,y)),x),
       strict:[['assoc',1,M(p,q),y,x],['sym',0],['assoc',1,p,q,y],['refl',x],
         ['mapM',1,2,3],['trans',1,4]]}
    : {...A,u:M(M(q,p,k),M(y,x,k)),v:M(M(q,y),M(p,x),k),
       strict:[['interchange',1,k,q,y,p,x],['sym',0]]};
  if(kind==='joinH') return k===1
    ? {...A,u:M(M(p,I(t(x))),x),v:M(p,x),
       strict:[...unit(false,M(p,I(t(x))),p),['refl',x],['mapM',1,2,3]]}
    : {...A,u:M(I(s(y)),I(s(x)),k),v:I(M(s(y),s(x),k-1)),
       strict:[['lift',k-1,s(y),s(x)],['sym',0]]};
  throw new Issue('invalid','结构比较指标与轴号不符。');
}

// Every generated structural P has projection I(a), literally. These are
// the strict proofs at the fresh argument a. They are instantiated only in
// the strict calculus. Weak admission is checked separately at P itself.
export function projection(kind) {
  const P=I(0), A=s(P), B=t(P), Q=I(B);
  const T={arity:1,conditions:[]};
  if(kind==='candidate')return {...T,u:B,v:A,strict:'basic'};
  if(kind==='left')return {...T,u:M(Q,P),v:I(A),
    strict:[['leftUnit',1,P],['base',P,I(A)],['trans',0,1]]};
  if(kind==='right')return {...T,u:M(P,Q),v:I(B),
    strict:[...unit(false,M(P,Q),P),['base',P,I(B)],['trans',2,3]]};
  throw new Issue('invalid','未知的结构比较分支。');
}

export function admissionProblem(symbols) {
  // Include every schema used in the construction, even when a query
  // exposes only the preserved side. Sort independently of term allocation.
  const rows=[], byAxis=new Set(), omega=new Set();
  const common=['omegaK','omegaH','omegaJ'];
  let structural=false;
  for(const [kind,k] of symbols) {
    if(common.includes(kind))omega.add(kind);
    else if(kind==='joinK'||kind==='joinH')byAxis.add(k);
    else structural=true;
  }
  for(const tag of common)if(omega.has(tag))rows.push(seed(tag,1));
  for(const axis of [...byAxis].sort((a,b)=>a-b))
    for(const tag of ['joinK','joinH'])rows.push(seed(tag,axis));
  const result={mode:'bottomless',names:[],assumptions:[],symbols:rows,lines:[],goal:['ok']};
  if(!structural)return result;
  for(const tag of ['candidate','left','right'])rows.push(projection(tag));

  // The weak part has its own generic context. The reverse comparison
  // uses globularity at P alone. Only afterwards do the two boundaries
  // of Q enter the verifications for the left and right contractions.
  const P='P', Q='Q', lines=[['name',P],['glob','s',0],['glob','t',0]];
  for(const [u,v] of [[M(Q,P),I(s(P))],[M(P,Q),I(t(P))]])
    for(const face of [s,t])lines.push(['base',face(u),face(v)]);
  return {...result,names:[P,Q],assumptions:[[s(Q),t(P)],[t(Q),s(P)]],
    lines,goal:['eq',...lines.at(-1).slice(1)]};
}
