// Independent positions P_k in 1.1.45 and 1.1.61 are 0,1-,1+,2-,2+,... .
// The recursion on all face words therefore reduces to a triangular table.
import { Issue, LIMITS, limit } from './core.mjs';

export function cylinder(ctx, k, u, v, h, label = '比较筒') {
  if (!Number.isSafeInteger(k) || k < 1 || k > LIMITS.cylinder || h.length !== 2*k-1)
    throw new Issue('cylinder','比较筒的位置数量或阶数不符');
  const op = (a,t,n) => ctx.pool.unary(a,t,n);
  for (const dir of ['s','t']) {
    ctx.equal(op(dir,u,k), op(dir,v,k), label + ' · ' + k + ' 重' + (dir === 's' ? '源' : '靶'));
  }
  for (let d = k-1; d >= 0; d--) {
    for (const dir of d ? ['s','t'] : ['s']) {
      const slot = d === 0 ? 0 : 2*d - (dir === 's' ? 1 : 0);
      const place = label + ' · ' + (d === 0 ? '顶胞' : d + (dir === 's' ? '−' : '+') + ' 面');
      let a = op(dir,u,d), b = op(dir,v,d);
      for (let i = k-d-1; i >= 1; i--) {
        a = ctx.compose(op('I', h[2*(d+i)], i-1), i, a, place);
        b = ctx.compose(b, i, op('I', h[2*(d+i)-1], i-1), place);
      }
      ctx.type(h[slot], a, b, place);
    }
  }
}

// A finite state *witness*, not a finite truncation and not a general inverse
// search. Unfolding along each finite address gives compatible choices (1.1.64).
export function closeTree(ctx, block) {
  const { start, states } = block;
  if (!states.has(start.name)) throw new Issue('tree','找不到根状态「' + start.name + '」',start);
  const pending = [start.name], seen = new Set(), graph = [];
  const standard = s => s.same && s.sides.length === 2 && s.sides.every(t => t.k === 1);
  let edges = 0;
  for (let i = 0; i < pending.length; i++) {
    const id = pending[i];
    if (seen.has(id)) continue;
    seen.add(id);
    const s = states.get(id);
    ctx.row = s.row;
    if (start.kind === 'standard') {
      const k = id === start.name ? start.k : 1;
      if (!s.same || s.sides.length !== 2 || !s.sides.every(t => t.k === k))
        throw new Issue('tree','状态「' + id + '」应共用候选，在第 ' + k + ' 轴给出左右两筒',s);
    }
    const node = {id, x:s.x.text, same:s.same, sides:[]};
    for (const {side,k,y,targets} of s.sides) {
      const left = side === 'L', label = id + (left ? ' · 左' : ' · 右') + k + ' 轴';
      const a = ctx.pool.unary('s', s.x, k), b = ctx.pool.unary('t', s.x, k);
      ctx.equal(ctx.pool.unary('s',y,k),b,label + ' · 反向源');
      ctx.equal(ctx.pool.unary('t',y,k),a,label + ' · 反向靶');
      const u = left ? ctx.compose(y,k,s.x,label) : ctx.compose(s.x,k,y,label);
      const v = ctx.pool.unary('I',left ? a : b,k);
      const cells = targets.map(name => {
        if (!states.has(name)) throw new Issue('tree','未填写状态「' + name + '」，不能据截断断言完整实现',s);
        if (start.kind === 'standard' && start.k > 1 && name === start.name)
          throw new Issue('tree','标准后续必须回到第一轴，此处又指向了高轴根状态',s);
        pending.push(name);
        return states.get(name).x;
      });
      // Test every slot using the actual target cell, including edges to
      // previously visited states. A self-reference cannot discharge a boundary.
      cylinder(ctx,k,u,v,cells,label);
      edges += cells.length;
      node.sides.push({side,k,y:y.text,targets});
    }
    graph.push(node);
    s.row.state = 'proved';
    s.row.note = s.sides.map(t => t.side + t.k + ' → ' + t.targets.join(', ')).join('　');
  }
  for (const s of states.values()) {
    if (!seen.has(s.name)) throw new Issue('tree','根不能到达状态「' + s.name + '」',s);
  }
  const root = states.get(start.name);
  const allStandard = Array.from(states.values()).every(standard);
  const first = root.sides[0].k;
  const returns = graph.some(n => n.sides.some(t => t.targets.includes(start.name)));
  const firstThenStandard = !returns && root.same && root.sides.every(t => t.k === first)
    && Array.from(states.values()).every(s => s === root || standard(s));
  const uniform = Array.from(states.values()).every(s => s.same && s.sides.every(t => t.k === first));
  const spectrum = allStandard ? '标准逆 (1, 1, …)' :
    firstThenStandard ? '轴列 (' + first + ', 1, 1, …)' :
    uniform ? '常值轴列 (' + first + ', ' + first + ', …)' : '指定分支逆谱';
  return {graph, edges, spectrum, name:start.name, term:root.x.text};
}

export function addState(ctx, tree, stmt) {
  if (tree.states.size >= LIMITS.states) limit('状态数量超过上限',stmt);
  if (tree.states.has(stmt.name)) throw new Issue('tree','重复状态「' + stmt.name + '」',stmt);
  const x = ctx.term(stmt.x), sides = stmt.sides.map(t => ({...t,y:ctx.term(t.y)}));
  tree.states.set(stmt.name,{...stmt,row:ctx.row,x,sides});
}
