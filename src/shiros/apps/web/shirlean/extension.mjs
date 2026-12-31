// On-demand version of the extension in 1.1.267. The older cells are never
// identified or renumbered. A concrete finite query uses only finitely many
// lower axes. This explorer is deliberately absent from certificate replay.
import {Budget,Issue,LIMITS,limit} from './core.mjs';
import {indexTable} from './kernel.mjs';

function count(k) {
  if (!Number.isSafeInteger(k) || k < 0 || k > LIMITS.axis)
    throw new Issue('limit','轴数应在 0 到 ' + LIMITS.axis + ' 之间');
  return k;
}

export function extendModel(model) {
  const table = structuredClone(model);
  const budget = new Budget();
  const {cell,I,M,key,face} = indexTable(table,budget);
  const {faces,lifts,products} = table;

  function fresh(a,b) {
    if (faces[a][0] !== faces[b][0] || faces[a][1] !== faces[b][1])
      throw new Issue('model','新胞的两面不平行');
    // One face pair and one operation row are added together.
    budget.record(2);
    faces.push([a,b]);
    return faces.length-1;
  }
  function identity(x,times=1) {
    cell(x);
    for (let i=count(times); i; i--) {
      if (!I.has(x)) {
        const id = fresh(x,x);
        I.set(x,id);
        lifts.push([x,id]);
      }
      x = I.get(x);
    }
    return x;
  }
  function compose(y,x,axis=1) {
    cell(x); cell(y); count(axis);
    budget.spend(1+axis);
    if (face(y,0,axis) !== face(x,1,axis)) return null;
    if (!axis) return x;
    const id = key(axis,y,x);
    if (M.has(id)) return M.get(id);
    // Each recursive call decreases the axis. The globular equations imply
    // both lower guards, and make the outputs of the two calls parallel.
    const [sy,ty] = faces[y], [sx,tx] = faces[x];
    const a = axis === 1 ? sx : compose(sy,sx,axis-1);
    const b = axis === 1 ? ty : compose(ty,tx,axis-1);
    if (a === null || b === null) throw new Issue('model','低一轴的复合无法形成');
    const z = fresh(a,b);
    M.set(id,z);
    products.push([axis,y,x,z]);
    return z;
  }
  return Object.freeze({
    source:(x,n=1) => face(cell(x),0,count(n)),
    target:(x,n=1) => face(cell(x),1,count(n)),
    identity, compose,
    get size() { return faces.length; },
    snapshot() {
      // Recheck the entire enlarged table, including each lower operation.
      indexTable(table,new Budget());
      return structuredClone(table);
    }
  });
}

// Read the same pair of distinguished values after a further construction.
// Its k-fold source recovers the input. This check is independent of the
// original proof status and never alters the certificate's assignment.
export function extendPair(model,left,right,k=2) {
  if (k === 0) limit('试算需要正的轴数');
  const m = extendModel(model);
  const start = m.size;
  const results = [left,right].map(x => {
    const u = m.identity(x,k);
    const w = m.compose(u,u,k);
    if (w === null || m.source(w,k) !== x || m.target(w,k) !== x)
      throw new Issue('model','扩张未能保留主层边界');
    return [x,u,w,m.source(w,k)];
  });
  m.snapshot();
  return {start, size:m.size, results};
}
