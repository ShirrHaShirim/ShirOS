/* Source paragraph indices stay stable while only nearby text has DOM nodes. */
(() => {
  'use strict';
  const key=value=>value.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'');
  function alignChapters(original,translation,overrides={}){
    const matches=new Map(),used=new Set(),byTitle=new Map();
    for(const section of translation){const name=key(section.title);byTitle.set(name,byTitle.has(name)?null:section);}
    for(const section of original){
      if(Object.hasOwn(overrides,section.id)){
        const target=translation.find(t=>t.id===overrides[section.id]);
        matches.set(section.id,target&&!used.has(target.id)?target:null);if(target)used.add(target.id);
      }
    }
    for(const section of original){
      if(matches.has(section.id))continue;const target=byTitle.get(key(section.title));
      if(target&&!used.has(target.id)){matches.set(section.id,target);used.add(target.id);}
    }
    if(original.length===translation.length)original.forEach((section,index)=>{
      if(!matches.has(section.id)&&!used.has(translation[index].id)){matches.set(section.id,translation[index]);used.add(translation[index].id);}
    });
    const rows=[],emitted=new Set();let cursor=0;
    for(const section of original){
      const target=matches.get(section.id)||null,index=target?translation.indexOf(target):-1;
      while(index>=cursor&&cursor<index){const extra=translation[cursor++];if(!used.has(extra.id)){rows.push({original:null,translation:extra});emitted.add(extra.id);}}
      rows.push({original:section,translation:target});if(target){emitted.add(target.id);cursor=Math.max(cursor,index+1);}
    }
    for(const section of translation)if(!emitted.has(section.id))rows.push({original:null,translation:section});
    return rows;
  }
  function chunkParagraphs(paragraphs){
    const chunks=[];let items=[],size=0;
    paragraphs.forEach((text,index)=>{
      if(items.length&&(items.length>=10||size+text.length>5000)){chunks.push(items);items=[];size=0;}
      items.push({text,index});size+=text.length;
    });
    if(items.length)chunks.push(items);return chunks;
  }
  function create({root,host,selected,original,translation,overrides,links,contents,toolbar,label,placingBookmark,onLayout,heightCache=new Map()}){
    const comparing=!!(original&&translation),specs=comparing?alignChapters(original.sections,translation.sections,overrides):selected.sections.map(section=>({selected:section}));
    const chunks=[],cells=[],navigation=[],byLocation=new Map(),timers=new Set();
    let disposed=false,frame=0,geometry=true,current=null,positions=[],offset=0,lastWidth=0,pending=null;
    const element=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n;};
    host.classList.add('is-windowed');host.classList.toggle('is-comparing',comparing);
    const location=(textId,sectionId)=>textId+'\0'+sectionId;
    function mount(block){
      if(block.mounted||disposed)return;block.mounted=true;
      const fragment=document.createDocumentFragment();
      for(const record of block.records){const p=element('p','',record.text);p.dataset.paragraphIndex=record.index;if(placingBookmark)p.tabIndex=0;fragment.append(p);}
      block.node.style.height='';block.node.replaceChildren(fragment);schedule(true);
    }
    function unmount(block){
      if(!block.mounted||block.pinned||block.node.contains(document.activeElement))return;
      const selection=getSelection();if(selection?.rangeCount&&(block.node.contains(selection.anchorNode)||block.node.contains(selection.focusNode)))return;
      const height=block.node.getBoundingClientRect().height;
      block.height=height;block.measured=true;heightCache.set(block.cacheKey,height);block.node.style.height=height+'px';block.node.replaceChildren();block.mounted=false;schedule(true);
    }
    for(const spec of specs){
      const row=element('div','lit-chapter-pair'),parts=comparing?[[original,spec.original],[translation,spec.translation]]:[[selected,spec.selected]];host.append(row);
      for(const [text,section] of parts){
        const paper=element('article','lit-reading-paper');row.append(paper);
        if(!section){paper.classList.add('lit-unpaired-chapter');paper.append(element('small','',label('未对应章节')));continue;}
        paper.lang=text.language;paper.dataset.textId=text.id;paper.dataset.active=String(text.id===selected.id);paper.setAttribute('aria-label',label(text.kind==='original'?'原文':'译文'));
        const chunk=element('section','lit-text-section');chunk.dataset.sectionId=section.id;paper.append(chunk);
        if(text.id===selected.id){chunk.id='lit-section-'+section.id;navigation.push({row,section,link:links.get(section.id)});}
        chunk.append(element('h2','',section.title));
        const cell={paper,section,text,blocks:[],width:0};cells.push(cell);byLocation.set(location(text.id,section.id),cell);
        for(const records of chunkParagraphs(section.paragraphs)){
          const node=element('div','lit-reader-chunk'),block={node,records,cell,mounted:false,measured:false,height:0,visible:false,pinned:false};
          cell.blocks.push(block);chunks.push(block);chunk.append(node);
        }
      }
    }
    function estimate(cell,width,fontSize,lineHeight){
      for(const block of cell.blocks){
        block.cacheKey=[cell.text.id,cell.text.revision||0,cell.section.id,block.records[0].index,Math.round(width),fontSize].join(':');
        const saved=heightCache.get(block.cacheKey);block.measured=saved!==undefined;
        block.height=saved??block.records.reduce((sum,record)=>{
          const wide=/[\u3400-\u9fff]/.test(record.text.slice(0,100)),lines=record.text.split('\n');
          return sum+lines.reduce((n,line)=>n+Math.max(1,Math.ceil(line.length*fontSize*(wide?.95:.51)/Math.max(40,width))),0)*lineHeight+fontSize*1.4;
        },0);
        if(!block.mounted)block.node.style.height=Math.max(1,block.height)+'px';
      }
    }
    function measureCells(){
      const readings=cells.map(cell=>{const style=getComputedStyle(cell.paper);return{cell,width:cell.paper.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight),fontSize:parseFloat(getComputedStyle(host).getPropertyValue('--lit-font-size'))||20};});
      for(const {cell,width,fontSize} of readings)if(width!==cell.width){cell.width=width;estimate(cell,width,fontSize,fontSize*1.95);}
    }
    function updateCurrent(){
      // Fractional scroll positions can stop just short of the chapter boundary.
      const y=root.scrollTop+offset+25;let low=0,high=positions.length;
      while(low<high){const mid=(low+high)>>1;if(positions[mid].top<=y)low=mid+1;else high=mid;}
      const next=positions[Math.max(0,low-1)];if(!next||current?.link===next.link)return;
      if(current?.link){current.link.classList.remove('is-current');current.link.removeAttribute('aria-current');}
      current=next;
      if(current.link){current.link.classList.add('is-current');current.link.setAttribute('aria-current','location');
        if(!contents.inert&&!contents.matches(':hover')){const a=current.link.getBoundingClientRect(),b=contents.getBoundingClientRect();if(a.top<b.top)contents.scrollTop+=a.top-b.top-8;else if(a.bottom>b.bottom)contents.scrollTop+=a.bottom-b.bottom+8;}
      }
    }
    function flush(){
      frame=0;if(disposed||!host.isConnected)return;
      if(geometry){geometry=false;const base=root.getBoundingClientRect().top-root.scrollTop;
        offset=toolbar.getBoundingClientRect().height+(matchMedia('(max-width:650px)').matches&&!contents.inert?contents.getBoundingClientRect().height+12:0);
        positions=navigation.map(item=>({...item,top:item.row.getBoundingClientRect().top-base}));
        // Cache mounted heights once per layout batch, never once per scroll event.
        for(const block of chunks)if(block.mounted){block.height=block.node.getBoundingClientRect().height;block.measured=true;heightCache.set(block.cacheKey,block.height);}
        onLayout?.();
      }
      if(pending){
        const rect=pending.rect(),delta=rect?rect.top-root.getBoundingClientRect().top-pending.top:0;
        if(Math.abs(delta)>1){root.scrollTop+=delta;pending.stable=0;}else pending.stable++;
        if(pending.stable>=3||performance.now()>pending.until)pending=null;else schedule(true);
      }
      updateCurrent();
    }
    function schedule(changed=false){geometry||=changed;if(!frame&&!disposed)frame=requestAnimationFrame(flush);}
    const observer=new IntersectionObserver(entries=>{
      const exits=[];
      for(const entry of entries){const block=entry.target._litBlock;block.visible=entry.isIntersecting;if(entry.isIntersecting)mount(block);else exits.push(block);}
      for(const block of exits)unmount(block);
    },{root,rootMargin:'1400px 0px'});
    measureCells();
    for(const block of chunks){block.node._litBlock=block;observer.observe(block.node);}
    if(chunks[0])mount(chunks[0]);
    const resize=new ResizeObserver(entries=>{const width=entries[0].contentRect.width;if(Math.abs(width-lastWidth)<.5)return;lastWidth=width;measureCells();schedule(true);});resize.observe(host);
    const fontChanged=()=>{for(const cell of cells)cell.width=0;measureCells();schedule(true);};document.fonts?.addEventListener('loadingdone',fontChanged);
    const onScroll=()=>schedule();root.addEventListener('scroll',onScroll,{passive:true});schedule(true);
    const cancelNavigation=()=>{pending=null;};
    for(const event of ['wheel','touchstart','pointerdown','keydown'])root.addEventListener(event,cancelNavigation,{passive:true});
    function align(rect,top){pending={rect,top,until:performance.now()+600,stable:0};schedule(true);}
    function paragraph(mark,ensure=false){
      const cell=byLocation.get(location(mark.text_id,mark.section_id));if(!cell)return null;
      const block=cell.blocks.find(b=>b.records.some(record=>record.index===(mark.paragraph_index||0)));if(!block)return null;
      if(ensure){block.pinned=true;mount(block);const timer=setTimeout(()=>{timers.delete(timer);block.pinned=false;if(!block.visible)unmount(block);},600);timers.add(timer);}
      return block.node.querySelector('p[data-paragraph-index="'+(mark.paragraph_index||0)+'"]');
    }
    function go(sectionId){
      const cell=byLocation.get(location(selected.id,sectionId));if(!cell)return;
      paragraph({text_id:selected.id,section_id:sectionId,paragraph_index:0},true);
      const rect=()=>cell.paper.parentElement.getBoundingClientRect();
      // Scroll only the reader, keeping the sticky directory and its hit targets still.
      root.scrollTop+=rect().top-root.getBoundingClientRect().top-offset-24;align(rect,offset+24);
    }
    function capture(){
      const line=root.getBoundingClientRect().top+toolbar.getBoundingClientRect().height+24;
      const candidates=[...host.querySelectorAll('article[data-active="true"] p')];
      for(const p of candidates){const rect=p.getBoundingClientRect();if(rect.bottom>=line)return{text_id:selected.id,section_id:p.closest('.lit-text-section').dataset.sectionId,paragraph_index:Number(p.dataset.paragraphIndex),top:rect.top-root.getBoundingClientRect().top};}
      return null;
    }
    function restore(mark){const p=paragraph(mark,true);if(p){root.scrollTop+=p.getBoundingClientRect().top-root.getBoundingClientRect().top-mark.top;align(()=>p.getBoundingClientRect(),mark.top);}schedule(true);}
    return{paragraph,go,capture,restore,align,refresh(){measureCells();schedule(true);},dispose(){disposed=true;cancelAnimationFrame(frame);observer.disconnect();resize.disconnect();document.fonts?.removeEventListener('loadingdone',fontChanged);root.removeEventListener('scroll',onScroll);for(const event of ['wheel','touchstart','pointerdown','keydown'])root.removeEventListener(event,cancelNavigation);for(const timer of timers)clearTimeout(timer);if(heightCache.size>5000)heightCache.clear();}};
  }
  window.ShirosLiteratureReader={alignChapters,chunkParagraphs,create};
})();
