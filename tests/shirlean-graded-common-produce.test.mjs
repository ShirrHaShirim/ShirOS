import test from 'node:test';
import assert from 'node:assert/strict';
import {checkCommonCandidateSource as check} from '../src/shiros/apps/web/shirlean/common-candidate-check.mjs';
import {replayCommonCandidateSource as replay} from '../src/shiros/apps/web/shirlean/common-candidate-program.mjs';

// Generate independent finite inputs. Every new contraction has its own name.
// A depth-zero leaf may supply a reverse alone when the first swap requires it.
function finite(operation,depth,floor=0) {
  const compare = operation === 'compare', transport = operation === 'transport';
  const header = 'commonCandidate graded '+operation+'(x, y, z, First, Second) cut '+depth;
  const source = [header,'let A, B = cells('+floor+')','let x = arrow(A, B)',
    'let y = arrow(B, A)','let z = arrow(B, A)'];
  const dims = new Map([['A',floor],['B',floor],['x',floor+1],['y',floor+1],['z',floor+1]]);
  const m=(v,u)=>'compose('+v+', '+u+')';
  function bridge(name,a,b,d) {
    source.push('let '+name+' = bridge('+a+', '+b+')');
    dims.set(name,d);
    return name;
  }
  const lift=(v,side)=>'identity('+side+'('+v+'))';
  function tree(title,main,d,edges,reverseAt,original) {
    const rows = ['tree '+title+' {'];
    const queue = [['root',main,d,edges]];
    for (const [path,u,layer,left] of queue) {
      const label = title+path;
      if (!left && path!==reverseAt) {
        rows.push('    '+path+' = leaf('+u+')');
        continue;
      }
      const v = path==='root' && original ? original
        : bridge(label+'Inv','target('+u+')','source('+u+')',layer);
      if (!left) {
        rows.push('    '+path+' = reverse('+u+', '+v+')');
        continue;
      }
      const l = bridge(label+'L',m(v,u),lift(u,'source'),layer+1);
      const r = bridge(label+'R',m(u,v),lift(u,'target'),layer+1);
      rows.push('    '+path+' = node('+u+', same='+v+', left=['+path+'L], right=['+path+'R])');
      queue.push([path+'L',l,layer+1,left-1],[path+'R',r,layer+1,left-1]);
    }
    return [...rows,'}'];
  }
  const n=Math.max(0,depth-1), d=floor+1;
  const first = compare || transport
    ? tree('First','x',d,compare?depth+1:Math.max(1,depth),compare&&!depth?'rootR':null,'y')
    : tree('First',bridge('ell',m('y','x'),'identity(A)',d+1),d+1,n,
      operation==='keepRight' && depth===1?'root':null);
  const second = compare
    ? tree('Second','x',d,depth+1,null,'z')
    : transport
      ? tree('Second',bridge('change','z','y',d+1),d+1,n)
      : tree('Second',bridge('arr',m('x','z'),'identity(B)',d+1),d+1,n,
        operation==='keepLeft' && depth===1?'root':null);
  return {operation,depth,dims,rootDim:d+Number(compare),source:[...source,...first,...second].join('\n')};
}

const sameInput = `commonCandidate graded common(x, x, x, Left, Right) cut 2
let A = cell(0)
let x = arrow(A, A)
let w = bridge(compose(x, x), identity(A))
let p = bridge(identity(A), compose(x, x))
let q = bridge(identity(A), compose(x, x))
let a = bridge(compose(p, w), identity(source(w)))
let b = bridge(compose(w, p), identity(target(w)))
let c = bridge(compose(q, w), identity(source(w)))
let d = bridge(compose(w, q), identity(target(w)))
tree Left {
    v = node(w, same=p, left=[l], right=[r])
    l = leaf(a)
    r = leaf(b)
}
tree Right {
    v = node(w, same=q, left=[l], right=[r])
    l = leaf(c)
    r = leaf(d)
}`;

// Infer layers from declared names and symbol ancestry, never from the supplied
// table of term dimensions. A symbol's parameter layer and its output can differ.
function inspect(f,output) {
  const {readings,depth,dag:{roots,terms,symbols,dims}} = output;
  assert.equal(depth,f.depth);
  const levels = [];
  for(const [kind,ref,d] of symbols) {
    assert.ok(Number.isSafeInteger(d) && d>=0);
    if(['candidate','left','right'].includes(kind)) {
      if(ref!==null) {
        assert.ok(ref>=0 && ref<levels.length);
        assert.equal(symbols[ref][2],d);
      }
      const h = ref===null ? d+1 : levels[ref];
      if(kind==='candidate') assert.ok(h>1);
      levels.push(h+Number(kind!=='candidate'));
    } else {
      assert.ok(['omegaJ','omegaH','omegaK','joinH','joinK'].includes(kind));
      assert.ok(ref>=1 && ref<=d);
      levels.push(d+1);
    }
  }
  const inferred=[];
  const at=i=>{
    assert.ok(Number.isInteger(i) && i>=0 && i<inferred.length);
    return inferred[i];
  };
  for(const [op,a,b,c] of terms) {
    let d;
    if(op==='name') d=f.dims.get(a);
    else if(op==='I') d=at(a)+1;
    else if(op==='s'||op==='t') d=at(a)-1;
    else if(op==='M') {
      d=at(b);
      assert.equal(at(c),d);
      assert.ok(a>=1 && a<=d);
    } else {
      assert.equal(op,'K');
      d=levels[a];
      for(const arg of b) assert.equal(at(arg),symbols[a][2]);
    }
    assert.ok(Number.isSafeInteger(d) && d>=0);
    inferred.push(d);
  }
  assert.deepEqual(dims,inferred);
  const byPath=new Map(readings.map(row=>[row.address,row]));
  const ids=[];
  for(const r of readings) {
    const d=f.rootDim+r.address.length;
    assert.equal(at(r.main),d);
    ids.push(r.main);
    if(r.address.length<depth) {
      assert.equal(at(r.candidate),d);
      for(const [side,key] of [['L','left'],['R','right']]) {
        assert.equal(at(r[key]),d+1);
        const child=byPath.get(r.address+side);
        if(child) assert.equal(r[key],child.main);
      }
      ids.push(r.candidate,r.left,r.right);
    } else assert.deepEqual(Object.keys(r).sort(),['address','main']);
  }
  assert.deepEqual(ids,roots);
}
function prove(f) {
  const result=check(f.source);
  assert.equal(result.ok,true,f.operation+' '+f.depth+' '+JSON.stringify(result.issue));
  const c=result.certificate, p=c.answers[0].proof;
  assert.equal(p.format,'shirlean/common-candidate/graded/1');
  assert.equal(p.seedCertificate.format,'shirlean-record/graded/3');
  const v=replay(f.source,structuredClone(c));
  assert.equal(v.ok,true,JSON.stringify(v.issue));
  assert.deepEqual(v.commonCandidate,result.commonCandidate);
  inspect(f,p.output);
  const bad=structuredClone(c), output=bad.answers[0].proof.output;
  output.dag.dims[output.readings[0].main]++;
  assert.equal(replay(f.source,bad).ok,false);
  return result;
}

test('finite graded cuts use actual contractions at the addressed layer',()=>{
  for(const operation of ['common','keepLeft','keepRight','transport','compare']){
    for(const d of [0,1,2]){
      const f=finite(operation,d);
      const result=prove(f);
      const {readings,dag}=result.commonCandidate;
      assert.equal(readings.length,2**(d+1)-1);
      if(operation==='compare' && d===2) {
        const ks=dag.symbols.filter(([tag,k])=>tag==='joinK' && k===2);
        assert.deepEqual(ks.map(row=>row[2]).sort(),[2,3]);
        const bad=structuredClone(result.certificate);
        const table=bad.answers[0].proof.output.dag.symbols;
        table.find(([tag,k,d])=>tag==='joinK' && k===2 && d===3)[2]=2;
        assert.equal(replay(f.source,bad).ok,false);
      }
      if(!d || operation==='compare') continue;
      const h=readings[0];
      if(operation==='keepLeft') {
        assert.deepEqual(dag.terms[h.candidate],['name','y']);
        assert.deepEqual(dag.terms[h.left],['name','ell']);
      }
      if(operation==='keepRight') {
        assert.deepEqual(dag.terms[h.candidate],['name','z']);
        assert.deepEqual(dag.terms[h.right],['name','arr']);
      }
      if(operation==='transport') assert.deepEqual(dag.terms[h.candidate],['name','z']);
    }
  }
});

test('shifting a typed finite tree preserves addresses and raises every layer',()=>{
  const a=finite('common',2), b=finite('common',2,5);
  const v=prove(a), w=prove(b);
  const p=v.commonCandidate, q=w.commonCandidate;
  assert.deepEqual(p.readings,q.readings);
  assert.deepEqual(p.dag.terms,q.dag.terms);
  assert.deepEqual(p.dag.dims.map(d=>d+5),q.dag.dims);
  assert.deepEqual(p.dag.symbols.map(([k,n,d])=>[k,n,d+5]),q.dag.symbols);
  const rebound=structuredClone(v.certificate);
  rebound.source=rebound.answers[0].source=b.source;
  assert.equal(replay(b.source,rebound).ok,false);
  const short={...a,source:a.source.replace('cut 2','mains [LR,RL,LR]')};
  const rows=prove(short).commonCandidate.readings;
  assert.deepEqual(rows.map(r=>r.address),['LR','RL','LR']);
  assert.deepEqual(rows[0],rows[2]);
});

test('the same graded contraction may carry two different finite witnesses',()=>{
  const dims=new Map(Object.entries({A:0,x:1,w:2,p:2,q:2,a:3,b:3,c:3,d:3}));
  const f={source:sameInput,dims,operation:'common',rootDim:1,depth:2};
  const result=prove(f);
  const {dag,readings}=result.commonCandidate;
  const refs=id=>{
    const [op,a,b,c]=dag.terms[id];
    if(op==='name')return [a];
    if(op==='M')return [...refs(b),...refs(c)];
    if(op==='K')return b.flatMap(refs);
    return refs(a);
  };
  const leaves=i=>refs(readings[i].candidate).filter(a=>a==='p'||a==='q');
  assert.deepEqual(leaves(1),['q','p']);
  assert.deepEqual(leaves(2),['p','q']);
  // Make both encodings agree on the wrong candidate, without changing the layer.
  const bad=structuredClone(result.certificate);
  const out=bad.answers[0].proof.output;
  assert.notEqual(out.readings[1].candidate,out.readings[2].candidate);
  out.dag.roots[5]=out.readings[1].candidate=out.readings[2].candidate;
  assert.equal(replay(f.source,bad).ok,false);
});

test('a graded cut cannot use another mode or an unfinished branch',()=>{
  const f=finite('common',1);
  const graded=prove(f);
  const plain=f.source.replace(' graded ',' ').replace('cells(0)','cells()');
  const old=check(plain);
  assert.equal(old.ok,true,JSON.stringify(old.issue));
  assert.equal('dims' in old.commonCandidate.dag,false);
  assert.equal(replay(plain,old.certificate).ok,true);
  for(const [source,proof] of [[plain,graded.certificate],[f.source,old.certificate]]){
    const swapped=structuredClone(proof);
    swapped.source=swapped.answers[0].source=source;
    assert.equal(replay(source,swapped).ok,false);
  }
  for(const source of [f.source.replace('cut 1','cut 2'), f.source.replace(' common(',' keepLeft(')]){
    const r=check(source);
    assert.equal(r.ok,false);
    assert.equal(r.status,'insufficient');
    assert.equal(r.certificate,undefined);
  }
});
