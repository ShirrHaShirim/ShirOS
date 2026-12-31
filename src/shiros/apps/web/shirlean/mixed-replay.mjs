// Mixed endpoint refutations. No solver or step-count formula.
const ceilings = Object.freeze({
  work: 1000000, nodes: 10000, depth: 512, steps: 10000,
  rows: 4096, edges: 32768, forest: 2048
})
const natural = n => Number.isSafeInteger(n) && n >= 0 && !Object.is(n, -0)
const bad = reason => { throw {status: 'invalid', reason} }
const limit = reason => { throw {status: 'limit', reason} }
const must = (p, reason) => { if (!p) bad(reason) }
const own = (v, key) => {
  const d = Object.getOwnPropertyDescriptor(v, key)
  must(d && d.enumerable && Object.hasOwn(d, 'value'), 'data-property')
  return d.value
}
const fields = (v, names, required = true) => {
  must(v && typeof v === 'object' && !Array.isArray(v), 'object')
  const proto = Object.getPrototypeOf(v)
  must(proto === null || proto === Object.prototype, 'object-prototype')
  const keys = Reflect.ownKeys(v)
  must((!required || keys.length === names.length) && keys.every(k => names.includes(k)), 'fields')
  const dst = Object.create(null)
  for (const k of keys) dst[k] = own(v, k)
  return dst
}
function vector(v, maximum, why) {
  must(Array.isArray(v) && Object.getPrototypeOf(v) === Array.prototype, 'array')
  const len = Object.getOwnPropertyDescriptor(v, 'length').value
  if (len > maximum) limit(why)
  const keys = Reflect.ownKeys(v)
  must(keys.length === len + 1 && keys[len] === 'length', 'dense-array')
  // On ordinary arrays the numeric own keys precede the length key.
  // Require each slot explicitly as well; do not read via an iterator.
  return len
}


export function mixedRefute(request, rows, limits = {}) {
  let work = 0, nodes = 0, edges = 0, row = -1
  try {
    const caps = {...ceilings}
    const opts = fields(limits, Object.keys(caps), false)
    for (const k of Object.keys(opts)) {
      must(natural(opts[k]), 'limit-value')
      caps[k] = Math.min(caps[k], opts[k])
    }
    const pay = (n = 1) => { if ((work += n) > caps.work) limit('work') }
    pay()
    const req = fields(request, ['d', 'term', 'templates', 'steps'])
    must(natural(req.d) && req.d > 0 && natural(req.steps), 'parameters')
    if (req.steps > caps.steps) limit('steps')
    const labels = [], root = []
    // A positive token opens a tree with that multiplicity, zero closes it.
    function parse(x, template) {
      let leaves = 0
      const todo = [[x,1]], active = new Set()
      while (todo.length) {
        pay()
        const [v,depth,close] = todo.pop()
        if (!depth) {
          active.delete(v)
          if (close) root.push(0)
          continue
        }
        must(!active.has(v), 'cycle')
        if (++nodes > caps.nodes) limit('nodes')
        if (depth > caps.depth) limit('depth')
        if (v === 'a') { ++leaves; continue }
        active.add(v)
        if (Array.isArray(v)) {
          must(v.length === 2 && vector(v,2,'pair') === 2, 'pair')
          todo.push([v,0], [own(v,1),depth+1], [own(v,0),depth+1])
        } else {
          must(!template, 'template')
          const a = fields(v,['source','input'])
          must(natural(a.source) && a.source < labels.length, 'source')
          root.push(labels[a.source])
          todo.push([v,0,true], [a.input,depth+1])
        }
      }
      return leaves
    }
    const count = vector(req.templates, caps.nodes, 'nodes')
    for (let j = 0; j < count; j++) labels.push(parse(own(req.templates,j),true))
    parse(req.term,false)
    const n = vector(rows,caps.rows,'rows')
    const queue = [], ids = new Map()
    function register(depth, word) {
      if (word.length > 2 * caps.forest) limit('forest')
      pay(word.length + 1)
      if (!word.length && depth === req.steps) bad('reachable')
      const key = depth + ':' + word.join(',')
      if (ids.has(key)) return ids.get(key)
      const id = queue.length
      if (id >= caps.rows) limit('rows')
      must(id < n, 'missing-state')
      ids.set(key,id)
      queue.push([depth,word])
      return id
    }
    register(0,root)
    for (row = 0; row < queue.length; row++) {
      const [depth,w] = queue[row]
      const line = own(rows,row)
      const arity = depth === req.steps ? 0 : w.length / 2
      must(vector(line,caps.edges-edges,'edges') === arity, 'arity')
      edges += arity
      pay(1 + arity)
      if (!arity) continue
      const stack = [], end = []
      for (let p = 0; p < w.length; p++) {
        if (w[p]) stack.push(p)
        else end[stack.pop()] = p
      }
      let slot = 0
      for (let p = 0; p < w.length; p++) {
        if (!w[p]) continue
        const to = own(line,slot++)
        must(natural(to) && to < n, 'row-id')
        const q = end[p], width = q - p - 1
        const size = p + width*w[p] + w.length - q - 1
        if (size > 2*caps.forest) limit('forest')
        pay(size + 1)
        const next = w.slice(0,p)
        if (width) for (let k=0; k<w[p]; k++) {
          for (let j=p+1; j<q; j++) next.push(w[j])
        }
        for (let j=q+1; j<w.length; j++) next.push(w[j])
        must(to === register(depth+1,next), 'wrong-transition')
      }
    }
    must(queue.length === n, 'extra-state')
    return {status:'ok', steps:req.steps, rows:n, edges, nodes, work}
  } catch (failure) {
    if (failure?.status === 'limit' || failure?.status === 'invalid')
      return {status:failure.status, reason:failure.reason, row, work}
    return {status:'invalid', reason:'data', row, work}
  }
}
