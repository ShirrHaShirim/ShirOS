/* Searchable choices and non-destructive annotation overlays for the windowed reader. */
(() => {
  'use strict';
  function picker({host,label,options=[],selected=[],load,multiple=true,custom=false,compact=false,iconOnly=false,onChange,helpers}){
    const {node,button,ui}=helpers,box=node('div',undefined,'lit-picker'+(compact?' is-compact':'')),heading=node('span',ui(label),'lit-picker-label'),chips=node('div',undefined,'lit-picker-chips'),details=node('details'),summary=node('summary'),panel=node('div',undefined,'lit-picker-panel'),search=node('input'),list=node('div',undefined,'lit-picker-options'),status=node('small',undefined,'lit-picker-status');
    const known=new Map(options.map(o=>[String(o.id),o])),chosen=new Map();
    for(const value of selected){const o=typeof value==='object'?value:known.get(String(value))||{id:String(value),title:String(value)};if(o?.id)chosen.set(String(o.id),o);}
    heading.id='lit-picker-'+Math.random().toString(36).slice(2);box.setAttribute('role','group');box.setAttribute('aria-labelledby',heading.id);search.type='search';search.placeholder=ui('搜索…');search.setAttribute('aria-label',ui(label)+' · '+ui('搜索…'));list.setAttribute('role','group');list.setAttribute('aria-label',ui(label));panel.append(search,list,status);details.append(summary,panel);box.append(heading,chips,details);host.append(box);
    let clear=null;if(iconOnly){box.classList.add('is-icon-only');const header=node('header',undefined,'lit-picker-heading');clear=button(ui('清除'),()=>{chosen.clear();changed();},'art-link');header.append(node('strong',ui(label)),clear);panel.prepend(header);}
    let items=options,total=items.length,query='',request=0,delay=null,loaded=false,disposed=false,loading=false;
    const changed=()=>{draw();box.dispatchEvent(new Event('change',{bubbles:true}));onChange?.([...chosen.keys()]);};
    function toggle(o){const id=String(o.id);if(multiple&&chosen.has(id))chosen.delete(id);else{if(!multiple)chosen.clear();chosen.set(id,o);}changed();if(!multiple)details.open=false;}
    function draw(){
      chips.replaceChildren();for(const [id,o]of chosen){const chip=button(o.title+(multiple?' ×':''),()=>{if(multiple){chosen.delete(id);changed();}else{details.open=!details.open;}},'lit-picker-chip');chip.setAttribute('aria-label',ui(multiple?'移除 {0}':'选择 {0}',o.title));chips.append(chip);}
      if(iconOnly){summary.replaceChildren(helpers.icon('filter'));const description=ui(label)+(chosen.size?' · '+ui('{0} 项',chosen.size):'');summary.setAttribute('aria-label',description);summary.title=description;clear.disabled=!chosen.size;}else summary.textContent=multiple?ui(label)+(chosen.size?' · '+chosen.size:''):[...chosen.values()][0]?.title||ui(label);box.classList.toggle('has-selection',chosen.size>0);list.replaceChildren();
      const visible=load?items:options.filter(o=>(o.title+' '+(o.note||'')+' '+o.id).toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()));
      for(const o of visible){const b=button(undefined,()=>toggle(o),'lit-picker-option'),copy=node('span');copy.append(node('strong',o.title));if(o.note)copy.append(node('small',o.note));b.append(copy,node('span',chosen.has(String(o.id))?'✓':''));b.setAttribute('role',multiple?'checkbox':'radio');b.setAttribute('aria-checked',String(chosen.has(String(o.id))));list.append(b);}
      if(!visible.length&&!loading)list.append(node('p',ui('没有匹配的选项')));
      if(custom&&/^[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*$/.test(search.value.trim())&&!options.some(o=>o.id.toLowerCase()===search.value.trim().toLowerCase())){const value=search.value.trim();list.append(button(ui('使用语言代码 {0}',value),()=>toggle({id:value,title:value}),'lit-picker-option'));}
      if(load&&items.length<total){const more=button(ui('加载更多'),()=>fetchItems(true),'lit-picker-option');more.disabled=loading;list.append(more);}
    }
    async function fetchItems(append=false){
      const seq=++request;loading=true;status.textContent=ui('正在读取…');draw();
      try{const result=await load(query,append?items.length:0);if(disposed||seq!==request||!box.isConnected)return;items=append?[...items,...result.items]:result.items;total=result.total??items.length;loaded=true;status.textContent='';}
      catch{if(!disposed&&seq===request){items=[];total=0;status.textContent=ui('选项读取失败，请重新搜索。');}}
      finally{if(seq===request){loading=false;draw();}}
    }
    details.addEventListener('toggle',()=>{if(details.open&&compact){const rect=box.getBoundingClientRect(),width=Math.min(280,innerWidth-40);panel.style.left=(Math.max(12,Math.min(rect.left,innerWidth-width-12))-rect.left)+'px';}if(details.open&&load&&!loaded)fetchItems();});
    search.addEventListener('input',()=>{if(!load){draw();return;}clearTimeout(delay);request++;query=search.value;delay=setTimeout(()=>fetchItems(),200);});
    Object.defineProperties(box,{values:{get:()=>[...chosen.keys()]},selectedItems:{get:()=>[...chosen.values()]},value:{get:()=>[...chosen.keys()][0]||''}});
    box.selectItem=o=>{chosen.set(String(o.id),o);changed();};
    box.setOrder=ids=>{const ordered=ids.map(id=>[id,chosen.get(id)]).filter(([,o])=>o);chosen.clear();for(const [id,o]of ordered)chosen.set(id,o);changed();};
    box.addAction=b=>box.append(b);
    box.closest('dialog')?.addEventListener('close',()=>{disposed=true;request++;clearTimeout(delay);},{once:true});draw();return box;
  }
  function selectionAnchor(selection,host){
    if(!selection?.rangeCount||selection.isCollapsed)return null;const range=selection.getRangeAt(0),paragraph=n=>(n.nodeType===Node.ELEMENT_NODE?n:n.parentElement)?.closest('p[data-paragraph-index]'),start=paragraph(range.startContainer),end=paragraph(range.endContainer);
    if(!start||!end||!host.contains(start)||!host.contains(end)||start.closest('.lit-text-section')!==end.closest('.lit-text-section'))return null;
    const offset=(p,n,o)=>{const r=document.createRange();r.selectNodeContents(p);r.setEnd(n,o);return r.toString().length;};
    const section=start.closest('.lit-text-section'),paper=start.closest('.lit-reading-paper');
    return{text_id:paper.dataset.textId,section_id:section.dataset.sectionId,paragraph_index:Number(start.dataset.paragraphIndex),text_offset:offset(start,range.startContainer,range.startOffset),end_paragraph_index:Number(end.dataset.paragraphIndex),end_offset:offset(end,range.endContainer,range.endOffset),quote:range.toString()};
  }
  function annotations({root,host,work,paragraph,editable,onEdit,onDelete,helpers}){
    const {node,button,ui}=helpers,events=new AbortController(),signal=events.signal;let card=null,anchor=null;
    function dismiss(){if(card?.matches(':popover-open'))card.hidePopover();}
    function show(note,marker){
      dismiss();anchor=marker;card=node('aside',undefined,'lit-annotation-card');card.id='lit-note-'+note.id;card.popover='auto';card.setAttribute('role','dialog');card.setAttribute('aria-label',ui('注释'));card.tabIndex=-1;
      const head=node('header'),close=button('×',dismiss,'lit-icon-button');close.setAttribute('aria-label',ui('关闭注释'));head.append(node('strong',ui('注释')),close);card.append(head,node('blockquote',note.quote),node('p',note.content,'lit-annotation-content'),node('small',ui(note.source==='ai'?'AI 注释':'人工注释')+(note.model?' · '+note.model:'')));
      if(editable){const actions=node('div',undefined,'lit-annotation-actions');actions.append(button(ui('编辑注释'),()=>{dismiss();onEdit(note);}),button(ui('删除注释'),()=>{dismiss();onDelete(note);}));card.append(actions);}
      const current=card;marker.setAttribute('aria-expanded','true');marker.setAttribute('aria-controls',card.id);card.addEventListener('toggle',event=>{if(event.newState==='closed'){marker.setAttribute('aria-expanded','false');current.remove();if(card===current){card=null;anchor=null;}}});
      document.body.append(card);card.showPopover();const rect=marker.getBoundingClientRect();card.style.left=Math.max(12,Math.min(rect.right-24,innerWidth-card.offsetWidth-12))+'px';const height=card.getBoundingClientRect().height;card.style.top=Math.max(12,rect.bottom+8+height<innerHeight?rect.bottom+8:rect.top-height-8)+'px';card.focus({preventScroll:true});
    }
    function paint(){
      if(card)dismiss();host.querySelectorAll('.lit-annotation-marker').forEach(n=>n.remove());const ranges=[],occupied=new Map();
      for(const [index,note]of (work.annotations||[]).entries()){
        if(note.stale)continue;const end=paragraph({...note,paragraph_index:note.end_paragraph_index??note.paragraph_index}),text=end?.firstChild;if(!text||text.nodeType!==Node.TEXT_NODE||!text.length)continue;
        const offset=Math.min(text.length-1,Math.max(0,note.end_offset-1)),range=document.createRange();range.setStart(text,offset);range.setEnd(text,offset+1);const rect=range.getBoundingClientRect(),paper=end.closest('.lit-reading-paper'),base=paper.getBoundingClientRect();
        const marker=button(String(index+1),()=>show(note,marker),'lit-annotation-marker');marker.dataset.annotationId=note.id;marker.setAttribute('aria-label',ui('注释 {0}',index+1)+' · '+note.quote.slice(0,40));marker.setAttribute('aria-haspopup','dialog');marker.setAttribute('aria-expanded','false');
        const key=[paper.dataset.textId,Math.round(rect.right/20),Math.round(rect.top/20)].join(':'),slot=occupied.get(key)||0;occupied.set(key,slot+1);marker.style.left=Math.min(paper.clientWidth-22,rect.right-base.left+2)+'px';marker.style.top=(rect.top-base.top-8-slot*16)+'px';paper.append(marker);
        const start=paragraph(note);if(start?.firstChild?.nodeType===Node.TEXT_NODE){const highlight=document.createRange();try{highlight.setStart(start.firstChild,note.text_offset);highlight.setEnd(text,note.end_offset);ranges.push(highlight);}catch{}}
      }
      if(window.Highlight&&CSS.highlights)CSS.highlights.set('lit-annotations',new Highlight(...ranges));
    }
    root.addEventListener('scroll',event=>{if(!card?.contains(event.target))dismiss();},{capture:true,passive:true,signal});
    root.addEventListener('wheel',dismiss,{passive:true,signal});root.addEventListener('touchmove',dismiss,{passive:true,signal});window.addEventListener('resize',dismiss,{signal});
    window.addEventListener('scroll',event=>{if(!card?.contains(event.target))dismiss();},{capture:true,passive:true,signal});window.addEventListener('blur',dismiss,{signal});
    return{paint,dismiss,dispose(){events.abort();dismiss();card?.remove();host.querySelectorAll('.lit-annotation-marker').forEach(n=>n.remove());if(CSS.highlights)CSS.highlights.delete('lit-annotations');}};
  }
  document.addEventListener('click',event=>{const path=event.composedPath();for(const details of document.querySelectorAll('.lit-picker details[open]'))if(!path.includes(details.parentElement))details.open=false;});
  document.addEventListener('keydown',event=>{if(event.key!=='Escape')return;const opened=[...document.querySelectorAll('.lit-picker details[open]')];if(opened.length){event.preventDefault();event.stopPropagation();for(const details of opened){details.open=false;details.querySelector('summary')?.focus();}}});
  window.ShirosLiteratureFeatures={picker,selectionAnchor,annotations};
})();
