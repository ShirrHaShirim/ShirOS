import {gridPasting,replayGrid} from './grid-pasting.mjs';
import {SQUARE_LIMITS} from './square-source.mjs';

export function cycleTrace(ctx,report,store,steps,openProof) {
  const {v}=ctx;
  const {el,row,box,minor,button,range,kicker,h,para}=v;
  const {labels,target}=report, count=steps.length, length=labels.length;
  const outer=box(kicker('在原字上逐步交换'),h('同一接点的两段回路'));
  const make=(t,k)=>{
    const n=el('div','cy-track');
    n.setAttribute('aria-label',k);
    for(let j=0;j<t.length;j++) {
      const b=el('span','cy-tile','f'+labels[t[j]]);
      b.title='原位 '+t[j]+'，名字 f'+labels[t[j]];
      n.append(b);
    }
    return n;
  };
  const rangeCtl=el('input','cy-range');
  rangeCtl.type='range';rangeCtl.min='0';rangeCtl.max=String(count);
  rangeCtl.setAttribute('aria-label','已完成的交换次数');
  const countBox=el('strong','cy-walk-count');
  countBox.setAttribute('aria-live','polite');
  const back=button('上一步',()=>paint(store.step-1));
  const next=button('下一步',()=>paint(store.step+1),'cy-primary');
  const current=box();
  const targetLine=make(target,'目标字');
  function paint(k) {
    k=Math.max(0,Math.min(count,k));
    store.step=k; rangeCtl.value=String(k);
    back.disabled=k===0;next.disabled=k===count;rangeCtl.disabled=!count;
    countBox.textContent='第 '+k+' / '+count+' 步';
    const word=range(length);
    for (let j=0;j<k;j++) {
      const [a,b,c]=steps[j];
      word.splice(a,c-a,...word.slice(b,c),...word.slice(a,b));
    }
    const line=make(word,'当下的字');
    if(k<count) {
      const [a,b,c]=steps[k];
      for(let i=a;i<c;i++) line.children[i].classList.add(i<b?'cy-left':'cy-right');
      current.replaceChildren(line,minor('下一步交换两段。青色从位置 '+a+' 到 '+(b-1)+'，橙色从 '+b+' 到 '+(c-1)+'。'));
    } else {
      if(!word.every((t,i)=>labels[t]===labels[target[i]]))throw Error('末字没有回到目标。');
      current.replaceChildren(line,minor('逐位名字与目标一致。'));
    }
  }
  rangeCtl.addEventListener('input',()=>paint(+rangeCtl.value));
  paint(store.step||0);
  outer.append(current,row(back,countBox,next),rangeCtl,minor('目标字'),targetLine);
  if(length<=SQUARE_LIMITS.letters && count<=SQUARE_LIMITS.steps) {
    outer.append(row(button('生成方格原稿',openProof,'cy-primary'),minor('含正反两向。新添箭会列为条件。')));
  }else{
    outer.append(para('逐步回放已完成。这份路径超过原稿生成器的 '+SQUARE_LIMITS.letters+' 个字母或 '+SQUARE_LIMITS.steps+' 步限制。'));
  }
  return outer;
}

export function cycleGridPane(ctx) {
  const {v,st,side,work,refresh,go}=ctx;
  const {el,box,row,kicker,h,para,minor,rule,button,select,range,nums,note,
    panel,detail,table,save}=v;
  const s=st.grid,{p,q,g}=s,ids=range(p*q);
  const reset=(p,q,g,pairs=[])=>{
    Object.assign(s,{p,q,g,labels:range(p*q),step:0});
    for(const [a,b] of pairs)s.labels[b]=a;
    refresh();
  };
  const r=gridPasting(p,q,g,{labels:s.labels});
  if(r.reachable)replayGrid(p,q,g,{labels:s.labels},r.steps);
  const display=el('div','cy-board cy-q'+q);
  const wrap=el('div','cy-table-scroll cy-board-scroll',display);
  wrap.tabIndex=0;
  wrap.setAttribute('aria-label','给各格选择同相位的名字');
  for(const i of ids) {
    const pick=select('格 '+i+' 的名字',ids.filter(j=>j%g===i%g).map(j=>[j,'f'+j]),s.labels[i],
      x=>{s.labels[i]=+x;s.step=0;refresh()},true);
    const cell=el('label','cy-sheet',el('span','','格 '+i+' · a'+i%g),pick);
    if(s.labels.filter(t=>t===s.labels[i]).length>1)cell.classList.add('cy-paired');
    if(!r.formed&&[r.firstBad.left,r.firstBad.right].includes(i))cell.classList.add('cy-bad');
    display.append(cell);
  }
  side.append(kicker('SM53 · SM56'),h('行读与列读'),
    para('从左到右编原格号，第一格为 0。每走一步就沿圈前进一处。选择同相位的名字，可以让两格用同一支箭。'),
    row(select('行',nums(2,12),p,x=>reset(+x,q,g)),select('列',nums(2,12),q,x=>reset(p,+x,g)),
      select('周长',nums(1,12),g,x=>reset(p,q,+x))),
    minor('改行数、列数或周长后，各格恢复为不同名字。'),
    rule(),kicker('对照'),
    button('3 × 3　九格全异',()=>reset(3,3,2)),
    button('3 × 3　格 2 与格 6 同名',()=>reset(3,3,2,[[2,6]])),
    button('4 × 4　三处一周',()=>reset(4,4,3)),
    button('2 × 2　第二格接不上',()=>reset(2,2,2)),
    rule(),button('保存换序记录',()=>save('GridPasting.json',r)),
    minor('程序按方格逐步变换，不保证步数最少。'));
  work.append(panel('每支箭都要接上下一支','01　依次形成',
    wrap,detail('展开原格号的两种读法',para('按行　'+ids.join('　')),para('按列　'+r.target.join('　')))));
  if(!r.formed) {
    const e=r.firstBad;
    work.append(note('列读不能形成',e.message+' 相邻的原格为 '+e.left+' 和 '+e.right+'。先改周长或行列数，再比方格。','cy-warn'));
    return;
  }
  const t=table(['相位','内部原位','按列取出','逆序数','相对符号','可调整'],
    r.rows.map(x=>['a'+x.phase,x.positions.join(' '),x.target.join(' '),x.inversions,
      x.sign>0?'偶':'奇',x.flexible?('格 '+x.repeat.join(' 与 ')+(x.flipped?'，已调':' 同名')):'无']));
  work.append(panel('两种读法都能形成','02　能否用方格相连',t,
    minor('首末格固定。一次交换两段相邻的整周，每个相位都交换一次。若同一相位内有两个同名内格，可先互调这两个标记。'),
    r.reachable?note('可以用结合与方格相连','调整后各相位同为'+(r.sign>0?'偶':'奇')+'。已按格号重放 '+r.steps.length+' 次交换。'):
      note('两条路不能靠这些方格相连','至少两个没有重名余地的相位奇偶相反。只在这支轴上使用结合和四格换序，差别会一直保留。','cy-warn')));
  if(r.reachable) {
    const triples=r.steps.map(i=>[i,i+g,i+2*g]);
    work.append(cycleTrace(ctx,r,s,triples,()=>{
      st.proof={type:'grid',r,axis:1};go('proof');
    }));
  }
  const vertices=range(ids.length+1).map(i=>i%g);
  if(r.formed&&ids.length<=25)work.append(button('把这张表作为两条路再检验',()=>{
    Object.assign(st.path,{vertices,labels:[...s.labels],target:[...r.target],step:0});go('path');
  }));
}
