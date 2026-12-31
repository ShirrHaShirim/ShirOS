// SM48. A finite derivation on RAW trees. Verification below does not
// call axisTable, a valuation, a normalization routine or a path search.
import {axisStep} from './axis-rules.mjs';
import {rawJoinSteps} from './axis-laws.mjs';

const fmt='shirmath/raw/1';
const local=['push','swap','assoc','back','square','shift','unshift'];
const captions={same:'本树',flip:'反向',lift:'提升',pair:'两支一起接合',chain:'续写'};
const text=JSON.stringify;
const eq=(a,b)=>a===b||text(a)===text(b);
const I=x=>['I',x];
function problem(code,message){
  throw Object.assign(new (code==='limit'?RangeError:Error)(message),{code});
}
function need(t,m='比较记录不合规则。',code='proof'){if(!t)problem(code,m)}
function snapshot(value,max=512*1024){
  let json;
  try{json=text(value)}catch{problem('proof','请给出有限的 JSON 记录。')}
  need(json,'记录为空。');
  need(json.length<=max,'原树比较记录过大。','limit');
  return JSON.parse(json);
}
function modeCheck(mode){need(mode==='M'||mode==='N','请选 M 或 N。','mode')}
function face(x){
  if(x==='z')problem('faces','取面超过原树高度。');
  return x[0]==='I'?x[1]:x[0]===1?face(x[1]):[x[0]-1,face(x[1]),face(x[2])];
}
function down(x,n){while(n--)x=face(x);return x}

// Check every join by comparing literal projections. Memoize only checked
// immutable subtrees of this run. Counts are for the expanded tree.
function rawReader(){
  const cache=new WeakMap();
  const base={h:0,size:1,leaves:1};
  function raw(x,depth=0){
    if(x==='z')return base;
    need(depth<=255,'树深超过限额。','limit');
    need(Array.isArray(x),'原树的节点应是 z、提升或两个输入的接合。','shape');
    if(cache.has(x))return cache.get(x);
    const k=x[0];
    need(k==='I'?x.length===2:x.length===3&&Number.isSafeInteger(k)&&k>=1,'轴号或节点长度不合。','shape');
    const a=raw(x[1],depth+1);
    let r;
    if(k==='I')r={h:a.h+1,size:1+a.size,leaves:a.leaves};
    else{
      const b=raw(x[2],depth+1);
      need(a.h===b.h&&k<=a.h,'接合两支须同高，轴号也不能超过该高度。','faces');
      need(eq(down(x[1],k),down(x[2],k)),'第 '+k+' 重面逐字不同，此接合在原表中未形成。','faces');
      r={h:a.h,size:1+a.size+b.size,leaves:a.leaves+b.leaves};
    }
    need(r.h<=12&&r.leaves<=64&&r.size<=255,'原树比较至多十二层、六十四叶、二百五十五个节点。','limit');
    cache.set(x,r);return r;
  }
  return raw;
}

function ledger(mode){
  modeCheck(mode);
  const rows=[],raw=rawReader();
  function enter(op){
    need(rows.length<4096,'比较行数已达上限。','limit');
    need(Array.isArray(op)&&op.length>=2&&op.length<=4);
    const [tag,a,b,c]=op;
    need(typeof tag==='string');
    const refs=[];
    function ref(j){
      need(Number.isSafeInteger(j)&&j>=0&&j<rows.length,'只能引用已经写出的比较。');
      refs.push(j);return rows[j];
    }
    let left,right,title=captions[tag];
    if(local.includes(tag)){
      need(op.length===2);
      raw(a);
      const move=axisStep(a,['',tag],mode);
      left=a;right=move.after;title=move.title;
    }else if(tag==='same'){
      need(op.length===2);
      left=right=a;
    }else if(tag==='flip'||tag==='lift'){
      need(op.length===2);
      const p=ref(a);
      if(tag==='flip'){left=p.right;right=p.left}
      else{left=I(p.left);right=I(p.right)}
    }else if(tag==='chain'){
      need(op.length===3);
      const p=ref(a),q=ref(b);
      need(eq(p.right,q.left),'两份比较的公共树逐字不同。');
      left=p.left;right=q.right;
    }else if(tag==='pair'){
      need(op.length===4&&Number.isSafeInteger(a)&&a>0);
      const p=ref(b),q=ref(c);
      left=[a,p.left,q.left];right=[a,p.right,q.right];
    }else problem('proof','未许可的原树比较。');
    const h=raw(left).h;
    need(h===raw(right).h,'比较的两棵树须同高。','faces');
    let rho=0,u=left,v=right;
    while(!eq(u,v)){u=face(u);v=face(v);rho++}
    const row={id:rows.length,op,refs,left,right,title,height:h,rho,order:Math.max(1,rho)};
    rows.push(row);return row;
  }
  return {rows,raw,enter};
}

// Each node points ONLY to older nodes. The final node must be the exact
// problem, and rows unrelated to it are rejected.
export function verifyPasting(left,right,mode,certificate){
  const c=snapshot(certificate);
  need(c&&typeof c==='object'&&Object.keys(c).sort().join(',')==='format,input,mode,nodes');
  need(c.format===fmt&&c.mode===mode&&eq(c.input,snapshot([left,right],65536)),'原树或许可的比较不同。');
  need(Array.isArray(c.nodes)&&c.nodes.length>0,'比较行数不合。');
  need(c.nodes.length<=4096,'比较行数已达上限。','limit');
  const {rows,raw,enter}=ledger(mode);
  raw(c.input[0]);raw(c.input[1]);
  for(const op of c.nodes)enter(op);
  const last=rows.at(-1);
  need(eq(c.input,[last.left,last.right]),'末行不是所给原树。');
  const used=new Set([last.id]);
  for(let i=last.id;i>=0;i--){
    need(used.has(i),'有一份比较未交给末行。');
    for(const j of rows[i].refs)used.add(j);
  }
  const initial=rows.reduce((n,r)=>n+r.order,0);
  return {rows,initial,certificate:c,mode,root:last.id};
}

function trim(rows,root){
  const indices=new Set([root.id]),out=[],index=new Map();
  for(let j=root.id;j>=0;j--)if(indices.has(j))for(const a of rows[j].refs)indices.add(a);
  for(let j=0;j<=root.id;j++)if(indices.has(j)){
    const r=rows[j];index.set(j,out.length);
    out.push([...r.op.slice(0,r.op.length-r.refs.length),...r.refs.map(a=>index.get(a))]);
  }
  return out;
}

// Plan by two-sided structural induction. Crucially, normalization of a
// child is NOT run inside an incompletely transported parent.
export function planPasting(left,right,mode='M'){
  [left,right]=snapshot([left,right],65536);
  const {rows,enter,raw}=ledger(mode);
  need(raw(left).h===raw(right).h,'两端须是同高的原树。','depth');
  const index=new Map(),forms=new Map();
  function put(op){
    const key=text(op);
    if(!index.has(key))index.set(key,enter(op));
    return index.get(key);
  }
  function self(t){return put(['same',t])}
  function flip(p){return eq(p.left,p.right)?self(p.left):put(['flip',p.id])}
  function join(p,q){
    need(eq(p.right,q.left),'续写起点有误。');
    if(eq(p.left,p.right))return q;
    if(eq(q.left,q.right))return p;
    return put(['chain',p.id,q.id]);
  }
  function pair(k,p,q){return put(['pair',k,p.id,q.id])}
  function lift(p){return put(['lift',p.id])}
  function context(x,path,law){
    if(!path)return put([law,x]);
    const [k,a,b]=x;
    const tail=path.slice(1);
    if(path[0]==='i')return lift(context(a,tail,law));
    if(path[0]==='l')return pair(k,context(a,tail,law),self(b));
    return pair(k,self(a),context(b,tail,law));
  }
  function raise(t){
    if(t==='z'||t[0]==='I')return self(I(t));
    const [k,a,b]=t;
    return join(put(['push',I(t)]),pair(k+1,raise(a),raise(b)));
  }
  function reduce(t){
    const key=text(t);
    if(forms.has(key))return forms.get(key);
    let p;
    if(t==='z')p=self(t);
    else if(t[0]==='I'){
      const below=reduce(t[1]);
      p=join(lift(below),raise(below.right));
    }else{
      const [k,a,b]=t;
      const l=reduce(a),r=reduce(b);
      p=pair(k,l,r);
      for(const [path,rule] of rawJoinSteps(k,l.right,r.right,mode))
        p=join(p,context(p.right,path,rule));
    }
    if(eq(t,p.right))p=self(t);
    forms.set(key,p);return p;
  }
  // Prefer short direct proofs, including simultaneous congruence when
  // neither of the two one-hole intermediate trees would be legal.
  function direct(a,b){
    if(eq(a,b))return self(a);
    for(const tag of local){
      for(const round of [false,true]){
        const u=round?b:a, v=round?a:b;
        let result;
        try{result=axisStep(u,['',tag],mode).after}catch(e){if(e.code==='certificate')continue;throw e}
        if(!eq(result,v))continue;
        const r=put([tag,u]);return round?flip(r):r;
      }
    }
    if(a!=='z'&&b!=='z'&&a[0]===b[0]){
      const p=direct(a[1],b[1]);
      if(!p)return null;
      if(a[0]==='I')return lift(p);
      const q=direct(a[2],b[2]);
      if(q)return pair(a[0],p,q);
    }
    return null;
  }
  let proof=direct(left,right);
  if(!proof){
    const a=reduce(left),b=reduce(right);
    if(!eq(a.right,b.right))problem('class','分别整理后，两棵原树仍不同。');
    proof=join(a,flip(b));
  }
  return verifyPasting(left,right,mode,{format:fmt,mode,input:[left,right],nodes:trim(rows,proof)});
}

// Canonical serialization of a derivation. The user can keep the JSON
// proof, replay it, and check the exact generated source separately.
// Only the last comparison needs explicit inverse prefixes for display.
export function pastingSource(left,right,mode,certificate,{rungs=0,share=false,compact=false}={}){
  const report=verifyPasting(left,right,mode,certificate);
  need(Number.isSafeInteger(rungs)&&rungs>=0&&rungs<=3,'可指定零至三层逆。','limit');
  need(typeof share==='boolean','是否共用面须给出布尔值。');
  need(typeof compact==='boolean','是否从高阶筒读取低阶筒须给出布尔值。');
  share=share||compact;
  const policy=mode==='M'?'Δ':'Δ+';
  const lines=['// SM48　'+policy+' 的逐筒添名。各行所引的前提交由原树比较记录核对。',
    '// 这里检查各支的实际平行与每只筒的边界。提名依据由随附的原树比较记录逐条核验。',
    '// 末行的每个位置另列 '+rungs+' 层逆。','let z = cell()'];
  const terms=new Map(),plan=[],tubes=[];
  function add(s){
    need(lines.length<999,'原树比较的原稿超过 999 行。逐条比较记录仍可另行回放。','limit');
    lines.push(s);
  }
  const letIn=(name,rhs)=>{add('let '+name+' = '+rhs);return name};
  const op=(f,x,k=1)=>k?f+'('+x+(k===1?'':', '+k)+')':x;
  const s=(x,k)=>op('source',x,k),t=(x,k)=>op('target',x,k),id=(x,k)=>op('identity',x,k);
  const c=(a,b,k=1)=>'compose('+a+', '+b+(k===1?'':', axis='+k)+')';
  function term(x){
    if(x==='z')return 'z';
    const code=x[0]==='I'?id(term(x[1])):c(term(x[1]),term(x[2]),x[0]);
    if(!terms.has(code))terms.set(code,letIn('v'+(terms.size+1),code));
    return terms.get(code);
  }
  function arrow(a,b,role){
    const name='a'+(plan.length+1);
    add('prove parallel('+a+', '+b+')');
    plan.push({name,a,b,role,line:lines.length+1});
    return letIn(name,'arrow('+a+', '+b+')');
  }
  function submit(A,B,slots,n){
    add('cylinder('+A+', '+B+', ['+slots.join(', ')+'], axis='+n+')');
  }
  let roots=[];
  const faces=new Map();
  const coverage=pastingFaces(report);
  const byOwner=new Map();
  if(compact){
    add('// 高阶筒已包含的低阶比较按相应的重面交还。原树比较记录另给引用顺序。');
    for(const r of coverage.read){
      if(!byOwner.has(r.owner))byOwner.set(r.owner,[]);
      byOwner.get(r.owner).push(r);
    }
  }
  for(const node of report.rows){
    if(compact&&!byOwner.has(node.id))continue;
    const {order:n,refs}=node,num=node.id+1;
    add('');
    add('// 第 '+num+' 份　'+node.title+(refs.length===2&&refs[0]===refs[1]?'，两支同引第 '+(refs[0]+1)+' 份':refs.length?'，引用 '+refs.map(i=>i+1).join('、'):'')+'。');
    if(compact){
      const rest=byOwner.get(node.id).filter(x=>x.id!==node.id);
      if(rest.length)add('// '+rest.map(x=>'第 '+(x.id+1)+' 份取本筒的第 '+x.depth+' 重面').join('，')+'。');
    }
    const A=term(node.left),B=term(node.right);
    add('prove parallel('+A+', '+B+', axis='+n+')');
    const slots=Array(2*n-1);
    let p=A,q=B;
    roots=[];
    for(let j=n-1;j>0;j--){
      const key=text([down(node.left,j),down(node.right,j)]);
      if(!share||!faces.has(key)){
        arrow(s(p,j),s(q,j),'face');
        faces.set(key,plan.at(-1));
      }
      const binding=faces.get(key),u=binding.name;
      slots[2*j-1]=slots[2*j]=u;
      roots.push(binding);
      p=letIn('p'+num+'x'+j,c(id(u,j-1),p,j));
      q=letIn('q'+num+'x'+j,c(q,id(u,j-1),j));
    }
    const key=text([node.left,node.right]);
    if(!share||!faces.has(key)){
      arrow(p,q,'top');
      faces.set(key,plan.at(-1));
    }
    const top=faces.get(key);
    slots[0]=top.name;roots.push(top);
    submit(A,B,slots,n);
    tubes.push({id:node.id,A,B,slots,order:n,line:lines.length});
  }
  const written=plan.length;
  need(share?written===coverage.cost:written===report.initial);
  if(compact){
    const last=report.rows.at(-1);
    roots=Array.from({length:last.order},(_,i)=>{
      const j=last.order-1-i;
      return faces.get(text([down(last.left,j),down(last.right,j)]));
    });
    need(roots.every(Boolean));
  }
  function head({name:x,a,b},depth){
    if(!depth)return;
    add('// '+x+' 的反向候选与收缩。');
    const y=arrow(b,a,'candidate');
    add('prove reverse('+x+', '+y+')');
    const L=arrow(c(y,x),id(a),'left'),l=plan.at(-1);
    const R=arrow(c(x,y),id(b),'right'),r=plan.at(-1);
    submit(l.a,l.b,[L],1);submit(r.a,r.b,[R],1);
    head(l,depth-1);head(r,depth-1);
  }
  roots.forEach(a=>head(a,rungs));
  const source=lines.join('\n')+'\n';
  need(source.length<=65536&&source.replace(/^\/\/.*$/gm,'').match(/\w+|==|\S/g).length<=12000,
    '比较生成的原稿已超过内核单次收件上限。逐条比较记录仍可另行回放。','limit');
  return {...report,share,compact,coverage,written,plan,tubes,count:plan.length,kind:mode,rungs,source};
}

export function replayPastingSource(left,right,mode,certificate,source,options){
  const doc=pastingSource(left,right,mode,certificate,options);
  need(doc.source===source,'原稿与逐筒添名的比较记录不符。');
  return doc;
}

// SM48.24–26. Slots at depth j are tagged by the two uncorrected
// j-faces and the remaining order. For the least positive order,
// the latter is determined by the former. Count tags once per run.
function pastingFaces(report){
  const largerFirst=report.rows.slice().sort((x,y)=>y.order-x.order||y.id-x.id);
  const seen=new Map(),read=[];
  let cost=0;
  for(const r of largerFirst){
    const key=text([r.left,r.right]);
    if(!seen.has(key)){
      let u=r.left,v=r.right;
      for(let j=0;j<r.order;j++){
        const label=text([u,v]);
        if(!seen.has(label)){
          seen.set(label,{owner:r.id,depth:j,order:r.order-j});cost++;
        }
        if(j+1<r.order){u=face(u);v=face(v)}
      }
    }
    const tag=seen.get(key);
    need(tag.order===r.order,'相同两端所用的剩余阶数不同。');
    read.push({id:r.id,...tag});
  }
  read.sort((a,b)=>a.id-b.id);
  return {cost,read,top:read.filter(t=>t.owner===t.id).length};
}
