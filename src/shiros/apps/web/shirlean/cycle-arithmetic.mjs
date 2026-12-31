// Whole fillings of a directed cycle. Only reassociation has been imposed.
// Independent paths here use travel order. The source writer reverses the
// arguments of compose when it converts a path into ShirLean.
export const CYCLE_RANGE = Object.freeze({min:2,max:8,turns:9});
function need(value, message, code='cycle') {
  if (!value) throw Object.assign(new Error(message), {code});
}
function vector(x, g, label) {
  need(Array.isArray(x) && x.length === g, label+' 应给每个起点填一格。','input');
  for (const v of x) need(Number.isSafeInteger(v) && v>=0 && v<=CYCLE_RANGE.turns,
    label+' 每格只接受 0 至 9 的整数。','input');
  return Array.from(x);
}
function checkG(x) {
  const g=Array.isArray(x) ? x.length : 0;
  need(g>=2 && g<=8, '周长应在 2 至 8 之间。','input');
  return g;
}
const seq=(n,fun)=>Array.from({length:n},(_,i)=>fun(i));
const same=(u,v)=>u.length===v.length && u.every((x,i)=>x===v[i]);
const number=u=>1+u.reduce((a,b)=>a+b,0);
const shift=(u,j=1)=>u.map((_,i)=>u[(i+j)%u.length]);
const csum=xs=>xs[0].map((_,i)=>xs.reduce((s,x)=>s+x[i],0));
const product=(u,v)=>u.map((x,i)=>v[i]+number(v)*x);
const join=xs=>csum(xs.map((u,j)=>shift(u,j))).map(x=>x+(xs.length-1)/xs[0].length);
const constant=(g,a)=>Array(g).fill(a);

// Write actual touching ends. No counts enter substitute or splice.
const letters=(g,i,r)=>seq(1+g*r,j=>(i+j)%g);
const paths=u=>u.map((r,i)=>letters(u.length,i,r));
function splice(groups) {
  const g=groups[0].length;
  need((groups.length-1)%g===0, '接完后没有到达紧邻的一处。');
  return seq(g,i=>groups.flatMap((p,j)=>p[(i+j)%g]));
}
function substitute(f,h) {
  return f.map(row=>{
    const out=[];
    for (const slot of row) for (const letter of h[slot]) out.push(letter);
    return out;
  });
}
function read(groups){
  const g=groups.length, uses=constant(g,0);
  const answer=groups.map((word,i)=>{
    need(word.length>0, '每个起点至少要走一步。');
    let next=i;
    for (const letter of word) {
      need(letter===next,'接缝与实际字母不合。');
      uses[letter]++;
      next=(next+1)%g;
    }
    need(next===(i+1)%g,'终点错误。');
    return (word.length-1)/g;
  });
  need(uses.every(n=>n===number(answer)),'各名字的出现次数不等。');
  return answer;
}
function audit(groups,expected){
  const turns=read(groups);
  need(same(turns,expected),'逐叶复算与周数公式不合。');
  return turns;
}
const only=(u,j)=>seq(u.length+1,i=>i===j?u:constant(u.length,0));
function solveB0(rhs){
  const answer=rhs.map(n=>n-1);
  need(answer.every(x=>Number.isSafeInteger(x)&&x>=0), '此列不在第一槽的像内。');
  need(same(join(only(answer,0)),rhs), '代回第一槽失败。');
  return answer;
}
function fromBoth(u,v){
  const g=u.length, zero=constant(g,0);
  const sum=solveB0(read(splice([paths(u),...seq(g-1,()=>paths(zero)),paths(v)])));
  need(same(sum,csum([u,v])),'解出的和不合。');
  const sig=x=>read(splice([...Array(g).fill(paths(x)),paths(zero)]));
  const hu=sig(u), hv=sig(v);
  const hsum=read(splice([...Array(g).fill(paths(u)),...Array(g).fill(paths(v)),paths(zero)]));
  const w=[hsum[0]-1,...zero.slice(1)];
  need(same(hu,constant(g,number(u)))&&same(hv,constant(g,number(v)))&&
       same(hsum,sig(w))&&number(w)===number(u)+number(v),'第二次取类后求和失败。');
  return {sum,rotate:solveB0(read(splice(only(u,1).map(paths)))),hu,hv,hsum,w};
}

// Input slots select whole fillings, not individual letters.
// Keep only small witnesses in the transcript, not expanded high products.
export function cycleArithmetic(first,second,slots) {
  const g=checkG(first), u=vector(first,g,'F'),v=vector(second,g,'G'),o=constant(g,0);
  if(slots===undefined) slots=Array(g+1).fill('O');
  need(Array.isArray(slots)&&slots.length===g+1,'应填满 g+1 个位置。','input');
  for (const value of slots) need(value==='F'||value==='G'||value==='O','填写须选 F、G 或 O。','input');
  const chosen=slots.map(x=>({O:o,F:u,G:v})[x]);
  const f=paths(u),h=paths(v), inputs=chosen.map(paths), s=splice(inputs);
  const fg=substitute(f,h), gf=substitute(h,f);
  const fv=audit(fg,product(u,v)),gu=audit(gf,product(v,u)),sv=audit(s,join(chosen));
  const left=audit(substitute(f,s),product(u,sv));
  const separate=audit(splice(inputs.map(p=>substitute(f,p))),join(chosen.map(x=>product(u,x))));
  const after=audit(substitute(s,f),product(sv,u));
  const before=audit(splice(inputs.map(p=>substitute(p,f))),join(chosen.map(x=>product(x,u))));
  const uniform=u.every(x=>x===u[0]);
  need(same(after,before)&&same(left,separate)===uniform,'代入和相接的次序检查失败。');
  need(number(fv)===number(gu)&&number(gu)===number(u)*number(v)&&
       number(sv)===chosen.reduce((n,x)=>n+number(x),0)&&number(left)===number(separate),
       '第二次取类后的运算不合。');
  const equations=fromBoth(u,v);
  need(same(equations.rotate,shift(u)),'解出的移动不合。');
  return {
    kind:'ShirMath/whole-cycle/1', g,u,v,slots:[...slots], D:[number(u),number(v)],
    words:{f,h,s,fg,gf}, turns:{s:sv,fg:fv,gf:gu}, values:{s:number(sv),fg:number(fv)},
    right:{after,before}, left:{after:left,before:separate,uniform},
    commute:same(fv,gu),equations
  };
}

// Recover the product on the fixed fillings by solving equation (7).
// The value a*b occurs only in the independent check at the end.
export function cycleNumbers(g,a,b) {
  need(Number.isSafeInteger(g)&&g>=2&&g<=8,'周长应在 2 至 8 之间。','input');
  const u=vector(constant(g,a),g,'第一个数'),v=vector(constant(g,b),g,'第二个数');
  const zero=constant(g,0),one=read(splice(only(zero,0).map(paths)));
  const {sum,hsum}=fromBoth(u,v), uv=read(substitute(paths(u),paths(v)));
  const rhs=read(splice(only(uv,0).map(paths)));
  const c=(rhs[0]-1-sum[0])/g, w=constant(g,c);
  need(Number.isSafeInteger(c)&&c>=0,'等式没有给出非负的整周数。');
  const lhs=read(splice([...Array(g).fill(paths(w)),paths(sum)]));
  need(same(lhs,rhs)&&c===a*b&&same(sum,constant(g,a+b)),'常列上的运算验证失败。');
  return {g,a,b,zero,one,u,v,sum,uv,lhs,rhs,w,c,hu:number(u),hv:number(v),hsum,huv:number(uv)};
}
function compare(wanted,actual) {
  if(wanted===actual) return true;
  if(wanted===null||actual===null||typeof wanted!=='object'||typeof actual!=='object'||
      Array.isArray(wanted)!==Array.isArray(actual))return false;
  const keys=Object.keys(wanted);
  return keys.length===Object.keys(actual).length &&
    keys.every(k=>Object.hasOwn(actual,k)&&compare(wanted[k],actual[k]));
}
export function replayCycleArithmetic(record) {
  need(record?.kind==='ShirMath/whole-cycle/1','不认识这一份整圈记录。','record');
  const fresh=cycleArithmetic(record.u,record.v,record.slots);
  need(compare(fresh,record),'记录与从原字重作的结果不同。','record');
  return fresh;
}
