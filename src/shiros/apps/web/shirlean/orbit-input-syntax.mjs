// Text only. No solver, proof checker, network, filesystem or evaluation.
const caps={source:65536, lines:1000, tokens:12000, depth:280, name:96, terms:48000};
const lex=/[A-Za-z_][A-Za-z0-9_']*|[0-9]+|<=|==|[{}=(),\[\]]/y;
const word=/^[A-Za-z_][A-Za-z0-9_']*$/;
const builtins=new Map([['s','s'],['source','s'],['t','t'],['target','t'],
  ['identity','I'],['I','I'],['compose','compose']]);

export function inputRequire(ok,at,message,code='syntax') {
  if (ok) return;
  const err=new Error(message+(code==='limit'?'。本项未作数学判定。':''));
  err.name='ShirLeanIssue';
  err.code=code;
  err.line=at.line;
  err.column=at.column;
  throw err;
}
export function inputPoint(at,last=at.line) {
  return {line:at.line,column:at.column,last};
}
export function inputHeader(source) {
  if (typeof source!=='string') return false;
  for (const raw of source.slice(0,caps.source).split(/\r\n?|\n/)) {
    const s=raw.trimStart();
    if (s && !/^(?:#|--|\/\/)/.test(s)) return /^orbitInput(?:[ \t]|$)/.test(s);
  }
  return false;
}
export function inputOperator(name) { return builtins.get(name); }
export function inputCapacity(count,at) {
  inputRequire(count<=caps.terms,at,'展开后的项记录过多','limit');
}

class InputRow {
  constructor(tokens,end) {
    this.tokens=tokens;
    this.pos=0;
    this.end=end;
    this.loc=inputPoint(tokens[0],end.line);
  }
  at(offset=0) { return this.tokens[this.pos+offset] ?? this.end; }
  peek() { return this.at().text; }
  eat(s) {
    if (this.peek()!==s) return false;
    this.pos++;
    return true;
  }
  need(s) { inputRequire(this.eat(s),this.at(),'这里需要「'+s+'」'); }
  done() { inputRequire(!this.peek(),this.at(),'此处多出「'+this.peek()+'」'); }
  name() {
    const at=this.at();
    inputRequire(word.test(at.text ?? ''),at,'这里需要以英文字母或下划线开头的名字');
    inputRequire(at.text.length<=caps.name,at,'名字过长','limit');
    this.pos++;
    return at.text;
  }
  lookup(map) {
    const at=this.at(),name=this.name();
    inputRequire(map.has(name),at,'本表未声明表值「'+name+'」');
    return map.get(name);
  }
  number(positive=false) {
    const at=this.at();
    inputRequire(/^(0|[1-9][0-9]*)$/.test(at.text ?? ''),at,'这里需要不带符号和前导零的十进制整数');
    const n=Number(at.text);
    inputRequire(Number.isSafeInteger(n),at,'整数超过安全范围','limit');
    inputRequire(!positive || n>0,at,'这里需要正整数');
    this.pos++;
    return n;
  }
  param(name,positive) {
    if (this.eat(name)) {
      this.at().tight=true;
      this.need('=');
      this.at().tight=true;
    }
    const at=this.at(),value=this.number(positive);
    return {at,value};
  }
  call() {
    const at=this.at(), op=inputOperator(this.name());
    inputRequire(op,at,'这里只能调用 s、t、identity 或 compose');
    at.print=op==='I'?'identity':op;
    this.at().tight=true;
    this.need('(');
    return op;
  }
  list(nonempty=false) {
    const values=[],positions=[];
    this.need('[');
    if (this.peek()===']') inputRequire(!nonempty,this.at(),'周期块至少需要一个正整数轴号');
    else do {
      positions.push(inputPoint(this.at()));
      values.push(this.number(true));
    } while (this.eat(','));
    this.need(']');
    this.done();
    return {values,positions};
  }
}

export function scanInput(source) {
  const start={line:1,column:1};
  inputRequire(typeof source==='string',start,'请输入 ShirLean 源码');
  inputRequire(source.length<=caps.source,start,'源码过长','limit');
  const physical=source.split(/\r\n?|\n/);
  inputRequire(physical.length<=caps.lines,start,'源码行数超限','limit');
  const lines=[],rows=[],stack=[];
  let pending=[],count=0;
  for (const [index,raw] of physical.entries()) {
    const line=index+1,tokens=[],continuation=stack.length>0;
    let i=0;
    while (i<raw.length) {
      if (/\s/u.test(raw[i])) { i++; continue; }
      if (raw[i]==='#' || raw.startsWith('--',i) || raw.startsWith('//',i)) break;
      const at={line,column:i+1};
      lex.lastIndex=i;
      const hit=lex.exec(raw);
      inputRequire(hit,at,'无法识别字符「'+raw[i]+'」');
      inputRequire(++count<=caps.tokens,at,'符号数量超限','limit');
      const t={...at,text:hit[0]};
      if (t.text==='(' || t.text==='[') {
        inputRequire(!stack.length || (t.text==='(' && stack.at(-1).text==='('),t,'轴号列表中只能写正整数');
        stack.push(t);
        inputRequire(stack.length<=caps.depth,t,'括号嵌套过深','limit');
      } else if (t.text===')' || t.text===']') {
        inputRequire(stack.pop()?.text===(t.text===')'?'(':'['),t,'括号不匹配');
      } else if (t.text==='}' && stack.length) inputRequire(false,stack.at(-1),'缺少右括号');
      pending.push(t);
      tokens.push(t);
      i=lex.lastIndex;
    }
    lines.push({tokens,continuation,comment:raw.slice(i).trimEnd()});
    if (!stack.length && pending.length) {
      rows.push(new InputRow(pending,{line,column:i+1}));
      pending=[];
    }
  }
  if (stack.length) inputRequire(false,stack.at(-1),'缺少右括号');
  return {rows,physical,lines,end:{line:physical.length,column:physical.at(-1).length+1}};
}

export function renderInput(doc) {
  let depth=0;
  const output=[];
  for (const {tokens,continuation,comment} of doc.lines) {
    const head=tokens[0]?.text;
    if (head==='}') depth--;
    let code='',prev='';
    for (const t of tokens) {
      const text=t.print ?? t.text;
      if (prev && !t.tight && !['[','('].includes(prev) && ![',',')',']'].includes(text)) code+=' ';
      code+=text;
      prev=text;
    }
    const indent=depth+Number(continuation && ![')',']'].includes(head));
    const content=code+(comment?(code?'  ':'')+comment:'');
    output.push(content?'    '.repeat(indent)+content:'');
    if (prev==='{') depth++;
  }
  const out=output.join('\n');
  inputRequire(out.length<=caps.source,{line:1,column:1},'格式化后的源码过长','limit');
  return out;
}
