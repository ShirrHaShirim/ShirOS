// B.6. Compile a finite parameter presentation into ordinary ShirLean judgments.
// The local judgments never contain a call to a rule. Only after all head
// judgments do we append the instantiations for the independent positions.
import {Issue, LIMITS, limit} from './core.mjs';
import {parse} from './syntax.mjs';
import {unary, product, equation, call} from './notation.mjs';

export const CORULE_FORMAT = 'shirlean-corule/1';
export const CORULE_LIMITS = Object.freeze({
  rules:64, laws:32, params:64, assumptions:128, states:64,
  address:256, terms:4096, axis:LIMITS.cylinder, program:262144,
  work:LIMITS.work, bytes:LIMITS.fileBytes
});
const L = CORULE_LIMITS;

export function demand(valid, message, code='corule') {
  if (!valid) throw new Issue(code,message);
}
export function shape(row, keys, where) {
  demand(row && typeof row==='object' && !Array.isArray(row) &&
    Object.keys(row).length===keys.length && keys.every(k=>Object.hasOwn(row,k)),
    where+' 的字段应为 '+keys.join('、'));
}
export function list(xs,max,where,min=0) {
  demand(Array.isArray(xs) && xs.length>=min,where+' 须给出至少 '+min+' 项的数组');
  if(xs.length>max)limit(where+' 的项数超过 '+max);
  return xs;
}
function key(s) {
  demand(typeof s==='string' && /^[\p{L}_][\p{L}\p{Mn}\p{Nd}_'′₀-₉]*$/u.test(s),'声明中有不合法的名字');
  if (s.length>96) limit('名字过长');
  return s;
}
export function idx(i,n,where) {
  demand(Number.isSafeInteger(i) && i>=0 && i<n,where+' 的下标越界');
  return i;
}

// A detached copy protects all stages against non-JSON inputs. Reject holes,
// getters, inherited declarations and implicit JSON coercions before any use.
export function copyJSON(input, max=L.bytes) {
  let left=max, objects=0;
  const spend=n=>{ if ((left-=n)<0) limit('共归纳输入或证书过大'); };
  const encoder=new TextEncoder();
  function textLen(s) {
    spend(s.length);
    spend(encoder.encode(JSON.stringify(s)).length-s.length);
  }
  function visit(x,depth) {
    if(depth>48 || ++objects>650000)limit('共归纳数据层数或记录数超过上限');
    if(x===null){spend(4);return null;}
    if(typeof x==='string'){textLen(x);return x;}
    if(typeof x==='boolean'){spend(x?4:5);return x;}
    if(typeof x==='number'){
      demand(Number.isSafeInteger(x) && !Object.is(x,-0),'数字应为 JSON 安全整数');
      spend(String(x).length);
      return x;
    }
    demand(x && typeof x==='object','须使用纯 JSON 数据');
    const array=Array.isArray(x);
    const proto=Object.getPrototypeOf(x);
    demand(array ? proto===Array.prototype : (proto===Object.prototype || proto===null),'不支持带方法或自定义原型的数据');
    if(array && x.length>250000)limit('数组过长');
    const keys=Reflect.ownKeys(x);
    if(keys.length>250001)limit('记录过长');
    spend(2);
    const out=array?[]:{};
    if(array) demand(keys.length===x.length+1,'数组含缺项或多余字段');
    for(let i=0;i<(array?x.length:keys.length);i++){
      const name=array?String(i):keys[i];
      const desc=Object.getOwnPropertyDescriptor(x,name);
      demand(typeof name==='string' && desc && desc.enumerable && Object.hasOwn(desc,'value'),'数据只接受完整的 JSON 字段');
      if(i)spend(1);
      if(!array){textLen(name);spend(1);}
      const value=visit(desc.value,depth+1);
      if(array)out.push(value);
      else Object.defineProperty(out,name,{value,enumerable:true,writable:true,configurable:true});
    }
    return out;
  }
  return visit(input,0);
}
export function sameJSON(x,y) {
  if(x===y)return true;
  if(x===null || y===null || typeof x!=='object'|| typeof y!=='object'||Array.isArray(x)!==Array.isArray(y))return false;
  const keys=Object.keys(x);
  return keys.length===Object.keys(y).length && keys.every(k=>Object.hasOwn(y,k)&&sameJSON(x[k],y[k]));
}
export function safety(operation) {
  try {return operation();}
  catch(e) {
    let code=e instanceof Issue?e.code:'corule';
    if(e instanceof RangeError)code='limit';
    const status=['limit','unsupported','unknown'].includes(code)?code:'invalid';
    const issue={code,message:e instanceof Issue?e.message:
      status==='limit'?'共归纳计算超出资源上限，未作数学判定。':'共归纳规则或证书不是可读的 JSON 数据'};
    if(e instanceof Issue && e.line!=null)issue.line=e.line;
    if(e instanceof Issue && e.column!=null)issue.column=e.column;
    return {ok:false,status,issue};
  }
}
export function budget(options) {
  const o=copyJSON(options,1024);
  shape(o,o && Object.hasOwn(o,'work')?['work']:[],'选项');
  let work=o.work===undefined?L.work:o.work;
  demand(Number.isSafeInteger(work)&&work>0&&work<=L.work,'work 应为 1 至 '+L.work+' 的整数');
  return (cost=1)=>{if((work-=cost)<0)limit('共归纳规则超过工作量上限');};
}

function atom(text, eq=false) {
  demand(typeof text==='string' && text.trim() && !/[\r\n\u2028\u2029;#]|--|\/\//u.test(text),'一条参数项或等式须独占一行，不得附带其他命令和注释');
  if(text.length>LIMITS.width)limit('共归纳规则的单项过长');
  const entries=[...parse((eq?'assume ':'check ')+text)];
  demand(entries.length===1 && entries[0].kind===(eq?'assume':'check'),'此处只允许一个旧语言的项或等式');
  return eq?[entries[0].a,entries[0].b]:entries[0].a;
}
function checked(t) {
  if(t.length>LIMITS.width)limit('代入后的箭胞项过长');
  return t;
}
// Simultaneous substitution. Only the variables of the parsed source tree
// are visited. An actual argument is already in its caller's scope.
export function render(t,env,spend) {
  spend();
  if(t.kind==='name'){
    if(!env)return t.name;
    demand(env.has(t.name),'参数表未声明「'+t.name+'」');
    return env.get(t.name);
  }
  if(t.kind==='M')return checked(product(render(t.y,env,spend),t.k,render(t.x,env,spend)));
  demand(['s','t','I'].includes(t.kind),'规则中的箭胞项只允许名称、取面、提升及复合','unsupported');
  return checked(unary(t.kind,render(t.arg,env,spend),t.count));
}
function renderEq([a,b],env,spend){return equation(render(a,env,spend),render(b,env,spend));}
function frame(params) {
  list(params,L.params,'参数表',1).forEach(key);
  const env=new Map(params.map(x=>[x,x]));
  demand(env.size===params.length,'参数表中出现重名');
  return env;
}
export function bind(target,args,where) {
  demand(args.length===target.params.length,where+' 须给出 '+target.params.length+' 个实际参数');
  return new Map(target.params.map((x,j)=>[x,args[j]]));
}
function spectrum(rows) {
  list(rows,L.states,'逆谱',1);
  for(const q of rows) {
    shape(q,['same','sides'],'谱状态');
    list(q.sides,2,'谱状态的侧',1);
    demand(typeof q.same==='boolean' && (!q.same||q.sides.length===2),'共用候选须有两侧');
    const seen=new Set();
    for(const side of q.sides) {
      shape(side,['dir','k','next'],'逆谱的一侧');
      const {dir,k,next}=side;
      demand(['L','R'].includes(dir)&&!seen.has(dir),'侧方向无效或重复');
      seen.add(dir);
      demand(Number.isSafeInteger(k)&&k>0,'轴号须为正整数');
      if(k>L.axis)limit('每侧至多支持第 '+L.axis+' 轴');
      demand(Array.isArray(next)&&next.length===2*k-1,'逆谱应记录全部独立位置');
      next.forEach(j=>idx(j,rows.length,'下一谱状态'));
    }
  }
}
function checkPresentation(source,spend) {
  demand(typeof source==='string','根呈示须为 ShirLean 原文');
  if(source.length>LIMITS.source)limit('根呈示过长');
  let declared=false;
  for(const stmt of parse(source)){
    const {kind}=stmt;
    demand(['cell','arrow','bridge','let','assume'].includes(kind),'根呈示只接受原始名字、箭、别名与等式','unsupported');
    if(['cell','arrow','bridge'].includes(kind))declared=true;
    for(const t of [stmt.a,stmt.b,stmt.s,stmt.t])if(t)render(t,null,spend);
  }
  demand(declared,'根呈示至少需要一个名字');
}
function argumentsOf(args) {return list(args,L.params,'实参列').map(v=>atom(v));}
function readCall(c){
  shape(c,['rule','args'],'调用');
  return {rule:key(c.rule),args:argumentsOf(c.args)};
}
function readSide(s,row) {
  shape(s,['candidate','slots'],'头部的一侧');
  demand(Array.isArray(s.slots) && s.slots.length===row.next.length,'头部没有逐一列出全部 '+row.next.length+' 个独立位置');
  return {candidate:atom(s.candidate), slots:s.slots.map(el=>{
    shape(el,['term','call'],'协调位置');
    return {term:atom(el.term),call:readCall(el.call)};
  })};
}
function table(xs,limit,name,read) {
  const map=new Map();
  for(const x of list(xs,limit,name)){
    const row=read(x);
    key(row.name);
    demand(!map.has(row.name),name+' 内不得重名「'+row.name+'」');
    map.set(row.name,row);
  }
  return map;
}

export function compile(question,spend) {
  const q=copyJSON(question,L.program);
  shape(q,['source','root','spectrum','laws','rules','entry'],'共归纳问题');
  spend(typeof q.source === 'string' ? 1 + q.source.length : 1);
  checkPresentation(q.source,spend);
  const root=atom(q.root);
  spectrum(q.spectrum);
  const laws=table(q.laws,L.laws,'全称条件',l=>{
    shape(l,['name','params','equation'],'全称等式');
    return {name:l.name,params:l.params,env:frame(l.params),claim:atom(l.equation,true)};
  });
  const rules=table(q.rules,L.rules,'规则表',r=>{
    shape(r,['name','state','params','requires','uses','main','sides'],'规则');
    const state=idx(r.state,q.spectrum.length,'规则状态');
    const spec=q.spectrum[state];
    demand(Array.isArray(r.sides)&&r.sides.length===spec.sides.length,'须按谱逐侧给出头部');
    return {name:r.name,state,params:r.params,env:frame(r.params),main:atom(r.main),
      requires:list(r.requires,L.assumptions,'参数前提').map(t=>atom(t,true)),
      uses:list(r.uses,L.assumptions,'条件实例').map(u=>{
        shape(u,['law','args'],'条件实例');
        return {law:key(u.law),args:argumentsOf(u.args)};
      }),
      sides:r.sides.map((s,i)=>readSide(s,spec.sides[i]))};
  });
  const entry=readCall(q.entry);
  const pieces=[];
  let size=0;
  function section(label,initial=''){
    let text=initial;
    return {
      line(value){
        spend(value.length+1);
        if(text.length+value.length+1>LIMITS.source)limit(label+' 的局部证明过长');
        text+='\n'+value;
      },
      finish(){
        const source=initial?text:text.slice(1);
        size+=source.length;
        if(size>L.program)limit('局部证明总长度超过上限');
        pieces.push({label,source});
      }};
  }
  function declare(p,params){
    for(const a of params)p.line('let '+a+' = cell()');
  }
  function actual(p,c,env){
    return c.args.map(t=>{
      const text=render(t,env,spend);
      p.line('prove formed('+text+')');
      return text;
    });
  }
  // Laws are hypotheses in the *question*. The certificate may not add any.
  // Both sides must form for arbitrary fresh arguments, even before use.
  for(const law of laws.values()){
    const p=section('全称条件 '+law.name+' 的形成');
    declare(p,law.params);
    for(const t of law.claim)p.line('prove formed('+render(t,law.env,spend)+')');
    p.finish();
  }
  const used=new Set();
  function apply(p,c,env,state,term) {
    const target=rules.get(c.rule);
    demand(target,'未定义的规则「'+c.rule+'」');
    demand(target.state===state,'调用 '+c.rule+' 的谱状态不符，预期状态 '+state);
    const sub=bind(target,actual(p,c,env),'调用 '+c.rule);
    for(const req of target.requires)p.line('prove '+renderEq(req,sub,spend));
    p.line('prove '+equation(render(target.main,sub,spend),term));
  }
  for(const r of rules.values()){
    const p=section('规则 '+r.name);
    declare(p,r.params);
    for(const req of r.requires)p.line('assume '+renderEq(req,r.env,spend));
    for(const inst of r.uses){
      const law=laws.get(inst.law);
      demand(law,'未列出的全称等式「'+inst.law+'」');
      used.add(law.name);
      const binding=bind(law,actual(p,inst,r.env),'全称等式 '+law.name);
      p.line('assume '+renderEq(law.claim,binding,spend));
    }
    const main=render(r.main,r.env,spend);
    p.line('prove formed('+main+')');
    const spec=q.spectrum[r.state];
    const pending=[];
    let shared;
    for(const [i,s] of r.sides.entries()){
      const {dir,k,next}=spec.sides[i];
      const candidate=render(s.candidate,r.env,spend);
      if(spec.same && i)demand(candidate===shared,'规则 '+r.name+' 的两侧没有引用同一候选项');
      shared=candidate;
      const slots=s.slots.map((el,j)=>{
        const term=render(el.term,r.env,spend);
        pending.push({call:el.call,state:next[j],term});
        return term;
      });
      p.line('prove '+call('reverse',candidate,main,'axis='+k));
      const left=dir==='L';
      const u=left?product(candidate,k,main):product(main,k,candidate);
      const v=unary('I',unary(left?'s':'t',main,k),k);
      p.line(call('cylinder',u,v,'['+slots.join(', ')+']','axis='+k));
    }
    // No recursive judgment enters the context: these are ordinary goals.
    for(const edge of pending)apply(p,edge.call,r.env,edge.state,edge.term);
    p.finish();
  }
  demand(used.size===laws.size,'记录中含有未使用的全称条件');
  const p=section('根代换',q.source);
  const rootTerm=render(root,null,spend);
  apply(p,entry,null,0,rootTerm);
  p.finish();

  const todo=[entry.rule], seen=new Set(todo);
  for(const name of todo)for(const s of rules.get(name).sides)for(const el of s.slots){
    if(!seen.has(el.call.rule)){seen.add(el.call.rule);todo.push(el.call.rule);}
  }
  demand(seen.size===rules.size,'规则表含有根不可达的记录');
  return {q,pieces,rules,entry,rootTerm};
}

