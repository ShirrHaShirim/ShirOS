// The report contains verified original rows and derived decimal strings.
// Never infer an infinite membership result from the preview at one layer.
import {operationText} from './orbit-presentation-report.mjs';

export function orbitView(body,report,{el,button,grid,group,jump}) {
  const {refs,question:q,summary:s,evidence:p}=report.orbit??report.presentation;
  const ids=q.B?['A','B']:['A'];
  const box=el('div','orbit-proof');
  body.append(box);
  function part(title,caption,open=true) {
    const view=group(title,caption);
    view.open=open;
    box.append(view);
    return view;
  }
  function paged(title,caption,headers,count,line,source) {
    const view=part(title,caption),pager=el('div','axis-nav'),content=el('div');
    const note=el('span'),size=20;
    let first=0;
    const prev=button('上一页',()=>{first-=size;show()}),next=button('下一页',()=>{first+=size;show()});
    pager.append(prev,note,next);
    if(count>size)view.append(pager);
    view.append(content);
    function show() {
      const end=Math.min(first+size,count),data=[];
      for(let i=first;i<end;i++)data.push(line(i));
      const table=grid(headers,data);
      if(source)for(let i=first;i<end;i++) {
        const at=source(i);
        table.tBodies[0].rows[i-first].cells[0].replaceChildren(
          button('L'+(at.line??at),()=>jump(at.line??at,at.column),'link','定位到第 '+(at.line??at)+' 行'));
      }
      prev.disabled=first===0;
      next.disabled=end===count;
      note.textContent=(first+1)+'–'+end+' / '+count;
      content.replaceChildren(table);
    }
    show();
  }
  if(report.presentation) {
    const {question,refs,replacements,locations,compiled,extraction}=report.presentation;
    box.append(el('p','aside','按同余类给顶点从零编号。W 由提升圈上的全部顶点组成。每条记录列出一次提升或复合及其输出。'));
    for(const id of ids) {
      const r=replacements[id],stats=r.stats,at=locations[id],t=question[id],v=r.proof;
      const name='呈示 '+refs[id]+' 的';
      part(name+'完整替换',v.kind==='replace'?'成立':'不成立').append(
        grid(['名字','同余条件','顶点','运算记录','提升圈','W 中顶点'],
          [[stats.names,stats.equations,stats.vertices,stats.records,stats.cycles,stats.periodic]]));
      const W=new Set(r.W);
      paged(name+'名字','按声明次序',['声明','名字','顶点','属于 W','代表项'],t.names.length,
        i=>['',t.names[i],'v'+r.vertices[i],W.has(r.vertices[i])?'是':'否',
          r.indices?'#'+r.indices[r.vertices[i]]:'—'],i=>at.names[i]);
      if(v.kind==='cycle')paged('圈外的循环依赖','从输出指向所需的圈外输入',['输出','输入'],v.path.length,
        i=>['v'+v.path[i],'v'+v.path[(i+1)%v.path.length]]);
      if(r.operations.length)paged(name+'运算记录','相同记录只列一次',['记录','输出属于 W'],r.operations.length,
        i=>[operationText(r.operations[i]),W.has(r.operations[i].at(-1))?'是':'否']);
      if(!r.table)continue;
      const table=r.table;
      const vertices=r.W.concat(v.order);
      const term=([op,a,b,c])=>op==='name'?table.names[a]:
        op==='compose'?'compose(#'+b+', #'+c+', axis='+a+')':
          (op==='I'?'identity':op)+'(#'+a+')';
      paged(name+'代表项','先列 W，再按依赖次序列圈外顶点',['编号','顶点','项','属于 W'],vertices.length,
        i=>['#'+i,'v'+vertices[i],term(table.terms[i]),i<r.W.length?'是':'否']);
      if(!compiled)continue;
      const {cycle,trace}=extraction[id];
      paged(name+'根项所在的提升圈','按提升次序',['相位','表值','平方轴号','初段长度'],cycle.length,
        i=>[i,table.names[cycle[i]],q[id].rows[i].length?q[id].rows[i].join(', '):'无',s[id].alpha[i]]);
      paged(name+'原项与代换结果','原项从零编号，根为 #'+t.root,['原行','原项号','代换后','同相位表值','首次返回次数'],
        t.terms.length,i=>{
          const j=vertices.length+i,[x,k]=trace[j];
          return ['','#'+i,term(table.terms[j]),table.names[x],k];
        },i=>at.terms[i]);
    }
    if(!report.orbit)return;
    box.append(el('p','aside','首次返回次数在每个待定运算另取新值的扩张中计算。谱族由原呈示在指定根项上强制。'));
  }
  const item=(header,get)=>[header,...ids.map(id=>get(q[id],s[id]))];
  part('根资料',q.B?'左表与右表':'给定表').append(grid(['项目',...ids.map(id=>refs[id])],[
    item('周期',(_,t)=>t.period),item('根相位',t=>t.phase),item('返回参数',t=>t.rank),
    item('有效返回参数',(_,t)=>t.theta??'无'),item('逐位置最小根轴号',(_,t)=>t.minimum??'无'),
    item('逐位置逆谱族',(_,t)=>t.fullEmpty?'空':'非空'),
    item('普通轴列族',(_,t)=>t.ordinaryEmpty?'空':'非空')
  ]));
  if(p.kind==='bounds') {
    const d=p.cuts.length;
    const left=Array(d).fill(0),right=Array(d).fill(Infinity);
    for(const id of ids) {
      const a=s[id].alpha;
      for(let i=0;i<a.length;i++) {
        const v=(i+a.length-q[id].phase)%d;
        if(id==='A')left[v]=Math.max(left[v],a[i]);
        else right[v]=Math.min(right[v],a[i]);
      }
    }
    paged('初段长度的界','相位减根相位后模 '+d,['余数','左表最大值','证书界','右表最小值'],d,
      i=>[i,left[i],p.cuts[i],right[i]]);
  } else if(p.kind==='minimum') {
    const start=BigInt(q.A.rank),period=BigInt(s.A.period);
    paged('最小根轴号的核验','按取面方向',['返回参数','相位','第一轴平方'],
      Number(BigInt(s.A.theta)-start)+1,i=>{
        const r=start+BigInt(i),f=Number((BigInt(q.A.phase)+period-r%period)%period);
        return [r,f,s.A.alpha[f]?'有':'缺'];
      });
  }
  if(q.mode==='member'||p.kind==='sequence') {
    const given=q.mode==='member';
    const preview=part(given?'给定轴列':'分离轴列','层号从零起');
    const form=el('form','orbit-lookup'),label=el('label','','层号'),input=el('input'),output=el('output');
    input.value='0';
    input.inputMode='numeric';
    label.append(input);
    output.setAttribute('aria-live','polite');
    function value(n) {
      if(!given)return BigInt(p.u)+(n===0n?BigInt(p.l):n+1n);
      if(n<BigInt(q.prefix.length))return BigInt(q.prefix[Number(n)]);
      const off=n-BigInt(q.prefix.length),d=BigInt(q.block.length);
      return BigInt(q.block[Number(off%d)])+(off/d)*BigInt(q.step);
    }
    function update() {
      const text=input.value.trim();
      output.textContent=/^[0-9]{1,48}$/u.test(text)?'第 '+BigInt(text)+' 层取第 '+value(BigInt(text))+' 轴':
        '层号应为不超过 48 位的非负整数。';
    }
    form.addEventListener('submit',event=>{event.preventDefault();update()});
    input.addEventListener('input',update);
    form.append(label,button('查轴号',update),output);
    preview.append(form);
    update();
  }
  if(report.presentation)return;
  if(report.orbitInput) {
    const {question,extraction,locations}=report.orbitInput;
    const hint=el('p','aside','各表的等式呈示在指定根项上强制相应的谱族。首次返回次数在每个待定运算另取新值的扩张中计算。同相位的表值标示所处相位。');
    box.append(hint);
    for(const id of ids) {
      const t=question[id],loc=locations[id],{cycle,trace}=extraction[id];
      const name='表 '+refs[id]+' 的';
      paged(name+'根项所在的提升圈','按提升次序，从圈内最先声明的表值起',
        ['声明','相位','表值','平方轴号','初段长度'],cycle.length,
        i=>['',i,t.names[cycle[i]],q[id].rows[i].length?q[id].rows[i].join(', '):'无',s[id].alpha[i]],
        i=>loc.names[cycle[i]]);
      const term=([op,a,b,c])=>op==='name'?t.names[a]:
        op==='compose'?'compose(#'+b+', #'+c+', axis='+a+')':
          (op==='I'?'identity':op)+'(#'+a+')';
      paged(name+'项表','从零编号，根为 #'+(trace.length-1),
        ['原行','编号','项','同相位表值','首次返回次数'],trace.length,
        i=>['','#'+i,term(t.terms[i]),t.names[trace[i][0]],trace[i][1]],i=>loc.terms[i]);
    }
    return;
  }
  const lines=report.rows.filter(r=>r.kind==='orbitRow');
  let start=0;
  for(const id of ids) {
    const t=q[id],v=s[id],offset=start;
    paged('表 '+refs[id]+' 的平方记录',v.period+' 个相位',['原行','相位','平方轴号','初段长度'],v.period,
      i=>['',i,t.rows[i].length?t.rows[i].join(', '):'无',v.alpha[i]],i=>lines[offset+i].line);
    start+=v.period;
  }
}
