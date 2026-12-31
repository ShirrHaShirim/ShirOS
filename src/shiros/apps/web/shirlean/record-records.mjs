import {unaryDim,productDim,equalDim} from './record-grades.mjs';
import {need} from './record-native.mjs';
import {unary,product,equation} from './notation.mjs';
import {LIMITS,limit} from './core.mjs';

// Hash-consing compares finite trees literally. Evidence is separate from keys.
export function algebra(program,spend) {
  const records=[], comparisons=[], recordDims=[], comparisonDims=[];
  const leaves=new Map(), pairs=new Map(), products=new Map(), checks=new Map(), facts=new Map();
  const reversed=new Map(), chains=new Map(), productProofs=new Map();
  function add(table,row,d) {
    if(table.length>=8192)limit('记录表或比较证明表超过 8192 项');
    table.push(row);
    (table===records?recordDims:comparisonDims).push(d);
  }
  function leaf(text,body,run,d) {
    spend();
    if (text.length>LIMITS.width) limit('旧表达式过长');
    if (!leaves.has(text)) {
      const id=records.length;
      // Definition of an alias checks formation in the current presentation.
      // Its expansion is still the literal old expression stored on the leaf.
      const short=body ? '_r'+id : text;
      let emitted=false;
      const node={id,text,run,d,get short(){
        if(!emitted) {
          emitted=true;
          if(run)program.line('let '+short+' = '+unary(run.d,run.base.short,run.n));
          else if(body)program.line('let '+short+' = '+body);
          else program.line('prove formed('+text+')');
        }
        return short;
      }};
      if(!run)void node.short;
      add(records,['leaf',text],d);
      leaves.set(text,node);
    }
    equalDim(d,leaves.get(text).d);
    return leaves.get(text);
  }
  function unaryLeaf(d,x) {
    const run=x.run?.d===d && x.run.n<LIMITS.axis ?
      {d,n:x.run.n+1,base:x.run.base} : {d,n:1,base:x};
    return leaf(unary(d,x.text,1),true,run,unaryDim(d,x.d));
  }
  function face(d,x) {
    spend();
    unaryDim(d,x.d);
    return x.text ? unaryLeaf(d,x) : x[d];
  }
  function iter(d,x,n) {
    for(let i=0;i<n;i++) x=face(d,x);
    return x;
  }
  function pair(s,t) {
    spend();
    const key=s.id+':'+t.id;
    if (!pairs.has(key)) {
      const grade=equalDim(s.d,t.d),d=unaryDim('I',grade);
      const ps=grade===0?null:prove(face('s',s),face('s',t));
      const pt=grade===0?null:prove(face('t',s),face('t',t));
      const id=records.length;
      add(records,['pair',s.id,t.id,ps?.id??null,pt?.id??null],d);
      pairs.set(key,{id,s,t,ps,pt,d});
    }
    return pairs.get(key);
  }
  const lift=x=>x.text ? unaryLeaf('I',x) : pair(x,x);
  function mul(k,y,x) {
    spend();
    const d=productDim(k,y.d,x.d);
    const key=[k,y.id,x.id].join(':');
    if (!products.has(key)) {
      // The join of a subproduct must also have a finite comparison.
      prove(iter('s',y,k),iter('t',x,k));
      let z;
      if (y.text && x.text) z=leaf(product(y.text,k,x.text),product(y.short,k,x.short),null,d);
      else if (k===1) z=pair(face('s',x),face('t',y));
      else {
        const child=d=>mul(k-1,face(d,y),face(d,x));
        z=pair(child('s'),child('t'));
      }
      equalDim(d,z.d);
      products.set(key,z);
    }
    return products.get(key);
  }

  // Each leaf comparison names an explicit old proof. Each pair comparison
  // holds exactly two earlier proofs, one per ordered position.
  function fact(a,b,proof) {
    spend();
    need(a.text && b.text,'基本同余证明只能比较两个叶');
    const key=[a.id,b.id,proof].join(':');
    if(facts.has(key))return facts.get(key);
    const id=comparisons.length, ref='_record'+id;
    program.line('have '+ref+' = '+proof);
    program.line('prove '+equation(a.short,b.short)+' by '+ref);
    add(comparisons,['leaf',a.id,b.id,ref],equalDim(a.d,b.d));
    const p={id,a,b,ref};
    facts.set(key,p);
    if(!checks.has(a.id+':'+b.id))checks.set(a.id+':'+b.id,p);
    return p;
  }
  function both(a,b,s,t) {
    spend();
    need(!a.text && !b.text && a.s===s.a && b.s===s.b && a.t===t.a && b.t===t.b,
      '两份子证明与有序对的位置不一致');
    const id=comparisons.length;
    add(comparisons,['pair',a.id,b.id,s.id,t.id],equalDim(a.d,b.d));
    return {id,a,b,s,t};
  }
  function prove(a,b) {
    spend();
    const key=a.id+':'+b.id;
    if (checks.has(key)) return checks.get(key);
    need(!!a.text===!!b.text,'叶与有序对不可比较');
    const p=a.text ? fact(a,b,a===b ? 'refl('+a.short+')' : 'auto('+a.short+','+b.short+')')
      : both(a,b,prove(a.s,b.s),prove(a.t,b.t));
    checks.set(key,p);
    return p;
  }
  function sym(p) {
    spend();
    if(!reversed.has(p.id))reversed.set(p.id,p.ref ?
      fact(p.b,p.a,'symm('+p.ref+')') : both(p.b,p.a,sym(p.s),sym(p.t)));
    return reversed.get(p.id);
  }
  function trans(p,q) {
    spend();
    need(p.b===q.a,'两份记录比较的中项不同');
    const key=p.id+':'+q.id;
    if(!chains.has(key))chains.set(key,p.ref ? fact(p.a,q.b,'trans('+p.ref+','+q.ref+')')
      : both(p.a,q.b,trans(p.s,q.s),trans(p.t,q.t)));
    return chains.get(key);
  }
  function map(d,p) {
    spend();
    if(!p.ref) return d==='I' ? both(lift(p.a),lift(p.b),p,p) : p[d];
    const fn=d==='I'?lift:x=>face(d,x);
    return fact(fn(p.a),fn(p.b),({s:'mapSource',t:'mapTarget',I:'mapIdentity'})[d]+'('+p.ref+')');
  }
  function mapMul(k,y,x) {
    spend();
    const key=[k,y.id,x.id].join(':');
    if(!productProofs.has(key))productProofs.set(key,mapProduct(k,y,x));
    return productProofs.get(key);
  }
  function mapProduct(k,y,x) {
    const a=mul(k,y.a,x.a), b=mul(k,y.b,x.b);
    if(a.text) return fact(a,b,'mapCompose('+y.ref+','+x.ref+',axis='+k+')');
    if(k===1) return both(a,b,map('s',x),map('t',y));
    const child=d=>mapMul(k-1,map(d,y),map(d,x));
    return both(a,b,child('s'),child('t'));
  }
  function glob(d,x) {
    unaryDim(d,x.d,2);
    if(!x.text) return d==='s'?x.ps:sym(x.pt);
    const b=face(d,face(d==='s'?'t':'s',x));
    return fact(iter(d,x,2),b,(d==='s'?'source':'target')+'Globular('+x.short+')');
  }
  function unit(d,x) {
    return x.text ? fact(face(d,lift(x)),x,(d==='s'?'source':'target')+'Identity('+x.short+')')
      : prove(x,x);
  }
  // A pair exposes its subproduct literally. At a leaf the old finite
  // checker handles a whole boundary at once, without a quadratic script.
  function boundary(d,k,y,x,j) {
    spend();
    const z=mul(k,y,x);
    if (j>1) {
      if (!z.text)return boundary(d,k-1,face(d,y),face(d,x),j-1);
      const rhs=j===k?iter(d,d==='s'?x:y,j):mul(k-j,iter(d,y,j),iter(d,x,j));
      return prove(iter(d,z,j),rhs);
    }
    const a=face(d,z);
    const b=k===1 ? face(d,d==='s'?x:y) : mul(k-1,face(d,y),face(d,x));
    return z.text ? fact(a,b,(d==='s'?'source':'target')+'Compose('+y.short+','+x.short+',axis='+k+')')
      : prove(a,b);
  }
  const name=(text,d)=>leaf(text,null,null,d);
  return {records,comparisons,recordDims,comparisonDims,name,face,lift,pair,mul,prove,both,sym,trans,map,mapMul,glob,unit,boundary};
}
