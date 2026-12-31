// SM78.4–9. Trees use the walking order [P,Q], hence C1(Q,P) in ShirLean.
// Signed edge and row numbers start at 1. The empty leaf [u] uses a zero-based vertex.
const TABLE = 'shirmath/forest/1', QUERY = 'shirmath/forest-query/1';
const VERTICES = 24, EDGES = 128, LOCAL = 48, ROUTE = 1024;
const MAX_STEPS = 200000, MAX_VALUES = 2400000, MAX_BASIS = 48000;
class Problem extends Error {}
function need(ok, message) { if (!ok) throw new Problem(message); }
function checked(f) {
  try { return f(); }
  catch (e) {
    try { if (e instanceof Problem) return {ok:false,error:e.message}; } catch {}
    return {ok:false,error:'无法读取这份图或证书。'};
  }
}
const int = Number.isSafeInteger;
const pair = t => Array.isArray(t) && t.length === 2;
const unit = t => Array.isArray(t) && t.length === 1;
const equal = (a,b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const atRow = (x,n) => int(x) && 1 <= x && x <= n;
const triple = (u,v,w) => (u * VERTICES + v) * VERTICES + w;
function fields(o,keys) {
  need(o && typeof o === 'object' && !Array.isArray(o) &&
    Object.keys(o).length === keys.length && keys.every(k=>Object.hasOwn(o,k)), '记录字段缺少或多余。');
}
function tuple(a,n) { need(Array.isArray(a) && a.length === n,'行的长度或表项数量错误。'); }

// Snapshot JSON-shaped data with explicit bounds. Never follow inherited entries or accessors.
function snapshot(input) {
  let left = MAX_VALUES, textLeft = 1048576;
  function copy(v,d) {
    need(--left >= 0 && d <= 112, '输入过大或嵌套过深。');
    if (int(v) && !Object.is(v,-0)) return v;
    if (typeof v === 'string') {
      need(v.length <= 128 && (textLeft-=v.length)>=0,'字符串过长或过多。'); return v;
    }
    need(v !== null && typeof v === 'object','只接受整数、字符串、数组和普通记录。');
    const arr = Array.isArray(v);
    const proto = Object.getPrototypeOf(v);
    need(arr || proto === null || proto === Object.prototype,'须使用普通记录。');
    const n = arr ? Object.getOwnPropertyDescriptor(v,'length')?.value : 0;
    need(int(n) && n >= 0 && n <= MAX_STEPS && n <= left, '数组过长。');
    const keys = Reflect.ownKeys(v);
    need(arr ? keys.length === n + 1 : keys.length <= 12,'数组有空位或含额外字段。');
    const out = arr ? [] : Object.create(null);
    for (let i=0;i<(arr?n:keys.length);i++) {
      const k = arr ? i : keys[i];
      need(arr || (typeof k === 'string' && k.length <= 32),'记录含未知字段。');
      const p = Object.getOwnPropertyDescriptor(v,k);
      need(p && p.enumerable && Object.hasOwn(p,'value'),'字段必须为自身的数据值。');
      out[k] = copy(p.value,d+1);
    }
    return out;
  }
  return copy(input,0);
}

function graphData(input) {
  const graph = snapshot(input);
  fields(graph,['vertices','edges']);
  const {vertices,edges} = graph;
  need(Array.isArray(vertices) && vertices.length && vertices.length <= VERTICES, '顶点数须为 1 至 24。');
  need(Array.isArray(edges) && edges.length <= EDGES, '边数不能超过 128。');
  const valid = s=>typeof s === 'string' && !!s && s.trim() === s && !/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(s);
  const names = new Map();
  vertices.forEach((s,i)=>{
    need(valid(s) && !names.has(s),'顶点名无效或重复。');
    names.set(s,i);
  });
  const ids = new Set(), ends = [null], labels = [];
  for (const e of edges) {
    fields(e,['id','from','to']);
    need(valid(e.id) && !ids.has(e.id),'边名无效或重复。');
    need(names.has(e.from) && names.has(e.to),'边的端点未声明。');
    ids.add(e.id);
    const u = names.get(e.from), v = names.get(e.to);
    ends.push([u,v]); labels.push([e.id,u,v]);
  }
  const n = vertices.length, m = edges.length;
  function edge(e) {
    need(int(e) && atRow(Math.abs(e),m),'非法的有向边号。');
    const [u,v] = ends[Math.abs(e)];
    return e>0 ? [u,v] : [v,u];
  }
  function leaf(t) {
    if (!unit(t)) return edge(t);
    need(int(t[0]) && t[0]>=0 && t[0]<n,'空步顶点号错误。');
    return [t[0],t[0]];
  }
  return {n,m,edge,leaf,labels:[vertices,labels]};
}
function treeInfo(g,t,local=true) {
  let left=local?LOCAL:ROUTE;
  function visit(x,depth) {
    need(depth <= (local?LOCAL:96),'路树过深。');
    if (!pair(x)) {
      need(--left >= 0,'路树叶位过多。');
      return g.leaf(x);
    }
    const [u,v]=visit(x[0],depth+1), [w,z]=visit(x[1],depth+1);
    need(v===w,'二叉树的两个子路不相接。');
    return [u,z];
  }
  return visit(t,0);
}
function copyJSON(value) { return JSON.parse(JSON.stringify(value)); }

// Generator: breadth-first spanning forest. Each unique forest walk is right-associated.
function routes(g) {
  const adj=Array.from({length:g.n},()=>[]), forest=[], seen=new Set();
  for(let e=1;e<=g.m;e++){
    const [u,v]=g.edge(e);
    adj[u].push(e); adj[v].push(-e);
  }
  for(let a=0;a<g.n;a++) if(!seen.has(a)){
    const queue=[a]; seen.add(a);
    for(const u of queue) for(const e of adj[u]){
      const [,v]=g.edge(e);
      if(!seen.has(v)){ seen.add(v); forest.push(Math.abs(e)); queue.push(v); }
    }
  }
  const kept=new Set(forest), walks=[], representatives=[];
  for(let a=0;a<g.n;a++){
    const queue=[a], row=[]; row[a]=[];
    for(const u of queue) for(const e of adj[u]) if(kept.has(Math.abs(e))){
      const [,v]=g.edge(e);
      if(!row[v]){ row[v]=[...row[u],e]; queue.push(v); }
    }
    walks.push(row);
    row.forEach((word,b)=>representatives.push([a,b,word.length?comb(word):[a]]));
  }
  return {forest,kept,walks,representatives};
}
function comb(word) {
  let t=word.at(-1);
  for(let i=word.length-2;i>=0;i--) t=[word[i],t];
  return t;
}

// Each local comparison has TWO arrows. A negative citation selects the other arrow.
// Positions have the root at 1 and the two children at 2p and 2p+1.
export function buildForestProof(graph) {
  const g=graphData(graph);
  const {forest,kept,walks,representatives}=routes(g);
  const basis=[], known=new Map(), products=[], byTriple=new Map(), leaves=[], deferred=[];
  let steps=0;
  function cite(out,pos,kind,A,B) {
    const k=JSON.stringify([A,B]);
    if(!known.has(k)){
      need(basis.length<MAX_BASIS,'局部比较过多。');
      known.set(k,basis.push([Math.abs(kind),A,B]));
    }
    need(++steps<=MAX_STEPS,'表中改写步数过多。');
    out.push([pos,Math.sign(kind)*known.get(k)]);
  }
  function rotate(out,pos,sign,a,b,c) { cite(out,pos,sign,[[a,b],c],[a,[b,c]]); }
  function multiply(u,v,w) {
    const L=walks[u][v], R=walks[v][w], out=[];
    if(!L.length){
      const t=R.length?comb(R):[v];
      cite(out,1,2,[[v],t],t); return out;
    }
    if(!R.length) {
      const t=comb(L); cite(out,1,3,[t,[v]],t); return out;
    }
    // Right-associate, then cancel only across the former seam.
    for(let i=0;i<L.length-1;i++)
      rotate(out,2**(i+1)-1,1,L[i],comb(L.slice(i+1)),comb(R));
    let i=L.length-1, j=0;
    while(i>=0 && j<R.length && L[i]===-R[j]){
      const addr=2**(i+1)-1, e=L[i], id=[g.edge(e)[0]];
      if(j+1<R.length){
        const tail=comb(R.slice(j+1));
        rotate(out,addr,-1,e,-e,tail);
        cite(out,2*addr,4,[e,-e],id);
        cite(out,addr,2,[id,tail],tail);
      } else {
        cite(out,addr,4,[e,-e],id);
        if(i>0) cite(out,Math.floor(addr/2),3,[L[i-1],id],L[i-1]);
      }
      i--; j++;
    }
    return out;
  }
  for(const [u,v] of representatives) walks[v].forEach((_,w)=>{
    byTriple.set(triple(u,v,w),products.push([u,v,w,multiply(u,v,w)]));
  });
  for(let u=0;u<g.n;u++) leaves.push([[u],[]]);
  for(let e=1;e<=g.m;e++){
    const forward=[], back=[];
    if(!kept.has(e)){
      const [u,v]=g.edge(e);
      const a=walks[u][v].length?comb(walks[u][v]):[u];
      const b=walks[v][u].length?comb(walks[v][u]):[v];
      cite(forward,1,5,e,a);
      // bar(e) -> bar(e) 1u -> bar(e) (a b) -> (bar(e) a) b -> ... -> b.
      cite(back,1,-3,[-e,[u]],-e);
      const ref=[3,0]; back.push(ref); steps++;
      deferred.push([ref,byTriple.get(triple(u,v,u))]);
      rotate(back,1,-1,-e,a,b);
      cite(back,5,-5,e,a);
      cite(back,2,4,[-e,e],[v]);
      cite(back,1,2,[[v],b],b);
    }
    leaves.push([e,forward],[-e,back]);
  }
  for(const [ref,id] of deferred) ref[1]=-basis.length-id;
  const cert={format:TABLE,graph:g.labels,forest,representatives,basis,products,leaves};
  // Return plain JSON without shared mutable subtrees. Size checks are repeated on replay.
  need(steps<=MAX_STEPS,'表中改写步数过多。');
  return copyJSON(snapshot(cert));
}

// Replayer: check acyclicity and spanning directly, without rebuilding the BFS forest.
function inspectForest(g,c) {
  need(Array.isArray(c.forest) && c.forest.length<g.n,'生成森林的边数错误。');
  const parent=Array.from({length:g.n},(_,i)=>i), kept=new Set();
  function root(i){while(parent[i]!==i)i=parent[i]; return i}
  for(const e of c.forest){
    need(atRow(e,g.m),'森林含非法边号。');
    const [u,v]=g.edge(e), a=root(u), b=root(v);
    need(a!==b,'森林含环或重用同一边。');
    parent[b]=a; kept.add(e);
  }
  for(let i=1;i<=g.m;i++) {
    const [u,v]=g.edge(i);
    need(root(u)===root(v),'森林漏掉连通分支中的顶点。');
  }
  const components=new Set(parent.map(root)).size;
  const R=Array.from({length:g.n},()=>[]), triples=[];
  let pos=0;
  need(Array.isArray(c.representatives),'缺少代表路。');
  for(let u=0;u<g.n;u++) for(let v=0;v<g.n;v++) if(root(u)===root(v)){
    const row=c.representatives[pos++]; tuple(row,3);
    const [a,b,t]=row;
    need(a===u && b===v && equal(treeInfo(g,t),[u,v]),'代表路端点或行号错误。');
    if(u===v) need(equal(t,[u]),'同点代表必须是空步。');
    else {
      let prev=0;
      (function visit(x){
        if(pair(x)){visit(x[0]);visit(x[1]);return}
        need(int(x) && kept.has(Math.abs(x)) && x!==-prev, '代表须为无折回的纯森林路。');
        prev=x;
      })(t);
    }
    R[u][v]=t;
    for(let w=0;w<g.n;w++) if(root(u)===root(w)) triples.push([u,v,w]);
  }
  tuple(c.representatives,pos);
  return {components,kept,R,triples};
}

function inspectBasis(g,c,R,kept) {
  need(Array.isArray(c.basis) && c.basis.length<=MAX_BASIS,'比较表缺失或过大。');
  const extra=new Set(), known=new Set();
  for(const rule of c.basis){
    tuple(rule,3);
    const [kind,P,Q]=rule;
    const [u,v]=treeInfo(g,P);
    need(equal(treeInfo(g,Q),[u,v]),'局部比较两端不同起讫。');
    const key=JSON.stringify([P,Q]);
    need(!known.has(key),'相同的局部比较重复声明。');
    known.add(key);
    if(kind===1){
      need(pair(P) && pair(P[0]) && equal(Q,[P[0][0],[P[0][1],P[1]]]),'重括号的三段不符。');
    } else if(kind===2 || kind===3){
      const k=kind-2;
      need(pair(P) && unit(P[k]) && equal(P[1-k],Q),'删去空步时动了另一段。');
    } else if(kind===4) {
      need(pair(P) && int(P[0]) && P[1]===-P[0] && equal(Q,[u]),'消去的两步没有紧邻互反。');
    } else {
      need(kind===5 && atRow(P,g.m) && !kept.has(P) && !extra.has(P) && equal(Q,R[u][v]),
        '只许把每条非森林正边同指定树路另作一次比较。');
      extra.add(P);
    }
  }
  need(extra.size===g.m-kept.size,'非森林边的比较未列全。');
  return extra.size;
}

// Replace precisely the cited subtree, leaving every sibling intact.
function replaceAt(t,pos,P,Q) {
  need(int(pos) && pos>0,'改写位置须为正整数。');
  const bits=pos.toString(2);
  function descend(x,i) {
    if(i===bits.length){need(equal(x,P),'引用与所选位置的原树不符。');return Q}
    need(pair(x),'改写位置越过叶。');
    return bits[i]==='0' ? [descend(x[0],i+1),x[1]] : [x[0],descend(x[1],i+1)];
  }
  return descend(t,1);
}
function inspectTable(graph,input) {
  const g=graphData(graph), c=snapshot(input);
  fields(c,['format','graph','forest','representatives','basis','products','leaves']);
  need(c.format===TABLE && equal(c.graph,g.labels),'表证书版本错误或图与题目不符。');
  const {components,kept,R,triples}=inspectForest(g,c);
  const rank=inspectBasis(g,c,R,kept);
  tuple(c.products,triples.length); tuple(c.leaves,g.n+2*g.m);
  const products=[], leaves=[], byTriple=new Map(), used=new Set();
  let steps=0;
  function checkRow(P,Q,ops,isLeaf){
    need(Array.isArray(ops) && (steps+=ops.length)<=MAX_STEPS,'改写步列缺少或过长。');
    // Both directions are actually replayed. References to products are disabled
    // until all primitive rows of the multiplication table have been checked.
    for(const sign of [1,-1]){
      let t=sign>0?P:Q;
      for(let i=0;i<ops.length;i++){
        const op=ops[sign>0?i:ops.length-1-i]; tuple(op,2);
        const [pos,ref]=op;
        need(int(ref) && ref!==0,'比较引用须为非零整数。');
        const id=Math.abs(ref);
        let A,B;
        if(id<=c.basis.length){
          const [kind,L,H]=c.basis[id-1];
          need(isLeaf || kind!==5,'树路乘法表不许调用额外比较。');
          A=L; B=H; used.add(id);
        } else {
          const index=id-c.basis.length;
          need(isLeaf && atRow(index,products.length),'不能调用未证乘法行或越界引用。');
          ({P:A,Q:B}=products[index-1]);
        }
        t=ref*sign>0?replaceAt(t,pos,A,B):replaceAt(t,pos,B,A);
        treeInfo(g,t);
      }
      need(equal(t,sign>0?Q:P),'改写没有到达所列代表。');
    }
    return {P,Q,ops};
  }
  triples.forEach(([u,v,w],i)=>{
    const row=c.products[i];tuple(row,4);
    need(row[0]===u && row[1]===v && row[2]===w,'乘法行缺少、重复或端点错误。');
    products.push(checkRow([R[u][v],R[v][w]],R[u][w],row[3],false));
    byTriple.set(triple(u,v,w),i+1);
  });
  for(let i=0;i<c.leaves.length;i++){
    const row=c.leaves[i];tuple(row,2);
    const e=i-g.n, expected=i<g.n?[i]:(e%2?-1:1)*(Math.floor(e/2)+1);
    need(equal(row[0],expected),'空步或有向步缺少、重复或次序错误。');
    const [u,v]=g.leaf(row[0]);
    leaves.push(checkRow(row[0],R[u][v],row[1],true));
  }
  need(used.size===c.basis.length,'表中含未用比较。');
  const stats={ok:true,vertices:g.n,edges:g.m,components,rank,representatives:c.representatives.length,
    products:products.length,leaves:leaves.length,structuralPairs:c.basis.length-rank,steps};
  return {g,c,R,products,leaves,byTriple,stats};
}
export function verifyForestProof(graph,cert) {
  return checked(()=>inspectTable(graph,cert).stats);
}

// Postorder calls to the two completed tables. The final signed calls give both routes.
export function proveForestRoutes(graph,cert,left,right) {
  const {g,byTriple}=inspectTable(graph,cert), calls=[];
  const L=snapshot(left), H=snapshot(right);
  need(equal(treeInfo(g,L,false),treeInfo(g,H,false)),'目标两路须同起讫。');
  function normalize(t) {
    if(!pair(t)){
      const [u,v]=g.leaf(t);
      const row=unit(t)?t[0]+1:g.n+2*Math.abs(t)-(t>0?1:0);
      return [u,v,calls.push([0,row])];
    }
    const [u,v,a]=normalize(t[0]), [,w,b]=normalize(t[1]);
    return [u,w,calls.push([1,a,b,byTriple.get(triple(u,v,w))])];
  }
  const a=normalize(L)[2], b=normalize(H)[2];
  return {format:QUERY,left:L,right:H,calls,forward:[a,-b],backward:[b,-a]};
}
function inspectQuery(table,left,right,proof) {
  const {g,leaves,products}=table, q=snapshot(proof);
  fields(q,['format','left','right','calls','forward','backward']);
  need(q.format===QUERY && equal(q.left,snapshot(left)) && equal(q.right,snapshot(right)),
    '目标树或路径证书的版本不符。');
  const [start,end]=treeInfo(g,q.left,false);
  need(equal([start,end],treeInfo(g,q.right,false)),'目标两路须同起讫。');
  need(Array.isArray(q.calls) && q.calls.length<=4*ROUTE-2,'调用表过大或缺失。');
  const nodes=[], used=new Set();
  function take(i) {
    need(atRow(i,nodes.length) && !used.has(i),'只能调用已完成且未被取走的子树。');
    used.add(i);return nodes[i-1];
  }
  for(const row of q.calls) {
    need(Array.isArray(row),'调用行格式错误。');
    if(row[0]===0) {
      tuple(row,2);need(atRow(row[1],leaves.length),'单步表行号不存在。');
      const {P,Q}=leaves[row[1]-1];
      nodes.push({P,Q,depth:0});
    } else {
      tuple(row,4);need(row[0]===1 && atRow(row[3],products.length),'乘法调用行错误。');
      const A=take(row[1]), B=take(row[2]), M=products[row[3]-1];
      need(equal([A.Q,B.Q],M.P),'乘法表的两支与实际子树的代表不符。');
      const depth=1+Math.max(A.depth,B.depth);
      need(depth<=96,'调用表超出树深上限。');
      nodes.push({P:[A.P,B.P],Q:M.Q,depth});
    }
  }
  tuple(q.forward,2);tuple(q.backward,2);
  const [i,neg]=q.forward;
  need(int(neg) && neg<0 && equal(q.backward,[-neg,-i]),'去回行的方向错误。');
  const A=take(i), B=take(-neg);
  need(used.size===nodes.length && equal(A.P,q.left) && equal(B.P,q.right) && equal(A.Q,B.Q),
    '调用表未完整复原两棵原树及其共同代表。');
  return {q,nodes,stats:{ok:true,start,end,representative:copyJSON(A.Q),calls:nodes.length}};
}
export function verifyForestRoutes(graph,cert,left,right,proof) {
  return checked(()=>inspectQuery(inspectTable(graph,cert),left,right,proof).stats);
}

// ShirLean rendering. The table checker establishes which additional comparisons
// are permitted. The generated source checks the actual terms, in both directions.
function render(table,query,selection) {
  const {g,c,products,leaves}=table;
  const pset=new Set(), lset=new Set(), basis=new Set();
  if(selection){
    const {kind,index}=selection;
    need((kind==='product' && atRow(index,products.length)) || (kind==='leaf' && atRow(index,leaves.length)),
      '请选择从 1 起的乘法行或单步行。');
    (kind==='leaf'?lset:pset).add(index);
  } else {
    need(products.length<=32 && c.basis.length<=44 && leaves.length<=32,
      '整表超出单稿范围，请用 forestShirRow 选取一行。');
    products.forEach((_,i)=>pset.add(i+1)); leaves.forEach((_,i)=>lset.add(i+1));
  }
  function requires(row) {
    for(const [,k] of row.ops){
      const j=Math.abs(k);
      if(j>c.basis.length) pset.add(j-c.basis.length);
      else basis.add(j);
    }
  }
  for(const i of lset) requires(leaves[i-1]);
  for(const i of pset) requires(products[i-1]);
  need(basis.size<=44 && pset.size<=32,'该行依赖过多，请选更短的一行。');
  const lines=[], width=new Map(), cache=new Map(), edgeNames=new Map(), vertexNames=new Map();
  const local=new Map(), mult=new Map(), atom=new Map();
  function emit(s) {
    need(lines.length<800,'原稿过长，请缩短路径或只选一行。');
    lines.push(s);
  }
  function bind(id,rhs,size=id.length) {
    need(size<=3800,'复合展开后过长，请缩短路径或只选一行。');
    emit('let '+id+' = '+rhs); width.set(id,size); return id;
  }
  function term(rhs,size) {
    if(!cache.has(rhs)) cache.set(rhs,bind('t'+(cache.size+1),rhs,size));
    return cache.get(rhs);
  }
  const lift=a=>term('identity('+a+')',width.get(a)+10);
  const join=(a,b,k=1)=>term('compose('+b+','+a+(k===2?',axis=2':'')+')',width.get(a)+width.get(b)+22);
  function vertex(u) {
    if(!vertexNames.has(u)) vertexNames.set(u,bind('v'+u,u===0?'identity(z)':'arrow(z,z)',u===0?11:('v'+u).length));
    return vertexNames.get(u);
  }
  function edge(e) {
    const k=Math.abs(e);
    if(!edgeNames.has(k)){
      const [u,v]=g.edge(k), a=vertex(u), b=vertex(v);
      emit('prove parallel('+a+','+b+')');
      edgeNames.set(k,[bind('e'+k,'arrow('+a+','+b+')'),bind('b'+k,'arrow('+b+','+a+')')]);
    }
    return edgeNames.get(k)[e>0?0:1];
  }
  const tree=t=>pair(t)?join(tree(t[0]),tree(t[1])):unit(t)?lift(vertex(t[0])):edge(t);
  const show=(h,P,Q)=>emit('prove boundary('+h+','+P+','+Q+')');
  function report(label,P,Q,h) {
    const a=tree(P), b=tree(Q);
    emit('// '+label+'，按去、回两向核对。');
    show(h[0],a,b); show(h[1],b,a);
    return h;
  }
  emit('// SM78 有向边 e 与反向边 b 各自添名。树上先行的支在 compose 中写在右边。');
  emit(selection?'// 所选行与所需的乘法行、局部比较。其余表项另核。':
    '// 完整的单步表和代表相乘表。第零个顶点用已有的提升，其余顶点同在 z 上。');
  bind('z','cell()');
  if(!selection){
    for(let i=0;i<g.n;i++) vertex(i);
    for(let i=1;i<=g.m;i++) edge(i);
  }
  for(const i of [...basis].sort((a,b)=>a-b)){
    const [kind,P,Q]=c.basis[i-1], a=tree(P), b=tree(Q);
    emit('// 比较 '+i+'　'+['','重括号','左空步','右空步','相邻往返','非树正边与树路'][kind]);
    emit('prove parallel('+a+','+b+')');
    const pos=bind('h'+i,'arrow('+a+','+b+')'), neg=bind('k'+i,'arrow('+b+','+a+')');
    local.set(i,[pos,neg]);
  }
  function inside(t,pos,h) {
    const bits=pos.toString(2);
    function up(x,i){
      if(i===bits.length) return h;
      const k=Number(bits[i]), fixed=lift(tree(x[1-k]));
      return up(x[k],i+1).map(step=>k?join(fixed,step,2):join(step,fixed,2));
    }
    return up(t,1);
  }
  function derive(row,label) {
    let t=row.P, chain;
    for(const [pos,ref] of row.ops) {
      const i=Math.abs(ref), j=i-c.basis.length;
      const h=j>0?mult.get(j):local.get(i);
      const [A,B]=j>0?[products[j-1].P,products[j-1].Q]:c.basis[i-1].slice(1);
      const next=inside(t,pos,ref>0?h:[h[1],h[0]]);
      chain=chain?[join(chain[0],next[0]),join(next[1],chain[1])]:next;
      t=ref>0?replaceAt(t,pos,A,B):replaceAt(t,pos,B,A);
    }
    if(!chain){const e=lift(tree(t));chain=[e,e]}
    return report(label,row.P,row.Q,chain);
  }
  for(const i of [...pset].sort((a,b)=>a-b)) mult.set(i,derive(products[i-1],'乘法行 '+i));
  for(const i of lset) atom.set(i,derive(leaves[i-1],'单步行 '+i));
  if(query){
    const {q,nodes}=query, pairs=[];
    q.calls.forEach((row,k)=>{
      if(row[0]===0){pairs.push(atom.get(row[1]));return}
      const A=pairs[row[1]-1], B=pairs[row[2]-1], M=mult.get(row[3]);
      const h=[join(join(A[0],B[0],2),M[0]),join(M[1],join(A[1],B[1],2))];
      pairs.push(report('子树 '+(k+1),nodes[k].P,nodes[k].Q,h));
    });
    const [i,neg]=q.forward, left=pairs[i-1], right=pairs[-neg-1];
    report('目标两路',q.left,q.right,[join(left[0],right[1]),join(right[0],left[1])]);
  }
  const src=lines.join('\n')+'\n';
  need(src.length<=60000,'原稿过长，请缩短路径或只选一行。');
  return src;
}
export function forestShirSource(graph,cert,proof=null) {
  const table=inspectTable(graph,cert);
  const safe=proof===null?null:snapshot(proof);
  const query=safe===null?null:inspectQuery(table,safe.left,safe.right,safe);
  return render(table,query,null);
}
export function forestShirRow(graph,cert,kind,index) {
  return render(inspectTable(graph,cert),null,{kind,index});
}

// Verify once, then materialize only one self-contained ShirLean source at a time.
// A size limit on one source must never silently drop that row or the remaining ones.
export function* forestShirRows(graph,cert) {
  const table=inspectTable(graph,cert);
  for(const [kind,rows] of [['product',table.products],['leaf',table.leaves]]){
    for(let index=1;index<=rows.length;index++){
      let result;
      try { result={kind,index,source:render(table,null,{kind,index})}; }
      catch(e) {
        if(!(e instanceof Problem)) throw e;
        result={kind,index,error:e.message};
      }
      yield result;
    }
  }
}
