// SM21.11–15. The input is a successful OneTable analysis. This printer has
// no Node, DOM or ShirLean dependency. All identifiers use original labels
// except T, M and S, whose suffixes are local rows of the representative DAG.
export function tableSource(table, report, left, right) {
  const n = Array.isArray(table) ? table.length : 0;
  if (n < 1 || n > 8)
    throw new RangeError('ShirLean 逐格原稿只支持 1 至 8 个记号。');
  const label = a => Number.isInteger(a) && a >= 0 && a < n;
  if (!label(left) || !label(right))
    throw new RangeError(`两个输入须用原表编号 0 至 ${n - 1}。`);
  function need(ok, why) {
    if (!ok) throw new TypeError(why);
  }
  const ids = Array.from({ length: n }, (_, i) => i);
  need(ids.every(i => Array.isArray(table[i]) && table[i].length === n &&
    ids.every(j => label(table[i][j]))), '合支表须为方表，每格填写原表编号。');
  need(report?.ok === true && report.n === n && label(report.o),
    '请先取得这张表的成功分析报告。');
  const { o, h, generated, roots, trees } = report;
  need(h === table[o][o], '报告中的 h 与原点处合支不符。');

  // Check the indexing contract before interpolating any report data. A tree
  // witnesses membership, and closure under C witnesses that no value is lost.
  need(Array.isArray(roots) && roots.length === n && roots[o] === 0 &&
    Array.isArray(generated) && Array.isArray(trees) && trees.length === generated.length &&
    trees.length > 0 && trees.length <= n, '缺少生成闭包或代表树。');
  const members = ids.filter(a => roots[a] !== -1);
  need(members.length === generated.length && members.every((a, i) =>
    generated[i] === a && Number.isInteger(roots[a]) && roots[a] >= 0 &&
    roots[a] < trees.length && trees[roots[a]]?.value === a &&
    members.every(b => roots[table[a][b]] !== -1)), '原表编号、闭包或代表树根不一致。');
  for (let i = 1; i < trees.length; i++) {
    const t = trees[i], earlier = j => Number.isInteger(j) && j >= 0 && j < i;
    need(earlier(t.left) && earlier(t.right) &&
      table[trees[t.left].value][trees[t.right].value] === t.value,
      `第 ${i} 行代表树须由更早的两行合出。`);
  }
  // Read *only C* to solve the particular column equations. Compare with the
  // analyzer's answers, which use V and the restored addition independently.
  function solveColumn(column, target) {
    const matches = ids.filter(a => table[a][column] === target);
    need(matches.length === 1, `原表第 ${column} 列中，${target} 需要恰好出现一次。`);
    return matches[0];
  }
  const sum = solveColumn(o, table[left][right]);
  need(sum === report.addition?.[left]?.[right], '加法结果不满足原点列方程。');
  const lines = [
    `// SM21　原点 ${o}，左输入 ${left}，右输入 ${right}。a 后的数字均为原表编号。`,
    '// 每个记号各给一支从 A 到 A 的一胞。compose 按表的行、列顺序书写。',
    'let A = cell()',
    ...ids.map(i => `let a${i} = arrow(A, A)`),
    '',
    '// 呈示条件　逐格写入合支 C。换支、消去和矩形由表分析器另验。'
  ];
  for (const i of ids) for (const j of ids)
    lines.push(`assume compose(a${i}, a${j}) == a${table[i][j]}`);
  lines.push('',
    '// 加法　按式 (1) 在原点列查候选 sum。let 取别名，prove 核对方程。',
    `let o = a${o}`, `let p = a${left}`, `let q = a${right}`,
    `let sum = a${sum}`,
    'prove compose(sum, o) == compose(p, q)');
  if (roots[left] < 0 || roots[right] < 0) {
    lines.push('// 有输入在原点生成的闭包外。本例只计算加法。');
    return lines.join('\n') + '\n';
  }

  const ancestors = root => {
    const rows = new Set([root]);
    for (let i = root; i > 0; i--) if (rows.has(i)) {
      rows.add(trees[i].left);
      rows.add(trees[i].right);
    }
    return rows;
  };
  const P = roots[left], Q = roots[right], useP = ancestors(P), useQ = ancestors(Q);
  const row = generated.indexOf(left), col = generated.indexOf(right);
  lines.push('', '// 代表树　T 后的数字为树的行号。每片叶都填 o。',
    `let h = a${h}`, 'prove compose(o, o) == h', 'let T0 = o');
  for (let i = 1; i < trees.length; i++) if (useP.has(i) || useQ.has(i)) {
    const t = trees[i];
    lines.push(`let T${i} = compose(T${t.left}, T${t.right})`);
    if (i !== P && i !== Q) lines.push(`prove T${i} == a${t.value}`);
  }
  lines.push(`prove T${P} == p`, `prove T${Q} == q`, '');
  if (P === 0) {
    lines.push('// 内根相乘　左树只有独叶，没有内根，乘积取原点。',
      `let product = a${o}`, 'prove product == o');
  } else {
    lines.push('// 内根相乘　M0 仍取 o。每逢内根，查 h 列求 t，使 C(t,h) = C(C(x,y),q)。',
      '// 按 SM21.11，这一步给出 V(x+y)+q。逐行核验本树的方程。',
      'let M0 = o');
  }
  const product = [o];
  for (let i = 1; i <= P; i++) if (useP.has(i)) {
    const { left: x, right: y } = trees[i];
    const target = table[table[product[x]][product[y]]][right];
    product[i] = solveColumn(h, target);
    const result = i === P ? 'product' : `M${i}`;
    lines.push(`let ${result} = a${product[i]}`,
      `prove compose(${result}, h) == compose(compose(M${x}, M${y}), q)`);
  }
  need(product[P] === report.multiplication?.[row]?.[col], '内根逐行计算与乘法表不符。');
  lines.push('',
    '// 整树代入　将左树的每片叶都换成右树的值 q。内根仍按 C 合支。',
    P === 0 ? 'let substitution = q' : 'let S0 = q');
  const subst = [right];
  for (let i = 1; i <= P; i++) if (useP.has(i)) {
    const { left: x, right: y } = trees[i];
    subst[i] = table[subst[x]][subst[y]];
    const result = i === P ? 'substitution' : `S${i}`;
    lines.push(`let ${result} = compose(S${x}, S${y})`);
  }
  need(subst[P] === report.substitution?.[row]?.[col], '逐叶代入与代入表不符。');
  lines.push(`prove substitution == a${subst[P]}`, '',
    `// 本例的和为 ${sum}，内根乘积为 ${product[P]}，整树代入为 ${subst[P]}。`,
    '// 下列判断比较本呈示中的同余类。separate 给出分开两项的实现。');
  const results = [['sum', sum], ['product', product[P]], ['substitution', subst[P]]];
  for (let i = 0; i < results.length; i++) for (let j = i + 1; j < results.length; j++) {
    const [a, x] = results[i], [b, y] = results[j];
    lines.push(x === y ? `prove ${a} == ${b}` : `separate(${a}, ${b})`);
  }
  return lines.join('\n') + '\n';
}
