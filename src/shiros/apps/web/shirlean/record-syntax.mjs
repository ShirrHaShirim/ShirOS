// Lexical layer of the finite comparison language. This module never loads a kernel.
const limits = Object.freeze({source:65536, lines:1000, tokens:12000, depth:280, axis:128});
const identifier = /^[A-Za-z][A-Za-z0-9_]*$/;
const lexeme = /[A-Za-z][A-Za-z0-9_]*|[0-9]+|==|->|[,:=(){}\[\]]/y;

function fail(at, message, code='syntax') {
  const issue = new Error(message);
  issue.name = 'ShirLeanIssue';
  issue.code = code;
  issue.line = at.line;
  issue.column = at.column;
  throw issue;
}

export function recordRequire(test, at, message) {
  if (!test) fail(at, message);
}

function within(test, at, message) {
  if (!test) fail(at, message + '。本项未作数学判定。', 'limit');
}

export function recordHeader(source) {
  if (typeof source !== 'string') return false;
  // Inspect the first code line only. A later instruction belongs to its original language.
  for (const raw of source.slice(0,limits.source).split(/\r\n?|\n/)) {
    const line = raw.trimStart();
    if (line && !/^(?:#|--|\/\/)/.test(line)) return /^eliminate[ \t]/.test(line);
  }
  return false;
}

export function recordRows(source) {
  const start={line:1,column:1};
  recordRequire(typeof source==='string', start, '请输入 ShirLean 源码');
  within(source.length<=limits.source,start,'源码过长');
  const physical=source.split(/\r\n?|\n/);
  within(physical.length<=limits.lines,start,'源码行数超限');
  const rows=[], stack=[];
  let count=0, tokens=[], comments=[];
  for (const [n,raw] of physical.entries()) {
    const line=n+1;
    let i=0;
    while (i<raw.length) {
      if (/\s/u.test(raw[i])) { i++; continue; }
      if (raw[i]==='#' || raw.startsWith('--',i) || raw.startsWith('//',i)) {
        comments.push(raw.slice(i).trimEnd());
        break;
      }
      const at={line,column:i+1};
      lexeme.lastIndex=i;
      const hit=lexeme.exec(raw);
      if (!hit) fail(at,'无法识别字符「'+raw[i]+'」');
      within(++count<=limits.tokens,at,'符号数量超过上限');
      const text=hit[0], token={...at,text};
      if (text==='(' || text==='[') {
        stack.push(token);
        within(stack.length<=limits.depth,at,'表达式嵌套过深');
      } else if (text===')' || text===']') {
        recordRequire(stack.pop()?.text===(text===')'?'(':'['),at,'括号不匹配');
      }
      tokens.push(token);
      i=lexeme.lastIndex;
    }
    if (stack.length) continue;
    if (tokens.length) {
      const {line:first,column}=tokens[0];
      rows.push(new RecordLine(tokens, {line:first,column,last:line}, {line,column:i+1},comments));
      tokens=[];
    }
    comments=[];
  }
  if (stack.length) fail(stack.at(-1),'缺少右括号');
  return {rows,physical,end:{line:physical.length,column:physical.at(-1).length+1}};
}

// Render checked logical lines only. Keep standalone comments and empty lines.
// The spacing flag distinguishes a keyword argument from a proof assignment.
export function renderRecordRows({rows,physical}) {
  const output=[];
  let last=0, indent=0;
  for (const row of rows) {
    while (last<row.loc.line-1) output.push(physical[last++].trimEnd());
    const tokens=row.tokens;
    if (tokens[0].text==='}') indent--;
    let code='', previous='';
    for (const token of tokens) {
      const text=token.spelling ?? token.text;
      const space=previous && ![')',']',',',':','('].includes(text) &&
        !['(','['].includes(previous) && !token.tight;
      code+=(space?' ':'')+text;
      previous=text;
    }
    if (row.comments.length) code+='  '+row.comments.join('  ');
    output.push('    '.repeat(indent)+code);
    if (previous==='{') indent++;
    last=row.loc.last;
  }
  const result=output.concat(physical.slice(last).map(line=>line.trimEnd())).join('\n');
  within(result.length<=limits.source,{line:1,column:1},'格式化后的源码过长');
  return result;
}

class RecordLine {
  constructor(tokens,loc,end,comments) {
    this.tokens=tokens;
    this.loc=loc;
    this.end=end;
    this.comments=comments;
    this.pos=0;
  }
  at(offset=0) { return this.tokens[this.pos+offset] ?? this.end; }
  peek() { return this.at().text; }
  eat(text) {
    if (this.peek()!==text) return false;
    this.pos++;
    return true;
  }
  need(text) { if (!this.eat(text)) fail(this.at(),'这里需要「'+text+'」'); }
  done() {
    if (this.peek()) fail(this.at(),'此处多出「'+this.peek()+'」');
  }
  name() {
    const token=this.at();
    recordRequire(identifier.test(token.text ?? ''),token,'这里需要以英文字母开头的名字');
    within(token.text.length<=32,token,'名字超过 32 个字符');
    this.pos++;
    return token.text;
  }
  integer(positive=false) {
    const at=this.at(), n=Number(at.text);
    recordRequire(/^(?:0|[1-9][0-9]*)$/.test(at.text ?? '') && Number.isSafeInteger(n),at,'这里需要无前导零的非负安全整数');
    if (positive) {
      recordRequire(n>0,at,'轴号及迭代次数必须为正整数');
      within(n<=limits.axis,at,'轴号或迭代次数超过 '+limits.axis);
    }
    this.pos++;
    return n;
  }
  parameter(key) {
    if (this.eat(key)) {
      this.at().tight=true;
      this.need('=');
      this.at().tight=true;
    }
    return this.integer(true);
  }
  axis() { return this.eat(',') ? this.parameter('axis') : 1; }
  list(fn,left='[',right=']') {
    this.need(left);
    const values=[];
    if (!this.eat(right)) {
      do { values.push(fn()); } while (this.eat(','));
      this.need(right);
    }
    return values;
  }
  lookup(table,kind) {
    const at=this.at(), name=this.name();
    if (!table.has(name)) fail(at,kind+'「'+name+'」尚未声明');
    return table.get(name);
  }
}

const unaryOps=new Map([['s','s'],['source','s'],['t','t'],['target','t'],['I','I'],['identity','I']]);
const standard=new Map([['s','s'],['t','t'],['I','identity']]);

export function recordBuiltin(word) {
  return unaryOps.has(word) || word==='compose' || word==='formed';
}

function unaryAt(token,faceOnly=false) {
  const op=unaryOps.get(token.text);
  if (!op || (faceOnly && op==='I')) fail(token,faceOnly?'取面方向应为 s 或 t':'这里需要 s、t 或 identity');
  token.spelling=standard.get(op);
  return op;
}

// The scope determines what a leaf means: a name, a numeric slot, or the
// generated p0, p1, ... names of an admission proof. Slots never see globals.
export function recordTerm(row, scope, symbols=null) {
  const read=()=>recordTerm(row,scope,symbols);
  if (row.at(1).text!=='(') return row.lookup(scope,'名字或形式参数');
  const token=row.at(), head=row.name();
  if (unaryOps.has(head)) {
    const op=unaryAt(token);
    row.need('(');
    const arg=read();
    const term=row.eat(',')?[op,arg,row.parameter('times')]:[op,arg];
    row.need(')');
    return term;
  }
  if (head==='compose') {
    row.need('(');
    const y=read();
    row.need(',');
    const x=read(), k=row.axis();
    row.need(')');
    return ['M',k,y,x];
  }
  if (!symbols) fail(token,'这里需要基本表达式');
  const symbol=symbols.get(head);
  if (!symbol) fail(token,'比较符号「'+head+'」尚未声明');
  const args=row.list(read,'(',')');
  recordRequire(args.length===symbol.arity,token,'比较符号「'+head+'」需要 '+symbol.arity+' 个实参');
  return ['K',symbol.index,args];
}

export function recordRule(row, scope, symbols, refs, strict) {
  const token=row.at(), op=row.name();
  row.need('(');
  const term=()=>recordTerm(row,scope);
  const ref=()=>row.lookup(refs,'前提行');
  const many=()=>row.list(ref);
  const after=fn=>{row.need(',');return fn();};
  const direction=faceOnly=>{
    const t=row.at();
    row.name();
    return unaryAt(t,faceOnly);
  };
  function proof() {
    if (op==='sym') return ['sym',ref()];
    if (op==='trans') return ['trans',ref(),after(ref)];
    if (op==='base') return ['base',term(),after(term)];
    if (op==='refl') return ['refl',strict?term():ref()];
    if (strict) {
      switch (op) {
        case 'assoc': case 'leftUnit': case 'rightUnit': case 'lift': {
          const args=[term()];
          if (op==='assoc' || op==='lift') args.push(after(term));
          if (op==='assoc') args.push(after(term));
          return [op,row.axis(),...args];
        }
        case 'interchange': {
          const args=[term(),after(term),after(term),after(term)];
          const i=after(()=>row.integer(true)), j=after(()=>row.integer(true));
          recordRequire(i<j,token,'互换律的两个轴号须严格递增');
          return [op,i,j,...args];
        }
        case 'map': return ['map',direction(false),after(ref)];
        case 'mapCompose': {
          const y=ref(), x=after(ref);
          return ['mapM',row.axis(),y,x];
        }
        default: fail(token,'严格推导中没有规则「'+op+'」');
      }
    }
    if (unaryOps.has(op)) return [unaryAt(token),ref()];
    switch (op) {
      case 'name': return ['name',row.lookup(scope,'名字或形式参数')];
      case 'compose': {
        const y=ref(), x=after(ref), join=after(ref);
        return ['M',row.axis(),y,x,join];
      }
      case 'apply': {
        const symbol=row.lookup(symbols,'比较符号');
        const args=after(many), eqs=after(many);
        recordRequire(args.length===symbol.arity,token,'比较符号需要 '+symbol.arity+' 个实参的形成行');
        recordRequire(eqs.length===symbol.conditions,token,'比较符号需要 '+symbol.conditions+' 条条件的同余行');
        return ['K',symbol.index,args,eqs,after(ref),after(ref)];
      }
      case 'edge': case 'unit': case 'glob': return [op,direction(true),after(ref)];
      case 'boundary': return [op,direction(true),after(ref),after(()=>row.parameter('times'))];
      case 'cong': return ['cong',ref(),after(ref),after(many)];
      default: fail(token,'普通推导中没有规则「'+op+'」');
    }
  }
  const result=proof();
  row.need(')');
  row.done();
  return result;
}
