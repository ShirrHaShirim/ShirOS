import {treeMeaning} from './all-axes-report.mjs';

// Traverse the verified preorder without retaining a copy of each path.
function branches(proof) {
  const rows=[];
  function visit(parent,left,right) {
    const ordinal=rows.length,line=proof.lower[ordinal];
    rows.push({parent,left,right,line});
    if (line[0]==='split') {
      const points=line[1];
      for (let j=1;j<points.length;j++)
        for (let i=0;i<j;i++) visit(ordinal,points[i],points[j]);
    }
  }
  if (proof.lower.length) visit(null);
  return rows;
}

export function allAxesView(body,report,{el,button,grid,group,jump}) {
  const {kind,scope,labels,locations:loc,actions,result:r}=report.allAxes;
  const p=report.certificate.answers[0].proof,{graph:g,question:q}=p;
  const minimum=kind==='minimum',universal=kind==='universal',negative=r.answer==='no';
  const first=minimum?(negative?null:p.upper):p;
  const steps=first?.steps??p.lower[0][2],w=first?.realization;
  const box=el('div','orbit-proof');
  box.dataset.axes=kind;
  body.append(box);
  const note=text=>box.append(el('p','aside',text));
  const link=(text,fn)=>button(text,fn,'link');
  const at=(text,pos)=>link(text,()=>jump(pos.line,pos.column));
  const label=i=>i===null?'basic':labels[i];
  const cls=v=>v===g.size?'星号':'类 '+v;
  function table(title,hint,keys,rows,make,open=true) {
    if (!rows.length) return;
    const groupBox=group(title,hint),holder=el('div'),page=12;
    groupBox.open=open;
    const nav=el('div','axis-nav'),prev=button('上一页',()=>show(from-page)),
      next=button('下一页',()=>show(from+page)),info=el('span');
    let from=0;
    if (rows.length>page) {
      nav.append(prev,info,next);
      groupBox.append(nav);
    }
    groupBox.append(holder);
    box.append(groupBox);
    function show(start,focus) {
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
      if (focus!==undefined) {
        groupBox.open=true;
        const tr=t.tBodies[0].rows[focus-from];
        tr.tabIndex=-1;
        tr.setAttribute('aria-current','true');
        tr.focus({preventScroll:true});tr.scrollIntoView({block:'nearest'});
      }
    }
    show(0);
    return i=>show(Math.floor(i/page)*page,i);
  }
  if (negative) {
    const where=loc.different[r.conflict];
    box.append(at('定位第 '+where.line+' 行的冲突条件',where));
  }
  if (universal) {
    if (!actions.length) note('没有列出 test。这里只汇总指定位置的树数与基本性。');
    table('各对的判断','选行号可回到原稿',['原稿','左端','右端','所有代换均同树'],q.tests,
      ([a,b],i)=>[at('L'+loc.tests[i].line,loc.tests[i]),label(a),label(b),r.answers[i]==='yes'?'是':'否']);
  } else {
    table('附加条件','作用于同一支代换',['原稿','左端','要求','右端'],actions,({field,index})=>{
      const [a,b]=q[field][index],pos=loc[field][index];
      const type=field==='congruent'?'实际同余':field==='same'?'同树':'异树';
      return [at('L'+pos.line,pos),label(a),pos===loc.different[r.conflict]?type+'（冲突）':type,label(b)];
    });
  }
  if (!negative) {
    const values=minimum?r.images:r.classes;
    table(minimum?'达到最少树数的代换':'指定位置的最细分组',minimum?'类号只对应这支代换':'同类恰表示恒同树',
      ['位置','顶点','树的分组',minimum?'此解有基本代表':'每支解均有基本代表'],labels,
      (name,i)=>[at(name,loc.roots[i]),'v'+g.roots[i],cls(values[i]),values[i]===g.size?'是':'否']);
  }
  note(scope+treeMeaning+'同树时，两项仍可能不同余。basic 表示星号。');
  if (minimum&&!negative&&r.minimum>=2) {
    note('若树数更少，列出的 '+r.minimum+' 个位置中至少有一对同树。下界逐对加入这一假设，只在相应分支内使用。');
    const lower=branches(p);
    const go=table('下界的逐支核验','选父节点可追溯假设',['节点','父节点','本支同树假设','检验'],lower,
      ({parent,left,right,line},i)=>{
        const prior=parent===null?'—':link('#'+parent,()=>go(parent));
        const task=line[0]==='split'?'分列 '+line[1].map(label).join('、')+' 的各对':
          at('与 L'+loc.different[line[1]].line+' 冲突',loc.different[line[1]]);
        return ['#'+i,prior,parent===null?'无':label(left)+' 与 '+label(right),task];
      });
  }
  if (w) {
    const s=r.summary;
    note('共同代换的源只有一个名字 e。它的源、靶、恒等提升以及第 1 至 '+s.sourceAxis+' 轴的自复合均与 e 同余。'+
      '已核验 '+s.generatedTerms+' 个代换项和 '+s.comparisons+' 个比较指标。'+
      '级号只给出这一构造的上界。');
    table('名字的像','项号指向生成式',['原名字','顶点','项号'],q.names,
      (name,i)=>[at(name,loc.names[i]),'v'+g.N[i],link('#'+w.values[g.N[i]],()=>goTerm(w.values[g.N[i]]))],false);
    const goTerm=table('代换的生成式','输入引用先前的项',['项号','构造','输入项号'],w.terms,
      ([tag,a,...args],i)=>{
        const lhs=tag==='e'?'e':tag==='I'?'恒等提升':tag==='C'?'比较 #'+a:
          tag==='M'?'第 '+a+' 轴复合':tag==='L'?'左收缩':'左收缩的反向';
        const deps=tag==='e'?[]:tag==='C'||tag==='M'?args:[a];
        return ['#'+i,lhs,deps.length?deps.map(k=>'#'+k).join('、'):'—'];
      },false);
  }
  function merge([tag,a,b,d]) {
    if (tag==='H') {
      const rec=g.H[a];
      if (!rec) {
        const [i,j]=p.upper.pairs[a-g.H.length];
        return '仅为实现上界，令 '+label(i)+' 与 '+label(j)+' 同树';
      }
      const pos=typeof rec[2]==='number'?loc.declarations[rec[2]-1]:loc[rec[2]][rec[3]];
      return at('第 '+pos.line+' 行的'+(rec[2]==='same'?'同树条件':'同余条件'),pos);
    }
    if (tag==='G') return '复合的接合条件';
    if (tag==='face') return '沿平行关系合并两个'+(d===1?'源':'靶');
    if (tag==='cycle') return '长度 '+a.length+' 的闭路迫使其所在类取星号';
    if (tag==='same') return '同一运算的各输入依次同类，合并输出';
    if (tag==='clash') return '不同运算的输出同类，归入星号类';
    if (tag==='arg') return '运算与非零输出类相同，合并第 '+d+' 个输入';
    if (tag==='zeroArg') return '输出取星号，第 '+b+' 个输入取星号';
    return '各输入取星号，输出取星号';
  }
  table(minimum&&!negative?'上界的合并依据':'合并依据','按执行顺序列出',['步骤','理由'],steps,
    (step,i)=>[i+1,merge(step)],negative);
}
