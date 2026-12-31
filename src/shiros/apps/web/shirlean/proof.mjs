// Explicit equality terms are their own certificates. Check by structural
// recursion on the supplied expression. No fallback search on a bad proof.
import {Issue} from './core.mjs';
import {equation} from './notation.mjs';

export function derive(ctx, proof, goal = null) {
  const {pool} = ctx, steps = [];
  const face = (dir,x) => pool.unary(dir,x);
  const fail = (p,message) => { throw new Issue('proof',message,p.at); };
  function visit(p) {
    pool.budget.record(1);
    const {rule, k, args = []} = p, premises = [];
    let a, b, line, reason = rule, ref = '1.1.1';
    const term = i => ctx.term(args[i]);
    function sub(i) {
      const e = visit(args[i]);
      premises.push(steps.length-1);
      return e;
    }
    switch (rule) {
      case 'lemma': {
        const thm = ctx.run.theorems.get(p.name);
        if (!thm) fail(p,'找不到已证明的定理「' + p.name + '」');
        if (thm.goal.op !== 'equal') fail(p,'只有同余结论可作为等式证明，其他判断请用 apply');
        const subst = ctx.substitute(thm,p);
        a = subst(subst.goal.a); b = subst(subst.goal.b);
        reason = p.name; ref = '1.1.24';
        if (!thm.builtin) line = thm.start.line;
        break;
      }
      case 'ref': {
        const h = ctx.facts.get(p.name);
        if (!h) fail(p,'尚无证明「' + p.name + '」');
        ({a,b,line} = h);
        reason = p.name + ' · 第 ' + line + ' 行';
        break;
      }
      case 'given': {
        a = term(0); b = term(1);
        const h = ctx.equations.find(e => e.a === a && e.b === b);
        if (!h) fail(p,'given 只能引用呈示中同方向的原条件');
        line = h.line;
        reason = 'given · 第 ' + line + ' 行'; ref = '1.1.23';
        break;
      }
      case 'auto':
        a = term(0); b = term(1);
        ctx.equal(a,b,'auto',p.at); ref = '1.1.268';
        break;
      case 'refl': a = b = term(0); break;
      case 'symm': {
        const h = sub(0);
        a = h.b; b = h.a;
        break;
      }
      case 'trans': {
        const h = sub(0), j = sub(1);
        if (h.b !== j.a)
          fail(p,'trans 的中项不同。左证结束于 ' + h.b.text + '，右证开始于 ' + j.a.text);
        a = h.a; b = j.b;
        break;
      }
      case 'mapSource': case 'mapTarget': case 'mapIdentity': {
        const h = sub(0), op = rule === 'mapSource' ? 's' : rule === 'mapTarget' ? 't' : 'I';
        a = face(op,h.a); b = face(op,h.b);
        break;
      }
      case 'mapCompose': {
        const y = sub(0), x = sub(1);
        a = ctx.compose(y.a,k,x.a,rule,p.at);
        b = ctx.compose(y.b,k,x.b,rule,p.at);
        break;
      }
      case 'sourceIdentity': case 'targetIdentity': {
        const x = term(0);
        a = face(rule === 'sourceIdentity' ? 's' : 't',face('I',x));
        b = x; ref = '1.1.17';
        break;
      }
      case 'sourceGlobular': case 'targetGlobular': {
        const x = term(0), dir = rule === 'sourceGlobular' ? 's' : 't';
        a = face(dir,face(dir,x));
        b = face(dir,face(dir === 's' ? 't' : 's',x));
        ref = '1.1.9';
        break;
      }
      case 'sourceCompose': case 'targetCompose': {
        if (!k) fail(p,'零轴只是缩写，请用 refl 或给出同余推导');
        const y = term(0), x = term(1), dir = rule === 'sourceCompose' ? 's' : 't';
        a = face(dir,ctx.compose(y,k,x,rule,p.at));
        b = k === 1 ? face(dir,dir === 's' ? x : y) :
          ctx.compose(face(dir,y),k-1,face(dir,x),rule,p.at);
        ref = k === 1 ? '1.1.14' : '1.1.15';
        break;
      }
      default: fail(p,'无法核对该证明规则');
    }
    const text = equation(a.text,b.text);
    pool.budget.spend(text.length);
    steps.push({kind:'E',rule,reason,ref,premises,text,line});
    return {a,b};
  }

  const result = visit(proof);
  if (goal && (goal.a !== result.a || goal.b !== result.b)) {
    fail(proof,'给出的证明得到 ' + equation(result.a.text,result.b.text) +
      '，所需结论为 ' + equation(goal.a.text,goal.b.text));
  }
  ctx.row.checks.push({label:'手写证明',a:result.a.text,b:result.b.text,expected:true,accepted:true,
    equal:true,explicit:true,steps});
  ctx.run.stats.equal++;
  ctx.run.stats.steps += steps.length;
  return result;
}
