// 用 node CycleQuotient_test.mjs 运行。只引用被测模块与 Node 自带的断言库。
import assert from 'node:assert/strict';
import { cycleQuotients } from '../src/shiros/apps/web/shirlean/cycle-quotient.mjs';

const D = x => 1 + x.reduce((a, b) => a + b, 0);
const key = x => x.join(',');
function multiply(x, y) {
  const n = D(y);
  return x.map((a, i) => y[i] + n * a);
}
function join(inputs) {
  const g = inputs.length - 1;
  const x = new Array(g).fill(1);
  for (let j = 0; j <= g; ++j) {
    for (let i = 0; i < g; ++i) x[i] += inputs[j][(i + j) % g];
  }
  return x;
}

// 直接枚举给定总和与格数的非负整数列。传给回调的数组随递归复用。
function enumerate(sum, size, see) {
  const x = new Array(size);
  function fill(i, left) {
    if (i === size - 1) {
      x[i] = left;
      see(x);
      return;
    }
    for (let k = 0; k <= left; ++k) {
      x[i] = k;
      fill(i + 1, left - k);
    }
  }
  fill(0, sum);
}

class Partition {
  constructor(rows, index) {
    this.rows = rows;
    this.index = index;
    this.parents = rows.map((_, i) => i);
  }
  root(i) {
    while (this.parents[i] !== i) {
      this.parents[i] = this.parents[this.parents[i]];
      i = this.parents[i];
    }
    return i;
  }
  link(x, y) {
    const i = this.index.get(key(x)), j = this.index.get(key(y));
    if (i === undefined || j === undefined) throw new Error('测试中的边越过了当前层。');
    this.parents[this.root(i)] = this.root(j);
  }
  eachKnownEdge(see) {
    for (let i = 0; i < this.rows.length; ++i) {
      const j = this.root(i);
      if (i !== j) see(this.rows[i], this.rows[j]);
    }
  }
}

const kinds = ['L', 'C', 'P'];
function independentQuotients(g, bound) {
  const layers = [null];
  for (let n = 1; n <= bound; ++n) {
    const rows = [];
    enumerate(n - 1, g, x => rows.push([...x]));
    const index = new Map(rows.map((x, i) => [key(x), i]));
    const layer = { rows };
    for (const kind of kinds) layer[kind] = new Partition(rows, index);
    layers.push(layer);
  }

  // 完整列举乘法交换的两端。这里未用切口、支集或一值位置图。
  for (let a = 2; a * a <= bound; ++a) {
    for (let b = a; a * b <= bound; ++b) {
      for (const x of layers[a].rows) {
        for (const y of layers[b].rows) {
          layers[a * b].C.link(multiply(x, y), multiply(y, x));
        }
      }
    }
  }

  // 枚举 S 的全部 g+1 个输入，各格无 9 的限制。相邻交换生成一切排列。
  for (let n = g + 1; n <= bound; ++n) {
    enumerate(n - g - 1, g * (g + 1), tuple => {
      const ys = [];
      for (let j = 0; j <= g; ++j) ys.push(tuple.slice(j * g, (j + 1) * g));
      const s = join(ys);
      for (let j = 0; j < g; ++j) {
        [ys[j], ys[j + 1]] = [ys[j + 1], ys[j]];
        layers[n].P.link(s, join(ys));
        [ys[j], ys[j + 1]] = [ys[j + 1], ys[j]];
      }
      // 对每一组输入原样计算左分配式的两边。
      for (let d = 2; d * n <= bound; ++d) {
        for (const x of layers[d].rows) {
          layers[d * n].L.link(multiply(x, s), join(ys.map(y => multiply(x, y))));
        }
      }
    });
  }

  // 非恒等的单孔环境严格升层，故从小到大套入即可。
  // S 的其他位置产生任意非负背景，集中放在未占用的第 0 或第 g 处。
  const zero = new Array(g).fill(0);
  for (let n = 1; n <= bound; ++n) {
    for (const kind of kinds) {
      layers[n][kind].eachKnownEdge((x, y) => {
        for (let d = 2; d * n <= bound; ++d) {
          const part = layers[d * n][kind];
          for (const z of layers[d].rows) {
            part.link(multiply(x, z), multiply(y, z));
            part.link(multiply(z, x), multiply(z, y));
          }
        }
        for (let top = n + g; top <= bound; ++top) {
          const part = layers[top][kind];
          for (const w of layers[top - n - g + 1].rows) {
            for (let j = 0; j <= g; ++j) {
              const inputs = new Array(g + 1).fill(zero);
              inputs[j === 0 ? g : 0] = w;
              inputs[j] = x;
              const left = join(inputs);
              inputs[j] = y;
              part.link(left, join(inputs));
            }
          }
        }
      });
    }
  }
  return layers;
}

let comparisons = 0;
function compareWithClosure(g, bound) {
  const layers = independentQuotients(g, bound);
  let count = 0, rows = 0, allRows = 0;
  for (let n = 1; n <= bound; ++n) {
    const layer = layers[n];
    const ids = layer.rows.map((_, i) => i).filter(i => layer.rows[i].every(x => x <= 9));
    rows += ids.length;
    allRows += layer.rows.length;
    for (const i of ids) for (const j of ids) {
      const u = layer.rows[i], v = layer.rows[j];
      const answer = cycleQuotients(u, v);
      if (!answer.D.same) throw new Error('同层的 D 被误判。');
      for (const kind of kinds) {
        const correct = layer[kind].root(i) === layer[kind].root(j);
        if (answer[kind].same !== correct) {
          throw new Error(JSON.stringify({ g, n, kind, u, v, correct, actual: answer[kind] }));
        }
      }
      ++count;
    }
  }
  comparisons += count;
  console.log({ g, bound, allRows, validInputs: rows, orderedPairs: count });
}

function verify(u, v, expect) {
  const actual = cycleQuotients(Object.freeze(u), Object.freeze(v));
  assert.deepEqual(Object.keys(actual), ['L', 'C', 'P', 'D']);
  const reverse = cycleQuotients(v, u);
  for (const k of [...kinds, 'D']) {
    assert.equal(typeof actual[k].same, 'boolean');
    assert.equal(typeof actual[k].why, 'string');
    assert.ok(actual[k].why.length > 0);
    assert.equal(actual[k].same, reverse[k].same);
    if (k in expect) assert.equal(actual[k].same, expect[k], JSON.stringify({ u, v, k, expect, actual }));
  }
  ++comparisons;
}

for (const [g, max] of [[2, 19], [3, 13], [4, 11], [5, 9], [6, 7], [7, 6], [8, 5]]) {
  compareWithClosure(g, max);
}

const all = { L: true, C: true, P: true, D: true };
const none = { L: false, C: false, P: false, D: false };
verify([0, 0], [0, 0], all);
verify([0, 0], [0, 1], none);
verify([9,9,9,9,9,9,9,9], [9,9,9,9,9,9,9,9], all);
verify([9,9,9,9,9,9,9,8], [8,9,9,9,9,9,9,9], all);
verify([2, 1], [1, 2], { ...all, L: false });
verify([1, 3], [2, 2], { ...all, L: false, C: false });
verify([2,1,0], [1,2,0], { ...all, L: false, P: false });
verify([2,1,0], [0,2,1], { ...none, D: true });
verify([4,1], [3,2], all);
verify([1,7], [6,2], all);
verify([5,1,1], [3,2,2], all);
verify([6,2,2], [4,3,3], all);
verify([6,2,2], [2,6,2], { L: false, C: true });
verify([2,5,5], [3,4,5], { ...all, L: false });
verify([7,1,1], [3,3,3], all);
verify([5,3,1], [3,3,3], { ...all, L: false });
verify([7,6,1], [5,5,4], all);
verify([6,6,1,1], [4,4,3,3], all);
verify([7,3,2,2], [4,4,3,3], all);
verify([5,3,3,3], [8,2,2,2], all);
verify([5,3,3,3], [4,4,3,3], { ...all, L: false });
// 这两端均在输入范围内，但中间必须经过某格大于 9 的列。
// 一条可用路径为 (4,9,0)、(2,11,0)、(1,12,0)、(7,6,0)。
verify([4,9,0], [7,6,0], { ...all, L: false, P: false });
verify([1,1,9,0], [3,3,5,0], { ...all, L: false, P: false });
verify([3,3,5,0], [4,4,3,0], { ...all, L: false, P: false });
verify([1,2,4,0], [4,2,1,0], { ...all, L: false, P: false });
verify([1,2,4,0], [1,3,3,0], { ...none, D: true });
verify([2,4,4,4,4,4,3,3], [4,4,4,4,3,3,3,3], { ...all, L: false });
for (const [u, v] of [
  [null, [1,2]], [[1],[1]], [[1,2],[1,2,3]], [[1,2],[-1,0]],
  [[1,2],[1,10]], [[1,2],[1,2.5]], [[1,2],[1,'2']], [[1,2],[1,NaN]],
  [[1,2],new Array(2)], [new Array(9).fill(0),new Array(9).fill(0)]
]) assert.throws(() => cycleQuotients(u, v), error => error instanceof TypeError || error instanceof RangeError);
console.log('cycleQuotients 通过。比较次数为 ' + comparisons + '。');
