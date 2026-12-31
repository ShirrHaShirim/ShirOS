// SM72.19a. This verifier shares only the source reader. It does not run
// first-order elimination or consume a purported substitution as evidence.
import {parseDomains} from './domain-code.mjs';

function daThrow(message,code='mismatch') {
  throw Object.assign(new (code==='limit'?RangeError:Error)(message),{code});
}
function daRequire(ok,message) {if(!ok) daThrow(message)}
function daLimit(ok,what) {if(!ok) daThrow(what+'超过独立复核限额，未作判定。','limit')}
function daSame(a,b) {
  if(a===b) return true;
  if(a===null||b===null||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b)) return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&daSame(a[k],b[k]));
}
function daCheck(a,b,label) {daRequire(daSame(a,b),label+'与独立复算不符。')}
function daObject(a) {return !!a&&typeof a==='object'&&!Array.isArray(a)}
function daArray(a,n,label) {daRequire(Array.isArray(a)&&a.length===n,label+'数量不符。')}

// Take one immutable-in-practice copy. Reject holes and values outside the
// JSON record format; in particular a missing tree must not turn into null.
function daCopy(input) {
  let remaining=1600000,chars=16000000;
  function visit(x,h) {
    daLimit(--remaining>=0&&h<=160,'记录的项数或深度');
    if(x===null||typeof x==='boolean'||Number.isSafeInteger(x)) return x;
    if(typeof x==='string') {daLimit((chars-=x.length)>=0,'记录总长');return x}
    daRequire(x&&typeof x==='object','记录含有无效字段。');
    if(Array.isArray(x)) {
      const n=x.length;
      daLimit(n<=remaining,'数组长度');
      const r=[];
      for(let j=0;j<n;j++) {
        daRequire(Object.hasOwn(x,j),'记录缺格。');
        r.push(visit(x[j],h+1));
      }
      daRequire(Object.keys(x).length===n,'数组有额外字段。');
      return r;
    }
    return Object.fromEntries(Object.keys(x).map(k=>[k,visit(x[k],h+1)]));
  }
  return visit(input,0);
}
function daText(x) {
  if(typeof x==='string') return x;
  const [op,a,b]=x;
  if(op==='e') return 'e('+a+')';
  if(op==='I') return 'lift('+daText(a)+')';
  if(op==='f') return 'face('+a+', '+daText(b)+')';
  return 'c('+op+', '+daText(a)+', '+daText(b)+')';
}
function daView(root,budget) {
  function view(t) {
    if(--budget<0) return '…';
    if(t.pure) return t.h?'e('+t.h+')':'z';
    if(t.name) return t.name;
    if(t.op==='I') return 'lift('+view(t.a)+')';
    return 'c('+t.op+', '+view(t.a)+', '+view(t.b)+')';
  }
  return view(root);
}

// Column h contains the face at height h, not the h-fold face. A cut is
// a slice of a column. A root C_k survives only *above* the seam height.
function daColumns(problem) {
  const cells=[],letters=new Map(),columns=new Map();
  function cell(op,h,down,a=null,b=null,name=null) {
    daLimit(cells.length<200000,'指针格数');
    const t={id:cells.length,op,h,down,a,b,name,pure:op==='z'||(op==='I'&&a.pure)};
    cells.push(t);return t;
  }
  const z=cell('z',0,null),tower=[z];
  function raised(t) {return cell('I',t.h+1,t,t)}
  for(const [x,d] of problem.vars) {
    const c=[z];
    for(let h=1;h<=d;h++) {
      const name=x+'['+h+']',v=cell(null,h,c[h-1],null,null,name);
      letters.set(name,v); c.push(v);
    }
    columns.set(x,c);
  }
  function column(node,eq) {
    if(typeof node==='string') return node==='z'?[z]:columns.get(node);
    const [op,a,b]=node;
    if(op==='e') {
      while(tower.length<=a) tower.push(raised(tower.at(-1)));
      return tower.slice(0,a+1);
    }
    if(op==='f') {
      const c=column(b,eq);
      return c.slice(0,c.length-a);
    }
    const u=column(a,eq);
    if(op==='I') return [...u,raised(u.at(-1))];
    const v=column(b,eq),seam=u.length-1-op;
    eq.push([u[seam],v[seam]]);
    const c=u.slice(0,seam+1);
    for(let h=seam+1;h<u.length;h++) c.push(cell(h-seam,h,c[h-1],u[h],v[h]));
    return c;
  }
  const base=[];
  for(const {left,right} of problem.given) {
    const u=column(left,base).at(-1);
    if(right!==null) base.push([u,column(right,base).at(-1)]);
  }
  const tests=problem.reads.map(x=>{
    const eq=[],term=column(x,eq).at(-1);
    return {eq,term};
  });
  // Only equations of the selected domain enter a union. The other
  // columns remain queries, even under face(...).
  return {cells,letters,base,tests};
}

// A consistent merge schedules at most one pair of faces and two child
// pairs. If several incompatible roots have already met, retain one per
// operator to verify any reported conflict, independent of search order.
function daMerge(sheet,required,work) {
  const {cells,letters,tests}=sheet,n=cells.length;
  work(n+required.length);
  const parent=Int32Array.from(cells,t=>t.id),weight=new Int32Array(n).fill(1);
  const root=cells.map(t=>t.op===null?null:t);
  function group(i) {
    while(i!==parent[i]) {parent[i]=parent[parent[i]];i=parent[i]}
    return i;
  }
  const jobs=required.slice(),clashes=new Map();
  let merges=0;
  function result(ok,why) {return {ok,why,merges,extra:jobs.length-required.length,group}}
  function decompose(x,y) {
    if(x.a) jobs.push([x.a,y.a]);
    if(x.b) jobs.push([x.b,y.b]);
  }
  if(jobs.some(([s,t])=>s.h!==t.h)) return result(false,'depth');
  for(let j=0;j<jobs.length;j++) {
    const [u,v]=jobs[j];
    let a=group(u.id),b=group(v.id);
    if(a===b) continue;
    if(weight[a]<weight[b]) [a,b]=[b,a];
    const x=root[a],y=root[b];
    merges++;
    parent[b]=a;weight[a]+=weight[b];root[a]=x||y;
    if(u.h>0) jobs.push([u.down,v.down]);
    if(clashes.has(a)||clashes.has(b)||(x&&y&&x.op!==y.op)) {
      const keep=clashes.get(a)??new Map(x?[[x.op,x]]:[]);
      const others=clashes.get(b)?.values()??(y?[y]:[]);
      for(const t of others) {
        if(keep.has(t.op)) decompose(keep.get(t.op),t);
        else keep.set(t.op,t);
      }
      clashes.set(a,keep);clashes.delete(b);
    } else if(x&&y) decompose(x,y);
  }
  work(jobs.length);
  if(clashes.size) return result(false,'root');
  // Postorder on the quotient graph. Blank classes get distinct numbers.
  // Two separate fixed-root classes may still have the same residual word.
  const color=new Int32Array(n),state=new Uint8Array(n),signatures=new Map();
  const blanks=new Set();
  function value(t) {return color[group(t.id)]}
  function finish(r) {
    const t=root[r];
    if(t===null) {color[r]=r+1;blanks.add(r)}
    else {
      const sig=t.op+'|'+(t.a?value(t.a):0)+'|'+(t.b?value(t.b):0);
      if(!signatures.has(sig)) signatures.set(sig,n+signatures.size+1);
      color[r]=signatures.get(sig);
    }
    state[r]=2;
  }
  for(let j=0;j<n;j++) {
    if(parent[j]!==j||state[j]===2) continue;
    const stack=[j];
    while(stack.length) {
      const r=stack.pop();
      if(r<0) {finish(~r);continue}
      if(state[r]===2) continue;
      if(state[r]===1) return result(false,'occurs');
      state[r]=1;
      stack.push(~r);
      if(root[r]?.b) stack.push(group(root[r].b.id));
      if(root[r]?.a) stack.push(group(root[r].a.id));
    }
  }
  const forces=[];
  for(const [i,t] of tests.entries()) if(t.eq.every(([a,b])=>value(a)===value(b))) forces.push(i);
  const words=tests.map(t=>value(t.term));
  const projected=new Map();
  for(const [name,t] of letters) projected.set(name,group(t.id));
  return {...result(true),dimension:blanks.size,forces,words,projected,blanks,group};
}

function daFailure(info,decision,required,sheet) {
  const r=info.reason;
  daRequire(daObject(r)&&['root','occurs','depth'].includes(r.code)&&typeof r.message==='string'&&r.message.length>0,
    '无解时须报告冲突。');
  daCheck(info.forces,[],'无解的强制列');
  daRequire(!('equal' in info||'bindings' in info||'free' in info||'dimension' in info),'无解时不能交付解表。');
  if(decision.why==='depth') {
    daRequire(r.code==='depth'&&required.some(([a,b])=>a.h!==b.h&&a.h===r.height&&
      daView(a,22)===r.left&&daView(b,22)===r.right),'高度冲突的两端不符。');
    return;
  }
  // In an inconsistent presentation, different solving orders can expose
  // different conflicts. Verify impossibility independently, and check the
  // shape and height of the reported roots, without requiring the same order.
  daRequire(r.code!=='depth'&&Number.isInteger(r.height)&&r.height>0,'冲突类型或高度不合。');
  const {group}=decision;
  if(r.code==='root') {
    const left=new Map(),right=new Map();
    for(const t of sheet.cells) if(t.h===r.height&&t.op!==null) {
      const v=t.preview??=daView(t,22),g=group(t.id);
      if(v===r.left) left.set(g,t.op);
      if(v===r.right) right.set(g,t.op);
    }
    daRequire([...left].some(([g,op])=>right.has(g)&&right.get(g)!==op),'所报两根没有在同组发生冲突。');
    return;
  }
  const named=sheet.letters.get(r.left);
  daRequire(named?.h===r.height,'自含冲突的左端须是本层位置。');
  const start=group(named.id),children=new Map(),todo=[],visited=new Set();
  for(const t of sheet.cells) if(t.h===r.height&&Number.isInteger(t.op)) {
    const g=group(t.id),a=group(t.a.id),b=group(t.b.id);
    if(!children.has(g)) children.set(g,[]);
    children.get(g).push(a,b);
    if(g===start&&(t.preview??=daView(t,22))===r.right) todo.push(a,b);
  }
  while(todo.length) {
    const g=todo.pop();
    if(g===start) return;
    if(visited.has(g)) continue;
    visited.add(g);
    for(const child of children.get(g)??[]) todo.push(child);
  }
  daThrow('从所报复合的真子支不能返回这一位置。');
}

// The choice of representative in a blank component is not canonical.
// Verify that the display chooses exactly one and that each listed binding
// points to an actual cell of the same component. Text may be abbreviated.
function daBindings(info,solution,sheet) {
  const {blanks,projected,group}=solution;
  daArray(info.free,blanks.size,'留白');
  daArray(info.bindings,projected.size-blanks.size,'已解行');
  const marked=new Set(),used=new Set(),wanted=new Map();
  for(const name of info.free) {
    const rep=projected.get(name);
    daRequire(blanks.has(rep)&&!marked.has(rep),'留白名不代表独立的留白组。');
    marked.add(rep);used.add(name);
  }
  daCheck(info.free,[...projected.keys()].filter(x=>used.has(x)),'留白顺序');
  const done=new Set();
  for(const row of info.bindings) {
    daArray(row,2,'已解行的两端');
    const [name,rhs]=row,rep=projected.get(name);
    daRequire(rep!==undefined&&!used.has(name)&&typeof rhs==='string'&&rhs!==name&&!done.has(rhs),'已解行的名字不合。');
    used.add(name); done.add(name);
    if(!wanted.has(rep)) wanted.set(rep,new Set());
    wanted.get(rep).add(rhs);
  }
  for(const t of sheet.cells) {
    const set=wanted.get(group(t.id));
    if(set?.size) set.delete(t.longView??=daView(t,38));
  }
  for(const set of wanted.values()) daRequire(!set.size,'已解行的右支不在相应合并组中。');
}

function daReport(record,p,sheet,work) {
  const r=record.report;
  daRequire(daObject(r),'缺少判断表。');
  for(const k of ['source','mode','kind','labels']) daCheck(r[k],p[k],'判断表的 '+k);
  daCheck(r.names,p.vars,'位置及其高度');
  daArray(r.rows,p.reads.length,'各份读法');
  const {base,tests}=sheet;
  let checks=0,merges=0,extra=0,selected=null;
  function check(key,info,label,required,expr='') {
    daRequire(daObject(info)&&info.label===label&&info.expr===expr,'读法或条件与题面不符。');
    const a=daMerge(sheet,required,work);
    checks++;merges+=a.merges;extra+=a.extra;
    daRequire(a.extra<=3*a.merges&&a.merges<sheet.cells.length,'指针合并数量异常。');
    daCheck(info.ok,a.ok,label+'的可解性');
    if(a.ok) {
      daRequire(!('reason' in info),'有解时不应报告冲突。');
      daCheck(info.dimension,a.dimension,label+'的留白数');
      daCheck(info.forces,a.forces,label+'的强制列');
      if(p.kind==='pair') daCheck(info.equal,a.forces.length===2&&a.words[0]===a.words[1],label+'的共同形成与余字相等');
      else daRequire(!('equal' in info),'只在两份读法间检查相等。');
      daBindings(info,a,sheet);
    } else daFailure(info,a,required,sheet);
    if(key===record.key) selected={...a,info};
    return a.ok?new Set(a.forces):null;
  }
  check('base',r.base,'只用已知条件',base);
  const rows=tests.map((t,i)=>check(i,r.rows[i],p.labels[i]+' 形成',base.concat(t.eq),daText(p.reads[i])));
  if(p.kind==='pair') {
    const both=[...base,...tests[0].eq,...tests[1].eq];
    check('both',r.both,'两边都形成',both);
    check('equal',r.equal,'两边逐字相等',[...both,[tests[0].term,tests[1].term]]);
  } else daRequire(!('both' in r||'equal' in r),'非成对题目出现两边共同的判断。');
  daRequire(selected,'所选问题不存在。');
  const pending=new Set(rows.flatMap((t,i)=>t?[i]:[])),groups=[],maximal=[];
  while(pending.size) {
    const i=pending.values().next().value;
    const peers=[...pending].filter(j=>rows[i].has(j)&&rows[j].has(i));
    daRequire(peers.length>0,'非空形成域没有包含自身。');
    for(const j of peers) pending.delete(j);
    groups.push(peers);
    if(![...rows[i]].some(j=>!rows[j]?.has(i))) maximal.push(i);
  }
  daCheck(r.groups,groups,'形成域的分组');
  daCheck(r.maximal,maximal,'极大形成域');
  return {selected,checks,merges,extra,groups,maximal};
}

// Concrete evaluator. No projected constraint or binding is used to
// decide an actual seam. A canonical closed node carries its true face.
function daGround(mode,work) {
  const z={op:'z',h:0,pure:true,flat:true,unshifted:true,id:0,size:1,depth:1};
  const nodes=new Map();
  function node(op,a,b,down) {
    const key=op+':'+a.id+':'+(b?b.id:'');
    if(nodes.has(key)) return nodes.get(key);
    work(1);
    daLimit(nodes.size<150000,'实填子树数');
    const h=b?a.h:a.h+1;
    const pure=!b&&a.pure,flat=pure||!!b&&a.flat&&b.flat;
    const unshifted=pure||!!b&&op>1&&a.unshifted&&b.unshifted;
    const t={op,h,a,b,down,pure,flat,unshifted,id:nodes.size+1,
      size:Math.min(2049,1+a.size+(b?b.size:0)),depth:1+Math.max(a.depth,b?.depth||0)};
    nodes.set(key,t);
    return t;
  }
  function lower(t,n) {
    daRequire(n<=t.h,'对实填树取面过深。');
    for(let j=0;j<n;j++) t=t.down;
    return t;
  }
  function lift(t) {return node('I',t,null,t)}
  function glue(k,a,b) {
    daRequire(Number.isInteger(k)&&k>0&&a.h===b.h&&k<=a.h,'实填接合的高度或轴号不合法。');
    daRequire(lower(a,k)===lower(b,k),'输入树中有不成立的接缝。');
    const d=k===1?a.down:glue(k-1,a.down,b.down);
    return node(k,a,b,d);
  }
  function read(x,h=0) {
    work(1);
    daRequire(h<100,'实填原树超过记录允许的深度。');
    if(x==='z') return z;
    daRequire(Array.isArray(x),'实填原树的叶或根不合法。');
    if(x[0]==='I') {
      daArray(x,2,'提升根');
      const t=lift(read(x[1],h+1));
      daRequire(mode==='raw'||t.pure,'平树中出现了包着复合的提升。');
      return t;
    }
    daArray(x,3,'接合根');
    return glue(x[0],read(x[1],h+1),read(x[2],h+1));
  }
  function checkTree(x,t,label) {
    if(t.size>2048||t.depth>100) {daCheck(x,null,label+'的省略标志');return}
    function check(y,u) {
      work(1);
      if(u===z) {daCheck(y,'z',label+'的叶');return}
      daArray(y,u.b?3:2,label+'的分支');
      daCheck(y[0],u.op,label+'的根');
      check(y[1],u.a);
      if(u.b) check(y[2],u.b);
    }
    check(x,t);
  }
  return {z,read,lift,glue,lower,checkTree};
}

function daWitness(record,p,plan,work) {
  const w=record.witness;
  daRequire(daObject(w)&&w.ok===plan.ok&&w.label===plan.info.label,'试填结果和所选问题不符。');
  if(!w.ok) {
    daCheck(w.reason,plan.info.reason,'试填失败的说明');
    daRequire(!('vars' in w||'rows' in w||'source' in w),'无解时不能附带实填结果。');
    return {ok:false,seams:0,formed:[]};
  }
  daRequire(typeof w.marked==='boolean'&&(!w.marked||record.separate),'留白标记的选项不符。');
  daArray(w.vars,p.vars.length,'实填位置');
  daArray(w.rows,p.reads.length,'实填结果');
  const ground=daGround(p.mode,work),{z,lower,lift,glue,checkTree}=ground;
  const input=new Map();
  let changed=false,seams=0;
  for(const [i,[name,h]] of p.vars.entries()) {
    const item=w.vars[i];
    daRequire(daObject(item)&&item.name===name,'实填位置名称不符。');
    if(item.tree===null) {
      daRequire(typeof w.omitted==='string'&&!('source' in w)&&typeof item.value==='string'&&item.value.includes('…'),
        '实填输入树缺失。');
      daThrow('记录省略了一棵过大的输入树，无法逐根复核这份实例。','limit');
    }
    const t=ground.read(item.tree);
    daRequire(t.h===h&&t.size<=2048&&t.depth<=100,'实填位置的高度或大小不合。');
    daCheck(item.value,daView(t,42),'实填位置的读数');
    input.set(name,t);
    for(let j=1;j<=h;j++) {
      const group=plan.projected.get(name+'['+j+']');
      if(!plan.blanks.has(group)) continue;
      const value=lower(t,h-j);
      if(p.mode==='raw'?value.op!=='I':!value.unshifted) changed=true;
    }
  }
  daCheck(w.marked,changed,'实填留白的标记');
  function actual(x) {
    let count=0,failed;
    function visit(node) {
      work(1);
      if(typeof node==='string') return node==='z'?z:input.get(node);
      const [op,a,b]=node;
      if(op==='e') {
        let t=z;for(let j=0;j<a;j++) t=lift(t);
        return t;
      }
      if(op==='f') {
        const t=visit(b);
        return t&&lower(t,a);
      }
      const u=visit(a);
      if(!u) return null;
      if(op==='I') return lift(u);
      const v=visit(b);
      if(!v) return null;
      const l=lower(u,op),r=lower(v,op);
      count++;seams++;
      if(l!==r) {failed={number:count,axis:op,l,r};return null}
      return glue(op,u,v);
    }
    const result=visit(x);
    return {result,failed};
  }
  for(const {left,right} of p.given) {
    const u=actual(left).result;
    daRequire(u&&(right===null||u===actual(right).result),'实填不满足给定的形成条件或等式。');
  }
  const formed=[],byId=new Map(),byValue=new Map(),byWord=new Map(),wordOfValue=new Map();
  for(const [i,x] of p.reads.entries()) {
    const row=w.rows[i],{result:t,failed}=actual(x);
    daRequire(daObject(row)&&row.label===p.labels[i]&&row.ok===!!t,'实例的第 '+(i+1)+' 份读法判决不符。');
    const forced=plan.forces.includes(i);
    daRequire(!forced||!!t,'本应被强制的读法在实例中失败。');
    if(record.separate) daCheck(!!t,forced,'分离填写的形成清单');
    if(!t) {
      daRequire(row.failed===failed.number&&row.axis===failed.axis,'第一处失败的接缝序号或轴号不合。');
      daCheck(row.left,daView(failed.l,32),'失败的左面');
      daCheck(row.right,daView(failed.r,32),'失败的右面');
      checkTree(row.first,failed.l,'左面原树');
      checkTree(row.second,failed.r,'右面原树');
      continue;
    }
    formed.push(i);
    daCheck(row.code,daView(t,48),'实例原树的读数');
    daCheck(row.face,t.h?daView(t.down,40):null,'实例的一重面');
    checkTree(row.tree,t,'结果原树');
    daRequire(Number.isSafeInteger(row.id)&&row.id>=0,'实例原树的编号不合。');
    daRequire((!byId.has(row.id)||byId.get(row.id)===t)&&(!byValue.has(t)||byValue.get(t)===row.id),
      '实例中的同一编号和同一原树没有一一对应。');
    byId.set(row.id,t);byValue.set(t,row.id);
    const word=plan.words[i];
    daRequire(!byWord.has(word)||byWord.get(word)===t,'相同余字的实填结果不同。');
    if(record.separate) daRequire(!wordOfValue.has(t)||wordOfValue.get(t)===word,'分离填写混同了不同余字。');
    byWord.set(word,t);wordOfValue.set(t,word);
  }
  return {ok:true,seams,formed};
}

// A mathematical cross-check, independent of display-id allocation and
// of the emitted ShirLean text. The latter has its own kernel certificate.
export function auditDomains(record) {
  const file=daCopy(record);
  daRequire(daObject(file)&&file.format==='shirmath/domains/1'&&typeof file.source==='string'&&
    typeof file.separate==='boolean','需要一份完整的原树形成域记录。');
  const problem=parseDomains(file.source);
  const sheet=daColumns(problem);
  let budget=14000000;
  function work(n) {daLimit((budget-=n)>=0,'本次复核的工作量')}
  const {selected,checks,merges,extra,groups,maximal}=daReport(file,problem,sheet,work);
  const witness=daWitness(file,problem,selected,work);
  return {ok:true,checks,rows:problem.reads.length,cells:sheet.cells.length,merges,extra,
    groups,maximal,witness};
}

