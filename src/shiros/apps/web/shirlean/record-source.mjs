// The grammar binds labels but does not certify a single judgment.
// This module is shared by the editor, producer and replay-only entry point.
import {recordHeader,recordRows,renderRecordRows,recordBuiltin,recordRule,recordTerm,recordRequire} from './record-syntax.mjs';

export function isRecordSource(source) {
  return recordHeader(source);
}

function parseText(source) {
  const text=recordRows(source);
  const {rows,physical,end}=text;
  let index=0;
  const current=()=>rows[index];
  const peek=()=>current()?.peek();
  function read(head) {
    const row=current();
    recordRequire(row,end,'缺少「'+head+'」');
    row.need(head);
    index++;
    return row;
  }
  const close=()=>read('}').done();
  const header=read('eliminate');
  recordRequire(recordHeader(source),header.loc,'eliminate 后需要空格和演算类别');
  const mode=header.name();
  recordRequire(mode==='bottomless' || mode==='graded',header.loc,'演算类别应为 bottomless 或 graded');
  const graded=mode==='graded';
  const target=header.eat('to') ? header.integer() : 0;
  header.done();

  const locations={header:header.loc,names:[],assumptions:[],symbols:[],lines:[]};
  const problem={mode,target,names:[],assumptions:[],symbols:[],lines:[]};
  if (graded) problem.dims=[];
  const globals=new Map(), symbols=new Map();
  function declarations(row,scope,dims,formal=false) {
    do {
      const token=row.at(), key=row.name();
      recordRequire(!scope.has(key),token,'重复声明「'+key+'」');
      scope.set(key,formal?scope.size:key);
      if (graded) {
        row.need(':');
        dims.push(row.integer());
      } else {
        recordRequire(row.peek()!==':',row.at(),'bottomless 模式不声明层号');
      }
      if (!formal) {
        problem.names.push(key);
        locations.names.push({line:token.line,column:token.column,last:token.line});
      }
    } while (row.eat(','));
  }
  while (peek()==='name') {
    const row=read('name');
    declarations(row,globals,problem.dims);
    row.done();
  }

  function equation(row,scope) {
    const a=recordTerm(row,scope);
    row.need('==');
    const b=recordTerm(row,scope);
    row.done();
    return [a,b];
  }
  while (peek()==='assume') {
    const row=read('assume');
    problem.assumptions.push(equation(row,globals));
    locations.assumptions.push(row.loc);
  }

  function proof(scope,where,strict=false) {
    const refs=new Map(), lines=[];
    while (peek()==='have') {
      const row=read('have'), at=row.at(), label=row.name();
      recordRequire(!refs.has(label),at,'推导行「'+label+'」已经命名');
      row.need('=');
      const rule=recordRule(row,scope,symbols,refs,strict);
      refs.set(label,lines.length);
      lines.push(rule);
      where.push(row.loc);
    }
    return {lines,refs};
  }

  while (peek()==='comparison') {
    const start=read('comparison'), at=start.at(), label=start.name();
    recordRequire(!recordBuiltin(label),at,'比较符号不能覆盖内置运算或判断');
    recordRequire(!symbols.has(label),at,'比较符号「'+label+'」已经声明');
    const scope=new Map(), dims=[];
    start.need('(');
    declarations(start,scope,dims,true);
    start.need(')');
    start.need('{');
    start.done();
    const loc={...start.loc,conditions:[],strict:[],admit:[]};
    const symbol={arity:scope.size,conditions:[]};
    if (graded) symbol.dims=dims;
    while (peek()==='require') {
      const row=read('require');
      const pair=equation(row,scope);
      for (const term of pair) {
        if (!Array.isArray(term)) continue;
        const d=term[0];
        for (let x=term;Array.isArray(x);x=x[1]) {
          recordRequire((d==='s' || d==='t') && x[0]===d,row.loc,'边界条件的每端只能是位置或同一方向的迭代面');
        }
      }
      symbol.conditions.push(pair);
      loc.conditions.push(row.loc);
    }
    const endpoints=read('endpoints');
    loc.endpoints=endpoints.loc;
    symbol.u=recordTerm(endpoints,scope,symbols);
    endpoints.need('->');
    symbol.v=recordTerm(endpoints,scope,symbols);
    endpoints.done();

    const strict=read('strict');
    loc.strictHeader=strict.loc;
    if (strict.eat('{')) {
      strict.done();
      const block=proof(scope,loc.strict,true);
      recordRequire(block.lines.length,strict.loc,'严格推导至少需要一行');
      symbol.strict=block.lines;
      close();
    } else {
      const option=strict.name();
      recordRequire(['basic','leftUnit','rightUnit'].includes(option),strict.loc,
        'strict 后应给出 basic、leftUnit、rightUnit 或严格推导块');
      strict.done();
      symbol.strict=option;
    }

    if (peek()==='admit') {
      const admit=read('admit');
      loc.admitHeader=admit.loc;
      admit.need('{');
      admit.done();
      // The kernel's presentation for this block calls the i-th slot p<i>.
      const local=new Map(Array.from(scope,([key,i])=>[key,'p'+i]));
      const block=proof(local,loc.admit);
      const result=read('return');
      const refs=[];
      for (let i=0;i<4;i++) {
        if (i) result.need(',');
        refs.push(result.lookup(block.refs,'准入推导行'));
      }
      result.done();
      loc.return=result.loc;
      symbol.admit={lines:block.lines,refs};
      close();
    }
    close();
    // The index is not visible in its own endpoints or admission certificate.
    symbols.set(label,{index:problem.symbols.length,arity:scope.size,conditions:symbol.conditions.length});
    problem.symbols.push(symbol);
    locations.symbols.push(loc);
  }

  const main=proof(globals,locations.lines);
  problem.lines=main.lines;
  const goal=read('show');
  locations.goal=goal.loc;
  const term=()=>recordTerm(goal,globals,symbols);
  if (goal.peek()==='ok' && goal.at(1).text===undefined) {
    goal.need('ok');
    recordRequire(!main.lines.length,goal.loc,'show ok 只检查呈示和指标表，不能带主推导');
    problem.goal=['ok'];
  } else {
    recordRequire(main.lines.length,goal.loc,'形成或同余目标需要主推导行');
    if (goal.peek()==='formed' && goal.at(1).text==='(') {
      goal.need('formed');
      goal.need('(');
      problem.goal=['formed',term()];
      goal.need(')');
    } else {
      const a=term();
      goal.need('==');
      problem.goal=['eq',a,term()];
    }
  }
  goal.done();
  recordRequire(!current(),current()?.loc,'show 必须是最后一条指令');
  const {line,last}=goal.loc;
  return {text,data:{
    kind:'eliminate',source,problem,first:header.loc.line,line,
    raw:physical.slice(line-1,last).join('\n'),locations,
    refs:{names:[...globals.keys()],symbols:[...symbols.keys()],lines:[...main.refs.keys()]}
  }};
}

export function parseRecordSource(source) {
  return parseText(source).data;
}

export function formatRecordSource(source) {
  return renderRecordRows(parseText(source).text);
}
