// Input language and resource accounting, shared without a proof constructor.
import {parse} from './syntax.mjs';

export const names = Object.freeze(['top','source','target','lastSource','lastTarget']);
export const formats = Object.freeze({
  denied:'shirlean/lazy-axis-obstruction-path/1', local:'shirlean/lazy-axis-head/1', rule:'shirlean/lazy-axis-induction/1',
  path:'shirlean/lazy-axis-address/1', negative:'shirlean/lazy-axis-obstruction/1'
});
export function axisSource(m) {
  if (!Number.isSafeInteger(m) || m<0 || Object.is(m,-0)) return '';
  return 'let e = cell()\nassume identity(e) == e\n'+
    (m ? 'assume compose(e, e, axis='+m+') == e\n' : '');
}
const failure=new WeakMap();
export function stop(status,code,message) {
  const error = new Error(message);
  failure.set(error,{ok:false,status,issue:{code,message}});
  throw error;
}
export function need(p,message='证书或输入字段不符合约定') {
  if (!p) stop('invalid','lazy.invalid',message);
}
export function bound(p,message='展开超过工作量上限') {
  if (!p) stop('limit','lazy.limit',message);
}
export function uint(n,min=0) {
  need(Number.isSafeInteger(n) && n>=min && !Object.is(n,-0),'整数或下标超出定义范围');
  return n;
}
export function list(a,n) {
  need(Array.isArray(a) && (n===undefined || a.length===n),'列表长度或槽数错误');
  return a;
}
export function fields(a,keys) {
  need(a!==null && typeof a==='object' && !Array.isArray(a) &&
    Object.keys(a).length===keys.length && keys.every(k=>Object.hasOwn(a,k)),'字段缺失或有额外字段');
  return a;
}
export function equal(a,b) {
  if (a===b) return true;
  if (!a || !b || typeof a!=='object' || typeof b!=='object' || Array.isArray(a)!==Array.isArray(b)) return false;
  const ks=Object.keys(a);
  return ks.length===Object.keys(b).length && ks.every(k=>Object.hasOwn(b,k) && equal(a[k],b[k]));
}

// Only ordinary, dense JSON data. Never let getters, toJSON or inherited keys
// alter a binding. Count expanded size even if callers share identical records.
function copyData(value,meter,depth=0) {
  bound(depth<=32 && --meter.nodes>=0,'输入嵌套过深或记录过大');
  if (typeof value==='number') return uint(value);
  if (typeof value==='boolean') return value;
  if (typeof value==='string') {
    bound((meter.chars-=value.length)>=0,'文本超过长度限制');
    return value;
  }
  need(value!==null && typeof value==='object','只接受纯 JSON 记录');
  const array=Array.isArray(value);
  const proto=Object.getPrototypeOf(value);
  need(array ? proto===Array.prototype : proto===Object.prototype || proto===null,'只接受普通列表和记录');
  if (array) bound(value.length<=meter.nodes,'列表超限');
  const keys=Reflect.ownKeys(value);
  bound(keys.length<=meter.nodes+1,'字段总数超限');
  if (array) need(keys.length===value.length+1,'稀疏列表或额外字段');
  const out=array ? [] : {};
  for (const key of keys) {
    if (array && key==='length') continue;
    need(typeof key==='string' && key.length<64 && key!=='__proto__' && key!=='constructor','非法字段名');
    if (array) need(key===String(out.length),'列表下标有空缺');
    const desc=Object.getOwnPropertyDescriptor(value,key);
    need(desc?.enumerable && Object.hasOwn(desc,'value'),'拒绝存取器或隐藏字段');
    out[key]=copyData(desc.value,meter,depth+1);
  }
  return out;
}
export function run(options,inputs,callback) {
  try {
    const cfg=copyData(options,{nodes:10,chars:64});
    need(typeof cfg==='object' && !Array.isArray(cfg));
    const defaults={maxAxis:128,maxDepth:96,maxWork:8000000};
    const hard={maxAxis:256,maxDepth:192,maxWork:20000000};
    for (const key of Object.keys(cfg)) {
      need(Object.hasOwn(defaults,key),'未知的资源选项');
      bound(uint(cfg[key])<=hard[key],'选项超过硬上限');
      defaults[key]=cfg[key];
    }
    let left=defaults.maxWork;
    const budget={...defaults,spend(n=1) { bound((left-=n)>=0); },
      axis(k) { bound(Number.isSafeInteger(k) && k<=defaults.maxAxis,'轴数超出本次展开上限'); },
      size(n) { bound(n<=120000,'有限证明中的项数超限'); }};
    budget.spend();
    const meter={nodes:1000000,chars:2000000};
    const args=inputs.map(x=>copyData(x,meter));
    budget.spend(1000000-meter.nodes);
    return callback(budget,...args);
  } catch (e) {
    if (failure.has(e)) return failure.get(e);
    return {ok:false,status:'invalid',issue:{code:'lazy.invalid',message:'输入不是受支持的有限声明或证书'}};
  }
}
export function accepted(certificate,extra={}) {
  return {ok:true,status:'proved',certificate,...extra};
}
export function presentation(q,budget,local) {
  fields(q,local ? ['source','m','r','k'] : ['source','m','rule']);
  need(typeof q.source==='string');
  bound(q.source.length<=32768,'呈示过长');
  budget.axis(uint(q.m));
  let rows;
  try {rows=Array.from(parse(q.source));}
  catch (e) {
    bound(e?.code!=='limit','原呈示超过解析器的资源上限');
    need(false,'输入不是受支持的有限声明');
  }
  const e=x=>x?.kind==='name' && x.name==='e';
  const law=(a,b)=>e(b) ? a : e(a) ? b : undefined;
  const statement=rows[1];
  const id=law(statement?.a,statement?.b);
  need(rows[0]?.kind==='cell' && equal(rows[0].names,['e']) &&
    statement?.kind==='assume' && id?.kind==='I' && id.count===1 && e(id.arg),
    '必须先声明 e 及 identity(e) == e');
  let highest=0;
  for (let i=2;i<rows.length;i++) {
    const s=rows[i], t=law(s.a,s.b);
    need(s.kind==='assume' && t?.kind==='M' && e(t.y) && e(t.x) &&
      Number.isSafeInteger(t.k) && t.k>0,'呈示只允许 e 的正轴自复合等式');
    highest=Math.max(highest,t.k);
  }
  need(q.m===highest,'m 必须等于已声明自复合的最高轴号，空表取零');
  if (local) {budget.axis(uint(q.r));budget.axis(uint(q.k,1));}
  else validateRule(q.rule,budget);
}
function pair(a,min=0,last=0) {
  list(a,2);uint(a[0],min);uint(a[1],last);
  bound(a[0]<=1000000 && a[1]<=1000000,'线性参数过大');
}
function validateRule(rule,budget) {
  fields(rule,['clock','states']);
  pair(rule.clock,1);
  const states=list(rule.states);
  need(states.length>0,'谱必须有根状态');
  bound(states.length<=128,'状态数超限');
  const seen=new Set([0]), edges=[];
  for (const state of states) {
    fields(state,['cap','same','sides']);
    pair(state.cap);
    need(typeof state.same==='boolean');
    list(state.sides);
    need(state.sides.length>=1 && state.sides.length<=2,'必须指定一侧或两侧');
    const children=new Set();
    let previous='';
    for (const side of state.sides) {
      fields(side,['dir','k','next']);
      need((side.dir==='L'||side.dir==='R') && previous<side.dir,'两侧不可重复，双侧按 L、R 排列');
      previous=side.dir;
      const fixed=typeof side.k==='number';
      if (fixed) {
        budget.axis(uint(side.k,1));
        list(side.next,2*side.k-1);
      } else {
        pair(side.k,1,1);
        fields(side.next,names);
      }
      for (const target of Object.values(side.next)) {
        need(uint(target)<states.length,'后继编号不存在');
        children.add(target);
      }
    }
    edges.push(children);
  }
  for (const i of seen) for (const j of edges[i]) seen.add(j);
  need(seen.size===states.length,'存在未被规则引用的状态');
}
export function at(pair,n) {
  const x=pair[0]*n+pair[1];
  bound(Number.isSafeInteger(x),'时钟或线性参数超出安全整数范围');
  return x;
}
export function addressData(address,budget) {
  list(address);
  bound(address.length<=budget.maxDepth,'地址长度超限');
  for (const step of address) {
    fields(step,['dir','slot']);
    need(step.dir==='L' || step.dir==='R','地址侧号应为 L 或 R');
    uint(step.slot);
  }
}
