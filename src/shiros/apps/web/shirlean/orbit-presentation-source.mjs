// The ordered declarations, not the pool of terms, determine when an
// equation is available. This module does not infer or check congruences.
import {inputRequire,inputPoint,inputCapacity,scanInput,renderInput} from './orbit-input-syntax.mjs';

export function isOrbitPresentationSource(source) {
  if (typeof source!=='string') return false;
  for (const raw of source.slice(0,65536).split(/\r\n?|\n/)) {
    const s=raw.trimStart();
    if (s && !/^(?:#|--|\/\/)/.test(s)) return /^orbitPresentation(?:[ \t]|$)/.test(s);
  }
  return false;
}

export function isFiniteExpSource(source) {
  if (typeof source!=='string') return false;
  for (const raw of source.slice(0,65536).split(/\r\n?|\n/)) {
    const s=raw.trimStart();
    if (s && !/^(?:#|--|\/\/)/.test(s)) return /^basicRepresentatives(?:[ \t]|$)/.test(s);
  }
  return false;
}

function readProgram(source,basic=false) {
  const doc=scanInput(source);
  const {rows,end,physical}=doc;
  let cursor=0,termCount=0;
  const current=()=>rows[cursor];
  const peek=()=>current()?.peek();
  const here=()=>current()?.loc ?? end;
  function read(keyword) {
    const row=current();
    inputRequire(row,end,'缺少「'+keyword+'」');
    row.need(keyword);
    cursor++;
    return row;
  }

  const header=read(basic?'basicRepresentatives':'orbitPresentation');
  let mode='representatives',compare=false;
  if(basic)inputRequire(isFiniteExpSource(source),header.loc,'请以 basicRepresentatives 和靶呈示名开始');
  else {
    inputRequire(isOrbitPresentationSource(source),header.loc,'请以 orbitPresentation 和问题类别开始');
    const modeAt=header.at();
    mode=header.name();
    compare=mode==='full' || mode==='ordinary';
    inputRequire(compare || ['replace','minimum','member'].includes(mode),modeAt,
      'orbitPresentation 后应写 replace、minimum、full、ordinary 或 member');
  }
  const refs={A:header.name()};
  if (compare) {
    header.need('<=');
    const at=header.at();
    refs.B=header.name();
    inputRequire(refs.A!==refs.B,at,'请为两个呈示选用不同的标题');
  }
  header.done();
  const locations={header:header.loc};

  function presentation(key) {
    const start=read('presentation'),title=start.at();
    inputRequire(start.name()===refs[key],title,'此处需要呈示「'+refs[key]+'」');
    start.need('{');
    start.done();
    const loc={header:start.loc,names:[],terms:[],declarations:[],lets:[],root:null,
      fields:{terms:[],declarations:[]}};
    locations[key]=loc;
    const p={names:[],terms:[],declarations:[],root:null};
    const ids=new Map(),bindings=new Map();

    function fresh(row) {
      const at=row.at(),name=row.name();
      inputRequire(!ids.has(name) && !bindings.has(name),at,'本呈示已经声明了「'+name+'」');
      return {at,name};
    }
    function declare(data,at,fields) {
      p.declarations.push(data);
      loc.declarations.push(at);
      loc.fields.declarations.push(fields.map(t=>inputPoint(t)));
    }
    function emit(data,at,last,fields) {
      inputCapacity(++termCount,at);
      loc.terms.push(inputPoint(at,last));
      loc.fields.terms.push(fields.map(t=>inputPoint(t)));
      p.terms.push(data);
      return p.terms.length-1;
    }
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
        inputRequire(ids.has(name),at,'本呈示此前没有声明名字或子项「'+name+'」');
        return emit(['name',ids.get(name)],at,at.line,[at,at]);
      }
      const op=row.call(),yAt=row.at(),y=term(row);
      if (op==='compose') {
        row.need(',');
        const xAt=row.at(),x=term(row);
        const k=row.eat(',')?row.param('axis',false):{at,value:1};
        const last=row.at().line;
        row.need(')');
        // In particular, both inputs of axis zero must reach the checker.
        return emit([op,k.value,y,x],at,last,[at,k.at,yAt,xAt]);
      }
      const count=row.eat(',')?row.param('times',true):{at,value:1};
      const last=row.at().line;
      row.need(')');
      inputCapacity(termCount+count.value,count.at);
      let index=y;
      for (let i=0;i<count.value;i++) index=emit([op,index],at,last,[at,yAt]);
      return index;
    }

    while (current() && !['root','}'].includes(peek())) {
      const head=current().at();
      if (peek()==='name') {
        const row=read('name');
        do {
          const {at,name}=fresh(row);
          const id=p.names.length;
          ids.set(name,id);
          p.names.push(name);
          loc.names.push(inputPoint(at));
          declare(['name',id],inputPoint(at),[head,at]);
        } while (row.eat(','));
        row.done();
      } else if (peek()==='let') {
        const row=read('let'),{name,at}=fresh(row);
        row.need('=');
        const rhs=row.at(),v=term(row);
        row.done();
        bindings.set(name,v);
        loc.lets.push({name,index:v,...row.loc});
        declare(['let',v],row.loc,[head,rhs]);
      } else if (peek()==='assume') {
        const row=read('assume'),lhs=row.at(),a=term(row);
        inputRequire(row.eat('=='),row.at(),'请用 == 连接 assume 的两个项');
        const rhs=row.at(),b=term(row);
        row.done();
        declare(['eq',a,b],row.loc,[head,lhs,rhs]);
      } else {
        inputRequire(false,head,'请按形成次序逐行写 name、let 或 assume。呈示不接受无序约束');
      }
    }
    if(!basic)inputRequire(p.names.length,here(),'呈示至少需要一个名字，请先写 name');
    if(basic) {
      inputRequire(peek()!=='root',here(),'基本代表判据只取整个靶呈示，请省去 root');
    } else if (mode==='replace') {
      inputRequire(peek()!=='root',here(),'replace 只判定整份呈示的完整替换，请省去 root');
    } else {
      const root=read('root');
      loc.root=root.loc;
      p.root=term(root);
      root.done();
      inputRequire(peek()==='}',here(),'root 必须是呈示的最后一行，下一行应写 }');
    }
    read('}').done();
    return p;
  }

  const question={mode,A:presentation('A')};
  if (compare) question.B=presentation('B');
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
  inputRequire(!current(),here(),'问题的全部声明已经给出，此处不能添加其他指令');
  const {line,last}=header.loc;
  return {doc,data:{kind:'orbit-presentation',source,question,problem:question,refs,locations,
    first:line,line,raw:physical.slice(line-1,last).join('\n')}};
}

// Share the ordered declaration grammar without invoking any orbit judgment.
export function parseFiniteExpSource(source) {
  const {data}=readProgram(source,true);
  const question=data.question.A;
  return {...data,kind:'finite-exp',question,problem:question};
}
export function formatFiniteExpSource(source) {
  return renderInput(readProgram(source,true).doc);
}

export function parseOrbitPresentationSource(source) {
  return readProgram(source).data;
}
export function formatOrbitPresentationSource(source) {
  return renderInput(readProgram(source).doc);
}
export function orbitPresentationLocation(parsed,location) {
  const {table,field,index,subindex}=location ?? {},loc=parsed.locations;
  const valid=x=>Number.isSafeInteger(x) && x>=0;
  if (table==='A' || table==='B') {
    const t=loc[table];
    if (t && field==='root') return t.root ?? t.header;
    if (t && ['names','terms','declarations'].includes(field) && valid(index)) {
      if (valid(subindex) && field!=='names') {
        const at=t.fields[field][index]?.[subindex];
        if (at) return at;
      }
      return t[field][index] ?? t.header;
    }
  }
  if (loc.sequence && ['prefix','block','step'].includes(field)) {
    if (valid(index) && field!=='step') return loc.sequence[field+'Axes'][index] ?? loc.sequence[field];
    return loc.sequence[field];
  }
  return loc.header;
}
