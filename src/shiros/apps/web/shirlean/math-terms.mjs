// Input is a small expression grammar, never evaluated as JavaScript.
import { propose, verifyPath } from './tree-proof.mjs';

const ARITY = new Map([['sub',2], ['sum',2], ['sum2',2], ['r',1], ['t',1], ['u',1]]);

export function parseProblem(input) {
  if (typeof input !== 'string' || !input.trim()) throw Error('请写出 left 和 right 两个表达式。');
  if (input.length > 32768) throw Error('输入超过 32,768 个字符。请拆分为较小的问题。');
  const text = input.trim().replace(/^\uFEFF/u,'');
  if (text.startsWith('{')) {
    try { return JSON.parse(text); }
    catch { throw Error('问题文件不是完整的 JSON。需要包含 left、right 两棵树。'); }
  }
  const token = /(?:\s+|\/\/[^\n]*|#[^\n]*)+|[A-Za-z_][A-Za-z_0-9]*|./gyu;
  const tokens = [];
  for (const m of text.matchAll(token)) {
    if (!/^(?:\s|#|\/\/)/u.test(m[0])) tokens.push([m[0],m.index]);
  }
  let pos = 0;
  function fail(message) {
    const loc = text.slice(0,tokens[pos]?.[1] ?? text.length).split('\n');
    throw Error(`第 ${loc.length} 行，第 ${loc.at(-1).length+1} 列。${message}`);
  }
  function peek() { return tokens[pos]?.[0]; }
  function take(value) {
    if (peek() !== value) fail(`这里需要 ${value}。`);
    pos++;
  }
  function expression(depth = 0) {
    if (depth > 256) fail('嵌套超过 256 层。');
    const name = peek();
    if (name === 'x' || name === 'O') { pos++; return name; }
    if (!ARITY.has(name)) fail('可用 x、O、sum、sum2、sub、r、t、u。');
    pos++;
    take('(');
    const tree = [name === 'sum' ? '+1' : name === 'sum2' ? '+2' : name, expression(depth + 1)];
    if (ARITY.get(name) === 2) { take(','); tree.push(expression(depth + 1)); }
    take(')');
    return tree;
  }
  const p = {};
  for (let i=0; i<2; i++) {
    const key = peek();
    if (!['left','right'].includes(key) || Object.hasOwn(p,key)) fail('各写一次 left = 和 right =。');
    pos++;
    take('=');
    p[key] = expression();
    if (peek() === ';') pos++;
  }
  if (pos < tokens.length) fail('右端后还有多余文字。');
  return p;
}

// Checks include the statement of the problem and the endpoints of every step.
// The extra arrow at each step is a declared comparison of SM5.6.
export function runProblem(input, check, replay) {
  const problem = parseProblem(input);
  const certificate = propose(problem);
  if (certificate.steps.length > 1024) throw Error('折线超过工作台单次可核验的 1,024 步，建议拆分后重试。');
  const sources = [];
  let length = 0;
  const { documents, judgments } = verifyPath(problem, certificate, check, replay, undefined, (i, source) => {
    length += source.length;
    if (length > 8*1024*1024) throw Error('原稿合计超过工作台限额，建议分段检查。');
    sources[i] = source;
  });
  return { ok:true, problem, certificate, documents, judgments, sources };
}
