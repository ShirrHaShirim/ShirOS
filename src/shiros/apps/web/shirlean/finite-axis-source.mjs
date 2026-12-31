import {axisHeader, axisRequire, axisTerm, scanAxisSource, printAxisSource} from './finite-axis-syntax.mjs';

export function isFiniteAxisSource(source) {
  return axisHeader(source);
}

function readFiniteAxis(source) {
  const doc=scanAxisSource(source);
  const {rows,physical,end}=doc;
  let cursor=0;
  const current=()=>rows[cursor];
  const peek=()=>current()?.peek();
  function read(key) {
    const row=current();
    axisRequire(row,end,'缺少「'+key+'」');
    row.need(key);
    cursor++;
    return row;
  }
  const header=read('decide');
  axisRequire(axisHeader(source),header.loc,'请以 decide substitution 或 decide exponent 开始');
  const goal=header.at(), kind=header.name();
  const substitution=kind==='substitution';
  axisRequire(substitution || kind==='exponent',goal,'decide 后应写 substitution 或 exponent');
  const left=header.name();
  header.need(substitution ? '->' : '^');
  const rightAt=header.at(), right=header.name();
  axisRequire(left!==right,rightAt,'源表和目标表需要不同的标题，表内名字可以相同');
  const refs=substitution ? {X:left,Y:right} : {X:right,Y:left};
  let mode, limit=null;
  if (substitution) {
    header.need('axes');
    if (!header.eat('all')) limit=header.number();
    mode=(limit===0 || limit===1) ? 'first' : 'unary';
  } else {
    header.need('in');
    const at=header.at(), category=header.name();
    axisRequire(category==='first' || category==='basic',at,'指数所在范畴应为 first 或 basic');
    mode=category==='first' ? 'exponent-first' : 'exponent-unary';
  }
  header.done();
  const locations={header:header.loc};

  function presentation(key) {
    const role=key==='X'?'source':'target';
    const start=read(role), at=start.at();
    axisRequire(start.name()===refs[key],at,'此处应声明 '+role+' '+refs[key]);
    if (key==='Y' && substitution && start.eat('unary')) mode='unary';
    start.need('{');
    const loc={header:start.loc,names:[],eqs:[]};
    locations[key]=loc;
    const names=new Set(), eqs=[];
    if (!start.eat('}')) {
      start.done();
      while (peek()==='name') {
        const row=read('name');
        do {
          const token=row.at(), name=row.name();
          axisRequire(!names.has(name),token,'本表重复声明「'+name+'」');
          names.add(name);
          loc.names.push({line:token.line,column:token.column,last:token.line});
        } while (row.eat(','));
        row.done();
      }
      while (peek()==='assume') {
        const row=read('assume');
        const a=axisTerm(row,names,doc);
        row.need('==');
        const b=axisTerm(row,names,doc);
        row.done();
        eqs.push([a,b]);
        loc.eqs.push(row.loc);
      }
      axisRequire(peek()!=='name',current()?.loc ?? end,'本表的 name 必须全部写在 assume 之前');
      read('}').done();
    } else start.done();
    return {names:[...names],eqs};
  }

  const X=presentation('X'), Y=presentation('Y');
  axisRequire(!current(),current()?.loc ?? end,'目标表结束后不能再添加指令');
  // Unsupported fragments must reach the checker with the original request
  // intact. The reader neither clamps limit nor asserts mathematical validity.
  const question={X,Y,mode,limit};
  const {line,last}=header.loc;
  return {doc,data:{
    kind:'finite-axis',source,question,problem:question,refs,locations,
    first:line,line,raw:physical.slice(line-1,last).join('\n')
  }};
}

export function parseFiniteAxisSource(source) {
  return readFiniteAxis(source).data;
}

export function formatFiniteAxisSource(source) {
  return printAxisSource(readFiniteAxis(source).doc);
}

export function finiteAxisLocation(parsed,location) {
  const {table,field,index}=location ?? {};
  if ((table==='X' || table==='Y') && (field==='names' || field==='eqs') &&
      Number.isSafeInteger(index) && index>=0) {
    const at=parsed.locations[table][field][index];
    if (at) return at;
  }
  return parsed.locations.header;
}
