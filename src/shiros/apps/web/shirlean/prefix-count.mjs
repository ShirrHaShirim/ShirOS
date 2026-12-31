// SM90.17–21 and SM95. Input integers and certificate integers are decimal.
// All five bases are square-free.  A layer can greatly exceed Number.MAX_SAFE_INTEGER.
export const PREFIX_LIMITS = Object.freeze({levels:128, digits:128, witnessDigits:768, json:8192});

function preset(id, label, base, formula, active, sample) {
  return Object.freeze({id, label, base, formula,
    active:Object.freeze(active), sample:Object.freeze(sample)});
}

export const PREFIX_EXAMPLES = Object.freeze([
  preset('decimal', '十进制 · 二与五的重数', 10,
    'f(d) = (−1)^(v₂(d) + v₅(d))', [2,5], [2,'1','2']),
  preset('two', '十进制 · 只记二的重数', 10,
    'f(d) = (−1)^v₂(d)', [2], [2,'0','4']),
  preset('decimal4', '十进制 · 再辨模四的奇数', 10,
    '重数符号同第一例。除尽二以后，模四余 3 再变号。', [2,5], [2,'1','6']),
  preset('decimal8', '十进制 · 再辨模八的奇数', 10,
    '重数符号同第一例。除尽二以后，模八余 5 或 7 再变号。', [2,5], [2,'1','3']),
  preset('six414', '六进制 · 两份单位特征', 6,
    '除尽二后若模 16 余 ±5ⁱ，第一项取 rⁱ，r 的阶为四。除尽三后取平方模 27 为第二项。', [2,3], [3,'15','177'])
]);

function fail(message,code='input') {
  throw Object.assign(new (code==='limit' ? RangeError : Error)(message), {code});
}
function check(ok,message) { if (!ok) fail(message,'certificate'); }
function decimal(n, name, digits=PREFIX_LIMITS.digits) {
  if (typeof n==='number' && Number.isSafeInteger(n) && n>=0 && !Object.is(n,-0)) n=String(n);
  if (typeof n==='bigint' && n>=0n) {
    if (n>=10n**BigInt(digits)) fail(name+' 位数超出限额。','limit');
    return n;
  }
  if (typeof n!=='string' || !n.length) fail(name+' 须为非负十进整数。');
  if (n.length>digits) fail(name+' 位数超出限额。','limit');
  if (/[^0-9]/u.test(n)) fail(name+' 须为非负十进整数。');
  return BigInt(n);
}

const models = new Map(PREFIX_EXAMPLES.map(item=>{
  const six=item.id==='six414';
  const s2=six ? 4 : item.id==='decimal4' ? 2 : item.id==='decimal8' ? 3 : 0;
  return [item.id,{...item, primes:[2,six?3:5], s:{2:s2,3:3,5:0}, six}];
}));
function input(id,L,x,y) {
  const model=models.get(id);
  if (!model) fail('请选择表中已有的进制和读法。');
  const level=decimal(L,'层数');
  if (level<1n) fail('层数从一开始。');
  if (level>BigInt(PREFIX_LIMITS.levels)) fail('层数超过 '+PREFIX_LIMITS.levels+'。','limit');
  const B=BigInt(model.base)**level;
  const data={model,L:Number(level),B};
  if (arguments.length===4) {
    data.x=decimal(x,'第一份低段');
    data.y=decimal(y,'第二份低段');
    if (data.x>=B || data.y>=B) fail('每份低段都须小于 '+B+'。');
  }
  return data;
}

function mod(a,m) { const r=a%m; return r<0n?r+m:r; }
function inverse(a,m) {
  let u=mod(a,m), v=m, c=1n, d=0n;
  while (v) {
    const q=u/v;
    [u,v]=[v,u-q*v];
    [c,d]=[d,c-q*d];
  }
  if (u!==1n) throw new Error('同余计算中出现不可逆的系数。');
  return mod(c,m);
}
function split(n,p) {
  if (n<=0n) throw new Error('重数只在正整数处计算。');
  const q=BigInt(p);
  let v=0;
  while (n%q===0n) { v++; n/=q; }
  return [v,n];
}
const R=['1','r','r²','r³'];
const chi16=new Map();
for (let i=0,u=1;i<4;i++,u=u*5%16) {
  chi16.set(u,i); chi16.set(16-u,i);
}
function reading(model,n) {
  const [v,u]=split(n,2);
  if (model.six) {
    const w=split(n,3)[1]%27n;
    return '('+R[chi16.get(Number(u%16n))]+', '+(w*w%27n)+')';
  }
  let sign=v;
  if (model.id!=='two') sign+=split(n,5)[0];
  if (model.s[2] && u%BigInt(2**model.s[2]) >= BigInt(2**(model.s[2]-1))) sign++;
  return sign%2 ? '-1' : '1';
}

// SM95.12. A row is (f(a), the near residues of a), before layer normalization.
// Reducing ord(Phi(q)) copies of q preserves the entire row, including the
// other local characters. For fixed far valuations write a = D*u. A least
// positive unit u modulo the active conductors never increases the length.
const groupTables=new Map();
function rows(model,cs) {
  const N=model.primes.filter(p=>cs[p]>0);
  const far=model.active.filter(q=>!cs[q]);
  const J=N.reduce((v,p)=>v*BigInt(p)**BigInt(cs[p]),1n);
  const bR=model.primes.reduce((v,q)=>cs[q]?v:v*BigInt(q),1n);
  const M=model.active.reduce((v,p)=>v*BigInt(p)**BigInt(Math.max(1,model.s[p])),1n);
  const nearMods=N.map(p=>BigInt(p)**BigInt(model.s[p]-cs[p]));
  const row=a=>[reading(model,a),...nearMods.map(m=>a%m)].join('|');
  const identity=row(1n);
  const orders=far.map(q=>{
    let a=1n;
    // The six-base group has exponent 36. Its extra unit groups divide
    // U(8) and U(9) in exponent. In the decimal cases the exponent is two.
    const exponent=model.six?36:2;
    for (let j=1;j<=exponent;j++) {
      a*=BigInt(q);
      if (row(a)===identity) return j;
    }
    throw new Error('该表的局部阶超出支持范围。');
  });
  const first=new Map();
  function enumerate(i,D,lower) {
    if (i<far.length) {
      const q=far[i], k=Math.max(1,model.s[q]);
      for (let j=0;j<orders[i];j++,D*=BigInt(q)) enumerate(i+1,D,Math.max(lower,j+k));
      return;
    }
    // With every prime near, D=1 and the full range is exactly 1 <= u < J.
    const end=bR===1n?J:M;
    for (let u=1n;u<end;u++) {
      if (model.active.some(p=>u%BigInt(p)===0n)) continue;
      const a=D*u;
      let L=lower;
      let bound=J*bR**BigInt(L);
      while (a>=bound) { bound*=bR; L++; }
      const key=row(a);
      if (!first.has(key) || first.get(key)>L) first.set(key,L);
    }
  }
  enumerate(0,1n,Math.max(1,...N.map(p=>cs[p])));
  const births=[...first.values()].sort((a,b)=>a-b);
  const key=N.length?N.map(p=>p+':'+cs[p]).join(','):'empty';
  const label=N.length ? N.map(p=>'c'+(p===2?'₂':'₃')+' = '+cs[p]).join('，') : '所有 T 均为零';
  return {key,label,births};
}
function groupsFor(model) {
  if (!groupTables.has(model.id)) {
    const tables=[];
    const [p,q]=model.primes;
    for (let i=0;i<Math.max(1,model.s[p]);i++) {
      for (let j=0;j<Math.max(1,model.s[q]);j++) {
        tables.push(rows(model,{[p]:i,[q]:j}));
      }
    }
    tables.sort((a,b)=>a.key.split(':').length-b.key.split(':').length || (a.key<b.key?-1:1));
    groupTables.set(model.id,tables);
  }
  return groupTables.get(model.id);
}

export function prefixCount(id,L) {
  const data=input(id,L);
  const {model,B}=data;
  L=data.L;
  const groups=groupsFor(model).map(({key,label,births})=>({
    key,label,count:births.filter(e=>e<=L).length,stable:births.length,first:births[births.length-1]
  }));
  const regular=groups.reduce((s,g)=>s+g.count,0);
  const stable=groups.reduce((s,g)=>s+g.stable,0);
  const first=Math.max(...groups.map(g=>g.first));
  const ordinary=model.primes.reduce((s,p)=>s*(BigInt(p)**BigInt(L)-BigInt(model.active.includes(p))),1n);
  const singular=B-ordinary;
  return {id,base:model.base,L,B:String(B),singular:String(singular),regular,
    total:String(singular+BigInt(regular)),stable,first,groups};
}

function labelOf(model,B,L,x) {
  const singular=model.active.filter(p=>x%(BigInt(p)**BigInt(L))===0n);
  const value=x?reading(model,x):null;
  const T=singular.length ? [] : model.active.map(p=>{
    const s=model.s[p];
    if (!s) return {p,s,t:0};
    const [v,u]=split(x,p);
    const m=BigInt(p)**BigInt(s);
    const t=(B/(BigInt(p)**BigInt(v)))*inverse(u,m)%m;
    return {p,s,t:Number(t)};
  });
  return {x:String(x),singular,value,T};
}

function fullPeriod(model) {
  return model.active.reduce((n,p)=>n*p**Math.max(0,model.s[p]-1),1);
}
function witness(model,B,x,y,z) {
  const d1=x+B*z,d2=y+B*z;
  const value1=reading(model,d1), value2=reading(model,d2);
  return value1===value2?null:{z:String(z),d1:String(d1),d2:String(d2),value1,value2};
}

// SM90.18: force the valuation of X+Bz at p and pin both other local readings.
// The two choices change precisely one factor on one side. Taking a positive
// representative also covers the low segment zero, where f(0) is undefined.
function separateSingular(model,B,L,x,y,left,right) {
  const [X,Y,p]=left.singular.length?[x,y,left.singular[0]]:[y,x,right.singular[0]];
  const P=BigInt(p), s=model.s[p], k=Math.max(1,s);
  const t=split(X>Y?X-Y:Y-X,p)[0];
  const j=Math.max(L,t+s)+1;
  const common=P**BigInt(L);
  const u2=p===3?2n:s===2?3n:5n;
  for (const [v,u] of [[j,1n],s?[j,u2]:[j+1,1n]]) {
    let m=P**BigInt(v+k-L);
    let z=mod((P**BigInt(v-L)*u-X/common)*inverse(B/common,m),m);
    for (const q of model.active) {
      if (q===p) continue;
      const h=1+model.s[q]+Math.max(split(X+B,q)[0],split(Y+B,q)[0]);
      const n=BigInt(q)**BigInt(h);
      z+=m*mod((1n-z)*inverse(m,n),n);
      m*=n;
    }
    const found=witness(model,B,x,y,z||m);
    if (found) return found;
  }
  throw new Error('独占低段的同余解未能分开两份读数。');
}

const FORMAT='shirlean/prefix/1';
function explain(reason,left,right,period) {
  if (reason==='identity') return '两份低段相同，接上任意相同的正高段，得到的整数也相同。';
  if (reason==='same-label') return '两侧的初值和每个 T 都相同。重数不再变，单位部分只按 1 + Tz 改变。正高段按模 '+period+' 的余数取遍即可核完所有情形。';
  if (reason==='singular') {
    const p=left.singular[0]??right.singular[0];
    return (left.singular.length?'第一':'第二')+'份低段是 '+p+'^L 的倍数，这一处的重数可由高段改变。下面的正高段使两份读数不同。';
  }
  if (reason==='value') return '两份低段的初值已经不同。取共同周期的正倍数就能保留这些初值。下列正高段可直接验算。';
  const p=left.T.find((row,i)=>row.t!==right.T[i].t).p;
  return '初值相同，模 '+p+' 的幂所记的 T 不同。下列高段使两份续读结果分开。';
}

export function comparePrefixes(id,L,x,y) {
  const data=input(id,L,x,y);
  const {model,B}=data;
  ({L,x,y}=data);
  const left=labelOf(model,B,L,x), right=labelOf(model,B,L,y);
  const singular=left.singular.length+right.singular.length>0;
  let reason;
  if (x===y) reason='identity';
  else if (singular) reason='singular';
  else if (left.value!==right.value) reason='value';
  else if (left.T.some((r,i)=>r.t!==right.T[i].t)) reason='residue';
  else reason='same-label';
  const equal=reason==='identity'||reason==='same-label';
  const period=equal&&!singular ? fullPeriod(model) : null;
  let found=null;
  if (!equal) {
    // A short positive witness reads well. Lack of one never implies equality.
    const end=singular?8:fullPeriod(model);
    for (let z=reason==='value'?end:1;z<=end && !found;z++) found=witness(model,B,x,y,BigInt(z));
    if (!found && singular) found=separateSingular(model,B,L,x,y,left,right);
    if (!found) throw new Error('标签与续读结果不一致。');
  }
  return {format:FORMAT,id,base:model.base,L,B:String(B),x:String(x),y:String(y),
    equal,reason,explanation:explain(reason,left,right,period),left,right,witness:found,period};
}

// A second evaluator for replay. Work directly from the defining integer
// functions. No calls to reading, labelOf, comparePrefixes or any CRT solver.
function peel(n,p) {
  let d=1n, v=0;
  while (n%(d*p)===0n) { d*=p; v++; }
  return {d,v,u:n/d};
}
function direct(id,n) {
  const a=peel(n,2n);
  if (id==='six414') {
    const i=Number(a.u%16n);
    const r=i===1||i===15?'1':i===5||i===11?'r':i===7||i===9?'r²':'r³';
    const b=peel(n,3n).u;
    return '('+r+', '+(b*b%27n)+')';
  }
  let odd=(a.v+(id==='two'?0:peel(n,5n).v))%2;
  if (id==='decimal4' && a.u%4n===3n) odd^=1;
  if (id==='decimal8' && (a.u%8n===5n || a.u%8n===7n)) odd^=1;
  return odd?'-1':'1';
}
function replayLabel(model,L,B,x) {
  const singular=model.active.filter(p=>x%BigInt(p)**BigInt(L)===0n);
  const T=[];
  if (!singular.length) {
    for (const p of model.active) {
      const {u,d}=peel(x,BigInt(p));
      const s=model.s[p], m=BigInt(p)**BigInt(s);
      // Directly solve u*t = B/d modulo the conductor (at most 27).
      let t=0;
      while (BigInt(t)<m && (u*BigInt(t)-B/d)%m!==0n) t++;
      check(BigInt(t)<m && t%p===0,'低段余数不能核定。');
      T.push({p,s,t});
    }
  }
  return {x:String(x),singular,value:x?direct(model.id,x):null,T};
}

function snapshot(proof) {
  const json=typeof proof==='string'?proof:null;
  if (json!==null) {
    if (json.length>PREFIX_LIMITS.json) fail('凭据过长。','limit');
    try { proof=JSON.parse(json); } catch { fail('凭据不是有效的 JSON。','certificate'); }
  }
  let nodes=120, room=PREFIX_LIMITS.json;
  function copy(v,depth) {
    if (--nodes<0 || depth>6) fail('凭据结构过大。','limit');
    if (typeof v==='string') {
      if ((room-=v.length)<0) fail('凭据文字过长。','limit');
      return v;
    }
    if (v===null || typeof v==='boolean' || (Number.isSafeInteger(v) && !Object.is(v,-0))) return v;
    check(v && typeof v==='object','凭据须由普通数据组成。');
    const array=Array.isArray(v);
    const proto=Object.getPrototypeOf(v);
    check(array || proto===Object.prototype || proto===null,'凭据须为普通记录。');
    const keys=Reflect.ownKeys(v);
    if (keys.length>24) fail('凭据字段过多。','limit');
    if (array) check(v.length+1===keys.length,'数组不完整。');
    const out=array?[]:Object.create(null);
    for (let i=0;i<(array?v.length:keys.length);i++) {
      const k=array?String(i):keys[i];
      check(typeof k==='string' && k.length<=32,'凭据字段名无效。');
      const desc=Object.getOwnPropertyDescriptor(v,k);
      check(desc?.enumerable && Object.hasOwn(desc,'value'),'只接受普通数据字段。');
      out[k]=copy(desc.value,depth+1);
    }
    return out;
  }
  const out=copy(proof,0);
  if (json!==null) check(JSON.stringify(out)===json,'请传入普通对象或其 JSON.stringify 原文。');
  return out;
}
function matches(a,b) {
  if (a===b) return true;
  if (a===null || b===null || typeof a!=='object' || typeof b!=='object') return false;
  if (Array.isArray(a)!==Array.isArray(b)) return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) && matches(a[k],b[k]));
}

// An equal pair of distinct low segments must be regular. For each active p
// its local unit advances by a multiple of p, so the factor repeats after
// p^(s-1) positive suffixes (one if s=0). Test their complete common period.
export function replayPrefixes(proof,id,L,x,y) {
  const a=snapshot(proof);
  check(a && a.format===FORMAT,'凭据格式不符。');
  if (arguments.length!==1 && arguments.length!==5) fail('绑定题目须同时提供读法、层数和两份低段。');
  const data=arguments.length===5 ? input(id,L,x,y) : input(a.id,a.L,a.x,a.y);
  const {model,B}=data;
  ({L,x,y}=data);
  id=model.id;
  const left=replayLabel(model,L,B,x),right=replayLabel(model,L,B,y);
  const singular=left.singular.length+right.singular.length>0;
  let reason,period=null,checked=0,w=null;
  if (a.equal===true) {
    if (x===y) reason='identity';
    else {
      check(!singular,'独占低段不能与别的低段同读。');
      reason='same-label';
    }
    if (!singular) {
      period=id==='six414'?72:id==='decimal8'?4:id==='decimal4'?2:1;
      for (let j=1;j<=period;j++) {
        const high=B*BigInt(j);
        check(direct(id,x+high)===direct(id,y+high),'正高段 '+j+' 已把两份读数分开。');
        checked++;
      }
      check(direct(id,x)===direct(id,y),'直接停止时读数不同。');
    }
  } else {
    check(a.equal===false && a.witness && typeof a.witness.z==='string','缺少正高段。');
    const z=decimal(a.witness.z,'高段',PREFIX_LIMITS.witnessDigits);
    check(z>0n,'高段须为正数。');
    const d1=x+B*z, d2=y+B*z;
    const value1=direct(id,d1), value2=direct(id,d2);
    check(value1!==value2,'所给高段没有分开两份读数。');
    w={z:String(z),d1:String(d1),d2:String(d2),value1,value2};
    checked=1;
    reason=singular?'singular':left.value!==right.value?'value':'residue';
  }
  const expected={format:FORMAT,id,base:model.base,L,B:String(B),x:String(x),y:String(y),
    equal:a.equal,reason,explanation:explain(reason,left,right,period),left,right,witness:w,period};
  check(matches(a,expected),'读法、低段、标签或高段复算结果与凭据不符。');
  return {ok:true,equal:a.equal,checked,period,method:period?'period':a.equal?'identity':'witness'};
}
