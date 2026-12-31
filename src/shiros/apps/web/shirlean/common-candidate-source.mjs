// Surface syntax only. Ground declarations and ordinary nodes use the native grammar.
import {Issue,limit,LIMITS} from './core.mjs';
import {parse} from './syntax.mjs';
import {product,unary} from './notation.mjs';
import {readLazyWitnesses} from './lazy-common-source.mjs';

const identifier=/^[\p{L}_][\p{L}\p{Mn}\p{Nd}_'′₀-₉]*$/u;
const note=/#|--|\/\//u;
function need(value,msg,at) { if (!value) throw new Issue('syntax',msg,at); }
function name(s,at) {
  need(identifier.test(s),'这里需要一个名字',at);
  if(s.length>96) limit('名字过长',at);
  return s;
}
export function isCommonCandidateSource(source) {
  if(typeof source!=='string')return false;
  for(const row of source.slice(0,LIMITS.source).split(/\r\n?|\n/u)) {
    const s=row.split(note,1)[0].trim();
    if(s)return /^commonCandidate(?:\s|$)/u.test(s);
  }
  return false;
}
function header(text,at) {
  const match=/^commonCandidate\s+(?:(graded)\s+)?(?:(lazy)\s+)?(common|keepLeft|keepRight|transport|compare)\s*\(([^()]*)\)\s+(cut|heads|mains)\s+(.+)$/u.exec(text);
  need(match,'请写 commonCandidate 操作名(x, y, z, 左树, 右树) 及 cut 深度、heads 或 mains 地址列表',at);
  const [,marker,mode,operation,args,kind,value]=match,graded=marker==='graded',lazy=mode==='lazy';
  const params=args.split(',').map(s=>name(s.trim(),at));
  need(params.length===5,'操作需要三个项名和两份见证的标题',at);
  need(params[3]!==params[4],'两份见证需要不同的标题',at);
  const special=operation==='compare' || operation==='transport';
  const keys=special?['x','y','u','base',operation==='compare'?'other':'S']:['x','y','z','L','R'];
  const refs=Object.fromEntries(keys.map((k,i)=>[k,params[i]]));
  let query,addresses,depth,tail;
  if (kind==='cut') {
    need(/^(0|[1-9][0-9]*)$/.test(value),'cut 后需要非负整数深度',at);
    depth=Number(value);
    if(depth>8)limit('完整列出截断时，深度最多为 8',at);
    addresses=[''];
    for(let i=0;i<2**depth-1;i++)addresses.push(addresses[i]+'L',addresses[i]+'R');
    query={kind,depth};
    tail='cut '+depth;
  } else {
    need(value.startsWith('[')&&value.endsWith(']'),'地址列表须用方括号括起',at);
    addresses=value.slice(1,-1).split(',').map(s=>{
      const p=s.trim();
      need(p==='root'||/^[LR]+$/.test(p),'请用 root 表示根，其他地址只写 L、R',at);
      if(p.length>128)limit('地址长度超过 128',at);
      return p==='root'?'':p;
    });
    if(addresses.length>512)limit('一次最多指定 512 个地址',at);
    const max=Math.max(...addresses.map(p=>p.length));
    need(kind==='heads'||addresses.every(p=>p.length===max),'mains 每次只读取同一层的主胞',at);
    depth=max+Number(kind==='heads');
    query={kind,paths:addresses};
    tail=kind+' ['+addresses.map(p=>p||'root').join(', ')+']';
  }
  const n=depth-Number(operation!=='compare');
  return {operation,refs,query,depth,n,addresses,keys,params,...(graded?{graded:true}:{}),
    ...(lazy?{lazy:true}:{}),
    text:'commonCandidate '+(graded?'graded ':'')+(lazy?'lazy ':'')+operation+'('+params.join(', ')+') '+tail};
}

export function commonTerm(t) {
  if(t.kind==='name')return t.name;
  if(t.kind==='M')return product(commonTerm(t.y),t.k,commonTerm(t.x));
  if(['s','t','I'].includes(t.kind))return unary(t.kind,commonTerm(t.arg),t.count);
  throw new Issue('syntax','只接受已声明的名字、取面、提升和复合',t.at);
}
function groundRow(text,graded,at) {
  let dim;
  // Only the literal cell declaration has an explicit grade. Parse its
  // native form afterwards, including the distinction between cell/cells.
  if(graded) {
    const match=/^(let\s+[^\s=()][^=()]*=\s*cells?\s*\()([^()]*)\)\s*;?$/u.exec(text);
    if(match) {
      const digits=match[2].trim();
      need(/^(0|[1-9][0-9]*)$/u.test(digits),'请在 cell 或 cells 的括号中写出非负整数层号',at);
      dim=Number(digits);
      if(!Number.isSafeInteger(dim))limit('声明的层号超过安全整数范围',at);
      text=match[1]+')';
    }
  }
  const [s]=Array.from(parse(text));
  need(s,'此行需要一条基本声明',at);
  if(graded && s.kind==='cell') {
    need(dim!==undefined,'分层名字请写成 let a = cell(d) 或 let a, b = cells(d)',at);
    s.dim=dim;
  }
  return s;
}
function groundText(s) {
  switch (s.kind) {
    case 'cell':return 'let '+s.names.join(', ')+' = '+(s.names.length===1?'cell(':'cells(')+(s.dim??'')+')';
    case 'bridge':case 'arrow':return 'let '+s.name+' = '+s.kind+'('+commonTerm(s.s)+', '+commonTerm(s.t)+')';
    case 'let':return 'let '+s.name+' = '+commonTerm(s.a);
    case 'assume':return 'assume '+commonTerm(s.a)+' == '+commonTerm(s.b);
    default:throw new Issue('syntax','见证之前只接受 cell、arrow、bridge、let 和 assume',s);
  }
}
function state(text,at) {
  const leaf=/^[^\s=]+\s*=\s*(leaf|reverse)\s*\(/u.exec(text);
  if(leaf) {
    const [s]=parse('let '+text);
    const a=s.a;
    need(s.kind==='let' && a.kind==='call' && a.name===leaf[1] && !a.named &&
      a.args.length===(leaf[1]==='leaf'?1:2),'leaf 只写主胞，reverse 写主胞及其反向胞',at);
    return {name:s.name,main:a.args[0],candidate:a.args[1]??null,left:null,right:null};
  }
  const [,s]=parse('tree W {\n'+text+'\n}');
  need(s?.kind==='state' && s.same && s.sides.every(v=>v.k===1),
    '标准弱逆头部需要同一候选、左右两侧和第一轴。末端可写 leaf 或 reverse',at);
  const next=key=>s.sides.find(v=>v.side===key).targets[0];
  return {name:s.name,main:s.x,candidate:s.sides[0].y,left:next('L'),right:next('R')};
}
function stateText(v) {
  const a=commonTerm(v.main),b=v.candidate && commonTerm(v.candidate);
  const inner=v.left?'node('+a+', same='+b+', left=['+v.left+'], right=['+v.right+'])':
    b?'reverse('+a+', '+b+')':'leaf('+a+')';
  return '    '+v.name+' = '+inner;
}
// Tree-local parameters are simultaneous ground instantiations. They
// introduce neither names nor assumptions into the presentation.
function parameters(text,ground,at) {
  if(!text)return [];
  const [s]=Array.from(parse('let slots = bindWitness'+text));
  const a=s.a;
  need(a?.kind==='call' && a.named && a.args.length,'请逐项写出见证参数及对应的实项',at);
  const taken=new Set(ground.flatMap(s=>s.names??(s.name?[s.name]:[])));
  for(const [key,value] of a.args) {
    need(!taken.has(key),'参数「'+key+'」与呈示或本树已有的名字重复',at);
    taken.add(key);
    commonTerm(value);
  }
  return a.args;
}
function instantiate(tree) {
  if(!tree.params.length)return;
  const frame=new Map(tree.params.map(([key,value])=>[key,{value,size:commonTerm(value).length}]));
  let left=LIMITS.source;
  function replace(t) {
    if(t.kind==='name') {
      const arg=frame.get(t.name);
      if(!arg)return t;
      if((left-=arg.size)<0)limit('实参展开后的见证过长',tree);
      return arg.value;
    }
    if(t.kind==='M')return {...t,y:replace(t.y),x:replace(t.x)};
    return {...t,arg:replace(t.arg)};
  }
  for(const node of tree.nodes) {
    node.main=replace(node.main);
    if(node.candidate)node.candidate=replace(node.candidate);
  }
}
function close(tree,at) {
  if(!tree.nodes.length)throw new Issue('insufficient','见证「'+tree.name+'」缺少根主胞',at);
  const ids=new Map(tree.nodes.map((v,i)=>[v.name,i]));
  const seen=new Set(),todo=[0];
  while(todo.length) {
    const i=todo.pop();
    if(seen.has(i))continue;
    seen.add(i);
    const v=tree.nodes[i];
    if (v.left!==null) for(const key of ['left','right']) {
      need(ids.has(v[key]),'当前见证没有状态「'+v[key]+'」',v);
      v[key]=ids.get(v[key]);
      todo.push(v[key]);
    }
  }
  const extra=tree.nodes.find((_,i)=>!seen.has(i));
  need(!extra,'见证只保留从第一行根状态可达的状态',extra);
  tree.closed=tree.nodes.every(v=>v.left!==null);
  instantiate(tree);
  tree.end=at;
}

function read(source) {
  need(typeof source==='string','源码必须是文本',{line:1,column:1});
  if(source.length>LIMITS.source)limit('源码过长',{line:1,column:1});
  const physical=source.split(/\r\n?|\n/u);
  if(physical.length>LIMITS.lines)limit('源码行数超过上限',{line:1,column:1});
  const out=[],ground=[],trees=[],rows=[];
  let head,active,producers,pending='',start=0,balance=0,notes=[],tokens=0;
  for (const [i,raw] of physical.entries()) {
    const firstComment=raw.search(note);
    const code=(firstComment<0?raw:raw.slice(0,firstComment)).trim();
    const comment=firstComment<0?'':raw.slice(firstComment).trimEnd();
    if(!pending && !code) {out.push((active&&comment?'    ':'')+comment);continue;}
    if(!pending && head?.lazy && /^(?:witness|producer)\b/u.test(code)) {
      producers=readLazyWitnesses(physical,i,head,ground,trees,rows,out,tokens);
      break;
    }
    if(!pending)start=i;
    if(comment)notes.push(comment);
    pending+=(pending?' ':'')+code;
    const at={line:start+1,column:physical[start].search(/\S/u)+1,last:i+1};
    tokens+=(code.match(/[\p{L}\p{Mn}\p{Nd}_'′]+|==|:=|->|[^\s]/gu)??[]).length;
    if(tokens>LIMITS.tokens)limit('符号数量超过上限',at);
    for(const ch of code) {
      if(ch==='('||ch==='[')balance++;
      if(ch===')'||ch===']')balance--;
      need(balance>=0,'括号不匹配',at);
      if(balance>LIMITS.depth)limit('括号嵌套过深',at);
    }
    if(balance)continue;
    const text=pending.trim(),loc={...at,raw:physical.slice(start,i+1).join('\n')};
    let canonical,kind;
    try {
      if(!head) {
        head={...header(text,at),...loc};
        canonical=head.text;kind='header';
      } else if(active) {
        if(text==='}') {
          close(active,loc);
          active=null;canonical='}';kind='end';
        } else {
          if(active.nodes.length>=LIMITS.states)limit('每份见证最多有 '+LIMITS.states+' 个状态',at);
          const node={...state(text,at),...loc};
          need(!active.nodes.some(v=>v.name===node.name),'本见证已经声明状态「'+node.name+'」',at);
          active.nodes.push(node);canonical=stateText(node);kind='state';
        }
      } else if(/^tree\s/u.test(text)) {
        need(!head.lazy,'lazy 需要两份完整的 witness，不能在此处用有限截断代替',at);
        const m=/^tree\s+([^\s({]+)\s*(\(.*\))?\s*\{$/u.exec(text);
        need(m && trees.length<2,'请按首行的顺序给出两份 tree 见证',at);
        const expected=head.params[3+trees.length];
        need(m[1]===expected,'此处需要 tree '+expected+' {',at);
        const params=parameters(m[2],ground,at);
        active={name:m[1],nodes:[],params,...loc};trees.push(active);
        const bindings=params.length?'('+params.map(([k,v])=>k+'='+commonTerm(v)).join(', ')+')':'';
        canonical='tree '+m[1]+bindings+' {';kind='tree';
      } else {
        need(!trees.length,'两份见证之间或之后不能添加声明',at);
        const s=groundRow(text,head.graded,at);
        canonical=groundText(s);kind=s.kind;
        ground.push({...s,...loc,text:canonical});
      }
    } catch(e) {
      if(e instanceof Issue) {
        if(e.line===undefined || e.line<=2) {
          e.line=at.line;e.column=at.column;
        }
      }
      throw e;
    }
    rows.push({kind,...loc,text:canonical});
    out.push(canonical+(notes.length?'  '+notes.join(' '):''));
    pending='';notes=[];
  }
  const end={line:physical.length,column:physical.at(-1).length+1};
  need(!balance,'括号未闭合',{line:start+1,column:1});
  need(head && isCommonCandidateSource(source),'缺少 commonCandidate 首行',end);
  need(!active,'见证块尚未结束，请补写 }',end);
  if(trees.length!==2)throw new Issue('insufficient','还需给出见证「'+head.params[3+trees.length]+'」',end);
  const {operation,query,refs,n,addresses,depth,line,raw}=head;
  return {data:{kind:'common-candidate',operation,query,refs,n,addresses,depth,first:line,line,raw,
    ...(head.graded?{graded:true}:{}),...(head.lazy?{lazy:true,producers}:{}),
    header:head,source,trees,ground,rows},out};
}

export function parseCommonCandidateSource(source) {return read(source).data;}
export function formatCommonCandidateSource(source) {
  const text=read(source).out.join('\n');
  if(text.length>LIMITS.source)limit('格式化后源码过长',{line:1,column:1});
  return text;
}
