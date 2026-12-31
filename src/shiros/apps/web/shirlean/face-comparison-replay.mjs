// Independent Y.35fa–fq replay. No generator or search dependency.
// Table and record primitives follow the independently checked Y.1–35 replay.
const QUESTION_FORMAT = "shirlean.face-comparison/1";
const CERT_FORMAT = "shirlean.face-comparison-certificate/1";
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
function readTable(q, spend) {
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
  return { n, s, t, J, mult, products, id, advance, spend };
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
  return { root, roots, target: x => face(x, "t") };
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
// existence of a child for which no refusal has been established.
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
function failed(error) {
  try {
    if (error instanceof Failure) return { ok: false, status: error.status, reason: error.message };
    if (error instanceof RangeError) return { ok: false, status: "exhausted", reason: "独立重放超过运行环境的容量。" };
  } catch { /* A hostile proxy can also throw during prototype inspection. */ }
  return { ok: false, status: "error", reason: "独立重放未完成，无法确认结论。" };
}

// Two partial tables. The certificate supplies neither internal labels nor calculations.
function prepare(unit, N, spend) {
  const model = readTable(unit.table, spend);
  const { n, s, t, J, mult, id, advance } = model;
  const e = id(unit.e), d = id(unit.d);
  check(s[e] === e && t[e] === e && J[e] === e && s[d] === e &&
    t[d] === e && mult(d, e) === e, "指定的固定原值和延长用原值不满足表内条件。");
  const orbit = new Set();
  let height = 1;
  for (let a = 0; a < n; a++) {
    let x = a, k = 0;
    while (x !== e && k < N) {
      spend();
      x = t[x];
      k++;
    }
    if (x === e) {
      height = Math.max(height, k);
      orbit.add(a);
    }
  }
  const value = normalForm(unit.term, model);
  check(orbit.has(value.target(value.root)), "根项在正规式中取靶一次后须为能到达指定固定值的原值。");
  const store = records(model);
  const root = designated(value, model, store);
  const F = new Map();
  for (const a of orbit) {
    const rec = T(1, a);
    F.set(rec.tag, rec);
  }
  for (const rec of store.all) if (orbit.has(rec.t)) F.set(rec.tag, rec);
  function parse(raw, r) {
    list(raw);
    if (raw[0] === "C") {
      const rec = store.parseC(raw);
      check(r === 1 && orbit.has(rec.t), "给出的 C 记录在当前次数或取靶范围内不可用。");
      return rec;
    }
    list(raw, 3);
    const a = id(raw[2]);
    check(raw[0] === "T" && raw[1] === r && orbit.has(a), "T 记录的类型、次数或原值不符。");
    return T(r, a);
  }
  // Only labels in the orbit are used as inputs of a high-only group.
  // Precompute t^k for these labels. The table is constant after height steps.
  const powers = [Array.from({ length: n }, (_, i) => i)];
  spend(height * n);
  for (let k = 1; k <= height; k++) powers.push(powers[k - 1].map(a => t[a]));
  model.advance = (a, k) => orbit.has(a) ? powers[Math.min(height, k)][a] : advance(a, k);
  return { ...model, orbit, height, e, d, F, store, root, parse };
}

// Only strict backward references are accepted. In particular no rank for a
// right-table rejection is inferred from a circular family of assumptions.
function checkNegative(proof, left, right, spend) {
  fields(proof, ["height", "nodes"]);
  list(proof.nodes);
  const length = proof.nodes.length;
  check(length > 0 && integer(proof.height) && proof.height > 0,
    "否定证书须有根节点和正的检验高度。");
  spend(length * 8);
  const nodes = [], used = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    const raw = proof.nodes[i];
    check(object(raw), "检验节点须为对象。");
    const expanded = own(raw, "head");
    fields(raw, expanded ? ["r", "input", "reject", "head", "picks"] : ["r", "input", "reject"]);
    const r = raw.r;
    check(integer(r) && r > 0, "有限检验节点的次数须为正整数。");
    const input = left.parse(raw.input, r), reject = new Map();
    list(raw.reject);
    for (const a of raw.reject) {
      const rec = right.parse(a, r);
      check(!reject.has(rec.tag), "同一节点的拒绝记录重复。");
      reject.set(rec.tag, rec);
    }
    const node = { r, input, reject, height: 0, expanded };
    if (!expanded) {
      check(reject.size === 0, "未展开处只保留输入，不能拒绝任何记录。");
      nodes.push(node);
      continue;
    }
    const head = raw.head;
    check(object(head), "已展开节点须给出头部要求。");
    const names = ["left", "right"].filter(k => own(head, k));
    check(names.length > 0, "已展开处至少须有一侧。");
    if (names.length === 2) {
      fields(head, ["left", "right", "mode"]);
      check(head.mode === "same" || head.mode === "sep", "两侧须约定共用或分选。");
    } else fields(head, names);
    let width = 0;
    const sides = names.map(k => {
      const dest = head[k];
      list(dest);
      check(dest.length % 2 === 1, "每侧位置数须为正奇数。");
      const axis = (dest.length + 1) / 2;
      if (axis > 8192) exhausted("头部要求中的轴号超过上限。");
      const side = { left: k === "left", axis, offset: width, dest };
      width += dest.length;
      for (let slot = 0; slot < dest.length; slot++) {
        spend();
        const j = dest[slot];
        check(integer(j) && j >= 0 && j < i, "子节点必须严格早于父节点。");
        used[j] = 1;
        const child = nodes[j];
        check(child.r === axis - Math.ceil(slot / 2), "子节点的实际次数与所处位置不符。");
        node.height = Math.max(node.height, 1 + child.height);
        if (child.expanded) continue;
        // Canonical leaf records only on the left, at the two variable places.
        // The other checks below still verify that these records are legal.
        if (axis === 1) check(child.input.type === "T", "第一轴直接通叶时须传 T 记录。");
        if (axis === 2 && slot === 2 && child.input.type === "C") {
          const c = child.input.t;
          check(left.J[c] !== null && child.input.leaf === left.J[c],
            "第二轴最深靶面直接通叶时须使用指定提升的叶记录。");
        }
      }
      return side;
    });
    const groups = (head.mode === "sep" ? sides.map(side => [side]) : [sides])
      .map(group => ({ sides: group, min: Math.min(...group.map(side => side.axis)) }));
    list(raw.picks, groups.length);
    for (let j = 0; j < groups.length; j++) {
      const group = groups[j], choice = raw.picks[j];
      let pick;
      if (group.min === 1) pick = left.store.parseC(choice);
      else {
        list(choice, 2);
        check(choice[0] === "B", "纯高轴组须给出原值候选。");
        pick = left.id(choice[1]);
      }
      const exact = (_, dest, next) => nodes[dest].input.tag === next.tag;
      check(admissible(group, input, pick, exact, left, left.store),
        "左表填写的候选或至少一个独立位置的输入不合法。");
    }
    // A surviving output exists exactly if every candidate group can choose
    // one legal pick and, at every position, a record outside the rejection.
    // No normalization of variable leaf records is used on this side.
    const survives = (_, dest, next) => !nodes[dest].reject.has(next.tag);
    for (const rec of reject.values()) {
      let all = true;
      for (const group of groups) {
        let some = false;
        for (const pick of group.min === 1 ? right.store.all : right.orbit) {
          spend();
          if (admissible(group, rec, pick, survives, right, right.store)) {
            some = true;
            break;
          }
        }
        if (!some) { all = false; break; }
      }
      check(!all, "右表拒绝列遗漏了一份在各位置都能通过的整项输出。");
    }
    nodes.push(node);
  }
  // With strict backward edges, requiring a parent for every node but the
  // last is exactly reachability from the last node.
  for (let i = 0; i < length - 1; i++) check(used[i] === 1, "检验含有不能从根到达的节点。");
  const root = nodes[length - 1];
  check(root.r === 1 && root.input.tag === left.root.tag && root.reject.has(right.root.tag),
    "根必须绑定左表的指定记录，并拒绝右表的指定记录。");
  check(root.height === proof.height, "证书高度与实际检验高度不符。");
}

function loadMasks(proof, left, right, N, spend) {
  fields(proof, ["left", "right", "F", "G"]);
  const f = left.F.size + right.F.size;
  const g = left.orbit.size + right.orbit.size;
  const statesF = [], statesG = [];
  for (const [model, dict] of [[left, proof.left], [right, proof.right]]) {
    list(dict, model.F.size);
    model.fbit = new Map();
    model.gbit = new Map();
    for (const raw of dict) {
      const rec = model.parse(raw, 1);
      check(model.F.has(rec.tag) && !model.fbit.has(rec.tag), "F 字典有重复或非本表的记录。");
      const bit = 1n << BigInt(f - 1 - statesF.length);
      model.fbit.set(rec.tag, bit);
      statesF.push({ model, rec, bit });
    }
    for (const a of model.orbit) {
      const bit = 1n << BigInt(g - 1 - statesG.length);
      model.gbit.set(a, bit);
      statesG.push({ model, rec: T(2, a), bit });
    }
  }
  function mask(text, width) {
    check(typeof text === "string" && text.length === width && !/[^01]/u.test(text),
      "位串须只含零和一，且长度应与相应字典一致。");
    spend(1 + Math.ceil(width / 32));
    return BigInt("0b" + text);
  }
  list(proof.F); list(proof.G);
  if (proof.F.length > 16384 || proof.G.length > 16384) exhausted("结果表行数超过上限。");
  const F = new Set(), G = new Map();
  const A = left.fbit.get(left.root.tag), B = right.fbit.get(right.root.tag);
  for (const text of proof.F) {
    const w = mask(text, f);
    check(!F.has(w), "F 的结果位串重复。");
    check((w & A) === 0n || (w & B) !== 0n, "F 行含左根的指定输入，却不含右根的指定输入。");
    F.add(w);
  }
  let high = 2;
  for (const entry of proof.G) {
    list(entry, 2);
    const [from, text] = entry;
    check(integer(from) && from >= 2, "G 行的可用次数须为不小于二的整数。");
    const w = mask(text, g);
    check(!G.has(w), "G 的结果位串重复。");
    high = Math.max(high, from);
    G.set(w, from);
  }
  const allF = (1n << BigInt(f)) - 1n, allG = (1n << BigInt(g)) - 1n;
  check(F.has(allF) && G.get(allG) === 2, "缺少未展开处的全一结果或其初始次数有误。");
  if (high > 8192 - 3 * N - 3) exhausted("正证书闭合检验所需的轴号超过上限。");
  return { F, G, statesF, statesG, allG, C: high + N, K: high + 3 * N + 3, high };
}


// A high side has one root-dependent label c for every child. For a fixed
// independent choice of child results, record exactly the labels c that pass.
// The source and target at the greatest depth are separately selected F rows.
function highProfiles(masks, spend) {
  const { F, G, statesG, allG, high, K } = masks;
  const src = new Set(), trg2 = new Set(), trg3 = new Set();
  const descriptors = statesG.map(({ model, rec, bit }) => {
    const c = rec.a, v = model.J[c];
    const source = model.fbit.get(T(1, c).tag);
    const ordinary = v === null ? source : model.fbit.get(model.store.all[v].tag);
    let special = ordinary;
    if (v !== null) {
      for (const eta of model.store.all) {
        spend();
        if (eta.s === c && eta.t === c && eta.D.has(v))
          special |= model.fbit.get(eta.tag);
      }
    }
    return { bit, source, ordinary, special };
  });
  for (const row of F) {
    let a = 0n, b = 0n, c = 0n;
    for (const desc of descriptors) {
      spend();
      if (row & desc.source) a |= desc.bit;
      if (row & desc.special) b |= desc.bit;
      if (row & desc.ordinary) c |= desc.bit;
    }
    src.add(a); trg2.add(b); trg3.add(c);
  }
  let held = 0;
  function intersect(X, Y) {
    spend(X.size * Y.size);
    const Z = new Set();
    for (const x of X) for (const y of Y) {
      Z.add(x & y);
      if (Z.size > 100000) exhausted("同侧结果的中间交集数超过上限。");
    }
    return Z;
  }
  const last2 = intersect(src, trg2), last3 = intersect(src, trg3);
  const byStart = new Map(), available = new Set();
  for (const [row, from] of G) {
    if (!byStart.has(from)) byStart.set(from, []);
    byStart.get(from).push(row);
  }
  const side = [];
  let twice = new Set([allG]), stable = K;
  for (let k = 2; k <= K; k++) {
    for (const row of byStart.get(k) ?? []) available.add(row);
    // twice represents two independent G choices for each 2 <= r < k.
    const top = intersect(twice, available);
    side[k] = intersect(top, k === 2 ? last2 : last3);
    held += side[k].size;
    if (held > 750000) exhausted("各轴同侧结果的累计规模超过上限。");
    const next = intersect(top, available);
    // The all-one row implies twice is contained in top and top in next.
    // Once all thresholds are active, equality by size implies stability.
    if (k >= Math.max(3, high) && next.size === twice.size) {
      stable = k;
      break;
    }
    twice = next;
  }
  return { side, stable };
}

// For an axis-one side calculate all top records available to each legal
// subject/pick pair. A reachable product suffices for T, not for C.
function firstOptions(masks, isLeft, spend) {
  return masks.statesF.map(({ model, rec }) => {
    const choices = [];
    if (rec.type !== "C") return choices;
    const v = model.J[isLeft ? rec.s : rec.t];
    if (v === null) return choices;
    const store = model.store;
    for (let j = 0; j < store.all.length; j++) {
      spend();
      const beta = store.all[j];
      if (beta.s !== rec.t || beta.t !== rec.s) continue;
      const gamma = isLeft ? beta : rec, alpha = isLeft ? rec : beta;
      if (!store.reaches(gamma, alpha, v)) continue;
      let targets = model.fbit.get(T(1, v).tag);
      const u = store.recorded(gamma, alpha);
      if (u !== undefined) {
        for (const eta of store.all) {
          spend();
          if (eta.s === u && eta.t === v) targets |= model.fbit.get(eta.tag);
        }
      }
      spend(4 + Math.ceil(j / 32));
      choices.push({ betaBit: 1n << BigInt(j), targets });
    }
    return choices;
  });
}

// Keep the full mask of eligible candidates for every input in a common
// group. In separated groups only nonemptiness of each such mask is used.
function checkPositive(proof, left, right, N, spend) {
  const masks = loadMasks(proof, left, right, N, spend);
  const { F, G, statesF, statesG, C, K } = masks;
  const { side, stable } = highProfiles(masks, spend);
  const height = Math.max(left.height, right.height);
  const profiles = new Map();
  let vectorCells = 0;
  function summary(key, states, rows, parts, uniform = false) {
    const singles = new Set(), candidates = [];
    spend(states.length * rows.size);
    // On a high side, a child mask only rules out a given input wholesale:
    // c depends on the input, never on the legal pick. Keep the unconditional
    // candidate vector once and use the result masks to impose this filter.
    const added = states.length * (uniform ? 1 : rows.size);
    if (vectorCells + added > 2_000_000)
      exhausted("候选检验的中间记录超过上限。");
    if (uniform) candidates.push(parts.map(part => part ? part.picks : 0n));
    for (const row of rows) {
      let membership = 0n;
      const v = [];
      for (let j = 0; j < states.length; j++) {
        const part = parts[j];
        let eligible = 0n;
        if (uniform) {
          if (part && (row & part.test)) eligible = part.picks;
        } else {
          spend(part.length);
          for (const option of part) if (option.targets & row) eligible |= option.betaBit;
          v.push(eligible);
        }
        if (eligible) membership |= states[j].bit;
      }
      singles.add(membership);
      if (!uniform) candidates.push(v);
    }
    vectorCells += added;
    const result = { id: profiles.size, singles, candidates, uniform };
    profiles.set(key, result);
    return result;
  }
  function first(isLeft) {
    const key = isLeft ? "FL" : "FR";
    if (profiles.has(key)) return profiles.get(key);
    return summary(key, statesF, F, firstOptions(masks, isLeft, spend));
  }
  function high(r, k, isLeft, groupMin) {
    const firstInput = r === 1, mixed = groupMin === 1;
    const delta = Math.min(k - 1 - r, height);
    const gap = Math.min(k - (mixed ? 2 : groupMin), height);
    const shape = Math.min(k, stable);
    const key = [firstInput,isLeft,mixed,delta,gap,shape].join("/");
    if (profiles.has(key)) return profiles.get(key);
    const states = firstInput ? statesF : statesG;
    const parts = states.map(({ model, rec }) => {
      spend();
      if (mixed && rec.type !== "C") return null;
      const { advance, s, t, J, mult, store, orbit } = model;
      const a = advance(rec.type === "C" ? rec.t : rec.a, delta);
      const c = J[isLeft ? s[a] : t[a]];
      if (c === null) return null;
      let picks = 0n;
      function permits(z) {
        const b = advance(z, gap);
        if (s[b] !== t[a] || t[b] !== s[a]) return false;
        return (isLeft ? mult(b, a) : mult(a, b)) === c;
      }
      if (mixed) {
        for (let j = 0; j < store.all.length; j++) {
          spend();
          const beta = store.all[j];
          if (beta.s === rec.t && beta.t === rec.s && permits(beta.t))
            picks |= 1n << BigInt(j);
        }
      } else {
        for (const b of orbit) {
          spend();
          if (permits(b)) picks |= 1n << BigInt(b);
        }
      }
      return picks ? { test: model.gbit.get(c), picks } : null;
    });
    return summary(key, states, side[shape], parts, true);
  }
  const done = new Set();
  function requireRow(r, row) {
    spend();
    if (r === 1) check(F.has(row), "存在未列入 F 的一步检验结果。");
    else {
      const from = G.get(row);
      check(from !== undefined && from <= r, "存在未由 G 在所需次数覆盖的检验结果。");
    }
  }
  function verify(r, l, rightSide, common) {
    // r increases in the outer loop. A G row accepted at the earliest such r
    // is available at every later r. Never mix G checks with F checks.
    const key = [r === 1, l.id, rightSide ? rightSide.id : "-", common].join("/");
    if (done.has(key)) return;
    if (done.size >= 250000) exhausted("头部比较的中间结果超过上限。");
    done.add(key);
    if (!rightSide) {
      for (const row of l.singles) requireRow(r, row);
    } else if (!common) {
      const count = l.singles.size * rightSide.singles.size;
      spend(count);
      for (const a of l.singles) for (const b of rightSide.singles) requireRow(r, a & b);
    } else {
      const states = r === 1 ? statesF : statesG;
      const commonRows = new Set();
      spend(l.candidates.length * rightSide.candidates.length * states.length);
      for (const a of l.candidates) for (const b of rightSide.candidates) {
        let row = 0n;
        for (let i = 0; i < states.length; i++) if (a[i] & b[i]) row |= states[i].bit;
        commonRows.add(row);
        if (commonRows.size > 100000) exhausted("共用候选产生的中间结果数超过上限。");
      }
      for (const base of commonRows) {
        if (l.uniform && rightSide.uniform) {
          spend(l.singles.size * rightSide.singles.size);
          for (const a of l.singles) for (const b of rightSide.singles) requireRow(r, base & a & b);
        } else if (l.uniform || rightSide.uniform) {
          for (const row of (l.uniform ? l : rightSide).singles) requireRow(r, base & row);
        } else requireRow(r, base);
      }
    }
  }

  // For r >= 2, any side k <= r makes the result empty. Once every possible
  // k > r has a stable child pattern, lower r and both k by the same amount.
  // For fixed r, clip large axes while retaining the gap up to orbit height.
  const lastR = Math.min(C, Math.max(2, stable - 1));
  for (let r = 1; r <= lastR; r++) {
    if (r >= 2) requireRow(r, 0n);
    const start = r === 1 ? 1 : r + 1;
    const end = Math.min(K, Math.max(stable, r + 1 + height, 2 + height, 3) + height);
    const size = end - start + 1;
    spend(2 * size + 2 * size * size);
    const leftSide = [], rightSide = [];
    for (let k = start; k <= end; k++) {
      leftSide[k] = k === 1 ? first(true) : high(r, k, true, k);
      rightSide[k] = k === 1 ? first(false) : high(r, k, false, k);
      verify(r, leftSide[k], null, false);
      verify(r, rightSide[k], null, false);
    }
    for (let k = start; k <= end; k++) for (let l = start; l <= end; l++) {
      verify(r, leftSide[k], rightSide[l], false);
      const a = k <= l ? leftSide[k] : high(r, k, true, l);
      const b = l <= k ? rightSide[l] : high(r, l, false, k);
      verify(r, a, b, true);
    }
  }
}

function replay(question, certificate, spend) {
  const q = readJSON(question, 100_000, spend);
  const cert = readJSON(certificate, 500_000, spend);
  fields(q, ["format", "left", "right"]);
  check(q.format === QUESTION_FORMAT, "题面版本错误。");
  fields(cert, ["format", "question", "answer", "proof"]);
  check(cert.format === CERT_FORMAT && (cert.answer === "yes" || cert.answer === "no"),
    "比较证书的格式或答案无效。");
  check(equalJSON(q, cert.question), "证书未绑定当前题面及其比较方向。");
  for (const unit of [q.left, q.right]) {
    fields(unit, ["table", "term", "e", "d"]);
    fields(unit.table, ["names", "s", "t", "J", "M"]);
    list(unit.table.names);
  }
  const N = q.left.table.names.length + q.right.table.names.length;
  if (N > 128) exhausted("两表合计原值个数超过上限。");
  const left = prepare(q.left, N, spend), right = prepare(q.right, N, spend);
  if (left.F.size + right.F.size > 4096) exhausted("两表的输入记录数超过上限。");
  if (cert.answer === "yes") checkPositive(cert.proof, left, right, N, spend);
  else checkNegative(cert.proof, left, right, spend);
  return cert.answer;
}

export function verifyFaceComparison(question, certificate, options = {}) {
  try {
    const answer = replay(question, certificate, budget(options));
    return { ok: true, status: answer, answer };
  } catch (error) {
    return failed(error);
  }
}
