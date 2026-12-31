import {imageText} from './finite-exp-report.mjs';

export function finiteExpView(body,report,{el,button,grid,group,jump}) {
  const {graph:g,proof:p,question:q,locations:loc}=report.finiteExp;
  const w=p.witness,n=g.size,box=el('div','orbit-proof');
  body.append(box);
  const note=text=>box.append(el('p','aside',text));
  const link=(txt,fn)=>button(txt,fn,'link');
  const at=(txt,pos)=>link(txt,()=>jump(pos.line,pos.column));
  function table(title,caption,keys,data,row) {
    if(!data.length)return;
    const part=group(title,caption),nav=el('div','axis-nav'),holder=el('div'),size=16;
    const prev=button('上一页',()=>show(offset-size)),next=button('下一页',()=>show(offset+size));
    const pages=el('span');
    let offset=0;
    if(data.length>size) {
      nav.append(prev,pages,next);
      part.append(nav);
    }
    part.open=true;
    part.append(holder);
    box.append(part);
    function show(first,which) {
      offset=first;
      const cells=data.slice(first,first+size).map((r,i)=>row(r,i+first));
      const t=grid(keys,cells.map(r=>r.map(v=>v instanceof Element?'':v)));
      cells.forEach((r,i)=>r.forEach((v,j)=>{
        if(v instanceof Element)t.tBodies[0].rows[i].cells[j].append(v);
      }));
      holder.replaceChildren(t);
      pages.textContent=(first+1)+'–'+(first+cells.length)+' / '+data.length;
      prev.disabled=first===0;
      next.disabled=first+cells.length===data.length;
      if(which!==undefined) {
        const tr=t.tBodies[0].rows[which-first];
        part.open=true;
        tr.setAttribute('aria-current','true');
        tr.tabIndex=-1;
        tr.focus({preventScroll:true});
        tr.scrollIntoView({block:'nearest'});
      }
    }
    show(0);
    return i=>show(Math.floor(i/size)*size,i);
  }
  if(!n) {
    note('只有附加的零类。没有需要合并的顶点。');
    return;
  }
  const v=i=>i===n?'⊥':'v'+i;
  const o=i=>i<g.J.length?'J'+i:'M'+(i-g.J.length);
  const vertex=i=>i===n?'⊥':link(v(i),()=>goVertex(i));
  const item=i=>link('#'+i,()=>goTerm(i));
  let goTerm;
  if(w) {
    const {L,dag}=w,contains=[];
    note('第一级反例的源 E_'+L+' 只有一个名字 e，满足 se ≡ te ≡ Ie ≡ e。'+
      (L?'轴号 1 至 '+L+' 的自复合都同余于 e。':'源中没有复合条件。')+
      'K 是单名无条件呈示上以该名字为两个端点的第一级比较。类 '+v(p.pivot)+' 取值 K(e)。');
    for(const [op,a,b] of dag)contains.push(op==='K'||(op!=='e'&&(contains[a]||op!=='I'&&contains[b])));
    table('名字的像','选择名字可定位原声明',['名字','项号','像','含 K(e)'],w.images,
      (id,i)=>[at(q.names[i],loc.names[i]),item(id),imageText(dag,id),contains[id]?'是':'否']);
    goTerm=table('反例项表','选择输入项号可追溯构造',['项号','运算或名字','输入一','输入二'],dag,
      ([op,a,b],i)=>['#'+i,op==='I'?'恒等提升':typeof op==='number'?'第 '+op+' 轴复合':op,
        a===undefined?'—':item(a),b===undefined?'—':item(b)]);
    note('非零类用最小顶点号表示。λ 是从该类出发的最长路径的顶点数，零类取 0。不同类的值可以同余。');
  }
  const labels=Array(n);
  g.N.forEach((id,j)=>labels[id]=q.names[j]);
  g.J.forEach(([x,z])=>labels[z]??='identity('+v(x)+')');
  g.M.forEach(([k,y,x,z])=>labels[z]??='compose('+v(y)+', '+v(x)+', axis='+k+')');
  for(const [u,s,t] of g.B) {
    labels[s]??='source('+v(u)+')';
    labels[t]??='target('+v(u)+')';
  }
  const goVertex=table('有限项表','⊥ 表示零类',['顶点','项','所属类',...(w?['λ','反例项号']:[])],labels,
    (label,i)=>[v(i),label??'—',w&&p.active[i]?v(p.groups[i]):'⊥',...(w?[p.height[i],item(w.values[i])]:[])]);
  const records=[];
  const index={};
  for(const tag of ['H','G','B','J','M']) {
    index[tag]=records.length;
    g[tag].forEach((r,i)=>records.push([tag,i,...r]));
  }
  const ref=id=>link(id,()=>goRecord(index[id[0]]+Number(id.slice(1))));
  const cycles=[],firstEdge=new Map();
  p.merges.forEach(([,,tag,edges],step)=>{
    if(tag!=='cycle')return;
    firstEdge.set(step,cycles.length);
    for(const edge of edges)cycles.push([step,...edge]);
  });
  const face=d=>d===1?'源':'靶';
  function reason([a,b,tag,i,j,d],step) {
    const end=(why,u='—',v='—')=>[step,vertex(a),vertex(b),why,u,v];
    switch(tag) {
      case 'H':return end('同余条件',ref('H'+i));
      case 'G':return end('复合的接合条件',ref('G'+i));
      case 'face':return end('母项同类，合并其'+face(d),ref('B'+i),ref('B'+j));
      case 'zeroFace':return end('零类的'+face(j)+'属于零类',ref('B'+i));
      case 'arg':return end('输出同类且运算相同，合并第 '+d+' 个输入',ref(o(i)),ref(o(j)));
      case 'clash':return end('输出同类而运算不同',ref(o(i)),ref(o(j)));
      case 'zeroArg':return end('输出属于零类，第 '+j+' 个输入属于零类',ref(o(i)));
      case 'zeroOut':return end('输入都属于零类',ref(o(i)));
      case 'cycle':return end('非零类中出现闭路',link(i.length+' 条边',()=>goEdge(firstEdge.get(step))));
    }
  }
  if(p.merges.length)table('合并依据','按合并前的分划核验',['步骤','顶点一','顶点二','依据','记录一','记录二'],p.merges,reason);
  else note('没有需要合并的顶点。');
  const goEdge=table('闭路的边','相邻边的公共端点按当时的分划识别',['步骤','起点','终点','方向','记录'],cycles,
    ([step,tag,i,d])=>{
      const row=tag==='B'?g.B[i]:i<g.J.length?['I',...g.J[i]]:g.M[i-g.J.length];
      const source=tag==='B'?row[0]:row.at(-1);
      return [step,vertex(source),vertex(row[d]),tag==='B'?face(d):'输入 '+d,ref(tag==='B'?'B'+i:o(i))];
    });
  const goRecord=table('原始记录','选择行号可定位条件',['记录','类别','内容','来源'],records,
    ([tag,i,a,b,c,d])=>{
      const id=tag+i;
      switch(tag) {
        case 'H':return [id,'同余',v(a)+' ≡ '+v(b),at('第 '+loc.declarations[c-1].line+' 行',loc.declarations[c-1])];
        case 'G':return [id,'接合',v(a)+' ≡ '+v(b),vertex(c)];
        case 'B':return [id,'取面','源 '+v(b)+'，靶 '+v(c),vertex(a)];
        case 'J':return [id,'提升','输入 '+v(a),vertex(b)];
        case 'M':return [id,'第 '+a+' 轴复合','输入 '+v(b)+'、'+v(c),vertex(d)];
      }
    });
}
