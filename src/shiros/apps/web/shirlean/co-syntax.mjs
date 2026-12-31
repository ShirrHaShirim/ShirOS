// Surface forms for guarded rules. The ordinary prefix is still read by the
// original kernel. No JavaScript evaluation, textual substitution or import.
import {Issue,limit,LIMITS} from './core.mjs';
const directives=new Set(['searchTree','coinduct','readTree','readPrefixes','extract123',
  'transformTree','decideReading','axisHead','forceAxes','chooseHeights','liftSquare']);
const id=/^[\p{L}_][\p{L}\p{Mn}\p{Nd}_'′₀-₉]*$/u;
const clean=line=>line.replace(/(?:\/\/|--|#).*$/u,'').trim();
function entry(s) {
  if(/^(?:spectrum|law|corule)\s+[\p{L}_]/u.test(s))return true;
  return directives.has(s.match(/^(\w+)\s*\(/u)?.[1]);
}
// Ordinary function names remain available inside continued expressions.
// A bad bracket belongs to the original parser, which reports its location.
function entryLine(lines) {
  const stack=[];
  for(const [i,raw] of lines.entries()) {
    const text=clean(raw);
    if(!stack.length && entry(text))return i;
    for(const c of text) {
      if(c==='(' || c==='[')stack.push(c==='('?')':']');
      else if((c===')' || c===']') && stack.pop()!==c)return -1;
    }
  }
  return -1;
}
export function isCoSource(s) {
  return typeof s==='string' && s.length<=LIMITS.source &&
    entryLine(s.split(/\r\n?|\n/u))>=0;
}
export function parseCoSource(source) {
  if(typeof source!=='string')throw new Issue('syntax','需要一份 ShirLean 原稿');
  if(source.length>LIMITS.source)limit('源码过长');
  const raw=source.split(/\r\n?|\n/u);
  if(raw.length>LIMITS.lines)limit('源码行数超限');
  const first=entryLine(raw);
  if(first<0)throw new Issue('syntax','未找到逆谱或读取指令');
  const prefix=raw.slice(0,first).join('\n')+(first?'\n':'');
  const body=raw.slice(first).map((line,i)=>({line:first+1+i,column:line.search(/\S/u)+1,
    raw:line,s:clean(line)})).filter(row=>row.s);
  let pos=0,here=body[0];
  const need=(v,m,at=here)=>{if(!v)throw new Issue('syntax',m,at);};
  const peek=()=>body[pos]?.s;
  function take() {
    need(pos<body.length,'未写完的声明，请检查右括号和块尾');
    here=body[pos++];return here.s;
  }
  const name=x=>{
    need(typeof x==='string' && id.test(x),'这里需要一个名字');
    if(x.length>96)limit('名字过长',here);
    return x;
  };
  const nat=x=>{
    need(/^(?:0|[1-9]\d*)$/u.test(x) && Number.isSafeInteger(Number(x)),'需要一个非负安全整数');
    return Number(x);
  };
  function split(s) {
    if(!s.trim())return [];
    const parts=[],stack=[];
    let start=0;
    for(let j=0;j<s.length;j++){
      const c=s[j];
      if(c==='(' || c==='[')stack.push(c==='('?')':']');
      else if(c===')' || c===']')need(stack.pop()===c,'括号不匹配');
      else if(c===',' && !stack.length){parts.push(s.slice(start,j).trim());start=j+1;}
      if(stack.length>LIMITS.depth)limit('书写嵌套过深',here);
    }
    need(stack.length===0,'缺少右括号');
    parts.push(s.slice(start).trim());
    need(parts.every(Boolean),'逗号前后缺项');
    return parts;
  }
  function count(xs,n) {
    need(xs.length===n,'这里需要 '+n+' 项，实得 '+xs.length+' 项');
    return xs;
  }
  function call(s,expected,n) {
    const i=s.indexOf('(');
    need(i>0 && s.endsWith(')'),'请写成 名字(参数) 的形式');
    const head=name(s.slice(0,i).trim()),args=split(s.slice(i+1,-1));
    if(expected)need(head===expected,'此处应为 '+expected+'(...)');
    if(n!==undefined)count(args,n);
    return {head,args};
  }
  function array(s) {
    need(s?.startsWith('[') && s.endsWith(']'),'请用方括号列出各项');
    return split(s.slice(1,-1));
  }
  function address(s,dir) {
    return array(s).map(part=>{
      if(!dir) {
        const [side,slot]=call(part,'step',2).args.map(nat);return {side,slot};
      }
      const {head,args}=call(part,null,1);
      need(head==='L' || head==='R','地址使用 L(位置) 或 R(位置)');
      return {dir:head,slot:nat(args[0])};
    });
  }
  const pair=s=>call(s,'linear',2).args.map(nat);
  let spectrumName,clock;
  const entries=[],ids=new Map(),ruleLines=[],laws=[],rules=[],lawLines=[];
  if(peek()?.startsWith('spectrum')) {
    const title=take().match(/^spectrum\s+(\S+)\s*\{$/u);
    need(title,'声明应写成 spectrum 名字 {');
    spectrumName=name(title[1]);
    while(peek()!=='}') {
      const s=take(),eq=s.indexOf('=');
      need(eq>0,'需要 状态名 = 侧表');
      const label=name(s.slice(0,eq).trim()),expr=s.slice(eq+1).trim();
      if(label==='clock') {
        need(!clock && !entries.length,'clock 只能在首行声明一次');
        clock=pair(expr);continue;
      }
      if(!ids.has(label))ids.set(label,ids.size);
      let cap,form=call(expr);
      if(form.head==='bound'){
        const [a,b,rest]=count(form.args,3);
        cap=[nat(a),nat(b)];form=call(rest);
      }
      need(form.head==='same' || form.head==='separate','用 same 或 separate 指定候选约定');
      const same=form.head==='same';
      need(form.args.length===2 || (!same && form.args.length===1),'共用候选需要两侧，分选需要一侧或两侧');
      const sides=form.args.map(item=>{
        const {head:dir,args}=call(item,null,2);
        need(dir==='L' || dir==='R','每侧写成 L(轴号, [后继]) 或 R(轴号, [后继])');
        const k=args[0].includes('(')?pair(args[0]):nat(args[0]);
        return {dir,k,next:array(args[1]).map(name)};
      });
      need(sides[0].dir!==sides[1]?.dir,'同一侧重复出现');
      entries.push({label,cap,same,sides,loc:here});
    }
    take();need(entries.length,'谱中没有状态');
  }
  const index=n=>{need(ids.has(n),'谱中没有状态 '+n);return ids.get(n);};
  while(/^law\s/u.test(peek()??'')){
    const parts=take().match(/^law\s+(.+?\))\s*=\s*(.+)$/u);
    need(parts,'全称条件写成 law 名字(参数) = 等式');
    const {head,args}=call(parts[1]);
    laws.push({name:head,params:args.map(name),equation:parts[2]});lawLines.push(here.line);
  }
  function invoke(s) {
    const {head:rule,args}=call(s);
    return {rule,args};
  }
  while(/^corule\s/u.test(peek()??'')) {
    const title=take().match(/^corule\s+(.+\))\s+at\s+(\S+)\s*\{$/u);
    ruleLines.push(here.line);
    need(title,'规则写成 corule 名字(形式参数) at 状态 {');
    const def=call(title[1]),state=index(name(title[2]));
    const row=entries.find(e=>ids.get(e.label)===state);
    const requires=[],uses=[],sides=[];
    while(/^require\s/u.test(peek()??''))requires.push(take().slice(7).trim());
    while(/^use\s/u.test(peek()??'')) {
      const use=call(take().slice(3).trim());uses.push({law:use.head,args:use.args});
    }
    const m=take().match(/^main\s+(.+)$/u);
    need(m,'须先列本行的 main 主胞项');
    for(const s of row.sides) {
      const side=take().match(/^([LR])\s+(.+?)\s*\{$/u);
      need(side && side[1]===s.dir,'此处应给出 '+s.dir+' 候选项 {');
      const slots=[];
      while(peek()!=='}') {
        const a=take().split('=>').map(x=>x.trim());
        need(a.length===2 && a.every(Boolean),'每一位置写成 协调项 => 规则(实参)');
        slots.push({term:a[0],call:invoke(a[1])});
      }
      take();sides.push({candidate:side[2],slots});
    }
    need(take()==='}','两侧及所有位置后应结束规则');
    rules.push({name:def.head,params:def.args.map(name),state,requires,uses,main:m[1],sides});
  }
  const command=take(),line=here.line;
  need(pos===body.length,'每份共归纳原稿只接受一个末行判断',body[pos]);
  const tail=command.match(/^(.+\))\s+at\s+(\[.*\])$/u);
  const {head:kind,args}=call(tail?tail[1]:command);
  need(directives.has(kind),'末行应给出逆谱、共归纳或取面判断');
  const explicit=Boolean(tail);
  const dynamic=['chooseHeights','liftSquare','forceAxes'].includes(kind);
  const path=explicit?address(tail[2],dynamic):[];
  need(!explicit || !['axisHead','searchTree','readPrefixes'].includes(kind),'该指令没有附加地址');
  const topic=['searchTree','coinduct','forceAxes','chooseHeights'].includes(kind);
  need(topic===Boolean(spectrumName),topic?'缺少 spectrum 声明':'本指令不读取谱表');
  need((kind==='coinduct')===Boolean(rules.length),'带参规则必须与 coinduct 判断配对');
  need(!laws.length || rules.length,'未使用全称条件');
  need((kind==='forceAxes')===Boolean(clock),'只有 forceAxes 使用 clock，且必须列出时钟');
  const states=Array.from(ids,()=>[]),marked=kind==='chooseHeights';
  const goal=here;
  for(const e of entries) {
    here=e.loc;
    const p=index(e.label);
    need(marked || states[p].length===0,'这个状态已有一行');
    need(Boolean(e.cap)===Boolean(clock),'只有时钟谱使用 bound，且每行均须给出界');
    const sides=e.sides.map(({dir,k,next})=>{
      need(typeof k==='number' || clock,'非时钟谱只能给常数');
      const targets=next.map(index);
      if(marked)return {dir,r:k,next:count(targets,6)};
      if(typeof k==='number') {
        need(k>0 && 2*k-1===targets.length,'第 k 轴应列出 2k−1 个后继');
        return {dir,k,next:targets};
      }
      const [top,source,target,lastSource,lastTarget]=count(targets,5);
      return {dir,k,next:{top,source,target,lastSource,lastTarget}};
    });
    const row={same:e.same,sides};
    if(clock)row.cap=e.cap;
    states[p].push(row);
  }
  here=goal;
  const named=n=>need(n===spectrumName,'谱名与声明不符');
  const data={kind,prefix,first:first+1,line,raw:goal.raw,path,explicit,lawLines,ruleLines,
    refs:[...ids.keys()],source};
  const spectrum=states.map(e=>e[0]);
  if(kind==='searchTree' || kind==='coinduct') {
    count(args,kind==='searchTree'?2:3);named(args[1]);
    data.q={source:prefix,root:args[0],spectrum};
    if(kind==='coinduct')Object.assign(data.q,{laws,rules,entry:invoke(args[2])});
  } else if(kind==='forceAxes') {
    count(args,2);named(args[1]);
    data.q={source:prefix,m:nat(args[0]),rule:{clock,states:spectrum}};
  } else if(kind==='axisHead') {
    const [m,r,k]=count(args,3).map(nat);
    data.q={source:prefix,m,r,k};
  } else if(kind==='liftSquare') {
    count(args,1);need(args[0]==='a','该模式要求使用原名 a');
    data.q={source:prefix};
  } else if(kind==='chooseHeights') {
    count(args,4);named(args[3]);
    data.q={source:prefix,marks:array(args[0]).map(nat),h:nat(args[1]),L:nat(args[2]),states};
  } else {
    const extract=kind==='extract123',read=kind==='readTree',many=kind==='readPrefixes';
    count(args,read?1:extract || many?2:3);
    data.treeName=name(args[0]);
    if(many)data.paths=array(args[1]).map(s=>address(s,false));
    else if(!read) {
      const face=args[1];
      need(['source','target'].includes(face),'面号使用 source 或 target');
      data.rule={kind:extract?'extract123':'faces',face,address:path};
      if(!extract)data.rule.depth=nat(args[2]);
    }
  }
  return data;
}

export function formatCoSource(source) {
  const p=parseCoSource(source);
  const out=source.split(/\r\n?|\n/u);
  let depth=0;
  for(let i=p.first-1;i<out.length;i++) {
    const s=clean(out[i]);
    if(s==='}')depth--;
    out[i]=(out[i].trim()?'    '.repeat(depth)+out[i].trim():'');
    if(s.endsWith('{'))depth++;
  }
  const result=out.join('\n');
  if(result.length>LIMITS.source)limit('格式化后的原文过长');
  return result;
}
