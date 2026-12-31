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
    '编辑':'Edit','保存':'Save','关闭':'Close','取消':'Cancel','保存资料':'Save details','编辑 {0}':'Edit {0}',
    '保存人物':'Save person','人物资料':'Person details','简介':'About','人物名称':'Name','保存未完成，请重试。':'Could not save. Please retry.','资料已在别处更新，请重新打开后再编辑。':'This profile changed. Reopen it before editing.','这个人物资料暂时无法编辑。':'This profile cannot be edited here.',
    '新建人物':'New person','新建人物 / 组织':'New person / organisation','头像':'Portrait','上传头像':'Upload portrait','更换头像':'Change portrait','头像文件':'Portrait file','PNG、JPEG、WebP · 最大 1.5 MB':'PNG, JPEG, WebP · Up to 1.5 MB','请选择不超过 1.5 MB 的 PNG、JPEG 或 WebP 图片。':'Choose a PNG, JPEG or WebP image up to 1.5 MB.',
  });
  const domains={music:'音乐',literature:'文学',film:'电影',painting:'绘画',sculpture:'装置',photography:'摄影',architecture:'建筑',stage:'戏剧'};
  let state=null,controller=null,timer=null,sequence=0;
  const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)I.text(n,text);if(cls)n.className=cls;return n;};
  const button=(text,run,cls='art-link')=>{const b=node('button',text,cls);b.type='button';b.addEventListener('click',run);return b;};
  function close(){window.ShirosFilm?.UI.closeMenu();sequence++;controller?.abort();controller=null;clearTimeout(timer);timer=null;state=null;}
  const navigateMusic=target=>document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'music',target}}));
  function breadcrumbs(personItem=null){
    const domain=state.scopeDomain,label=domains[domain],pid=state.profileId;
    const go=target=>window.ShirosNavigation.showView('art',target);
    const trail=domain
      ?[{label,onClick:()=>go({panel:domain})},{label:'人物 / 组织',onClick:pid?()=>renderList(true):null}]
      :[{label:'人物 / 组织',onClick:pid?()=>renderList(true):null}];
    if (pid) trail.push(personItem?.title ? {label:personItem.title,raw:true} : {label:'人物档案'});
    const {from:source,returnTarget}=state;
    window.ShirosArtNavigation?.set(trail,{key:`view:art:people:${domain||'all'}:${pid||''}`,restore:()=>go({panel:'people',scope:domain||undefined,id:pid||undefined,from:source,returnTarget})});
    if(!domain){if(!state.profileId)return document.createDocumentFragment();const back=button(ui('← 返回人物库'),()=>renderList(true),'art-link art-return');back.dataset.artPeopleHome='';return back;}
    const row=domain?(domain==='film'?window.ShirosFilm.navigation('people'):domain==='literature'?window.ShirosLiterature.navigation('people'):window.ShirosVisual.navigation('people',domain)):node('div',undefined,'art-library-bar');
    if(domain){const actions=node('div',undefined,'art-library-actions');if(state.returnTarget?.workId)actions.append(button(ui('返回{0}作品',ui(label)),()=>go(state.returnTarget)));actions.append(button(ui('人物 / 组织总览'),()=>go({panel:'people',from:domain,returnTarget:{panel:'people',scope:domain}}),'art-directory-link'));row.append(actions);}
    return row;
  }
  async function request(action,payload,signal){
    const response=await fetch('/ui-api/art/people/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify(payload),signal});
    if(!response.ok)throw Object.assign(new Error('art.people_read_failed'),{status:response.status});return response.json();
  }
  function badges(item){const list=node('span',undefined,'art-person-domains');for(const domain of item.domains||[])list.append(node('span',ui(domains[domain]||domain)));return list;}
  function portrait(item,onOpen){
    const host=onOpen?button(undefined,onOpen,'art-person-avatar art-person-portrait-link'):node('span',undefined,'art-person-avatar'),image=node('img');host.dataset.kind=item.kind||'person';image.alt='';image.loading='lazy';window.ShirosArtImages.set(image,item.image||'/assets/music-avatars/'+(['group','organization'].includes(item.kind)?item.kind:'person')+'.png');host.append(image);if(onOpen)host.setAttribute('aria-label',ui('打开{0}的页面',item.title));
    if(!item.image&&item.image_id)queueMicrotask(async()=>{if(!host.isConnected)return;try{const response=await fetch('/ui-api/music/image-read',{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify({id:item.image_id})});if(!response.ok)return;const blob=await response.blob();if(!host.isConnected||!blob.type.startsWith('image/'))return;const url=URL.createObjectURL(blob);image.onload=image.onerror=()=>URL.revokeObjectURL(url);image.src=url;}catch{}});return host;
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
  function personError(error){const code=error?.code||'';if(code==='art.edit_music_person_in_music')return ui('这个人物资料暂时无法编辑。');if(code==='art.revision_conflict'||code==='literature.revision_conflict')return ui('资料已在别处更新，请重新打开后再编辑。');return ui('保存未完成，请重试。');}
  function editorDialog(title){
    const d=node('dialog',undefined,'art-person-dialog'),form=node('form'),head=node('header',undefined,'art-person-dialog-heading'),heading=node('h2',title);
    heading.id='art-person-dialog-'+Math.random().toString(36).slice(2);const close=button('×',()=>d.close(),'art-person-dialog-close');close.type='button';close.setAttribute('aria-label',ui('关闭'));
    head.append(heading,close);form.append(head);d.setAttribute('aria-labelledby',heading.id);d.append(form);d.onclose=()=>d.remove();document.body.append(d);d.showModal();return{d,form};
  }
  function editorField(host,label,input){const row=node('label');I.text(row,ui(label));row.append(input);host.append(row);return input;}
  async function savePerson(payload){
    const response=await fetch('/ui-api/art/people/save',{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify(payload)});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw Object.assign(new Error(data.error||'art.save_failed'),{code:data.error,status:response.status});
    window.ShirosContentReview?.checkPending(data);
    return data;
  }
  function editPerson(item={kind:'person'}){
    if(!state||!state.editable||item.archived)return;
    if((item.domains||[]).includes('music')){document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'music',target:{id:item.id,library:'people',edit:true}}}));return;}
    const active=state,creating=!item.id,scope=state.scopeDomain||null,{d,form}=editorDialog(creating?ui('新建人物 / 组织'):ui('编辑 {0}',item.title)),title=editorField(form,'人物名称',node('input'));
    title.value=item.title||'';title.required=true;title.maxLength=500;
    const kind=node('select');for(const [value,label]of [['person','人物'],['group','团体'],['organization','机构']]){const option=node('option',ui(label));option.value=value;kind.append(option);}kind.value=item.kind;kind.disabled=!creating;editorField(form,'人物与组织类型',kind);
    const grid=node('div',undefined,'art-person-form-grid');
    const avatarSection=node('section',undefined,'art-person-avatar-editor'),avatarRow=node('div',undefined,'art-person-avatar-row'),avatarPreview=node('img',undefined,'art-person-avatar'),avatar=node('input'),avatarControls=node('div',undefined,'art-person-avatar-controls'),avatarName=node('small',undefined,'art-person-avatar-name'),avatarError=node('p',undefined,'art-feedback');
    avatar.type='file';avatar.accept='image/jpeg,image/png,image/webp';avatar.hidden=true;avatar.tabIndex=-1;avatar.setAttribute('aria-label',ui('头像文件'));avatarPreview.alt='';avatarError.setAttribute('role','alert');
    const defaultAvatar=()=>'/assets/music-avatars/'+(['group','organization'].includes(kind.value)?kind.value:'person')+'.png',avatarButton=button(ui(item.image?'更换头像':'上传头像'),()=>avatar.click(),'secondary-button');
    window.ShirosArtImages.set(avatarPreview,item.image||defaultAvatar());
    avatarControls.append(avatarButton,node('small',ui('PNG、JPEG、WebP · 最大 1.5 MB'),'art-person-avatar-hint'),avatarName);avatarRow.append(avatarPreview,avatarControls);avatarSection.append(node('span',ui('头像'),'art-person-avatar-label'),avatarRow,avatar,avatarError);form.append(avatarSection,grid);
    let avatarValue='';
    avatar.onchange=()=>{const file=avatar.files&&avatar.files[0];if(!file)return;I.text(avatarError,'');if(file.size>1499976||!['image/jpeg','image/png','image/webp'].includes(file.type)){I.text(avatarError,ui('请选择不超过 1.5 MB 的 PNG、JPEG 或 WebP 图片。'));avatar.value='';return;}const reader=new FileReader();reader.onerror=()=>I.text(avatarError,ui('保存未完成，请重试。'));reader.onload=()=>{if(!d.isConnected)return;avatarValue=String(reader.result||'');window.ShirosArtImages.set(avatarPreview,avatarValue);I.text(avatarButton,ui('更换头像'));I.text(avatarName,file.name);};reader.readAsDataURL(file);};
    const original=editorField(grid,'原名',node('input')),country=editorField(grid,'国家 / 地区',node('input')),location=editorField(grid,'所在地',node('input')),born=editorField(grid,'出生日期',node('input')),died=editorField(grid,'逝世日期',node('input')),founded=editorField(grid,'成立时间',node('input')),dissolved=editorField(grid,'解散 / 结束时间',node('input'));
    original.value=item.original_name||'';country.value=item.country||'';location.value=item.location||'';born.value=item.born_on||'';died.value=item.died_on||'';founded.value=item.founded_on||'';dissolved.value=item.dissolved_on||'';for(const input of [born,died])input.closest('label').hidden=item.kind!=='person';for(const input of [founded,dissolved])input.closest('label').hidden=item.kind==='person';
    kind.onchange=()=>{for(const input of [born,died])input.closest('label').hidden=kind.value!=='person';for(const input of [founded,dissolved])input.closest('label').hidden=kind.value==='person';if(!avatarValue&&!item.image)window.ShirosArtImages.set(avatarPreview,defaultAvatar());};
    const aliases=editorField(form,'别名',node('input')),languages=editorField(form,'使用语言',node('input')),description=editorField(form,'简介',node('textarea')),biography=editorField(form,item.kind==='person'?'生平与创作':'发展与活动',node('textarea'));
    aliases.value=(item.aliases||[]).join('、');languages.value=(item.languages||[]).join('、');description.value=item.description||'';biography.value=item.biography||'';for(const input of [description,biography]){input.maxLength=20000;input.rows=4;}
    const status=node('p',undefined,'art-feedback');status.setAttribute('role','status');const actions=node('div',undefined,'art-person-dialog-actions'),save=node('button',ui('保存资料'),'primary-button');save.type='submit';actions.append(button(ui('取消'),()=>d.close(),'secondary-button'),save);form.append(status,actions);
    const list=value=>value.split(/[,，、\n]/).map(part=>part.trim()).filter(Boolean);
    form.onsubmit=async event=>{event.preventDefault();if(save.disabled||state!==active)return;save.disabled=true;I.text(status,'');try{const result=await savePerson({...(creating?{}:{id:item.id,revision:item.revision}),domain:scope,title:title.value.trim(),kind:kind.value,original_name:original.value.trim(),aliases:list(aliases.value),country:country.value.trim(),location:location.value.trim(),languages:list(languages.value),born_on:kind.value==='person'?born.value.trim():'',died_on:kind.value==='person'?died.value.trim():'',founded_on:kind.value==='person'?'':founded.value.trim(),dissolved_on:kind.value==='person'?'':dissolved.value.trim(),description:description.value,biography:biography.value,...(avatarValue?{image:avatarValue}:{})});d.close();if(state===active){state.result=null;if(creating){state.query='';state.kind='';state.offset=0;}await profile(result.item.id);}}catch(error){I.text(status,personError(error));}finally{save.disabled=false;}};
    title.focus();
  }
  function uniqueCredits(item){const credits=new Map();for(const credit of item.contributions||[]){const key=credit.domain+':'+credit.id,old=credits.get(key);if(old){old.roles.push(credit.role);old.representative||=credit.representative;}else credits.set(key,{...credit,roles:[credit.role]});}return [...credits.values()].map(c=>({...c,role:[...new Set(c.roles.filter(Boolean))].join(' · ')}));}
  function creditCard(credit,onOpen=()=>openContribution(credit)){
    const card=button(undefined,onOpen,'art-credit-card');card.dataset.creditId=credit.id;card.dataset.creditDomain=credit.domain;const art=node('span',undefined,'art-credit-art');art.dataset.domain=credit.domain;
    if(credit.image){art.classList.add('has-image');const image=node('img');image.alt='';image.loading='lazy';window.ShirosArtImages.set(image,credit.image);art.append(image);}
    art.append(node('small',ui(domains[credit.domain]||credit.domain)));
    if(!credit.image)art.append(node('span',credit.title.replace(/^示例[^·]*·\s*/, '').slice(0,6)));
    art.append(node('small',ui(({recording:'录音',release:'发行'})[credit.kind]||'作品')));card.append(art,node('strong',credit.title),node('small',credit.role||''));return card;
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
    const create=button(ui('新建人物'),()=>editPerson(),'primary-button art-people-create');create.hidden=true;if(state.scopeDomain&&state.scopeDomain!=='music')toolbar.append(create);
    const browser=node('div',undefined,'art-people-browser'),meta=node('p',undefined,'art-people-meta'),grid=node('div',undefined,'art-people-grid'),pages=node('nav',undefined,'art-people-pagination');browser.append(toolbar,meta,grid,pages);root.append(browser);state.hosts={meta,grid,pages,create};
    if(cached&&state.result)paint(state.result);else load();
  }
  function paint(data){
    if(!state?.hosts)return;state.result=data;state.editable=data.capabilities?.editing===true;const {meta,grid,pages,create}=state.hosts;create.hidden=!state.editable;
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
      const result=await request('detail',{id,domain:state.scopeDomain||null},signal);if(seq!==sequence)return;const item=result.item;if(result.capabilities)state.editable=result.capabilities.editing===true;
      root.replaceChildren(breadcrumbs(item));const hero=node('header',undefined,'art-person-profile');hero.dataset.personId=item.id;const copy=node('div',undefined,'art-person-profile-copy');copy.append(node('h1',item.title),badges(item));if(item.description)copy.append(node('p',item.description));if(item.domains?.includes('music'))copy.append(button(ui('查看音乐资料'),()=>navigateMusic({id:item.id,library:'people'})));hero.append(portrait(item),copy);if(state.editable&&!item.archived){const edit=button(ui('编辑'),()=>editPerson(item),'music-profile-more art-person-edit-link');I.attribute(edit,'aria-label',ui('编辑 {0}',item.title));hero.append(edit);}root.append(hero);
      const layout=node('div',undefined,'art-person-body');layout.append(information(item));if(item.contributions?.length){const credits=node('section',undefined,'art-person-credits'),grid=node('div',undefined,'art-credit-grid');credits.append(node('h2',ui('相关作品与参与')));for(const credit of uniqueCredits(item))grid.append(creditCard(credit));credits.append(grid);layout.append(credits);}root.append(layout);
    }catch(error){if(error.name==='AbortError'||seq!==sequence)return;root.replaceChildren(breadcrumbs(),node('p',ui(error.status===404?'档案已不可用':'人物资料读取未完成')));}
  }
  function picker(host,selected,updated){
    const input=node('input',undefined,'art-party-search');input.type='search';input.maxLength=250;input.placeholder=ui('搜索人物、团体与机构…');input.setAttribute('aria-label',input.placeholder);host.append(input);
    let sequence=0,timer=null;const load=async()=>{const seq=++sequence;const response=await fetch('/ui-api/art/people/list',{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify({limit:50,query:input.value})});if(!response.ok)throw Error('art.people_unavailable');const result=await response.json();if(!host.isConnected||seq!==sequence)return;updated([...new Map([...selected().filter(p=>p?.id),...result.items].map(p=>[p.id,p])).values()]);input.removeAttribute('aria-invalid');};
    input.oninput=()=>{clearTimeout(timer);sequence++;timer=setTimeout(()=>load().catch(()=>input.setAttribute('aria-invalid','true')),200);};host.closest('dialog')?.addEventListener('close',()=>{clearTimeout(timer);sequence++;});return {load};
  }
  window.ShirosArtPeople={open(options={}){close();state={from:options.from||'home',returnTarget:options.returnTarget||null,scopeDomain:['literature','film',...Object.keys(window.ShirosArtSchema.configs)].includes(options.scope)?options.scope:'',query:'',kind:'',domain:domains[options.domain]?options.domain:'',offset:0,result:null,editable:false};return options.id ? profile(options.id) : renderList();},portrait,information,uniqueCredits,creditCard,picker,close};
  document.addEventListener('shiros-art-close',close);
})();
