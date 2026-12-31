import {inputRequire,inputPoint,inputHeader,inputOperator,inputCapacity,scanInput,renderInput} from './orbit-input-syntax.mjs';

export function isOrbitInputSource(source) {
  return inputHeader(source);
}

function readSource(source) {
  const doc=scanInput(source);
  const {rows,physical,end}=doc;
  let cursor=0,termCount=0;
  const current=()=>rows[cursor];
  const peek=()=>current()?.peek();
  function read(key) {
    const row=current();
    inputRequire(row,end,'缺少「'+key+'」');
    row.need(key);
    cursor++;
    return row;
  }
  const header=read('orbitInput');
  inputRequire(inputHeader(source),header.loc,'请以 orbitInput 和问题类别开始');
  const modeAt=header.at(),mode=header.name();
  const compare=mode==='full' || mode==='ordinary';
  inputRequire(compare || mode==='minimum' || mode==='member',modeAt,
    'orbitInput 后应写 full、ordinary、minimum 或 member');
  const refs={A:header.name()};
  if (compare) {
    header.need('<=');
    const at=header.at();
    refs.B=header.name();
    inputRequire(refs.A!==refs.B,at,'两张表需要不同的标题');
  }
  header.done();
  const locations={header:header.loc};

  function table(key) {
    const start=read('table'),title=start.at();
    inputRequire(start.name()===refs[key],title,'此处需要表「'+refs[key]+'」');
    start.need('{');
    start.done();
    const loc={header:start.loc,names:[],s:[],t:[],I:[],compositions:[],terms:[],lets:[],
      fields:{s:[],t:[],I:[],compositions:[],terms:[]}};
    locations[key]=loc;
    const ids=new Map(),bindings=new Map(),slots=new Set();
    const p={names:[],s:[],t:[],I:[],compositions:[],terms:[]};
    while (peek()==='name') {
      const row=read('name');
      do {
        const at=row.at(),label=row.name();
        inputRequire(!ids.has(label),at,'表值「'+label+'」重复声明');
        ids.set(label,p.names.length);
        p.names.push(label);
        loc.names.push(inputPoint(at));
      } while (row.eat(','));
      row.done();
    }
    inputRequire(ids.size,current()?.loc ?? end,'有限表至少需要一个表值，请先写 name');

    // Only table names may occur in an operation record. The kernel checks
    // the actual inverse, face, square and compatibility equations.
    while (inputOperator(peek())) {
      const row=current();
      cursor++;
      const head=row.at(),op=row.call();
      const yAt=row.at(),y=row.lookup(ids);
      if (op==='compose') {
        row.need(',');
        const xAt=row.at(),x=row.lookup(ids);
        const {at,value:k}=row.eat(',')?row.param('axis',true):{at:head,value:1};
        row.need(')');
        row.need('=');
        const uAt=row.at(),u=row.lookup(ids);
        row.done();
        const slot=k+'/'+y+'/'+x;
        inputRequire(!slots.has(slot),head,'同一轴上同一对输入只能有一条复合记录');
        slots.add(slot);
        p.compositions.push([k,y,x,u]);
        loc.compositions.push(row.loc);
        loc.fields.compositions.push([at,yAt,xAt,uAt].map(t=>inputPoint(t)));
      } else {
        row.need(')');
        row.need('=');
        const uAt=row.at(),u=row.lookup(ids);
        row.done();
        inputRequire(!Object.hasOwn(p[op],y),yAt,'同一输入的这项一元运算已经给出');
        p[op][y]=u;
        loc[op][y]=row.loc;
        loc.fields[op][y]=[inputPoint(yAt),inputPoint(uAt)];
      }
    }
    inputRequire(peek()!=='name',current()?.loc ?? end,'请先声明全部表值，再列运算记录');
    for (const op of ['s','t','I']) {
      for (let i=0;i<p.names.length;i++) {
        const call=(op==='I'?'identity':op)+'('+p.names[i]+')';
        inputRequire(Object.hasOwn(p[op],i),loc.names[i],'表值「'+p.names[i]+'」缺少 '+call+' 的记录');
      }
    }

    function emit(data,location,fields) {
      inputCapacity(++termCount,location);
      loc.terms.push(location);
      loc.fields.terms.push(fields.map(t=>inputPoint(t)));
      p.terms.push(data);
      return p.terms.length-1;
    }

    // Postorder gives earlier operands. Only a let explicitly shares a term.
    // No composition is folded, including a zero-axis comparison of two inputs.
    function term(row) {
      if (row.eat('(')) {
        const index=term(row);
        row.need(')');
        return index;
      }
      const at=row.at();
      if (row.at(1).text!=='(') {
        const name=row.name();
        if (bindings.has(name)) return bindings.get(name);
        inputRequire(ids.has(name),at,'本表没有此前已声明的表值或子项「'+name+'」');
        return emit(['name',ids.get(name)],inputPoint(at),[at,at]);
      }
      const op=row.call();
      const yAt=row.at(),y=term(row);
      if (op==='compose') {
        row.need(',');
        const xAt=row.at(),x=term(row);
        const axis=row.eat(',')?row.param('axis',false):{at,value:1};
        const last=row.at().line;
        row.need(')');
        return emit([op,axis.value,y,x],inputPoint(at,last),[at,axis.at,yAt,xAt]);
      }
      const count=row.eat(',')?row.param('times',true):{at,value:1};
      const last=row.at().line;
      row.need(')');
      inputCapacity(termCount+count.value,count.at);
      let index=y;
      for(let i=0;i<count.value;i++) index=emit([op,index],inputPoint(at,last),[at,yAt]);
      return index;
    }

    while (peek()==='let') {
      const row=read('let'),at=row.at(),label=row.name();
      inputRequire(!ids.has(label) && !bindings.has(label),at,'「'+label+'」已经是本表的表值或子项');
      row.need('=');
      const index=term(row);
      row.done();
      bindings.set(label,index);
      loc.lets.push({name:label,index,...row.loc});
    }
    const root=read('root'),at=root.at();
    loc.root=root.loc;
    const index=term(root);
    root.done();
    if (index!==p.terms.length-1) {
      // Reusing an older binding must not turn a later let into the root.
      const data=p.terms[index].slice();
      emit(data,inputPoint(at,root.loc.last),data.map(()=>at));
    }
    read('}').done();
    return p;
  }

  const question={mode,A:table('A')};
  if (compare) question.B=table('B');
  if (mode==='member') {
    const start=read('sequence');
    start.need('{');
    start.done();
    const loc={header:start.loc};
    locations.sequence=loc;
    for (const key of ['prefix','block']) {
      const row=read(key),list=row.list(key==='block');
      loc[key]=row.loc;
      loc[key+'Axes']=list.positions;
      question[key]=list.values;
    }
    const step=read('step');
    loc.step=inputPoint(step.at());
    question.step=step.number();
    step.done();
    read('}').done();
  }
  inputRequire(!current(),current()?.loc ?? end,'问题的全部声明已经给出，此处不能添加其他指令');
  const {line,last}=header.loc;
  return {doc,data:{kind:'orbit-input',source,question,problem:question,refs,locations,
    first:line,line,raw:physical.slice(line-1,last).join('\n')}};
}

export function parseOrbitInputSource(source) {
  return readSource(source).data;
}

export function formatOrbitInputSource(source) {
  return renderInput(readSource(source).doc);
}

export function orbitInputLocation(parsed,location) {
  const {table,field,index,subindex}=location ?? {},loc=parsed.locations;
  const valid=x=>Number.isSafeInteger(x) && x>=0;
  if (table==='A' || table==='B') {
    const t=loc[table];
    if (t && ['names','s','t','I','compositions','terms'].includes(field) && valid(index)) {
      if (valid(subindex) && field!=='names') {
        const at=t.fields[field][index]?.[subindex];
        if (at) return at;
      }
      return t[field][index] ?? t.header;
    }
    if (t && field==='root') return t.root;
  }
  if (loc.sequence && ['prefix','block','step'].includes(field)) {
    if (valid(index) && field!=='step') return loc.sequence[field+'Axes'][index] ?? loc.sequence[field];
    return loc.sequence[field];
  }
  return loc.header;
}
