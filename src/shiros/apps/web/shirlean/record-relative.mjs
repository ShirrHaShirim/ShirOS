import {need} from './record-native.mjs';
import {equation,unary} from './notation.mjs';
import {equalDim,unaryDim} from './record-grades.mjs';

// A new auxiliary name has a specified substitution back into W_target.
// The only added hypotheses are the two boundary equations, and applications
// of congruence with earlier proofs for all actuals. Replay rebuilds each one.
export function relativeContext(A,out,actions) {
  const byLeaf=new Map();
  function retain(i,args,a,b,conditions) {
    need(args.every(x=>x.text) && a.text && b.text && conditions.every(p=>p.ref),
      '保留比较项需要旧实参、旧端点和全部条件的旧同余证明');
    const name='_k'+byLeaf.size;
    out.line('let '+name+' = cell()');
    const z=A.name(name,unaryDim('I',equalDim(a.d,b.d)));
    byLeaf.set(z.id,{i,args});
    actions.push(['name',i,args.map(x=>x.id),z.id,a.id,b.id,conditions.map(p=>p.id)]);
    out.line('assume '+equation(unary('s',name,1),a.short));
    out.line('assume '+equation(unary('t',name,1),b.short));
    return z;
  }
  function preserve(i,a,b,ps) {
    const x=byLeaf.get(a.id), y=byLeaf.get(b.id);
    need(x?.i===i && y?.i===i && x.args.length===ps.length && y.args.length===ps.length &&
      ps.every((p,j)=>p.ref && p.a===x.args[j] && p.b===y.args[j]),
      '保留比较项的相容性缺少相应的输入证明');
    if(a!==b) {
      actions.push(['cong',i,a.id,b.id,ps.map(p=>p.id)]);
      out.line('assume '+equation(a.short,b.short));
    }
    return A.prove(a,b);
  }
  return {retain,preserve};
}
