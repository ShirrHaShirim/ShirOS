// Finite commutative cancellative medial tables, with a chosen leaf o.
// This part has no imports, DOM access or runtime-specific dependencies.
export const MAX_SIZE = 64;

const indices = n => Array.from({ length: n }, (_, i) => i);
const index = (x, n) => Number.isInteger(x) && x >= 0 && x < n;
const fields = (x, keys) => x !== null && typeof x === 'object' && !Array.isArray(x)
  && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k));
const vector = (v, n, bound = n) => Array.isArray(v) && v.length === n
  && indices(n).every(i => index(v[i], bound));
const matrix = (m, n, bound = n) => Array.isArray(m) && m.length === n
  && indices(n).every(i => vector(m[i], n, bound));
const failure = (n, o, law, witness, message) => ({ ok: false, n, o, law, witness, message });

function inputError(C, origin) {
  const n = Array.isArray(C) ? C.length : 0;
  const o = Number.isInteger(origin) ? origin : null;
  const fail = (witness, message) => failure(n, o, 'input', witness, message);
  if (!n || n > MAX_SIZE)
    return fail({ field: 'size' }, `表的阶数须在 1 至 ${MAX_SIZE} 之间。`);
  if (!index(o, n)) return fail({ field: 'o' }, `原点须为 0 至 ${n - 1} 之间的整数。`);
  for (let a = 0; a < n; a++) {
    if (!Array.isArray(C[a]) || C[a].length !== n)
      return fail({ field: 'row', a }, `第 ${a} 行须有 ${n} 格。`);
    for (let b = 0; b < n; b++) {
      if (!index(C[a][b], n))
        return fail({ field: 'cell', a, b }, `C(${a},${b}) 须为 0 至 ${n - 1} 之间的整数。`);
    }
  }
  return null;
}

function counterexample(n, o, law, a, b, c, d, left, right) {
  if (law === 'swap') return failure(n, o, law, { a, b, left, right },
    `换支不成立。C(${a},${b}) = ${left}，C(${b},${a}) = ${right}。`);
  if (law === 'cancel') return failure(n, o, law, { a, b, c, left, right },
    `消去不成立。C(${a},${b}) = C(${a},${c}) = ${left}，但 ${b} 与 ${c} 不同。`);
  return failure(n, o, law, { a, b, c, d, left, right },
    `矩形不成立。C(C(${a},${b}),C(${c},${d})) = ${left}，C(C(${a},${c}),C(${b},${d})) = ${right}。`);
}

function laws(C, o) {
  const n = C.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    if (C[a][b] !== C[b][a])
      return counterexample(n, o, 'swap', a, b, null, null, C[a][b], C[b][a]);
  }
  // By symmetry a row collision also detects any failure of column cancellation.
  for (let a = 0; a < n; a++) {
    const seen = Array(n).fill(-1);
    for (let c = 0; c < n; c++) {
      const b = seen[C[a][c]];
      if (b !== -1) return counterexample(n, o, 'cancel', a, b, c, null, C[a][b], C[a][c]);
      seen[C[a][c]] = c;
    }
  }
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++)
    for (let c = 0; c < n; c++) for (let d = 0; d < n; d++) {
      const left = C[C[a][b]][C[c][d]], right = C[C[a][c]][C[b][d]];
      if (left !== right) return counterexample(n, o, 'rectangle', a, b, c, d, left, right);
    }
  return null;
}

function treesFrom(C, o) {
  const trees = [{ value: o }], roots = Array(C.length).fill(-1);
  roots[o] = 0;
  // Each unordered pair is visited once, when its later child is ready.
  for (let right = 0; right < trees.length; right++) for (let left = 0; left <= right; left++) {
    const value = C[trees[left].value][trees[right].value];
    if (roots[value] < 0) {
      roots[value] = trees.length;
      trees.push({ value, left, right });
    }
  }
  const generated = indices(C.length).filter(a => roots[a] >= 0);
  return { trees, roots, generated, full: generated.length === C.length };
}

export function analyze(table, o = 0) {
  const error = inputError(table, o) || laws(table, o);
  if (error) return error;
  const n = table.length, h = table[o][o];
  const inverse = Array(n);
  for (let a = 0; a < n; a++) inverse[table[a][o]] = a;
  const addition = table.map(row => row.map(value => inverse[value]));
  const negation = addition.map(row => row.indexOf(o));
  const V = table.map(row => addition[row[o]][negation[h]]);
  const closure = treesFrom(table, o);
  const { trees, roots, generated } = closure;
  const multiplication = generated.map(() => []), substitution = generated.map(() => []);
  for (const b of generated) {
    // Internal roots contribute b, shifted by V once per outer root.
    // In substitution, only the leaves change and C is left untouched.
    const products = [o], substitutions = [b];
    for (let i = 1; i < trees.length; i++) {
      const { left, right } = trees[i];
      const sum = addition[products[left]][products[right]];
      products.push(addition[V[sum]][b]);
      substitutions.push(table[substitutions[left]][substitutions[right]]);
    }
    generated.forEach((a, i) => {
      multiplication[i].push(products[roots[a]]);
      substitution[i].push(substitutions[roots[a]]);
    });
  }
  const report = { ok: true, n, o, h, addition, negation, V, ...closure, multiplication, substitution };
  if (!verify(table, o, report)) throw Error('恢复的运算没有通过逐项复核。');
  return report;
}

function sameFailure(a, b) {
  return fields(a, Object.keys(b)) && a.ok === false && a.n === b.n && a.o === b.o
    && a.law === b.law && a.message === b.message && fields(a.witness, Object.keys(b.witness))
    && Object.keys(b.witness).every(k => a.witness[k] === b.witness[k]);
}

function checkFailure(C, o, report) {
  const n = C.length, { law, witness } = report;
  if (!witness) return false;
  const { a, b, c, d } = witness;
  if (!index(a, n) || !index(b, n)) return false;
  let left, right;
  if (law === 'swap') {
    left = C[a][b]; right = C[b][a];
  } else if (law === 'cancel' && index(c, n) && b !== c) {
    left = C[a][b]; right = C[a][c];
  } else if (law === 'rectangle' && index(c, n) && index(d, n)) {
    left = C[C[a][b]][C[c][d]]; right = C[C[a][c]][C[b][d]];
  } else return false;
  return (left === right) === (law === 'cancel')
    && sameFailure(report, counterexample(n, o, law, a, b, c, d, left, right));
}

// Verify a supplied report directly. No call to analyze or its tree search.
// An abelian group, an automorphism V and the affine formula imply all three
// original laws. Hence a successful witness only takes cubic time to check.
export function verify(table, o = 0, report) {
  const bad = inputError(table, o);
  if (bad) return sameFailure(report, bad);
  if (report?.ok === false) return checkFailure(table, o, report);
  if (!fields(report, ['ok', 'n', 'o', 'h', 'addition', 'negation', 'V', 'generated', 'full',
    'trees', 'roots', 'multiplication', 'substitution'])) return false;
  const { n, h, addition: add, negation: neg, V, generated: G, trees, roots,
    multiplication: product, substitution: subst } = report;
  if (report.ok !== true || n !== table.length || report.o !== o || h !== table[o][o] ||
      !matrix(add, n) || !vector(neg, n) || !vector(V, n) || new Set(V).size !== n || V[o] !== o)
    return false;
  const all = indices(n);
  for (const a of all) {
    if (add[a][o] !== a || add[a][neg[a]] !== o || V[a] !== add[table[a][o]][neg[h]]) return false;
    for (const b of all) {
      const sum = add[a][b];
      if (sum !== add[b][a] || V[sum] !== add[V[a]][V[b]] ||
          table[sum][o] !== table[a][b] || table[a][b] !== add[V[sum]][h]) return false;
      for (const c of all) if (add[sum][c] !== add[a][add[b][c]]) return false;
    }
  }
  if (!Array.isArray(G) || !G.length || G.length > n || !vector(G, G.length, n)) return false;
  const k = G.length, pos = Array(n).fill(-1);
  if (report.full !== (k === n) || !Array.isArray(trees) || trees.length !== k ||
      !Array.isArray(roots) || roots.length !== n || !matrix(product, k, n) || !matrix(subst, k, n))
    return false;
  for (let i = 0; i < k; i++) {
    if (i && G[i] <= G[i - 1]) return false;
    pos[G[i]] = i;
    const row = trees[i];
    if (!fields(row, i ? ['value', 'left', 'right'] : ['value']) || !index(row.value, n)
        || roots[row.value] !== i) return false;
    if (!i) { if (row.value !== o) return false; }
    else if (!index(row.left, i) || !index(row.right, i) ||
      table[trees[row.left].value][trees[row.right].value] !== row.value) return false;
  }
  // Independently compute the subgroup generated by h, Vh, V^2 h, ...
  const orbit = new Set(), span = new Set([o]);
  for (let a = h; !orbit.has(a); a = V[a]) orbit.add(a);
  for (const a of span) for (const b of orbit) span.add(add[a][b]);
  for (const a of all) {
    if (span.has(a) !== (pos[a] >= 0)) return false;
    if (pos[a] < 0 ? roots[a] !== -1 : !index(roots[a], k) || trees[roots[a]].value !== a) return false;
  }
  for (const a of G) for (const b of G) {
    if (pos[add[a][b]] < 0 || pos[neg[a]] < 0 || pos[V[a]] < 0 || pos[table[a][b]] < 0 ||
        pos[product[pos[a]][pos[b]]] < 0 || pos[subst[pos[a]][pos[b]]] < 0) return false;
  }
  const mul = (a, b) => product[pos[a]][pos[b]], star = (a, b) => subst[pos[a]][pos[b]];
  for (const a of G) {
    if (mul(a, o) !== o || mul(a, h) !== a || star(a, o) !== a) return false;
    for (const b of G) {
      const ab = mul(a, b), sub = star(a, b);
      const correction = add[add[V[ab]][V[ab]]][neg[ab]];
      if (ab !== mul(b, a) || mul(V[a], b) !== V[ab] || mul(a, V[b]) !== V[ab] ||
          sub !== star(b, a) || sub !== add[add[a][b]][correction]) return false;
      // Check every possible root, including decompositions outside the DAG.
      for (const c of G) {
        const ac = mul(a, c), bc = mul(b, c);
        if (mul(ab, c) !== mul(a, bc) || mul(add[a][b], c) !== add[ac][bc] ||
            mul(table[a][b], c) !== add[V[add[ac][bc]]][c] ||
            star(sub, c) !== star(a, star(b, c)) ||
            star(table[a][b], c) !== table[star(a, c)][star(b, c)]) return false;
      }
    }
  }
  return true;
}

// Node CLI
const example = { table: [[1,3,0,2,4], [3,0,2,4,1], [0,2,4,1,3], [2,4,1,3,0], [4,1,3,0,2]], o: 0 };
const help = `用法  node OneTable.mjs [输入.json | -] [--verify 报告.json]
输入含 table 和可选的 o，默认原点为 0，表阶数 1 至 ${MAX_SIZE}。省略文件名时读标准输入。
--example 输出 C(a,b) = 1 + 2(a+b) 模 5 的输入，可直接再送给本程序。
--verify 按原题复核报告。输入和报告之一可用 - 表示标准输入。
--example --verify - 从标准输入读取示例的报告并复核。
示例 JSON
${JSON.stringify(example)}`;

async function main() {
  const { readFileSync } = await import('node:fs');
  const { parseArgs } = await import('node:util');
  const { values, positionals, tokens } = parseArgs({
    options: { help: { type: 'boolean' }, example: { type: 'boolean' }, verify: { type: 'string' } },
    allowPositionals: true, tokens: true,
  });
  const flags = tokens.filter(t => t.kind === 'option').map(t => t.name);
  if (flags.length !== new Set(flags).size || (values.help && flags.length > 1) || values.verify === '' ||
      positionals.length > 1 || (positionals.length && (values.help || values.example))) throw Error(help);
  if (values.help) { console.log(help); return; }
  if (values.example && !values.verify) { console.log(JSON.stringify(example)); return; }
  const [file = '-'] = positionals;
  if (!values.example && file === '-' && values.verify === '-') throw Error('题目和报告不能同时从标准输入读取。');
  function load(name) {
    const bytes = readFileSync(name === '-' ? 0 : name);
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  }
  const input = values.example ? example : load(file);
  if (!fields(input, ['table']) && !fields(input, ['table', 'o'])) throw Error(help);
  const { table, o = 0 } = input;
  if (values.verify) {
    const valid = verify(table, o, load(values.verify));
    console.log(JSON.stringify({ valid }));
    process.exitCode = valid ? 0 : 1;
  } else {
    const result = analyze(table, o);
    console.log(JSON.stringify(result));
    if (result.law === 'input') process.exitCode = 2;
  }
}

if (typeof process !== 'undefined' && process.versions?.node && process.argv?.[1]) {
  import('node:url').then(({ pathToFileURL }) => {
    if (pathToFileURL(process.argv[1]).href === import.meta.url) return main();
  }).catch(e => { console.error('OneTable  ' + e.message); process.exitCode = 2; });
}
