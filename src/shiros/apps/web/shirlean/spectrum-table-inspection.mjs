// Only verified fields are rendered. The draft's position numbers and
// physical source lines are distinct, including for repeated rows.
import {tableReasonLabel,tableRowLabel} from './spectrum-table-report.mjs';

export function spectrumTableView(body,report,{el,button,grid,group,jump}) {
  const {scope,locations:loc,witness,counts}=report.spectrumTable;
  const {question:q,proof}=report.certificate.answers[0].proof;
  const box=el('div','orbit-proof');
  box.dataset.spectrumTable=proof.kind;
  body.append(box);
  const note=s=>box.append(el('p','aside',s));
  const jumpTo=(text,p)=>button(text,()=>jump(p.line,p.column),'link','原稿第 '+p.line+' 行');
  const rowButton=i=>jumpTo('行 '+i,loc.rows[i]);
  note(scope);
  note('行和禁行各从 0 起编号。每行先列顶位置，再按深度依次列源面、靶面的轴号。');
  if (witness) {
    const refs=el('div','axis-nav');
    if (proof.kind==='gap') {
      for (const i of proof.reason.slice(1)) refs.append(rowButton(i));
    } else {
      refs.append(jumpTo('禁行 '+proof.ban,loc.forbidden[proof.ban]));
      if (proof.kind==='projection') {
        refs.append(rowButton(proof.from));
        for (const i of proof.active) refs.append(rowButton(i));
        note('逐次取面、首位递减和末层推理合计 '+witness.inferences+' 步。');
      } else if (proof.at<q.rows.length) refs.append(rowButton(proof.at));
    }
    box.append(refs);
  } else {
    note('非空末层表共 '+counts.active+' 张。其余末层表保持空表。重行保留各自的出现号。');
  }
  if (!q.rows.length) note('各处都没有给定行。');
  function table(title,header,items,make) {
    if (!items.length) return;
    const block=group(title,items.length+' 行'),holder=el('div'),nav=el('div','axis-nav');
    block.open=true;
    let start=0;
    const prev=button('上一页',()=>show(start-8)),next=button('下一页',()=>show(start+8)),info=el('span');
    if (items.length>8) { nav.append(prev,info,next); block.append(nav); }
    block.append(holder);
    box.append(block);
    function show(from) {
      start=from;
      const rows=items.slice(start,start+8).map((item,i)=>make(item,i+start));
      const tab=grid(header,rows.map(row=>row.map(cell=>cell instanceof Element?'':cell)));
      rows.forEach((row,i)=>row.forEach((cell,j)=>{
        if (cell instanceof Element) tab.tBodies[0].rows[i].cells[j].append(cell);
      }));
      holder.replaceChildren(tab);
      prev.disabled=start===0;
      next.disabled=start+rows.length===items.length;
      info.textContent=(start+1)+'–'+(start+rows.length)+' / '+items.length;
    }
    show(0);
  }
  table('原行',['编号','侧别、候选、层与轴号'],q.rows,(row,i)=>[rowButton(i),tableRowLabel(row)]);
  table('禁行',['编号','侧别、候选、层与轴号'],q.forbidden,(row,i)=>
    [jumpTo('禁行 '+i,loc.forbidden[i]),tableRowLabel(row)]);
  table(witness?'推出禁行的步骤':'最小补全的新增行',['编号','行','依据'],proof.additions??[],
    ([row,reason],i)=>[q.rows.length+i,tableRowLabel(row),tableReasonLabel(reason)]);
}

