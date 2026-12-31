// SM43. Only raw, equally high, positive terms on z enter this module.
// R is a policy for extending declarations, never an equation P == Q.
// The checker sees the full finite list of arrow declarations and cylinders.
import {axisTable} from './AxisTable.mjs';

function stop(code,message){
  throw Object.assign(new (code==='limit'?RangeError:TypeError)(message),{code});
}
function levels(first,last){
  const a=[];
  for(let n=first;n<=last;n++)a.push(n);
  return a;
}
function face(t){
  if(t[0]==='I')return t[1];
  // Both projected inputs are literally identical when the root disappears.
  if(t[0]===1)return face(t[1]);
  return [t[0]-1,face(t[1]),face(t[2])];
}
function agree(x,y){
  if(x===y)return true;
  if(x==='z'||y==='z'||x[0]!==y[0])return false;
  return agree(x[1],y[1])&&(x[0]==='I'||agree(x[2],y[2]));
}
export function tubeReport(left,right){
  const {left:a,right:b,equal}=axisTable(left,right);
  if(!a.raw||!b.raw)stop('faces','只有两棵原树都已形成，才可逐面造筒。请先改写其中没有接上的一支。');
  if(a.height!==b.height)stop('depth','本判据用于同高原树。两边当前的高度分别是 '+a.height+' 和 '+b.height+'。');
  const height=a.height, spill=height+2;
  let x=left,y=right,rho=0;
  while(!agree(x,y)){
    if(rho===height)stop('shape','未能在所给高度回到共同的 z。');
    x=face(x);y=face(y);rho++;
  }
  // Orders up to height+1 test equality. At height+2 the two deepest
  // arrows are zero-level identities. Higher orders fail even as bare tubes.
  const restricted=ok=>ok?levels(Math.max(1,rho),height+1):[];
  return {height,rho,raw:levels(rho+1,height+1),M:restricted(equal.M),N:restricted(equal.N),spill};
}
export function plainCost(report,n){
  if(!(Number.isSafeInteger(n)&&n>=1))stop('order','筒阶须为正整数。');
  if(n<report.rho)return null;
  if(n===report.rho)return n;
  return n<report.spill?0:n-1;
}

export function tubeSource(left,right,{kind='raw',order,rungs=0}={}){
  if(!['raw','free','M','N'].includes(kind))stop('mode','请指定原表、只添名、M 或 N。');
  const report=tubeReport(left,right), named=kind==='M'||kind==='N';
  const n=order??(kind==='free'?Math.max(1,report.rho):report[kind][0]??report.spill);
  const cost=plainCost(report,n);
  if(cost===null)stop('faces','两端取到第 '+n+' 重面仍然不同，保守添名也无法补足。');
  if(kind==='raw'&&cost!==0)stop('absent','原表在这个阶数没有普通筒。可改用「只添名」看需要的箭。');
  if(named&&n!==report.spill&&!report[kind].includes(n)){
    if(n>report.spill)stop('absent','越过第 '+report.spill+' 阶后，此扩表连普通筒也没有。');
    stop('class','两项在 '+kind+' 中不同类。此阶不能在相应扩表里给出各处带标准逆的筒。');
  }
  if(n>12)stop('limit','ShirLean 一次最多核对十二阶筒。判据本身不受这个限额约束。');
  if(!Number.isInteger(rungs)||rungs<0||rungs>3)stop('limit','一次可写零至三层逆的资料。');
  if(!named&&rungs)stop('mode','请在 M 或 N 的扩表里选择逆的层数。');
  const raw=!named&&cost===0, high=n>=report.spill;
  const lines=[
    '// SM43　高 '+report.height+' 的原项，首次相同在第 '+report.rho+' 重面，比较筒为 '+n+' 阶。',
    raw?'// 只用一个独立名字 z，不加条件。':
      named?'// 按 Γ_'+kind+' 逐一添箭。每个 arrow 给出两条边界条件，先在旧表证明两端平行。':
      '// 只在平行端点之间添箭，不要求逆。每个 arrow 给出两条边界条件。',
    'let z = cell()'
  ];
  const put=(key,rhs)=>{lines.push('let '+key+' = '+rhs);return key};
  const unary=(op,t,i=1)=>i?op+'('+t+(i>1?', '+i:'')+')':t;
  const s=(t,j)=>unary('source',t,j),t=(x,j)=>unary('target',x,j),I=(x,k)=>unary('identity',x,k);
  const c=(x,y,k=1)=>'compose('+x+', '+y+(k>1?', axis='+k:'')+')';
  const eq=(a,b)=>lines.push('prove '+a+' == '+b);
  const cache=new Map();
  function write(x){
    if(x==='z')return x;
    const a=write(x[1]),rhs=x[0]==='I'?I(a):c(a,write(x[2]),x[0]);
    if(!cache.has(rhs))cache.set(rhs,put('u'+(cache.size+1),rhs));
    return cache.get(rhs);
  }
  let p=put('P',write(left)),q=put('Q',write(right));
  if(report.rho)lines.push('separate('+s(p,report.rho-1)+', '+s(q,report.rho-1)+')');
  eq(s(p,report.rho),s(q,report.rho));
  if(report.rho)eq(t(p,report.rho),t(q,report.rho));
  lines.push('prove parallel(P, Q, axis='+n+')');
  const slots=new Array(2*n-1),roots=[],plan=[];
  function arrow(name,a,b,role){
    lines.push('prove parallel('+a+', '+b+')');
    plan.push({name,from:a,to:b,role,line:lines.length+1});
    return put(name,'arrow('+a+', '+b+')');
  }
  for(let j=n-1;j>0;j--){
    lines.push('','// 深度 '+j+'　先给面上的比较，再沿第 '+j+' 轴修正两端。');
    let m,u;
    if(raw){
      eq(s(p,j),s(q,j));
      m=put('hm'+j,s(p,j-1));u=put('hp'+j,t(q,j-1));
    }else if(high&&j===n-1){
      eq(s(p,j),s(q,j));eq(t(p,j),t(q,j));
      m=put('hm'+j,I(s(p,j)));u=put('hp'+j,I(t(p,j)));
      if(named)roots.push([m,s(p,j),s(p,j),true],[u,t(p,j),t(p,j),true]);
    }else if(!named&&high){
      const x=s(p,j-1),y=s(q,j-1);
      const w=arrow('w'+j,t(x),s(y),'bridge');
      m=put('hm'+j,c(w,x));u=put('hp'+j,c(y,w));
    }else{
      eq(s(p,j),t(p,j));eq(s(q,j),t(q,j));
      m=u=arrow('h'+j,s(p,j),s(q,j),'face');
      if(named)roots.push([m,s(p,j),s(q,j),j===n-1&&n>report.rho]);
    }
    slots[2*j-1]=m;slots[2*j]=u;
    p=put('P'+j,c(I(u,j-1),p,j));
    q=put('Q'+j,c(q,I(m,j-1),j));
  }
  lines.push('','// 顶位置。按顶胞、第一重源面和靶面、第二重源面和靶面的顺序交给内核。');
  if(raw){
    eq(p,q);
    slots[0]=put('h0',I(p));
  }else{
    slots[0]=arrow('h0',p,q,'top');
    if(named)roots.push(['h0',p,q,n===1&&report.rho===0]);
  }
  lines.push('cylinder(P, Q, ['+slots.join(', ')+'], axis='+n+')');
  const initial=plan.length;
  if(!named&&initial!==cost)throw Error('普通筒的添名数与判据不合。');
  if(named&&initial!==n-Number(high))throw Error('比较筒位置计数不合。');
  function prefix([x,a,b,loop],l){
    if(!l)return;
    lines.push('','// '+x+' 的反向候选及两支收缩。');
    if(loop)lines.push('// 两端相同。沿用这支箭作反向候选，两处收缩及后续也共用。');
    const y=loop?x:arrow(x+'Back',b,a,'candidate');
    lines.push('prove reverse('+x+', '+y+')');
    const u=c(y,x),v=c(x,y);
    const L=arrow(x+'L',u,I(a),'left'),R=loop?L:arrow(x+'R',v,I(b),'right');
    lines.push('cylinder('+u+', '+I(a)+', ['+L+'], axis=1)',
               'cylinder('+v+', '+I(b)+', ['+R+'], axis=1)');
    prefix([L,u,I(a),false],l-1);
    if(!loop)prefix([R,v,I(b),false],l-1);
  }
  if(named){
    lines.push('','// 标准逆只列前 '+rungs+' 层。最末地址止于主胞。全树另由 SM43.15、SM43.35 的逐址构造给出。');
    for(const root of roots)prefix(root,rungs);
  }
  const source=lines.join('\n')+'\n';
  if(source.length>65536||lines.length>=1000||source.replace(/^\/\/.*$/gm,'').match(/\w+|==|\S/g).length>12000)
    stop('limit','原稿超过内核单次检查的尺寸，请减少逆的层数或选较低筒阶。');
  return {report,kind,order:n,rungs,initial,count:plan.length,slots,plan,source};
}
