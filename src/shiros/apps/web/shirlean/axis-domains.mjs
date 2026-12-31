// SM72. A hash-consed table of literal, single-name terms. Positive equations
// pass only DOWN to smaller heights. Blank cells are filled UP. No AC,
// interchange, substitution quotient or additional cell is used here.
import {parseDomains,domainCode} from './domain-code.mjs';

function failure(message,code='limit'){
  throw Object.assign(new Error(message),{code});
}
const cap=(condition,message)=>{if(!condition)failure(message)};
const check=(condition,message)=>{if(!condition)failure(message,'internal')};

function graph(problem){
  const store=new Map(),map=new Map(problem.vars),vars=[];
  let serial=0,gas=2400000;
  function tick(){
    if(--gas<0)failure('超过本次计算的步骤上限，未作判定。请减少位置或括号数。');
  }
  function intern(key,op,h,a,b){
    tick();
    if(store.has(key))return store.get(key);
    cap(serial<75000,'解表超过 75000 个不同子式，未作判定。');
    const depth=1+Math.max(a?.depth||0,b?.depth||0);
    cap(depth<=260,'解表嵌套过深，未作判定。');
    const node={op,id:serial++,a,b,h,depth,size:Math.min(1e9,1+(a?.size||0)+(b?.size||0)),
      width:b?Math.min(1e9,a.width+b.width):1,pure:op==='z'||(op==='I'&&a.pure)};
    store.set(key,node);return node;
  }
  const z=intern('z','z',0);
  function v(name,h){
    if(!h)return z;
    return intern(name+'#'+h,name,h);
  }
  for(const [name,h] of map)for(let j=1;j<=h;j++)vars.push(v(name,j));
  const I=x=>intern('i.'+x.id,'I',x.h+1,x);
  const C=(k,a,b)=>intern(k+'.'+a.id+'.'+b.id,k,a.h,a,b);
  function E(d){let x=z;for(let j=0;j<d;j++)x=I(x);return x}
  function face(t){
    if(t.f)return t.f;
    check(t.h>0,'零层不能再降。');
    return t.f=t.op==='I'?t.a:!t.a?v(t.op,t.h-1):t.op===1?face(t.a):C(t.op-1,face(t.a),face(t.b));
  }
  function down(t,k=1){for(let i=0;i<k;i++)t=face(t);return t}
  function up(t){
    if(problem.mode==='raw')return I(t);
    if(t.pure)return E(t.h+1);
    return t.up??=C(t.op+1,up(t.a),up(t.b));
  }
  function view(t,budget=200){
    let left=budget;
    function show(x){
      if(--left<0)return '…';
      if(x.pure)return x.h?'e('+x.h+')':'z';
      if(!x.a)return x.op+'['+x.h+']';
      return x.b?'c('+x.op+', '+show(x.a)+', '+show(x.b)+')':'lift('+show(x.a)+')';
    }
    return show(t);
  }
  // Keep the tests of the source even under face(1, ...).
  function compile(x,rules){
    if(x==='z')return z;
    if(typeof x==='string')return v(x,map.get(x));
    if(x[0]==='e')return E(x[1]);
    if(x[0]==='I')return I(compile(x[1],rules));
    if(x[0]==='f')return down(compile(x[2],rules),x[1]);
    const a=compile(x[1],rules),b=compile(x[2],rules);
    rules.push([down(a,x[0]),down(b,x[0]),x[0]]);
    return C(x[0],a,b);
  }
  const base=[];
  for(const {left,right} of problem.given){
    const a=compile(left,base);
    if(right)base.push([a,compile(right,base),0]);
  }
  const tests=problem.reads.map(x=>{const rules=[];return {root:compile(x,rules),rules}});
  return {z,v,vars,I,C,face,down,up,view,base,tests,tick};
}

function table(g,conditions){
  const {v,vars,face,down,view,I,C,tick}=g;
  const queues=Array.from({length:13},()=>[]),bound=new Map(),done=new Set(),checked=new Set();
  let reason=null;
  function conflict(code,l,r){
    const a=view(l,22),b=view(r,22);
    let message='两端的根不同。';
    if(code==='depth')message='两个结果的高度不同。';
    if(code==='occurs')message='同一棵树被要求等于含它的真复合。';
    reason={code,message,left:a,right:b,height:l.h};
  }
  function push(a,b){
    if(a===b||reason)return;
    if(a.h!==b.h){conflict('depth',a,b);return}
    const key=a.id<b.id?a.id+'/'+b.id:b.id+'/'+a.id;
    if(done.has(key))return;
    done.add(key);queues[a.h].push([a,b]);
  }
  function guards(x){
    if(!x.a||checked.has(x))return;
    checked.add(x);guards(x.a);
    if(x.b){guards(x.b);push(down(x.a,x.op),down(x.b,x.op))}
  }
  const deref=t=>{while(bound.has(t)){tick();t=bound.get(t)}return t};
  function contains(t,key,seen){
    tick();t=deref(t);
    if(t===key)return true;
    if(!t.a||seen.has(t)||t.h<key.h)return false;
    seen.add(t);
    return contains(t.a,key,seen)||(t.b&&contains(t.b,key,seen));
  }
  for(const [a,b] of conditions)push(a,b);
  for(let h=12;h>0&&!reason;h--){
    const jobs=queues[h];
    for(let i=0;i<jobs.length&&!reason;i++){
      tick();
      let [l,r]=jobs[i];l=deref(l);r=deref(r);
      if(l===r)continue;
      if(!l.a||!r.a){
        if(l.a)[l,r]=[r,l];
        if(contains(r,l,new Set())){conflict('occurs',l,r);break}
        bound.set(l,r);push(face(l),face(r));guards(r);
      }else if(l.op===r.op){
        push(l.a,r.a);if(l.b)push(l.b,r.b);
      }else conflict('root',l,r);
    }
  }
  if(reason)return {ok:false,reason};
  const normal=new Map();
  function reduced(x){
    if(normal.has(x))return normal.get(x);
    tick();
    const t=deref(x);
    const y=t!==x?reduced(t):!t.a?t:t.b?C(t.op,reduced(t.a),reduced(t.b)):I(reduced(t.a));
    normal.set(x,y);return y;
  }
  const free=vars.filter(x=>!bound.has(x));
  return {ok:true,bound,free,reduced,forces:rules=>rules.every(([a,b])=>{
    tick();return reduced(a)===reduced(b);
  })};
}

// Place one marker into each blank projected letter that still needs one.
// Tags in a flat layer occupy an E_h in the lifted tree. In raw mode each
// marker leaf is I of the entire prescribed lower value.
function fill(problem,g,plan,mark){
  const {v,vars,face,up,C,I,z,tests,tick}=g;
  const values=new Map(),memo=new Map(),all=tests.map(t=>[t.root,...t.rules.flatMap(([a,b])=>[a,b])]).flat();
  function close(t){
    t=plan.reduced(t);
    if(values.has(t))return values.get(t);
    if(t===z)return t;
    check(t.a,'表中仍有留白。');
    if(!memo.has(t))memo.set(t,t.b?C(t.op,close(t.a),close(t.b)):I(close(t.a)));
    return memo.get(t);
  }
  const relevant=new Set(),length=Array(13).fill(1),seen=new Set();
  function include(t){
    if(seen.has(t))return;
    seen.add(t);length[t.h]=Math.max(length[t.h],t.width);
    if(t.a)include(t.a);else if(t!==z)relevant.add(t);
    if(t.b)include(t.b);
  }
  if(mark===true)for(const t of all)include(plan.reduced(t));
  function comb(leaf,n){
    let t=leaf;for(let i=1;i<n;i++)t=C(1,t,leaf);return t;
  }
  for(let h=1;h<=12;h++){
    const layer=vars.filter(x=>x.h===h),free=layer.filter(x=>!plan.bound.has(x));
    const selected=free.filter(x=>relevant.has(x)||mark===x);
    const b=1+Math.max(length[h],selected.length);
    if(selected.length)cap(b<=150,'分离标记超过 150 叶。形成判定仍有效，请缩小原式再展开反例。');
    for(const x of free){
      tick();
      const original=up(close(face(x))),slot=selected.indexOf(x)+1;
      function paint(t){
        if(problem.mode==='raw'||t.pure)return C(1,comb(t,slot),comb(t,b-slot));
        return C(t.op,paint(t.a),t.b);
      }
      const actual=slot?paint(original):original;
      check(face(actual)===close(face(x)),'留白格的面有误。');values.set(x,actual);
    }
    for(const t of layer)check(face(close(t))===close(face(t)),'已解格的面有误。');
  }
  for(const [a,b] of g.base)check(close(a)===close(b),'一条给定条件失配。');
  if(mark)for(const t of all)check(close(t).h===t.h,'代回高度有误。');
  return {inputs:problem.vars.map(([name,h])=>[name,close(v(name,h))]),close};
}

function explainPlan(g,plan,label,expr){
  if(!plan.ok)return {label,expr,ok:false,reason:plan.reason,forces:[]};
  const force=g.tests.map(x=>plan.forces(x.rules));
  const forces=force.flatMap((yes,i)=>yes?[i]:[]);
  const bindings=[...plan.bound].map(([x,y])=>[g.view(x),g.view(y,38)]);
  return {label,expr,ok:true,forces,dimension:plan.free.length,bindings,free:plan.free.map(x=>g.view(x))};
}

function concrete(problem,g,plan,mark,label){
  const {inputs,close}=fill(problem,g,plan,mark);
  const {view}=g;
  const outcomes=g.tests.map(({root,rules},i)=>{
    const failed=rules.findIndex(([l,r])=>close(l)!==close(r));
    if(failed!==-1){
      const [a,b,axis]=rules[failed];
      return {ok:false,label:problem.labels[i],failed:failed+1,axis,left:close(a),right:close(b)};
    }
    return {ok:true,label:problem.labels[i],root:close(root)};
  });
  return {inputs,outcomes,label,mark};
}

function witnessData(problem,g,item){
  const {view}=g;
  function tree(t){
    if(t.size>2048||t.depth>100)return null;
    function walk(x){return x.b?[x.op,walk(x.a),walk(x.b)]:x.a?['I',walk(x.a)]:'z'}
    return walk(t);
  }
  const rows=item.outcomes.map(t=>t.ok?{ok:true,label:t.label,code:view(t.root,48),id:t.root.id,
      face:t.root.h?view(g.face(t.root),40):null,tree:tree(t.root)}
    :{ok:false,label:t.label,failed:t.failed,axis:t.axis,left:view(t.left,32),right:view(t.right,32),
      first:tree(t.left),second:tree(t.right)});
  return {
    label:item.label,marked:!!item.mark,rows,vars:item.inputs.map(([name,t])=>({name,value:view(t,42),tree:tree(t)}))
  };
}

// The emitted certificate is for one CONCRETE filling only. Build it from the
// written trees and their assigned values. Do not transcribe the solved table.
function rawSource(p,g,item){
  const lines=['// SM72　只核对本次填写、每一处成功接缝和最先失败的一对面。','let z = cell()'];
  const named=new Map([[g.z,'z']]),input=new Map(item.inputs),proved=new Set();
  const cut=(op,x,k)=>op+'('+x+(k===1?'':', '+k)+')';
  function pair(a,b,equal){
    const s=equal?'prove '+a+' == '+b:'separate('+a+', '+b+')';
    if(!proved.has(s)){proved.add(s);lines.push(s)}
  }
  function name(t){
    if(named.has(t))return named.get(t);
    cap(t.size<=1500&&t.depth<90,'展开本次填写超过原稿限度。');
    const a=name(t.a),b=t.b&&name(t.b);
    const id='u'+named.size;
    const code=t.b?'compose('+a+', '+b+(t.op===1?'':', axis='+t.op)+')':'identity('+a+')';
    lines.push('let '+id+' = '+code);named.set(t,id);return id;
  }
  for(const [key,t] of input){const n=name(t);lines.push('let '+key+' = '+n);named.set(t,key)}
  const expr=new Map();
  function visit(x){
    if(typeof x==='string')return {t:x==='z'?g.z:input.get(x)};
    if(expr.has(x))return expr.get(x);
    function read(){
      const k=x[0];
      if(k==='e'){let t=g.z;for(let j=0;j<x[1];j++)t=g.I(t);return {t}}
      if(k==='f'){
        const a=visit(x[2]);if(!a.t)return a;
        const t=g.down(a.t,x[1]);
        if(x[1])pair(cut('source',name(a.t),x[1]),name(t),true);
        return {t};
      }
      const a=visit(x[1]);if(!a.t)return a;
      if(k==='I')return {t:g.I(a.t)};
      const b=visit(x[2]);if(!b.t)return b;
      const l=g.down(a.t,k),r=g.down(b.t,k);
      pair(cut('source',name(a.t),k),cut('target',name(b.t),k),l===r);
      if(l!==r)return {l,r,k};
      const t=g.C(k,a.t,b.t);name(t);return {t};
    }
    const result=read();expr.set(x,result);return result;
  }
  for(const {left,right} of p.given){
    const a=visit(left).t;check(a,'给定条件未能形成。');name(a);
    if(right){const b=visit(right).t;check(b===a,'附加等式未通过。');pair(name(a),name(b),true)}
  }
  const valid=[];
  for(const [j,x] of p.reads.entries()){
    const result=visit(x),out=item.outcomes[j];
    check(out.ok?result.t===out.root:result.k===out.axis&&result.l===out.left&&result.r===out.right,
      '直接重读与接缝表不同。');
    if(result.t){
      const key='read'+j,val=name(result.t);
      lines.push('let '+key+' = '+val);
      if(result.t.h){
        pair('source('+key+')',name(g.face(result.t)),true);
        pair('target('+key+')',name(g.face(result.t)),true);
      }else pair(key,'z',true);
      if(valid.length)pair(valid[0].key,key,valid[0].t===result.t);
      valid.push({t:result.t,key});
    }
  }
  const s=lines.join('\n')+'\n';
  cap(lines.length<970&&s.length<64000&&s.replace(/^\/\/.*$/gm,'').match(/\w+|==|\S/g).length<=11700,
    '本次原稿超过 ShirLean 展开限度。');
  return s;
}

function ask(problem,g,key){
  const es=g.base.slice(),ts=g.tests;
  let label='只用已知条件';
  if(key==='both'||key==='equal'){
    check(problem.kind==='pair','只有 A 与 B 可以共同试填。');
    es.push(...ts[0].rules,...ts[1].rules);
    if(key==='equal')es.push([ts[0].root,ts[1].root,0]);
    label=key==='both'?'两边都形成':'两边逐字相等';
  }else if(Number.isInteger(key)&&ts[key]){
    es.push(...ts[key].rules);label=problem.labels[key]+' 形成';
  }else if(key!=='base')failure('请选择一份已给出的读法。','input');
  return {plan:table(g,es),label};
}

export function readDomains(source){
  const p=parseDomains(source),g=graph(p);
  function report(key){
    const {plan,label}=ask(p,g,key);
    const expr=Number.isInteger(key)?domainCode(p.reads[key]):'';
    const info=explainPlan(g,plan,label,expr);
    if(plan.ok&&p.kind==='pair')
      info.equal=info.forces.length===2&&plan.reduced(g.tests[0].root)===plan.reduced(g.tests[1].root);
    return info;
  }
  const base=report('base'),rows=p.reads.map((_,i)=>report(i));
  const maximal=[],groups=[];
  for(const [i,r] of rows.entries()){
    if(!r.ok)continue;
    if(r.forces.some(j=>j<i&&rows[j].forces.includes(i)))continue;
    const same=r.forces.filter(j=>rows[j].forces.includes(i));
    groups.push(same);
    if(same.length===r.forces.length)maximal.push(i);
  }
  const pair=p.kind==='pair'?{both:report('both'),equal:report('equal')}:{};
  return {source,mode:p.mode,kind:p.kind,names:p.vars,labels:p.labels,base,rows,groups,maximal,...pair};
}

export function domainWitness(source,key='base',separate=true){
  const problem=parseDomains(source),g=graph(problem),{plan,label}=ask(problem,g,key);
  if(!plan.ok)return {ok:false,label,reason:plan.reason};
  let item=concrete(problem,g,plan,false,label);
  function exact(){
    const seen=new Map();
    for(const [i,{root,rules}] of g.tests.entries()){
      const outcome=item.outcomes[i];
      if(outcome.ok!==plan.forces(rules))return false;
      if(!outcome.ok)continue;
      const formal=plan.reduced(root);
      if(seen.has(outcome.root)&&seen.get(outcome.root)!==formal)return false;
      seen.set(outcome.root,formal);
    }
    return true;
  }
  if(separate&&!exact()){
    // Prefer a two-leaf change in a single cell when it is sufficient.
    if(plan.free.length<=28&&g.tests.length<=20)for(const x of plan.free){
      item=concrete(problem,g,plan,x,label);
      if(exact())break;
    }
    if(!exact())item=concrete(problem,g,plan,true,label);
  }
  if(separate)check(exact(),'没有得到预定的分离填写。');
  const data=witnessData(problem,g,item);
  try{data.source=rawSource(problem,g,item)}
  catch(err){if(err.code!=='limit')throw err;data.omitted=err.message}
  return {ok:true,...data};
}

export function domainRecord(source,key='base',separate=true){
  if(typeof separate!=='boolean')failure('填写方式应是布尔值。','input');
  return {format:'shirmath/domains/1',source,key,separate,report:readDomains(source),
    witness:domainWitness(source,key,separate)};
}

export function verifyDomains(file){
  if(!file||file.format!=='shirmath/domains/1'||typeof file.separate!=='boolean')
    failure('请选择原树读法的记录。','input');
  const fresh=domainRecord(file.source,file.key,file.separate);
  if(JSON.stringify(fresh)!==JSON.stringify(file))failure('重新消去或实填结果与所给文件不同。','mismatch');
  return fresh;
}
