import {Issue} from './core.mjs'
import {assertInputPair} from './lazy-common-input.mjs'

function requireInput(ok, message) {
  if (!ok) throw new Issue('presentation', message)
}

// Simultaneous substitution in the original AST. A parameter maps to an
// already formed term of the caller, never a new variable in this rule.
function instantiate(session, env, t) {
  session.spend()
  if (t.kind === 'name') {
    requireInput(env.has(t.name), '共归纳规则含有未绑定的形参。')
    return env.get(t.name)
  }
  if (t.kind === 'M') {
    const y = instantiate(session, env, t.y)
    const x = instantiate(session, env, t.x)
    if (t.k !== 0) return session.M(t.k, y, x)
    session.assertEqual(y, x, '零阶复合')
    return x
  }
  requireInput(['s','t','I'].includes(t.kind), '规则实参含有未登记的运算。')
  let value = instantiate(session, env, t.arg)
  for (let j = 0; j < t.count; j++) value = session[t.kind](value)
  return value
}

// All local rules are already proved in their own formal contexts by the
// input verifier. Now check the substitutions in the original presentation.
// The actual root or slot determines main, even when the rule computes a
// distinct, provably congruent term. Child calls are bound at the parent.
function corule(session, lazy, index, atom, state) {
  function bind(address, main, name, args) {
    session.spend(1 + args.length)
    const rule = atom.rules.get(name)
    requireInput(rule && rule.params.length === args.length, '共归纳调用的规则或实参数目不符。')
    const env = new Map(rule.params.map((p,j) => [p,args[j]]))
    const term = t => instantiate(session, env, t)
    for (const [a,b] of rule.requires) session.assertEqual(term(a), term(b), '规则形参的同余条件')
    session.assertEqual(term(rule.main), main, '规则主胞与实际输入')
    function next(side, letter) {
      const {term:slot,call} = side.slots[0]
      return bind(address + letter, term(slot), call.rule, call.args.map(term))
    }
    return state(main, {resolve(v) {
      const [L,R] = rule.sides
      v.candidate = term(L.candidate)
      requireInput(v.candidate === term(R.candidate), '两侧实际引用的候选项不同。')
      v.left = next(L, 'L')
      v.right = next(R, 'R')
      lazy.note(index, address, 'corule', name, args, main, v.candidate, v.left.main, v.right.main)
    }})
  }
  return bind('', atom.root, atom.entry.rule, atom.entry.args)
}

function head(v) {
  return {main:v.main, candidate:v.candidate, left:v.left.main, right:v.right.main}
}

// A generic contraction has distinct formal endpoints 0 and 1. Check the
// composition at those endpoints before considering any particular input,
// including when both endpoints happen to coincide in the actual context.
function checkProducers(session, producers) {
  for (const rule of producers.values()) {
    for (const side of ['left','right']) {
      const target = rule[side]
      requireInput(producers.has(target.name), '见证变换的后继规则未定义。')
      function ends(e) {
        session.spend()
        if (e.kind === 'flip') {
          const [a,b] = ends(e.arg)
          return [b,a]
        }
        if (e.kind === 'compose') {
          const [a,b] = ends(e.x), [c,d] = ends(e.y)
          requireInput(b === c, '见证变换中两支复合式的形式端点不能接合。')
          return [a,d]
        }
        requireInput(e.kind === side && e.param === rule.param, '见证变换引用了另一侧或别的形参。')
        return [0,1]
      }
      const [a,b] = ends(target.expr)
      requireInput(a === 0 && b === 1, '后继变换必须保持原收缩的方向。')
    }
  }
}

export function createLazyReplay(session, request, algebra) {
  const lazy = request.lazy
  const {state, read, flip, compose, fixed, check} = algebra
  checkProducers(session, lazy.producers)

  function apply(expr, branch) {
    session.spend()
    if (expr.kind === 'flip') return flip(apply(expr.arg, branch))
    if (expr.kind === 'compose') return compose(apply(expr.y, branch), apply(expr.x, branch))
    return branch
  }
  function inputAt(index, address, witness, producer) {
    const rule = producer === null ? null : lazy.producers.get(producer)
    requireInput(producer === null || rule, '输入的见证变换未定义。')
    return state(witness.main, {resolve(v) {
      read(witness, true)
      v.candidate = witness.candidate
      // Evaluate E on this particular child. Wrap the result in the next
      // producer but do not enter it. Only a later read may force that step.
      function descend(side, letter) {
        const child = witness[side], next = rule?.[side]
        return inputAt(index, address+letter, next ? apply(next.expr, child) : child, next?.name ?? null)
      }
      v.left = descend('left','L')
      v.right = descend('right','R')
      lazy.note(index, address, 'input', producer, [witness.main],
        v.main, v.candidate, v.left.main, v.right.main)
    }})
  }
  function designated({kind,args}) {
    if (kind === 'identity') {
      requireInput(args.length === 1, '恒等提升需要一个实参。')
      return fixed(session.I(args[0]))
    }
    // K checks both weak faces in the original context. Strict admission
    // of this exact symbol is replayed separately after both graph exports.
    requireInput(['omegaK','omegaH','omegaJ'].includes(kind) && args.length === 3,
      '指定结构比较的种类或实参数目不符。')
    if (request.graded && args.some(t => session.dim(t) === 0))
      throw new Issue('unformed', '指定结构比较的三个输入都要取面，须在同一正层。')
    return fixed(session.K(kind, 1, args))
  }
  function initial(atom, index) {
    if (atom.kind === 'corule') {
      if (request.graded) throw new Issue('unsupported', '原共归纳规则没有分层参数。')
      return corule(session, lazy, index, atom, state)
    }
    if (atom.kind !== 'node') return designated(atom)
    const v = state(atom.main, {candidate:atom.candidate,
      left:designated(atom.left), right:designated(atom.right)})
    check(v)
    return v
  }
  const roots = lazy.inputs.map(({producer,atom},i) => {
    try {
      return read(inputAt(i, '', initial(atom, i), producer), true)
    } catch (error) {
      if (!(error instanceof Issue) || error.line != null) throw error
      throw new Issue(error.code, error.message, lazy.inputs[i])
    }
  })
  requireInput(roots.length === 2, '本次见证变换需要两份完整输入。')
  assertInputPair(session, request, head(roots[0]), head(roots[1]))
  const keys = request.operation === 'compare' ? ['base','other'] :
    request.operation === 'transport' ? ['base','S'] : ['L','R']
  return {input:key => roots[keys.indexOf(key)]}
}
