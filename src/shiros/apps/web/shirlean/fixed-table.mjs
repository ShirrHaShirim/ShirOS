// SM35.3 / 1.1.264. Input is the formed presentation fragment with the same
// old name at both ends. Close every record, even though the goal is reflexive.
// The only state shared with the caller is the work budget.
function partition(n,budget) {
  // A root stores the negative size. Joining by size bounds the path length.
  const parent = new Int32Array(n).fill(-1);
  function root(i) {
    while (parent[i] >= 0) {
      budget.spend();
      i = parent[i];
    }
    return i;
  }
  function join(i,j) {
    let a = root(i), b = root(j);
    if (a === b) return false;
    if (parent[a] > parent[b]) [a,b] = [b,a];
    parent[a] += parent[b];
    parent[b] = a;
    return true;
  }
  return {root,join};
}

export function fixedTable(f) {
  const {D,H,G,B,J,M,N,budget} = f;
  const n = D.length;
  budget.spend(2*n+H.length+G.length+B.length);
  const E = partition(n,budget), P = partition(n,budget);
  let changed;
  function equal(a,b) {
    if (E.join(a,b)) {
      P.join(a,b);
      changed = true;
    }
  }
  for (const [a,b] of H) equal(a,b);
  for (const [a,b] of G) equal(a,b);
  for (const [,a,b] of B) P.join(a,b);

  // Each pass compares records with the first one at the same input.
  // Merges can make more keys coincide, so rebuild the maps after any merge.
  // Every changing pass strictly decreases the number of E classes.
  do {
    budget.spend(1+B.length+J.length+M.length);
    changed = false;
    const faces = new Map(), lifts = new Map(), products = new Map();
    for (const [z,a,b] of B) {
      const p = P.root(z), pair = faces.get(p);
      if (pair) {
        equal(a,pair[0]);
        equal(b,pair[1]);
      } else faces.set(p,[a,b]);
    }
    for (const [x,z] of J) {
      const a = E.root(x);
      if (lifts.has(a)) equal(z,lifts.get(a));
      else lifts.set(a,z);
    }
    for (const [k,y,x,z] of M) {
      const key = k+':'+E.root(y)+':'+E.root(x);
      if (products.has(key)) equal(z,products.get(key));
      else products.set(key,z);
    }
  } while (changed);

  // Number each quotient independently in order of first occurrence in D.
  budget.spend(3*n+N.length+B.length+J.length+M.length);
  const classes = new Map(), parallel = new Map(), terms = [], groups = [];
  for (let i=0; i<n; i++) {
    const e = E.root(i);
    if (!classes.has(e)) {
      const p = P.root(i);
      if (!parallel.has(p)) parallel.set(p,parallel.size);
      classes.set(e,classes.size);
      groups.push(parallel.get(p));
    }
    terms.push(classes.get(e));
  }
  const names = N.map(([name,x]) => [name,terms[x]]);
  const boundary = [];
  for (const [z,a,b] of B) boundary[groups[terms[z]]] = [terms[a],terms[b]];
  // An unrecorded P class has its own two fresh faces at every depth.
  const faces = groups.map(p => boundary[p]?.slice() ?? null);

  // A product can introduce lower-axis records before a later literal in D.
  // Visit operations by their original term number before removing duplicates.
  // In fragment(), a literal slot z has one syntactic root and operands.
  // Index by z, not terms[z], so a class keeps all its decompositions.
  const byTerm = [], seen = new Set(), lifts = [], products = [];
  for (const [x,z] of J) byTerm[z] = [terms[x],terms[z]];
  for (const [k,y,x,z] of M) byTerm[z] = [k,terms[y],terms[x],terms[z]];
  for (const row of byTerm) {
    if (!row) continue;
    const key = row.join(':');
    if (seen.has(key)) continue;
    seen.add(key);
    (row.length === 2 ? lifts : products).push(row);
  }
  return {names,faces,groups,lifts,products,terms};
}
