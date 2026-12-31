// The grammar describes one family of presentations, never a term in the
// unrestricted presentation language. The 'last' arguments are branch labels.
import {inputRequire as need,inputPoint as point,inputCapacity,scanInput,renderInput} from './orbit-input-syntax.mjs';

export function isWordLevelSource(source) {
  if (typeof source!=='string') return false;
  for (const raw of source.slice(0,65536).split(/\r\n?|\n/u)) {
    const line=raw.trimStart();
    if (line && !/^(?:#|--|\/\/)/u.test(line)) return /^wordLevel(?=\s|$|#|--|\/\/)/u.test(line);
  }
  return false;
}
const reserved=new Set(['wordLevel','branches','initialNonbasic','e','last','compose','word','pair']);
function read(source) {
  const doc=scanInput(source),{rows,end}=doc;
  let cursor=0;
  function take(keyword) {
    const row=rows[cursor++];
    need(row,end,'缺少「'+keyword+'」这一行');
    row.need(keyword);
    return row;
  }
  const header=take('wordLevel');
  need(header.peek()==='n',header.at(),'请用 n= 指定每一列的项数');
  const n=header.param('n',true).value;
  header.done();
  const branch=take('branches'),names=[],ids=new Map(),aliases=new Map();
  const locations={header:header.loc,branches:branch.loc,labels:[],active:[],words:[],definitions:[],pairs:[]};
  function fresh(row) {
    const at=row.at(),name=row.name();
    need(!reserved.has(name),at,'「'+name+'」是词呈示的保留字');
    need(!ids.has(name)&&!aliases.has(name),at,'名字「'+name+'」已使用');
    return name;
  }
  function index(row) {
    const at=row.at(),name=row.name();
    need(ids.has(name),at,'没有声明「'+name+'」这一列');
    return ids.get(name);
  }
  branch.need('[');
  if (branch.peek()!==']') do {
    const at=branch.at(),name=fresh(branch);
    locations.labels.push(point(at));
    ids.set(name,names.length);
    names.push(name);
  } while (branch.eat(','));
  branch.need(']');
  branch.done();
  const initial=take('initialNonbasic'),A=[],seen=new Set();
  locations.initial=initial.loc;
  initial.need('[');
  if (initial.peek()!==']') do {
    const at=initial.at(),i=index(initial);
    need(!seen.has(i),at,'重复指定「'+names[i]+'」的初项');
    locations.active.push(point(at));
    seen.add(i);
    A.push(i);
  } while (initial.eat(','));
  initial.need(']');
  initial.done();
  const words=[],pairs=[];
  function emit(w,at) {
    inputCapacity(words.length+1,at);
    locations.words.push(point(at));
    return words.push(w)-1;
  }
  function term(row) {
    if (row.eat('(')) {
      const i=term(row);
      row.need(')');
      return i;
    }
    const at=row.at(),op=row.name();
    if (op==='e') return emit(['e'],at);
    if (op==='last'||op==='compose') {
      row.at().tight=true;
      row.need('(');
      if (op==='last') {
        const i=index(row);
        row.need(')');
        return emit(['x',i],at);
      }
      const y=term(row);
      row.need(',');
      const x=term(row);
      if (row.eat(',')) {
        need(row.peek()==='axis',row.at(),'此处可写 axis=1');
        const axis=row.param('axis',true);
        need(axis.value===1,axis.at,'词中只允许第一轴复合');
      }
      row.need(')');
      return emit(['compose',1,y,x],at);
    }
    need(aliases.has(op),at,'这里需要 e、last(列名)、compose(词, 词) 或先前定义的词');
    return aliases.get(op);
  }
  while (rows[cursor]?.peek()==='word') {
    const row=take('word'),name=fresh(row);
    row.need('=');
    const id=term(row);
    row.done();
    aliases.set(name,id);
    locations.definitions.push(row.loc);
  }
  while (cursor<rows.length) {
    const next=rows[cursor];
    need(next.peek()!=='word',next.at(),'所有词的定义应写在词对之前');
    need(next.peek()==='pair',next.at(),'这里只能用 pair 指定一对词');
    const row=take('pair'),u=term(row);
    row.need(',');
    const v=term(row);
    row.done();
    pairs.push([u,v]);
    locations.pairs.push(row.loc);
  }
  const question={n,d:names.length,A,words,pairs};
  return {doc,parsed:{source,mode:'minimum-level',question,names,locations}};
}
export function parseWordLevelSource(source) { return read(source).parsed; }
export function formatWordLevelSource(source) { return renderInput(read(source).doc); }
