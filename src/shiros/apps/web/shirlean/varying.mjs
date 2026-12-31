// ShirMath SM92. Partition a fixed, level-compatible program into all
// attainable orders of its finitely many heights. The same deterministic
// traversal runs on check and replay. No supplied list of cases is trusted.
import {Issue,limit,LIMITS} from './core.mjs';

const bad=(message,at)=>{throw new Issue('family',message,at)};
const plus=(a,b,sign=1)=>a.map((v,i)=>v+sign*b[i]);
const sub=(a,b)=>plus(a,b,-1);
const same=(a,b)=>a.every((v,i)=>v===b[i]);
const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
const cap=Object.freeze({axes:6, marks:48, rows:100, states:16000, branches:96, expanded:6000});
const key=v=>v.join(',');
const sign=t=>t<0?-1:t===0?0:1;
const location=(p,by,dir=1)=>({name:p.name,z:plus(p.z,by,dir)});
function linearText(v,axes) {
  const parts=[];
  for (let i=1;i<=axes.length+1;i++){
    const j=i%(axes.length+1),a=v[j];
    if (!a)continue;
    const m=Math.abs(a);
    parts.push((a<0?'-':parts.length?'+':'')+(j===0?String(m):(m===1?'':m+'*')+axes[j-1]));
  }
  return parts.join('')||'0';
}
function formula(a,b,axes) {
  // Prefer k < r over -r < -k, and cancel common summands.
  const d=sub(a,b),left=d.map(n=>Math.max(0,n)),right=d.map(n=>Math.max(0,-n));
  return [linearText(left,axes),linearText(right,axes)];
}
function trace(state) {
  let a=Array(state.width).fill(0n);
  for (let s=state;s.prev;s=s.prev) {
    a=a.map((n,j)=>n*2n+BigInt((s.bits>>j)&1));
  }
  return a.map(n=>String(n+1n));
}

// Evaluate every affine difference on n=1+x. After t columns the stored
// pair is floor(F/2^t) and a bit indicating a nonzero remainder. Arithmetic
// is signed. The zero-length input represents all parameters equal to 1.
function reachable(rows,axes,budget,at) {
  const choices=1<<axes.length;
  const initial=rows.map(a=>2*a.reduce((x,y)=>x+y,0));
  const weights=Array.from({length:choices},(_,bits)=>
    rows.map(a=>a.slice(1).reduce((n,v,j)=>n+v*((bits>>j)&1),0)));
  const start={code:initial,prev:null,width:axes.length};
  const queue=[start],states=new Set([key(initial)]),regions=new Map();
  for(let i=0;i<queue.length;i++){
    const cur=queue[i];
    const signs=cur.code.map(s=>sign(s));
    const k=key(signs);
    if(!regions.has(k)) {
      if(regions.size>=cap.branches)limit('可达次序超过 '+cap.branches+' 种，请把问题分段或用 along 指定一条标尺',at);
      regions.set(k,{signs,example:trace(cur)});
    }
    if(!rows.length)continue;
    for(let bits=0;bits<choices;bits++){
      budget.spend(1+rows.length);
      const code=cur.code.map((s,j)=>{
        const q=Math.floor(s/2),u=q+weights[bits][j],v=Math.floor(u/2);
        return 2*v+Number(s!==2*q || u!==2*v);
      });
      const id=key(code);
      if(states.has(id))continue;
      if(states.size>=cap.states)limit('整数进位机超过 '+cap.states+' 个状态',at);
      states.add(id);
      queue.push({code,bits,prev:cur,width:axes.length});
    }
  }
  return {regions:[...regions.values()],states:states.size};
}

class Layout {
  constructor(start,budget) {
    this.start=start;
    this.axes=start.ruler;
    this.budget=budget;
    if (!this.axes.length || this.axes.some(x=>typeof x!=='string') ||
        new Set(this.axes).size!==this.axes.length)bad('varying 需要一组互不重复的正整数参数',start);
    if(this.axes.length>cap.axes)limit('独立参数超过 '+cap.axes+' 个，可用 along 指定标尺',start);
    this.zero=Array(this.axes.length+1).fill(0);
    this.roots=new Map();
    this.edges=new Map();
    this.sites=[];
    this.spans=new Map();
    for(const name of start.params) {
      if (this.axes.includes(name)||this.roots.has(name))bad('重复参数「'+name+'」',start);
      const v={name,z:this.zero};
      this.roots.set(name,v);this.sites.push(v);this.edges.set(name,[]);
    }
  }
  vector(length) {
    const v=this.zero.slice();
    if (typeof length==='number')v[0]=length;
    else for(const step of length.parts) {
      if(step===1)v[0]++;
      else {
        const i=this.axes.indexOf(step);
        if(i<0)bad('未声明的长度参数',this.start);
        v[i+1]++;
      }
    }
    return v;
  }
  link(a,b,at) {
    this.edges.get(a.name).push({to:b.name,shift:sub(a.z,b.z),at});
    this.edges.get(b.name).push({to:a.name,shift:sub(b.z,a.z),at});
  }
  move(node,base,length,dir) {
    const value=location(base,this.vector(length),dir);
    this.sites.push(value);
    this.spans.set(node,dir>0?[base,value]:[value,base]);
    return value;
  }
  term(t) {
    this.budget.spend();
    if(t.kind==='name') {
      if(!this.roots.has(t.name))bad('尚未声明「'+t.name+'」',t.at);
      return this.roots.get(t.name);
    }
    if(t.kind==='M'){
      const y=this.term(t.y),x=this.term(t.x);
      this.link(y,x,t.at);
      this.move(t,y,t.k,-1);
      return y;
    }
    if(['I','s','t'].includes(t.kind))return this.move(t,this.term(t.arg),t.count,t.kind==='I'?1:-1);
    bad('varying 内请直接写取面、提升与复合',t.at);
  }
  read(s) {
    switch (s.kind) {
      case 'end':return;
      case 'let': {
        if(this.axes.includes(s.name)||this.roots.has(s.name))bad('重复名称「'+s.name+'」',s);
        this.roots.set(s.name,this.term(s.a));return;
      }
      case 'check': this.term(s.a);return;
      case 'classifyArrow': case 'noArrow': case 'classify': case 'assume': case 'separate': case 'compare':
        this.link(this.term(s.a),this.term(s.b),s);return;
      case 'show': case 'prove': {
        const g=s.goal,a=this.term(g.a);
        if (s.proof)bad('通式内请把中间判断分行写成 prove',s);
        if (g.op==='formed')return;
        if(!['equal','parallel','reverse','hasArrow'].includes(g.op))
          bad('通式中请把边界分写成 source 与 target 的等式',s);
        this.link(a,this.term(g.b),s);
        if(g.op==='parallel'||g.op==='reverse') this.move(g,a,g.k??1,-1);
        return;
      }
      default: bad('varying 只接受 assume、已有项的 let、check、prove、compare、separate 和末句 show 或 classify',s);
    }
  }
  solve() {
    const relative=new Map();
    for(const root of this.start.params){
      if(relative.has(root))continue;
      const queue=[root];
      relative.set(root,this.zero);
      for(const a of queue)for(const edge of this.edges.get(a)) {
        this.budget.spend();
        const n=plus(relative.get(a),edge.shift);
        if(!relative.has(edge.to)){relative.set(edge.to,n);queue.push(edge.to)}
        else if(!same(relative.get(edge.to),n))
          bad('不能对所有正整数同时标层。需要 '+linearText(sub(n,relative.get(edge.to)),this.axes)+'=0，请先消去相依参数',edge.at);
      }
    }
    const points=[],ids=new Map(),addresses=new Map();
    for(const site of this.sites) {
      const z=plus(relative.get(site.name),site.z),k=key(z);
      if(!ids.has(k)){ids.set(k,points.length);points.push(z)}
      addresses.set(site,ids.get(k));
    }
    if(!points.length)bad('varying 至少需要一个箭胞参数',this.start);
    if(points.length>cap.marks)limit('相对高度超过 '+cap.marks+' 处，请把通式分段',this.start);
    const rows=[],pairs=[],first=new Map();
    for(let i=0;i<points.length;i++)for(let j=0;j<i;j++){
      this.budget.spend(this.axes.length+1);
      const v=sub(points[i],points[j]);
      // A positive combination of positive parameters has a fixed sign.
      if(v.every(x=>x>=0)||v.every(x=>x<=0))continue;
      const flip=v.find(x=>x!==0)<0;
      const normalized=flip?v.map(x=>-x):v;
      if(first.has(key(normalized)))continue;
      first.set(key(normalized),rows.length);
      pairs.push(flip?[j,i]:[i,j]);
      rows.push(normalized);
    }
    if(rows.length>cap.rows)limit('须比较的不同高度差超过 '+cap.rows+' 个',this.start);
    const {regions,states}=reachable(rows,this.axes,this.budget,this.start);
    const branches=regions.map(({signs,example},index)=>{
      const values=points.map(v=>v.reduce((n,a,i)=>n+BigInt(a)*(i===0?1n:BigInt(example[i-1])),0n));
      const sorted=[...new Set(values)].sort((a,b)=>a<b?-1:a>b?1:0);
      const ranks=values.map(x=>sorted.indexOf(x));
      const cases=pairs.map(([i,j],t)=>{
        const s=sign(ranks[i]-ranks[j]);
        if(s!==signs[t])bad('代表值与进位机的符号不一致',this.start);
        const [a,b]=formula(points[i],points[j],this.axes);
        return a+(s===0?' = ':s<0?' < ':' > ')+b;
      });
      const names=Array.from({length:Math.max(1,sorted.length-1)},(_,i)=>'#'+(i+1));
      const path=node=>{
        const [a,b]=this.spans.get(node);
        const lo=ranks[addresses.get(a)],hi=ranks[addresses.get(b)];
        if(!Number.isInteger(lo)||!Number.isInteger(hi)||hi<lo)bad('跨度端点损坏',this.start);
        return hi===lo?0:{parts:names.slice(lo,hi)};
      };
      const meta={index:index+1,total:regions.length,states,
        example:this.axes.map((a,i)=>[a,example[i]]),conditions:cases};
      return {names,ranks,path,meta};
    });
    return {axes:this.axes,points,branches};
  }
}

function lower(s,path) {
  const term=t=>{
    if(t.kind==='name')return t;
    if(t.kind==='M')return {...t,k:path(t),x:term(t.x),y:term(t.y)};
    return {...t,arg:term(t.arg),count:path(t)};
  };
  if(s.goal) {
    const g=s.goal;
    return {...s,original:s,goal:{...g,a:term(g.a),b:g.b&&term(g.b),
      k:g.op==='reverse'||g.op==='parallel'?path(g):g.k}};
  }
  return {...s,original:s,a:s.a&&term(s.a),b:s.b&&term(s.b)};
}

export function* programs(lines,budget) {
  let generated=0;
  for(const start of lines) {
    if(!start.varying){yield start;continue}
    const layout=new Layout(start,budget),rows=[];
    // Do not break out of a nested for-of over this generator: that would
    // close it and discard the remainder of the source after the block.
    while (true) {
      const {value:s,done}=lines.next();
      if (done) bad('通式尚未结束',start);
      layout.read(s);rows.push(s);
      if(s.kind==='end')break;
    }
    const group=layout.solve();
    generated+=group.branches.length*(rows.length+1);
    if(generated>cap.expanded)limit('分情况后的行数超过 '+cap.expanded,start);
    const family={start,group,sections:[]};
    for(const branch of group.branches) {
      yield {...start,original:start,ruler:branch.names,branch:branch.meta,family};
      for(const s of rows)yield lower(s,branch.path);
    }
  }
}

// Every concrete application selects its actual order, then supplies the
// distances between consecutive distinct marks to the ordinary ruler.
export function select(family,args,at) {
  const {axes,points,branches}=family.group;
  const numbers=new Map(),terms=[];
  for(const [n,x] of args) {
    if(!axes.includes(n)){terms.push([n,x]);continue}
    if(numbers.has(n))bad('同一个参数「'+n+'」重复给值',at);
    if(x.kind!=='length'||!Number.isSafeInteger(x.value)||x.value<1||x.value>LIMITS.axis)
      bad('参数「'+n+'」须给出正整数',x.at||at);
    numbers.set(n,x.value);
  }
  for(const a of axes)if(!numbers.has(a))bad('缺少正整数参数「'+a+'」',at);
  const params=[1,...axes.map(a=>numbers.get(a))];
  const values=points.map(v=>dot(v,params));
  if(!values.every(Number.isSafeInteger))limit('所求层号太大',at);
  const sorted=[...new Set(values)].sort((a,b)=>a-b);
  const ranks=values.map(v=>sorted.indexOf(v));
  const index=branches.findIndex(b=>same(b.ranks,ranks));
  if(index<0||!family.sections[index])bad('代入处没有相应的已验次序',at);
  for (const [i,n] of branches[index].names.entries())
    terms.push([n,{kind:'length',at,value:sorted.length===1?1:sorted[i+1]-sorted[i]}]);
  return {thm:family.sections[index],args:terms,meta:branches[index].meta};
}

export function caseText(info) {
  return '第 '+info.index+'/'+info.total+' 类　'+(info.conditions.join('，')||'全部正整数')+
    '　例 '+info.example.map(p=>p.join('=')).join('，');
}
