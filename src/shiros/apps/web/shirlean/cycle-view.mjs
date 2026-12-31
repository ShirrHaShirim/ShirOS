// DOM helpers. User input and source are always written as text.
export function cycleView(){
  function el(tag,cls='',...kids) {
    const item=document.createElement(tag);
    if(cls)item.className=cls;
    item.append(...kids);
    return item;
  }
  const box=(...items)=>el('div','cy-stack',...items);
  const row=(...items)=>el('div','cy-row',...items);
  const kicker=t=>el('small','cy-kicker',t);
  const h=t=>el('h3','cy-heading',t);
  const para=(...t)=>el('p','cy-copy',...t);
  const minor=(...t)=>el('p','cy-minor',...t);
  const rule=()=>el('div','cy-rule');
  const code=t=>el('code','cy-inline',t);
  const fmt=xs=>'('+xs.join(', ')+')';
  const range=n=>Array.from({length:n},(_,i)=>i);
  const nums=(a,b)=>range(b-a+1).map(i=>String(a+i));
  function button(title,run,cl='',label='') {
    const b=el('button','cy-btn '+cl,title);
    b.type='button';
    if(label)b.setAttribute('aria-label',label);
    b.addEventListener('click',run);
    return b;
  }
  function select(title,values,x,run,small=false){
    const item=el('select','cy-input');
    item.setAttribute('aria-label',title);
    for(const z of values) {
      const [id,text]=Array.isArray(z)?z:[z,z];
      const option=new Option(String(text),String(id));
      item.add(option);
    }
    item.value=String(x);
    item.addEventListener('change',()=>run(item.value));
    return small ? item : el('label','cy-field',el('span','',title),item);
  }
  function field(title,value){
    const t=el('textarea','cy-input cy-data');
    t.value=value;
    t.wrap='soft';
    t.spellcheck=false;
    t.rows=2;
    t.setAttribute('aria-label',title);
    return {t,label:el('label','cy-field cy-text',el('span','',title),t)};
  }
  function note(title,text,type='') {
    return el('div','cy-note '+type,el('strong','',title),para(text));
  }
  function formula(caption,expression,tag=''){
    return el('div','cy-form',el('span','',caption),code(expression),el('span','cy-value',tag));
  }
  function panel(title,detail,...content) {
    return el('section','cy-section',kicker(detail),h(title),...content);
  }
  function detail(title,...nodes){
    return el('details','cy-detail',el('summary','',title),box(...nodes));
  }
  function save(name,payload){
    const data=typeof payload==='string'?payload:JSON.stringify(payload,null,2)+'\n';
    const url=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=utf-8'}));
    const link=el('a');
    link.href=url;
    link.download=name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  function table(labels,rows) {
    const tab=el('table','cy-table',el('thead','',el('tr','',...labels.map(x=>el('th','',x)))),
      el('tbody','',...rows.map(r=>el('tr','',...r.map(t=>el('td','',String(t)))))));
    const wrap=el('div','cy-table-scroll',tab);
    wrap.tabIndex=0;
    wrap.setAttribute('role','region'); wrap.setAttribute('aria-label',labels.join('、'));
    return wrap;
  }
  // Draw each directed edge separately, including the two distinct arcs for g=2.
  function diagram(turns,selected){
    const ns='http://www.w3.org/2000/svg',g=turns.length;
    function svg(tag,attrs,body) {
      const out=document.createElementNS(ns,tag);
      for(const [k,v] of Object.entries(attrs))out.setAttribute(k,v);
      if(body!==undefined)out.textContent=body;
      return out;
    }
    const paper=svg('svg',{viewBox:'0 0 240 212',class:'cy-circle',role:'img',
      'aria-label':turns.map((u,i)=>'从 a'+i+' 到 a'+(i+1)%g+'，多走 '+u+' 周').join('。')});
    const point=(theta,r=72)=>[120+r*Math.cos(theta),106+r*Math.sin(theta)];
    const inc=2*Math.PI/g, angle=i=>inc*i-(g===2?Math.PI:Math.PI/2);
    paper.append(svg('circle',{cx:120,cy:106,r:44,class:'cy-center'}));
    paper.append(svg('text',{x:120,y:100,class:'cy-svg-label'},'起点 a'+selected));
    paper.append(svg('text',{x:120,y:123,class:'cy-svg-count'},(1+g*turns[selected])+' 步'));
    for(let i=0;i<g;i++){
      const a=angle(i),end=a+inc-.27;
      const p=point(a+.23),q=point(end),m=point(a+inc/2,94),node=point(a);
      const active=i===selected?' cy-current':'';
      paper.append(svg('path',{d:'M '+p+' A 72 72 0 0 1 '+q,class:'cy-arc'+active}));
      paper.append(svg('path',{d:'M '+point(end+.056)+' L '+point(end-.085,68)+' L '+point(end-.085,76)+' Z',class:'cy-point'+active}));
      paper.append(svg('text',{x:m[0],y:m[1]+4,class:'cy-svg-edge'+active},'f'+i));
      paper.append(svg('circle',{cx:node[0],cy:node[1],r:15,class:'cy-node'+active}));
      paper.append(svg('text',{x:node[0],y:node[1]+4,class:'cy-svg-node'+active},'a'+i));
    }
    return paper;
  }
  function pathLine(tag,word,groups){
    const out=el('div','cy-letters');
    const end=word.length>40?32:word.length;
    let i=0;
    for(const [j,n] of (groups||[word.length]).entries()){
      if(i>=end)break;
      const span=el('span','cy-segment'+(j%2===0?'':' cy-odd'));
      for(let k=0;k<n&&i<end;k++,i++)span.append(el('span','cy-letter','f'+word[i]));
      out.append(span);
    }
    if(end<word.length) out.append(code('… 另 '+(word.length-end)+' 步'));
    return el('div','cy-path',el('strong','',tag),out,el('small','',word.length+' 步'));
  }
  return {el,box,row,kicker,h,para,minor,rule,code,fmt,range,nums,button,select,field,note,
    formula,panel,detail,save,table,diagram,pathLine};
}
