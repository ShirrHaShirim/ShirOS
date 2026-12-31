import {orbitHeader,orbitPoint,orbitRequire,scanOrbitSource,renderOrbitSource} from './orbit-syntax.mjs';

export function isOrbitSource(source) {
  return orbitHeader(source);
}

// Both rows are sorted. Check each required face at its source position.
// Never insert a missing square and never expand an input axis into k steps.
function checkClosed(rows,locations) {
  for (let i=0;i<rows.length;i++) {
    const previous=(i+rows.length-1)%rows.length, before=rows[previous];
    let j=0;
    for (let h=0;h<rows[i].length;h++) {
      const k=rows[i][h];
      if (k===1) continue;
      while (j<before.length && before[j]<k-1) j++;
      orbitRequire(before[j]===k-1,locations.axes[i][h],
        '第 '+i+' 相位的第 '+k+' 轴平方要求第 '+previous+' 相位已有第 '+(k-1)+' 轴平方');
    }
  }
}

function readOrbit(source) {
  const doc=scanOrbitSource(source);
  const {rows,physical,end}=doc;
  let cursor=0;
  const current=()=>rows[cursor];
  const peek=()=>current()?.peek();
  function read(key) {
    const row=current();
    orbitRequire(row,end,'缺少「'+key+'」');
    row.need(key);
    cursor++;
    return row;
  }
  const header=read('orbit');
  orbitRequire(orbitHeader(source),header.loc,'请以 orbit 和问题类别开始');
  const modeAt=header.at(),mode=header.name();
  const compare=mode==='full' || mode==='ordinary';
  orbitRequire(compare || mode==='minimum' || mode==='member',modeAt,
    'orbit 后应写 full、ordinary、minimum 或 member');
  const refs={A:header.name()};
  if (compare) {
    header.need('<=');
    const at=header.at();
    refs.B=header.name();
    orbitRequire(refs.B!==refs.A,at,'两个表需要不同的标题');
  }
  header.done();
  const locations={header:header.loc};

  function scalar(key,loc) {
    const row=read(key);
    loc[key]=orbitPoint(row.at());
    const value=row.number();
    row.done();
    return value;
  }

  function table(label) {
    const start=read('table'),at=start.at();
    orbitRequire(start.name()===refs[label],at,'此处需要表「'+refs[label]+'」');
    orbitRequire(start.peek()==='closed',start.at(),'请写 closed 并给出已对取面闭合的平方表');
    start.need('closed');
    start.need('{');
    start.done();
    const loc={header:start.loc,rows:[],axes:[]};
    locations[label]=loc;
    const phase=scalar('phase',loc),rank=scalar('rank',loc);
    const values=[];
    while (peek()==='row') {
      const row=read('row'),position=row.at();
      orbitRequire(row.number()===values.length,position,'相位从 0 连续排列，此处应为 row '+values.length);
      row.need('=');
      const list=row.list(true);
      values.push(list.values);
      loc.rows.push(row.loc);
      loc.axes.push(list.positions);
    }
    orbitRequire(values.length>0,current()?.loc ?? end,'周期表至少要有 row 0，空相位写作 []');
    read('}').done();
    orbitRequire(phase<values.length,loc.phase,'根相位必须小于周期 '+values.length);
    checkClosed(values,loc);
    return {rows:values,phase,rank};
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
      const row=read(key),list=row.list(false,key==='block');
      loc[key]=row.loc;
      loc[key+'Axes']=list.positions;
      question[key]=list.values;
    }
    question.step=scalar('step',loc);
    read('}').done();
  }
  orbitRequire(!current(),current()?.loc ?? end,'问题的全部声明已经给出，此处不能添加其他指令');
  const {line,last}=header.loc;
  return {doc,data:{
    kind:'orbit',source,question,problem:question,refs,locations,
    first:line,line,raw:physical.slice(line-1,last).join('\n')
  }};
}

export function parseOrbitSource(source) {
  return readOrbit(source).data;
}

export function formatOrbitSource(source) {
  return renderOrbitSource(readOrbit(source).doc);
}

export function orbitLocation(parsed,location) {
  const {table,field,index}=location ?? {},loc=parsed.locations;
  const indexed=Number.isSafeInteger(index) && index>=0;
  if (table==='A' || table==='B') {
    const t=loc[table];
    if (t && field==='rows' && indexed) return t.rows[index] ?? t.header;
    if (t && (field==='phase' || field==='rank')) return t[field];
  }
  if (loc.sequence && (field==='prefix' || field==='block' || field==='step')) {
    if (indexed && field!=='step') return loc.sequence[field+'Axes'][index] ?? loc.sequence[field];
    return loc.sequence[field];
  }
  return loc.header;
}
