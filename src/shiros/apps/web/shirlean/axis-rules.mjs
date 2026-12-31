// ShirMath · SM27–28. Replay follows addresses and local laws only.
// No call to the path planner. ShirLean independently checks the emitted presentation.
import { axisTable } from './AxisTable.mjs';

const tag = 'shirmath/axes/1';
const labels = Object.freeze({
  swap: '换支', assoc: '结合', back: '逆结合', square: '方格',
  push: '提升越过接合', shift: '移根', unshift: '逆向移根',
});
const eq = (x,y) => JSON.stringify(x) === JSON.stringify(y);
const lift = t => ['I',t];
const node = t => Array.isArray(t) && t.length === 3;
const issue = (msg,code='certificate') => {
  throw Object.assign(new Error(msg),{code});
};
function requireStep(test,msg='这一步不符合所指的局部等式。'){
  if(!test) issue(msg);
}

// Addresses use i through an identity, l / r through a binary root.
export function treeAt(t,path){
  for(const side of path){
    if(side==='i' && Array.isArray(t) && t[0]==='I') t=t[1];
    else if(node(t) && (side==='l'||side==='r')) t=t[side==='l'?1:2];
    else issue('位置越过了叶端，或所指的支不存在。');
  }
  return t;
}
function replace(t,path,newTerm){
  if(!path) return newTerm;
  const a=t.slice(), j=path[0]==='r'?2:1;
  a[j]=replace(t[j],path.slice(1),newTerm);
  return a;
}
function rewrite(x,rule,mode){
  if(rule==='push'){
    requireStep(Array.isArray(x) && x[0]==='I' && node(x[1]));
    const [k,a,b]=x[1]; return [k+1,lift(a),lift(b)];
  }
  requireStep(node(x));
  const [k,a,b]=x;
  switch(rule){
    case 'swap': return [k,b,a];
    case 'assoc':
      requireStep(node(a)&&a[0]===k);
      return [k,a[1],[k,a[2],b]];
    case 'back':
      requireStep(node(b)&&b[0]===k);
      return [k,[k,a,b[1]],b[2]];
    case 'square':
      requireStep(node(a)&&node(b)&&a[0]===b[0]);
      return [a[0],[k,a[1],b[1]],[k,a[2],b[2]]];
    case 'unshift':
      requireStep(mode==='N'&&node(b)&&b[0]<k,'逆向移根要求 N 及右支较小的内轴。');
      return [k,[b[0],a,b[1]],b[2]];
    case 'shift':
      requireStep(mode==='N'&&node(a)&&a[0]<k,'只在 N 中准许沿较大的外轴移根。');
      // At the new inner root B and D must also have the same i-face.
      return [k,a[1],[a[0],a[2],b]];
    default: issue('未列出的规则。');
  }
}

export function axisStep(t,step,mode){
  requireStep(Array.isArray(step)&&step.length===2);
  const [path,rule]=step;
  requireStep(typeof path==='string' && /^[ilr]{0,255}$/.test(path) &&
    typeof rule==='string'&&Object.hasOwn(labels,rule));
  const before=treeAt(t,path), after=rewrite(before,rule,mode);
  return {tree:replace(t,path,after),before,after,title:labels[rule]};
}

export function admitAxes(left,right,mode){
  requireStep(mode==='M'||mode==='N','请选 M 或 N。');
  const data=axisTable(left,right);
  for(const side of [data.left,data.right]){
    const error=side.errors[mode];
    if(error) issue(error.path+'　'+error.message,error.code);
    if(side.p[0]*(side.height+2)-1>255)
      issue('推平后的树超过 255 个节点，判等仍可单独计算。','limit');
  }
  return data;
}

// Evaluate a same-height product on representatives, without applying transfer.
// A lifted identity is expanded through every composite before substitution.
export function axisDiamond(a,b){
  const data=admitAxes(a,b,'M');
  if(data.left.height!==data.right.height) issue('同高乘法要求两树高度相同。','depth');
  if(data.diamond.p[0]>64 || data.diamond.p[0]*(data.diamond.height+2)-1>255)
    issue('实际展开的同高乘积超过 64 叶或 255 个节点，仍可直接读取乘积的各行。','limit');
  function flat(t,extra,atom){
    if(t==='z') return atom;
    if(t[0]==='I')return flat(t[1],extra+1,atom);
    return [t[0]+extra,flat(t[1],extra,atom),flat(t[2],extra,atom)];
  }
  let unit='z';
  for(let i=0;i<data.left.height;i++)unit=lift(unit);
  return flat(a,0,flat(b,0,unit));
}


// Independently recognize the chosen end shapes. Inside a group, singleton
// columns come first, then columns of height two, and at most one larger column last.
function canonical(t,mode){
  if(t==='z')return true;
  const unit = x => x==='z' || (x[0]==='I' && unit(x[1]));
  if(mode==='N'){
    let k=Infinity;
    while(node(t)){
      if(t[0]>k||!unit(t[1]))return false;
      k=t[0]; t=t[2];
    }
    return unit(t);
  }
  const prev=new Map();
  let ok=true;
  function strip(u,mask){
    if(node(u)&&u[0]>1){
      const s=mask|(1<<(u[0]-1));
      return [u[0]-1,strip(u[1],s),strip(u[2],s)];
    }
    let n=1;
    while(node(u)){
      if(u[0]!==1||!unit(u[1]))ok=false;
      u=u[2]; n++;
    }
    if(!unit(u)||u==='z')ok=false;
    const prior=prev.get(mask)||0;
    if(prior>2||prior>n)ok=false;
    prev.set(mask,n);
    return u[1];
  }
  const w=strip(t,0);
  return ok && canonical(w,mode);
}

const leaves = t => t==='z'?1:t[0]==='I'?leaves(t[1]):leaves(t[1])+leaves(t[2]);
// Labels travel with occurrences, even if the unlabelled instance is reflexive.
function transport(order,t,path,rule){
  if(rule!=='swap'&&rule!=='square')return;
  let start=0;
  for(const ch of path){
    if(ch==='r')start+=leaves(t[1]);
    t=t[ch==='r'?2:1];
  }
  const l=rule==='swap'?t[1]:t[1][2], r=rule==='swap'?t[2]:t[2][1];
  if(rule==='square')start+=leaves(t[1][1]);
  const a=leaves(l), b=leaves(r);
  const block=order.slice(start,start+a+b);
  order.splice(start,a+b,...block.slice(a),...block.slice(0,a));
}


// Do not confuse availability in the whole quotient with availability on
// this line. Use only earlier redex equalities, their faces and congruence.
// The ShirLean kernel still checks the final source independently.
function presentation(){
  const nodes=[], memo=new Map(), parent=[];
  function get(k,a=-1,b=-1){
    const key=k+':'+a+':'+b;
    if(!memo.has(key)){
      const i=nodes.length;
      if(i>=6000)issue('有限呈示中的面太多。','limit');
      memo.set(key,i);nodes.push({k,a,b});parent.push(i);
    }
    return memo.get(key);
  }
  function tree(t){
    if(t==='z')return get('z');
    return t[0]==='I'?get('I',tree(t[1])):get(t[0],tree(t[1]),tree(t[2]));
  }
  function face(i){
    const t=nodes[i];
    if(t.down!==undefined)return t.down;
    if(t.k==='z')issue('不能在这一段正树内越过第零层。');
    t.down=t.k==='I'?t.a:t.k===1?face(t.a):get(t.k-1,face(t.a),face(t.b));
    return t.down;
  }
  function find(i){
    if(i<0)return -1;
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
    return i;
  }
  function merge(a,b){
    a=find(a);b=find(b);if(a===b)return false;
    parent[Math.max(a,b)]=Math.min(a,b);return true;
  }
  function guard(k,x,y){
    let a=tree(x),b=tree(y);
    for(let j=0;j<k;j++){a=face(a);b=face(b)}
    if(find(a)===find(b))return;
    let changed;
    do{
      changed=false;
      const rows=new Map();
      nodes.forEach(({k,a,b},i)=>{
        const key=k+':'+find(a)+':'+find(b);
        if(rows.has(key)){if(merge(rows.get(key),i))changed=true}
        else rows.set(key,i);
      });
    }while(changed && find(a)!==find(b));
    if(find(a)!==find(b))issue('此步用到的第 '+k+' 重面尚未由原稿前面的条件接通。先改写内层。','order');
  }
  function law(x,y){
    let a=tree(x),b=tree(y);
    while(a!==b){
      merge(a,b);a=face(a);b=face(b);
    }
  }
  return {guard,law};
}

function recorder(mode){
  const context=presentation();
  const lines=['// ShirMath · '+mode+' 表的有限呈示',
    '// assume 只列下方实际用到的局部规则实例。每个 compose 都须先通过接合检查。',
    '// M 取逐轴换支、结合、提升和两端合型的方格。N 另许条件移根。',
    'let z = cell()'];
  const seen=new Map([['"z"','z']]), used=new Map(), tally={};
  function limited(){
    if(lines.length>=999 || seen.size>800) issue('写出的有限呈示过长，请选用较小的树。','limit');
  }
  function name(t){
    const key=JSON.stringify(t);
    if(seen.has(key))return seen.get(key);
    const a=name(t[1]);
    const rhs=t[0]==='I'?'identity('+a+')':'compose('+a+', '+name(t[2])+', axis='+t[0]+')';
    if(node(t))context.guard(t[0],t[1],t[2]);
    const id='a'+seen.size;
    seen.set(key,id);lines.push('let '+id+' = '+rhs); limited();return id;
  }
  function put(l,r,rule){
    if(eq(l,r))return null;
    const left=name(l),right=name(r),key=[left,right].sort().join('_');
    if(used.has(key))return used.get(key);
    const detail=rule==='shift'?'，两端内根共同检查第 '+l[1][0]+' 重面':'';
    lines.push('// '+labels[rule]+detail,'assume '+left+' == '+right);
    context.law(l,r);
    used.set(key,lines.length);tally[rule]=(tally[rule]||0)+1;
    limited();return lines.length;
  }
  function finish(p,q,a,b,equal){
    const x=name(p),y=name(q),u=name(a),v=name(b);
    lines.push('','// 两条逐步改写各自的始末项。','let P = '+x,'let Q = '+y,
      'let NormalP = '+u,'let NormalQ = '+v,
      'prove P == NormalP','prove Q == NormalQ');
    if(equal){
      lines.push('// 两端落在逐字相同的代表上。','prove P == Q by trans(auto(P, NormalP), symm(auto(Q, NormalQ)))');
    }else{
      lines.push('// 分离只针对本稿所列条件。全表上的区别另由行读数给出。','separate(P, Q)');
    }
    limited();
    const source=lines.join('\n')+'\n';
    if(source.length>65536 || (source.replace(/^\/\/.*$/gm,'').match(/\w+|==|\S/g)||[]).length>12000)
      issue('呈示超过 ShirLean 的单稿限额。','limit');
    return {source,assumptions:used.size,byRule:tally};
  }
  return {put,finish};
}

// Interpret both traces against the supplied problem. No source text, result,
// target tree, external assumption, or executable expression comes from a trace.
export function replayAxes(left,right,certificate){
  let c;
  try {
    const encoded=JSON.stringify(certificate);
    if(!encoded || encoded.length>256*1024)issue('改写证书为空或过大。','limit');
    c=JSON.parse(encoded);
    [left,right]=JSON.parse(JSON.stringify([left,right]));
  }catch(e){
    if(e.code==='limit')throw e;
    issue('改写记录与输入必须能保存为有限 JSON。');
  }
  requireStep(c && Object.getPrototypeOf(c)===Object.prototype &&
    Object.keys(c).sort().join(',')==='format,input,left,mode,right' && c.format===tag);
  requireStep(Array.isArray(c.left)&&Array.isArray(c.right));
  if(c.left.length+c.right.length>2048)issue('回放至多接受 2048 步。','limit');
  requireStep(eq(c.input,[left,right]),'两棵输入与这份记录不一致。');
  const mode=c.mode, data=admitAxes(left,right,mode), output=recorder(mode);
  const log=[];
  function follow(t,steps,side){
    const order=Array.from({length:leaves(t)},(_,i)=>i+1);
    for(const step of steps){
      const [path,rule]=Array.isArray(step)?step:[];
      const move=axisStep(t,step,mode);
      // The other end in a square may fail to form. Check every intermediate.
      const valid=axisTable(move.tree,'z').left;
      const e=valid.errors[mode];
      if(e)issue('第 '+(log.length+1)+' 步不能形成。'+e.message,e.code);
      transport(order,t,path,rule);
      const line=output.put(move.before,move.after,rule);
      log.push({side,path,rule,title:move.title,line});
      t=move.tree;
    }
    requireStep(canonical(t,mode),'记录没有走到约定的代表。');
    return {end:t,order};
  }
  const {end:a,order:u}=follow(left,c.left,'P'), {end:b,order:v}=follow(right,c.right,'Q');
  const mapping=eq(a,b)?u.map((_,j)=>v[u.indexOf(j+1)]):null;
  const equal=eq(a,b);
  requireStep(equal===data.equal[mode],equal?'改写与不变量矛盾。':'这两行相同，给出的改写却没有把两端合到一起。');
  return {mode,equal,normalLeft:a,normalRight:b,mapping,steps:log,...output.finish(left,right,a,b,equal)};
}
