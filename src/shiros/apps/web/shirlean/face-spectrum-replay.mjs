// Independent replay of the Y.1–35 finite-state spectrum certificates and increasing tails.
// No search code, precomputed record tables, or caller-supplied transitions.
const FORMAT = "shirlean.face-spectrum/1";
const TAIL_FORMAT = "shirlean.face-spectrum/2";
const PATH_FORMAT = "shirlean.face-spectrum-path/1";
const own = (x, k) => Object.prototype.hasOwnProperty.call(x, k);
const integer = x => Number.isSafeInteger(x) && !Object.is(x, -0);
const object = x => x !== null && typeof x === "object" && !Array.isArray(x);

class Failure extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function invalid(message) { throw new Failure("invalid", message); }
function exhausted(message) { throw new Failure("exhausted", message); }
function check(ok, message) { if (!ok) invalid(message); }
function fields(x, names) {
  check(object(x) && Object.keys(x).length === names.length &&
    names.every(k => own(x, k)), "对象缺少必需字段或含有额外字段。");
}
function list(x, length) {
  check(Array.isArray(x) && (length === undefined || x.length === length),
    "应给出符合规定长度的数组。");
}
function atIndex(x, count) {
  check(integer(x) && x >= 0 && x < count, "谱行号超出给定范围。");
  return x;
}
function data(x, key) {
  const d = Object.getOwnPropertyDescriptor(x, key);
  check(d && own(d, "value") && d.enumerable, "字段必须是可枚举的数据属性。");
  return d.value;
}
function budget(options) {
  check(object(options) && [Object.prototype, null].includes(Object.getPrototypeOf(options)),
    "选项须为普通对象。");
  const keys = Reflect.ownKeys(options);
  check(keys.length === 0 || (keys.length === 1 && keys[0] === "work"),
    "选项只允许 work 字段。");
  let left = keys.length ? data(options, "work") : 2_000_000;
  check(integer(left) && left >= 0 && left <= 100_000_000,
    "工作量上限须为零到一亿之间的安全整数。");
  return (cost = 1) => {
    left -= cost;
    if (left < 0) exhausted("独立重放已用完工作量预算。");
  };
}

// Snapshot only data descriptors. Shared objects are counted at every occurrence.
// Reject accessors before calling any code on values from the submitted object.
function readJSON(input, maxNodes, spend) {
  let nodes = 0, units = 0;
  const path = new WeakSet();
  function addString(str) {
    units += str.length;
    if (units > 4_000_000) exhausted("字符串及字段名总长度超过上限。");
    spend(Math.ceil(str.length / 64));
  }
  function read(value, depth) {
    if (++nodes > maxNodes || depth > 512) exhausted("数据规模或嵌套深度超过上限。");
    spend();
    if (value === null || typeof value === "boolean" || integer(value)) return value;
    if (typeof value === "string") {
      addString(value);
      return value;
    }
    check(typeof value === "object", "仅接受普通 JSON 值，数字须为安全整数且不能是负零。");
    check(!path.has(value), "输入含有循环引用。");
    path.add(value);
    const array = Array.isArray(value);
    const proto = Object.getPrototypeOf(value);
    check(array ? proto === Array.prototype : proto === Object.prototype || proto === null,
      "输入只允许普通对象和普通数组。");
    const result = array ? [] : Object.create(null);
    if (array) {
      const descriptor = Object.getOwnPropertyDescriptor(value, "length");
      check(descriptor && own(descriptor, "value") && integer(descriptor.value) &&
        descriptor.value >= 0, "数组长度无效。");
      const length = descriptor.value;
      if (length > maxNodes - nodes) exhausted("数组长度超过剩余数据容量。");
      check(Reflect.ownKeys(value).length === length + 1, "数组必须连续且不能附带其他属性。");
      for (let i = 0; i < length; i++) result.push(read(data(value, String(i)), depth + 1));
    } else {
      const keys = Reflect.ownKeys(value);
      if (keys.length > maxNodes - nodes) exhausted("字段数量超过剩余数据容量。");
      for (const key of keys) {
        check(typeof key === "string", "对象不能含有符号字段。");
        addString(key);
        result[key] = read(data(value, key), depth + 1);
      }
    }
    path.delete(value);
    return result;
  }
  return read(input, 0);
}

function equalJSON(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object" ||
      Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const k of keys) if (!own(b, k) || !equalJSON(a[k], b[k])) return false;
  return true;
}

// Y.1. All internal labels are indices. No key concatenates user names.
function readQuestion(q, spend, v2) {
  const required = ["names", "s", "t", "J", "M", "term", "rows", "root"];
  if (v2) required.push("tails");
  fields(q, required);
  list(q.names);
  const n = q.names.length;
  check(n > 0, "原表至少要有一个名字。");
  const labels = new Map();
  for (const name of q.names) {
    check(typeof name === "string" && name.length > 0 && !labels.has(name),
      "名字须为互异的非空字符串。");
    labels.set(name, labels.size);
  }
  function id(name) {
    const index = labels.get(name);
    check(index !== undefined, "出现了未声明的名字。");
    return index;
  }
  for (const a of [q.s, q.t, q.J]) list(a, n);
  const s = q.s.map(id), t = q.t.map(id);
  const J = q.J.map(x => x === null ? null : id(x));
  for (let x = 0; x < n; x++) {
    spend();
    check(s[s[x]] === s[t[x]] && t[s[x]] === t[t[x]], "取面表不满足球状方程。");
    check(J[x] === null || (s[J[x]] === x && t[J[x]] === x),
      "恒等提升记录的源或靶不符。");
  }
  list(q.M);
  const table = new Map(), products = [];
  const mult = (b, a) => table.get(b * n + a);
  for (const item of q.M) {
    list(item, 3);
    const [b, a, c] = item.map(id);
    check(mult(b, a) === undefined, "第一轴复合的同一输入被重复记录。");
    check(s[b] === t[a] && s[c] === s[a] && t[c] === t[b],
      "第一轴复合记录的接合条件或边界不符。");
    table.set(b * n + a, c);
    products.push([b, a, c]);
  }
  list(q.rows);
  const size = q.rows.length;
  if (v2) list(q.tails);
  else check(size > 0, "谱至少要有一行。");
  // Encode a tail pointer i internally as -1-i. Ordinary references are
  // still checked as nonnegative row indices before this conversion.
  const tails = (v2 ? q.tails : []).map(entry => {
    check(object(entry), "尾谱须为对象。");
    const { start, step, sides, mode } = entry;
    check(integer(start) && start >= 2 && integer(step) && step >= 1,
      "尾谱的初始轴号至少为二，步长至少为一。");
    check(sides === "left" || sides === "right" || sides === "both",
      "尾谱侧别无效。");
    const both = sides === "both";
    fields(entry, both ? ["start","step","sides","mode"] : ["start","step","sides"]);
    if (both) check(mode === "same" || mode === "sep", "尾谱候选约定无效。");
    const active = (both ? [true,false] : [sides === "left"])
      .map((left, index) => ({ left, index }));
    const groups = (mode === "sep" ? active.map(x => [x]) : [active])
      .map(sides => ({ sides, min: start }));
    return { start, step, active, groups };
  });
  function rowId(x) {
    if (v2 && Array.isArray(x)) {
      list(x, 2);
      check(x[0] === "tail", "未知的尾谱引用。");
      return -1 - atIndex(x[1], tails.length);
    }
    return atIndex(x, size);
  }
  const root = rowId(q.root);
  const rows = q.rows.map(row => {
    check(object(row), "谱行须为对象。");
    const names = ["left", "right"].filter(k => own(row, k));
    check(names.length > 0, "谱行至少要有一侧。");
    if (names.length === 2) {
      fields(row, ["left", "right", "mode"]);
      check(row.mode === "same" || row.mode === "sep", "双侧行的候选约定无效。");
    } else fields(row, names);
    let width = 0;
    const sides = names.map(k => {
      const dest = row[k];
      list(dest);
      check(dest.length % 2 === 1, "每侧须按顶位置和各深度的两面给出奇数个子行号。");
      const targets = dest.map(rowId);
      const side = { left: k === "left", dest: targets, offset: width, axis: (dest.length + 1) / 2 };
      width += dest.length;
      return side;
    });
    const groups = (row.mode === "sep" ? sides.map(side => [side]) : [sides])
      .map(group => ({ sides: group, min: Math.min(...group.map(x => x.axis)) }));
    return { groups, width };
  });
  function layout(row) { return row < 0 ? tails[-1-row] : rows[row]; }
  // A long exponent is reduced only after a repeated value has been seen.
  // Every number used here is at most the supplied safe integer.
  function advance(x, count) {
    if (count <= n) {
      for (let i = 0; i < count; i++) {
        spend();
        if (t[x] === x) break;
        x = t[x];
      }
      return x;
    }
    const visited = new Map(), order = [];
    while (!visited.has(x)) {
      spend();
      visited.set(x, order.length);
      order.push(x);
      x = t[x];
    }
    const start = visited.get(x);
    return order[start + (count - start) % (order.length - start)];
  }
  function project(row, record) {
    if (row >= 0) return record;
    const l = layout(row).start;
    const r = record.type === "T" ? record.r : 1;
    const value = record.type === "T" ? record.a : record.t;
    return A(Math.min(n, l), r >= l ? null : advance(value, l - 1 - r));
  }
  return { n, s, t, J, mult, products, id, root, rowId, layout, advance, project, spend };
}


// Y.4–5. Numbers below n are leaves. Every other value has exactly one
// interned root. Form the faces lazily, including all recorded lower products.
function normalForm(term, model) {
  const { n, s, t, J, mult, id, spend } = model;
  const roots = [], index = new Map();
  function attach(k, b, a) {
    // Here k=0 is an internal tag for I. It never denotes zero-axis composition.
    if (k === 0 && a < n && J[a] !== null) return J[a];
    if (k === 1 && a < n && b < n) {
      const value = mult(b, a);
      if (value !== undefined) return value;
    }
    const key = k + "," + b + "," + a;
    let value = index.get(key);
    if (value === undefined) {
      spend(112);
      value = n + roots.length;
      roots.push({ k, b, a, s: undefined, t: undefined });
      index.set(key, value);
    }
    return value;
  }
  function face(x, sign) {
    spend();
    if (x < n) return sign === "s" ? s[x] : t[x];
    const p = roots[x - n];
    if (p[sign] === undefined) {
      if (p.k === 0) p[sign] = p.a;
      else if (p.k === 1) p[sign] = face(sign === "s" ? p.a : p.b, sign);
      else p[sign] = attach(p.k - 1, face(p.b, sign), face(p.a, sign));
    }
    return p[sign];
  }
  function iterate(x, sign, k) {
    for (let i = 0; i < k; i++) {
      if (x < n && sign === "t") return model.advance(x, k - i);
      const y = face(x, sign);
      if (x === y) break;
      x = y;
    }
    return x;
  }
  function product(k, b, a) {
    check(integer(k) && k > 0, "复合轴号须为正整数。");
    if (k > 8192) exhausted("所求项中的复合轴号超过上限。");
    check(iterate(b, "s", k) === iterate(a, "t", k), "项中有复合的两支输入不接合。");
    return attach(k, b, a);
  }
  function lift(x, count = 1) {
    for (let i = 0; i < count; i++) {
      spend();
      x = attach(0, -1, x);
    }
    return x;
  }
  function evalTerm(x) {
    spend();
    if (typeof x === "string") return id(x);
    list(x);
    const op = x[0];
    if (op === "s" || op === "t" || op === "I") {
      list(x, 2);
      const value = evalTerm(x[1]);
      return op === "I" ? attach(0, -1, value) : face(value, op);
    }
    list(x, 3);
    check(integer(op) && op > 0, "复合轴号须为正整数。");
    if (op > 8192) exhausted("根项中的复合轴号超过上限。");
    return product(op, evalTerm(x[1]), evalTerm(x[2]));
  }
  const root = evalTerm(term);
  return { root, roots, target: x => face(x, "t"), face, iterate, product, lift };
}

// Y.21–25. Saturate the least relation by forward additions only.
// A product of two comparing arrows is admitted by two recorded M entries.
function leafRelation(model) {
  const { n, s, t, products, spend } = model;
  const reach = Array.from({ length: n }, (_, x) => new Set([x]));
  for (let i = 0; i < n; i++) reach[s[i]].add(t[i]);
  let changed;
  function add(x, y) {
    if (!reach[x].has(y)) {
      spend(24);
      reach[x].add(y);
      changed = true;
    }
  }
  do {
    changed = false;
    for (let x = 0; x < n; x++) {
      for (const middle of reach[x]) {
        spend();
        if (x === middle) continue;
        for (const y of reach[middle]) {
          spend();
          add(x, y);
        }
      }
    }
    for (const [b, a, c] of products) {
      for (const [v, u, d] of products) {
        spend();
        if (reach[b].has(v) && reach[a].has(u)) add(c, d);
      }
    }
  } while (changed);
  return reach;
}

// Every C is constructed from a leaf or an already realizable pair.
// Enumerating by the larger index visits each ordered pair exactly once.
function records(model) {
  const { n, s, t, mult, products, id, spend } = model;
  const reach = leafRelation(model);
  const all = [], byKey = new Map();
  const keyOf = (source, target, leaf, values) =>
    [source, target, leaf === null ? "-" : leaf, values.join(",")].join("/");
  function insert(source, target, leaf, values) {
    const count = values.size;
    spend(1 + count * (1 + Math.ceil(Math.log2(count + 1))));
    const ids = Array.from(values).sort((x, y) => x - y);
    const key = keyOf(source, target, leaf, ids);
    let result = byKey.get(key);
    if (result === undefined) {
      spend(36 + count * 6);
      result = { type: "C", s: source, t: target, leaf, D: values, tag: "C" + all.length };
      byKey.set(key, result);
      all.push(result);
    }
    return result;
  }
  for (let x = 0; x < n; x++) insert(s[x], t[x], x, reach[x]);

  function recorded(b, a) {
    return b.leaf === null || a.leaf === null ? undefined : mult(b.leaf, a.leaf);
  }
  function reaches(b, a, goal) {
    for (const [v, u, d] of products) {
      spend();
      if (b.D.has(v) && a.D.has(u) && reach[d].has(goal)) return true;
    }
    return false;
  }
  function combine(b, a) {
    spend();
    if (b.s !== a.t) return null;
    const leaf = recorded(b, a);
    if (leaf !== undefined) return all[leaf];
    const D = new Set();
    for (const [v, u, d] of products) {
      spend();
      if (b.D.has(v) && a.D.has(u)) {
        for (const x of reach[d]) {
          spend();
          D.add(x);
        }
      }
    }
    return D.size === 0 ? null : insert(a.s, b.t, null, D);
  }
  if (products.length > 0) {
    for (let i = 0; i < all.length; i++) {
      for (let j = 0; j <= i; j++) {
        combine(all[i], all[j]);
        if (i !== j) combine(all[j], all[i]);
      }
    }
  }
  function parseC(x) {
    list(x, 5);
    check(x[0] === "C", "应给出可达记录 C。");
    const source = id(x[1]), target = id(x[2]);
    const leaf = x[3] === null ? null : id(x[3]);
    list(x[4]);
    const ids = x[4].map(id);
    check(ids.length > 0 && ids.every((a, i) => i === 0 || a > ids[i - 1]),
      "可达列须非空、无重复，并按题面名字的次序排列。");
    const result = byKey.get(keyOf(source, target, leaf, ids));
    check(result !== undefined, "给出的记录不在原表生成的可达记录列中。");
    return result;
  }
  return { all, parseC, recorded, reaches, combine };
}

function T(r, a) { return { type: "T", r, a, tag: "T" + r + "/" + a }; }

// Compute Y.29's *designated* record. An admissible later target equality
// or a T record of a value that admits C cannot substitute for this one.
function designated(value, model, store) {
  const { n, spend } = model;
  const memo = new Map();
  function C(x) {
    spend();
    if (x < n) return store.all[x];
    if (memo.has(x)) return memo.get(x);
    const p = value.roots[x - n];
    let result = null;
    if (p.k === 1) {
      const left = C(p.b), right = C(p.a);
      if (left && right) result = store.combine(left, right);
    }
    memo.set(x, result);
    return result;
  }
  value.recordC = C;
  const c = C(value.root);
  if (c) return c;
  let x = value.root, count = 0;
  do {
    x = value.target(x);
    count++;
  } while (x >= n);
  return T(count, x);
}


// Y.31. With the pick fixed, each independent position has a set of
// allowed records. "accept" tests either the submitted child or the
// existence of a child not blocked by a strictly lower negative rank.
function admissible(group, subject, pick, accept, model, store) {
  const { t, s, J, mult, spend } = model;
  const first = group.min === 1;
  if (first && subject.type !== "C") return false;
  const { advance } = model;
  for (const side of group.sides) {
    spend();
    const { left, axis, dest, offset } = side;
    if (axis === 1) {
      if (pick.s !== subject.t || pick.t !== subject.s) return false;
      const gamma = left ? pick : subject;
      const alpha = left ? subject : pick;
      const v = J[left ? subject.s : subject.t];
      if (v === null || !store.reaches(gamma, alpha, v)) return false;

      // T is always available. For C the two actual inputs must be leaves
      // with a recorded product, not merely a reachable product.
      let good = accept(offset, dest[0], T(1, v));
      if (!good) {
        const u = store.recorded(gamma, alpha);
        if (u !== undefined) {
          for (const eta of store.all) {
            spend();
            if (eta.s === u && eta.t === v && accept(offset, dest[0], eta)) {
              good = true;
              break;
            }
          }
        }
      }
      if (!good) return false;
      continue;
    }

    const r = subject.type === "C" ? 1 : subject.r;
    if (r > axis - 1) return false;
    const a = advance(subject.type === "C" ? subject.t : subject.a, axis - 1 - r);
    // A mixed group uses the *same* beta as its axis-one side.
    const b = first ? advance(pick.t, axis - 2) : advance(pick, axis - group.min);
    if (s[b] !== t[a] || t[b] !== s[a]) return false;
    const c = J[left ? s[a] : t[a]];
    if (c === null || (left ? mult(b, a) : mult(a, b)) !== c) return false;

    // Slot 0 is the top. Slots 2j-1,2j are the negative and positive faces.
    for (let i = 0; i < dest.length - 1; i++) {
      spend();
      if (!accept(offset + i, dest[i], T(axis - Math.ceil(i / 2), c))) return false;
    }
    const last = dest.length - 1;
    const acceptLast = record => accept(offset + last, dest[last], record);
    const v = J[c];
    if (v === null) {
      if (!acceptLast(T(1, c))) return false;
    } else if (axis > 2) {
      if (!acceptLast(store.all[v])) return false;
    } else {
      let good = false;
      for (const eta of store.all) {
        spend();
        if (eta.s === c && eta.t === c && eta.D.has(v) && acceptLast(eta)) {
          good = true;
          break;
        }
      }
      if (!good) return false;
    }
  }
  return true;
}

function key(row, record) { return row + ":" + record.tag; }
function A(width, a) { return { type: "A", width, a, tag: "A" + width + "/" + a }; }

function parseKey(pair, model, store) {
  list(pair, 2);
  const row = model.rowId(pair[0]);
  const x = pair[1];
  list(x);
  let record;
  if (row < 0) {
    list(x, 3);
    const { n, id } = model;
    const { start, step } = model.layout(row);
    const w = x[1];
    check(x[0] === "A" && integer(w) && w >= 1 && w <= n &&
      (w === n || (w >= start && (w - start) % step === 0)),
      "尾节点的记录类型或宽度与所给轴列不符。");
    check(x[2] !== null || w === Math.min(start, n), "空原值只能出现在入口宽度。");
    record = A(w, x[2] === null ? null : id(x[2]));
  } else if (x[0] === "T") {
    list(x, 3);
    check(integer(x[1]) && x[1] > 0, "取靶次数须为正整数。");
    record = T(x[1], model.id(x[2]));
  } else record = store.parseC(x);
  return { row, record, tag: key(row, record) };
}

// A tail at axis k sends a position of depth j to t^(j+d-1)c. Never
// evaluate k+d or j+d-1 as an unbounded Number: advance by d-1 first.
function admissibleTail(node, group, b, accept, model) {
  const { row, record } = node;
  const { a, width } = record;
  if (a === null) return false;
  const { s, t, J, mult, advance, n, spend } = model;
  const { step } = model.layout(row);
  if (s[b] !== t[a] || t[b] !== s[a]) return false;
  const next = step >= n - width ? n : width + step;
  for (const { left, index } of group.sides) {
    const c = J[left ? s[a] : t[a]];
    if (c === null || (left ? mult(b, a) : mult(a, b)) !== c) return false;
    let child = advance(c, step - 1);
    for (let j = 0; j < width; j++) {
      spend();
      if (!accept(index * width + j, row, A(next, child))) return false;
      child = t[child];
    }
  }
  return true;
}

function transition(node, group, pick, accept, model, store) {
  if (node.row < 0) return admissibleTail(node, group, pick, accept, model);
  return admissible(group, node.record, pick,
    (slot, row, record) => accept(slot, row, model.project(row, record)), model, store);
}

function proofTable(raw, yes, model, store) {
  const { id, spend } = model;
  fields(raw, ["nodes"]);
  list(raw.nodes);
  check(raw.nodes.length > 0, "证书中没有节点。");
  const nodes = new Map();
  function decode(pair) { return parseKey(pair, model, store); }
  for (const entry of raw.nodes) {
    spend(8);
    fields(entry, yes ? ["at", "picks", "children"] : ["at", "rank"]);
    const node = decode(entry.at);
    check(!nodes.has(node.tag), "证书中出现重复的行号与记录。");
    if (yes) {
      const plan = model.layout(node.row);
      const { groups } = plan;
      const width = node.row < 0 ? node.record.width * plan.active.length : plan.width;
      list(entry.picks, groups.length);
      list(entry.children, width);
      node.picks = groups.map((group, i) => {
        const pick = entry.picks[i];
        if (group.min === 1) return store.parseC(pick);
        list(pick, 2);
        check(pick[0] === "B", "高轴候选组须给出最小轴处的原值。");
        return id(pick[1]);
      });
      node.children = entry.children.map(pair => decode(pair).tag);
    } else {
      check(integer(entry.rank) && entry.rank >= 1 && entry.rank <= raw.nodes.length,
        "负证书的秩须在一至节点数之间。");
      node.rank = entry.rank;
    }
    nodes.set(node.tag, node);
  }
  return nodes;
}

function positive(nodes, root, model, store) {
  const seen = new Set([root]);
  for (const tag of seen) {
    const node = nodes.get(tag);
    check(node !== undefined, "正证书没有列出某个后继节点。");
    const { groups } = model.layout(node.row);
    const accept = (slot, row, record) => node.children[slot] === key(row, record);
    for (let i = 0; i < groups.length; i++) {
      check(transition(node, groups[i], node.picks[i], accept, model, store),
        "正证书的候选、子行号或位置记录不符合题面。");
    }
    for (const child of node.children) seen.add(child);
  }
  check(seen.size === nodes.size, "正证书中有不能从指定根到达的节点。");
}

function negative(nodes, model, store) {
  // Negate "each output has some strictly lower blocked child".
  // A surviving output exists iff in EVERY group there is ONE common
  // pick for which EACH position admits SOME unblocked child.
  // Positions are independent only AFTER the group pick has been fixed.
  for (const node of nodes.values()) {
    let allSurvive = true;
    const unblocked = (_slot, row, record) => {
      const child = nodes.get(key(row, record));
      return child === undefined || child.rank >= node.rank;
    };
    for (const group of model.layout(node.row).groups) {
      let groupSurvives = false;
      const first = group.min === 1;
      const length = first ? store.all.length : model.n;
      for (let i = 0; i < length; i++) {
        model.spend();
        const pick = first ? store.all[i] : i;
        if (transition(node, group, pick, unblocked, model, store)) groupSurvives = true;
      }
      if (!groupSurvives) allSurvive = false;
    }
    check(!allSurvive, "负证书遗漏了一份不受任何严格低秩子节点阻断的合法输出。");
  }
}

function checked(question, certificate, spend) {
  const q = readJSON(question, 100_000, spend);
  const cert = readJSON(certificate, 500_000, spend);
  const v2 = object(q) && own(q, "tails");
  fields(cert, ["format", "question", "answer", "proof"]);
  check(cert.format === (v2 ? TAIL_FORMAT : FORMAT), "证书版本与题面不符。");
  check(cert.answer === "yes" || cert.answer === "no", "证书结论只能是 yes 或 no。");
  check(equalJSON(q, cert.question), "证书中的题面与待核题面不一致。");
  const model = readQuestion(q, spend, v2);
  const value = normalForm(q.term, model);
  const store = records(model);
  const root = key(model.root, model.project(model.root, designated(value, model, store)));
  const yes = cert.answer === "yes";
  const nodes = proofTable(cert.proof, yes, model, store);
  check(nodes.has(root), "证书缺少由根项及起始行确定的指定根记录。");
  if (yes) positive(nodes, root, model, store);
  else negative(nodes, model, store);
  return { q, model, store, value, root, nodes, answer: cert.answer };
}

function failed(error) {
  try {
    if (error instanceof Failure) return { ok: false, status: error.status, reason: error.message };
    if (error instanceof RangeError) return { ok: false, status: "exhausted", reason: "独立重放超过运行环境的容量。" };
  } catch { /* A hostile proxy can also throw during prototype inspection. */ }
  return { ok: false, status: "error", reason: "独立重放未完成，无法确认结论。" };
}

export function verifyFaceSpectrum(question, certificate, options = {}) {
  try {
    const { answer } = checked(question, certificate, budget(options));
    return { ok: true, status: answer, answer };
  } catch (error) { return failed(error); }
}


// The path is a finite sequence of actual heads. It is checked separately
// from the finite strategy; no normal-form equality replaces literal linkage.
function readTerms(terms, model, value) {
  list(terms);
  const values = [], used = new Uint8Array(terms.length);
  function ref(k, end = terms.length) {
    check(integer(k) && k >= 0 && k < end, "项号越界，或子项没有先于所引用的项给出。");
    return k;
  }
  for (const term of terms) {
    const i = values.length;
    model.spend();
    if (typeof term === "string") {
      values.push(model.id(term));
      continue;
    }
    list(term);
    const op = term[0];
    if (op === "s" || op === "t" || op === "I") {
      list(term, 2);
      const a = values[ref(term[1], i)];
      values.push(op === "I" ? value.lift(a) : value.face(a, op));
    } else {
      list(term, 3);
      values.push(value.product(op, values[ref(term[1], i)], values[ref(term[2], i)]));
    }
  }
  function mark(k) {
    ref(k);
    used[k] = 1;
    return values[k];
  }
  function matches(k, raw) {
    model.spend();
    const t = terms[k];
    if (typeof t === "string" || typeof raw === "string") return t === raw;
    if (t.length !== raw.length || t[0] !== raw[0]) return false;
    for (let j = 1; j < t.length; j++) if (!matches(t[j], raw[j])) return false;
    return true;
  }
  function matchesLift(k, times, b) {
    while (times-- > 0) {
      model.spend();
      const t = terms[k];
      if (typeof t === "string" || t[0] !== "I") return false;
      k = t[1];
    }
    return typeof terms[k] === "string" && model.id(terms[k]) === b;
  }
  function finish() {
    for (let i = terms.length - 1; i >= 0; i--) {
      check(used[i], "项表中含有未被头部或其子项引用的项。");
      const t = terms[i];
      if (Array.isArray(t)) for (let j = 1; j < t.length; j++) used[t[j]] = 1;
    }
  }
  return { mark, matches, matchesLift, finish };
}

function actualRecord(x, rec, axis, value) {
  if (rec.type === "C") return value.recordC(x) === rec;
  if (rec.type === "T") return value.iterate(x, "t", rec.r) === rec.a;
  return rec.a !== null && value.iterate(x, "t", axis - 1) === rec.a;
}

// Before correcting at depth j, the j-fold faces of the two current
// endpoints are exactly the endpoints required at that depth: projection
// lowers every remaining product axis and every lift by j (formulas (Y1) and
// (Y3) and the one-face rule for higher products).
function checkCylinder(left, k, z, y, slots, start, value, spend) {
  const { iterate, face, product, lift } = value;
  const s = iterate(z, "s", k), t = iterate(z, "t", k);
  check(iterate(y, "s", k) === t && iterate(y, "t", k) === s, "实际候选不满足反向条件。");
  let u = left ? product(k, y, z) : product(k, z, y);
  const p = left ? s : t;
  let v = lift(p, k);
  check(iterate(u, "s", k) === p && iterate(u, "t", k) === p &&
    iterate(v, "s", k) === p && iterate(v, "t", k) === p, "收缩两端的高阶边界不相同。");
  for (let j = k - 1; j > 0; j--) {
    spend();
    const minus = slots[start + 2 * j - 1], plus = slots[start + 2 * j];
    check(face(minus, "s") === iterate(u, "s", j) &&
      face(minus, "t") === iterate(v, "s", j), "源面位置的协调胞边界不合。");
    check(face(plus, "s") === iterate(u, "t", j) &&
      face(plus, "t") === iterate(v, "t", j), "靶面位置的协调胞边界不合。");
    u = product(j, lift(plus, j - 1), u);
    v = product(j, v, lift(minus, j - 1));
  }
  check(face(slots[start], "s") === u && face(slots[start], "t") === v,
    "顶位置的协调胞不连接两条修正端点。");
}

// Expand the rows on the chosen address only. Each actual depth j has a
// separate slot for each sign. The representative key may be shared, yet
// the values and the term numbers in these slots are checked individually.
function tailCells(node, axis, slots, state) {
  const { model, value } = state;
  const { n, t, J, spend, advance } = model;
  const { step, active } = model.layout(node.row);
  const { width, a } = node.record;
  check(a !== null && width === Math.min(n, axis), "实际轴号和尾谱记录不相容。");
  const nextWidth = step >= n - width ? n : width + step;
  const tags = new Array(slots.length);
  for (const { left, index } of active) {
    const c = J[left ? model.s[a] : t[a]];
    check(c !== null, "尾谱一侧缺少提升记录。");
    const v = J[c];
    if (v !== null) {
      const deepest = slots[(index + 1) * (2 * axis - 1) - 1];
      const eta = value.recordC(deepest);
      check(axis > 2 ? eta === state.store.all[v] :
        eta !== null && eta.s === c && eta.t === c && eta.D.has(v),
        "尾谱最深靶面不满足提升记录所要求的可达条件。");
    }
    let current = advance(c, step - 1);
    const first = new Map();
    for (let j = 0; j < axis; j++) {
      spend();
      if (j < width && !first.has(current)) first.set(current, j);
      const representative = j < width ? j : first.get(current);
      check(representative !== undefined, "有限靶轨道没有覆盖实际深度。");
      const tag = node.children[index * width + representative];
      check(tag === key(node.row, A(nextWidth, current)), "尾谱轨道与策略的子键不同。");
      for (let i = j === 0 ? 0 : 2 * j - 1; i <= 2 * j; i++) {
        const slot = index * (2 * axis - 1) + i;
        // k-j actual target steps give c. The remaining steps equal d-1+j,
        // already applied to c above; even an enormous d needs no expansion.
        check(value.iterate(slots[slot], "t", axis - j) === c, "尾谱实际位置的取靶记录不合。");
        tags[slot] = tag;
      }
      current = t[current];
    }
  }
  return tags;
}

function rowCells(node, plan, slots, state) {
  const { model, value, store } = state;
  const accept = (slot, row, rec) => {
    const record = model.project(row, rec);
    if (node.children[slot] !== key(row, record)) return false;
    if (!actualRecord(slots[slot], rec, 0, value)) return false;
    return row >= 0 || actualRecord(slots[slot], record, model.layout(row).start, value);
  };
  for (let g = 0; g < plan.groups.length; g++) {
    check(admissible(plan.groups[g], node.record, node.picks[g], accept, model, store),
      "实际位置不接受证书传给它的记录。");
  }
  return node.children;
}

function checkPath(state, address, expansion) {
  const { model, value, store, q, nodes } = state;
  list(address);
  for (const part of address) {
    list(part, 2);
    check((part[0] === "left" || part[0] === "right") &&
      integer(part[1]) && part[1] >= 0, "地址须逐步给出侧别与非负的位置号。");
  }
  fields(expansion, ["format", "address", "terms", "heads"]);
  check(expansion.format === PATH_FORMAT && equalJSON(address, expansion.address),
    "展开版本或所给地址不符。");
  list(expansion.heads, address.length + 1);
  const graph = readTerms(expansion.terms, model, value);
  let expected = state.root, from, tailAxis;
  for (let depth = 0; depth <= address.length; depth++) {
    model.spend();
    const head = expansion.heads[depth];
    fields(head, ["at", "main", "picks", "cells"]);
    const node = nodes.get(expected);
    check(parseKey(head.at, model, store).tag === expected, "此处的策略键不是前缀指定的键。");
    const z = graph.mark(head.main);
    if (depth === 0) check(graph.matches(head.main, q.term), "根项没有逐字保留题面所给的项。");
    else check(head.main === from, "主项没有沿用父位置的同一项号。");
    const plan = model.layout(node.row);
    const tail = node.row < 0;
    const axis = tail ? (tailAxis ?? plan.start) : 0;
    if (axis > 8192 || (!tail && plan.groups.some(g => g.sides.some(s => s.axis > 8192)))) {
      exhausted("实际头部的轴号超过展开上限。");
    }
    check(actualRecord(z, node.record, axis, value), "主项没有所列的实际输入记录。");
    list(head.picks, plan.groups.length);
    list(head.cells, tail ? plan.active.length * (2 * axis - 1) : plan.width);
    const slots = head.cells.map(graph.mark);
    let branch = null;
    const part = address[depth];
    for (let i = 0; i < plan.groups.length; i++) {
      const group = plan.groups[i], smallest = tail ? axis : group.min;
      const y = graph.mark(head.picks[i]);
      check(smallest === 1 ? value.recordC(y) === node.picks[i] :
        graph.matchesLift(head.picks[i], smallest - 1, node.picks[i]),
        "实际候选与证书中的候选记录不一致。");
      for (const side of group.sides) {
        const k = tail ? axis : side.axis;
        const offset = tail ? side.index * (2 * k - 1) : side.offset;
        if (part && side.left === (part[0] === "left")) {
          check(part[1] < 2 * k - 1, "地址中的位置号超出了相应侧的范围。");
          branch = offset + part[1];
        }
        checkCylinder(side.left, k, z, y, slots, offset, value, model.spend);
      }
    }
    const tags = tail ? tailCells(node, axis, slots, state) : rowCells(node, plan, slots, state);
    if (part) {
      check(branch !== null, "地址指定的一侧没有头部。");
      from = head.cells[branch];
      expected = tags[branch];
      if (tail && plan.step > 8192 - axis) exhausted("下一头部的实际轴号超过展开上限。");
      tailAxis = tail ? axis + plan.step : undefined;
    }
  }
  graph.finish();
}

export function verifyFaceSpectrumPath(question, certificate, address, expansion, options = {}) {
  try {
    const spend = budget(options);
    const state = checked(question, certificate, spend);
    check(state.answer === "yes", "只有通过独立重放的正证书才可展开。");
    checkPath(state, readJSON(address, 100_000, spend), readJSON(expansion, 500_000, spend));
    return { ok: true, status: "expanded" };
  } catch (error) { return failed(error); }
}

// The classification theorem needs hypotheses beyond the legality of a
// table. Check them in the verifier's model, before inspecting any answers.
export function verifyFaceClassDomain(question, anchor, options = {}) {
  try {
    const spend = budget(options);
    const q = readJSON(question, 100_000, spend);
    const m = readQuestion(q, spend, own(q, "tails"));
    const v = normalForm(q.term, m), e = m.id(anchor);
    const outside = reason => ({ok:false, status:"unsupported", reason});
    if (m.s[e] !== e || m.t[e] !== e || m.J[e] !== e || m.mult(e, e) !== e)
      return outside("分类需要锚定原值的两面、提升及第一轴自复合都等于该原值。");
    if (v.face(v.root, "s") !== e || v.face(v.root, "t") !== e)
      return outside("分类要求根项的源和靶在正规式模型中都等于指定的原值。");
    const R = leafRelation(m);
    for (const b of R[e]) {
      spend();
      if (b !== e && R[b].has(e))
        return outside("原值 "+q.names[b]+" 与 "+anchor+" 双向可达，超出此分类判据的范围。可用 root 判定指定的谱。");
    }
    return {ok:true, status:"applicable"};
  } catch (error) { return failed(error); }
}
