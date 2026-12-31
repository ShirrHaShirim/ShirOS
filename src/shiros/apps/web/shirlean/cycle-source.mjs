// SM53.11–13.  The array [x,y] records travel order.  In ShirLean this
// gives compose(y,x).  Leaf labels index positions, not letter names.
// The two directions of SM53.12 are available separately, on demand.
export const CYCLE_LIMITS = Object.freeze({g:24,m:16,k:6,lines:999,tokens:12000,width:3800,work:3000});

function cycleError(code,message) {
  const E=code==='limit'?RangeError:Error;
  throw Object.assign(new E(message),{code});
}
function cycleNumber(x,key) {
  if(!Number.isSafeInteger(x)||x<1) cycleError('input',key+' 须为正整数。');
  if(x>CYCLE_LIMITS[key]) cycleError('limit',key+' 超出本例上限 '+CYCLE_LIMITS[key]+'。');
}
function cycleShape(shape,m) {
  if(shape==='left'||shape==='right') {
    const left=shape==='left';
    let tree=left?0:m-1;
    for(let j=1;j<m;j++) tree=left?[tree,j]:[m-1-j,tree];
    return tree;
  }
  let next=0,forks=0;
  const bad=()=>cycleError('shape','括号须是二叉数组，按行进顺序逐个写出 0 到 '+(m-1)+'。');
  function read(t) {
    if(!Array.isArray(t)) {
      if(t!==next||next>=m) bad();
      return next++;
    }
    if(t.length!==2||++forks>=m) bad();
    return [read(t[0]),read(t[1])];
  }
  const copy=read(shape);
  if(next!==m) bad();
  return copy;
}

// A route to a comb only rotates at the current root, then descends its
// spine. Join the two routes at their first shared tree. Preserve equal
// outer splits by working inside the corresponding branches independently.
function cycleRoute(left,right) {
  const key=JSON.stringify;
  function first(t) {while(Array.isArray(t)) t=t[0]; return t}
  function turn(t,side) {
    const [a,b]=t;
    return side===0?[a[0],[a[1],b]]:[[a,b[0]],b[1]];
  }
  function replace(t,path,value) {
    if(!path) return value;
    const i=Number(path[0]),r=t.slice();
    r[i]=replace(r[i],path.slice(1),value);
    return r;
  }
  function comb(t,side) {
    let whole=t;
    const steps=[{tree:key(t)}];
    function visit(node,path) {
      if(!Array.isArray(node)) return;
      while(Array.isArray(node[side])) {
        node=turn(node,side);
        whole=replace(whole,path,node);
        steps.push({path,side,tree:key(whole)});
      }
      visit(node[1-side],path+(1-side));
    }
    visit(t,'');
    return steps;
  }
  function join(a,b,side) {
    const x=comb(a,side),y=comb(b,side);
    const positions=new Map(y.map((s,j)=>[s.tree,j]));
    const i=x.findIndex(s=>positions.has(s.tree)),j=positions.get(x[i].tree);
    return x.slice(1,i+1).concat(y.slice(1,j+1).reverse().map(s=>({path:s.path,side:1-side})));
  }
  const path=[];
  function route(a,b,prefix) {
    if(key(a)===key(b)) return;
    if(first(a[1])===first(b[1])) {
      route(a[0],b[0],prefix+'0');
      route(a[1],b[1],prefix+'1');
      return;
    }
    const x=join(a,b,0),y=join(a,b,1);
    for(const s of x.length<=y.length?x:y) path.push({path:prefix+s.path,side:s.side});
  }
  route(left,right,'');
  let before=left;
  const rotations=path.map(({path,side})=>{
    let local=before;
    for(const i of path) local=local[i];
    const after=replace(before,path,turn(local,side));
    const step={before,after,path,direction:side===0?'right':'left'};
    before=after;
    return step;
  });
  if(key(before)!==key(right)) cycleError('route','未到达指定的末树。');
  return rotations;
}

export function cycleSource(g,m,k,options={}) {
  cycleNumber(g,'g'); cycleNumber(m,'m'); cycleNumber(k,'k');
  if(!options||typeof options!=='object'||Array.isArray(options)) cycleError('input','请给出起点和括号选项。');
  const {start=0,left:from='left',right:to='right'}=options;
  if(!Number.isSafeInteger(start)||start<0||start>=g) cycleError('input','起点编号须介于 0 和 '+(g-1)+' 之间。');
  const left=cycleShape(from,m),right=cycleShape(to,m);
  const letters=Array.from({length:m},(_,j)=>(start+j)%g),end=(start+m)%g;
  const rotations=cycleRoute(left,right),plan=[],levels=[],lines=[];
  // A local budget for the repeated face checks and the number of
  // surrounding roots crossed. It is distinct from the kernel's own fuel.
  const work=m*(k+1)**3+18*rotations.reduce((n,r)=>n+r.path.length,0);
  if(work>CYCLE_LIMITS.work) cycleError('limit','字长、阶数与搬入深度的合计超过本例限额。');
  let tokens=0;
  function emit(line) {
    if(!line.startsWith('#')) tokens+=line.match(/\w+|[^\s\w]/g).length;
    if(lines.length>=CYCLE_LIMITS.lines||tokens>CYCLE_LIMITS.tokens) cycleError('limit','原稿超过 ShirLean 的行数或符号数量上限。');
    return lines.push(line);
  }
  function parallel(a,b,n=1) {
    emit('prove parallel('+a+', '+b+(n===1?'':', axis='+n)+')');
  }
  function boundary(name,a,b) {
    emit('prove boundary('+name+', '+a+', '+b+')');
  }
  function arrow(name,a,b,role) {
    parallel(a,b);
    const line=emit('let '+name+' = arrow('+a+', '+b+')');
    plan.push({name,a,b,role,line});
    return name;
  }
  // The kernel expands let bindings. Keep a width bound on those terms
  // as well as counting the actual source tokens and lines.
  const defs=new Map(),sizes=new Map();
  const width=x=>sizes.get(x)??x.length;
  function define(expr,size) {
    if(defs.has(expr)) return defs.get(expr);
    if(size>CYCLE_LIMITS.width) cycleError('limit','展开后的项超过本例的长度限额。');
    const name='v'+(defs.size+1);
    defs.set(expr,name); sizes.set(name,size);
    emit('let '+name+' = '+expr);
    return name;
  }
  function lift(x,n=1) {
    if(n===0) return x;
    const expr='identity('+x+(n===1?'':', '+n)+')';
    return define(expr,expr.length-x.length+width(x));
  }
  function compose(y,x,n=1) {
    const expr='compose('+y+', '+x+(n===1?'':', axis='+n)+')';
    return define(expr,expr.length-y.length-x.length+width(y)+width(x));
  }
  function word(tree,n=1) {
    if(!Array.isArray(tree)) return lift('f'+letters[tree],n-1);
    const x=word(tree[0],n),y=word(tree[1],n);
    return compose(y,x,n);
  }
  emit('# SM53.11  原圈和实际字母。行进顺序为 '+letters.map(i=>'f'+i).join(' ')+'。');
  emit('let b = cell()');
  for(let i=0;i<g;i++) arrow('a'+i,'b','b','vertex');
  for(let i=0;i<g;i++) arrow('f'+i,'a'+i,'a'+((i+1)%g),'letter');
  const P=word(left),Q=word(right);
  boundary(P,'a'+start,'a'+end);
  if(P!==Q) boundary(Q,'a'+start,'a'+end);
  emit('# SM53.12  许可按两个方向添结合箭。这里仅声明本次用到的方向。');
  const localNames=new Map();
  let top;
  for(const step of rotations) {
    const context=[];
    let u=step.before,v=step.after;
    for(const i of step.path) {
      context.push({u,v,i:Number(i)});
      u=u[i]; v=v[i];
    }
    const a=word(u),b=word(v),key=a+'>'+b;
    if(!localNames.has(key)) localNames.set(key,arrow('r'+(localNames.size+1),a,b,'association'));
    let h=localNames.get(key);
    step.local=h;
    boundary(h,a,b);
    for(const {u,v,i} of context.reverse()) {
      const z=lift(word(u[1-i]));
      h=i===0?compose(z,h,2):compose(h,z,2);
      boundary(h,word(u),word(v));
    }
    step.arrow=h;
    top=top?compose(h,top):h;
  }
  if(!top) top=lift(P);
  function record(order,P,Q,top) {
    const slots=[top];
    for(let j=levels.length-1;j>=0;j--) slots.push(levels[j].top,levels[j].top);
    const line=emit('cylinder('+P+', '+Q+', ['+slots.join(', ')+'], axis='+order+')');
    levels.push({order,P,Q,slots,top,line});
  }
  boundary(top,P,Q);
  record(1,P,Q,top);
  for(let n=2;n<=k;n++) {
    emit('# SM53.13  第 '+n+' 阶。源面与靶面共用上一次已验的筒。');
    const p=word(left,n),q=word(right,n),prev=levels[n-2];
    boundary(p,prev.P,prev.P);
    if(p!==q) boundary(q,prev.Q,prev.Q);
    parallel(p,q,n);
    let a=p,b=q;
    for(let i=n-1;i>=1;i--) {
      const side=lift(levels[n-i-1].top,i-1);
      a=compose(side,a,i);
      b=compose(b,side,i);
    }
    const h=arrow('h'+n,a,b,'extension');
    boundary(h,a,b);
    record(n,p,q,h);
  }
  return {source:lines.join('\n')+'\n',g,m,k,start,end,letters,left,right,rotations,plan,levels,count:plan.length};
}

// This checks the exact finite construction for the given input. Bare
// ShirLean checking independently verifies the judgments in that source.
export function replayCycleSource(g,m,k,source,options={}) {
  const rebuilt=cycleSource(g,m,k,options);
  if(source!==rebuilt.source) cycleError('certificate','这份原稿与给定原圈、行程、括号或逐阶添名记录不符。');
  return rebuilt;
}

