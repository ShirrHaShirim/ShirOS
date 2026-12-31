// The only input to the inference loop is a word of addresses in the
// current expanded term. There is no enumeration, length test by recurrence,
// external process, imported solver or precomputed table of reductions.
const ceilings = Object.freeze({
  work: 8000000, nodes: 100000, depth: 2048, steps: 100000, digits: 2000000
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

const leaf = Object.freeze({kind: 'a', size: 1, depth: 1})
export function replay(request, addresses, limits = {}) {
  let stage = 'limits', position = -1, spent = 0, digits = 0
  try {
    const opts = fields(limits, Object.keys(ceilings), false)
    const caps = {...ceilings}
    for (const k of Object.keys(opts)) {
      must(natural(opts[k]), 'limit-value')
      caps[k] = Math.min(caps[k], opts[k])
    }
    function tick() { if (++spent > caps.work) limit('work') }
    function check(n) {
      if (n.size > caps.nodes) limit('nodes')
      if (n.depth > caps.depth) limit('depth')
      return n
    }
    function pair(left, right) {
      return check({kind: 'B', left, right, size: 1 + left.size + right.size,
                    depth: 1 + Math.max(left.depth, right.depth)})
    }
    function source(index, input) {
      return check({kind: 'A', index, input, size: 1 + input.size, depth: 1 + input.depth})
    }
    stage = 'request'
    const q = fields(request, ['d','templates','term','steps'])
    must(natural(q.d) && q.d !== 0 && natural(q.steps), 'parameters')
    if (q.steps > caps.steps) limit('steps')
    const count = vector(q.templates, caps.nodes, 'nodes')
    let budgetNodes = caps.nodes
    // Decode each occurrence. Sharing in a JavaScript value does not identify
    // two mathematical addresses; only a cycle on the active path is rejected.
    function parse(raw, template) {
      const todo = [{raw, depth: 1}], done = [], active = new Set()
      while (todo.length) {
        tick()
        const job = todo.pop()
        const x = job.raw
        if (job.done) {
          active.delete(x)
          if (job.done === 'B') {
            const right = done.pop(), left = done.pop()
            done.push(pair(left, right))
          } else done.push(source(job.index, done.pop()))
          continue
        }
        must(!active.has(x), 'cycle')
        if (job.depth > caps.depth) limit('depth')
        if (--budgetNodes < 0) limit('nodes')
        if (x === 'a') { done.push(leaf); continue }
        active.add(x)
        if (Array.isArray(x)) {
          must(x.length === 2, 'binary-arity')
          vector(x, 2, 'nodes')
          todo.push({done:'B', raw:x}, {raw:own(x,1), depth:job.depth+1},
                    {raw:own(x,0), depth:job.depth+1})
        } else {
          must(!template, 'template-syntax')
          const a = fields(x, ['source','input'])
          must(natural(a.source) && a.source < count, 'template-index')
          todo.push({done:'A',raw:x,index:a.source},{raw:a.input,depth:job.depth+1})
        }
      }
      return done[0]
    }
    const templates = []
    for (let i=0; i<count; i++) templates.push(parse(own(q.templates,i), true))
    const original = parse(q.term, false)
    let current = original, peak = current.size
    stage = 'addresses'
    must(vector(addresses, caps.steps, 'steps') === q.steps, 'step-count')

    // Substitute by structural traversal. Inserted subtrees may be shared.
    // Rebuilding only the ancestors of the next occurrence keeps all other
    // occurrences unchanged, even when they are equal or share a subtree.
    function substitute(tree, input) {
      const todo = [tree], result = []
      while (todo.length) {
        tick()
        const x = todo.pop()
        if (x === leaf) result.push(input)
        else if (x === null) {
          const right = result.pop(), left = result.pop()
          result.push(pair(left, right))
        } else todo.push(null, x.right, x.left)
      }
      return result[0]
    }
    for (let i=0; i<q.steps; i++) {
      stage = 'address'
      position = i
      tick()
      const word = own(addresses,i)
      const len = vector(word, caps.digits-digits, 'digits')
      digits += len
      const path = []
      let v = current, j = 0
      while (j < len) {
        tick()
        const h = own(word,j++)
        must(h === 1 || h === 2, 'address-letter')
        if (v.kind === 'B') {
          path.push([v,h])
          v = h === 1 ? v.left : v.right
        } else if (v.kind === 'A') {
          // The source and the symbol K have one input each. A single [1]
          // reaches K, which is not an occurrence of a reducible source.
          must(h === 1 && j < len && own(word,j++) === 1, 'source-path')
          tick()
          path.push([v,1])
          v = v.input
        } else bad('below-leaf')
      }
      must(v.kind === 'A', 'not-a-redex')
      stage = 'substitute'
      let root = substitute(templates[v.index], v.input)
      while (path.length) {
        tick()
        const [parent,side] = path.pop()
        if (parent.kind === 'A') root = source(parent.index, root)
        else root = side === 1 ? pair(root, parent.right) : pair(parent.left, root)
      }
      current = root
      peak = Math.max(peak, root.size)
    }

    position = -1
    stage = 'end'
    // First inspect the entire actual last term. Rebuild independent arrays
    // for all of its occurrences rather than exposing shared internal nodes.
    const end = [current], built = []
    let leaves = 0
    while (end.length) {
      tick()
      const v = end.pop()
      if (v === null) {
        const r = built.pop(), l = built.pop()
        built.push([l,r])
      } else if (v === leaf) { built.push('a'); leaves++ }
      else {
        must(v.kind === 'B', 'incomplete')
        end.push(null,v.right,v.left)
      }
    }
    // Independent endpoint check. At an A node the corresponding template
    // has a local argument. Its leaves are checked against that argument.
    // No new comparison occurrence or other reduction is chosen here.
    const compare = [[original,null,current]]
    while (compare.length) {
      tick()
      const [raw,arg,out] = compare.pop()
      if (raw.kind === 'A') compare.push([templates[raw.index],raw.input,out])
      else if (raw.kind === 'B') {
        must(out.kind === 'B', 'endpoint')
        compare.push([raw.right,arg,out.right],[raw.left,arg,out.left])
      } else if (arg !== null) compare.push([arg,null,out])
      else must(out === leaf, 'endpoint')
    }
    return {status:'ok',steps:q.steps,term:built[0],leaves,nodes:current.size,
            depth:current.depth,peak,digits,work:spent}
  } catch (error) {
    const status = error?.status === 'limit' ? 'limit' : 'invalid'
    return {status,stage,reason:typeof error?.reason === 'string' ? error.reason : 'malformed',
            ...(position < 0 ? {} : {index:position})}
  }
}
