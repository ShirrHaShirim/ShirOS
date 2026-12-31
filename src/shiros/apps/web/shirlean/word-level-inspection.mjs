export function wordLevelView(body,report,{el,button,grid,group,jump}) {
  const {kind,scope,names,locations:loc}=report.wordLevel;
  const {question:q,lower,upper}=report.certificate.answers[0].proof;
  const real=kind==='chain',lift=kind==='elimination',active=new Set(q.A);
  const box=el('div','orbit-proof');
  box.dataset.wordLevel=kind;
  body.append(box);
  const note=text=>box.append(el('p','aside',text));
  const at=(text,pos)=>button(text,()=>jump(pos.line,pos.column),'link');
  function table(title,hint,keys,rows,make) {
    if (!rows.length) return;
    const detail=group(title,hint),holder=el('div'),page=12;
    detail.open=true;
    const nav=el('div','axis-nav'),prev=button('上一页',()=>show(from-page)),
      next=button('下一页',()=>show(from+page)),info=el('span');
    let from=0;
    if (rows.length>page) {
      nav.append(prev,info,next);
      detail.append(nav);
    }
    detail.append(holder);
    box.append(detail);
    function show(start) {
      from=start;
      const records=rows.slice(from,from+page).map((x,i)=>make(x,i+from));
      const t=grid(keys,records.map(row=>row.map(v=>v instanceof Element?'':v)));
      records.forEach((row,i)=>row.forEach((v,j)=>{
        if (v instanceof Element) t.tBodies[0].rows[i].cells[j].append(v);
      }));
      holder.replaceChildren(t);
      prev.disabled=from===0;
      next.disabled=from+records.length===rows.length;
      info.textContent=(from+1)+'–'+(from+records.length)+' / '+rows.length;
    }
    show(0);
  }
  note(scope+'每列有 '+q.n+' 项。'+(q.n===1?'初项就是末项。':
    'initialNonbasic 只约束初项。last 指向末项。其余列的末项权数受等权条件约束，不另加零权要求。'));
  if (lift) note('每轮按该对词的左端权数和减去右端权数和。保留差为零的向量，差为正的向量与差为负的向量两两配对。每个向量乘以另一向量所给的差的绝对值，再将两项相加。');
  else if (real) note('权数取非负整数。e 的权数为零。复合词的权数是两部分权数的和，重用同一部分时分别计数。');
  if (!names.length) note('没有给出列，初项要求为空。');
  table('各列的初项与末项',names.length+' 列',real?['列名','初项的像','末项权数']:['列名','初项的像'],
    names,(name,i)=>{
      const cells=[at(name,loc.labels[i]),active.has(i)?'没有基本代表':'有基本代表'];
      if (real) cells.push(upper.weights[i]);
      return cells;
    });
  if (lift) box.append(at('定位权数被迫为零的列 '+names[lower.forced],loc.active[q.A.indexOf(lower.forced)]));
  if (!q.pairs.length) note('没有指定词对。');
  const pairs=report.rows.filter(row=>row.kind==='wordPair');
  table('词对给出的源和靶',q.pairs.length+' 对',lift?['原稿','词对','消元前','消元后']:['原稿','词对','两端的共同权数和'],
    pairs,(row,j)=>{
      const cells=[at('第 '+row.line+' 行',loc.pairs[j]),row.raw.trim()];
      if (lift) {
        const round=lower.rows[j];
        cells.push(round.delta.length+' 个向量',round.next.length+' 个向量');
      } else cells.push(real?upper.f[j][3]:'0');
      return cells;
    });
  note('每一对词给一个新名字指定源和靶。重复的词对逐行保留。');
}
