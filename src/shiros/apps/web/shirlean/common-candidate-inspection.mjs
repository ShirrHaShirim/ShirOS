import {termText} from './common-candidate-report.mjs';

export function commonCandidateView(body,report,{el,button,grid,group,jump}) {
  const {readings,dag,depth,query,graded,admissions}=report.commonCandidate;
  const extra=value=>graded?[value]:[];
  const proof=el('div','orbit-proof'),size=16;
  body.append(proof);
  function paged(label,caption,columns,list,render,decorate) {
    const section=group(label,caption),tools=el('div','axis-nav'),content=el('div');
    section.open=true;
    const note=el('span');
    let start=0;
    const prev=button('上一页',()=>show(start-size)),next=button('下一页',()=>show(start+size));
    tools.append(prev,note,next);
    if(list.length>size)section.append(tools);
    section.append(content);
    proof.append(section);
    function show(first,highlight) {
      start=first;
      const end=Math.min(list.length,start+size);
      const table=grid(columns,list.slice(first,end).map((v,j)=>render(v,first+j)));
      for(let i=start;i<end;i++) {
        const tr=table.tBodies[0].rows[i-first];
        if(decorate)decorate(tr,list[i],i);
        if(i===highlight)tr.setAttribute('aria-current','true');
      }
      content.replaceChildren(table);
      note.textContent=(start+1)+'–'+end+' / '+list.length;
      prev.disabled=!start;
      next.disabled=end===list.length;
      if(highlight!==undefined) {
        section.open=true;
        const tr=table.tBodies[0].rows[highlight-first];
        tr.tabIndex=-1;
        tr.focus({preventScroll:true});
        tr.scrollIntoView({block:'nearest'});
      }
    }
    show(0);
    return index=>show(Math.floor(index/size)*size,index);
  }
  if(report.commonCandidate.lazy) {
    const {inputs,producers,bindings}=report.commonCandidate;
    const table=bindings.dag;
    const lineLink=(line,text)=>button(text,()=>jump(line),'link','定位到第 '+line+' 行');
    proof.append(el('p','aside','两份输入均给出完整见证。以下分别列出本次读取的输入头部、核对的规则调用和查询所得的输出。'));
    paged('完整输入见证','两份构造及根处条件均已核验',['见证','构造','生产规则','读取头部数','原规则调用数'],inputs,
      t=>[t.name,t.kind==='corule'?t.rules.length+' 条原规则':t.kind,t.producer??'—',t.heads,t.calls],
      (tr,t)=>tr.cells[0].replaceChildren(lineLink(t.line,t.name)));
    proof.append(el('p','aside','输入项号和比较指标各自编号，与输出分开。选择规则名可定位声明，选择项号可查看构造。'));
    const term=id=>button('#'+id,()=>inputTerm(id),'link','输入项 #'+id+' '+termText(table.terms[id]));
    paged('输入地址与调用','同一地址可以同时列出输入头部和原规则调用',
      ['见证','地址','类别','规则','实参','主胞','候选','左收缩','右收缩'],bindings.rows,
      r=>[inputs[r.input].name,(r.address||'root')+(graded?' · 第 '+table.dims[r.main]+' 层':''),
        r.stage==='input'?'输入头部':'原规则',r.rule??'—',r.params.length?'':'—','','','',''],(tr,r)=>{
        const rules=r.stage==='input'?producers:inputs[r.input].rules;
        const def=rules.find(s=>s.name===r.rule);
        if(def)tr.cells[3].replaceChildren(lineLink(def.line,def.name));
        for(const id of r.params)tr.cells[4].append(term(id),' ');
        for(const [i,id] of [r.main,r.candidate,r.left,r.right].entries())tr.cells[5+i].append(term(id));
      });
    const inputTerm=paged('输入项表','输入记录中的项号从零起',['项号','构造','直接子项或实参',...extra('层号')],table.terms,
      (t,i)=>['#'+i,termText(t),'',...extra(table.dims?.[i])],(tr,[op,a,b,c])=>{
        const args=op==='M'?[b,c]:op==='K'?b:op==='name'?[]:[a];
        for(const id of args)tr.cells[2].append(term(id),' ');
        if(op==='K')tr.cells[2].append(button('κ'+a,()=>inputSymbol(a),'link'));
      });
    const inputSymbol=table.symbols.length&&paged('输入项中的比较指标','仅用于输入项表',
      ['指标','种类','轴号或原指标',...extra('形参层号')],table.symbols,
      ([kind,id,base],i)=>{
        const name=({candidate:'反向候选',left:'左收缩',right:'右收缩'})[kind];
        return ['κ'+i,name??kind,name?(id===null?'单名呈示的恒等提升':'κ'+id):'第 '+id+' 轴',...extra(base)];
      });
    proof.append(el('h4','','输出读数'));
  }
  const fields=['main','candidate','left','right'];
  const hasHeads=report.stats.heads>0;
  const cell=(id,link)=>button('#'+id,()=>link(id),'link','查看项 #'+id+' '+termText(dag.terms[id]));
  const n=hasHeads?4:1;
  proof.append(el('p','aside',graded?
    '分层演算。地址后的层号属于该处主胞。候选与主胞同层，左右收缩各高一层。':
    '无底演算。地址长度表示深度。'));
  proof.append(el('p','aside','root 表示空地址。选择项号可查看它的构造。'+
    (hasHeads&&report.stats.mainOnly?'截断末层只列主胞，其他栏用横线表示。':'')));
  paged(query.kind==='cut'?'截断的全部地址':'所列地址','输出深度 '+depth,
    ['地址','主胞','候选','左收缩','右收缩'].slice(0,n+1),readings,
    v=>[(v.address||'root')+(graded?' · 第 '+dag.dims[v.main]+' 层':''),...Array(n).fill('—')],(tr,v)=>{
      for(let i=0;i<n;i++)if(v[fields[i]]!==undefined)
        tr.cells[i+1].replaceChildren(cell(v[fields[i]],id=>termPage(id)));
    });
  const termPage=paged('项表','下标从零起，复合先取右项',['项号','构造','直接子项或实参',...extra('层号')],dag.terms,
    (t,i)=>['#'+i,termText(t),'',...extra(dag.dims?.[i])],(tr,[op,a,b,c])=>{
      const args=op==='M'?[b,c]:op==='K'?b:op==='name'?[]:[a];
      for(const id of args)tr.cells[2].append(cell(id,j=>termPage(j)),' ');
      if(op==='K')tr.cells[2].append(button('κ'+a,()=>symbolPage(a),'link','查看比较指标 κ'+a));
    });
  proof.append(el('p','aside','输出项中引用 '+dag.symbols.length+' 个比较指标。构造时核验了 '+report.stats.admissions+(graded?' 条指标准入记录。':' 条基本指标准入记录。')));
  if(graded&&admissions.length) {
    proof.append(el('p','aside','准入记录按依赖次序编号。输出项中的 κ 另行编号。引入级号与胞的层号分别列出。'));
    paged('结构比较的准入','含构造所用的全部依赖',['记录号','引入级号','实参层号','输出层号'],admissions,
      (record,i)=>[i,record.level,record.inputs.join(', '),record.output]);
  }
  if(!dag.symbols.length)return;
  const kinds={candidate:'反向候选',left:'左收缩',right:'右收缩'};
  const symbolPage=paged('结构比较的指标','κ 的实参按项表所列次序代入',['指标','种类','轴号或原指标',...extra('形参层号')],dag.symbols,
    ([kind,id,base],i)=>['κ'+i,kinds[kind]??kind,kinds[kind]?(id===null?'单名呈示的恒等提升':'κ'+id):'第 '+id+' 轴',...extra(base)],
    (tr,[kind,id])=>{
      if(kinds[kind]&&id!==null)tr.cells[2].replaceChildren(button('κ'+id,()=>symbolPage(id),'link'));
    });
}
