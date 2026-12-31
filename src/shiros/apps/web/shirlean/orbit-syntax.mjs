// ShirLean orbit syntax. This layer never imports the solver or executes text.
const limits={source:65536,lines:1000,tokens:12000,name:96};
const token=/[A-Za-z_][A-Za-z0-9_']*|[0-9]+|<=|[{}=,\[\]]/y;
const identifier=/^[A-Za-z_][A-Za-z0-9_']*$/;

export function orbitRequire(ok,at,message,code='syntax') {
  if (ok) return;
  const issue=new Error(message+(code==='limit'?'。本项未作数学判定。':''));
  issue.name='ShirLeanIssue';
  issue.code=code;
  issue.line=at.line;
  issue.column=at.column;
  throw issue;
}

export function orbitHeader(source) {
  if (typeof source!=='string') return false;
  for (const raw of source.slice(0,limits.source).split(/\r\n?|\n/)) {
    const line=raw.trimStart();
    if (line && !/^(?:#|--|\/\/)/.test(line)) return /^orbit(?:[ \t]|$)/.test(line);
  }
  return false;
}

export function orbitPoint({line,column}) {
  return {line,column,last:line};
}

class OrbitRow {
  constructor(tokens,end) {
    this.tokens=tokens;
    this.pos=0;
    this.end=end;
    this.loc={...orbitPoint(tokens[0]),last:end.line};
  }
  at() { return this.tokens[this.pos] ?? this.end; }
  peek() { return this.at().text; }
  eat(s) {
    if (this.peek()!==s) return false;
    this.pos++;
    return true;
  }
  need(s) { orbitRequire(this.eat(s),this.at(),'这里需要「'+s+'」'); }
  done() { orbitRequire(!this.peek(),this.at(),'此处多出「'+this.peek()+'」'); }
  name() {
    const t=this.at();
    orbitRequire(identifier.test(t.text ?? ''),t,'这里需要以英文字母或下划线开头的名字');
    orbitRequire(t.text.length<=limits.name,t,'名字过长','limit');
    this.pos++;
    return t.text;
  }
  number(positive=false) {
    const t=this.at();
    orbitRequire(/^(0|[1-9][0-9]*)$/.test(t.text ?? ''),t,'这里需要不带符号和前导零的十进制整数');
    const n=Number(t.text);
    orbitRequire(Number.isSafeInteger(n),t,'整数超过安全范围','limit');
    orbitRequire(!positive || n>0,t,'轴号必须为正整数');
    this.pos++;
    return n;
  }
  list(sorted,nonempty=false) {
    const values=[],positions=[];
    this.need('[');
    if (this.peek()===']') orbitRequire(!nonempty,this.at(),'周期块至少需要一个正整数轴号');
    else do {
      const at=this.at(),n=this.number(true);
      orbitRequire(!sorted || !values.length || values.at(-1)<n,at,'同一相位的平方轴号必须严格递增');
      values.push(n);
      positions.push(orbitPoint(at));
    } while (this.eat(','));
    this.need(']');
    this.done();
    return {values,positions};
  }
}

export function scanOrbitSource(source) {
  const start={line:1,column:1};
  orbitRequire(typeof source==='string',start,'请输入 ShirLean 源码');
  orbitRequire(source.length<=limits.source,start,'源码过长','limit');
  const physical=source.split(/\r\n?|\n/);
  orbitRequire(physical.length<=limits.lines,start,'源码行数超限','limit');
  const rows=[],lines=[];
  let open=null,pending=[],count=0;
  for (const [index,raw] of physical.entries()) {
    const line=index+1, continuation=!!open, tokens=[];
    let i=0;
    while (i<raw.length) {
      if (/\s/u.test(raw[i])) { i++; continue; }
      if (raw[i]==='#' || raw.startsWith('--',i) || raw.startsWith('//',i)) break;
      const at={line,column:i+1};
      token.lastIndex=i;
      const hit=token.exec(raw);
      orbitRequire(hit,at,'无法识别字符「'+raw[i]+'」');
      orbitRequire(++count<=limits.tokens,at,'符号数量超限','limit');
      const t={...at,text:hit[0]};
      if (open && continuation && !tokens.length &&
          ['row','prefix','block','step','phase','rank','table','sequence','}'].includes(t.text)) {
        orbitRequire(false,open,'下一条声明前缺少右方括号');
      }
      if (t.text==='[') {
        orbitRequire(!open,t,'轴号列表不能嵌套');
        open=t;
      } else if (t.text===']') {
        orbitRequire(open,t,'多出的右方括号');
        open=null;
      }
      tokens.push(t);
      pending.push(t);
      i=token.lastIndex;
    }
    lines.push({tokens,continuation,comment:raw.slice(i).trimEnd()});
    if (!open && pending.length) {
      rows.push(new OrbitRow(pending,{line,column:i+1}));
      pending=[];
    }
  }
  if (open) orbitRequire(false,open,'缺少右方括号');
  return {rows,lines,physical,end:{line:physical.length,column:physical.at(-1).length+1}};
}

// Render validated lines, keeping the placement of comments and line breaks.
export function renderOrbitSource(doc) {
  let indent=0;
  const output=[];
  for (const {tokens,continuation,comment} of doc.lines) {
    const first=tokens[0]?.text;
    if (first==='}') indent--;
    let code='',prev='';
    for (const {text} of tokens) {
      if (prev && prev!=='[' && text!==',' && text!==']') code+=' ';
      code+=text;
      prev=text;
    }
    const depth=indent+Number(continuation && first!==']');
    const body=code+(comment ? (code?'  ':'')+comment : '');
    output.push(body?'    '.repeat(depth)+body:'');
    if (prev==='{') indent++;
  }
  const out=output.join('\n');
  orbitRequire(out.length<=limits.source,{line:1,column:1},'格式化后的源码过长','limit');
  return out;
}
