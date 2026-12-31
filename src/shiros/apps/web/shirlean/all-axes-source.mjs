// All operands are ordinary presentation terms. A position is a separate
// label: a test may only reference a selection, never a term or a vertex.
import {inputRequire as requireAt,inputPoint as point,inputCapacity,scanInput,renderInput} from './orbit-input-syntax.mjs';

export function isAllAxesSource(source) {
  if (typeof source!=='string') return false;
  for (const raw of source.slice(0,65536).split(/\r\n?|\n/u)) {
    const line=raw.trimStart();
    if (line && !/^(?:#|--|\/\/)/u.test(line)) return /^allAxes(?=\s|$|#|--|\/\/)/u.test(line);
  }
  return false;
}

function read(source) {
  const doc=scanInput(source),{rows,end}=doc;
  let cursor=0;
  const here=()=>rows[cursor]?.at() ?? end;
  const next=()=>here().text;
  const take=word=>{
    const row=rows[cursor++];
    requireAt(row,end,'缺少「'+word+'」');
    row.need(word);
    return row;
  };
  const header=take('allAxes'),mark=header.at(),mode=header.name();
  requireAt(['universal','conditions','minimum'].includes(mode),mark,
    'allAxes 后应写 universal、conditions 或 minimum');
  const target=header.name();
  header.done();
  const start=take('presentation'),title=start.at();
  requireAt(start.name()===target,title,'此处需要呈示「'+target+'」');
  start.need('{');
  start.done();
  const names=[],terms=[],declarations=[],roots=[],labels=[];
  const q={names,terms,declarations,roots,...(mode==='universal'?{tests:[]}:{same:[],congruent:[],different:[]})};
  const loc={header:header.loc,presentation:start.loc,names:[],terms:[],declarations:[],roots:[],
    tests:[],same:[],congruent:[],different:[],fields:{terms:[],declarations:[]}};
  const ids=new Map(),bindings=new Map(),positions=new Map(),actions=[];
  function fresh(row,select=false) {
    const at=row.at(),name=row.name();
    requireAt(!ids.has(name)&&!bindings.has(name)&&!positions.has(name),at,'标识符「'+name+'」已使用');
    requireAt(!select||name!=='basic',at,'请另取位置名。basic 在条件中表示基本树');
    return {name,at};
  }
  function declare(row,at,fields) {
    declarations.push(row);
    loc.declarations.push(at);
    loc.fields.declarations.push(fields.map(x=>point(x)));
  }
  function emit(row,at,last,fields) {
    inputCapacity(terms.length+1,at);
    loc.terms.push(point(at,last));
    loc.fields.terms.push(fields.map(x=>point(x)));
    return terms.push(row)-1;
  }
  function term(row) {
    if (row.eat('(')) {
      const i=term(row);
      row.need(')');
      return i;
    }
    const at=row.at();
    if (row.at(1).text!=='(') {
      const name=row.name();
      if (bindings.has(name)) return bindings.get(name);
      requireAt(ids.has(name),at,'需要此前声明的名字或别名，不能用「'+name+'」作项');
      return emit(['name',ids.get(name)],at,at.line,[at,at]);
    }
    const op=row.call(),a=row.at(),y=term(row);
    if (op==='compose') {
      row.need(',');
      const b=row.at(),x=term(row);
      const k=row.eat(',')?row.param('axis',false):{value:1,at};
      const last=row.at().line;
      row.need(')');
      return emit(['compose',k.value,y,x],at,last,[at,k.at,a,b]);
    }
    const count=row.eat(',')?row.param('times',true):{value:1,at};
    const last=row.at().line;
    row.need(')');
    inputCapacity(terms.length+count.value,count.at);
    let result=y;
    for (let i=0;i<count.value;i++) result=emit([op,result],at,last,[at,a]);
    return result;
  }
  while (next()!==undefined&&next()!=='}') {
    const head=here();
    if (next()==='name') {
      const row=take('name');
      do {
        const {name,at}=fresh(row),id=names.push(name)-1;
        ids.set(name,id);loc.names.push(point(at));
        declare(['name',id],point(at),[head,at]);
      } while (row.eat(','));
      row.done();
    } else if (next()==='let') {
      const row=take('let'),{name}=fresh(row);
      row.need('=');
      const rhs=row.at(),value=term(row);
      row.done();bindings.set(name,value);
      declare(['let',value],row.loc,[head,rhs]);
    } else if (next()==='assume') {
      const row=take('assume'),left=row.at(),a=term(row);
      row.need('==');
      const right=row.at(),b=term(row);
      row.done();
      declare(['eq',a,b],row.loc,[head,left,right]);
    } else requireAt(false,head,'呈示中逐行写 name、let 或 assume。select 写在右花括号之后');
  }
  take('}').done();
  while (next()==='select') {
    const row=take('select'),{name}=fresh(row,true);
    row.need('=');
    const index=term(row);
    row.done();
    positions.set(name,labels.length);labels.push(name);roots.push(index);loc.roots.push(row.loc);
  }
  function position(row,basic) {
    const at=row.at(),id=row.name();
    if (id==='basic') {
      requireAt(basic,at,'这里需要指定项的位置名，不能使用 basic');
      return null;
    }
    requireAt(positions.has(id),at,'尚未用 select 指定位置「'+id+'」');
    return positions.get(id);
  }
  while (cursor<rows.length) {
    const word=next(),field=word==='test'?'tests':word;
    requireAt(word!=='select',here(),'所有 select 必须在首条检验或附加条件之前');
    requireAt(mode==='universal'?word==='test':['same','congruent','different'].includes(word),
      here(),mode==='universal'?'普遍问题仅使用 test':'附加条件应写 same、congruent 或 different');
    const row=take(word);
    const a=position(row,field==='same'||field==='different');
    row.need(',');
    const b=position(row,field!=='congruent');
    row.done();
    actions.push({field,index:q[field].length});
    loc[field].push(row.loc);q[field].push([a,b]);
  }
  return {doc,parsed:{source,target,mode,question:q,labels,actions,locations:loc}};
}
export function parseAllAxesSource(source) { return read(source).parsed; }
export function formatAllAxesSource(source) { return renderInput(read(source).doc); }
export function allAxesLocation(parsed,where) {
  const {locations:loc}=parsed;
  const {field,index,subindex}=where ?? {};
  if (!Number.isSafeInteger(index)||index<0) return loc.header;
  // The compiler appends one reflexive equation per root while constructing D.
  if (field==='declarations'&&index>=loc.declarations.length)
    return loc.roots[index-loc.declarations.length] ?? loc.header;
  return loc.fields[field]?.[index]?.[subindex] ?? loc[field]?.[index] ?? loc.header;
}
