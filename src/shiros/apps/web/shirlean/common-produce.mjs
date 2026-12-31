// Read selected finite addresses of the constructions in core-common-candidate,
// core-keep-candidate and core-root-candidate-test. The source elaborator has
// already checked the boundary presentation and the supplied witness graph.
import {Issue,limit} from './core.mjs';
import {prepareProducerInputs} from './lazy-common-produce.mjs';

const operations = new Set(['common','keepLeft','keepRight','transport','compare']);

function requireTerm(id, role) {
  if (id == null) throw new Issue('insufficient', '缺少' + role);
  if (!Number.isSafeInteger(id) || id < 0) throw new Issue('syntax','无效的' + role + '编号');
  return id;
}

// A state denotes a parenthesised expression WITH its witnesses. In particular,
// two occurrences of one term may carry different witnesses. Only the specified
// structural witnesses are memoised solely by their exact term.
function expressionReader(session,graded) {
  const given = new WeakMap(), structural = new Map(), joins = new Map();
  let serial = 0;
  function state(kind, main, data) {
    session.spend();
    return {kind, id: serial++, main: requireTerm(main,'主胞'), data, candidate: null, children: null};
  }
  function input(tree) {
    if (tree == null) throw new Issue('insufficient','缺少所需的输入后继');
    if (!given.has(tree)) given.set(tree, state('input',tree.main,tree));
    return given.get(tree);
  }
  function specified(main) {
    if (!structural.has(main)) structural.set(main,state('struct',main,null));
    return structural.get(main);
  }
  const unit = u => specified(session.I(u));
  const comparison = (kind,k,args) => specified(session.K(kind,k,args));
  function product(k,y,x) {
    const key = k+':'+y.id+':'+x.id;
    if (!joins.has(key)) {
      joins.set(key,state('product',session.M(k,y.main,x.main),{k,y,x}));
    }
    return joins.get(key);
  }
  const first = (y,x) => product(1,y,x);
  const second = (y,x) => product(2,y,x);

  // P,Q below are witness states, not bare contraction terms.
  function leftContraction(k,x,y,p,q,P,Q) {
    const args = [x,y,p,q];
    const K = comparison('joinK',k,args), H = comparison('joinH',k,args);
    if (k === 1) {
      const M = second(second(unit(p),Q),unit(x));
      return first(P,first(H,first(M,K)));
    }
    return first(H,first(product(k+1,Q,P),K));
  }

  function finish(v,full) {
    const d = v.data;
    let left,right;
    switch (v.kind) {
      case 'supply': {
        // The supplier knows the exact main before any head is requested.
        // Even a reversal needing only its candidate records the whole head.
        const h = d();
        v.candidate = requireTerm(h.candidate,'完整输入的反向候选');
        left = h.left;
        right = h.right;
        full = true;
        break;
      }
      case 'input':
        v.candidate = requireTerm(d.candidate,'输入见证的反向候选');
        if (full) {
          left = input(d.left);
          right = input(d.right);
        }
        break;
      case 'struct': {
        const h = v.data ??= session.struct(v.main);
        v.candidate = requireTerm(h.candidate,'结构比较的反向候选');
        if (full) {
          left = specified(h.left);
          right = specified(h.right);
        }
        break;
      }
      case 'product': {
        const {k,x,y} = d;
        const a = x.main, b = y.main, p = x.candidate, q = y.candidate;
        v.candidate ??= k === 1 ? session.M(1,p,q) : session.M(k,q,p);
        if (full) {
          const [P,P1] = x.children, [Q,Q1] = y.children;
          left = leftContraction(k,a,b,p,q,P,Q);
          right = k === 1
            ? leftContraction(1,q,p,b,a,Q1,P1)
            : leftContraction(k,p,q,a,b,P1,Q1);
        }
        break;
      }
      case 'flip':
        v.candidate = d.main;
        if (full) [right,left] = d.children; // exchange only the first letter
        break;
      case 'root':
        v.candidate = d.candidate;
        if (full) ({left,right} = d);
        break;
    }
    if (graded) {
      // A reversed leaf can be used for its candidate alone at the bottom cut.
      // Its layer must agree even when there is no complete head to check.
      const d = session.dim(v.main);
      if (!Number.isSafeInteger(d) || d < 1 || session.dim(v.candidate) !== d)
        throw new Issue('weak','主胞与反向候选须在同一正层');
      if (full) {
        if (!Number.isSafeInteger(d+1)) limit('后继主胞的层号超出安全整数范围');
        if (session.dim(left.main) !== d+1 || session.dim(right.main) !== d+1)
          throw new Issue('weak','左右收缩须比主胞高一层');
      }
    }
    if (full) {
      session.assertHead({main:v.main,candidate:v.candidate,left:left.main,right:right.main});
      v.children = [left,right];
    }
  }

  // Same-address dependencies descend through proper subexpressions. Reaching
  // a supplied leaf never follows its graph recursively, even for a closed loop.
  function read(v,full) {
    const stack = [v];
    while (stack.length) {
      session.spend();
      const a = stack.at(-1);
      const ready = z => full ? z.children !== null : z.candidate !== null;
      if (ready(a)) { stack.pop(); continue; }
      if (a.kind === 'product') {
        if (!ready(a.data.x)) { stack.push(a.data.x); continue; }
        if (!ready(a.data.y)) { stack.push(a.data.y); continue; }
      }
      if (a.kind === 'flip' && full && !ready(a.data)) {
        stack.push(a.data);
        continue;
      }
      finish(a,full);
      stack.pop();
    }
    return v;
  }
  function flip(v) {
    // At depth zero only the candidate is required, not either successor.
    return state('flip',read(v,false).candidate,v);
  }
  function root(r) {
    const {operation,x,y,z,u} = r;
    const sources = r.lazy ? prepareProducerInputs(session,r,{
      supply:(main,force)=>state('supply',main,force),
      specified,first,flip,head:v=>read(v,true)
    }) : null;
    const source = key => sources ? sources[key] : input(r[key]);
    if (r.n === -1) return state('root',x,null);
    function original(key,candidate) {
      const v = read(source(key),true);
      if (v.main !== x || v.candidate !== candidate)
        throw new Issue('syntax','原见证的根主胞和候选须与题设逐字相同');
      return v.children;
    }
    const node = (candidate,left,right) => state('root',x,{candidate,left,right});
    if (operation === 'transport') {
      const [L,R] = original('base',y);
      const S = source('S'), Ix = unit(x);
      return node(u,first(L,second(S,Ix)),first(R,second(Ix,S)));
    }
    const compare = operation === 'compare';
    const a = compare ? u : y, b = compare ? y : z;
    const L = compare ? original('other',a)[0] : source('L');
    const R = compare ? original('base',b)[1] : source('R');
    const omega = kind => comparison(kind,1,[x,a,b]);
    const P = first(omega('omegaJ'),second(unit(a),R));
    const Q = first(omega('omegaH'),first(second(L,unit(b)),omega('omegaK')));
    if (compare) return first(Q,flip(P));
    const Ix = unit(x);
    if (operation === 'keepLeft') {
      const D = first(Q,flip(P));
      return node(y,L,first(R,second(Ix,D)));
    }
    if (operation === 'keepRight') {
      const C = first(P,flip(Q));
      return node(z,first(L,second(C,Ix)),R);
    }
    const m = session.M(1,y,session.M(1,x,z));
    return node(m,first(L,second(P,Ix)),first(R,second(Ix,Q)));
  }
  return {root,read};
}

export function generateCommon(session,request) {
  const {operation,n,addresses} = request;
  if (!operations.has(operation)) throw new Issue('syntax','未知的共用候选构造');
  const depth = operation === 'compare' ? n : n+1;
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(depth) || depth < 0)
    throw new Issue('syntax','截断深度超出范围');
  if (!Array.isArray(addresses) || !addresses.length)
    throw new Issue('syntax','须指定至少一个地址');
  for (const path of addresses) {
    if (typeof path !== 'string' || path.length > depth || /[^LR]/u.test(path))
      throw new Issue('syntax','地址不在所给截断内');
    session.spend(1+path.length);
  }

  const graded = request.graded === true;
  // compare reads a comparison u → y, one layer above the original x.
  // A main-only query (including cut 0) has no head to infer this from.
  const d = graded ? session.dim(request.x) : null;
  const rootDim = graded ? d + Number(operation === 'compare') : null;
  if (graded) {
    const third = operation === 'compare' || operation === 'transport' ? request.u : request.z;
    if (!Number.isSafeInteger(d) || d < 1 || session.dim(request.y) !== d || session.dim(third) !== d)
      throw new Issue('weak','根主胞及两个反向候选须在同一正层');
    if (!Number.isSafeInteger(rootDim + depth)) limit('截断所需的层号超出安全整数范围');
  }
  const reader = expressionReader(session,graded);
  const root = reader.root(request);
  const roots = [];
  for (const address of addresses) {
    let v = root;
    for (const side of address) {
      v = reader.read(v,true).children[side === 'L' ? 0 : 1];
    }
    if (graded && session.dim(v.main) !== rootDim + address.length)
      throw new Issue('weak','所读主胞的层号与地址不符');
    roots.push(v.main);
    if (address.length < depth) {
      reader.read(v,true);
      roots.push(v.candidate,v.children[0].main,v.children[1].main);
    }
  }

  const dag = session.export(roots);
  let i = 0;
  const readings = addresses.map(address => {
    const main = dag.roots[i++];
    if (address.length === depth) return {address,main};
    const candidate = dag.roots[i++], left = dag.roots[i++], right = dag.roots[i++];
    return {address,main,candidate,left,right};
  });
  return {depth,readings,dag};
}
