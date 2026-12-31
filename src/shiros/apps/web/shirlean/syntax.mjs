import { Issue, limit, LIMITS } from './core.mjs';

// Each statement occupies a logical line. Balanced calls can span physical lines.
// The parser constructs the same finite trees for code and book notation.
// ASCII @2, ∘_2 and ∘₂ are the same token. Juxtaposition never guesses a face.
const namePattern = /^[\p{L}_][\p{L}\p{Mn}\p{Nd}_'′₀-₉]*$/u;
const lexeme = /(?:∘|@)(?:_?[0-9]+|[₀-₉]+)?|[⁰¹²³⁴⁵⁶⁷⁸⁹]+|[0-9]+|[\p{L}_][\p{L}\p{Mn}\p{Nd}_'′₀-₉]*|:=|->|=>|==|!=|\|\||[+(){},:;|=∥≡≢→⇒↓\[\]^]/uy;
const unaryNames = new Map([['source','s'],['target','t'],['identity','I']]);
const reservedTerms = new Set(['s','t','I',...unaryNames.keys(),'compose','cell','cells','arrow',
  'formed','parallel','reverse','frame','boundary','node','side','cylinder','compare','separate']);
const aliases = new Map(Object.entries({
  箭胞:'cell', 箭:'arrow', 假设:'assume', 记:'let', 检查:'check', 证明:'prove',
  分离:'separate', 比较:'compare', 定理:'theorem', 结论:'show', 结束:'end',
  代入:'apply', 比较筒:'cylinder', 逆树:'tree', 标准逆:'standard', 共用:'same',
  框架:'frame', 平行:'parallel', 反向:'reverse',
  '→':'->', '⇒':'=>', '∥':'||', '≢':'!=', '≡':'=', '==':'='
}));
const normalize = x => aliases.get(x) || x;
const toDigits = text => text.replace(/[₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹]/gu, c =>
  String('₀₁₂₃₄₅₆₇₈₉⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c) % 10));
const syntax = (at, message) => { throw new Issue('syntax', message, at); };

function scan(raw, line) {
  const tokens = [];
  let i = 0;
  while (i < raw.length) {
    if (/\s/u.test(raw[i])) { i++; continue; }
    if (raw[i] === '#' || raw.startsWith('--',i) || raw.startsWith('//',i)) break;
    lexeme.lastIndex = i;
    const hit = lexeme.exec(raw);
    if (!hit) syntax({line,column:i+1}, '无法识别「' + raw.slice(i,i+8) + '」，请检查符号');
    tokens.push({text:hit[0],line,column:i+1});
    i = lexeme.lastIndex;
  }
  return tokens;
}

function number(s, at, max = LIMITS.axis) {
  if (!/^[0-9]+$/.test(s)) syntax(at,'这里需要一个自然数');
  if (s.length > 6) limit('整数的十进制写法最多使用 6 位数字',at);
  if (Number(s) > max) limit('此处支持的最大整数为 ' + max, at);
  return Number(s);
}

class Line {
  constructor(raw,line,tokens) {
    this.tokens = tokens;
    this.pos = 0;
    this.last = {text:'',line,column:raw.length+1};
  }
  at() { return this.tokens[this.pos] || this.last; }
  peek() { return normalize(this.at().text); }
  eat(value) {
    if (this.peek() !== value) return false;
    this.pos++;
    return true;
  }
  take() {
    if (!this.peek()) syntax(this.last, '此行尚未写完');
    return this.tokens[this.pos++];
  }
  need(value) { if (!this.eat(value)) syntax(this.at(), '这里需要「' + value + '」'); }
  assign() {
    if (this.eat(':=')) return;
    if (this.at().text !== '=') syntax(this.at(),'赋值使用 =，相等判断使用 ==');
    this.take();
  }
  span(max=LIMITS.axis) {
    const parts=[];
    while(true){
      const t=this.take();
      if(/^[0-9]+$/.test(t.text)){
        const n=number(t.text,t,max);
        if(!n && (parts.length || this.peek()==='+'))syntax(t,'零须单独写作次数');
        for(let j=0;j<n;j++)parts.push(1);
      }else{
        if(!this.ruler.includes(t.text))syntax(t,'未声明的正整数间隔「'+t.text+'」');
        parts.push(t.text);
      }
      if(parts.length>max)limit('一次跨越的标尺段数过多',t);
      if(!this.eat('+'))break;
    }
    return parts.every(x=>x===1)?parts.length:{parts};
  }
  param(key,max = LIMITS.axis) {
    if (this.eat(key)) this.assign();
    if(this.ruler)return this.span(max);
    const tok = this.take();
    return number(tok.text,tok,max);
  }
  isCall(name) { return this.peek() === name && this.tokens[this.pos+1]?.text === '('; }
  list(fn, left = '(', right = ')') {
    this.need(left);
    const result = [];
    if (!this.eat(right)) {
      do { result.push(fn()); } while (this.eat(',') && this.peek() !== right);
      this.need(right);
    }
    return result;
  }
  name() {
    const at = this.take();
    if (!namePattern.test(at.text)) syntax(at,'这里应写名字');
    if (at.text.length > 96) limit('名字过长', at);
    return at.text;
  }
  done() {
    if (!this.peek()) return;
    if (/^[∘@]/u.test(this.peek())) syntax(this.at(), '请用括号指定复合顺序，基本演算没有预设结合律');
    syntax(this.at(), '此处多出「' + this.at().text + '」');
  }
  atom(depth) {
    if (depth > LIMITS.depth) limit('括号或运算嵌套过深',this.at());
    const at = this.at();
    if (this.eat('(')) {
      const t = this.term(depth + 1);
      this.need(')');
      return t;
    }
    const name = this.name();
    if (unaryNames.has(name) && this.eat('(')) {
      const arg = this.term(depth + 1);
      const count = this.eat(',') ? this.param('times') : 1;
      this.need(')');
      return {kind:unaryNames.get(name),arg,count,at};
    }
    if (name === 'compose' && this.eat('(')) {
      const begin=this.pos-2
      const y = this.term(depth + 1);
      this.need(',');
      const right=this.pos
      const x = this.term(depth + 1);
      const end=this.pos
      const k = this.eat(',') ? this.param('axis') : 1;
      this.need(')');
      // Retain the parentheses around the surviving input, including for
      // multiline terms. Nested deletions are combined by the caller.
      if(k===0)this.zeroCuts?.push([begin,begin+1],[begin+2,right],[end,this.pos-1])
      return {kind:'M',y,k,x,at};
    }
    if (['s','t','I'].includes(name) && (this.peek() === '(' || this.peek() === '^' ||
        /^[⁰¹²³⁴⁵⁶⁷⁸⁹]/u.test(this.peek()))) {
      let count = 1;
      if (this.eat('^')) {
        const n = this.take();
        count = number(n.text,n);
      } else if (this.peek() !== '(') {
        const n = this.take();
        count = number(toDigits(n.text),n);
      }
      this.need('(');
      const arg = this.term(depth+1);
      this.need(')');
      return {kind:name,count,arg,at};
    }
    if (this.peek() === '(') {
      const named = ['=',':='].includes(this.tokens[this.pos+2]?.text);
      if (named) this.need('(');
      const args = named ? this.bindings(depth+1) : this.list(() => this.term(depth+1));
      return {kind:'call',name,args,named,at};
    }
    return {kind:'name',name,at};
  }
  term(depth = 0) {
    const begin=this.pos
    const y = this.atom(depth);
    if (!/^[∘@]/u.test(this.peek())) return y;
    const at = this.take();
    const k = number(toDigits(at.text.slice(1).replace(/^_/,'')) || '1',at);
    if(k===0)this.zeroCuts?.push([begin,this.pos])
    const x = this.atom(depth);
    if (/^[∘@]/u.test(this.peek())) this.done();
    return {kind:'M',y,k,x,at};
  }
  judgment() {
    const marker = this.peek();
    if (['boundary','parallel','reverse','frame','formed','hasArrow'].includes(marker) && this.isCall(marker)) {
      this.take(); this.need('(');
      const a = this.term();
      if (marker === 'formed') { this.need(')'); return {op:'formed',a}; }
      this.need(',');
      const b = this.term();
      if (marker==='hasArrow'){this.need(')');return {op:marker,a,b}}
      if (marker === 'boundary' || marker === 'frame') {
        this.need(',');
        const c = this.term();
        let k = 1;
        if (marker === 'frame') { this.need(','); k = this.param('dim',LIMITS.axis-1); }
        this.need(')');
        return {op:marker === 'frame' ? 'frame' : 'type',a,b,c,k};
      }
      const k = this.eat(',') ? this.param('axis') : 1;
      this.need(')');
      return {op:marker,a,b,k};
    }
    if (['frame','parallel','reverse'].includes(marker) &&
        /^[0-9]+$/.test(this.tokens[this.pos+1]?.text || '')) {
      this.take();
      const tok = this.take(), k = number(tok.text,tok,LIMITS.axis - (marker === 'frame' ? 1 : 0));
      const a = this.term();
      if (marker === 'frame') {
        this.need(':');
        const b = this.term();
        this.need('->');
        return {op:marker,k,a,b,c:this.term()};
      }
      this.need(',');
      return {op:marker,k,a,b:this.term()};
    }
    const a = this.term();
    if (this.eat(':')) {
      const b = this.term();
      this.need('->');
      return {op:'type',a,b,c:this.term()};
    }
    if (this.eat('||')) return {op:'parallel',a,b:this.term()};
    if (this.eat('=')) return {op:'equal',a,b:this.term()};
    if (this.eat('↓')) return {op:'formed',a};
    syntax(this.at(),'请写 a == b，或使用 boundary、parallel、reverse、frame、formed');
  }
  axis() {
    const tok = this.take(), k = number(tok.text,tok,LIMITS.cylinder);
    if (!k) syntax(tok,'比较筒的阶数必须为正');
    return k;
  }
  proof(depth = 0) {
    if (depth > LIMITS.depth) limit('证明项嵌套过深',this.at());
    const at = this.at(), rule = this.name();
    if (!this.eat('(')) return {rule:'ref',name:rule,at};
    const args = [];
    let k = 1;
    const sub = () => this.proof(depth+1);
    switch (rule) {
      case 'refl': case 'sourceIdentity': case 'targetIdentity':
      case 'sourceGlobular': case 'targetGlobular':
        args.push(this.term());
        break;
      case 'symm': case 'mapSource': case 'mapTarget': case 'mapIdentity':
        args.push(sub());
        break;
      case 'given': case 'auto': case 'sourceCompose': case 'targetCompose':
        args.push(this.term()); this.need(','); args.push(this.term());
        break;
      case 'trans': case 'mapCompose':
        args.push(sub()); this.need(','); args.push(sub());
        break;
      default:
        if (this.peek() !== ')' && !['=',':='].includes(this.tokens[this.pos+1]?.text))
          syntax(at,'调用已证定理请写 ' + rule + '(x=...)，并检查规则名');
        return {rule:'lemma',name:rule,args:this.bindings(),at};
    }
    if (rule.endsWith('Compose') && this.eat(',')) k = this.param('axis');
    this.need(')');
    return {rule,args,k,at};
  }
  bindings(depth = 0) {
    const args = [];
    if (!this.eat(')')) {
      do {
        const key = this.name();
        this.assign();
        const t=this.at();
        if(/^[0-9]+$/.test(t.text))args.push([key,{kind:'length',value:number(this.take().text,t),at:t}]);
        else args.push([key,this.term(depth)]);
      } while (this.eat(',') && this.peek() !== ')');
      this.need(')');
    }
    return args;
  }
  positions(k, node) {
    this.need('[');
    const items = [];
    for (let i = 0; i < 2*k-1; i++) {
      if (this.peek() === ']') syntax(this.at(),'第 ' + k + ' 轴需要 ' + (2*k-1) + ' 个协调位置');
      if (i) this.need(',');
      items.push(node ? this.name() : this.term());
    }
    this.need(']');
    return items;
  }
  state() {
    const name = this.name();
    if (this.at().text === '=') return this.node(name);
    this.need(':');
    const x = this.term();
    this.need('|');
    let same = null;
    if (this.eat('same')) { same = this.term(); this.need('|'); }
    const sides = [];
    do {
      const tok = this.take(), side = tok.text;
      if (!['L','R'].includes(side) || sides.some(s => s.side === side))
        syntax(tok,'每侧用 L 或 R 标记，且只能出现一次');
      const k = this.axis(), y = same || this.term();
      sides.push({side,k,y,targets:this.positions(k,true)});
    } while (this.eat('|'));
    if (same && sides.length !== 2) syntax(this.at(),'共用候选要求同时给出 L 和 R 两侧');
    return {kind:'state',name,x,same:Boolean(same),sides};
  }
  node(name) {
    this.assign(); this.need('node'); this.need('(');
    const x = this.term(), keys = new Set(), sides = [];
    let same = null, axis = 1;
    while (this.eat(',') && this.peek() !== ')') {
      const tok = this.at(), key = this.name();
      if (keys.has(key)) syntax(tok,'重复的 node 参数「' + key + '」');
      keys.add(key);
      this.assign();
      if (key === 'same') same = this.term();
      else if (key === 'axis') axis = this.axis();
      else if (key === 'left' || key === 'right') {
        const explicit = this.eat('side');
        let y = null, k = null;
        if (explicit) {
          this.need('(');
          if (this.peek() !== '[') { y = this.term(); this.need(','); }
        }
        const targets = this.list(() => this.name(),'[',']');
        if (explicit) {
          if (this.eat(',')) {
            if (this.eat('axis')) this.assign();
            k = this.axis();
          }
          this.need(')');
        }
        sides.push({side:key === 'left' ? 'L' : 'R',k,y,targets});
      } else syntax(tok,'node 支持 same、axis、left 和 right');
    }
    this.need(')');
    if (!sides.length) syntax(this.at(),'node 至少需要 left 或 right');
    if (same && sides.length !== 2) syntax(this.at(),'共用候选必须同时给出 left 和 right');
    for (const s of sides) {
      if (s.y && same) syntax(this.at(),'共用 same 时不重复指定侧候选');
      if (!same && !s.y) syntax(this.at(),'请用 side(y, [...]) 指定侧候选，或用 same 指定共用候选');
      if (keys.has('axis') && s.k !== null) syntax(this.at(),'同一轴数不能同时由 node 和 side 指定');
      s.y ??= same;
      s.k ??= axis;
      if (s.targets.length !== 2*s.k-1)
        syntax(this.at(),'第 ' + s.k + ' 轴需要 ' + (2*s.k-1) + ' 个后继状态');
    }
    return {kind:'state',name,x,same:Boolean(same),sides};
  }
  callHasComma() {
    let depth = 0;
    for (const {text} of this.tokens.slice(this.pos)) {
      if (text === '(') depth++;
      if (text === ')' && --depth === 0) return false;
      if (text === ',' && depth === 1) return true;
    }
    return false;
  }
  read(inTree) {
    if (this.eat('}')) return {kind:'end',braces:true};
    if (this.peek() === 'end' && this.tokens.length === 1) { this.take(); return {kind:'end'}; }
    if (inTree) return this.state();
    const short = this.tokens[1]?.text === ':';
    const kind = short ? 'arrow' : normalize(this.take().text);
    switch (kind) {
      case 'import': return {kind,name:this.name()};
      case 'cell': {
        const names = [this.name()];
        while (this.peek()) { this.eat(','); names.push(this.name()); }
        return {kind,names};
      }
      case 'arrow': {
        const name = this.name();
        this.need(':');
        const s = this.term();
        this.need('->');
        return {kind,name,s,t:this.term()};
      }
      case 'assume': {
        const a = this.term();
        this.need('=');
        return {kind,a,b:this.term()};
      }
      case 'let': {
        const name = this.name(), names = [name];
        while (this.eat(',')) names.push(this.name());
        this.assign();
        if (this.isCall('cell') || this.isCall('cells')) {
          if (this.take().text === 'cell' && names.length !== 1) syntax(this.at(),'多名声明请用 cells()');
          this.need('('); this.need(')');
          return {kind:'cell',names};
        }
        if (names.length !== 1) syntax(this.at(),'多名声明只接受 cells()');
        if(this.isCall('findArrow')&&!this.customFinder) {
          this.take();this.need('(');
          const a=this.term();this.need(',');
          const b=this.term();this.need(')');
          return {kind:'findArrow',name,a,b};
        }
        if (this.isCall('arrow') || (this.isCall('bridge') && !this.customBridge)) {
          const mode=normalize(this.take().text); this.need('(');
          const s = this.term(); this.need(',');
          const t = this.term(); this.need(')');
          return {kind:mode,name,s,t};
        }
        return {kind,name,a:this.term()};
      }
      case 'check': {
        const a = this.term();
        this.eat('↓');
        return {kind,a};
      }
      case 'have': {
        const name = this.name();
        this.assign();
        return {kind,name,proof:this.proof()};
      }
      case 'prove': case 'show': {
        const goal = this.judgment();
        const proof = this.eat('by') ? this.proof() : null;
        if (proof && goal.op !== 'equal') syntax(proof.at,'by 接受同余证明，请把源与靶分别写成等式');
        return {kind,goal,proof};
      }
      case 'findArrow': case 'noArrow': case 'classifyArrow': {
        this.need('(');
        const a=this.term(); this.need(',');
        const b=this.term(); this.need(')');
        return {kind,a,b};
      }
      case 'classify': case 'separate': case 'compare': {
        if (this.peek() === '(' && this.callHasComma()) {
          this.need('(');
          const a = this.term(); this.need(',');
          const b = this.term(); this.need(')');
          return {kind,a,b};
        }
        const a = this.term();
        this.need(kind === 'separate' ? '!=' : ',');
        return {kind,a,b:this.term()};
      }
      case 'scan': {
        const params=this.list(()=>this.name());
        this.need('{');
        return {kind,params,ruler:params,braces:true};
      }
      case 'solve': {
        const params=this.list(()=>this.name());
        this.need('{');
        return {kind,params,braces:true};
      }
      case 'require':return {kind,goal:this.judgment()};
      case 'def': {
        const at = this.at(), name = this.name();
        if (reservedTerms.has(normalize(name))) syntax(at,'定义不能覆盖内置运算「' + name + '」');
        const params = this.list(() => this.name());
        this.need('{');
        return {kind,name,params,braces:true};
      }
      case 'return': return {kind,a:this.term()};
      case 'family': {
        const name=this.name(),params=this.list(()=>this.name());
        const varying=this.eat('varying');
        if (!varying) this.need('along');
        const ruler=this.list(()=>{
          if(this.eat('1'))return 1;
          const at=this.at(),n=this.name();
          if(['times','axis','dim'].includes(n))
            syntax(at,'间隔名与内置记法重复「'+n+'」');
          return n;
        });
        this.need('{');
        return {kind,name,params,ruler,varying:!!varying,braces:true};
      }
      case 'theorem': {
        const name = this.name();
        const params = this.peek() === '(' ? this.list(() => this.name()) : [];
        return {kind,name,params,braces:this.eat('{')};
      }
      case 'tree': return {kind,name:this.name(),braces:this.eat('{')};
      case 'standard': {
        const oldAxis = /^[0-9]+$/.test(this.peek()) ? this.axis() : null;
        const name = this.name();
        let k = oldAxis ?? 1;
        if (oldAxis === null && this.eat('(')) {
          this.need('axis'); this.assign(); k = this.axis(); this.need(')');
        }
        return {kind,k,name,braces:this.eat('{')};
      }
      case 'apply': {
        const name = this.name();
        this.need('(');
        return {kind,name,args:this.bindings()};
      }
      case 'cylinder': {
        if (this.eat('(')) {
          const a = this.term(); this.need(',');
          const b = this.term(); this.need(',');
          const cells = this.list(() => this.term(),'[',']');
          let k = 1;
          if (this.eat(',')) {
            if (this.eat('axis')) this.assign();
            k = this.axis();
          }
          this.need(')');
          if (cells.length !== 2*k-1) syntax(this.at(),'第 ' + k + ' 轴需要 ' + (2*k-1) + ' 个协调位置');
          return {kind,k,a,b,cells};
        }
        const k = this.axis(), a = this.term();
        this.need('=>');
        return {kind,k,a,b:this.term(),cells:this.positions(k,false)};
      }
      default: syntax(this.tokens[0],'未知指令「' + kind + '」。用 let x = cell() 声明名字，用 prove 检查判断');
    }
  }
}

export function* logicalLines(source) {
  if (typeof source !== 'string') throw new Issue('syntax','源码必须是文本');
  if (source.length > LIMITS.source) limit('源码超过 ' + LIMITS.source + ' 个字符');
  const lines = source.split(/\r\n?|\n/u);
  if (lines.length > LIMITS.lines) limit('源码超过 ' + LIMITS.lines + ' 行');
  let count = 0;
  const stack = [];
  let tokens = [];
  for (const [n, raw] of lines.entries()) {
    const next = scan(raw,n+1);
    count += next.length;
    if (count > LIMITS.tokens) limit('符号数量超过上限', {line:n+1});
    for (const t of next) {
      if (t.text === '(' || t.text === '[') stack.push(t);
      if (t.text === ')' || t.text === ']') {
        if (stack.pop()?.text !== (t.text === ')' ? '(' : '[')) syntax(t,'括号不匹配');
      }
      tokens.push(t);
    }
    if (stack.length || !tokens.length) continue;
    if (tokens.at(-1).text === ';') tokens.pop();
    if (!tokens.length) continue;
    const line = tokens[0].line, reader = new Line(raw,n+1,tokens);
    yield {reader,line,last:n+1,column:tokens[0].column,raw:lines.slice(line-1,n+1).join('\n').trim()};
    tokens = [];
  }
  if (stack.length) syntax(stack.at(-1),'括号未闭合');
}

export function* parse(source) {
  let inTree = false, block = null, customBridge = false, customFinder = false;
  for (const {reader,...location} of logicalLines(source)) {
    const {tokens} = reader;
    reader.ruler=block?.ruler;
    reader.customBridge=customBridge;
    reader.customFinder=customFinder;
    const stmt = reader.read(inTree);
    reader.done();
    if (stmt.kind==='def' && stmt.name==='bridge') customBridge=true;
    if (stmt.kind==='def' && stmt.name==='findArrow') customFinder=true;
    if(block?.kind==='scan'&&!['classify','classifyArrow','end'].includes(stmt.kind))
      syntax(tokens[0],'scan 内只接受一项 classify 或 classifyArrow');
    if(block?.kind==='solve'&&!['require','end'].includes(stmt.kind))
      syntax(tokens[0],'solve 内只允许列出 require');
    if(block?.kind!=='solve'&&stmt.kind==='require')
      syntax(tokens[0],'require 须写在 solve 内');
    if (['def','theorem','family','tree','standard','solve','scan'].includes(stmt.kind)) {
      if (block) syntax(tokens[0],'不能嵌套声明块');
      block = {kind:stmt.kind,braces:stmt.braces,at:tokens[0],ruler:stmt.ruler};
      inTree = stmt.kind === 'tree' || stmt.kind === 'standard';
    } else if (stmt.kind === 'end') {
      if (!block || Boolean(stmt.braces) !== block.braces) syntax(tokens[0],'声明块的结束符不匹配');
      inTree = false; block = null;
    }
    yield {...stmt,...location};
  }
  if (block) syntax(block.at,'声明块尚未结束，请补写 ' + (block.braces ? '}' : 'end'));
}
