// SM53.11–14, SM56.  All trees are in travel order. A node [x,y]
// contributes compose(y,x). Original positions are distinct even when
// two of their letter names agree. No call here runs the ShirLean kernel.
export const SQUARE_LIMITS = Object.freeze({letters:25,steps:256,axis:4,fourth:12,moves:4096,pages:256});

function sqProblem(code,message) {
  throw Object.assign(new (code==='limit'?RangeError:Error)(message),{code});
}
function sqNeed(t,message,code='input') {if(!t) sqProblem(code,message)}
function sqSafe(x) {return Number.isSafeInteger(x)&&x>=0}
function sqSame(a,b) {return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>x===b[i])}
function sqVector(a,n,what) {
  sqNeed(Array.isArray(a)&&a.length===n,what+'的长度应为 '+n+'。');
  const copy=[];
  for(let i=0;i<n;i++) {
    const x=a[i];
    sqNeed(Object.hasOwn(a,i)&&sqSafe(x),what+'须由非负安全整数给出。');
    copy.push(x);
  }
  return copy;
}
function sqTarget(raw,n) {
  const t=sqVector(raw,n,'目标格号');
  sqNeed(t.every(x=>x<n)&&new Set(t).size===n,'目标须恰好用每个原格一次。','target');
  return t;
}

// Recompute every seam against the endpoints of the original occurrences.
// At a move, positions and endpoints are taken in the CURRENT word.
function sqPath(vertices,labels,steps,requested) {
  sqNeed(Array.isArray(labels)&&labels.length>0,'请给出非空的字母号列。');
  const n=labels.length;
  sqNeed(n<=SQUARE_LIMITS.letters,'展开原稿至多支持 '+SQUARE_LIMITS.letters+' 个字母。','limit');
  sqNeed(Array.isArray(steps),'请逐步给出方格。');
  sqNeed(steps.length<=SQUARE_LIMITS.steps,'方格交换步数超过原稿限额。','limit');
  const v=sqVector(vertices,n+1,'端点号列'),f=sqVector(labels,n,'字母号列');
  const names=new Map(),initial=Array.from({length:n},(_,j)=>j);
  for(const j of initial) {
    const ends=[v[j],v[j+1]];
    sqNeed(!names.has(f[j])||sqSame(names.get(f[j]),ends),'同名字母须有相同的源和靶。','labels');
    names.set(f[j],ends);
  }
  function seams(w) {
    let a=v[0];
    for(const j of w) {
      sqNeed(v[j]===a,'相邻字母的端点不合。','seam');
      a=v[j+1];
    }
    sqNeed(a===v[n],'给定行程的终点不合。','seam');
  }
  const word=initial.slice(),blocks=[],trace=[];
  for(let step=0;step<steps.length;step++) {
    const b=steps[step];
    sqNeed(Array.isArray(b)&&b.length===3,'每步须给 [i,j,k]。','certificate');
    const [i,j,k]=b;
    sqNeed([i,j,k].every(sqSafe)&&1<=i&&i<j&&j<k&&k<n,'两段须非空，并保留首格和末格。','certificate');
    const at=v[word[i]];
    sqNeed(at===v[word[j]]&&at===v[word[k]],'第 '+(step+1)+' 步的两段须在同一端点往返。','seam');
    const x=word.slice(i,j),y=word.slice(j,k),before=word.slice();
    word.splice(i,k-i,...y,...x);
    seams(word);
    blocks.push([i,j,k]);
    trace.push({step,before,after:word.slice(),blocks:[i,j,k],at});
  }
  const target=requested===undefined?word.slice():sqTarget(requested,n);
  seams(target);
  sqNeed(word.every((x,i)=>f[x]===f[target[i]]),'终局各格的字母与目标不合。','target');
  return {vertices:v,labels:f,initial,final:word,target,blocks,trace};
}

// Between the cuts of successive squares carry a left comb before the
// cut and a right comb after it. Shifting the cut is one root rotation.
// Split off each middle block, swap, and restore the two combs. Only
// associators and the displayed four-part squares occur in this path.
function sqMoves(problem) {
  const {initial,trace,final}=problem,moves=[];
  function comb(w) {return w.reduceRight((y,x)=>[x,y])}
  let root=comb(initial),cut=1;
  function below(path) {let t=root; for(const p of path) t=t[p]; return t}
  function change(path,replacement,kind,step) {
    function replace(t,i) {
      if(i===path.length) return replacement;
      const r=t.slice(),branch=Number(path[i]);
      r[branch]=replace(t[branch],i+1);
      return r;
    }
    sqNeed(moves.length<SQUARE_LIMITS.moves,'展开的结合与方格步数超过限额。','limit');
    const before=root;
    root=replace(root,0);
    moves.push({kind,step,path,before,after:root});
  }
  function rotate(path,right,step) {
    const [x,y]=below(path);
    change(path,right?[x[0],[x[1],y]]:[[x,y[0]],y[1]],'association',step);
  }
  function shift(j,step) {
    while(cut<j) {rotate('',false,step);cut++}
    while(cut>j) {rotate('',true,step);cut--}
  }
  function restore(path,side,step) {
    if(!Array.isArray(below(path))) return;
    while(Array.isArray(below(path)[side])) rotate(path,side===0,step);
    restore(path+(1-side),side,step);
  }
  for(const row of trace) {
    const {step,blocks:[i,j,k]}=row;
    shift(j,step);
    for(let r=1;r<j-i;r++) rotate('0',true,step);
    for(let r=1;r<k-j;r++) rotate('1',false,step);
    const [[a,x],[y,d]]=root;
    change('',[[a,y],[x,d]],'square',step);
    sqNeed(sqSame(root.flat(Infinity),row.after),'方格的实际叶位不合。','route');
    cut=i+(k-j);
    restore('0',1,step);
    restore('1',0,step);
  }
  shift(1,trace.length-1);
  sqNeed(JSON.stringify(root)===JSON.stringify(comb(final)),'末树未恢复行进次序的右梳。','route');
  return {first:comb(initial),moves};
}

// A page is a complete, independently checkable ShirLean source. Its
// primitive arrows (except for the shared alphabet) use a page prefix.
// The two directions are declared separately, without inverse equations.
function sqPage(problem,axis,serial,operations,first) {
  const {vertices:v,labels:f}=problem;
  const lines=[],plan=[],moves=[],cache=new Map(),widths=new Map(),comparisons=new Map();
  const prefix='p'+serial+'_';
  let tokens=0;
  function emit(line) {
    if(!line.startsWith('#')) tokens+=line.match(/\w+|[^\s\w]/g).length;
    sqNeed(lines.length<970&&tokens<=11600,'本页符号或行数超过原稿限额。','limit');
    return lines.push(line);
  }
  function arrow(name,a,b,role) {
    emit('prove parallel('+a+', '+b+')');
    const line=emit('let '+name+' = arrow('+a+', '+b+')');
    plan.push({page:serial,name,a,b,role,line});
    return name;
  }
  function boundary(h,a,b) {emit('prove boundary('+h+', '+a+', '+b+')')}
  const width=x=>widths.get(x)??x.length;
  function alias(expr,size) {
    if(cache.has(expr)) return cache.get(expr);
    sqNeed(size<=3600,'本页展开后的项过长。','limit');
    const name='v'+(cache.size+1);
    emit('let '+name+' = '+expr);
    cache.set(expr,name); widths.set(name,size);
    return name;
  }
  function join(y,x,k=1) {
    const expr='compose('+y+', '+x+(k===1?'':', axis='+k)+')';
    return alias(expr,expr.length-y.length-x.length+width(y)+width(x));
  }
  function I(x,n=1) {
    if(!n) return x;
    const expr='identity('+x+(n===1?'':', '+n)+')';
    return alias(expr,expr.length-x.length+width(x));
  }
  function read(t,k=1) {
    if(!Array.isArray(t)) return I('f'+f[t],k-1);
    const x=read(t[0],k),y=read(t[1],k);
    return join(y,x,k);
  }
  const last=operations.length?operations.at(-1).after:first;
  emit('# 第 '+serial+' 份。格号从零起，方格前后都保留首格和末格。');
  emit('# 本页原格号从 '+[first].flat(Infinity).join(' ')+' 到 '+[last].flat(Infinity).join(' ')+'。');
  emit('let b = cell()');
  for(const x of new Set(v)) arrow('a'+x,'b','b','vertex');
  const seen=new Set();
  for(let j=0;j<f.length;j++) {
    if(seen.has(f[j])) continue;
    seen.add(f[j]);
    arrow('f'+f[j],'a'+v[j],'a'+v[j+1],'letter');
  }
  const baseCount=plan.length;
  function compare(kind,a,b) {
    const key=kind+' '+a+' '+b;
    if(comparisons.has(key)) return comparisons.get(key);
    const name=prefix+(kind==='square'?'q':'r')+(comparisons.size+1);
    const h=arrow(name,a,b,kind),back=arrow(name+'b',b,a,kind);
    comparisons.set(key,[h,back]);
    comparisons.set(kind+' '+b+' '+a,[back,h]);
    return [h,back];
  }
  const start=read(first),finish=read(last);
  boundary(start,'a'+v[0],'a'+v.at(-1));
  if(start!==finish) boundary(finish,'a'+v[0],'a'+v.at(-1));
  emit('# 第一轴只取结合与列明的四段方格。正反两向分别添名。');
  for(const row of operations) {
    if(row.kind==='square') {
      const [i,j,k]=problem.blocks[row.step];
      emit('# 第 '+(row.step+1)+' 步。交换 ['+i+', '+j+') 与 ['+j+', '+k+')。');
      const at='a'+problem.trace[row.step].at;
      boundary(read(row.before[0][1]),at,at);
      boundary(read(row.before[1][0]),at,at);
    }
    let x=row.before,y=row.after;
    const context=[];
    for(const c of row.path) {
      const i=Number(c);
      context.push({sibling:x[1-i],i});
      x=x[i]; y=y[i];
    }
    const a=read(x),b=read(y);
    const [local,opposite]=compare(row.kind,a,b);
    let forward=local,reverse=opposite;
    for(const {sibling,i} of context.reverse()) {
      const id=I(read(sibling));
      forward=i?join(forward,id,2):join(id,forward,2);
      reverse=i?join(reverse,id,2):join(id,reverse,2);
    }
    const from=read(row.before),to=read(row.after);
    boundary(forward,from,to); boundary(reverse,to,from);
    moves.push({...row,local,opposite,forward,reverse,from,to});
  }
  function chain(lo,hi) {
    if(hi===lo) {const h=I(start);return [h,h]}
    if(hi-lo===1) return [moves[lo].forward,moves[lo].reverse];
    const mid=(lo+hi)>>1,[p,u]=chain(lo,mid),[q,w]=chain(mid,hi);
    return [join(q,p),join(u,w)];
  }
  const [forward,reverse]=chain(0,moves.length);
  const directions={forward:[],reverse:[]};
  function record(list,order,P,Q,top) {
    const slots=[top];
    for(let j=list.length-1;j>=0;j--) slots.push(list[j].top,list[j].top);
    const line=emit('cylinder('+P+', '+Q+', ['+slots.join(', ')+'], axis='+order+')');
    list.push({order,P,Q,slots,top,line});
  }
  function extend(list,n,p,q,tag) {
    let a=p,b=q;
    for(let i=n-1;i>0;i--) {
      const side=I(list[n-i-1].top,i-1);
      a=join(side,a,i);
      b=join(b,side,i);
    }
    const top=arrow(prefix+tag+n,a,b,'extension');
    boundary(top,a,b);
    record(list,n,p,q,top);
  }
  boundary(forward,start,finish); boundary(reverse,finish,start);
  record(directions.forward,1,start,finish,forward);
  record(directions.reverse,1,finish,start,reverse);
  for(let n=2;n<=axis;n++) {
    emit('# 逐叶提升至第 '+n+' 轴。两向各用上一阶已核过的两份面筒。');
    const p=read(first,n),q=read(last,n),prev=directions.forward[n-2];
    boundary(p,prev.P,prev.P);
    if(p!==q) boundary(q,prev.Q,prev.Q);
    emit('prove parallel('+p+', '+q+', axis='+n+')');
    extend(directions.forward,n,p,q,'h');
    extend(directions.reverse,n,q,p,'u');
  }
  const squares=operations.filter(t=>t.kind==='square').length;
  return {serial,source:lines.join('\n')+'\n',first,last,start,finish,moves,squares,
    count:plan.length,baseCount,plan,directions};
}

function sqBuild(problem,axis) {
  sqNeed(sqSafe(axis)&&axis>=1,'轴号须为正整数。');
  sqNeed(axis<=SQUARE_LIMITS.axis,'方格原稿所用轴号超过限额。','limit');
  sqNeed(axis!==4||problem.labels.length<=SQUARE_LIMITS.fourth,'第四阶双向原稿至多支持十二个字母。','limit');
  const {first,moves}=sqMoves(problem),pages=[];
  const n=problem.labels.length;
  // Bound the number of primitive comparisons before attempting a page.
  // The expanded width and actual token count are checked inside sqPage.
  const cap=n<=9?32:Math.max(2,Math.floor([0,330,288,180,120][axis]/n));
  let index=0;
  do {
    sqNeed(pages.length<SQUARE_LIMITS.pages,'独立原稿的页数超过限额。','limit');
    let size=Math.min(moves.length-index,cap);
    for(;;) {
      try {
        const page=sqPage(problem,axis,pages.length+1,moves.slice(index,index+size),moves[index]?.before??first);
        pages.push(page); index+=size;
        break;
      } catch(error) {
        if(error.code!=='limit'||size<=1) throw error;
        size=Math.ceil(size/2);
      }
    }
  } while(index<moves.length);
  const plan=pages.flatMap(page=>page.plan),count=plan.length,baseCount=pages[0].baseCount;
  return {...problem,axis,steps:problem.blocks,source:pages.length===1?pages[0].source:null,
    pages,plan,count,baseCount,repeated:(pages.length-1)*baseCount,
    squares:problem.blocks.length,associations:moves.length-problem.blocks.length};
}

function sqOptions(options) {
  sqNeed(options&&typeof options==='object'&&!Array.isArray(options),'请用对象给出轴号和目标。');
  return options.axis===undefined?1:options.axis;
}
function sqReplay(doc,source) {
  const a=Array.isArray(source)?source:[source];
  sqNeed(a.length===doc.pages.length&&doc.pages.every((p,i)=>p.source===a[i]),'原稿各页与给定行程、方格或添名次序不合。','certificate');
  return doc;
}

// General typed path. vertices has one more entry than labels. Steps
// use triples [i,j,k] for adjacent nonempty loops [i,j), [j,k).
export function pathSquareSource(vertices,labels,steps,options={}) {
  const axis=sqOptions(options);
  return sqBuild(sqPath(vertices,labels,steps,options.target),axis);
}

export function replayPathSquareSource(vertices,labels,steps,source,options={}) {
  return sqReplay(pathSquareSource(vertices,labels,steps,options),source);
}

// Consume a successful pathPasting or gridPasting report. Reconstruct
// the target from the actual occurrences, not the recorded signs.
export function squareSource(report,options={}) {
  const axis=sqOptions(options);
  sqNeed(report&&typeof report==='object','请给出格表的比对记录。');
  if(Array.isArray(report.vertices)&&report.p===undefined&&report.q===undefined) {
    sqNeed(report.formed!==false,'所给有向路径未形成。','seam');
    sqNeed(report.reachable!==false,'所给有向路径没有交付可达的方格记录。','unreachable');
    sqNeed(Array.isArray(report.target),'请给出目标的原格号排列。','target');
    const path=sqPath(report.vertices,report.labels,report.steps,report.target);
    if(report.targetLabels!==undefined)
      sqNeed(sqSame(path.target.map(i=>path.labels[i]),report.targetLabels),'目标的字母号与原格号不符。','certificate');
    if(report.targetVertices!==undefined)
      sqNeed(sqSame([path.vertices[0],...path.target.map(i=>path.vertices[i+1])],report.targetVertices),'目标的端点与原格号不符。','certificate');
    if(report.final!==undefined) sqNeed(sqSame(path.final,report.final),'终局原格号不符。','certificate');
    return sqBuild(path,axis);
  }
  const {p,q,g,labels,steps}=report;
  sqNeed([p,q,g].every(sqSafe)&&p>=2&&q>=2&&g>=1,'行数、列数及周期有误。');
  const n=p*q;
  sqNeed(n<=SQUARE_LIMITS.letters&&g<=SQUARE_LIMITS.letters,'格表超过方格原稿限额。','limit');
  sqNeed(report.formed!==false,'原表的横读或纵读接缝不成立。','seam');
  sqNeed(report.reachable!==false,'所给格表没有交付可达的方格路径。','unreachable');
  sqNeed(Array.isArray(steps)&&steps.length<=SQUARE_LIMITS.steps,'方格步骤缺失或过多。',Array.isArray(steps)?'limit':'certificate');
  const v=Array.from({length:n+1},(_,i)=>i%g);
  const target=Array.from({length:n},(_,i)=>(i%p)*q+Math.floor(i/p));
  const indices=sqVector(steps,steps.length,'方格起点');
  const blocks=indices.map(i=>[i,i+g,i+2*g]);
  const problem=sqPath(v,labels,blocks,target);
  if(report.target!==undefined) sqNeed(sqSame(target,report.target),'目标与纵读原格号不合。','certificate');
  if(report.final!==undefined) sqNeed(sqSame(problem.final,report.final),'提交的终局与逐步交换所得的原格号不合。','certificate');
  const doc=sqBuild(problem,axis);
  return {...doc,p,q,g,steps:indices};
}

export function replaySquareSource(report,source,options={}) {
  return sqReplay(squareSource(report,options),source);
}

