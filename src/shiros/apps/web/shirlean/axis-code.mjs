// A small, closed notation for the tree inspector. No evaluation of JavaScript.
import { axisTable } from './AxisTable.mjs';

export const axisSamples=[
  ['两列四叶',`let E = e(2)
let D = c(1, E, E)
P = c(2, E, c(1, E, D))
Q = c(2, D, D)
R = D`,'同乘 R 以后再查 M，可以看到原来过不了的一步怎样绕开移根。'],
  ['两种乘法',`let E = e(2)
P = c(1, E, E)
Q = c(2, E, E)
R = Q`,'两支各有两片叶。把整棵树代进去有先后次序，把同高叶换掉则能用方格换序。'],
  ['提升',`let u = e(1)
P = lift(c(1, u, u))
Q = c(2, lift(u), lift(u))`,'沿第一轴先接合再提升，与先提升再沿第二轴接合，逐字并不相同。'],
  ['新增接合',`let E = e(2)
let D = c(1, E, E)
let A = c(2, E, c(1, E, D))
let B = c(2, D, D)
P = c(1, lift(A), lift(B))
Q = row(8, 4, 2, 1)`,'两条一重面只在 N 里相等。先改写里面的树，才有外面的第一轴接合。'],
  ['不能接合',`let E = e(2)
Q = c(2, E, E)
P = c(1, E, Q)`,'读 P 的两支各自的一重面。把 P 的轴号改成 2，重新计算。'],
  ['避开两轴',`let E = e(3)
let D = c(1, E, E)
let H = c(1, D, E)
P = c(3, E, c(3, H, c(2, D, D)))
Q = c(3, D, c(3, D, c(2, E, H)))
R = c(2, D, D)`,'逐轴数避开的叶会得到同一答案。再数同时避开两轴的叶，差别才会出现。'],
  ['一二三往复',`// 从原点向左各取三格
P = row(7, 4, 2, 1)
Q = row(4, 3, 2, 1)`,'从右向左看相邻两项的差，分别读到 1、2、3 和 1、1、1。这两行只记录一个有限窗口。'],
  ['两支同换',`let u = e(1)
let X = lift(c(1, u, u))
let Y = c(2, lift(u), lift(u))
P = c(1, lift(X), lift(X))
Q = c(1, lift(Y), lift(Y))`,'选「原树接合」。若只把一个 X 改成 Y，最外面两支的面就不再一样。'],
  ['指定重面',`let E = e(2)
let e1 = e(1)
P = c(2, copies(1, 2, E), c(2, copies(1, 3, E), E))
Q = c(1, c(1, e1, e1), e1)`,'选「原树接合」。把底下的右梳改成 Q，同时把上面的三列照原次序搬过去。'],
  ['分解长度',`P = row(56, 5, 1)
Q = row(8, 5, 1)
R = row(7, 1, 1)`,'P 的行等于 Q 和 R 的逐格乘积。试将 Q、R 换成 (7,5,1) 与 (8,1,1)，再把后一份分成三个因子。'],
];

function issue(message, code='syntax'){throw Object.assign(new Error(message),{code})}
export function parseAxes(text){
  if(typeof text!=='string'||text.length>32768)issue('输入至多 32768 个字符。','limit');
  if(text.trimStart().startsWith('{')){
    let x;
    try{x=JSON.parse(text)}catch{issue('这段 JSON 不能读出。')}
    const y=x?.input && !Array.isArray(x.input) ? x.input:x;
    if(!y || !Object.hasOwn(y,'left') || !Object.hasOwn(y,'right'))issue('JSON 需要 left、right 以及可选的 multiplier。');
    const ans={left:y.left,right:y.right};
    if(Object.hasOwn(y,'multiplier'))ans.multiplier=y.multiplier;
    axisTable(ans.left,ans.right);
    if('multiplier' in ans)axisTable(ans.multiplier,'z');
    return ans;
  }
  const tok=[], re=/\/\/[^\n]*|[\p{L}_][\p{L}_\p{N}]*|[0-9]+|[^\s]/gu;
  let m;
  while((m=re.exec(text))!==null){
    if(m[0].startsWith('//'))continue;
    if(tok.length>=4096)issue('写法过长，至多 4096 个词。','limit');
    tok.push({word:m[0],start:m.index});
  }
  const vars=new Map();
  const atom={t:'z',n:1,l:1};
  const fixed=new Set(['c','lift','z','e','row','copies','let']);
  let i=0;
  function bad(msg,pos=i){
    const line=text.slice(0,tok[pos]?.start??text.length).split('\n').length;
    issue('第 '+line+' 行　'+msg);
  }
  function eat(s){
    if(tok[i]?.word===s){i++;return true}
    return false;
  }
  function need(s){if(!eat(s))bad('这里应写 '+s+'。')}
  function num(max,min=0){
    const w=tok[i]?.word;
    if(!/^[0-9]+$/.test(w||'') || Number(w)>max || Number(w)<min)bad('这里应写 '+min+' 到 '+max+' 之间的整数。');
    i++;return Number(w);
  }
  const term=(op,a,b)=>{
    const n=1+a.n+(b?.n||0),l=a.l+(b?.l||0);
    if(n>255||l>64)issue('每棵树展开后至多 255 个节点、64 片叶。','limit');
    return {t:b?[op,a.t,b.t]:[op,a.t],n,l};
  };
  function e(n){let x=atom;while(n-->0)x=term('I',x);return x}
  function expr(level=0){
    if(level>140)issue('输入嵌套过深。','limit');
    const inner=()=>expr(level+1);
    if(eat('z'))return atom;
    if(eat('e')){need('(');const x=e(num(12));need(')');return x}
    if(eat('lift')){need('(');const x=inner();need(')');return term('I',x)}
    if(eat('c')){need('(');const k=num(12,1);need(',');const x=inner();need(',');const y=inner();need(')');return term(k,x,y)}
    if(eat('copies')){
      need('(');const k=num(12,1);need(',');let n=num(64,1);need(',');const x=inner();need(')');
      let y=x;while(--n)y=term(k,x,y);return y;
    }
    if(eat('row')){
      need('(');const p=[num(64,1)];
      while(eat(','))p.push(num(64,1));
      need(')');
      if(p.length>13||p.at(-1)!==1||p.some((x,j)=>j>0&&x>p[j-1]))bad('行须非增，末项须为 1，最多 13 项。',i-1);
      const u=e(p.length-1);
      let t=u;
      for(let k=1;k<p.length;k++)for(let j=p[k];j<p[k-1];j++)t=term(k,u,t);
      return t;
    }
    const name=tok[i]?.word;
    if(!vars.has(name))bad(name?'名字 '+name+' 未定义。':'缺少一棵树。');
    i++;return vars.get(name);
  }
  while(i<tok.length){
    eat('let');
    const id=tok[i]?.word;
    if(!/^[\p{L}_][\p{L}_\p{N}]*$/u.test(id||'')||fixed.has(id)||vars.has(id))bad('需要一个未使用的新名字。');
    i++;need('=');vars.set(id,expr());eat(';');
  }
  if(!vars.has('P')||!vars.has('Q'))issue('请分别写出 P 和 Q。R 可以省略。');
  const result={left:vars.get('P').t,right:vars.get('Q').t};
  if(vars.has('R'))result.multiplier=vars.get('R').t;
  return result;
}
