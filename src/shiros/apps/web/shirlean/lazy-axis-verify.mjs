// Independent replay. Deliberately no import from any witness generator or searcher.
// The specialized term calculus below only deals with symmetric face towers.
import {accepted,addressData,at,bound,equal,fields,formats,list,names,need,presentation,run,uint} from './lazy-axis-data.mjs';

function obstruction(q,c,kind) {
  fields(c,['format','question','model','witness']);
  need(c.format===formats.negative && equal(q,c.question) && c.model==='ternary-tail/1');
  need(q.m===0 || (kind==='parameter' && q.r>=q.k),'本输入不满足最深重面的障碍条件');
  // F_1(x,y) is nonzero whenever m=0 or either input tail is nonzero.
  // At the last face the main tail has a 1 at r-k if r>=k. A lifted
  // endpoint has first coordinate 0. All arrows have equal two faces.
  const r=kind==='parameter' ? q.r : 0;
  need(equal(c.witness,{kind,rank:r,nonzero:r?[r-1]:[],reason:q.m?'tail':'no-square'}));
  return {ok:true,status:'insufficient',certificate:c};
}

function replayRule(q,c,budget) {
  presentation(q,budget,false);
  if (!q.m) return obstruction(q,c,'root');
  fields(c,['format','question','induction']);
  need(c.format===formats.rule && equal(q,c.question),'规则证书与呈示、状态或轴数不符');
  const {states,clock:[mul,add]}=q.rule;
  list(c.induction,states.length);
  for (let p=0;p<states.length;p++) {
    const row=states[p], [c0,d]=row.cap;
    const proofs=list(c.induction[p],row.sides.length);
    for (let s=0;s<row.sides.length;s++) {
      const side=row.sides[s],fixed=typeof side.k==='number';
      const [a,b]=fixed?[0,side.k]:side.k;
      const proof=fields(proofs[s],['guard','edges']);
      // k = cap+1+guard[0]*n+guard[1]. Each slack must be nonnegative.
      const [g,h]=list(proof.guard,2);
      need(a===c0+uint(g) && b===d+1+uint(h),'当前轴不能覆盖主胞界');
      const slots=fixed?side.next.map((_,i)=>i):names;
      const edges=list(proof.edges,slots.length);
      for (const [i,tag] of slots.entries()) {
        budget.spend(3);
        const edge=fields(edges[i],['slot','to','slacks']);
        need(edge.slot===tag && edge.to===side.next[tag],'递归位置或后继状态不符');
        const [x,y]=states[edge.to].cap;
        const back=[x*mul,x*add+y];
        // Check the affine inequalities by identities, independently of
        // the constructor's subtraction. A missing branch is never a proof.
        let count=0;
        list(edge.slacks);
        const dominates=(u,v,first=0)=>{
          const [s,t]=list(edge.slacks[count++],2);
          need(back[0]===u+uint(s) && back[1]+back[0]*first===v+u*first+uint(t),
            '后继主胞界不满足下一状态的不变量');
        };
        if (fixed) {
          const depth=Math.ceil(tag/2);
          // j=0: both r and k-m may demand a top successor.
          // j>0: the minus slot is live at j=b*, the plus one only below it.
          const threshold=tag===0 ? 1 : depth+(tag%2===0?1:0);
          const peak=Math.max(d,b-q.m);
          dominates(0, peak>=threshold ? peak-depth+1 : 0);
        } else if (tag==='lastTarget') dominates(0,0);
        else if (tag==='lastSource') {
          const first=b===1?1:0;
          // If the largest possible depth is already below k-1 at
          // the first available clock, the gap cannot decrease.
          const depth=Math.max(first*c0+d,first*a+b-q.m);
          if (depth===first*a+b-1) dominates(0,1,first);
          else dominates(0,0);
        } else {
          for (const [u,v] of [[c0,d],[a,b-q.m]]) {
            const top=tag==='top';
            const positive=n=>u*n+v>=(tag==='target'?2:1);
            if (!u && !positive(0)) continue;
            // Check the least admissible clock directly. The only negative
            // offset is k(0)-m so this loop uses at most m+2 increments.
            let n=0;
            while (!positive(n) || (!top && a*n+b<3)) {budget.spend();n++;}
            dominates(u,v+Number(top),n);
          }
        }
        need(edge.slacks.length===count,'多余的归纳条件');
      }
    }
  }
  return accepted(c);
}

// A normal name has one registered face. For every constructed name that face
// represents BOTH source and target, by induction from the local hypotheses.
// Interning only uses congruence; no uniqueness, unit or interchange axioms.
function kernel(m,r,budget) {
  const down=[0], interned=new Map();
  function make(key,face) {
    budget.spend();
    if (interned.has(key)) return interned.get(key);
    budget.size(down.length);
    const id=down.push(face)-1;
    interned.set(key,id);
    return id;
  }
  let z=0;
  for (let i=1;i<=r;i++) z=make('param/'+i,z);
  function face(x,n=1) {
    budget.spend(n);
    while(n-- > 0 && x!==0) x=down[x];
    return x;
  }
  function lift(x,n=1) {
    if (x===0) return 0; // I e=e
    while(n-- > 0) x=make('I/'+x,x);
    return x;
  }
  // 1.1.13 at the common k-face. 1.1.14 at k=1, 1.1.15 above it.
  // A result with first face equal to the already licensed (k-1)-composite
  // is not identified with that face.
  function product(y,k,x) {
    budget.spend();
    if (x===0 && y===0 && k<=m) return 0;
    const key='M/'+y+'/'+k+'/'+x;
    const seen=interned.get(key);
    if (seen!==undefined) return seen;
    let boundary;
    if (k===1) {
      need(down[x]===down[y],'第一轴复合的接合等式不成立');
      boundary=down[x];
    } else boundary=product(down[y],k-1,down[x]);
    return make(key,boundary);
  }
  return {face,lift,product,z};
}
function readTerms(c,r,kernel,budget) {
  const terms=list(c.terms), values=[], keys=new Set(),used=new Set();
  budget.size(terms.length);
  need(equal(terms[0],['e']) && (!r || equal(terms[1],['z'])),'主胞参数或 e 缺失');
  function read(i) {
    need(uint(i)<values.length,'越界、自指或前向引用');
    used.add(i);
    return values[i];
  }
  for (let i=0;i<terms.length;i++) {
    const t=list(terms[i]);
    budget.spend();
    need(typeof t[0]==='string' && t.length<=4,'项记录不合法');
    let value;
    if (i===0) value=0;
    else if (r && i===1) value=kernel.z;
    else if (t[0]==='s' || t[0]==='I') {
      list(t,3);
      budget.axis(uint(t[2],1));
      value=(t[0]==='s'?kernel.face:kernel.lift)(read(t[1]),t[2]);
    } else {
      list(t,4);need(t[0]==='M','不允许额外参数或假设');
      budget.axis(uint(t[2],1));
      value=kernel.product(read(t[1]),t[2],read(t[3]));
    }
    const key=t.join('/');
    need(!keys.has(key),'重复的项定义');
    keys.add(key);
    values.push(value);
  }
  return {read,raw:i=>terms[i],finish:()=>need(used.size===terms.length,'存在未使用的项')};
}

// Rebuild every boundary in 1.1.45, including the full last repair. Slots
// are shared by depth across the two face subcylinders, never across sides.
function replaySide(s,main,r,k,next,q,terms,K,budget) {
  const keys=['candidate','k','u','v','slots'];
  if (next!==null) keys.push('dir');
  fields(s,keys);
  need(k===s.k && k>r && s.candidate===main,'轴数、反向候选或主胞上界错误');
  const z=terms.read(main),y=terms.read(s.candidate);
  const u=terms.read(s.u),v=terms.read(s.v);
  need(K.face(z,r)===0 && K.face(z,k)===K.face(y,k),'主胞或候选边界有误');
  need(u===(s.dir==='R'?K.product(z,k,y):K.product(y,k,z)) &&
       v===K.lift(K.face(z,k),k),'比较筒两端不符');
  need(K.face(u,k)===K.face(v,k),'比较筒的重面不同');
  const b=Math.max(r,k-q.m);
  const slots=list(s.slots,2*k-1);
  need(s.v===0 && equal(terms.raw(s.u),['M',main,k,main]),'端点没有使用指定的代换');
  // Check the spelling of each branch backwards, including the shared
  // deeper positions. Equal normal forms alone cannot license a different
  // address-wise choice of witness.
  function spelling(slot,cell) {
    if (!slot) {
      const top=terms.raw(cell);
      if (!b) need(cell===0);
      else need(top[0]==='I' && top[2]===1 &&
        equal(terms.raw(top[1]),['M',slots[2].cell,1,slots[1].cell]),'顶胞没有使用两支指定的修正项');
      return;
    }
    if (slot>=2*b) {need(cell===0,'应直接使用 e 的位置被替换');return;}
    const depth=Math.ceil(slot/2)-1, minus=slot%2===1;
    for (let i=2;i<k-depth;i++) {
      const t=terms.raw(cell);
      need(t[0]==='M' && t[2]===i,'面位置没有给出对应的修正复合');
      const arg=slots[2*(depth+i)-(minus?0:1)].cell;
      const lifted=t[minus?1:3];
      need(arg===0 ? lifted===0 : equal(terms.raw(lifted),['I',arg,i-1]),'重复面没有使用同一协调胞');
      cell=t[minus?3:1];
      budget.spend();
    }
    if (!minus) need(cell===0);
    else need(depth===0?cell===s.u:equal(terms.raw(cell),['s',s.u,depth]),'修正前端点错误');
  }
  const cells=slots.map((p,i)=>{
    const j=Math.ceil(i/2);
    fields(p,next===null?['cell','r']:['cell','r','next']);
    const bound=b===0 || j>b || (j===b && i%2===0) ? 0 : b-j+1;
    const h=terms.read(p.cell);
    spelling(i,p.cell);
    need(p.r===bound && K.face(h,bound)===0,'协调胞的下一主胞条件不成立');
    if (next!==null) {
      const tag=i===0?'top':j===k-1?(i%2?'lastSource':'lastTarget'):(i%2?'source':'target');
      need(p.next===(Array.isArray(next)?next[i]:next[tag]),'递归调用的状态不符');
    }
    return h;
  });
  for (let j=k-1;j>=0;j--) {
    let a=K.face(u,j), t=K.face(v,j);
    for (let i=k-j-1;i>0;i--) {
      const plus=cells[2*(i+j)],minus=cells[2*(i+j)-1];
      if (i===1) need(minus===a && plus===t,'最后一次修正前的端点与指定递推不同');
      a=K.product(K.lift(plus,i-1),i,a);
      t=K.product(t,i,K.lift(minus,i-1));
    }
    const first=j===0?0:2*j-1;
    for (let idx=first;idx<=2*j;idx++) {
      const f=K.face(cells[idx]);
      need(f===a && f===t,'协调胞的源或靶不等于修正端点');
    }
    if (j===0) need(cells[0]===K.lift(a),'顶胞不等于公共端点的提升');
    budget.spend();
  }
}
// An actual finite address disproves the universally quantified forcing
// claim. It need not disprove existence in any other model. The invariant
// annotations are *not* used as lower bounds. Recompute them from the root.
export function verifyLazyObstruction(question,certificate,options={}) {
  return run(options,[question,certificate],(budget,q,c)=>{
    presentation(q,budget,false);
    fields(c,['format','question','model','steps','terminal']);
    need(c.format===formats.denied && equal(q,c.question) && c.model==='ternary-tail/1',
      '障碍证书没有绑定当前规则与呈示');
    list(c.steps);
    bound(c.steps.length<=budget.maxDepth,'障碍地址过长');
    let state=0,n=0,r=0;
    for (let i=0;i<=c.steps.length;i++) {
      budget.spend();
      const terminal=i===c.steps.length;
      const step=terminal?c.terminal:c.steps[i];
      const keys=['state','n','r','dir','k'];
      if (!terminal) keys.push('slot');
      fields(step,keys);
      need(step.state===state && step.n===n && step.r===r,'障碍路径的状态、时钟或下界被替换');
      const task=q.rule.states[state].sides.find(x=>x.dir===step.dir);
      need(task!==undefined,'障碍路径的侧不存在');
      const k=typeof task.k==='number'?task.k:at(task.k,n);
      budget.axis(k);
      need(k===step.k,'障碍路径的轴数不符');
      if (terminal) {
        need(!q.m || k<=r,'末侧没有返回深度障碍');
        return {ok:true,status:'refuted',claim:'forces-spectrum',certificate:c};
      }
      const slot=uint(step.slot);
      need(q.m>0 && k>r && slot<2*k-1,'不能经过这一侧或位置');
      const j=Math.ceil(slot/2);
      const key=slot===0?'top':j===k-1?(slot%2?'lastSource':'lastTarget'):(slot%2?'source':'target');
      state=Array.isArray(task.next)?task.next[slot]:task.next[key];
      const peak=Math.max(r,k-q.m);
      // A minus position at depth j is positive already at peak=j.
      // A plus position or the top needs peak>=j+1.
      r=peak>=j+Number(slot%2===0) ? peak-j+1 : 0;
      n=at(q.rule.clock,n);
    }
  });
}
export function verifyAxisHead(question,certificate,options={}) {
  return run(options,[question,certificate],(budget,q,c)=>{
    presentation(q,budget,true);
    if (q.m===0 || q.r>=q.k) return obstruction(q,c,'parameter');
    fields(c,['format','question','terms','side']);
    need(c.format===formats.local && equal(q,c.question),'局部证书没有绑定当前呈示与参数');
    const K=kernel(q.m,q.r,budget), terms=readTerms(c,q.r,K,budget);
    replaySide(c.side,q.r?1:0,q.r,q.k,null,q,terms,K,budget);
    terms.finish();
    return accepted(c);
  });
}
export function verifyLazyAxis(question,certificate,options={}) {
  return run(options,[question,certificate],(budget,q,c)=>replayRule(q,c,budget));
}
export function verifyLazyAddress(question,ruleCertificate,address,instance,options={}) {
  return run(options,[question,ruleCertificate,address,instance],(budget,q,proof,path,c)=>{
    const result=replayRule(q,proof,budget);
    need(result.status==='proved','未证明的规则不能用于地址读取');
    addressData(path,budget);
    fields(c,['format','question','address','terms','heads']);
    need(c.format===formats.path && equal(q,c.question) && equal(path,c.address),'地址或输入绑定错误');
    list(c.heads,path.length+1);
    const K=kernel(q.m,0,budget),terms=readTerms(c,0,K,budget);
    let state=0,n=0,main=0,r=0;
    for (let j=0;j<c.heads.length;j++) {
      const h=fields(c.heads[j],['state','n','main','r','same','sides']);
      const row=q.rule.states[state];
      need(h.state===state && h.n===n && h.main===main && h.r===r &&
        h.same===row.same && r<=at(row.cap,n),'调用未使用上一步指定的主胞、参数或状态');
      list(h.sides,row.sides.length);
      for (let i=0;i<row.sides.length;i++) {
        const side=h.sides[i],task=row.sides[i];
        const k=typeof task.k==='number'?task.k:at(task.k,n);
        budget.axis(k);
        need(side.dir===task.dir,'所给侧号不符');
        replaySide(side,main,r,k,task.next,q,terms,K,budget);
      }
      if (j===path.length) break;
      const step=path[j];
      const child=h.sides.find(s=>s.dir===step.dir)?.slots[step.slot];
      need(child!==undefined,'地址中的侧或位置不存在');
      // Only now, after checking the whole head, is the call available.
      main=child.cell;r=child.r;state=child.next;n=at(q.rule.clock,n);
    }
    terms.finish();
    return accepted(c);
  });
}
