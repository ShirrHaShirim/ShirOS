// Complete inputs. These are finite descriptions, never a depth test.
// This layer validates syntax, scope and guarded shape. The input verifier
// checks all local obligations before any witness can be used.
import {Issue,limit,LIMITS} from './core.mjs';
import {parseCoSource} from './co-syntax.mjs';

const identifier=/^[\p{L}_][\p{L}\p{Mn}\p{Nd}_'′₀-₉]*$/u;
const lex=/[\p{L}_][\p{L}\p{Mn}\p{Nd}_'′₀-₉]*|[^\s]/gu;
const atomArity=new Map([['identity',1],['omegaK',3],['omegaH',3],['omegaJ',3]]);
const reserved=new Set([...atomArity.keys(),'node','left','right','compose','flip']);
const note=/#|--|\/\//u;
function need(ok,message,at) {if(!ok)throw new Issue('syntax',message,at);}
function position(r) {return {line:r.line,column:r.column,last:r.line,raw:r.raw};}
function cursor(r) {
  const ts=r.code.match(lex)??[];
  let i=0;
  const peek=()=>ts[i];
  const eat=s=>s===peek()?(i++,true):false;
  function expect(s) {need(eat(s),'这里需要「'+s+'」',r);}
  function name() {
    const n=ts[i++];
    need(n&&identifier.test(n),'这里需要一个名字',r);
    if(n.length>96)limit('名字过长',r);
    return n;
  }
  function done(){need(i===ts.length,'指令末尾多出「'+peek()+'」',r);}
  return {peek,eat,expect,name,done};
}
function expr(c,r,side,param,depth=0) {
  if(depth>LIMITS.depth)limit('生产规则的实参嵌套过深',r);
  const kind=c.name();
  c.expect('(');
  let e;
  if(kind==='compose') {
    const y=expr(c,r,side,param,depth+1);
    c.expect(',');
    e={kind,y,x:expr(c,r,side,param,depth+1)};
  } else if(kind==='flip')e={kind,arg:expr(c,r,side,param,depth+1)};
  else {
    need(kind===side,'生产规则的这一侧只能引用 '+side+'('+param+')，或对它作 flip 和 compose',r);
    need(c.name()===param,'生产规则的形参应为「'+param+'」',r);
    e={kind,param};
  }
  c.expect(')');
  return e;
}
function showExpr(e) {
  if(e.kind==='compose')return 'compose('+showExpr(e.y)+', '+showExpr(e.x)+')';
  if(e.kind==='flip')return 'flip('+showExpr(e.arg)+')';
  return e.kind+'('+e.param+')';
}
function atom(c,r,top=true) {
  const kind=c.name();
  c.expect('(');
  if(top&&kind==='node') {
    const main=c.name();c.expect(',');
    const candidate=c.name();c.expect(',');
    const left=atom(c,r,false);c.expect(',');
    const right=atom(c,r,false);c.expect(')');
    return {kind,main,candidate,left,right};
  }
  const n=atomArity.get(kind);
  need(n,'只接受 identity、omegaK、omegaH 或 omegaJ 提供的完整见证',r);
  const args=[c.name()];
  for(let i=1;i<n;i++){c.expect(',');args.push(c.name());}
  c.expect(')');
  return {kind,args};
}
function showAtom(a) {
  if(a.kind==='node')return 'node('+[a.main,a.candidate,showAtom(a.left),showAtom(a.right)].join(', ')+')';
  return a.kind+'('+a.args.join(', ')+')';
}
function coRules(body,ground,start) {
  need(body.length&&/^spectrum\s/u.test(body[0].code),'见证块内先写 spectrum，再写 corule 和 coinduct',body[0]??start);
  let p;
  try { p=parseCoSource(body.map(r=>r.code).join('\n')); }
  catch(e) {
    if(!(e instanceof Issue))throw e;
    throw new Issue(e.code,e.message,body[e.line-1]??start);
  }
  const locate=i=>body[i-1]??start;
  const q=p.q;
  need(p.kind==='coinduct' && !p.explicit && !p.prefix,'见证块须以不带读取地址的 coinduct 结束',locate(p.line));
  need(!q.laws.length,'完整输入不能另加 law 全称条件',locate(p.lawLines[0]));
  for(const [j,s] of q.spectrum.entries()) {
    need(s.same && s.sides.length===2 && s.sides.every((u,k)=>u.k===1&&u.dir===['L','R'][k]),
      '需要第一轴的双侧共用候选谱，按 L、R 次序列出两侧',body[j+1]);
  }
  const ruleLines=p.ruleLines.map(j=>locate(j).line),callLines=[],targets=new Map();
  for(const [i,r] of q.rules.entries()) {
    const at=locate(p.ruleLines[i]);
    need(!r.uses.length,'完整输入不能引用 use 全称条件',at);
    need(r.sides.every(s=>s.slots.length===1),'第一轴的每一侧都需要一个独立后继',at);
    need(!targets.has(r.name),'本见证内已声明规则「'+r.name+'」',at);
    need(r.params.length&&r.params.length===new Set(r.params).size,'形参表须非空且各名不同',at);
    targets.set(r.name,r);
  }
  function call(c,state,row) {
    const target=targets.get(c.rule);
    need(target,'本见证内没有规则「'+c.rule+'」',row);
    need(target.params.length===c.args.length,'调用「'+c.rule+'」需要 '+target.params.length+' 个实参',row);
    need(target.state===state,'调用「'+c.rule+'」的谱状态应为「'+p.refs[state]+'」',row);
    return row.line;
  }
  for(const [i,r] of q.rules.entries()) {
    // co-syntax has already checked the title, require lines, main and two
    // single-slot sides. Follow those actual rows, ignoring blank lines.
    const first=p.ruleLines[i]+r.requires.length+1;
    const calls=r.sides.map((s,j)=>{
      const row=locate(first+3*j+2);
      return call(s.slots[0].call,q.spectrum[r.state].sides[j].next[0],row);
    });
    callLines.push(calls);
  }
  call(q.entry,0,locate(p.line));
  q.source=ground.map(r=>r.text).join('\n');
  return {kind:'corule',q,ruleLines,callLines,line:locate(p.line).line};
}

// The existing co-syntax grammar takes one statement per line. Retain the
// original coordinates even when comments and blank lines are interleaved.
export function readLazyWitnesses(physical,first,header,ground,trees,rows,out,tokens) {
  const all=[],codeRows=[],producers=[],defs=new Map();
  for(let i=first;i<physical.length;i++) {
    const raw=physical[i],mark=raw.search(note);
    const code=(mark<0?raw:raw.slice(0,mark)).trim();
    const comment=mark<0?'':raw.slice(mark).trimEnd();
    const r={line:i+1,column:Math.max(0,raw.search(/\S/u))+1,raw,code,comment};
    all.push(r);
    if(!code)continue;
    tokens+=(code.match(lex)??[]).length;
    if(tokens>LIMITS.tokens)limit('符号数量超过上限',r);
    codeRows.push(r);
  }
  const end={line:physical.length,column:physical.at(-1).length+1};
  let pos=0;
  const peek=()=>codeRows[pos];
  function take() {
    if(!peek())throw new Issue('syntax','声明未写完，请核对两侧和块尾',end);
    return codeRows[pos++];
  }
  function emit(r,kind,text=r.code) {
    r.text=text;
    rows.push({kind,...position(r),text});
  }
  function close() {
    const e=take();
    need(e.code==='}','请用 } 结束此块',e);
    emit(e,'end');
    return position(e);
  }
  while(/^producer\s/u.test(peek()?.code??'')) {
    const r=take(),c=cursor(r);
    c.expect('producer');const name=c.name();c.expect('(');
    const param=c.name();c.expect(')');c.expect('{');c.done();
    need(!reserved.has(name)&&!defs.has(name),'生产规则的名字与内置运算或已有规则重复',r);
    const rule={name,param,...position(r)};
    emit(r,'producer','producer '+name+'('+param+') {');
    for(const side of ['left','right']) {
      const a=take(),d=cursor(a);
      d.expect(side);d.expect('=');
      const target=d.name();d.expect('(');
      const e=expr(d,a,side,param);
      d.expect(')');d.done();
      rule[side]={name:target,expr:e,...position(a)};
      emit(a,'successor',side+' = '+target+'('+showExpr(e)+')');
    }
    rule.end=close();
    defs.set(name,rule);producers.push(rule);
  }
  const reachable=new Set();
  function cite(name,at) {
    if(name===null)return;
    need(defs.has(name),'未定义生产规则「'+name+'」',at);
    reachable.add(name);
  }
  for(const name of header.params.slice(3)) {
    if(!peek())throw new Issue('insufficient','还需给出完整见证「'+name+'」',end);
    const r=take(),c=cursor(r);
    c.expect('witness');
    need(c.name()===name,'应按首行的顺序给出 witness '+name,r);
    const assigned=c.eat('=');
    const tree={name,producer:null,...position(r)};
    if(assigned&&!atomArity.has(c.peek())&&c.peek()!=='node') {
      tree.producer=c.name();
      cite(tree.producer,r);
    }
    const pre='witness '+name+(tree.producer?' = '+tree.producer:'');
    if(c.eat('{')) {
      c.done();
      need(!header.graded,'原 corule 的参数未指定层号，仅适用于无底模式',r);
      need(!assigned||tree.producer,'等号后需要生产规则名',r);
      emit(r,'witness',pre+' {');
      const body=[];
      let depth=0;
      while(peek()&&(depth>0||peek().code!=='}')) {
        const a=take();
        if(a.code.endsWith('{'))depth++;
        if(a.code==='}')depth--;
        if(depth>LIMITS.depth)limit('规则块嵌套过深',a);
        body.push(a);
        emit(a,/^corule\s/u.test(a.code)?'corule':/^coinduct\s*\(/u.test(a.code)?'coinduct':'rule');
      }
      tree.atom=coRules(body,ground,r);
      tree.end=close();
    } else {
      need(assigned,'请给出完整见证或带有 corule 的见证块',r);
      if(tree.producer)c.expect('(');
      tree.atom=atom(c,r);
      if(tree.producer)c.expect(')');
      c.done();
      emit(r,'witness',pre+(tree.producer?'(':' = ')+showAtom(tree.atom)+(tree.producer?')':''));
      tree.end=position(r);
    }
    trees.push(tree);
  }
  need(!peek(),'两份见证给出后不能再添加声明',peek());
  for(const name of reachable) {
    const p=defs.get(name);
    for(const op of [p.left,p.right])cite(op.name,op);
  }
  for(const p of producers)need(reachable.has(p.name),'规则「'+p.name+'」不能从给定的两份见证到达',p);
  let depth=0;
  for(const r of all) {
    if(r.code==='}')depth--;
    const line=(r.text??'')+(r.comment?(r.code?'  ':'')+r.comment:'');
    out.push(line?'    '.repeat(depth)+line:'');
    if(r.code.endsWith('{'))depth++;
  }
  return producers;
}
