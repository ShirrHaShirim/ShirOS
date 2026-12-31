/* Art navigation and read-only projections. Domain records remain in their own libraries. */
(() => {
  'use strict';
  const I = window.ShirosI18n, ui = I.message;
  I.register({
    '全库 {0} 项':'{0} in the library','艺术':'Art','艺术首页':'Art home','← 艺术首页':'← Art home','艺术，日常之间。':'Art, in everyday life.',
    '从一部作品出发，留下自己的审美线索。':'Start with a work. Follow your own connections.',
    '进入人物 / 组织':'Explore people & organizations','艺术领域':'Libraries','已开放':'Available','建设中':'Coming later',
    '音乐':'Music','文学':'Literature','电影':'Film','绘画':'Painting','装置':'Installation art','雕塑与现代装置艺术':'Sculpture & contemporary installations','雕塑':'Sculpture','摄影':'Photography','建筑':'Architecture','戏剧':'Theatre',
    '作品、录音与发行':'Works, recordings & releases','原文与译文':'Original texts & translations','电影与剧集':'Films & series',
    '图像与创作':'Images & creation','作品与多角度照片':'Works & multiple views','影像与被摄对象':'Images & subjects','照片、设计图与平面图':'Photos, designs & plans','作品、制作与演出':'Works, productions & performances',
    '最近加入的作品':'Recently added works','返回电影人物库':'Back to film people','返回{0}人物库':'Back to {0} people','绘画想看':'Painting wishlist','摄影想看':'Photography wishlist','快捷作品':'Quick access','最近加入的音乐作品':'Recently added music works','浏览作品库':'Browse works',
    '珍藏':'Treasures','常驻':'Regulars','想反复回到的作品':'The works you treasure','放在手边，随时回来':'Keep your favourites close',
    '目前显示音乐发行收藏':'Showing music release collections','查看全部':'View all','艺术日常':'Art life',
    '聆听史':'Listening history','回看听过的声音':'Revisit your listening','正在阅读':'Currently reading','接着上次的文字':'Pick up where you left off','愿望单':'Wishlist',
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
  // A shelf can be a horizontal scroller or a grid depending on its width.
  // Move focus only; opening a work is still an explicit Enter / Space action.
  root.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
    if (!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
    const card = event.target.closest('.art-work-card, .art-domain, .art-life-card');
    if (!card) return;
    const entries = [...card.parentElement.children].filter(n =>
      n.matches('button:enabled:not([hidden])') && n.getClientRects().length);
    const index = entries.indexOf(card);
    if (index < 0) return;
    let destination = {Home:0, End:entries.length-1, ArrowLeft:index-1, ArrowRight:index+1}[event.key];
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      // Use the rendered column count, including single-column and wrapped shelves.
      const columns = entries.findIndex(other => other.offsetTop > entries[0].offsetTop + 2);
      if (columns < 0) return;
      destination = index + (event.key === 'ArrowUp' ? -columns : columns);
      if (!entries[destination]) return;
    }
    event.preventDefault();
    const next = entries[destination];
    if (next) {
      next.focus({preventScroll:true});
      next.scrollIntoView({block:'nearest',inline:'nearest'});
    }
  });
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
    read:'M12 5v16M3 3l9 2 9-2v16l-9 2-9-2zM14.5 10.5l1.6 1.5 3-4',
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
  const goArt = target => window.ShirosNavigation.showView('art', target);
  const goArtHome = () => goArt();
  function artTrail(items) {
    return [{label:'艺术',ariaLabel:'返回艺术首页',onClick:goArtHome}, ...items];
  }
  window.ShirosArtNavigation = {
    set(items = [], entry = null) {
      window.ShirosNavigation.setCrumbs(
        artTrail(items),
        entry || (!items.length ? {key:'view:art:home',restore:goArtHome} : null),
      );
    },
    scope(panel, label, {collection, status}, statusLabels, openList, detail = false) {
      const options = {panel, collection, status};
      const collectionLabel = collection === 'featured' ? '珍藏' : collection === 'frequent' ? '常驻' : null;
      const statusLabel = status && statusLabels[status];
      const filtered = collectionLabel || statusLabel;
      return {
        options,
        trail: [
          {label, onClick: filtered ? () => goArt({panel}) : detail ? openList : null},
          ...(collectionLabel ? [{label:collectionLabel, onClick:statusLabel
            ? () => goArt({panel, collection}) : detail ? openList : null}] : []),
          ...(statusLabel ? [{label:statusLabel, onClick:detail ? openList : null}] : []),
        ],
        key: `view:art:${panel}:${collection || 'all'}:${status || ''}`,
      };
    },
  };
  const domains = [
    ['music','音乐','作品、录音与发行'],['literature','文学','原文与译文'],['film','电影','电影与剧集'],
    ['painting','绘画','图像与创作'],['sculpture','装置','雕塑与现代装置艺术'],['photography','摄影','影像与被摄对象'],
    ['architecture','建筑','照片、设计图与平面图'],['stage','戏剧','作品、制作与演出'],
  ];
  const sections = [
    {key:'works',title:'全部作品',copy:'最近加入的作品',target:{library:'work'},payload:{kind:'work',root_works:true,view:'all',sort:'newest',limit:6,offset:0,cross_library:false}},
    {key:'featured',title:'珍藏',copy:'想反复回到的作品',target:{collection:'featured'},payload:{kind:'release',view:'featured',sort:'newest',limit:4,offset:0,cross_library:false}},
    {key:'frequent',title:'常驻',copy:'放在手边，随时回来',target:{collection:'frequent'},payload:{kind:'release',view:'frequent',sort:'newest',limit:4,offset:0,cross_library:false}},
  ];
  const collectionDomains=[['music','音乐'],['literature','文学'],['film','电影'],...Object.entries(window.ShirosArtSchema.configs).map(([key,value])=>[key,value.label])];
  const collectionChoices=[['','全部作品'],['featured','珍藏'],['frequent','常驻']];
  I.register({
    '全部状态':'All statuses','全部领域 →':'All arts →','收藏范围':'Collection scope','查看全部 →':'View all →','{0} 门类':'{0} libraries',
    '名言库':'Quotes','复制佳句':'Copy quote','已复制':'Copied','美学':'Aesthetics','艺术沙龙':'Art Salon',
    '搜索名言、作者或作品…':'Search quotes, authors, or works…','全部门类':'All categories',
    '共 {0} 句':'{0} quotes','选为首页名言':'Show on home','关闭':'Close',
  });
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
  const quoteCategoryLabels = {
    music: '音乐', literature: '文学', film: '电影', painting: '绘画',
    sculpture: '雕塑', photography: '摄影', architecture: '建筑', stage: '戏剧', aesthetics: '美学',
  };
  let generation=0, controller=null, cacheToken=null, quoteIndex=-1, heroTotalBadge=null;
  const domainCountNodes = new Map();

  function quoteHero() {
    const hero=node('header',undefined,'art-hero art-salon-hero'),intro=node('div',undefined,'art-hero-copy');
    const topBar=node('div',undefined,'art-hero-meta');
    const leftMeta=node('div',undefined,'art-hero-meta-left');
    const catPill=node('span','','art-hero-cat');
    leftMeta.append(node('span',ui('艺术沙龙'),'art-eyebrow'),catPill);
    heroTotalBadge=node('span','','art-hero-total');
    topBar.append(leftMeta,heroTotalBadge);
    intro.append(topBar,node('h1',ui('艺术首页'),'art-sr-only'));

    const figure=node('figure',undefined,'art-quote'),quote=node('blockquote'),cite=node('figcaption');
    figure.setAttribute('aria-live','polite');
    figure.setAttribute('aria-atomic','true');
    const sourceSlot=node('span',undefined,'art-quote-source');
    cite.append(sourceSlot);figure.append(quote,cite);intro.append(figure);
    const draw=()=>{
      const values=window.ShirosArtQuotes;
      const value=values[quoteIndex];if(!value)return;
      figure.dataset.quoteId=value.id;
      I.text(catPill,ui(quoteCategoryLabels[value.category]||'美学'));
      I.text(quote,I.language==='en'?value.en:value.zh);
      const citeText='— '+(I.language==='en'?value.authorEn:value.authorZh)+' · '+(I.language==='en'?value.workEn:value.workZh);
      sourceSlot.replaceChildren();
      if(value.url){
        const a=node('a',citeText);
        a.href=value.url;a.target='_blank';a.rel='noopener noreferrer';
        I.attribute(a,'aria-label',ui('查看出处'));
        sourceSlot.append(a);
      }else{
        sourceSlot.append(node('span',citeText));
      }
    };
    const choose=()=>{
      const values=window.ShirosArtQuotes,random=crypto.getRandomValues(new Uint32Array(1))[0];
      quoteIndex=quoteIndex<0?random%values.length:(quoteIndex+1+random%(values.length-1))%values.length;
      draw();
    };
    const nextBtn=button(ui('换一句'),choose,'art-hero-btn');
    const peopleBtn=button(ui('进入人物 / 组织'),openPeople,'art-hero-btn is-primary');
    const actions=node('div',undefined,'art-hero-actions');
    actions.append(peopleBtn,nextBtn);
    hero.append(intro,actions);choose();return hero;
  }
  const cache=new Map(), images=new Set();let observer=null, shelfObserver=null;
  function navigate(target={}) { document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'music',target}})); }
  function openPeople() { document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'art',target:{panel:'people'}}})); }
  function cleanup() { generation++;controller?.abort();controller=null;observer?.disconnect();shelfObserver?.disconnect();shelfObserver=null;for(const url of images)URL.revokeObjectURL(url);images.clear(); }
  async function request(action,payload,signal) {
    const response=await fetch('/ui-api/music/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify(payload),signal});
    if(!response.ok)throw new Error('art.read_failed');return action==='image-read'?response.blob():response.json();
  }
  function sectionHeading(title,copy,action) {
    const header = node('header', undefined, 'art-section-heading');
    const text = node('div');
    text.append(node('h2', ui(title)));
    if (copy) text.append(node('p', ui(copy)));
    header.append(text);
    if (action) header.append(action);
    return header;
  }
  function linkHeading(header,title,run){
    header.querySelector('h2').replaceChildren(button(ui(title),run,'art-heading-link'));
    return header;
  }
  function catalogueImage(cover) {
    const image = node('img');
    image.alt = '';
    image.decoding = 'async';
    image.addEventListener('error', () => image.remove(), {once: true});
    cover.append(image);
    return image;
  }

  function cards(host, data, config) {
    host.replaceChildren();
    const rows = [...new Map((data.items || []).map(row => [row.id, row])).values()];
    if (!rows.length) {
      const message = config.key === 'works' ? '还没有作品' : config.key === 'featured' ? '还没有加入珍藏' : '还没有加入常驻';
      host.append(node('div', ui(message), 'art-empty'));
      return;
    }
    for (const item of rows) {
      const domain = item.domain || 'music';
      const open = () => {
        if (domain === 'music') return navigate({id: item.id});
        goArt({panel: domain, workId: item.id, collection: config.key === 'works' ? '' : config.key});
      };
      const card = button(undefined, open, 'art-work-card');
      card.dataset.artId = item.id;
      card.title = item.title;
      const cover = node('span', undefined, 'art-artwork');
      cover.setAttribute('aria-hidden', 'true');
      cover.dataset.domain = domain;
      const letters = Array.from((item.title || '').trim());
      cover.dataset.initial = letters[0] || '';
      const tone = letters.reduce((sum, letter, index) => sum + (index + 1) * letter.codePointAt(0), 0);
      cover.dataset.tone = String(tone % 3);
      cover.append(icon(domain));
      const source = item.cover?.src || item.poster?.data_url;
      if (source) {
        const img = catalogueImage(cover);
        if (item.image_id) img.addEventListener('error', () => {
          if (cover.isConnected) observer?.observe(cover);
        }, {once: true});
        window.ShirosArtImages.set(img, source);
        if (!img.hasAttribute('src')) img.remove();
      }
      if (item.image_id) cover.dataset.imageId = item.image_id;
      const copy = node('span', undefined, 'art-work-copy');
      const label = collectionDomains.find(([key]) => key === domain)?.[1] || '音乐';
      copy.append(node('strong', item.title), node('small', ui(label)));
      card.append(cover, copy);
      host.append(card);
      if (item.image_id && !cover.querySelector('img')) observer?.observe(cover);
    }
  }
  function observeImages(signal,seq) {
    const queue=[];let active=0;
    const pump=()=>{while(active<3&&queue.length&&!signal.aborted){const cover=queue.shift();active++;request('image-read',{id:cover.dataset.imageId},signal).then(blob=>{if(seq!==generation||!cover.isConnected)return;const url=URL.createObjectURL(blob);images.add(url);catalogueImage(cover).src=url;}).catch(()=>{}).finally(()=>{active--;pump();});}};
    observer=new IntersectionObserver(entries=>{for(const entry of entries){if(entry.isIntersecting){observer.unobserve(entry.target);queue.push(entry.target);}}pump();},{root,rootMargin:'100px'});
  }
  async function readGroups(config,signal){
    const body={...(config.key==='works'?{}:{collection:config.key}),limit:config.payload.limit,sort:'newest'},read=(kind,extra={})=>fetch('/ui-api/art/'+kind+'/list',{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify({...body,...extra}),signal}).then(r=>{if(!r.ok)throw Error('art.read_failed');return r.json();});
    const jobs=[()=>request('list',config.payload,signal),()=>read('literature'),()=>read('film'),...Object.keys(window.ShirosArtSchema.configs).map(domain=>()=>read('visual',{domain}))];
    const lists=new Array(jobs.length);let cursor=0;
    await Promise.all(Array.from({length:4},async()=>{while(cursor<jobs.length){signal.throwIfAborted();const index=cursor++;lists[index]=await jobs[index]();}}));
    return lists.map((list,index)=>({domain:collectionDomains[index][0],label:collectionDomains[index][1],total:list.total||0,items:list.items.map(item=>({...item,domain:collectionDomains[index][0]}))}));
  }
  async function fill(config,host,count,signal,seq,force=false) {
    host.setAttribute('aria-busy','true');
    try{
      let entry=cache.get(config.key);
      if(force||!entry||Date.now()-entry.at>60000){
        const lists=await readGroups(config,signal);
        const items=[];for(let i=0;items.length<config.payload.limit&&lists.some(x=>i<x.items.length);i++)for(const list of lists)if(list.items[i]&&items.length<config.payload.limit)items.push(list.items[i]);
        if(seq!==generation)return;
        const domainTotals=Object.fromEntries(lists.map(x=>[x.domain,x.total||0]));
        entry={data:{items,total:lists.reduce((n,x)=>n+x.total,0),domainTotals},at:Date.now()};cache.set(config.key,entry);
      }
      if(seq!==generation)return;
      cards(host,entry.data,config);
      I.text(count,ui(config.key==='works'?'全库 {0} 项':'{0} 项',entry.data.total||0));
      if(config.key==='works'){
        if(heroTotalBadge&&heroTotalBadge.isConnected){
          I.text(heroTotalBadge,ui('全库 {0} 项',entry.data.total||0));
        }
        for(const [dom,total] of Object.entries(entry.data.domainTotals||{})){
          const badge=domainCountNodes.get(dom);
          if(badge&&badge.isConnected) I.text(badge,ui('{0} 项',total));
        }
      }
    }catch(error){
      if(error.name==='AbortError'||seq!==generation)return;
      const feedback=node('div',undefined,'art-section-feedback');feedback.setAttribute('role','status');feedback.append(node('p',ui('读取未完成')),button(ui('重试'),()=>fill(config,host,count,signal,seq,true),'art-retry-button'));host.replaceChildren(feedback);
    }finally{if(seq===generation)host.removeAttribute('aria-busy');}
  }
  // Original line plates, drawn in the ink of the corresponding catalogue cover.
  function plate(key) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 144 94');
    svg.setAttribute('aria-hidden','true');
    svg.classList.add('art-domain-print');
    const draw = (d, transform = '') => {
      const line = document.createElementNS(svg.namespaceURI,'path');
      line.setAttribute('d',d);
      if (transform) line.setAttribute('transform',transform);
      svg.append(line);
    };
    const repeat = (count, make) => { for (let i=0;i<count;i++) make(i); };
    switch (key) {
      case 'music':
        repeat(20, i => draw('M-10 34 C37 -34 35 127 82 51 S130 12 159 30', 'translate(0 '+i*2.4+')'));
        break;
      case 'literature':
        repeat(12, i => draw('M16 24 Q53 '+(-17+i*3)+' 82 48 Q117 '+(-4+i*3)+' 149 19', 'translate(0 '+i*4+')'));
        draw('M82 48V94');
        break;
      case 'film':
        repeat(16, i => draw('M-40 -31H40V31H-40Z','translate('+(43+i*5)+' '+(55-i*.4)+') rotate('+(i*4-30)+')'));
        break;
      case 'painting':
        repeat(16,i => draw('M-10 80 C26 68 38 8 82 33 S121 73 163 12', 'translate(0 '+(i*4-18)+')'));
        break;
      case 'sculpture':
        repeat(22,i => draw('M-39 0a39 12 0 1 0 78 0a39 12 0 1 0 -78 0','translate(88 '+(14+i*3.7)+') rotate('+(i*3-50)+')'));
        break;
      case 'photography':
        repeat(27,i => draw('M-18 0a18 18 0 1 0 36 0a18 18 0 1 0 -36 0 M-18 0H-67','translate(89 58) rotate('+(i*360/27)+') translate(26 0)'));
        break;
      case 'architecture':
        repeat(12,i => draw('M0 110V45A43 43 0 0 1 86 45V110','translate('+(21+i*4)+' '+(i*2)+')'));
        draw('M0 86H144M0 82H144');
        break;
      case 'stage':
        repeat(20,i => draw('M16 -68 Q26 5 0 42 Q-37 5 -32 -62','translate(80 89) rotate('+(i*6-55)+')'));
        break;
    }
    return svg;
  }
  function domainButton([key, title, description]) {
    const entry = button(undefined, () => key === 'music' ? navigate() : showPanel(key), 'art-domain art-pavilion-card');
    entry.dataset.domain = key;
    I.attribute(entry, 'title', ui(description));
    const medallion = node('span', undefined, 'art-domain-medallion');
    medallion.append(icon(key));
    const copy = node('span', undefined, 'art-domain-copy');
    copy.append(node('strong', ui(title)), node('small', ui(description)));
    const count = node('span', '', 'art-domain-count');
    domainCountNodes.set(key, count);
    entry.append(plate(key), medallion, copy, count);
    return entry;
  }

  function homeDailyLinks() {
    const daily = node('nav', undefined, 'art-experiences art-life-ribbon');
    const heading = node('header', undefined, 'art-section-heading');
    const headCopy = node('div');
    const h2 = node('h2', ui('艺术日常'));
    h2.id = 'art-daily-heading';
    headCopy.append(h2);
    heading.append(headCopy);
    daily.setAttribute('aria-labelledby', h2.id);
    const links = node('div', undefined, 'art-experience-grid');
    const entries = [
      ['listening', '聆听史', '回看听过的声音', 'history'],
      ['reading', '正在阅读', '接着上次的文字', 'literature'],
      ['read', '已读', '回看阅读足迹', 'read'],
      ['wishlist', '愿望单', '想听、想读、想看', 'heart'],
    ];
    for (const [key, title, copyText, symbol] of entries) {
      const entry = button(undefined, () => key === 'listening' ? navigate({listening: true}) : showPanel(key), 'art-experience art-life-card');
      entry.dataset.experience = key;
      const badge = node('span', undefined, 'art-life-icon');
      badge.append(icon(symbol));
      const copy = node('span', undefined, 'art-life-copy');
      copy.append(node('strong', ui(title)), node('small', ui(copyText)));
      entry.append(badge, copy);
      links.append(entry);
    }
    daily.append(heading, links);
    return daily;
  }

  function showHome() {
    window.ShirosArtNavigation.set();
    window.ShirosArtPeople.close();window.ShirosLiterature.close();window.ShirosFilm.close();window.ShirosVisual.close();
    cleanup();const token=sessionStorage.getItem('shiros-token');if(token!==cacheToken){cache.clear();cacheToken=token;}
    domainCountNodes.clear();
    root.replaceChildren();root.scrollTop=0;controller=new AbortController();const {signal}=controller,seq=generation;observeImages(signal,seq);

    const libraries = node('nav', undefined, 'art-home-domains art-pavilion');
    const libHead = node('header', undefined, 'art-section-heading');
    const libHeadText = node('div');
    const title = node('h2', ui('艺术领域'));
    title.id = 'art-domain-heading';
    libHeadText.append(title);
    libHead.append(libHeadText, node('span', ui('{0} 门类', domains.length), 'art-count'));
    libraries.setAttribute('aria-labelledby', title.id);
    const links = node('div', undefined, 'art-domain-grid');
    links.append(...domains.map(domainButton));
    libraries.append(libHead, links);

    const gallery = node('div', undefined, 'art-home-gallery');
    const collections = node('div', undefined, 'art-home-collections');
    root.append(quoteHero(), libraries, gallery, collections, homeDailyLinks());

    const pendingShelves = new Map();
    shelfObserver = new IntersectionObserver((entries, shelves) => {
      if (seq !== generation) return;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const load = pendingShelves.get(entry.target);
        pendingShelves.delete(entry.target);
        shelves.unobserve(entry.target);
        load?.();
      }
    }, {root, rootMargin: '0px 0px 24px'});
    for (const config of sections) {
      const recent = config.key === 'works';
      const section = node('section', undefined, 'art-shelf art-shelf-' + config.key);
      section.dataset.shelf = config.key;
      const heading = sectionHeading(recent ? config.copy : config.title, recent ? '' : config.copy);
      if (!recent) linkHeading(heading, config.title, () => showShelf(config));
      const count = node('span', undefined, 'art-count');
      if (recent) {
        heading.firstElementChild.append(count);
        heading.classList.add('art-gallery-heading');
        heading.append(button(ui('查看全部 →'), () => goArt({shelf: config.key}), 'art-browse-all'));
      } else {
        heading.append(count);
      }
      const list = node('div', undefined, 'art-work-grid');
      list.setAttribute('aria-busy', 'true');
      // Reserve each cover's space so lower shelves are observed at their final position.
      for (let index = 0; index < config.payload.limit; index++) {
        const placeholder = node('span', undefined, 'art-shelf-placeholder');
        placeholder.setAttribute('aria-hidden', 'true');
        list.append(placeholder);
      }
      section.append(heading, list);
      (recent ? gallery : collections).append(section);
      const trigger = recent ? libraries : section;
      pendingShelves.set(trigger, () => fill(config, list, count, signal, seq));
      shelfObserver.observe(trigger);
    }
  }
  function showShelf(config){
    cleanup();window.ShirosArtPeople.close();window.ShirosLiterature.close();window.ShirosFilm.close();window.ShirosVisual.close();root.replaceChildren();root.scrollTop=0;window.ShirosArtNavigation.set([{label:config.title}], {key:`view:art:shelf:${config.key}`,restore:()=>goArt({shelf:config.key})});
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
      window.ShirosArtNavigation.set([{label:'愿望单'}], {key:'view:art:wishlist',restore:()=>goArt({panel:'wishlist'})});back.remove();panel.classList.add('art-wishlist-page');
      const header=node('header',undefined,'art-wishlist-heading'),mark=node('span',undefined,'art-wishlist-mark'),intro=node('div');mark.append(icon('heart'));intro.append(node('h1',ui('愿望单')),node('p',ui('想听、想读、想看')));header.append(mark,intro);
      const choices=node('nav',undefined,'art-wishlist-choices');I.attribute(choices,'aria-label',ui('愿望单'));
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
  function openArt(options) {
    cleanup();
    const shelf = sections.find(section => section.key === options.shelf);
    if (shelf) return showShelf(shelf);
    if (options.panel === 'wishlist') return showPanel('wishlist');
    if (options.panel === 'people') {
      window.ShirosFilm.close();window.ShirosLiterature.close();window.ShirosVisual.close();
      return window.ShirosArtPeople.open(options);
    }
    if (window.ShirosArtSchema.configs[options.panel]) {
      window.ShirosFilm.close();window.ShirosLiterature.close();window.ShirosArtPeople.close();
      return window.ShirosVisual.open({...options,domain:options.panel});
    }
    if (options.panel === 'film') {
      window.ShirosVisual.close();window.ShirosLiterature.close();window.ShirosArtPeople.close();
      return window.ShirosFilm.open(options);
    }
    if (options.panel === 'literature') {
      window.ShirosVisual.close();window.ShirosFilm.close();window.ShirosArtPeople.close();
      return window.ShirosLiterature.open(options);
    }
    return showHome();
  }
  document.addEventListener('shiros-art-open', event => {
    const pending = openArt(event.detail || {});
    event.waitUntil?.(pending);
  });
  document.addEventListener('shiros-art-close',cleanup);
  document.addEventListener('shiros-film-changed',()=>cache.clear());
  document.addEventListener('shiros-visual-changed',()=>cache.clear());
  document.addEventListener('shiros-literature-changed',()=>cache.clear());
  document.addEventListener('shiros-locale-changed',()=>{
    const figure=root.querySelector('.art-quote');if(!figure)return;
    const value=window.ShirosArtQuotes.find(q=>q.id===figure.dataset.quoteId);if(!value)return;
    I.text(figure.querySelector('blockquote'),I.language==='en'?value.en:value.zh);
    const citeText='— '+(I.language==='en'?value.authorEn:value.authorZh)+' · '+(I.language==='en'?value.workEn:value.workZh);
    const slot=figure.querySelector('.art-quote-source');
    if(slot&&slot.firstElementChild) I.text(slot.firstElementChild,citeText);
  });
})();
