/* Art navigation and read-only projections. Domain records remain in their own libraries. */
(() => {
  'use strict';
  const I = window.ShirosI18n, ui = I.message;
  I.register({
    '艺术':'Art','艺术首页':'Art home','← 艺术首页':'← Art home','艺术，日常之间。':'Art, in everyday life.',
    '从一部作品出发，留下自己的审美线索。':'Start with a work. Follow your own connections.',
    '进入人物 / 组织':'Explore people & organizations','艺术领域':'Libraries','已开放':'Available','建设中':'Coming later',
    '音乐':'Music','文学':'Literature','电影':'Film','绘画':'Painting','装置':'Installation art','雕塑与现代装置艺术':'Sculpture & contemporary installations','雕塑':'Sculpture','摄影':'Photography','建筑':'Architecture','戏剧':'Theatre',
    '作品、录音与发行':'Works, recordings & releases','原文与译文':'Original texts & translations','电影与剧集':'Films & series',
    '图像与创作':'Images & creation','作品与多角度照片':'Works & multiple views','影像与被摄对象':'Images & subjects','照片、设计图与平面图':'Photos, designs & plans','作品、制作与演出':'Works, productions & performances',
    '最近加入的作品':'Recently added works','返回电影人物库':'Back to film people','返回{0}人物库':'Back to {0} people','绘画想看':'Painting wishlist','摄影想看':'Photography wishlist','快捷作品':'Quick access','最近加入的音乐作品':'Recently added music works','浏览作品库':'Browse works',
    '珍藏':'Treasures','常驻':'Regulars','想反复回到的作品':'The works you treasure','放在手边，随时回来':'Keep your favourites close',
    '目前显示音乐发行收藏':'Showing music release collections','查看全部':'View all','艺术日常':'Art life',
    '聆听史':'Listening history','回看听过的声音':'Revisit your listening','正在阅读':'Currently reading','接着上次的文字':'Pick up where you left off',
    '已读':'Finished reading','回看阅读足迹':'Revisit your reading','想听、想读、想看':'Listen, read & watch next',
    '正在读取…':'Loading…','读取未完成':'Could not load this section','重试':'Retry','还没有作品':'No works yet',
    '先去音乐作品库看看。':'Explore the music works library.', '还没有加入珍藏':'No treasures yet','还没有加入常驻':'No regulars yet',
    '在音乐发行页添加收藏后，会显示在这里。':'Add releases to your collections to see them here.',
    '人物与组织':'People & organisations','录音库':'Recordings','发行库':'Releases','人物 / 组织库':'People / organisations','人物 / 组织总库 →':'All people / organisations →','返回发行库':'Back to releases','浏览音乐人物与组织':'Browse music people & organisations',
    '返回艺术首页':'Back to art home','这个领域还在建设中':'This library is coming later',
    '这里将围绕作品，整理资料、关联与个人体验。':'A place for works, their connections and your experiences.',
    '建档与检索尚未开放':'Cataloguing and search are not available yet',
    '阅读记录尚未开放':'Reading records are not available yet','文学库开放后，在这里继续阅读与回看记录。':'Continue reading and revisit your records here once literature is available.',
    '浏览文学入口':'Explore literature','音乐想听':'Music wishlist','查看已有的想听发行':'Browse releases on your wishlist',
    '想读 / 想看':'Read / watch next','文学与电影愿望单将在对应库开放后接入。':'Reading and film wishlists will arrive with their libraries.',
    '{0} 项':'{0} items','资料已不可用，请返回作品库。':'This record is no longer available. Return to the library.',
    '文学想读':'Reading wishlist','电影愿望单将在对应库开放后接入。':'Film wishlists will arrive with the film library.','换一句':'Another quote','查看出处':'View source','中文为界面译文':'Chinese is an interface translation',
    '展开分类目录':'Expand classifications','收起分类目录':'Collapse classifications','专辑与发行':'Albums & releases','戏剧想看':'Theatre wishlist',
  });
  const root = document.getElementById('art-view');
  const paths = {
    music:'M9 18V5l12-2v13M9 9l12-2M9 18c0 2-6 3-6 0s6-3 6 0m12-2c0 2-6 3-6 0s6-3 6 0',
    literature:'M12 5v16M3 3l9 2 9-2v16l-9 2-9-2z',
    film:'M3 4h18v16H3zM7 4v16M17 4v16M3 9h4m-4 6h4m10-6h4m-4 6h4',
    painting:'M3 3h18v18H3zM3 17l6-7 5 6 3-3 4 5M15 7h.01',
    sculpture:'M6 21h12M8 17h8v4H8zM8 17l-2-7 6-7 6 7-2 7M6 10h12M12 3v14',
    photography:'M3 7h5l2-3h4l2 3h5v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    architecture:'M3 21h18M5 21V9l7-6 7 6v12M9 21v-6h6v6M9 10h6',
    stage:'M3 4c4 2 6 2 10 0v8c0 4-5 6-5 6s-5-2-5-6zM6 9h1m2 0h1M6 13h4M16 7l5 1v8c0 4-5 6-5 6l-3-2',
    people:'M8 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M1 21v-3c0-6 14-6 14 0v3M16 4c5 0 5 7 0 7m2 4c3 0 5 2 5 6',
    history:'M3 5v5h5M3 10a9 9 0 1 1 1 8M12 7v6l4 2',
    heart:'M12 21 3 12C-3 4 7-1 12 6c5-7 15-2 9 6z',
    star:'m12 2 3 6 7 1-5 5 1 8-6-4-6 4 1-8-5-5 7-1z',
  };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    const path = document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',paths[name] || paths.literature);svg.append(path);return svg;
  }
  function node(tag, text, cls) { const n=document.createElement(tag);if(text!==undefined)I.text(n,text);if(cls)n.className=cls;return n; }
  function button(text, run, cls='art-link') { const n=node('button',text,cls);n.type='button';n.addEventListener('click',run);return n; }
  let trail=null;
  function renderTrail(){
    if(trail===null)return;const host=document.getElementById('view-title');host.classList.toggle('art-trail',!!trail);host.replaceChildren();
    if(!trail){I.text(host,ui('艺术'));return;}
    const home=button(ui('艺术'),()=>document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'art'}})),'art-trail-home');I.attribute(home,'aria-label',ui('返回艺术首页'));
    const separator=node('span','›','art-trail-separator');separator.setAttribute('aria-hidden','true');const current=node('span',ui(trail));current.setAttribute('aria-current','page');host.append(home,separator,current);
  }
  window.ShirosArtNavigation={set(label=''){trail=label;renderTrail();},refresh:renderTrail,clear(){trail=null;document.getElementById('view-title').classList.remove('art-trail');}};
  const domains = [
    ['music','音乐','作品、录音与发行'],['literature','文学','原文与译文'],['film','电影','电影与剧集'],
    ['painting','绘画','图像与创作'],['sculpture','装置','雕塑与现代装置艺术'],['photography','摄影','影像与被摄对象'],
    ['architecture','建筑','照片、设计图与平面图'],['stage','戏剧','作品、制作与演出'],
  ];
  const sections = [
    {key:'works',title:'快捷作品',copy:'最近加入的作品',target:{library:'work'},payload:{kind:'work',root_works:true,view:'all',sort:'newest',limit:6,offset:0,cross_library:false}},
    {key:'featured',title:'珍藏',copy:'想反复回到的作品',target:{collection:'featured'},payload:{kind:'release',view:'featured',sort:'newest',limit:4,offset:0,cross_library:false}},
    {key:'frequent',title:'常驻',copy:'放在手边，随时回来',target:{collection:'frequent'},payload:{kind:'release',view:'frequent',sort:'newest',limit:4,offset:0,cross_library:false}},
  ];
  const collectionDomains=[['music','音乐'],['literature','文学'],['film','电影'],...Object.entries(window.ShirosArtSchema.configs).map(([key,value])=>[key,value.label])];
  const collectionChoices=[['','全部作品'],['featured','珍藏'],['frequent','常驻']];
  I.register({'全部状态':'All statuses','全部领域 →':'All arts →','收藏范围':'Collection scope','查看全部 →':'View all →'});
  function collectionTabs(active,changed,items=collectionChoices){
    const nav=node('nav',undefined,'art-collection-nav');nav.setAttribute('aria-label',ui('收藏范围'));
    for(const [value,label]of items){const b=button(ui(label),()=>changed(value),'art-collection-tab');b.dataset.artCollection=value;b.setAttribute('aria-pressed',String(value===active));I.attribute(b,'aria-label',ui(label));if(['featured','frequent'].includes(value)){const mark=node('span',value==='featured'?'★':'♥',value==='featured'?'collection-star':'collection-heart');mark.setAttribute('aria-hidden','true');b.replaceChildren(mark,node('span',ui(label)));}nav.append(b);}return nav;
  }
  function collectionControls(active,changed,items){
    const controls=node('div',undefined,'art-collection-controls');controls.append(collectionTabs(active,changed,items));
    if(['featured','frequent'].includes(active))controls.append(button(ui('全部领域 →'),()=>document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'art',target:{shelf:active}}})),'art-link art-collection-overview'));return controls;
  }
  function collectionTitle(domain,collection){const name=collectionDomains.find(d=>d[0]===domain)?.[1]||domain,label=collectionChoices.find(c=>c[0]===collection)?.[1]||(collection==='wishlist'?'想看':'');return collection?ui(name)+' · '+ui(label):name;}
  function membershipButton(key,selected,run){
    const b=button(undefined,async()=>{b.disabled=true;try{await run();}finally{b.disabled=false;}},'music-membership-toggle art-membership-toggle '+(key==='featured'?'star':'heart'));
    b.dataset.membership=key;b.setAttribute('aria-pressed',String(selected));I.attribute(b,'aria-label',ui(key==='featured'?'珍藏':'常驻'));
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS(svg.namespaceURI,'path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    path.setAttribute('d',key==='featured'?'m12 3 2.78 5.63 6.22.9-4.5 4.39 1.06 6.2L12 17.2l-5.56 2.92 1.06-6.2L3 9.53l6.22-.9Z':'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z');svg.append(path);b.append(svg);return b;
  }
  window.ShirosArtCollections={tabs:collectionTabs,controls:collectionControls,title:collectionTitle,membershipButton};
  let generation=0, controller=null, cacheToken=null, quoteIndex=-1;
  function quoteHero() {
    const hero=node('header',undefined,'art-hero'),intro=node('div',undefined,'art-hero-copy');
    intro.append(node('span','ART LIBRARY','art-eyebrow'),node('h1',ui('艺术首页'),'art-sr-only'));
    const figure=node('figure',undefined,'art-quote'),quote=node('blockquote'),cite=node('figcaption'),source=node('a');
    source.target='_blank';source.rel='noopener noreferrer';I.attribute(source,'aria-label',ui('查看出处'));
    cite.append(source);figure.append(quote,cite);intro.append(figure);
    const draw=()=>{
      const value=window.ShirosArtQuotes[quoteIndex];figure.dataset.quoteId=value.id;
      I.text(quote,I.language==='en'?value.en:value.zh);
      I.text(source,'— '+(I.language==='en'?value.authorEn:value.authorZh)+' · '+(I.language==='en'?value.workEn:value.workZh));
      source.href=value.url;
    };
    const choose=()=>{
      const values=window.ShirosArtQuotes,random=crypto.getRandomValues(new Uint32Array(1))[0];
      quoteIndex=quoteIndex<0?random%values.length:(quoteIndex+1+random%(values.length-1))%values.length;
      draw();
    };
    const actions=node('div',undefined,'art-hero-actions');actions.append(button(ui('进入人物 / 组织'),openPeople,'primary-button'),button(ui('换一句'),choose));
    hero.append(intro,actions);choose();return hero;
  }
  const cache=new Map(), images=new Set();let observer=null;
  function navigate(target={}) { document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'music',target}})); }
  function openPeople() { document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'art',target:{panel:'people'}}})); }
  function cleanup() { generation++;controller?.abort();controller=null;observer?.disconnect();for(const url of images)URL.revokeObjectURL(url);images.clear(); }
  async function request(action,payload,signal) {
    const response=await fetch('/ui-api/music/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify(payload),signal});
    if(!response.ok)throw new Error('art.read_failed');return action==='image-read'?response.blob():response.json();
  }
  function sectionHeading(title,copy,action) {
    const header=node('header',undefined,'art-section-heading'),text=node('div');text.append(node('h2',ui(title)),node('p',ui(copy)));header.append(text);if(action)header.append(action);return header;
  }
  function linkHeading(header,title,run){
    header.querySelector('h2').replaceChildren(button(ui(title),run,'art-heading-link'));
    return header;
  }
  function cards(host,data,config) {
    host.replaceChildren();
    const rows=[...new Map((data.items||[]).map(row=>[row.id,row])).values()];
    if(!rows.length){const empty=node('div',undefined,'art-empty');empty.append(node('strong',ui(config.key==='works'?'还没有作品':config.key==='featured'?'还没有加入珍藏':'还没有加入常驻')));host.append(empty);return;}
    for(const item of rows){
      const card=button(undefined,()=>['literature','film',...Object.keys(window.ShirosArtSchema.configs)].includes(item.domain)?document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'art',target:{panel:item.domain,workId:item.id,collection:['featured','frequent'].includes(config.key)?config.key:''}}})):navigate({id:item.id}),'art-work-card');card.dataset.artId=item.id;
      const cover=node('span',undefined,'art-artwork');cover.append(icon(item.domain|| (item.kind==='work'?'music':'film')));if(item.cover?.src||item.poster?.data_url){const img=node('img');img.src=item.cover?.src||item.poster.data_url;img.alt='';cover.replaceChildren(img);}if(item.image_id)cover.dataset.imageId=item.image_id;
      const copy=node('span',undefined,'art-work-copy');copy.append(node('strong',item.title),node('small',ui(collectionDomains.find(d=>d[0]===item.domain)?.[1]||'音乐')));card.append(cover,copy);host.append(card);
      if(item.image_id)observer?.observe(cover);
    }
  }
  function observeImages(signal,seq) {
    const queue=[];let active=0;
    const pump=()=>{while(active<3&&queue.length&&!signal.aborted){const cover=queue.shift();active++;request('image-read',{id:cover.dataset.imageId},signal).then(blob=>{if(seq!==generation||!cover.isConnected)return;const url=URL.createObjectURL(blob);images.add(url);const img=node('img');img.alt='';img.src=url;img.decoding='async';cover.replaceChildren(img);}).catch(()=>{}).finally(()=>{active--;pump();});}};
    observer=new IntersectionObserver(entries=>{for(const entry of entries){if(entry.isIntersecting){observer.unobserve(entry.target);queue.push(entry.target);}}pump();},{root,rootMargin:'100px'});
  }
  async function readGroups(config,signal){
    const body={...(config.key==='works'?{}:{collection:config.key}),limit:config.payload.limit,sort:'newest'},read=(kind,extra={})=>fetch('/ui-api/art/'+kind+'/list',{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify({...body,...extra}),signal}).then(r=>{if(!r.ok)throw Error('art.read_failed');return r.json();});
    const lists=await Promise.all([request('list',config.payload,signal),read('literature'),read('film'),...Object.keys(window.ShirosArtSchema.configs).map(domain=>read('visual',{domain}))]);
    return lists.map((list,index)=>({domain:collectionDomains[index][0],label:collectionDomains[index][1],total:list.total||0,items:list.items.map(item=>({...item,domain:collectionDomains[index][0]}))}));
  }
  async function fill(config,host,count,signal,seq,force=false) {
    host.setAttribute('aria-busy','true');
    try{
      let entry=cache.get(config.key);
      if(force||!entry||Date.now()-entry.at>60000){
        const lists=await readGroups(config,signal);
        const items=[];for(let i=0;items.length<config.payload.limit&&lists.some(x=>i<x.items.length);i++)for(const list of lists)if(list.items[i]&&items.length<config.payload.limit)items.push(list.items[i]);
        entry={data:{items,total:lists.reduce((n,x)=>n+x.total,0)},at:Date.now()};cache.set(config.key,entry);
      }
      if(seq!==generation)return;cards(host,entry.data,config);I.text(count,ui('{0} 项',entry.data.total||0));
    }catch(error){
      if(error.name==='AbortError'||seq!==generation)return;
      const feedback=node('div',undefined,'art-section-feedback');feedback.setAttribute('role','status');feedback.append(node('p',ui('读取未完成')),button(ui('重试'),()=>fill(config,host,count,signal,seq,true),'art-retry-button'));host.replaceChildren(feedback);
    }finally{if(seq===generation)host.removeAttribute('aria-busy');}
  }
  function domainButton([key,title,copy]) {
    const b=button(undefined,()=>key==='music'?navigate():showPanel(key),'art-domain');b.dataset.domain=key;
    const label=node('span',undefined,'art-domain-copy');label.append(node('strong',ui(title)),node('small',ui(copy)));
    b.append(icon(key),label);return b;
  }
  function showHome() {
    window.ShirosArtNavigation.set();
    window.ShirosArtPeople.close();window.ShirosLiterature.close();window.ShirosFilm.close();window.ShirosVisual.close();
    cleanup();const token=sessionStorage.getItem('shiros-token');if(token!==cacheToken){cache.clear();cacheToken=token;}
    root.replaceChildren();root.scrollTop=0;controller=new AbortController();const {signal}=controller,seq=generation;observeImages(signal,seq);
    root.append(quoteHero());
    const libraries=node('section',undefined,'art-libraries');libraries.append(sectionHeading('艺术领域',''));
    const grid=node('div',undefined,'art-domain-grid');grid.append(...domains.map(domainButton));libraries.append(grid);root.append(libraries);
    const experiences=node('section',undefined,'art-experiences');experiences.append(node('h2',ui('艺术日常')));const experienceGrid=node('div',undefined,'art-experience-grid');
    for(const [key,title,copy,kind] of [['listening','聆听史','回看听过的声音','history'],['reading','正在阅读','接着上次的文字','literature'],['read','已读','回看阅读足迹','literature'],['wishlist','Wishlist','想听、想读、想看','heart']]){
      const b=button(undefined,()=>key==='listening'?navigate({listening:true}):showPanel(key),'art-experience');b.dataset.experience=key;
      const text=node('span');text.append(node('strong',ui(title)),node('small',ui(copy)));b.append(icon(kind),text,node('span','↗','art-status'));experienceGrid.append(b);
    }experiences.append(experienceGrid);root.append(experiences);
    const shelves=node('div',undefined,'art-shelves');
    for(const config of sections){
      const section=node('section',undefined,'art-shelf art-shelf-'+config.key);section.dataset.shelf=config.key;
      const count=node('span',undefined,'art-count'),heading=sectionHeading(config.title,config.copy);
      if(config.key!=='works')linkHeading(heading,config.title,()=>showShelf(config));
      heading.querySelector('h2').append(count);section.append(heading);

      const list=node('div',ui('正在读取…'),'art-work-grid');section.append(list);shelves.append(section);
      fill(config,list,count,signal,seq);
    }root.append(shelves);
  }
  function showShelf(config){
    cleanup();window.ShirosArtPeople.close();window.ShirosLiterature.close();window.ShirosFilm.close();window.ShirosVisual.close();root.replaceChildren();root.scrollTop=0;window.ShirosArtNavigation.set(config.title);
    const heading=sectionHeading(config.title,config.copy,config.key==='works'?null:collectionTabs(config.key,key=>showShelf(sections.find(s=>s.key===key)),collectionChoices.slice(1))),count=node('span',undefined,'art-count');heading.classList.add('art-collection-heading');heading.querySelector('h2').append(count);root.append(heading);
    const choices=node('nav',undefined,'art-collection-domains'),groups=node('div',undefined,'art-collection-groups');choices.setAttribute('aria-label',ui('艺术领域'));root.append(choices,groups);
    const openDomain=domain=>domain==='music'?navigate(config.target):document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'art',target:{panel:domain,collection:config.key==='works'?'':config.key}}}));
    const links=new Map();for(const [domain,label]of collectionDomains){const b=button(undefined,()=>openDomain(domain),'art-collection-domain'),n=node('small','…');b.dataset.collectionDomain=domain;b.append(icon(domain),node('span',ui(label)),n);links.set(domain,n);choices.append(b);}
    controller=new AbortController();const seq=generation,signal=controller.signal;observeImages(signal,seq);groups.append(node('p',ui('正在读取…')));
    readGroups({...config,payload:{...config.payload,limit:12}},signal).then(lists=>{
      if(seq!==generation)return;groups.replaceChildren();I.text(count,ui('{0} 项',lists.reduce((n,g)=>n+g.total,0)));
      for(const group of lists){I.text(links.get(group.domain),String(group.total));if(!group.total)continue;const section=node('section',undefined,'art-collection-group'),head=linkHeading(sectionHeading(group.label,''),group.label,()=>openDomain(group.domain)),total=node('span',ui('{0} 项',group.total),'art-count'),list=node('div',undefined,'art-work-grid');section.dataset.collectionGroup=group.domain;head.querySelector('h2').append(total);section.append(head,list);cards(list,group,config);groups.append(section);}
      if(!lists.some(g=>g.total)){const empty=node('div',undefined,'art-empty');empty.append(node('strong',ui(config.key==='featured'?'还没有加入珍藏':config.key==='frequent'?'还没有加入常驻':'还没有作品')));groups.append(empty);}
    }).catch(error=>{if(error.name!=='AbortError'&&seq===generation){const feedback=node('div',undefined,'art-section-feedback');feedback.setAttribute('role','status');feedback.append(node('p',ui('读取未完成')),button(ui('重试'),()=>showShelf(config),'art-retry-button'));groups.replaceChildren(feedback);}});
  }
  function showPanel(key) {
    if(!!window.ShirosArtSchema.configs[key]){cleanup();window.ShirosArtPeople.close();window.ShirosLiterature.close();window.ShirosFilm.close();window.ShirosVisual.open({domain:key});return;}
    window.ShirosVisual.close();
    if(key==='film'){cleanup();window.ShirosArtPeople.close();window.ShirosLiterature.close();window.ShirosFilm.open();return;}
    window.ShirosFilm.close();
    if(['literature','reading','read'].includes(key)){cleanup();window.ShirosArtPeople.close();window.ShirosLiterature.open({status:key==='reading'?'reading':key==='read'?'read':''});return;}
    cleanup();root.replaceChildren();root.scrollTop=0;
    const back=button(ui('← 艺术首页'),showHome,'art-return'),panel=node('section',undefined,'art-planned');root.append(back,panel);
    const domain=domains.find(d=>d[0]===key);
    if(domain){panel.append(icon(key),node('span',ui('建设中'),'art-eyebrow'),node('h1',ui(domain[1])),node('p',ui(domain[2])),node('h2',ui('这个领域还在建设中')),node('p',ui('这里将围绕作品，整理资料、关联与个人体验。')),node('small',ui('建档与检索尚未开放')));}
    else if(key==='wishlist'){
      window.ShirosArtNavigation.set('Wishlist');back.remove();panel.classList.add('art-wishlist-page');
      const header=node('header',undefined,'art-wishlist-heading'),mark=node('span',undefined,'art-wishlist-mark'),intro=node('div');mark.append(icon('heart'));intro.append(node('h1','Wishlist'),node('p',ui('想听、想读、想看')));header.append(mark,intro);
      const choices=node('nav',undefined,'art-wishlist-choices');choices.setAttribute('aria-label','Wishlist');
      for(const [domain,title,copy,open] of [
        ['music','音乐想听','专辑与发行',()=>navigate({status:'wishlist'})],
        ['literature','文学想读','原文与译文',()=>{cleanup();window.ShirosLiterature.open({status:'wishlist'});} ],
        ['film','电影想看','电影与剧集',()=>{cleanup();window.ShirosFilm.open({status:'wishlist'});} ],
        ['stage','戏剧想看','作品、制作与演出',()=>{cleanup();window.ShirosVisual.open({domain:'stage',status:'wishlist'});} ],
      ]){
        const entry=button(undefined,open,'art-wishlist-choice'),symbol=node('span',undefined,'art-wishlist-symbol'),copyBlock=node('span',undefined,'art-wishlist-copy'),arrow=node('span','→','art-wishlist-arrow');
        symbol.append(icon(domain));copyBlock.append(node('strong',ui(title)),node('small',ui(copy)));arrow.setAttribute('aria-hidden','true');entry.dataset.wishlistDomain=domain;entry.append(symbol,copyBlock,arrow);choices.append(entry);
      }
      panel.append(header,choices);
    }else{panel.append(icon('literature'),node('span',ui('建设中'),'art-eyebrow'),node('h1',ui(key==='reading'?'正在阅读':'已读')),node('h2',ui('阅读记录尚未开放')),node('p',ui('文学库开放后，在这里继续阅读与回看记录。')),button(ui('浏览文学入口'),()=>showPanel('literature')));}
  }
  document.addEventListener('shiros-art-open',event=>{
    const options=event.detail||{};cleanup();
    if(['featured','frequent'].includes(options.shelf))showShelf(sections.find(s=>s.key===options.shelf));
    else if(options.panel==='people'){window.ShirosFilm.close();window.ShirosLiterature.close();window.ShirosVisual.close();window.ShirosArtPeople.open(options);}
    else if(!!window.ShirosArtSchema.configs[options.panel]){window.ShirosFilm.close();window.ShirosLiterature.close();window.ShirosArtPeople.close();window.ShirosVisual.open({...options,domain:options.panel});}
    else if(options.panel==='film'){window.ShirosVisual.close();window.ShirosLiterature.close();window.ShirosArtPeople.close();window.ShirosFilm.open(options);}
    else if(options.panel==='literature'){window.ShirosVisual.close();window.ShirosFilm.close();window.ShirosArtPeople.close();window.ShirosLiterature.open(options);}
    else showHome();
  });
  document.addEventListener('shiros-art-close',cleanup);
  document.addEventListener('shiros-film-changed',()=>cache.clear());
  document.addEventListener('shiros-visual-changed',()=>cache.clear());
  document.addEventListener('shiros-literature-changed',()=>cache.clear());
  document.addEventListener('shiros-locale-changed',()=>{
    queueMicrotask(renderTrail);
    const figure=root.querySelector('.art-quote');if(!figure)return;
    const value=window.ShirosArtQuotes.find(q=>q.id===figure.dataset.quoteId);if(!value)return;
    I.text(figure.querySelector('blockquote'),I.language==='en'?value.en:value.zh);
    I.text(figure.querySelector('a'),'— '+(I.language==='en'?value.authorEn:value.authorZh)+' · '+(I.language==='en'?value.workEn:value.workZh));
  });
})();
