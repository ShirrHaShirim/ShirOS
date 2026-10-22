/* Shared directory UI. /art/people/* is a scoped read contract; no music records are copied. */
(() => {
  'use strict';
  const I=window.ShirosI18n,ui=I.message,root=document.getElementById('art-view');
  I.register({
    '代表作':'Selected works','个人资料':'Personal details','团体资料':'Group details','机构资料':'Organisation details','原名':'Original name','别名':'Other names','国家 / 地区':'Country / region','所在地':'Based in','出生日期':'Born','逝世日期':'Died','成立时间':'Founded','解散 / 结束时间':'Ended','使用语言':'Languages','参与身份':'Contributions','生平与创作':'Life & work','发展与活动':'History & activities','成员':'Members','资料来源':'Sources','打开{0}的页面':'Open {0} profile','作品资料读取未完成':'Could not load work details','返回人物页面':'Back to profile','作品':'Work','录音':'Recording','发行':'Release',
    '人物 / 组织总库':'All people / organisations',
    '返回文学作品':'Back to literary work','返回文学库':'Back to literature','前往音乐库':'Open music library','返回音乐库':'Back to music library','← 返回总库':'← Back to the directory',
    '搜索人物、团体与机构…':'Search people, groups and institutions…','人物与组织类型':'Entity type','所属艺术领域':'Art domain',
    '全部类型':'All types','人物':'People','团体':'Groups','机构':'Organisations','全部领域':'All domains',
    '没有匹配的人物或组织':'No matching people or organisations','调整名称、类型或领域再试。':'Try another name, type or domain.',
    '总人物 / 组织库尚未接通':'The shared directory is not connected yet','当前仍可浏览音乐人物与组织。':'Music people and organisations are still available.',
    '人物资料读取未完成':'Could not load this profile','查看音乐资料':'Open music profile','所属领域':'Domains',
    '相关作品与参与':'Works & contributions','档案已不可用':'This profile is no longer available','读取总库未完成':'Could not load the directory',
    '文学资料库':'Literature library','返回文学人物库':'Back to literature people','← 返回人物库':'← Back to people','前往人物 / 组织总库':'Open all people / organisations','人物 / 组织总览':'All people & organisations',
  });
  const domains={music:'音乐',literature:'文学',film:'电影',painting:'绘画',sculpture:'装置',photography:'摄影',architecture:'建筑',stage:'戏剧'};
  let state=null,controller=null,timer=null,sequence=0;
  const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)I.text(n,text);if(cls)n.className=cls;return n;};
  const button=(text,run,cls='art-link')=>{const b=node('button',text,cls);b.type='button';b.addEventListener('click',run);return b;};
  function close(){window.ShirosFilm?.UI.closeMenu();sequence++;controller?.abort();controller=null;clearTimeout(timer);timer=null;state=null;}
  const navigateMusic=target=>document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'music',target}}));
  function breadcrumbs(){
    const domain=state.scopeDomain,label=domains[domain];window.ShirosArtNavigation?.set(domain?label:'人物 / 组织');
    if(!domain){if(!state.profileId)return document.createDocumentFragment();const back=button(ui('← 返回人物库'),()=>renderList(true),'art-link art-return');back.dataset.artPeopleHome='';return back;}
    const row=domain?(domain==='film'?window.ShirosFilm.navigation('people'):domain==='literature'?window.ShirosLiterature.navigation('people'):window.ShirosVisual.navigation('people',domain)):node('div',undefined,'art-library-bar');
    const go=target=>document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'art',target}}));
    if(domain){const actions=node('div',undefined,'art-library-actions');if(state.returnTarget?.workId)actions.append(button(ui('返回{0}作品',ui(label)),()=>go(state.returnTarget)));actions.append(button(ui('人物 / 组织总览'),()=>go({panel:'people',from:domain,returnTarget:{panel:'people',scope:domain}}),'art-directory-link'));row.append(actions);}
    return row;
  }
  async function request(action,payload,signal){
    const response=await fetch('/ui-api/art/people/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify(payload),signal});
    if(!response.ok)throw Object.assign(new Error('art.people_read_failed'),{status:response.status});return response.json();
  }
  function badges(item){const list=node('span',undefined,'art-person-domains');for(const domain of item.domains||[])list.append(node('span',ui(domains[domain]||domain)));return list;}
  function portrait(item,onOpen){
    const host=onOpen?button(undefined,onOpen,'art-person-avatar art-person-portrait-link'):node('span',undefined,'art-person-avatar'),image=node('img');image.alt='';image.loading='lazy';image.src='/assets/music-avatars/'+(['group','organization'].includes(item.kind)?item.kind:'person')+'.png';host.append(image);if(onOpen)host.setAttribute('aria-label',ui('打开{0}的页面',item.title));
    if(item.image_id)queueMicrotask(async()=>{if(!host.isConnected)return;try{const response=await fetch('/ui-api/music/image-read',{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify({id:item.image_id})});if(!response.ok)return;const blob=await response.blob();if(!host.isConnected||!blob.type.startsWith('image/'))return;const url=URL.createObjectURL(blob);image.onload=image.onerror=()=>URL.revokeObjectURL(url);image.src=url;}catch{}});return host;
  }
  function information(item,compact=false,onPerson=id=>profile(id)){
    const info=node('section',undefined,'art-person-information'),heading=ui(item.kind==='group'?'团体资料':item.kind==='organization'?'机构资料':'个人资料');info.append(node('h3',heading));const facts=node('dl',undefined,'art-person-facts');
    const values=[['原名',item.original_name],['别名',(item.aliases||[]).filter(v=>typeof v==='string').join(' / ')],['国家 / 地区',item.country],['所在地',item.location],['出生日期',item.born_on],['逝世日期',item.died_on],['成立时间',item.founded_on],['解散 / 结束时间',item.dissolved_on],['使用语言',(item.languages||[]).map(value=>ui(({zh:'中文',en:'English'})[value]||value)).join(' / ')],['参与身份',[...new Set((item.contributions||[]).map(c=>c.role).filter(Boolean))].join(' · ')]];
    for(const [label,value]of values)if(value){facts.append(node('dt',ui(label)),node('dd',value));}if(facts.childElementCount)info.append(facts);
    if(item.biography){info.append(node('h3',ui(item.kind==='person'?'生平与创作':'发展与活动')));const biography=compact&&item.biography.length>700?item.biography.slice(0,700)+'…':item.biography;for(const paragraph of biography.split(/\n\s*\n/))info.append(node('p',paragraph));}
    if(item.members?.length){info.append(node('h3',ui('成员')));const members=node('div',undefined,'art-person-members');for(const member of compact?item.members.slice(0,4):item.members){const card=button(undefined,()=>onPerson(member.id),'art-person-member');card.append(node('strong',member.title),node('small',member.role||''));members.append(card);}info.append(members);}
    if(!compact&&item.sources?.length){info.append(node('h3',ui('资料来源')));for(const source of item.sources){const title=source.title||source.platform;if(title)info.append(node('strong',title));if(source.note)info.append(node('p',source.note));}}
    return info;
  }
  function uniqueCredits(item){const credits=new Map();for(const credit of item.contributions||[]){const key=credit.domain+':'+credit.id,old=credits.get(key);if(old){old.roles.push(credit.role);old.representative||=credit.representative;}else credits.set(key,{...credit,roles:[credit.role]});}return [...credits.values()].map(c=>({...c,role:[...new Set(c.roles.filter(Boolean))].join(' · ')}));}
  function creditCard(credit,onOpen=()=>openContribution(credit)){
    const card=button(undefined,onOpen,'art-credit-card');card.dataset.creditId=credit.id;card.dataset.creditDomain=credit.domain;const art=node('span',undefined,'art-credit-art');art.dataset.domain=credit.domain;art.append(node('small',ui(domains[credit.domain]||credit.domain)),node('span',credit.title.replace(/^示例[^·]*·\s*/, '').slice(0,6)),node('small',ui(({recording:'录音',release:'发行'})[credit.kind]||'作品')));card.append(art,node('strong',credit.title),node('small',credit.role||''));return card;
  }
  async function openContribution(credit){
    if(!!window.ShirosArtSchema.configs[credit.domain]){document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'art',target:{panel:credit.domain,workId:credit.id}}}));return;}
    if(credit.domain==='film'){document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'art',target:{panel:'film',workId:credit.id}}}));return;}
    if(credit.domain==='literature'){document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'art',target:{panel:'literature',workId:credit.id}}}));return;}
    if(credit.domain==='music'){let kind=credit.kind;const active=state,seq=sequence;try{if(!['work','recording','release'].includes(kind)){const response=await fetch('/ui-api/music/detail',{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify({id:credit.id})});if(!response.ok)throw new Error();kind=(await response.json()).item.kind;}if(state===active&&seq===sequence)navigateMusic({id:credit.id,library:kind});}catch{if(state===active&&seq===sequence)root.append(node('p',ui('作品资料读取未完成'),'art-people-meta'));}return;}
    relatedWork(credit);
  }
  async function relatedWork(credit){
    if(!state)return;controller?.abort();controller=new AbortController();const seq=++sequence,id=state.profileId;root.replaceChildren(breadcrumbs(),node('p',ui('正在读取…')));root.scrollTop=0;
    try{const response=await fetch('/ui-api/art/works/detail',{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify({id:credit.id}),signal:controller.signal});if(!response.ok)throw new Error();const {item}=await response.json();if(seq!==sequence)return;const work=node('article',undefined,'art-related-work');work.dataset.workId=item.id;work.append(node('small',ui(domains[item.domain]||item.domain)),node('h1',item.title),node('p',item.description||''));for(const person of item.contributors||[])work.append(button(I.join([person.title,person.role].filter(Boolean)),()=>profile(person.id)));root.replaceChildren(breadcrumbs(),button(ui('返回人物页面'),()=>profile(id)),work);}
    catch(error){if(error.name!=='AbortError'&&seq===sequence)root.replaceChildren(breadcrumbs(),button(ui('返回人物页面'),()=>profile(id)),node('p',ui('作品资料读取未完成')));}
  }
  function personCard(item){
    const card=button(undefined,()=>profile(item.id),'art-person-card');card.dataset.personId=item.id;
    card.append(portrait(item),node('strong',item.title),node('small',ui(({person:'人物',group:'团体',organization:'机构'})[item.kind]||'人物')),badges(item));return card;
  }
  function renderList(cached=false){
    if(!state)return;window.ShirosFilm.UI.closeMenu();controller?.abort();sequence++;state.profileId=null;root.replaceChildren(breadcrumbs());root.scrollTop=0;
    const toolbar=node('div',undefined,'art-people-toolbar'),search=node('input');search.type='search';search.maxLength=250;search.value=state.query;I.attribute(search,'placeholder',ui('搜索人物、团体与机构…'));I.attribute(search,'aria-label',ui('搜索人物、团体与机构…'));
    const update=(key,value)=>{clearTimeout(timer);controller?.abort();sequence++;state[key]=value;state.offset=0;load();};
    search.addEventListener('input',()=>{controller?.abort();sequence++;clearTimeout(timer);state.query=search.value;state.offset=0;timer=setTimeout(load,250);});
    const filter=(key,label,entries)=>{const b=window.ShirosFilm.UI.menuButton(entries[state[key]]||entries[''],label,()=>Object.entries(entries).map(([value,text])=>({label:text,selected:state[key]===value,run:()=>{I.text(b,ui(text));update(key,value);}})),'art-people-filter','art-people-menu');b.dataset.artPeopleFilter=key;return b;};
    toolbar.append(search,filter('kind','人物与组织类型',{'':'全部类型',person:'人物',group:'团体',organization:'机构'}));if(!state.scopeDomain)toolbar.append(filter('domain','所属艺术领域',{'':'全部领域',...domains}));
    const browser=node('div',undefined,'art-people-browser'),meta=node('p',undefined,'art-people-meta'),grid=node('div',undefined,'art-people-grid'),pages=node('nav',undefined,'art-people-pagination');browser.append(toolbar,meta,grid,pages);root.append(browser);state.hosts={meta,grid,pages};
    if(cached&&state.result)paint(state.result);else load();
  }
  function paint(data){
    if(!state?.hosts)return;state.result=data;const {meta,grid,pages}=state.hosts;
    I.text(meta,ui('{0} 项',data.total||0));grid.replaceChildren();pages.replaceChildren();
    const items=[...new Map((data.items||[]).map(item=>[item.id,item])).values()];
    if(!items.length){const empty=node('div',undefined,'art-empty');empty.append(node('strong',ui('没有匹配的人物或组织')),node('p',ui('调整名称、类型或领域再试。')));grid.append(empty);return;}
    grid.append(...items.map(personCard));
    const prev=button(ui('上一页'),()=>{state.offset=Math.max(0,state.offset-24);load();}),next=button(ui('下一页'),()=>{state.offset+=24;load();});prev.disabled=state.offset===0;next.disabled=state.offset+24>=data.total;
    if(data.total>24)pages.append(prev,node('span',`${Math.floor(state.offset/24)+1} / ${Math.ceil(data.total/24)}`),next);
  }
  async function load(){
    if(!state?.hosts)return;controller?.abort();controller=new AbortController();const {signal}=controller,seq=++sequence,{meta,grid,pages}=state.hosts;
    grid.setAttribute('aria-busy','true');pages.replaceChildren();I.text(meta,ui('正在读取…'));
    try{const data=await request('list',{query:state.query.trim(),kind:state.kind||null,domain:state.scopeDomain||state.domain||null,sort:'title_asc',limit:24,offset:state.offset},signal);if(seq!==sequence)return;paint(data);}
    catch(error){if(error.name==='AbortError'||seq!==sequence)return;I.text(meta,'');grid.replaceChildren();const unavailable=[404,405,501].includes(error.status);grid.append(node('p',ui(unavailable?'总人物 / 组织库尚未接通':'读取总库未完成')),button(ui(unavailable?'前往音乐库':'重试'),unavailable?()=>navigateMusic({library:'people'}):load));}
    finally{if(seq===sequence)grid.removeAttribute('aria-busy');}
  }
  async function profile(id){
    window.ShirosFilm.UI.closeMenu();controller?.abort();clearTimeout(timer);controller=new AbortController();state.profileId=id;const {signal}=controller,seq=++sequence;root.replaceChildren(breadcrumbs(),node('p',ui('正在读取…')));root.scrollTop=0;
    try{
      const result=await request('detail',{id,domain:state.scopeDomain||null},signal);if(seq!==sequence)return;const item=result.item;
      root.replaceChildren(breadcrumbs());const hero=node('header',undefined,'art-person-profile');hero.dataset.personId=item.id;const copy=node('div',undefined,'art-person-profile-copy');copy.append(node('h1',item.title),badges(item));if(item.description)copy.append(node('p',item.description));if(item.domains?.includes('music'))copy.append(button(ui('查看音乐资料'),()=>navigateMusic({id:item.id,library:'people'})));hero.append(portrait(item),copy);root.append(hero);
      const layout=node('div',undefined,'art-person-body');layout.append(information(item));if(item.contributions?.length){const credits=node('section',undefined,'art-person-credits'),grid=node('div',undefined,'art-credit-grid');credits.append(node('h2',ui('相关作品与参与')));for(const credit of uniqueCredits(item))grid.append(creditCard(credit));credits.append(grid);layout.append(credits);}root.append(layout);
    }catch(error){if(error.name==='AbortError'||seq!==sequence)return;root.replaceChildren(breadcrumbs(),node('p',ui(error.status===404?'档案已不可用':'人物资料读取未完成')));}
  }
  function picker(host,selected,updated){
    const input=node('input',undefined,'art-party-search');input.type='search';input.maxLength=250;input.placeholder=ui('搜索人物、团体与机构…');input.setAttribute('aria-label',input.placeholder);host.append(input);
    let sequence=0,timer=null;const load=async()=>{const seq=++sequence;const response=await fetch('/ui-api/art/people/list',{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify({limit:50,query:input.value})});if(!response.ok)throw Error('art.people_unavailable');const result=await response.json();if(!host.isConnected||seq!==sequence)return;updated([...new Map([...selected().filter(p=>p?.id),...result.items].map(p=>[p.id,p])).values()]);input.removeAttribute('aria-invalid');};
    input.oninput=()=>{clearTimeout(timer);sequence++;timer=setTimeout(()=>load().catch(()=>input.setAttribute('aria-invalid','true')),200);};host.closest('dialog')?.addEventListener('close',()=>{clearTimeout(timer);sequence++;});return {load};
  }
  window.ShirosArtPeople={open(options={}){close();state={from:options.from||'home',returnTarget:options.returnTarget||null,scopeDomain:['literature','film',...Object.keys(window.ShirosArtSchema.configs)].includes(options.scope)?options.scope:'',query:'',kind:'',domain:domains[options.domain]?options.domain:'',offset:0,result:null};if(options.id)profile(options.id);else renderList();},portrait,information,uniqueCredits,creditCard,picker,close};
  document.addEventListener('shiros-art-close',close);
})();
