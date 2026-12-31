// Planner for the positive face-reading calculus. The separately importable
// checker needs only one finite path and two explicit calls per output node.
import { Issue, limit } from './core.mjs';
import { check } from './ground-check.mjs';
import { TRANSFORM, NO_READING, verifyReadingDecision, attempt, compile, copyJSON, prepare, unsupported,
  verifyTransform } from './tree-transform-kernel.mjs';
export { readTree, verifyRead, verifyTransform, readPrefixes, verifyPrefixes, verifyReadingDecision } from './tree-transform-kernel.mjs';

const faces = ['source','target'];
const directions = ['L','R'];

function findPlans(ctx,decision) {
  const {graph,root,settings} = ctx;
  const incoming = new Map([[root.id,[]]]);
  let K = 1;
  for (const id of incoming.keys()) {
    const row = graph.get(id);
    row.sides.forEach((s,side) => {
      K = Math.max(K,s.k);
      s.targets.forEach((t,slot) => {
        if (!incoming.has(t)) incoming.set(t,[]);
        incoming.get(t).push({id,side,dir:s.side,slot,j:Math.ceil(slot/2),k:s.k});
      });
    });
  }
  const q = incoming.size;
  const number = new Map(Array.from(incoming.keys(),(id,i) => [id,i]));
  const key = (id,m,face) => q*(m ? 2*m-1+Number(face === 'target') : 0) + number.get(id);
  const code = p => key(p.id,p.depth,p.face);
  const start = code(root);
  const universe = new Set([start]);
  const heads = [];
  for (const id of incoming.keys()) {
    for (let m=0; m<K; m++) for (const face of m ? faces : ['source'])
      universe.add(key(id,m,face));
    const h = graph.get(id);
    if (!h.same || h.sides.length !== 2 || h.sides[0].k !== h.sides[1].k) continue;
    const depth = h.sides[0].k - 1;
    for (const face of depth ? faces : ['source']) heads.push({id,depth,face});
  }
  function select(p,dir,active) {
    const s = graph.get(p.id).sides.find(t => t.side === dir);
    const direct = p.depth ? 2*p.depth-Number(p.face === 'source') : 0;
    if (active.has(key(s.targets[direct],0,'source'))) return {slot:direct,face:'source'};
    if (p.face === 'source') {
      for (let slot=0; slot<2*p.depth-1; slot++) {
        const depth = p.depth - Math.ceil(slot/2);
        for (const face of faces) if (active.has(key(s.targets[slot],depth,face))) return {slot,face};
      }
    }
    return null;
  }
  // Greatest fixed point on the entries, least fixed point on finite moves
  // inside each round. Reverse BFS cannot certify a cycle made of moves alone.
  function solve(height) {
    const certify = decision && height === high;
    const count = q*(2*height+1);
    const ranks = certify && count <= 65536 ? new Uint16Array(count) : null;
    let active = universe;
    for (let round=1;;round++) {
      const seen = new Map(), next = new Set();
      function enqueue(p,reason) {
        const n = code(p);
        if (seen.has(n)) return;
        if (seen.size >= 65536) limit('本轮移步图过大');
        seen.set(n,{p,...reason});
        if (active.has(n)) next.add(n);
      }
      for (const p of heads) {
        settings.spend(4*(p.depth+1));
        const branches = directions.map(dir => select(p,dir,active));
        if (branches.every(Boolean)) enqueue(p,{branches});
      }
      for (const [to,{p}] of seen) {
        if (p.depth < 2) continue;
        for (const e of incoming.get(p.id)) {
          settings.spend();
          const depth = p.depth-1+e.j;
          if (depth < e.k || depth > height) continue;
          const face = e.k === depth ? (e.dir === 'L' ? 'source' : 'target') : p.face;
          enqueue({id:e.id,depth,face},{to,step:{side:e.side,slot:e.slot,face:p.face}});
        }
      }
      // A nonzero label denotes the first round in which all finite
      // moves to an admissible head failed, including on non-entry nodes.
      if (ranks) {
        settings.spend(count);
        for (let n=0; n<count; n++) if (!ranks[n] && !seen.has(n)) ranks[n] = round;
      }
      if (!next.has(start)) {
        if (!certify) return null;
        if (!ranks) limit('逐项排除表过大');
        return {ranks:Array.from(ranks)};
      }
      if (next.size === active.size) {
        return (i,p) => {
          const moves = [];
          let node = seen.get(code(p));
          while (node && !node.branches) {
            settings.spend();
            moves.push(node.step);
            node = seen.get(node.to);
          }
          if (!node) throw new Issue('unknown','未能还原有限移步');
          return {moves,branches:node.branches};
        };
      }
      active = next;
    }
  }
  // Try small successful proofs early. Above K an ascent is at most 1
  // and a descent at most K-2. A shortest segment needs at most q²(K-2)
  // further levels above max(K,m0).
  const low = Math.max(K,root.depth);
  const high = low+q*q*Math.max(0,K-2);
  for (let height=low;; height=Math.min(high,2*height)) {
    const plan = solve(height);
    if (plan) return plan;
    if (height === high) unsupported('这份输入在所选位置没有符合当前深面读法的方案');
  }
}

function generate(input,rule,options,decision) {
  return attempt(options,settings => {
    const q = copyJSON(input,settings.maxBytes), r = copyJSON(rule,settings.maxBytes);
    if (decision && (r?.kind !== 'faces' || Object.hasOwn(r,'plans')))
      throw new Issue('tree-input','可读性判断只接受未指定方案的深面入口');
    const ctx = prepare(q,r,settings);
    const planner = r.kind === 'faces' && !r.plans ? findPlans(ctx,decision) : null;
    if (planner?.ranks) {
      const certificate = {format:NO_READING,input:q,rule:r,ranks:planner.ranks};
      return verifyReadingDecision(q,r,certificate,options);
    }
    const {source,treeName,trace} = compile(ctx,planner);
    const proof = check(source);
    if (!proof.ok)
      throw new Issue(proof.issue.code === 'limit' ? 'limit' : 'unknown',
        '未能生成标准图的等式证明。'+proof.issue.message,proof.issue);
    const output = {source,treeName,certificate:proof.certificate};
    const certificate = {format:TRANSFORM,input:q,rule:r,trace,output};
    return decision ? verifyReadingDecision(q,r,certificate,options) : verifyTransform(q,r,certificate,options);
  });
}
export function decideReading(input,rule,options={}) {
  return generate(input,rule,options,true);
}
export function transformTree(input,rule,options={}) {
  return generate(input,rule,options,false);
}
export function extract123(input,face='source',options={}) {
  return transformTree(input,{kind:'extract123',face},options);
}
