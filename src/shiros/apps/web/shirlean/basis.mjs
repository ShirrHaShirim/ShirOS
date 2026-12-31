import {caseText} from './varying.mjs';
// A reader's index, generated only after checking. No entry from here is
// accepted as evidence. Show *all* declared conditions, including unused ones.
const refs = new Map([
  [1,'同余规则'], [3,'箭胞名'], [6,'取源与取靶'], [7,'边界表示'], [8,'平行与反向'],
  [9,'球状律'], [10,'迭代取面'], [12,'边界词'], [13,'复合接合'], [14,'主层边界'],
  [15,'浅层分配'], [16,'零轴缩写'], [17,'恒等提升'], [18,'迭代提升'],
  [21,'相对维数'], [23,'呈示条件'], [24,'代换'], [34,'标准逆'], [45,'比较筒'],
  [61,'协调位置'], [62,'逆树'], [64,'沿地址展开'], [262,'有限表'], [264,'同余与平行闭包'],
  [266,'有限部分结构'], [267,'模型扩张（书稿论证）'], [268,'有限判等']
]);

function block(kind, name, header, line) {
  return {kind,name,header,line,conditions:[],calls:[],refs:new Set(),goals:0,steps:0,separations:0};
}

// Traverse source order rather than grouping by user-chosen names. Two trees
// can share the same root name; their witnesses live in different blocks.
export function basis(rows, imported) {
  const outer = block('program','','当前呈示',0);
  const sections = [], used = new Set();
  let current = outer;
  for (const row of rows) {
    if (row.declaration) {
      const {name,header,signature} = row.declaration;
      current = block(row.kind,name,signature ?? header,row.line);
      if (signature) current.declaredHeader = header;
      if (row.ruler) { current.ruler=row.ruler; current.aliases=[]; }
      if (row.branch) current.branch=row.branch;
      if (row.kind === 'tree' || row.kind === 'standard') {
        // A tree is checked in the presentation at its starting line.
        current.conditions = outer.conditions.slice();
        current.calls = outer.calls.slice();
        current.refs = new Set(outer.refs);
      }
      sections.push(current);
    }
    if (row.family && row.kind==='let') current.aliases.push({line:row.line,text:row.statement});
    const add = n => current.refs.add(n);
    for (const n of row.refs) add(n);
    for (const text of row.givens) current.conditions.push({line:row.line,text:row.statement?.replace(/^assume\s+/u,'') || text});
    for (const use of row.calls) {
      if (!current.calls.some(c => c.name === use.name && c.builtin === use.builtin))
        current.calls.push(use);
      if (use.builtin) used.add(use.name);
    }
    if (['show','check','apply','compare','separate','classify','classifyArrow','findArrow','noArrow','prove','cylinder'].includes(row.kind) || row.tree || row.filling)
      current.goals++;
    if (row.kind === 'show' || row.kind === 'return') {
      current.result = row.statement?.replace(/^show\s+/u,'') || row.note;
      if (row.statement) current.resultLine=row.line;
    }
    if(row.scan||row.classification) { current.result=row.statement+'　'+row.note;current.resultLine=row.line; }
    if (row.tree) current.result = row.statement?.replace(/^show\s+/u,'') || row.note;
    if (row.kind === 'cylinder' || row.tree) add(45);
    if (row.tree) { add(61); add(62); add(64); }
    if (row.kind === 'standard') add(34);
    for (const c of row.checks) {
      if (c.model) { current.separations++; add(266); add(267); add(268); continue; }
      current.steps += c.steps.length;
      for (const step of c.steps) {
        if (step.ref.startsWith('1.1.')) add(Number(step.ref.slice(4)));
        for (const n of step.via || []) add(n);
      }
    }
    if (row.kind === 'end') current = outer;
  }
  if (outer.goals || outer.refs.size || outer.conditions.length || outer.calls.length) sections.push(outer);
  const local = sections.map(s => ({...s, refs:[...s.refs].sort((a,b) => a-b)
    .map(n => ({id:'1.1.'+n,title:refs.get(n) || '推演'}))}));
  if (imported && used.size) {
    // Library declarations can only call earlier ones. Follow this finite graph.
    const byName = new Map(imported.map(item => [item.name,item]));
    for (const name of used) for (const callee of byName.get(name)?.calls || []) used.add(callee.name);
    for (const item of imported) if (used.has(item.name)) local.push({...item,builtin:true});
  }
  return local;
}

export function describeBasis(items) {
  const lines = [];
  for (const s of items) {
    lines.push((s.builtin ? 'ArrowCells.shir ' : '') + (s.line ? 'L'+s.line+'  ' : '') + s.header);
    if (s.declaredHeader) lines.push('  原声明 '+s.declaredHeader+'。调用时还需代入块内引入的原始名字。');
    if(s.branch) lines.push("  SM92 · "+caseText(s.branch)+"　进位机 "+s.branch.states+" 个状态");
    if(s.ruler) lines.push("  "+(s.branch?"相邻刻度":"正整数间隔  "+s.ruler.axes.join(", "))+"  ·  一格时的层  "+s.ruler.levels.map(a=>a.join("=")).join(", "));
    if(s.ruler) lines.push('  SM84 · 每段取一格核验，按正间隔伸长。分离只对原呈示成立。');
    if (s.localLaws) lines.push('  '+s.conditions.length+' 条呈示条件，'+s.localLaws+' 条全称条件');
    else if (s.kind==='proof-lines') lines.push('  依据逐行重放。声明条件 '+s.conditions.length+' 条。');
    else if (s.kind==='judgments') lines.push('  各行的前提按规则规定的位置排列。');
    else if (s.kind==='axis-construction') lines.push('  各段按实际次数重复执行。每个前提必须指向已经核准的判断。');
    else if (s.kind==='twist') lines.push('  标记按原稿各表中的下标编号。相同的标记出现在不同位置时分别计数。');
    else if (s.kind==='zero-recovery') lines.push('  两个输入按语法树比较。每个零阶复合位置使用有序的两个边界词。');
    else if (s.kind==='face-delay') lines.push('  前缀按含根头部的地址长度比较。终止检验与延长一步分别核对。');
    else if (s.kind==='face-comparison') lines.push('  两张取面表分别解释各自的名字，比较方向为从左表到右表。');
    else if (s.kind==='face-spectrum') lines.push('  分支逆谱按当前表、根项和指定的后继逐项核验。');
    else if (s.kind==='spectrum-table') lines.push('  逐表核对原行、禁行和推导依据。');
    else if (s.kind==='word-level') lines.push('  初项要求和词对按原稿核对。');
    else if (!s.conditions.length) lines.push('  无呈示条件');
    const entries = s.conditions.map(c=>({...c,text:'assume '+c.text})).concat(s.aliases || []);
    for (const c of entries.sort((a,b)=>a.line-b.line)) lines.push('  L' + c.line + '  ' + c.text);
    if (s.calls.length) lines.push('  调用  ' + s.calls.map(c => (c.builtin ? 'ArrowCells.' : '')+c.name).join(', '));
    if (s.result) lines.push('  ' + s.result);
    if (s.kind==='proof-lines'||s.kind==='judgments'||s.kind==='spectrum-table') for (const step of s.derivation) lines.push('  '+step);
    if (s.refs.length) lines.push('  条目  ' + s.refs.map(r => r.id+' '+r.title).join(' · '));
  }
  return lines.join('\n');
}
