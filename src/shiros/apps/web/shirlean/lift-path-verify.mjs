// SM120.23–30. The zeroth name a has NO common face in this kernel.
// A value above it carries both boundaries only for as long as proved equal.
import {parse} from './syntax.mjs';
import {run,need,bound,fields,list,equal,uint,addressData,accepted} from './lazy-axis-data.mjs';
import {verifyMarkedHeight} from './marked-height-verify.mjs';

export const LIFT_PATH='shirlean/lift-path/1';
export const LIFT_RULE='shirlean/lift-rule/1';

function premise(q) {
  fields(q,['source']);
  need(typeof q.source==='string','平方呈示应是原始源码');
  bound(q.source.length<=32768,'输入过长');
  let rows;
  try {rows=[...parse(q.source)];}
  catch (e) {
    bound(e?.code!=='limit','平方呈示超出解析器上限');
    need(false,'平方呈示的语法有误');
  }
  const atom=t=>t?.kind==='name' && t.name==='a';
  const unit=t=>t?.kind==='I' && t.count===1 && atom(t.arg);
  const square=t=>t?.kind==='M' && t.k===1 && unit(t.x) && unit(t.y);
  const [d,s]=rows;
  need(rows.length===2 && d?.kind==='cell' && equal(d.names,['a']) && s?.kind==='assume'
    && ((square(s.a)&&unit(s.b)) || (unit(s.a)&&square(s.b))),
    '只接受 a 的声明和 compose(identity(a), identity(a)) == identity(a)');
}
// This is the specific guarded schema (29)–(30). Its local proof is
// SM120.23–24. There is no assumption about s(a), t(a), or I(I(a))².
export function verifyLiftRule(question,certificate,options={}) {
  return run(options,[question,certificate],(budget,q,c)=>{
    premise(q);
    fields(c,['format','question','base','sides','candidate','next']);
    need(c.format===LIFT_RULE && equal(q,c.question) && equal(c.base,[1,'Ia']) &&
      equal(c.sides,['L','R']) && c.candidate==='main' && equal(c.next,[1,1,'subtract-depth']),
      '须从 Ia 出发，用主胞为双侧共同候选，在深度 j 传递 k + 1 - j');
    return accepted(c);
  });
}

export function checkSelection(q,c,options) {
  return run(options,[q,c],(budget,x,proof)=>{
    need(typeof x==='object' && !Array.isArray(x),'需要一份平方层呈示');
    // Only dispatch on a detached JSON record. No access to inherited
    // properties or user-defined getters before the data check.
    const cfg={maxWork:budget.maxWork,maxDepth:budget.maxDepth,maxAxis:budget.maxAxis};
    return Object.hasOwn(x,'marks') ? verifyMarkedHeight(x,proof,cfg) : verifyLiftRule(x,proof,cfg);
  });
}
function kernel(q,budget) {
  // Only the listed first-axis squares are collapsed. A proved symmetric
  // face never identifies all cells with that face.
  const down=[-1],ids=new Map(),squares=new Set();
  function add(key,d) {
    budget.spend();
    if(ids.has(key))return ids.get(key);
    budget.size(down.length+1);
    const n=down.push(d)-1;
    ids.set(key,n);
    return n;
  }
  function face(x,n=1) {
    budget.spend(n);
    for(let i=0;i<n;i++){
      need(down[x]>=0,'未给出 a 的两面相等，不能继续取共同面');
      x=down[x];
    }
    return x;
  }
  function lift(x,n=1) {
    while(n-- > 0)x=add('I/'+x,x);
    return x;
  }
  function prod(y,k,x) {
    budget.spend();
    if(k===1 && y===x && squares.has(x))return x;
    const key='M/'+y+'/'+k+'/'+x;
    if(ids.has(key))return ids.get(key);
    const sx=face(x),sy=face(y);
    let d;
    if(k===1) {
      need(sx===sy,'第一轴的接缝未得到证明');
      d=sx;
    } else d=prod(sy,k-1,sx);
    return add(key,d);
  }
  const marks=q.marks??[1];
  for(const n of marks)squares.add(lift(0,n));
  let z=lift(0,q.L??1);
  if(q.marks)for(let i=q.L+1;i<=q.h;i++)z=add('z/'+i,z);
  return {face,lift,prod,z};
}
function termsOf(raw,q,K,budget) {
  list(raw);budget.size(raw.length);
  const values=[],used=new Set(),keys=new Set();
  function read(i) {
    need(uint(i)<values.length,'项的引用越界或存在循环');
    used.add(i);
    return values[i];
  }
  for(let i=0;i<raw.length;i++) {
    const t=list(raw[i]);
    budget.spend();
    let v;
    if(i===0) {
      need(equal(t,['a']),'首项须为 a');
      v=0;
    } else if(q.marks && i===1) {
      need(equal(t,['z']),'次项须为已声明的 z');
      v=K.z;
    } else if(t[0]==='M') {
      list(t,4);budget.axis(uint(t[2],1));
      v=K.prod(read(t[1]),t[2],read(t[3]));
    } else {
      list(t,3);budget.axis(uint(t[2],1));
      need(t[0]==='s' || t[0]==='I','出现新的假设或未声明的操作');
      v=(t[0]==='s' ? K.face:K.lift)(read(t[1]),t[2]);
    }
    const key=t.join('/');
    need(!keys.has(key),'项重复定义');
    keys.add(key);values.push(v);
  }
  need(q.marks || equal(raw[1],['I',0,1]),'起点不是 Ia');
  return {read,raw:i=>raw[i],finish:()=>need(used.size===raw.length,'有游离项')};
}
function selection(q,c) {
  if(!q.marks)return ()=>({same:true,sides:['L','R'].map(dir=>({dir,r:1,next:[0,0,0,0,0,0]}))});
  const rows=new Map(c.entries.map(e=>[e.state.join('/'),e.row]));
  return (p,h,L)=>{
    const b=q.marks.findLast(r=>r<=L);
    need(b!==undefined,'没有获准的平方层号');
    const row=rows.get([p,b,Math.min(2,h-b)].join('/'));
    need(row!==undefined,'代换后的状态不在选择证书内');
    return q.states[p][row];
  };
}
function checkSide(side,rule,main,h,L,K,terms,budget) {
  fields(side,['dir','candidate','k','u','v','slots']);
  const {r,dir}=rule, k=h+1-r;
  budget.axis(k);
  need(r<=L && k===side.k && side.dir===dir && main===side.candidate,'传入的层号、候选或侧别有误');
  const z=terms.read(main), u=terms.read(side.u),v=terms.read(side.v);
  need(K.face(z,k-1)===K.lift(0,r) && K.face(z,k)===K.lift(0,r-1),'未给出此轴的反向边界');
  need(equal(terms.raw(side.u),['M',main,k,main]) && equal(terms.raw(side.v),['I',0,h])
    && u===K.prod(z,k,z) && v===K.lift(K.face(z,k),k),'两端不是主胞自复合及相应提升');
  need(K.face(u,k-1)===K.face(v,k-1) && K.face(u,k)===K.face(v,k),'最深处的等式不成立');
  const slots=list(side.slots,2*k-1);
  const values=slots.map((slot,i)=>{
    fields(slot,['cell','h','L','state']);
    const cell=terms.read(slot.cell), j=Math.ceil(i/2), nextH=h+1-j;
    const target=i>0 && i%2===0;
    const where=i===0?(k===1?0:1):(j===k-1?4:2)+Number(target);
    const nextL=k===1 || (target && j===k-1)?nextH:r;
    need(slot.state===rule.next[where] && slot.h===nextH && slot.L===nextL,'调用的状态、层号或下界错误');
    need(K.face(cell,nextH-nextL)===K.lift(0,nextL),'协调胞不满足所需的递归前提');
    return cell;
  });
  // Recover the submitted spelling backwards. This binds all uses of a
  // shared position and disallows swapping parallel or provably equal terms.
  for(let j=1;j<k;j++)for(const minus of [true,false]) {
    let cursor=slots[2*j-Number(minus)].cell;
    for(let i=2;i<=k-j;i++) {
      budget.spend();
      const t=terms.raw(cursor);
      need(t[0]==='M' && t[2]===i,'面位置缺少修正');
      const index=2*(i+j-1)-Number(!minus);
      need(equal(terms.raw(t[minus?1:3]),['I',slots[index].cell,i-1]),'重复使用的面位置不一致');
      cursor=t[minus?3:1];
    }
    const start=minus?side.u:side.v;
    need(j===1 ? cursor===start : equal(terms.raw(cursor),['s',start,j-1]),'子筒起点被修改');
  }
  const top=terms.raw(slots[0].cell);
  need(top[0]==='I' && top[2]===1 &&
    (k===1? top[1]===side.v:equal(terms.raw(top[1]),['M',slots[2].cell,1,slots[1].cell])),
    '顶胞须由本层的公共端点提升而来');
  // Compute the actual two repairs independently, including axis 1.
  for(let j=k-1;j>=0;j--) {
    let a=K.face(u,j),b=K.face(v,j);
    for(let i=k-1-j;i>0;i--) {
      const p=2*(j+i), plus=values[p],minus=values[p-1];
      a=K.prod(K.lift(plus,i-1),i,a);
      b=K.prod(b,i,K.lift(minus,i-1));
    }
    for(let x=Math.max(0,2*j-1);x<=2*j;x++) {
      const d=K.face(values[x]);
      need(d===a && d===b,'修正端点与协调胞的两面不合');
    }
    if(!j)need(values[0]===K.lift(a),'顶位置不是共同端点的提升');
  }
}

export function verifyLiftPath(question,proof,address,instance,options={}) {
  const checked=checkSelection(question,proof,options);
  if(!checked.ok)return checked;
  return run(options,[checked.certificate,address,instance],(budget,rule,path,c)=>{
    need(checked.status==='proved','删除证书不能展开成见证');
    const q=rule.question;
    fields(c,['format','rule','address','terms','heads']);
    need(c.format===LIFT_PATH && equal(c.rule,rule) && equal(c.address,path),'证明或所求地址错配');
    addressData(path,budget);
    list(c.heads,path.length+1);
    const K=kernel(q,budget),terms=termsOf(c.terms,q,K,budget),choose=selection(q,rule);
    let h=q.h??1,L=q.L??1,state=0,main=1;
    for(let d=0;d<=path.length;d++) {
      const a=fields(c.heads[d],['h','L','state','main','same','sides']);
      const row=choose(state,h,L);
      need(a.h===h && a.L===L && a.state===state && a.main===main && a.same===row.same,'未使用父位置传入的整份记录');
      need(K.face(terms.read(main),h-L)===K.lift(0,L),'主胞不满足参数前提');
      list(a.sides,row.sides.length);
      row.sides.forEach((s,i)=>checkSide(a.sides[i],s,main,h,L,K,terms,budget));
      if(d===path.length)break;
      const {dir,slot}=path[d],child=a.sides.find(s=>s.dir===dir)?.slots[slot];
      need(child,'地址所指的侧别或位置不存在');
      ({h,L,state,cell:main}=child);
    }
    terms.finish();
    return accepted(c,{head:c.heads.at(-1),termCount:c.terms.length});
  });
}
