// Untrusted proof search for 1.1.262–268. Nothing from this file is required
// to replay a document. Edges are witnesses, not merely union-find parents.
import { limit } from './core.mjs';
import { findArrow } from './arrow-search.mjs';

class Forest {
  constructor(size, kind, budget) {
    this.kind = kind;
    this.budget = budget;
    this.parent = Array.from({length:size}, (_, i) => i);
    this.size = new Int32Array(size).fill(1);
    this.edges = Array.from({length:size}, () => []);
  }
  root(i) {
    while (i !== this.parent[i]) i = this.parent[i] = this.parent[this.parent[i]];
    return i;
  }
  join(a,b,witness) {
    let u = this.root(a), v = this.root(b);
    if (u === v) return false;
    if (this.size[u] < this.size[v]) [u,v] = [v,u];
    this.parent[v] = u;
    this.size[u] += this.size[v];
    this.edges[a].push([b,witness,false]);
    this.edges[b].push([a,witness,true]);
    return true;
  }
  path(a,b) {
    if (a === b) return [this.kind === 'E' ? 'refl' : 'same', a];
    const prev = new Map([[a,null]]), todo = [a];
    for (let i = 0; i < todo.length && !prev.has(b); i++) {
      this.budget.spend(this.edges[todo[i]].length + 1);
      for (const [z, proof, flip] of this.edges[todo[i]]) {
        if (prev.has(z)) continue;
        prev.set(z, [todo[i], proof, flip]);
        todo.push(z);
        if (z === b) break;
      }
    }
    let rest;
    for (let i = b; i !== a;) {
      const [j, proof, flip] = prev.get(i);
      const step = flip ? ['sym', proof] : proof;
      rest = rest ? ['trans', step, rest] : step;
      i = j;
    }
    return rest;
  }
}

// Share subproofs, emit premises first, omit edges unrelated to the goal.
// Iterative because a long presentation can give a very deep proof.
function emit(last, budget) {
  const code = [], ids = new Map(), stack = [last];
  while (stack.length) {
    budget.spend();
    const p = stack.at(-1);
    const child = p.find(x => Array.isArray(x) && !ids.has(x));
    if (child) { stack.push(child); continue; }
    if (code.length >= budget.instructions) limit('推导记录过长');
    ids.set(p, code.length);
    code.push(p.map(x => Array.isArray(x) ? ids.get(x) : x));
    stack.pop();
  }
  return {proof:code};
}

// 1.1.266. Give every E-class its two faces according to its P-class.
// Only missing faces are filled by the extra cell 0. I and M remain partial.
function model(f, E, P) {
  const ids = new Map(), facesByP = new Map();
  function id(z) {
    const e = E.root(z);
    if (!ids.has(e)) ids.set(e, ids.size + 1);
    return ids.get(e);
  }
  for (let i = 0; i < f.D.length; i++) id(i);
  for (const [x,a,b] of f.B) facesByP.set(P.root(x), [id(a),id(b)]);
  const faces = [[0,0]];
  for (const e of ids.keys()) faces.push(facesByP.get(P.root(e)) || [0,0]);
  const lifts = new Map(), products = new Map();
  for (const [x,z] of f.J) lifts.set(id(x), [id(x),id(z)]);
  for (const [k,y,x,z] of f.M) {
    const key = [k,id(y),id(x)];
    products.set(key.join(':'), [...key,id(z)]);
  }
  const table={faces,names:f.N.map(([,x]) => id(x)),
    lifts:Array.from(lifts.values()), products:Array.from(products.values())};
  if(f.query==='arrow')return findArrow(f,table,f.D.map((_,i)=>id(i)));
  return {model:table};
}

function compare(rows, key, visit, budget) {
  const first = new Map();
  budget.spend(rows.length);
  for (let j = 0; j < rows.length; j++) {
    const k = key(rows[j]), i = first.get(k);
    if (i === undefined) first.set(k,j);
    else visit(i,j);
  }
}

export function solve(f) {
  const { B, J, M, D, H, G, left, right, budget } = f;
  const E = new Forest(D.length,'E',budget), P = new Forest(D.length,'P',budget);
  let changed;
  function equal(a,b,proof) {
    if (E.join(a,b,proof)) {
      P.join(a,b,['forget',proof]);
      changed = true;
    }
  }
  H.forEach(([a,b],i) => equal(a,b,['hyp',i]));
  G.forEach(([a,b],i) => equal(a,b,['formed',i]));
  B.forEach(([,a,b],i) => P.join(a,b,['globe',i]));
  do {
    changed = false;
    if (f.query!=='arrow' && E.root(left) === E.root(right)) break;
    compare(B, ([x]) => P.root(x), (i,j) => {
      const [x,a,b] = B[i], [y,c,d] = B[j];
      if (E.root(a) !== E.root(c)) equal(a,c,['source',P.path(x,y),i,j]);
      if (E.root(b) !== E.root(d)) equal(b,d,['target',P.path(x,y),i,j]);
    }, budget);
    compare(J, ([x]) => E.root(x), (i,j) => {
      const [x,a] = J[i], [y,b] = J[j];
      if (E.root(a) !== E.root(b)) equal(a,b,['I', E.path(x,y),i,j]);
    }, budget);
    compare(M, ([k,y,x]) => k + ':' + E.root(y) + ':' + E.root(x), (i,j) => {
      const [,y,x,a] = M[i], [,v,u,b] = M[j];
      if (E.root(a) !== E.root(b)) equal(a,b,['M',E.path(y,v),E.path(x,u),i,j]);
    }, budget);
  } while (changed);
  if(f.query==='arrow')return model(f,E,P);
  return E.root(left) === E.root(right)
    ? emit(E.path(left,right),budget)
    : model(f,E,P);
}
