// ASCII front end. No solver, proof checker, node APIs or evaluated source.
const limits = {source:65536, lines:1000, tokens:12000, depth:280, expanded:48000, name:96};
const word = /^[A-Za-z_][A-Za-z0-9_']*$/;
const tokenPattern = /[A-Za-z_][A-Za-z0-9_']*|[0-9]+|==|->|[(),{}^=]/y;
const unary = new Map([['s','s'], ['source','s'], ['t','t'], ['target','t'], ['I','I'], ['identity','I']]);

export function axisRequire(ok, at, message, code='syntax') {
  if (ok) return;
  const err=new Error(message + (code==='limit' ? '。本项未作数学判定。' : ''));
  err.name='ShirLeanIssue';
  err.code=code;
  err.line=at.line;
  err.column=at.column;
  throw err;
}

export function axisHeader(source) {
  if (typeof source!=='string') return false;
  for (const raw of source.slice(0,limits.source).split(/\r\n?|\n/)) {
    const line=raw.trimStart();
    if (line && !/^(?:#|--|\/\/)/.test(line)) return /^decide(?:[ \t]|$)/.test(line);
  }
  return false;
}

class AxisRow {
  constructor(tokens,end) {
    this.tokens=tokens;
    this.pos=0;
    this.end=end;
    const {line,column}=tokens[0];
    this.loc={line,column,last:end.line};
  }
  at(offset=0) { return this.tokens[this.pos+offset] ?? this.end; }
  peek() { return this.at().text; }
  eat(value) {
    if (this.peek()!==value) return false;
    this.pos++;
    return true;
  }
  need(value) { axisRequire(this.eat(value),this.at(),'这里需要「'+value+'」'); }
  done() { axisRequire(!this.peek(),this.at(),'此处多出「'+this.peek()+'」'); }
  name() {
    const t=this.at();
    axisRequire(word.test(t.text ?? ''),t,'这里需要 ASCII 名字');
    axisRequire(t.text.length<=limits.name,t,'名字过长','limit');
    this.pos++;
    return t.text;
  }
  number(positive=false) {
    const t=this.at(), value=Number(t.text);
    axisRequire(/^(0|[1-9][0-9]*)$/.test(t.text ?? '') && Number.isSafeInteger(value),t,
      '这里需要不带前导零的非负安全整数');
    axisRequire(!positive || value>0,t,'复合轴号和迭代次数必须为正整数');
    this.pos++;
    return value;
  }
  param(key) {
    if (this.eat(key)) this.need('=');
    return this.number(true);
  }
}

export function scanAxisSource(source) {
  const start={line:1,column:1};
  axisRequire(typeof source==='string',start,'请输入 ShirLean 源码');
  axisRequire(source.length<=limits.source,start,'源码过长','limit');
  const physical=source.split(/\r\n?|\n/);
  axisRequire(physical.length<=limits.lines,start,'源码行数超限','limit');
  const rows=[], lines=[], stack=[];
  let count=0, pending=[];
  for (const [n,raw] of physical.entries()) {
    const line=n+1, tokens=[];
    const continuation=stack.length>0;
    let i=0;
    while (i<raw.length) {
      if (/\s/u.test(raw[i])) { i++; continue; }
      if (raw[i]==='#' || raw.startsWith('--',i) || raw.startsWith('//',i)) break;
      const at={line,column:i+1};
      tokenPattern.lastIndex=i;
      const match=tokenPattern.exec(raw);
      axisRequire(match,at,'无法识别字符「'+raw[i]+'」');
      axisRequire(++count<=limits.tokens,at,'符号数量超限','limit');
      const t={...at,text:match[0]};
      if (t.text==='(') {
        stack.push(t);
        axisRequire(stack.length<=limits.depth,t,'括号嵌套过深','limit');
      } else if (t.text===')') axisRequire(stack.pop(),t,'多出的右括号');
      pending.push(t);
      tokens.push(t);
      i=tokenPattern.lastIndex;
    }
    lines.push({tokens,continuation,comment:raw.slice(i).trimEnd()});
    if (!stack.length && pending.length) {
      rows.push(new AxisRow(pending,{line,column:i+1}));
      pending=[];
    }
  }
  if (stack.length) axisRequire(false,stack.at(-1),'缺少右括号');
  return {rows,lines,physical,end:{line:physical.length,column:physical.at(-1).length+1},expanded:0};
}

// Expansion is bounded separately from lexical nesting. A short sequence of
// nested times= calls must not create an unbounded input for the checker.
export function axisTerm(row,names,doc) {
  function build() {
    const at=row.at();
    let result;
    if (row.eat('(')) {
      result=build();
      row.need(')');
      return result;
    }
    const name=row.name();
    if (!row.eat('(')) {
      axisRequire(names.has(name),at,'本表未声明名字「'+name+'」');
      result={term:name,height:0};
      doc.expanded++;
    } else if (unary.has(name)) {
      const op=unary.get(name);
      at.print=op==='I'?'identity':op;
      const child=build();
      const n=row.eat(',') ? row.param('times') : 1;
      row.need(')');
      const height=child.height+n;
      axisRequire(height<=limits.depth,at,'展开迭代后运算嵌套过深','limit');
      let term=child.term;
      for (let i=0;i<n;i++) term=[op,term];
      result={term,height};
      doc.expanded+=n;
    } else {
      axisRequire(name==='compose',at,'这里只能调用 s、t、identity 或 compose');
      const y=build();
      row.need(',');
      const x=build();
      const k=row.eat(',') ? row.param('axis') : 1;
      row.need(')');
      const height=1+Math.max(y.height,x.height);
      axisRequire(height<=limits.depth,at,'运算嵌套过深','limit');
      result={term:[k,y.term,x.term],height};
      doc.expanded++;
    }
    axisRequire(doc.expanded<=limits.expanded,at,'展开后的项过多','limit');
    return result;
  }
  return build().term;
}

// Keep line boundaries so comments stay attached even inside a call.
export function printAxisSource(doc) {
  let indent=0;
  const lines=[];
  for (const {tokens,continuation,comment} of doc.lines) {
    if (tokens[0]?.text==='}') indent--;
    const prefix='    '.repeat(indent+Number(continuation && tokens[0]?.text!==')'));
    let code='', prev='';
    for (const t of tokens) {
      const text=t.print ?? t.text;
      if (prev && ![')',',','='].includes(text) && !['(','='].includes(prev) &&
          !(text==='(' && word.test(prev) && prev!=='assume') &&
          !(text==='}' && prev==='{')) code+=' ';
      code+=text;
      prev=text;
    }
    if (prev==='{') indent++;
    lines.push(code || comment ? prefix+code+(comment ? (code?'  ':'')+comment : '') : '');
  }
  const out=lines.join('\n');
  axisRequire(out.length<=limits.source,{line:1,column:1},'格式化后的源码过长','limit');
  return out;
}
