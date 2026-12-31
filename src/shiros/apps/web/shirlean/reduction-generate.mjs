// 6798cdb732b0, 147Len26–27. The result lists positions in the expanded
// syntax, without ever materializing the replicated normal form.
const ceiling = Object.freeze({
  work: 8_000_000, nodes: 100_000, depth: 2_048, steps: 100_000, digits: 2_000_000
})
const invalid = Symbol(), limit = Symbol()
function requireData(ok) { if (!ok) throw invalid }
function within(ok) { if (!ok) throw limit }
const nat = n => Number.isSafeInteger(n) && n >= 0 && !Object.is(n, -0)
function own(x, k) {
  const d = Object.getOwnPropertyDescriptor(x, k)
  requireData(d && Object.hasOwn(d, 'value') && d.enumerable)
  return d.value
}
function fields(x, names, optional = false) {
  requireData(x !== null && typeof x === 'object' && !Array.isArray(x))
  const p = Object.getPrototypeOf(x)
  requireData(p === null || p === Object.prototype)
  const keys = Reflect.ownKeys(x)
  requireData(optional || keys.length === names.length)
  const out = Object.create(null)
  for (const k of keys) {
    requireData(names.includes(k))
    out[k] = own(x, k)
  }
  return out
}
function length(a) {
  requireData(Array.isArray(a) && Object.getPrototypeOf(a) === Array.prototype)
  return Object.getOwnPropertyDescriptor(a, 'length').value
}
function caps(options) {
  const out = { ...ceiling }
  const given = fields(options, Object.keys(ceiling), true)
  for (const k of Object.keys(given)) {
    requireData(nat(given[k]))
    out[k] = Math.min(out[k], given[k])
  }
  return out
}
const leaf = Object.freeze({ m: 1n, L: 0n, H: 0n, Q: 0n })

function run(data, options) {
  const budget = caps(options)
  const { d, templates, term, steps } = fields(data, ['d','templates','term','steps'])
  requireData(nat(d) && d > 0 && nat(steps))
  const count = length(templates)
  within(count < budget.nodes && steps <= budget.steps)
  requireData(Reflect.ownKeys(templates).length === count + 1)
  const D = BigInt(d), N = BigInt(steps)
  // Only comparisons with integers <= N are needed. The recurrences are
  // positive sums and products. In a strict split Q(z) < i, H(z) is exact.
  const cut = n => n > N ? N + 1n : n
  const tick = () => within(--budget.work >= 0)
  const ts = []
  let supported = true

  // Count occurrences. Reusing the same JS object at distinct positions
  // is allowed. Only an ancestor reference is a cycle.
  function read(root, template) {
    const pending = [{ item: root, level: 1 }]
    const done = [], active = new Set()
    while (pending.length) {
      tick()
      const f = pending.pop(), { item, level } = f
      if (f.kind === 'B') {
        active.delete(item)
        const u = done.pop(), v = done.pop()
        done.push(template
          ? { v, u, m: v.m + u.m }
          : { v, u, L: v.L + u.L, H: cut(v.H + u.H), Q: cut(v.Q + u.Q) })
        continue
      }
      if (f.kind === 'A') {
        active.delete(item)
        const z = done.pop(), U = f.U
        done.push({ z, U, L: 1n + z.L, H: cut(1n + U.m * z.H),
          Q: cut(z.Q + (U.m === 1n ? 0n : z.H)) })
        continue
      }
      within(--budget.nodes >= 0 && level <= budget.depth)
      if (item === 'a') {
        done.push(leaf)
        continue
      }
      requireData(!active.has(item))
      active.add(item)
      if (Array.isArray(item)) {
        requireData(length(item) === 2 && Reflect.ownKeys(item).length === 3)
        pending.push({ item, kind: 'B' }, { item: own(item, '1'), level: level+1 },
          { item: own(item, '0'), level: level+1 })
      } else {
        requireData(!template)
        const { source, input } = fields(item, ['source','input'])
        requireData(nat(source) && source < count)
        pending.push({ item, kind: 'A', U: ts[source] }, { item: input, level: level+1 })
      }
    }
    return done[0]
  }
  for (let j = 0; j < count; j++) {
    const U = read(own(templates, String(j)), true)
    if (U.m !== 1n && U.m !== 1n + D) supported = false
    ts.push(U)
  }
  const w = read(term, false)
  if (!supported) return { status: 'unsupported' }
  if (N < w.L || N > w.H || (N - w.L) % D !== 0n) return { status: 'impossible' }

  // Select the q-th step (zero based) of the route of length L(x)+D*i.
  // B takes the left route first. A either finishes z before the root
  // or takes p steps, the root, and t remaining steps at each leaf of U.
  function at(q) {
    const address = []
    function digit(x) {
      within(--budget.digits >= 0)
      address.push(x)
    }
    let x = w, i = (N - w.L) / D
    for (;;) {
      tick()
      if (x.v) {
        const j = i <= x.v.Q ? i : x.v.Q
        const split = x.v.L + D * j
        if (q < split) {
          digit(1); x = x.v; i = j
        } else {
          digit(2); x = x.u; q -= split; i -= j
        }
        continue
      }
      const z = x.z
      const t = i > z.Q ? i - z.Q : 0n
      const p = t === 0n ? z.L + D*i : z.H - t
      if (q === p) return address
      if (q < p) {
        digit(1); digit(1)
      } else {
        // Here t>0. After replacing A, the input is under a leaf of U.
        const after = q - p - 1n
        let which = after / t, U = x.U
        q = p + after % t
        while (U.v) {
          tick()
          if (which < U.v.m) {
            digit(1); U = U.v
          } else {
            digit(2); which -= U.v.m; U = U.u
          }
        }
      }
      if (t > 0n) i = z.Q
      x = z
    }
  }
  const addresses = []
  for (let q = 0n; q < N; q++) addresses.push(at(q))
  return { status: 'ok', addresses }
}

export function generate(request, limits = {}) {
  try {
    return run(request, limits)
  } catch (e) {
    if (e === limit || e instanceof RangeError) return { status: 'limit' }
    if (e === invalid || e instanceof TypeError) return { status: 'invalid' }
    throw e
  }
}
