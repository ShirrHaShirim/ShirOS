import {Issue, limit} from './core.mjs'
import {sameJSON} from './corule-compile.mjs'
import {createLazyReplay} from './lazy-common-replay.mjs'

// Replay over the parsed, checked request. The entry point snapshots the certificate.
// The unit of sharing here is a witness expression. A term id alone identifies only
// a designated structural witness, never an arbitrary witness supplied in a tree.
export function replayCommon(session, request, output) {
  const {operation, n, addresses, x} = request
  const comparing = operation === 'compare'
  const depth = comparing ? n : n + 1
  const bad = () => { throw new Issue('certificate', '共用候选的查询与重放结果不符。') }
  const short = () => { throw new Issue('insufficient', '给定见证缺少查询所用的分量。') }
  if (!['common','keepLeft','keepRight','transport','compare'].includes(operation) ||
      !Number.isSafeInteger(n) || !Number.isSafeInteger(depth) || depth < 0 ||
      !Array.isArray(addresses) || !addresses.length) bad()

  // The original source selects the calculus. Derive every address dimension
  // from x, independently of the proposed DAG, including at the last layer.
  const graded = request.graded === true
  const wrongLevel = () => { throw new Issue('presentation', '见证中主胞、候选或收缩的层号不符。') }
  function positive(t) {
    const d = session.dim(t)
    if (!Number.isSafeInteger(d) || d < 1) wrongLevel()
    return d
  }
  function up(d, steps = 1) {
    if (steps > Number.MAX_SAFE_INTEGER - d) limit('见证变换所需的层号超过安全整数上限')
    return d + steps
  }
  function at(t, d) {
    if (session.dim(t) !== d) wrongLevel()
  }
  let rootLevel
  if (graded) {
    const d = positive(x)
    at(request.y, d)
    at(comparing || operation === 'transport' ? request.u : request.z, d)
    rootLevel = up(d, Number(comparing))
    up(rootLevel, depth)
  }

  const inputs = new WeakMap(), designated = new Map(), products = new Map()
  let next = 0
  function state(main, fields) {
    session.spend()
    return {id: next++, main, candidate: null, ready: false, ...fields}
  }
  function actual(tree) {
    if (tree == null || tree.main == null) short()
    if (!inputs.has(tree)) inputs.set(tree, state(tree.main, {tree}))
    return inputs.get(tree)
  }
  function fixed(main) {
    if (!designated.has(main)) designated.set(main, state(main, {fixed: true}))
    return designated.get(main)
  }
  const unit = a => fixed(session.I(a))
  // b after a. The two keys are state ids, including the original leaf choices.
  function join(k, b, a) {
    const key = [k, b.id, a.id].join('/')
    if (!products.has(key)) products.set(key, state(session.M(k, b.main, a.main), {k, b, a}))
    return products.get(key)
  }
  const compose = (b, a) => join(1, b, a)
  const horizontal = (b, a) => join(2, b, a)
  // The two formulas L_1 and L_k from “标准可逆胞的复合”.
  function contract(k, a, b, p, q, P, Q) {
    const args = [a, b, p, q]
    const K = fixed(session.K('joinK', k, args))
    const H = fixed(session.K('joinH', k, args))
    if (k > 1) return compose(H, compose(join(k + 1, Q, P), K))
    const M = horizontal(horizontal(unit(p), Q), unit(a))
    return compose(P, compose(H, compose(M, K)))
  }
  function check(v) {
    if (graded) {
      const d = positive(v.main)
      at(v.candidate, d)
      at(v.left.main, up(d))
      at(v.right.main, up(d))
    }
    session.assertHead({main:v.main, candidate:v.candidate, left:v.left.main, right:v.right.main})
    v.ready = true
  }

  // Postorder concerns just the finite expression above the leaves. In particular
  // fetching a head from a cyclic input stops before visiting either child head.
  function read(root, full) {
    const pending = [root]
    const done = v => full ? v.ready : v.candidate != null
    while (pending.length) {
      session.spend()
      const v = pending[pending.length - 1]
      if (done(v)) { pending.pop(); continue }
      const {a, b, k} = v
      if (v.resolve) {
        // One guarded step only. The next calls remain unevaluated until
        // their respective witnesses are needed by this expression.
        v.resolve(v, full)
      } else if (v.tree) {
        const t = v.tree
        if (t.candidate == null) short()
        v.candidate = t.candidate
        if (full) {
          v.left = actual(t.left)
          v.right = actual(t.right)
        }
      } else if (v.fixed) {
        const h = v.structural ??= session.struct(v.main)
        v.candidate = h.candidate
        if (full) {
          v.left = fixed(h.left)
          v.right = fixed(h.right)
        }
      } else if (v.reverse) {
        // Only the first letter changes sides. Subsequent letters are untouched.
        if (!v.reverse.ready) { pending.push(v.reverse); continue }
        v.left = v.reverse.right
        v.right = v.reverse.left
      } else {
        if (!done(a)) { pending.push(a); continue }
        if (!done(b)) { pending.push(b); continue }
        const A = a.main, B = b.main, p = a.candidate, q = b.candidate
        v.candidate ??= k === 1 ? session.M(1, p, q) : session.M(k, q, p)
        if (full) {
          v.left = contract(k, A, B, p, q, a.left, b.left)
          v.right = k === 1
            ? contract(k, q, p, B, A, b.right, a.right)
            : contract(k, p, q, A, B, a.right, b.right)
        }
      }
      if (full || v.resolve) check(v)
      else if (graded) at(v.candidate, positive(v.main))
      pending.pop()
    }
    return root
  }
  function flip(v) {
    return state(read(v, false).candidate, {candidate:v.main, reverse:v})
  }
  const lazy = request.lazy ? createLazyReplay(session, request,
    {state, fixed, compose, flip, read, check}) : null
  const input = key => lazy ? lazy.input(key) : actual(request[key])
  function original(key, expected) {
    const v = read(input(key), true)
    if (v.main !== x || v.candidate !== expected) bad()
    return v
  }
  function build() {
    if (depth === 0 && !comparing) return state(x)
    const attach = (candidate, left, right) => {
      const v = state(x, {candidate, left, right})
      check(v)
      return v
    }
    if (operation === 'transport') {
      const base = original('base', request.y), S = input('S')
      return attach(request.u, compose(base.left, horizontal(S, unit(x))),
        compose(base.right, horizontal(unit(x), S)))
    }
    // For D:u→y the left input comes from u and the right input comes from y.
    const y = comparing ? request.u : request.y
    const z = comparing ? request.y : request.z
    const L = comparing ? original('other', y).left : input('L')
    const R = comparing ? original('base', z).right : input('R')
    const omega = kind => fixed(session.K(kind, 1, [x, y, z]))
    const P = compose(omega('omegaJ'), horizontal(unit(y), R))
    const Q = compose(omega('omegaH'), compose(horizontal(L, unit(z)), omega('omegaK')))
    if (comparing) return compose(Q, flip(P))
    if (operation === 'keepLeft')
      return attach(y, L, compose(R, horizontal(unit(x), compose(Q, flip(P)))))
    if (operation === 'keepRight')
      return attach(z, compose(L, horizontal(compose(P, flip(Q)), unit(x))), R)
    return attach(session.M(1, y, session.M(1, x, z)),
      compose(L, horizontal(P, unit(x))), compose(R, horizontal(unit(x), Q)))
  }

  const root = build(), roots = []
  for (const address of addresses) {
    if (typeof address !== 'string' || address.length > depth || /[^LR]/.test(address)) bad()
    session.spend(1 + address.length)
    let v = root
    for (const letter of address) {
      read(v, true)
      v = letter === 'L' ? v.left : v.right
    }
    if (graded) at(v.main, up(rootLevel, address.length))
    roots.push(v.main)
    if (address.length < depth) {
      read(v, true)
      roots.push(v.candidate, v.left.main, v.right.main)
    }
  }
  // Canonical re-export binds the actual terms, all arguments and bracketings,
  // duplicate requests, and the exact distinction between a head and a main.
  const dag = session.export(roots)
  if (graded) {
    if (dag.dims.length !== dag.terms.length) bad()
    for (let j = 0; j < roots.length; j++)
      if (dag.dims[dag.roots[j]] !== session.dim(roots[j])) bad()
  }
  let i = 0
  const readings = addresses.map(address => {
    const main = dag.roots[i++]
    return address.length === depth ? {address, main} : {
      address, main, candidate:dag.roots[i++], left:dag.roots[i++], right:dag.roots[i++]
    }
  })
  const answer = {depth, readings, dag}
  if (!sameJSON(answer, output)) bad()
  return answer
}
