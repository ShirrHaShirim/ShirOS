/* Native music module. Remote links never imply observed playback. */
(() => {
  const ui = window.ShirosI18n.message;
  'use strict';
  const $ = (s) => document.querySelector(s);
  const kinds = {release:ui("专辑 / 发行"),work:ui("作品"),recording:ui("录音 / 演出"),person:ui("音乐家"),group:ui("乐团 / 乐队"),organization:ui("厂牌 / 机构"),track:ui("曲目")};
  const musicClasses={classical:ui("古典"),rock:ui("摇滚"),pop:ui("流行"),jazz:ui("爵士"),electronic:ui("电子"),hiphop:'Hip-Hop',world:ui("世界音乐"),other:ui("其他")};let partClasses={},partGroups={},partRoles={};
  const statuses = {wishlist:ui("想听"),listening:ui("在听"),listened:ui("听过")};
  window.ShirosI18n.register({'录制月份':'Recording month','发行月份':'Release month','起始':'From','截止':'To','已加入珍藏':'Treasured','未加入珍藏':'Not treasured'});
  window.ShirosI18n.register({'发行收藏状态':'Release status','已记录 {0} 次聆听':'{0} playback events','听过 · 播放确认':'Heard · confirmed by playback','重听计划':'Listen again','无重听计划':'No replay planned','想再听':'Want to hear again','正在重听':'Listening again','聆听记录':'Playback history','播放器示例':'Player example','发行聆听记录 · {0}':'Playback history · {0}','完整覆盖 {0} / {1} 首曲目':'Fully covered {0} / {1} tracks','还没有播放器记录':'No player events yet','关联录音':'Recordings','关联作品':'Works','示例播放区间 {0}–{1} 秒':'Example playback range {0}–{1} seconds','以下为播放器事件结构示例，尚未接入真实播放。':'Example player events; real playback is not connected yet.'});
  const roles = {composer:ui("作曲者"),arranger:ui("改编者"),conductor:ui("指挥"),performer:ui("演奏者"),singer:ui("歌手"),ensemble:ui("演出团体"),label:ui("发行厂牌"),publisher:ui("出版机构"),work:ui("收录作品"),recording:ui("收录录音"),reissue_of:ui("原始发行"),parent_work:ui("所属专辑 / 作品集 / 上级作品"),parent_recording:ui("所属整张录音 / 录音组"),member:ui("现任成员"),former_member:ui("曾任成员"),chief_conductor:ui("指挥任职"),suborganization:ui("子组织"),collaborator:ui("合作伙伴")};
  const messages = {'music.release_recording_required':ui("发行必须关联至少一份录音；请保留或添加收录录音。"),'music.class_relation_mismatch':ui("请先关联对应大类的作品，再添加此演出分工。"),'music.class_genre_mismatch':ui("该 Genre 需要作品具有对应大类，请调整大类或取消不匹配标签。"),'music.identity_from_relations':ui("具体身份由实际作品或录音关联自动产生，不能手动添加。"),'music.identity_people_only':ui("身份标签仅用于人物或组织。"),'music.genre_work_only':ui("Genre 只能在作品档案中编辑。"),'music.taxonomy_has_children':ui("请先移动或删除下级分类。"),'music.taxonomy_not_found':ui("这个分类已被删除，请重新选择。"),'music.invalid_review_import':ui("评价文件格式不符，请使用提供的模板；评分须在对应范围内。"),'music.invalid_review_date':ui("请填写有效的评价日期。"),'music.review_future_date':ui("评价日期不能晚于北京时间当天。"),'music.review_date_not_allowed':ui("新增评价使用系统时间，历史日期请从历史评价中补录。"),'music.review_not_found':ui("这条评价已被删除，或不属于当前档案。"),'music.invalid_relation':ui("此关联类型不适用于当前档案，或关联对象类型不符。"),'music.work_cycle':ui("作品层级不能构成循环。"),'music.child_recording_review_disabled':ui("子录音不设评价，请在整张录音或发行中评价。"),'music.recording_ambiguous':ui("此曲目已关联多份录音，请在编辑资料中选择要复用的录音。"),'music.recording_nesting':ui("子录音只分一层：整张录音或录音组不能再放入另一个组。"),'music.recording_group_in_use':ui("这些录音已有分组关联，请先在关联编辑中调整，不可直接合并归档。"),'music.catalogue_fields':ui("编号仅适用于作品或发行。"),'music.release_fields':ui("发行字段不能用于其他档案。"),'music.recording_fields':ui("录制资料仅适用于录音。"),'music.work_fields':ui("创作时间仅适用于作品。"),'music.invalid_filter':ui("请检查筛选区间。"),'music.duplicate_track_position':ui("这个碟号和音轨序号已经被使用。"),'music.invalid_dates':ui("关系结束日期不能早于开始日期。"),'music.revision_conflict':ui("记录已被更新，请重新打开后再保存。"),'music.featured_requires_five_stars':ui("精选需要当前个人评分为五星。"),'music.invalid_import':ui("文件格式不符，请检查字段和评分范围。"),'music.invalid_url':ui("请填写有效的 HTTP / HTTPS 音源链接。"),'permission.denied':ui("当前身份没有此操作权限。"),'privacy.unsafe_music':ui("内容未通过现有隐私检查，请检查后重试。")};
  Object.assign(messages,{'music.rating_recording_only':ui('请在对应的整张录音中评分。'),'music.compilation_review_disabled':ui('精选辑不单独评分。'),'music.track_release_mismatch':ui('这条曲目不属于当前发行。')});
  messages['music.lyrics_work_only']=ui("歌词仅适用于单曲作品或发行曲目。");
  let view='all', library='recording', offset=0, total=0, tags=[], sequence=0, listMode=false, selectedTag=null, selectedGenre=null, untagged=false, selectedId=null, detailSequence=0; let browseScope=null;let browseItem=null,browseSequence=0,profileTab=null,profileSections=[],selectedIdentity=null;let profileCacheKey=null;const browseStack=[];const imageCache=new Map(),imageOrder=[];const IMAGE_CACHE_LIMIT=160,IMAGE_PARALLEL=6;let imageSlots=IMAGE_PARALLEL,artworkObserver=null;const imageWait=[],renderedIds=new Set();let listController=null;let pageReady=false,displayItems=[];const libraryPages=new Map(),destinationPages=new Map(),profileRequests=new Map(),recordingRequests=new Map(),documentRequests=new Map();
  const el = (tag, text, cls) => { const x=document.createElement(tag); if(text!==undefined)window.ShirosI18n.text(x, text); if(cls)x.className=cls; return x; };
  function ratingDisplay(value,scale=7){
    if(!value)return el('span',ui("未评分"),'music-unrated');
    const stars=el('span',undefined,'music-score');stars.setAttribute('role','img');
    window.ShirosI18n.attribute(stars, 'aria-label', ui("{0} / {1} 星", value, scale));window.ShirosI18n.attribute(stars, 'title', ui("{0} / {1} 星", value, scale));
    const glyphs=el('span','★'.repeat(value)+'☆'.repeat(Math.max(0,scale-value)));glyphs.setAttribute('aria-hidden','true');stars.append(glyphs);return stars;
  }
  function setIdentityCatalogue(catalogue){if(!catalogue)return;partGroups=catalogue.groups;partClasses=Object.fromEntries(Object.entries(catalogue.parts).map(([name,data])=>[name,data.classes]));partRoles=Object.fromEntries(Object.entries(catalogue.parts).map(([name,data])=>[name,data.role]));window.ShirosMusicBanners?.setParts(catalogue);}
  function associationSection(panel,title,rows){
    if(!rows.length)return;const section=el('section',undefined,'music-detail-section'),list=el('div',undefined,'music-link-list');section.append(el('h3',title),list);
    for(const row of rows){const entry=el('div',undefined,'music-link-entry');entry.append(button(row.label||row.title,()=>open(row.id||row.object_id),'music-linked-item'));
      const facts=[row.started_on||row.ended_on?[row.started_on,row.ended_on].filter(Boolean).join(' — '):null,row.source_text].filter(Boolean);
      if(facts.length){const source=el('details',undefined,'music-link-evidence');source.append(el('summary',ui("日期与来源")),el('p',window.ShirosI18n.join(facts)));entry.append(source);}if(row.origins?.length)window.ShirosI18n.attribute(entry.firstChild, 'title', row.origins.join('\n'));list.append(entry);
    }panel.append(section);
  }
  function messageHost(origin){
    const modal=origin?.closest?.('dialog')||(!origin?document.querySelector('dialog[open].music-dialog'):null);
    if(modal){let status=modal.querySelector('.music-form-error');if(!status){status=el('p','','music-form-error');status.setAttribute('role','alert');modal.querySelector('form').append(status);}return status;}
    if(origin&&!origin.isConnected)return null;
    const detail=origin?.closest?.('#music-detail');if(detail)return detail.querySelector('.music-local-message');
    if(origin?.closest?.('.music-release-page'))return browsePage.querySelector('.music-local-message');
    if(origin?.closest?.('.music-listening-panel')){let status=$('#music-listening-panel .music-local-message');if(!status){status=el('p','','music-local-message');$('#music-listening-panel').prepend(status);}return status;}
    if(!origin&&selectedId&&!$('#music-detail').inert)return $('#music-detail .music-local-message');
    return browseItem?.kind==='release'?browsePage.querySelector('.music-local-message'):listMessage;
  }
  const note=(text,origin=null,severity='error')=>{const status=messageHost(origin);if(status){window.ShirosI18n.text(status, '');status.hidden=true;const anchor=status.closest('dialog,#music-detail,.music-release-page,.music-listening-panel')||status.parentElement;if(text)window.ShirosFeedback.show(text,anchor,severity);else window.ShirosFeedback.clear(anchor);}};
  const date = s => window.ShirosI18n.date(s,{timeZone:'Asia/Shanghai'});
  async function api(action, payload={}, signal, background=false) {
    // The music UI never renders the incoming-reference list; a prolific composer
    // can make it 96% of the detail payload, so browser detail reads opt out.
    if(action==='detail'&&payload.include_related===undefined)payload={...payload,include_related:false};
    const request=background?fetch:window.ShirosMotion.request;
    const response=await request(`/ui-api/music/${action}`,{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify(payload),signal});
    const data=await response.json();
    if(!response.ok) throw new Error(messages[data.error]|| (String(data.error).startsWith('music.import_row_') ? ui("导入第 {0} 行无效或重复，请检查 ID、标题、状态和评分。", data.error.split('_').at(-1)) : ui("操作失败，请检查内容并重试。")));
    if(!['browse-context','catalog-candidates','catalog-tree','catalog-categories','list','detail','relation-options','relation-context','profile-sections','taxonomy','image-read','export','stats','listening','merge-preview','review-export','review-import-preview','import-preview'].includes(action)){browseScope=null;profileCacheKey=null;pageReady=false;libraryPages.clear();destinationPages.clear();profileRequests.clear();recordingRequests.clear();documentRequests.clear();for(const state of browseStack)state.cache=null;}
    window.ShirosContentReview?.checkPending(data);
    return data;
  }
  function cancelListLoad(){listController?.abort();listController=null;sequence++;artworkObserver?.disconnect();}
  const guarded = (fn) => async event => {const origin=event?.currentTarget;if(origin)note('',origin);try {await fn(event);}catch(e){if(e.name!=='AbortError')note(e.message,origin);}};
  const button = (label, fn, cls='secondary-button') => {const b=el('button',label,cls);b.type='button';b.addEventListener('click',guarded(fn));return b;};
  const detailLink = fn => button(ui("查看资料"),fn,'music-profile-more music-details-link');
  const canReview=item=>item.reviewable??(item.kind==='recording'&&!item.parent_recording_count&&item.recording_form!=='compilation');
  function activityButton(item){
    if(item.kind==='recording')return canReview(item)?button(ui('评价'),()=>reviewHistory(item)):button(ui('查看发行'),()=>navigate(item.id,item));
    return button(ui('聆听记录'),async()=>{const release=item.kind==='track'?(await api('detail',{id:item.release_id})).item:item;if(release.capabilities?.playback_history_by_release)return releasePlaybackHistory(release);$('#music-listening').click();});
  }
  function backdrop(hero,artwork){const image=artwork.querySelector('img');if(!image)return;hero.classList.add('music-art-backdrop');let layer=hero.querySelector('.music-hero-backdrop');if(!layer){layer=el('div',undefined,'music-hero-backdrop');layer.setAttribute('aria-hidden','true');hero.prepend(layer);}const copy=image.cloneNode(true);copy.removeAttribute('alt');copy.alt='';copy.style.cssText='';layer.replaceChildren(copy);}
  function options(select, values, current) { for(const [id,name] of Object.entries(values)) {const o=el('option',name);o.value=id;select.append(o);} if(current!==undefined)select.value=current; }
  function field(form,label,type='text',value='') { const l=el('label',label,'music-field');const i=el(type==='textarea'?'textarea':type==='select'?'select':'input');if(i.tagName==='INPUT')i.type=type;i.value=value??'';window.ShirosI18n.attribute(i, 'aria-label', label);l.append(i);form.append(l);return i; }
  function dialog(title) {
    const d=el('dialog',undefined,'music-dialog');const form=el('form');form.append(el('h2',title));d.append(form);document.body.append(d);
    d.addEventListener('close',()=>d.remove()); d.addEventListener('cancel',()=>d.close());
    return {d,form};
  }
  function submit(d,form,label,fn) {
    const err=el('p','', 'music-form-error');err.setAttribute('role','alert');form.append(err);
    const row=el('div',undefined,'music-actions');const save=el('button',label,'primary-button');save.type='submit';row.append(button(ui("取消"),()=>d.close()),save);form.append(row);
    form.addEventListener('submit',async(e)=>{e.preventDefault();save.disabled=true;note('',d);try {const message=await fn();d.close();note(message||ui("已保存"),null,'success');}catch(error){note(error.message,d);}finally{save.disabled=false;}});d.showModal();
  }
  const taxonomyLabel=node=>node.namespace==='tag'?node.name:window.ShirosI18n.label(node.name);
  function nodePath(node,translated=false) {const parts=[],seen=new Set();while(node&&!seen.has(node.id)){seen.add(node.id);parts.unshift(translated?String(taxonomyLabel(node)):node.name);node=tags.find(t=>t.id===node.parent_id);}return parts.join(' / ');}
  const expandedMusicTags=new Set();
  function genreLens(id){
    if(!id?.startsWith('lens:'))return null;
    const [,baseId,targetId]=id.split(':');
    const base=tags.find(t=>t.id===baseId),target=tags.find(t=>t.id===targetId);
    if(!base||!target||!base.concept?.browse_genre_ids?.includes(targetId))return null;
    return {id,name:`${base.name} · ${target.name}`,namespace:'genre',base,target};
  }
  function selectedGenreFilter(){
    const lens=genreLens(selectedGenre);
    return lens?{genre_id:null,genre_all_ids:[lens.base.id,lens.target.id]}:{genre_id:selectedGenre,genre_all_ids:[]};
  }
  function tree(target,namespace,onSelect,selected){
    const scroll=target.scrollTop,query=(classificationSearch?.value||'').trim().toLocaleLowerCase();target.replaceChildren();
    const matching=tags.filter(t=>t.namespace===namespace&&[nodePath(t),nodePath(t,true),...(t.concept?.aliases||[])].join(' ').toLocaleLowerCase().includes(query));const visible=new Set(matching.map(t=>t.id));for(const node of matching){let p=tags.find(t=>t.id===node.parent_id);const seen=new Set();while(p&&!seen.has(p.id)){seen.add(p.id);visible.add(p.id);p=tags.find(t=>t.id===p.parent_id);}}
    const lensesFor=node=>(node.concept?.browse_genre_ids||[]).map(id=>tags.find(t=>t.id===id&&t.namespace==='genre')).filter(Boolean);
    if(namespace==='genre'&&query)for(const base of tags.filter(t=>lensesFor(t).some(n=>visible.has(n.id)))){let p=base;const seen=new Set();while(p&&!seen.has(p.id)){seen.add(p.id);visible.add(p.id);p=tags.find(t=>t.id===p.parent_id);}}
    function append(parent,host,seen=new Set()){for(const node of tags.filter(t=>t.namespace===namespace&&(t.parent_id||null)===parent&&(!query||visible.has(t.id)))){
      if(seen.has(node.id))continue;seen.add(node.id);const lenses=namespace==='genre'?lensesFor(node).filter(n=>!query||visible.has(n.id)||nodePath(node).toLocaleLowerCase().includes(query)):[];const row=el('div',undefined,'music-tree-row'),nested=el('div',undefined,'classification-children'),realChildren=tags.some(t=>t.parent_id===node.id&&(!query||visible.has(t.id))),children=realChildren||lenses.length>0,expanded=!!query||expandedMusicTags.has(node.id),toggle=button(children?(expanded?'▾':'▸'):'',()=>{if(expandedMusicTags.has(node.id))expandedMusicTags.delete(node.id);else expandedMusicTags.add(node.id);nested.hidden=!nested.hidden;window.ShirosI18n.text(toggle, nested.hidden?'▸':'▾');toggle.setAttribute('aria-expanded',String(!nested.hidden));},'music-tree-toggle');toggle.disabled=!children;window.ShirosI18n.attribute(toggle, 'aria-label', ui("展开或收起 {0}", taxonomyLabel(node)));if(children)toggle.setAttribute('aria-expanded',String(expanded));
      const label=button('',()=>onSelect(node),'tree-filter'+(selected===node.id?' selected':''));label.append(el('span',taxonomyLabel(node),'classification-node-name'));if(namespace!=='genre')window.ShirosI18n.attribute(label, 'title', nodePath(node));window.ShirosI18n.attribute(label, 'aria-label', taxonomyLabel(node));label.setAttribute('aria-pressed',String(selected===node.id));if(node.derived_only)label.append(el('span','↳','classification-derived'));row.append(toggle,label);host.append(row);if(children){nested.hidden=!expanded;host.append(nested);if(realChildren&&lenses.length)nested.append(el('p',ui('按编制浏览'),'taxonomy-help'));append(node.id,nested,seen);if(lenses.length){nested.append(el('p',ui(node.concept.facet==='period'?'按音乐思潮浏览':'按体裁浏览'),'taxonomy-help'));for(const other of lenses){const id=`lens:${node.id}:${other.id}`,lens=genreLens(id),entry=button(taxonomyLabel(other),()=>onSelect(lens),'tree-filter'+(selected===id?' selected':''));entry.dataset.genreLens=id;entry.setAttribute('aria-pressed',String(selected===id));nested.append(entry);}}}
    }}append(null,target);target.scrollTop=scroll;if(!target.childElementCount)target.append(el('p',query?ui("没有匹配分类"):ui("暂无分类"),'taxonomy-help'));
  }
  function renderTrees() {
    tree($('#music-tag-tree'),'tag',async node=>{browseScope=null;selectedTag=node.id;untagged=false;offset=0;renderTrees();await load();},selectedTag);
    tree($('#music-genre-tree'),'genre',async node=>{browseScope=null;selectedGenre=selectedGenre===node.id?null:node.id;offset=0;renderTrees();await load();},selectedGenre);
    tree($('#music-identity-tree'),'identity',async node=>{browseScope=null;selectedIdentity=selectedIdentity===node.id?null:node.id;offset=0;renderTrees();await load();},selectedIdentity);
    $('#music-untagged').classList.toggle('selected',untagged);
    $('#music-all-tags').classList.toggle('selected',!untagged&&!selectedTag&&!selectedGenre&&!selectedIdentity);
    classificationSelection.replaceChildren();for(const [label,id,clear] of [[ui("分类"),selectedGenre,()=>selectedGenre=null],[ui("身份"),selectedIdentity,()=>selectedIdentity=null],[ui("标签"),selectedTag,()=>selectedTag=null]]){if(!id)continue;const node=tags.find(t=>t.id===id)||genreLens(id);if(!node)continue;const chip=button('',async()=>{browseScope=null;clear();offset=0;renderTrees();await load();},'classification-selection-chip');chip.append(el('span',ui("{0} · {1}", label, taxonomyLabel(node))),el('span','×'));if(node.namespace!=='genre')window.ShirosI18n.attribute(chip, 'title', ui("清除 {0}", nodePath(node)));classificationSelection.append(chip);}
  }
  async function loadTags() { setIdentityCatalogue((await api('relation-context')).identity_catalogue);tags=(await api('taxonomy')).items;renderTrees(); }
  function applyImageFrame(image,frame){
    if(!frame)return;
    image.style.objectFit='cover';image.style.objectPosition=`${frame.x}% ${frame.y}%`;
    image.style.transform=`scale(${frame.zoom})`;image.style.transformOrigin=`${frame.x}% ${frame.y}%`;
    image.style.padding='0';
  }
  async function cover(item,hero=false,isCurrent=()=>true) {
    const box=el('div',undefined,'music-cover'+(hero?' music-hero':''));box.dataset.kind=item.kind;
    if(!item.image_id){if(['person','group','organization'].includes(item.kind))return internalPortrait(item,hero);window.ShirosI18n.text(box, item.title.slice(0,1));return box;}
    try {
      const variant=hero?'hero':'card';const img=el('img');img.alt=item.title;img.decoding='async';img.src=await loadArtwork(item,isCurrent,variant);imageCache.get(`${item.image_id}:${variant}`)?.images.push(new WeakRef(img));applyImageFrame(img,item.image_frame);box.append(img);
      if(['organization','group'].includes(item.kind))img.addEventListener('load',()=>logoContrast(img,box),{once:true});
    }catch(e){window.ShirosI18n.text(box, item.title.slice(0,1));if(e.name!=='AbortError'&&isCurrent())note(e.message);}
    return box;
  }
  function logoContrast(image,box){
    // Only inspect transparent artwork; photographs keep their original presentation.
    try{const canvas=document.createElement('canvas');canvas.width=canvas.height=48;const context=canvas.getContext('2d');context.drawImage(image,0,0,48,48);const pixels=context.getImageData(0,0,48,48).data;let visible=0,light=0,transparent=0;for(let i=0;i<pixels.length;i+=4){if(pixels[i+3]<16){transparent++;continue;}const alpha=pixels[i+3]/255;visible+=alpha;light+=(.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])/255*alpha;}if(transparent>100&&visible){box.dataset.logoTone=light/visible>.55?'light':light/visible<.35?'dark':'color';}else if(box.dataset.kind==='group'){box.dataset.imageStyle='photo';box.style.setProperty('--image-backdrop',`url("${image.src}")`);}}
    catch(error){/* A contrast hint is optional; original artwork remains visible. */}
  }
  function internalPortrait(item,hero=false){
    const box=el('div',undefined,'music-cover'+(hero?' music-hero':''));box.dataset.kind=item.kind;
    const image=el('img');image.src=`/assets/music-avatars/${item.kind}.png`;image.alt='';image.setAttribute('aria-hidden','true');box.append(image);return box;
  }
  function picker(form,namespace,assigned,allowed=()=>true) {
    const section=el('section',undefined,'taxonomy-picker');section.append(el('h3',namespace==='identity'?ui("人物 / 组织身份"):namespace==='tag'?ui("私人标签"):ui("Genre · 音乐分类")));
    const chosen=new Set((assigned||[]).filter(t=>!t.derived).map(t=>t.id));
    const none=el('label',undefined,'taxonomy-none');const clear=el('input');clear.type='checkbox';none.append(clear,el('span',namespace==='identity'?ui("不添加手动身份"):namespace==='tag'?ui("无标签"):ui("不指定 Genre")));section.append(none);
    const choices=el('div',undefined,'classification-tree');section.append(choices);
    function render(){clear.checked=chosen.size===0;choices.replaceChildren();const seen=new Set();
      function append(parent,host){for(const node of tags.filter(t=>t.namespace===namespace&&!t.derived_only&&(t.parent_id||null)===parent&&allowed(t))){
        if(seen.has(node.id))continue;seen.add(node.id);const l=el('label',undefined,'taxonomy-choice'),cb=el('input');cb.type='checkbox';cb.checked=chosen.has(node.id);cb.disabled=node.concept?.kind==='group'||(!allowed(node)&&!cb.checked);cb.hidden=node.concept?.kind==='group';window.ShirosI18n.attribute(cb, 'aria-label', taxonomyLabel(node));l.append(cb,el('span',taxonomyLabel(node)));cb.addEventListener('change',()=>{if(cb.checked)chosen.add(node.id);else chosen.delete(node.id);clear.checked=chosen.size===0;cb.disabled=node.concept?.kind==='group'||(!allowed(node)&&!cb.checked);cb.hidden=node.concept?.kind==='group';});
        if(tags.some(t=>t.parent_id===node.id)){const group=el('details');group.open=true;const head=el('summary');head.append(l);group.append(head);const nest=el('div',undefined,'classification-children');group.append(nest);host.append(group);append(node.id,nest);}else host.append(l);
      }}append(null,choices);if(!choices.childElementCount)choices.append(el('p',ui("暂无私人标签，可在“分类目录”新增。"),'taxonomy-help'));
    }clear.addEventListener('change',()=>{if(clear.checked){chosen.clear();render();}else if(chosen.size===0)clear.checked=true;});render();form.append(section);const selection=()=>[...chosen].filter(id=>{const node=tags.find(tag=>tag.id===id);return node&&!node.derived_only&&node.concept?.kind!=='group'&&allowed(node);});selection.refresh=render;return selection;
  }
  async function manageTaxonomy(){return window.ShirosTagManager.open({displayLabel:taxonomyLabel,sections:[{id:library==='people'?'identity':'tag',name:library==='people'?ui("人物 / 组织身份"):ui("私人标签")},...(library==='people'?[{id:'tag',name:ui("私人标签")}]:[{id:'genre',name:ui("音乐分类")},{id:'identity',name:ui("人物 / 组织身份")}])],list:async()=> (await api('taxonomy')).items.filter(x=>!x.derived_only),save:async({current,section,name,parent_id})=>(await api('taxonomy-save',{id:current?.id||null,revision:current?.revision||null,namespace:section,name,parent_id})).node,remove:node=>api('taxonomy-delete',{id:node.id,revision:node.revision}),changed:async()=>{await loadTags();if(!tags.some(t=>t.id===selectedTag))selectedTag=null;if(!tags.some(t=>t.id===selectedGenre))selectedGenre=null;if(!tags.some(t=>t.id===selectedIdentity))selectedIdentity=null;renderTrees();await load();}});}
  function imageImport(item,onSaved=null){const {d,form}=dialog(ui("导入封面 / 头像"));form.append(el('p',ui("支持 JPG、PNG、WebP，最大 8 MB。保留比例，图片元数据会移除。"),'subheading'));const file=field(form,ui("选择图片"),'file');file.accept='image/jpeg,image/png,image/webp';file.required=true;
    const imageSource=field(form,ui("图片来源网址（可选）"),'url'),imageCredit=field(form,ui("摄影 / 图片署名（可选）"),'text'),imageLicense=field(form,ui("许可 / 使用说明（可选）"),'text');imageSource.maxLength=2000;imageCredit.maxLength=1000;imageLicense.maxLength=500;
    const preview=el('img',undefined,'image-import-preview');preview.alt=ui("待导入图片预览");preview.hidden=true;form.append(preview);let encoded='';
    file.addEventListener('change',guarded(async()=>{const f=file.files[0];encoded='';if(!f)return;if(f.size>8*1024*1024)throw new Error(ui("图片超过 8 MB，请选择较小图片。"));const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(f);});encoded=String(data).split(',')[1];if(preview.src.startsWith('blob:'))URL.revokeObjectURL(preview.src);preview.src=URL.createObjectURL(f);preview.hidden=false;}));
    d.addEventListener('close',()=>{if(preview.src.startsWith('blob:'))URL.revokeObjectURL(preview.src);});submit(d,form,ui("保存图片"),async()=>{if(!encoded)throw new Error(ui("请先选择图片。"));await api('image-upload',{id:item.id,revision:item.revision,image_data:encoded,filename:file.files[0].name,image_source_url:imageSource.value,image_credit:imageCredit.value,image_license:imageLicense.value});if(onSaved)await onSaved();else await after(item.id);});
  }
  async function imageFrame(item,onSaved=null){
    const {d,form}=dialog(ui("调整图片取景"));form.append(el('p',ui("移动取景中心并调整大小，原图保留。"),'subheading'));
    const preview=await cover(item);preview.classList.add('music-image-frame-preview');form.append(preview);
    const image=preview.querySelector('img');if(!image)throw new Error(ui("图片尚未加载。"));
    const settings={x:50,y:50,zoom:1,...item.image_frame};
    const render=()=>applyImageFrame(image,settings);
    for(const [key,label,min,max,step] of [['x',ui("左右位置"),0,100,1],['y',ui("上下位置"),0,100,1],['zoom',ui("放大"),1,4,.05]]){
      const input=field(form,label,'range',settings[key]);input.min=min;input.max=max;input.step=step;
      input.addEventListener('input',()=>{settings[key]=Number(input.value);render();});
    }
    render();submit(d,form,ui("保存取景"),async()=>{await api('image-frame',{id:item.id,revision:item.revision,image_frame:settings});if(onSaved)await onSaved();else await after(item.id);});
  }
  const listHost=$('.music-layout>div'),browseHeading=el('div',undefined,'music-browse-heading'),browsePage=el('section',undefined,'music-release-page');browsePage.hidden=true;const listMessage=el('p','','music-local-message');listMessage.setAttribute('role','status');listMessage.hidden=true;listHost.prepend(browseHeading,listMessage);listHost.append(browsePage);$('#music-message').hidden=true;
  const continuous=true;let morePending=false,suspendedPosition=null;
  listHost.classList.add('music-browser-scroll');
  const more=button(ui("继续显示"),async()=>loadMore(),'music-load-more');more.hidden=true;$('#music-grid').append(more);
  async function loadMore(){if(!continuous||!pageReady||listController||morePending||more.hidden||browseItem?.kind==='release')return;morePending=true;let completed=false;try{await load(true);completed=true;}finally{morePending=false;if(completed)scheduleMoreCheck();}}
  let moreCheckFrame=0;
  function nearGridEnd(){return listHost.scrollHeight-listHost.scrollTop-listHost.clientHeight<220;}
  // One rAF-throttled proximity check drives progressive paging; scroll, resize and the sentinel observer all feed it.
  function scheduleMoreCheck(){if(moreCheckFrame)return;moreCheckFrame=requestAnimationFrame(()=>{moreCheckFrame=0;if(nearGridEnd())guarded(loadMore)({currentTarget:more});});}
  listHost.addEventListener('scroll',scheduleMoreCheck,{passive:true});window.addEventListener('resize',scheduleMoreCheck,{passive:true});
  const moreObserver=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))scheduleMoreCheck();},{root:listHost,rootMargin:'240px'});moreObserver.observe(more);
  const filterIds=['music-sort','music-search','music-kind','music-status','music-person-filter','music-date-from','music-date-to','music-rating-min','music-rating-max','music-rated-only','music-unrated'];
  function pageCache(){if(!pageReady)return null;return {at:Date.now(),grid:[...$('#music-grid').children].filter(node=>node!==more),gridClass:$('#music-grid').className,gridHidden:$('#music-grid').hidden,header:[...profileHeader.children],headerHidden:profileHeader.hidden,release:[...browsePage.children],releaseHidden:browsePage.hidden,total,items:displayItems,moreHidden:more.hidden,moreText:more.textContent,pageText:$('#music-page').textContent,prevDisabled:$('#music-prev').disabled,nextDisabled:$('#music-next').disabled,paginationHidden:$('.music-pagination').hidden,sections:profileSections,profileKey:profileCacheKey,continuous};}
  function snapshot(withCache = true){return {id:browseItem?.id||null,item:browseItem,offset,view,library,cache:withCache ? pageCache() : null,loaded:continuous?displayItems.length:0,scroll:listHost.scrollTop,filters:filterIds.map(id=>{const x=$('#'+id);return [id,x.type==='checkbox'?x.checked:x.value];}),selectedTag,selectedGenre,selectedIdentity,profileTab,untagged,browseScope:browseScope?{...browseScope}:null};}
  function freshCache(state){return state?.cache&&Date.now()-state.cache.at<90000&&state.cache.continuous===continuous;}
  function restoreFilters(state){browseScope=state.browseScope?{...state.browseScope}:null;offset=state.offset;view=state.view;selectedTag=state.selectedTag;selectedGenre=state.selectedGenre;selectedIdentity=state.selectedIdentity;profileTab=state.profileTab;untagged=state.untagged;for(const [id,value] of state.filters){const x=$('#'+id);if(x.type==='checkbox')x.checked=value;else x.value=value;if(id==='music-date-from'||id==='music-date-to')x.dispatchEvent(new Event('input'));}searchController.cancel();renderTrees();drawRatingRange();updateCollections();}
  function restorePage(state){cancelListLoad();const cached=state.cache;profileHeader.removeAttribute('aria-busy');sequence++;browseItem=state.item;restoreFilters(state);$('#music-grid').replaceChildren(...cached.grid,more);renderedIds.clear();for(const node of cached.grid){const id=gridRowId(node);if(id)renderedIds.add(id);}$('#music-grid').className=cached.gridClass;$('#music-grid').classList.toggle('music-list-mode',listMode);$('#music-grid').hidden=cached.gridHidden;profileHeader.replaceChildren(...cached.header);profileHeader.hidden=cached.headerHidden;browsePage.replaceChildren(...cached.release);browsePage.hidden=cached.releaseHidden;total=cached.total;displayItems=cached.items;profileSections=cached.sections;profileCacheKey=cached.profileKey;more.hidden=cached.moreHidden;window.ShirosI18n.text(more, ui("已显示 {0} / {1} · 继续显示",cached.items.length,cached.total));window.ShirosI18n.text($('#music-page'), cached.pageText);$('#music-prev').disabled=cached.prevDisabled;$('#music-next').disabled=cached.nextDisabled;$('.music-pagination').hidden=cached.paginationHidden;renderBrowseHeading();updateContext();pageReady=true;listHost.scrollTop=state.scroll;for(const row of cached.items){const card=$('#music-grid').querySelector(`[data-music-id="${row.id}"]`),artwork=card?.querySelector('.music-cover');if(artwork&&row.image_id&&!artwork.querySelector('img'))watchArtwork(artwork,row);}}
  const releaseSort=()=>sortSelect.value==='rating_desc'?'newest':sortSelect.value;
  function destinationKey(id){return [id,releaseSort(),view,$('#music-status').value].join(':');}
  function prepareReleaseList(item){if(item.kind!=='recording')return null;const key=destinationKey(item.id),cached=destinationPages.get(key);if(cached&&Date.now()-cached.at<60000)return cached.promise;const promise=api('list',{kind:'release',recording_id:item.id,sort:releaseSort(),view,status:$('#music-status').value||null,limit:24,offset:0,cross_library:false});destinationPages.set(key,{at:Date.now(),promise});promise.catch(()=>destinationPages.delete(key));if(destinationPages.size>12)destinationPages.delete(destinationPages.keys().next().value);return promise;}
  function prepareRecording(item){
    const cached=recordingRequests.get(item.id);if(cached&&Date.now()-cached.at<60000)return cached.promise;
    const promise=item.relations?Promise.resolve({item}):api('detail',{id:item.id});recordingRequests.set(item.id,{at:Date.now(),promise});
    promise.catch(()=>recordingRequests.delete(item.id));if(recordingRequests.size>12)recordingRequests.delete(recordingRequests.keys().next().value);return promise;
  }
  function prepareRecordingWorkCount(item){
    const key='recording-work-count:'+item.id+':'+item.revision,cached=destinationPages.get(key);
    if(cached&&Date.now()-cached.at<60000)return cached.promise;
    const promise=api('list',{kind:'work',recording_works_id:item.id,root_works:false,view:'all',limit:1},undefined,true);
    destinationPages.set(key,{at:Date.now(),promise});promise.catch(()=>destinationPages.delete(key));
    if(destinationPages.size>12)destinationPages.delete(destinationPages.keys().next().value);return promise;
  }
  function prepareDocument(item){
    const key=item.id+':'+item.revision,cached=documentRequests.get(key);if(cached&&Date.now()-cached.at<60000)return cached.promise;
    const promise=item.relations?Promise.resolve({item}):api('detail',{id:item.id},undefined,true);documentRequests.set(key,{at:Date.now(),promise});promise.catch(()=>documentRequests.delete(key));if(documentRequests.size>12)documentRequests.delete(documentRequests.keys().next().value);return promise;
  }
  function showDocumentLoading(item){
    sequence++;pageReady=false;const hero=el('header',undefined,'music-release-hero'),art=el('div',item.title.slice(0,1),'music-cover'),copy=el('div',undefined,'music-release-copy');
    const existing=$('#music-grid').querySelector(`[data-music-id="${item.id}"] .music-cover`);if(existing)hero.append(existing.cloneNode(true));else{hero.append(art);cover(item,true).then(loaded=>{if(art.parentElement)art.replaceWith(loaded);});}
    copy.append(el('h2',item.title));hero.append(copy);profileHeader.replaceChildren(hero);profileHeader.hidden=false;profileHeader.setAttribute('aria-busy','true');browsePage.hidden=true;$('#music-grid').hidden=true;$('.music-pagination').hidden=true;window.ShirosMotion.enter(hero);
  }
  function showRecordingLoading(item){sequence++;pageReady=false;renderRecordingGroup(item);profileHeader.setAttribute('aria-busy','true');for(const control of profileHeader.querySelectorAll('button'))control.disabled=true;browsePage.hidden=true;$('#music-grid').hidden=true;$('.music-pagination').hidden=true;}
  function prepareProfile(item){const key=item.id,cached=profileRequests.get(key);if(cached&&Date.now()-cached.at<60000)return cached;const pending={at:Date.now(),detail:item.relations?Promise.resolve({item}):api('detail',{id:item.id}),sections:api('profile-sections',{id:item.id,root_works:true,root_recordings:true})};profileRequests.set(key,pending);pending.detail.then(data=>cover(data.item).catch(()=>{})).catch(()=>profileRequests.delete(key));pending.sections.catch(()=>profileRequests.delete(key));if(profileRequests.size>12)profileRequests.delete(profileRequests.keys().next().value);return pending;}
  function showProfileLoading(item){sequence++;pageReady=false;const hero=el('header',undefined,'music-profile-hero music-profile-loading'),copy=el('div',undefined,'music-profile-copy'),identity=el('div',undefined,'music-profile-identity');identity.append(el('h2',item.title));const card=$('#music-grid').querySelector(`[data-music-id="${item.id}"]`),existing=card?.querySelector('.music-cover');if(existing){const portrait=existing.cloneNode(true);portrait.classList.add('music-profile-portrait');copy.append(portrait);}copy.append(identity);hero.append(copy);profileHeader.replaceChildren(hero);profileHeader.hidden=false;profileHeader.setAttribute('aria-busy','true');browsePage.hidden=true;$('#music-grid').hidden=true;$('.music-pagination').hidden=true;listHost.classList.add('music-profile-view');}
  function resetBrowse(){cancelListLoad();searchController.cancel();profileHeader.removeAttribute('aria-busy');profileCacheKey=null;window.ShirosFeedback.clear($('.music-layout'));browseSequence++;browseStack.length=0;browseItem=null;browseScope=null;profileTab=null;profileSections=[];profileHeader.replaceChildren();browseHeading.hidden=true;browsePage.hidden=true;}
  let headingControls=null,headingActionKey=null;
  function renderBrowseHeading(item=browseItem){
    browseHeading.hidden=!item;if(!item)return;
    if(!headingControls){const back=button(ui("← 返回"),goBack),title=el('div','','music-browse-title'),actions=el('div',undefined,'music-browse-actions');headingControls={back,title,actions};browseHeading.append(back,title,actions);}
    const names={work:ui("作品页"),recording:ui("录音页"),release:ui("发行曲目"),person:ui("人物主页"),group:ui("团体主页"),organization:ui("机构主页")};
    headingControls.back.hidden=false;
    window.ShirosI18n.text(headingControls.title,ui("{0}{1}",['person','group','organization'].includes(item.kind)?ui("人物 / 组织 · "):item.title+' · ',names[item.kind]));
    const key=item.kind+':'+!!item.parent_recording_count;
    if(key!==headingActionKey){const actions=headingControls.actions;actions.replaceChildren();headingActionKey=key;
    }
    for(const b of browseHeading.querySelectorAll('button'))b.disabled=item!==browseItem;
  }
  async function navigate(id,summary=null){searchController.cancel();profileCacheKey=null;const previous=snapshot(),seq=++browseSequence;cancelListLoad();let item;if(summary){renderBrowseHeading(summary);$('#music-rating-filter').hidden=true;}try{if(summary&&['person','group','organization'].includes(summary.kind)){const prepared=prepareProfile(summary);showProfileLoading(summary);item=(await prepared.detail).item;}else if(summary?.kind==='recording'){prepareReleaseList(summary)?.catch(()=>{});showRecordingLoading(summary);item=(await prepareRecording(summary)).item;}else if(summary&&['release','work'].includes(summary.kind)){showDocumentLoading(summary);item=(await prepareDocument(summary)).item;}else item=summary?.relations?summary:(await api('detail',{id})).item;}catch(error){if(seq===browseSequence){profileHeader.removeAttribute('aria-busy');if(freshCache(previous))restorePage(previous);else{profileHeader.hidden=true;$('#music-grid').hidden=false;renderBrowseHeading();}}throw error;}if(seq!==browseSequence)return;if(item.kind==='track')return open(id);window.ShirosFeedback.clear(listHost);browseStack.push(previous);for(const state of browseStack.slice(0,-8))state.cache=null;browseScope=nextScope(previous,item);browseItem=item;profileTab=null;profileSections=[];offset=0;$('#music-search').value='';selectedTag=selectedGenre=selectedIdentity=null;untagged=false;$('#music-person-filter').value='';for(const id of ['music-date-from','music-date-to']){$('#'+id).value='';$('#'+id).dispatchEvent(new Event('input'));}$('#music-rated-only').checked=$('#music-unrated').checked=false;drawRatingRange();renderTrees();closeDetail();renderBrowseHeading();await load();listHost.scrollTop=0;}
  function nextScope(previous,item){
    const source=previous.item,scope=previous.browseScope;
    if(source?.kind==='work'&&item.kind==='recording')return {workId:source.id,title:source.title};
    if(source?.kind==='recording'&&item.kind==='release'&&scope?.workId)return {...scope,recordingId:source.id};
    if(source?.kind==='recording'&&item.kind==='work'&&previous.profileTab==='work')return {recordingId:source.id,title:source.title};
    if(source?.kind==='work'&&item.kind==='work'&&scope?.recordingId)return {...scope};
    if(source?.kind==='recording'&&item.kind==='recording'&&scope?.workId)return {...scope};
    return null;
  }
  function scopeControl(visible,total,title){
    const range=el('div',undefined,'music-browse-range');range.setAttribute('role','status');
    const label=el('span',ui('当前范围'),'music-range-label'),name=el('span',title,'music-range-title'),count=el('span',`${visible} / ${total}`,'music-range-count');window.ShirosI18n.attribute(name,'title',title);range.append(label,name,count,button(ui('显示全部'),async()=>{browseScope=null;offset=0;await load();},'music-show-all'));
    return range;
  }
  async function restorePosition(previous,seq=browseSequence){morePending=true;try{await load();while(continuous&&seq===browseSequence&&!more.hidden&&displayItems.length<(previous.loaded||0))await load(true);await new Promise(resolve=>requestAnimationFrame(resolve));if(seq===browseSequence)listHost.scrollTop=previous.scroll;}finally{morePending=false;}}
  async function goBack(){cancelListLoad();profileCacheKey=null;window.ShirosFeedback.clear(listHost);searchController.cancel();const previous=browseStack.pop();if(!previous)return;const seq=++browseSequence;closeDetail();if(freshCache(previous)){restorePage(previous);return;}const item=previous.id?(await api('detail',{id:previous.id})).item:null;if(seq!==browseSequence)return;browseItem=item;restoreFilters(previous);await restorePosition(previous,seq);}
  async function browseResults(item,payload,signal){
    if(item.kind==='release')return {items:[],total:0};
    if(['person','group','organization'].includes(item.kind))return api('list',{...payload,profile_id:item.id,profile_section:profileTab||'work',root_recordings:profileTab==='recording',cross_library:false},signal);
    if(item.kind==='recording'&&profileTab==='recordings')return api('list',{...payload,kind:'recording',kinds:[],root_recordings:false,parent_recording_id:item.id,sort:'recording_order'},signal);
    if(item.kind==='recording'&&profileTab==='work')return api('list',{...payload,kind:'work',kinds:[],root_works:false,recording_works_id:item.id},signal);
    if(item.kind==='work'&&profileTab==='children')return api('list',{...payload,kind:'work',kinds:[],root_works:false,parent_work_id:item.id,scope_recording_id:browseScope?.recordingId||null,work_id:null,sort:['collection','folder','album'].includes(item.work_form)?'work_order':payload.sort},signal);
    if(item.kind==='recording'&&!payload.query&&!payload.offset&&!payload.person_id&&!payload.tag_id&&!payload.genre_id&&!payload.genre_all_ids?.length&&!payload.date_from&&!payload.date_to&&payload.rating_min===null&&!payload.unrated)return prepareReleaseList(item);
    return api('list',{...payload,cross_library:false,kinds:[],kind:item.kind==='work'?'recording':'release',work_id:item.kind==='work'?item.id:null,recording_id:item.kind==='recording'?item.id:null},signal);
  }
  const profileHeader=el('section',undefined,'music-profile-page');listHost.insertBefore(profileHeader,browseHeading.nextSibling);
  const identityDetails=el('details');identityDetails.open=true;identityDetails.append(el('summary',ui("人物 / 组织身份")),el('div',undefined,'classification-tree'));identityDetails.lastChild.id='music-identity-tree';$('#music-genre-tree').closest('details').before(identityDetails);
  
  const classificationSearch=el('input');classificationSearch.type='hidden';
  const classificationSelection=el('div',undefined,'classification-selection');$('.classification-heading').after(classificationSelection);
  const manageButton=$('#music-taxonomy-manage');manageButton.replaceChildren(el('span','⚙'),el('span',ui("管理")));window.ShirosI18n.attribute(manageButton, 'aria-label', ui("管理分类目录"));
  const sortSelect=el('select');sortSelect.id='music-sort';window.ShirosI18n.attribute(sortSelect, 'aria-label', ui("排序方式"));options(sortSelect,{newest:ui("最近添加"),updated:ui("最近修改"),title_asc:ui("名称 A → Z"),title_desc:ui("名称 Z → A"),date_desc:ui("日期 新 → 旧"),date_asc:ui("日期 旧 → 新"),rating_desc:ui("评分 高 → 低")});$('#music-classifications-toggle').before(sortSelect);try{const saved=localStorage.getItem('shiros-music-sort');if([...sortSelect.options].some(x=>x.value===saved))sortSelect.value=saved;}catch(e){}
  sortSelect.addEventListener('change',guarded(async()=>{browseScope=null;try{localStorage.setItem('shiros-music-sort',sortSelect.value);}catch(e){}offset=0;await load();}));
  const allPeople=el('option',ui("全部人物 / 组织"));allPeople.value='people';$('#music-kind').append(allPeople);
  const cycleControls=[];
  function cycleControl(select,labels,id){const control=button('',()=>{const choices=[...select.options].filter(option=>!option.disabled&&!option.hidden),index=choices.findIndex(option=>option.value===select.value);select.value=choices[(index+1)%choices.length].value;syncToolbar();select.dispatchEvent(new Event('change'));},'secondary-button music-cycle-control');control.id=id;select.after(control);cycleControls.push({select,labels,control});select.addEventListener('change',syncToolbar);return control;}
  cycleControl($('#music-kind'),{recording:ui("录音"),release:ui("发行"),work:ui("作品"),people:ui("全部人物 / 组织"),person:ui("音乐家"),group:ui("乐团 / 乐队"),organization:ui("厂牌 / 机构")},'music-kind-cycle');
  const sortTrigger=button('',()=>showSortMenu(sortTrigger.matches(':focus-visible')),'secondary-button music-sort-trigger');
  sortTrigger.id='music-sort-open';sortTrigger.setAttribute('aria-haspopup','menu');sortTrigger.setAttribute('aria-expanded','false');
  sortTrigger.addEventListener('keydown', event => {
    if (!['ArrowUp','ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    if (!sortMenu) showSortMenu(true);
    else sortMenu.querySelector('[aria-checked=true]')?.focus();
  });
  sortTrigger.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h11M4 18h6"/></svg>';
  window.ShirosI18n.attribute(sortTrigger,'aria-label',ui("排序方式"));sortSelect.after(sortTrigger);
  let sortMenu=null;
  function syncSort(){
    const kind=currentKind(),rated=kind==='recording'&&!(browseItem?.kind==='recording'&&profileTab==='recordings');
    for(const option of sortSelect.options){option.disabled=option.hidden=option.value==='rating_desc'&&!rated;}
    if(sortSelect.selectedOptions[0]?.disabled)sortSelect.value='newest';
    sortTrigger.hidden=browseItem?.kind==='release';
    window.ShirosI18n.attribute(sortTrigger,'title',ui("排序方式")+' · '+sortSelect.selectedOptions[0].textContent);
    if(sortMenu)sortMenu.hidePopover();
  }
  function showSortMenu(keyboard=false){
    if(sortMenu){sortMenu.hidePopover();return;}
    syncSort();const menu=el('div',undefined,'music-sort-popover');menu.id='music-sort-menu';menu.setAttribute('popover','auto');menu.setAttribute('role','menu');
    window.ShirosI18n.attribute(menu,'aria-label',ui("排序方式"));menu.append(el('h3',ui("排序方式")));
    for(const option of sortSelect.options){if(option.disabled||option.hidden)continue;
      const entry=button('',()=>{sortSelect.value=option.value;menu.hidePopover();sortTrigger.focus({preventScroll:true});sortSelect.dispatchEvent(new Event('change'));},'music-sort-choice');
      entry.dataset.sort=option.value;entry.setAttribute('role','menuitemradio');entry.setAttribute('aria-checked',String(sortSelect.value===option.value));
      entry.append(el('span',option.textContent),el('span',sortSelect.value===option.value?'✓':''));menu.append(entry);
    }
    document.body.append(menu);sortMenu=menu;sortTrigger.setAttribute('aria-expanded','true');sortTrigger.setAttribute('aria-controls',menu.id);
    const place = () => {
      if (!menu.matches(':popover-open')) return;
      const box=sortTrigger.getBoundingClientRect();
      if (!box.width || box.bottom<0 || box.top>innerHeight) {menu.hidePopover();return;}
      const roomBelow=innerHeight-box.bottom-18, roomAbove=box.top-18;
      const flip=roomBelow<menu.scrollHeight+2 && roomAbove>roomBelow;
      menu.style.maxHeight=Math.max(64,flip?roomAbove:roomBelow)+'px';
      menu.style.left=Math.max(10, Math.min(box.right-menu.offsetWidth,innerWidth-menu.offsetWidth-10))+'px';
      menu.style.top=Math.max(10,flip?box.top-menu.offsetHeight-8:box.bottom+8)+'px';
    };
    // Keep the top-layer menu anchored when the sidebar collapses or the
    // toolbar wraps at phone widths. Never leave listeners on an old menu.
    const resize = new ResizeObserver(place);
    resize.observe($('.music-toolbar'));
    window.addEventListener('resize',place);
    window.addEventListener('scroll',place,true);
    menu.addEventListener('toggle',event=>{
      if(event.newState!=='closed')return;
      resize.disconnect();
      window.removeEventListener('resize',place);
      window.removeEventListener('scroll',place,true);
      if(sortMenu===menu){
        sortMenu=null;
        sortTrigger.setAttribute('aria-expanded','false');
        sortTrigger.removeAttribute('aria-controls');
      }
      menu.remove();
    });
    menu.addEventListener('keydown',event=>{
      if(event.key==='Escape'){
        event.preventDefault();
        event.stopPropagation();
        menu.hidePopover();
        sortTrigger.focus({preventScroll:true});
      }
    });
    menu.addEventListener('keydown',event=>{const choices=[...menu.querySelectorAll('button')],index=choices.indexOf(document.activeElement);if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();choices[event.key==='Home'?0:event.key==='End'?choices.length-1:(index+(event.key==='ArrowDown'?1:choices.length-1))%choices.length].focus();}});
    menu.showPopover({source:sortTrigger});place();
    if(keyboard)menu.querySelector('[aria-checked=true]')?.focus();
  }
  const classificationsToggle=$('#music-classifications-toggle'),classifications=$('#music-classifications');
  $('.music-toolbar').prepend(classificationsToggle);
  classificationsToggle.replaceChildren();
  classificationsToggle.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16M5.5 8h1M5.5 12h1M5.5 16h1"/></svg>';
  const directoryLabel=el('span',ui('分类目录'),'music-directory-label');
  classificationsToggle.append(directoryLabel);
  // The desktop sidebar stays open at tablet widths. Avoid a second sidebar
  // consuming the remaining space. An explicit choice still takes priority.
  const compactDirectory=matchMedia('(max-width: 980px)');
  let directoryPreference=null;
  try{directoryPreference=localStorage.getItem('shiros-music-classifications');}catch(e){}
  let directoryTimer=null;
  function showClassifications(show,animate=true){
    clearTimeout(directoryTimer);
    const body=$('.music-library-body'),motion=animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(!show&&classifications.contains(document.activeElement))classificationsToggle.focus();
    const wasHidden=classifications.hidden;classifications.hidden=false;classifications.inert=!show;
    body.classList.toggle('music-directory-animating',motion);
    if(show&&wasHidden){body.classList.add('music-classifications-collapsed');void body.offsetWidth;}
    body.classList.toggle('music-classifications-collapsed',!show);
    classificationsToggle.setAttribute('aria-expanded',String(show));
    window.ShirosI18n.attribute(classificationsToggle,'aria-label',ui(show?'收起分类目录':'展开分类目录'));
    window.ShirosI18n.attribute(classificationsToggle,'title',ui(show?'收起分类目录':'展开分类目录'));
    const finish=()=>{classifications.hidden=!show;body.classList.remove('music-directory-animating');};
    if(motion)directoryTimer=setTimeout(finish,280);else finish();
  }
  classificationsToggle.addEventListener('click',()=>{
    const show=classificationsToggle.getAttribute('aria-expanded')!=='true';
    directoryPreference=show?'open':'closed';
    try{localStorage.setItem('shiros-music-classifications',directoryPreference);}catch(e){}
    showClassifications(show);
  });
  function applyDirectoryPreference(){
    showClassifications(directoryPreference==='open'||(directoryPreference!=='closed'&&!compactDirectory.matches),false);
  }
  applyDirectoryPreference();
  compactDirectory.addEventListener('change',applyDirectoryPreference);
  function syncLibraryTabs() {
    for (const tab of $('#music-tabs').children) {
      const selected = tab.dataset.library === library;
      tab.classList.toggle('active', selected);
      tab.setAttribute('aria-pressed', String(selected));
    }
  }
  $('#music-tabs').setAttribute('role', 'group');
  $('#music-tabs').addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const tabs = [...event.currentTarget.querySelectorAll('button[data-library]:enabled:not([hidden])')];
    const i = tabs.indexOf(event.target);
    if (i < 0) return;
    const target = {ArrowLeft:(i+tabs.length-1)%tabs.length, ArrowRight:(i+1)%tabs.length,
                    Home:0, End:tabs.length-1}[event.key];
    if (!Number.isInteger(target)) return;
    event.preventDefault();
    tabs[target].focus();
  });
  function syncToolbar(){syncCollectionOverview();for(const {select,labels,control} of cycleControls){window.ShirosI18n.text(control,labels[select.value]);control.disabled=select.disabled;control.hidden=select.id==='music-kind'&&(!!browseItem||library!=='people');window.ShirosI18n.attribute(control,'aria-label',ui('{0} · {1}',select.getAttribute('aria-label'),labels[select.value]));}}
  function syncCollectionOverview(){
    let back=$('#music-collection-overview');
    if(!back){back=button(ui('全部领域 →'),()=>{if(library==='release'&&['featured','frequent'].includes(view))document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'art',target:{shelf:view}}}));},'art-link art-collection-overview');back.id='music-collection-overview';$('.music-page-bar .heading-actions').prepend(back);}
    back.hidden=library!=='release'||!['featured','frequent'].includes(view)||!$('#music-listening-panel').hidden;
  }
  document.addEventListener('shiros-locale-changed',()=>{syncToolbar();syncSort();});
  function currentKind(){return browseItem?(profileTab==='children'?'work':profileTab==='recordings'?'recording':profileTab==='members'?'person':profileTab||(browseItem.kind==='work'?'recording':browseItem.kind==='recording'?'release':browseItem.kind)):$('#music-kind').value==='people'?'person':$('#music-kind').value;}
  async function jumpToBrowseDepth(targetDepth) {
    while (browseStack.length > targetDepth) {
      await goBack();
    }
  }
  function syncMusicBreadcrumbs() {
    if ($('#music-view')?.classList.contains('hidden')) return;
    const listeningOpen = !$('#music-listening-panel')?.hidden;
    if (!selectedId) recordRecordingPosition(listeningOpen ? null : browseItem, false);
    const openMusic = target => window.ShirosNavigation.showView('music', target);
    const position = snapshot(false);
    const stack = browseStack.map(entry => ({...entry, cache:null}));
    if (listeningOpen) {
      window.ShirosArtNavigation.set([
        {label:'音乐', onClick:()=>openMusic({library:'recording'})},
        {label:'聆听史'},
      ], {key:'view:music:listening', restore:()=>openMusic({listening:true, position, stack})});
      return;
    }
    const libLabels = {release:'发行', work:'作品', people:'人物 / 组织'};
    const statusLabels = {wishlist:'想听', listening:'在听', listened:'听过'};
    const status = library === 'release' ? $('#music-status').value : '';
    const collection = view === 'all' ? undefined : view;
    const trail = [{label:'音乐', onClick:()=>openMusic({library:'recording'})}];
    if (libLabels[library]) trail.push({
      label:libLabels[library], onClick:()=>openMusic({library:position.library}),
    });
    if (collection) trail.push({
      label:collection === 'featured' ? '珍藏' : '常驻',
      onClick:()=>openMusic({collection}),
    });
    if (statusLabels[status]) trail.push({
      label:statusLabels[status],
      onClick:()=>openMusic({library:'release', status, collection}),
    });
    stack.forEach((entry, index) => {
      if (entry.item?.title) trail.push({
        label:entry.item.title, raw:true, onClick:()=>jumpToBrowseDepth(index),
      });
    });
    if (browseItem?.title) trail.push({label:browseItem.title, raw:true});
    window.ShirosArtNavigation.set(trail, {
      key:JSON.stringify(['music', library, view, status, ...stack.map(entry=>entry.id).filter(Boolean), position.id]),
      restore:()=>openMusic({position, stack}),
    });
  }

  function recordRecordingPosition(item, panel) {
    if ($('#music-view').classList.contains('hidden')) return;
    window.ShirosResume?.record(item?.kind === 'recording' ? {
      kind:'recording', id:item.id, panel, section:item.id === browseItem?.id ? profileTab : null,
    } : null, panel ? $('#music-detail') : listHost);
  }

  function returnToMusicLibrary() {
    $('#music-listening-panel').hidden = true;
    $('.music-library-body').hidden = false;
    $('.music-toolbar').hidden = false;
    updateContext();
    if (!pageReady) return load().catch(error => note(error.message));
  }
  const compactSearch = matchMedia('(max-width: 650px)');
  compactSearch.addEventListener('change', () => {
    if (document.querySelector('#music-search')?.getClientRects().length) updateContext(false);
  });
  function updateContext(recordBreadcrumb=true){syncToolbar();syncSort();syncListeningTabs();if(recordBreadcrumb)syncMusicBreadcrumbs();listHost.classList.toggle('music-profile-view',['person','group','organization'].includes(browseItem?.kind));const kind=currentKind(),people=['person','group','organization'].includes(kind);window.ShirosI18n.text($('#music-date-heading'),ui(kind==='recording'?'录制月份':'发行月份'));identityDetails.hidden=!people;$('#music-genre-tree').closest('details').hidden=people||library==='people';$('#music-rating-filter').hidden=!!browseItem||kind!=='recording';searchController.sync();$('.music-month-range').hidden=people||kind==='work';$('.music-month-range').closest('details').dataset.filterEmpty=String(people||kind==='work');$('#music-kind').disabled=!!browseItem||view!=='all';$('#music-kind').hidden=!!browseItem||library!=='people';window.ShirosI18n.attribute($('#music-search'), 'placeholder', compactSearch.matches ? ui('搜索音乐库') : browseItem?ui("搜索当前{0}…",profileTab==='children'?ui("子作品"):kinds[kind]):library==='people'?ui("搜索人物／组织、别名或关联名称…"):library==='work'?ui("搜索作品、子作品、作者或 Genre…"):ui("搜索{0}、关联作品、录音或人物…",kinds[kind]));}
  function renderRecordingGroup(item){
    const grouped=!!item.child_recording_count;profileTab ||= 'release';
    const content=el('div'),hero=el('header',undefined,'music-release-hero music-recording-hero');
    const art=el('div',item.title.slice(0,1),'music-cover');art.dataset.kind='recording';hero.append(art);
    cover(item,true).then(loaded=>{if(art.parentElement){art.replaceWith(loaded);backdrop(hero,loaded);}});
    const copy=el('div',undefined,'music-release-copy music-recording-heading');copy.append(el('h2',item.title));
    const credits=releaseCredits(item);if(credits.childElementCount)copy.append(credits);
    const facts=[item.recorded_on,item.location].filter(Boolean);if(facts.length)copy.append(el('p',window.ShirosI18n.join(facts),'subheading'));
    if(canReview(item))copy.append(ratingDisplay(item.rating,item.rating_scale||7));
    const actions=el('div',undefined,'music-actions');actions.append(activityButton(item),detailLink(()=>open(item.id)));
    copy.append(actions);hero.append(copy);content.append(hero);
    const nav=el('nav',undefined,'music-profile-tabs music-recording-tabs');window.ShirosI18n.attribute(nav, 'aria-label', ui("录音栏目"));
    for(const [key,label] of [...(grouped?[['recordings',ui("子录音")]]:[]),['release',ui("发行")],['work',ui("作品")]]){const b=button(label,async()=>{if(key==='work')browseScope=null;profileTab=key;offset=0;$('#music-search').value='';await load();});window.ShirosI18n.attribute(b,'aria-label',label);b.dataset.recordingSection=key;b.classList.toggle('active',profileTab===key);b.setAttribute('aria-current',profileTab===key?'page':'false');if(key==='recordings')b.append(el('small',String(item.child_recording_count)));else if(key==='release'&&item.releases)b.append(el('small',String(item.releases.length)));else if(key==='work'){const count=el('small');b.append(count);const fill=()=>prepareRecordingWorkCount(item).then(result=>{count.textContent=String(result.total);}).catch(()=>{count.textContent='—';});if(window.requestIdleCallback)requestIdleCallback(fill,{timeout:800});else fill();}nav.append(b);}content.append(nav);profileHeader.replaceChildren(content);profileHeader.hidden=false;profileHeader.removeAttribute('aria-busy');
  }
  async function renderProfile(item,seq){
    const key=item.id+':'+item.revision;if(profileCacheKey===key&&!profileHeader.hidden){for(const b of profileHeader.querySelectorAll('[data-profile-section]')){const active=b.dataset.profileSection===profileTab;b.classList.toggle('active',active);b.setAttribute('aria-current',active?'page':'false');}return true;}
    const pending=profileRequests.get(item.id),result=await (pending&&Date.now()-pending.at<60000?pending.sections:api('profile-sections',{id:item.id,root_works:true,root_recordings:true}));if(seq!==sequence)return false;profileSections=result.items;
    const tabs=profileSections.map(x=>x.section),order=['work','recording','release','members'];if(!tabs.includes(profileTab))profileTab=order.find(key=>tabs.includes(key))||null;
    const content=el('div'),hero=el('header',undefined,'music-profile-hero');
    const names=new Set((item.identities||[]).map(label=>label.name));
    const {preset,tone}=window.ShirosMusicBanners.resolve(item);
    const art=el('img',undefined,'music-profile-banner');art.src=`/assets/music-banners/quiet-${preset}.png`;
    hero.dataset.tone=tone;art.alt='';art.setAttribute('aria-hidden','true');hero.dataset.preset=preset;hero.append(art);
    const copy=el('div',undefined,'music-profile-copy'),portrait=el('div',undefined,'music-cover music-profile-portrait');copy.append(portrait);cover(item).then(loaded=>{if(portrait.parentElement){loaded.classList.add('music-profile-portrait');portrait.replaceWith(loaded);}});
    const identity=el('div',undefined,'music-profile-identity');identity.append(el('h2',item.title));
    const badges=el('div',undefined,'music-profile-roles');window.ShirosI18n.attribute(badges, 'aria-label', ui("身份"));
    for(const label of item.identities||[]){if(['音乐家','团体','机构'].includes(label.name)||label.name==='演奏家'&&[...names].some(name=>partRoles[name]==='performer'))continue;badges.append(identityBadge(label));}if(badges.childElementCount)identity.append(badges);
    const facts=[item.country,item.born_on?ui("{0} 年生", item.born_on.slice(0,4)):null,item.founded_on?ui("成立于 {0}", item.founded_on):null].filter(Boolean);
    const aliases=[...new Set(item.aliases||[])].filter(name=>name.normalize('NFKC').toLocaleLowerCase()!==item.title.normalize('NFKC').toLocaleLowerCase());if(aliases.length)identity.append(el('p',aliases.join(' / '),'music-profile-alternative-names'));
    copy.append(identity);hero.append(copy);content.append(hero);
    const summary=el('div',undefined,'music-profile-summary'),summaryText=el('div',undefined,'music-profile-summary-text');
    if(facts.length)summaryText.append(el('p',window.ShirosI18n.join(facts),'music-profile-meta'));
    if(item.description){const display=item.description.replace(/^公开目录身份说明\s*[：:]\s*/u,'').trim();if(display){const intro=el('p',display,'music-profile-intro');window.ShirosI18n.attribute(intro, 'title', display);summaryText.append(intro);}}
    const more=button(ui("查看资料"),()=>open(item.id),'music-profile-more');window.ShirosI18n.attribute(more, 'aria-label', ui("查看资料"));more.setAttribute('aria-controls','music-detail');summary.append(summaryText,more);content.append(summary);
    const nav=el('nav',undefined,'music-profile-tabs');window.ShirosI18n.attribute(nav, 'aria-label', ui("人物组织栏目"));for(const key of order){const row=profileSections.find(x=>x.section===key);if(!row)continue;const b=button('',async()=>{profileTab=key;offset=0;selectedTag=selectedGenre=selectedIdentity=null;untagged=false;$('#music-search').value='';$('#music-rated-only').checked=$('#music-unrated').checked=false;renderTrees();closeDetail();await load();});b.dataset.profileSection=key;b.append(el('span',({work:ui("作品"),recording:ui("录音"),release:ui("发行"),members:ui("成员")})[key]),el('small',String(row.total)));b.classList.toggle('active',key===profileTab);b.setAttribute('aria-current',key===profileTab?'page':'false');nav.append(b);}content.append(nav);if(!profileTab)content.append(el('p',ui("尚未关联作品、录音、发行或成员。"),'music-empty'));profileHeader.replaceChildren(content);profileHeader.hidden=false;profileHeader.removeAttribute('aria-busy');profileCacheKey=key;return true;
  }
  async function renderWork(item,seq){
    const hasChildren=!!item.child_works?.length;let scopedChildren=null;if(hasChildren&&browseScope?.recordingId){scopedChildren=await api('list',{kind:'work',parent_work_id:item.id,scope_recording_id:browseScope.recordingId,limit:1});if(seq!==sequence)return false;}if(!['children','recording'].includes(profileTab)||(!hasChildren&&profileTab==='children'))profileTab=hasChildren?'children':'recording';
    const content=el('div'),hero=el('header',undefined,'music-release-hero music-work-hero'),art=el('div',item.title.slice(0,1),'music-cover');if(seq!==sequence)return false;cover(item,true).then(loaded=>{if(art.parentElement)art.replaceWith(loaded);});
    const copy=el('div',undefined,'music-release-copy');copy.append(el('h2',item.title));
    const authors=new Map((item.contributors||[]).filter(x=>['composer','arranger'].includes(x.role)).map(person=>[person.id+'|'+person.role,person]));if(authors.size){const names=el('div',undefined,'music-release-credits');for(const [,person] of authors){const credit=el('span',undefined,'music-release-credit');credit.append(button(person.title,()=>open(person.id),'music-credit-person'),el('small',roles[person.role],'music-credit-role'));names.append(credit);}copy.append(names);}
    copy.append(el('p',window.ShirosI18n.join([item.composed_on,item.catalogue,hasChildren?ui("{0} 个子作品", item.child_works.length):null].filter(Boolean)),'subheading'));
    const genres=el('div',undefined,'music-work-genres');for(const tag of item.genres||[])genres.append(el('span',window.ShirosI18n.label(tag.name)));copy.append(genres);
    const actions=el('div',undefined,'music-actions');actions.append(detailLink(()=>open(item.id)));copy.append(actions);hero.append(art,copy);content.append(hero);if(scopedChildren)content.append(scopeControl(scopedChildren.total,item.child_works.length,browseScope.title));
    const nav=el('nav',undefined,'music-profile-tabs music-work-tabs');window.ShirosI18n.attribute(nav, 'aria-label', ui("作品栏目"));for(const key of hasChildren?['children','recording']:['recording']){const b=button('',async()=>{profileTab=key;offset=0;$('#music-search').value='';selectedTag=selectedGenre=null;untagged=false;$('#music-rated-only').checked=$('#music-unrated').checked=false;renderTrees();closeDetail();await load();});b.append(el('span',key==='children'?ui("子作品"):ui("录音")));window.ShirosI18n.attribute(b,'aria-label',key==='children'?ui("子作品"):ui("录音"));b.dataset.workSection=key;if(key==='children')b.append(el('small',String(scopedChildren?.total??item.child_works.length)));else{const count=el('small');b.append(count);const cacheKey='work-recording-count:'+item.id+':'+item.revision,cached=destinationPages.get(cacheKey);const request=cached&&Date.now()-cached.at<60000?cached.promise:api('list',{kind:'recording',work_id:item.id,include_child_works:false,root_recordings:false,limit:1,view:'all'});if(!cached||Date.now()-cached.at>=60000)destinationPages.set(cacheKey,{at:Date.now(),promise:request});const fill=()=>request.then(result=>{count.textContent=String(result.total);}).catch(()=>destinationPages.delete(cacheKey));if(window.requestIdleCallback)requestIdleCallback(fill,{timeout:800});else fill();}b.classList.toggle('active',key===profileTab);b.setAttribute('aria-current',key===profileTab?'page':'false');nav.append(b);}content.append(nav);profileHeader.replaceChildren(content);profileHeader.hidden=false;return true;
  }
  function membershipControls(item){
    const members=el('div',undefined,'music-membership-actions');members.dataset.objectId=item.id;
    const controls=[];
    members.refresh=data=>{Object.assign(item,data);for(const {b,key} of controls){const active=!!item.memberships.find(m=>m.library===key)?.active,label=key==='featured'?ui("珍藏"):ui("常驻");b.setAttribute('aria-pressed',String(active));window.ShirosI18n.attribute(b, 'aria-label', ui("{0}{1}", active?ui("移出"):ui("加入"), label));window.ShirosI18n.attribute(b, 'title', ui("{0}{1}", active?ui("移出"):ui("加入"), label));}};
    for(const [key,shape] of [['featured','star'],['frequent','heart']]){
      const b=el('button',undefined,'music-membership-toggle '+shape);b.type='button';b.dataset.membership=key;
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',shape==='star'?'m12 3 2.78 5.63 6.22.9-4.5 4.39 1.06 6.2L12 17.2l-5.56 2.92 1.06-6.2L3 9.53l6.22-.9Z':'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z');svg.append(path);b.append(svg);controls.push({b,key});members.append(b);
      b.addEventListener('click',async()=>{
        note('',b);
        const copies=()=>[...document.querySelectorAll('.music-membership-actions')].filter(x=>x.dataset.objectId===item.id);
        for(const host of copies())for(const toggle of host.children)toggle.disabled=true;
        try{const result=await api('membership',{id:item.id,revision:item.revision,library:key,active:!item.memberships.find(m=>m.library===key)?.active});
          if(browseItem?.id===item.id)browseItem=result.item;
          for(const host of copies())host.refresh(result.item);
          b.classList.remove('membership-pop','membership-out');void b.offsetWidth;b.classList.add(b.getAttribute('aria-pressed')==='true'?'membership-pop':'membership-out');
          if(browseItem?.kind!=='release')await load();
        }catch(error){note(error.message,b);}finally{for(const host of copies())for(const toggle of host.children)toggle.disabled=false;}
      });
    }members.refresh(item);return members;
  }
  async function playTrack(t){const track=(await api('detail',{id:t.id})).item;let sources=track.sources;for(const rec of track.relations.filter(r=>r.role==='recording')){if(sources.length)break;sources=(await api('detail',{id:rec.object_id})).item.sources;}if(!sources.length)throw new Error(ui("这条音轨尚未关联音源。"));window.open(sources[0].url,'_blank','noopener,noreferrer');}
  function releaseCredits(item){
    const host=el('div',undefined,'music-release-credits'),people=new Map();
    for(const credit of item.contributors||[]){if(!credit.id||!credit.title||credit.origin_kind==='work'&&!['composer','arranger'].includes(credit.role))continue;let person=people.get(credit.id);if(!person){person={title:credit.title,labels:new Map(),composer:false};people.set(credit.id,person);}const label=credit.performance_role?window.ShirosI18n.label(credit.performance_role):roles[credit.role]||credit.role;person.labels.set(credit.performance_role||credit.role,label);person.composer ||= ['composer','arranger'].includes(credit.role);}
    const entries=[...people].sort((a,b)=>Number(b[1].composer)-Number(a[1].composer));
    for(const [id,person]of entries){const row=el('div',undefined,'music-release-credit'),name=button(person.title,()=>open(id),'music-credit-person');name.dataset.profileId=id;window.ShirosI18n.attribute(name,'aria-label',person.title);row.append(name,el('span',window.ShirosI18n.join([...person.labels.values()],' / '),'music-credit-role'));host.append(row);}return host;
  }
  async function renderRelease(item,seq){
    let visibleTracks=item.tracks,range=null;const scope=browseScope;if(scope){range=await api('browse-context',{id:item.id,work_id:scope.workId||null,recording_id:scope.recordingId||null});if(seq!==sequence)return;const ids=new Set(range.track_ids);visibleTracks=item.tracks.filter(t=>ids.has(t.id));}
    const content=el('div'),status=el('p','','music-local-message'),hero=el('header',undefined,'music-release-hero'),art=el('div',item.title.slice(0,1),'music-cover');if(seq!==sequence)return;cover(item,true).then(loaded=>{if(art.parentElement){art.replaceWith(loaded);backdrop(hero,loaded);}});
    status.setAttribute('role','status');status.hidden=true;content.append(status);const copy=el('div',undefined,'music-release-copy');copy.append(el('h2',item.title));
    const credits=releaseCredits(item);if(credits.childElementCount)copy.append(credits);
    copy.append(el('p',[item.released_on||item.release_year,item.medium,item.edition,item.catalogue].filter(Boolean).join(' · '),'subheading'));if(!item.recording_ids?.length)copy.append(el('span',ui("录音关联待补充"),'music-archive-incomplete'));
    const actions=el('div',undefined,'music-actions');actions.append(button(ui("播放首曲 ↗"),()=>{if(visibleTracks.length)return playTrack(visibleTracks[0]);throw new Error(item.tracks.length?ui('当前范围没有已确认的曲目。'):ui("此发行尚未录入曲目。"));}),activityButton(item),detailLink(()=>open(item.id)));copy.append(actions,membershipControls(item));hero.append(art,copy);content.append(hero);
    if(range){content.append(scopeControl(visibleTracks.length,item.tracks.length,scope.title));if(range.unknown_tracks)content.append(el('p',ui('另有 {0} 首曲目缺少明确的作品或录音关联，可点击“显示全部”查看。',range.unknown_tracks),'music-range-note'));}
    const tracks=el('ol',undefined,'music-release-tracks');let disc=null;for(const t of visibleTracks){if(disc!==t.disc){disc=t.disc;tracks.append(el('li','Disc '+disc,'music-disc-heading'));}const row=el('li',undefined,'music-release-track'),details=button('',()=>open(t.id),'music-track-select');details.append(el('span',String(t.position),'music-track-number'),el('span',t.title,'music-track-name'),el('span',t.duration_seconds?`${Math.floor(t.duration_seconds/60)}:${String(t.duration_seconds%60).padStart(2,'0')}`:'—','music-track-duration'));const play=button('▶',()=>playTrack(t),'music-track-play');window.ShirosI18n.attribute(play, 'aria-label', ui("播放 {0}", t.title));row.append(play,details);tracks.append(row);}content.append(tracks);if(!visibleTracks.length)content.append(el('p',item.tracks.length?ui('当前范围没有已确认的曲目。'):ui("此发行尚未录入曲目。"),'music-empty'));
    profileHeader.hidden=true;profileHeader.removeAttribute('aria-busy');browsePage.replaceChildren(content);browsePage.hidden=false;$('#music-grid').hidden=true;$('.music-pagination').hidden=true;renderBrowseHeading();window.ShirosMotion.enter(hero);
  }
  const today=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  async function updateReviewViews(item){if(browseItem?.id===item.id)browseItem=item;else if(browseItem?.kind==='release')browseItem=(await api('detail',{id:browseItem.id})).item;await load();if(selectedId===item.id)await open(item.id);}
  function downloadReviewFile(data,name){const url=URL.createObjectURL(new Blob([data],{type:'application/json;charset=utf-8'})),a=el('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  function recordingRatings(item){
    const rows=item.recording_ratings||[];if(!rows.length)return null;
    const collapsed=rows.length>1||item.release_form==='compilation',section=el(collapsed?'details':'section',undefined,'music-recording-ratings');
    if(collapsed&&item.release_form!=='compilation'&&rows.length<=3)section.open=true;
    section.append(el(collapsed?'summary':'h3',collapsed?ui('收录录音评分 · {0}',rows.length):ui('录音评分')));
    const list=el('div',undefined,'music-recording-rating-list');
    for(const row of rows){const entry=el('div',undefined,'music-recording-rating-row');entry.dataset.ratingRecordingId=row.id;entry.append(button(row.title,()=>open(row.id),'music-rating-recording-link'),ratingDisplay(row.rating,row.rating_scale||7),button(ui('评价'),async()=>reviewHistory((await api('detail',{id:row.id})).item),'art-link music-rating-edit'));if(row.comment)entry.append(el('p',row.comment,'music-recording-rating-comment'));list.append(entry);}section.append(list);return section;
  }
  function releaseStatusControl(item){
    const locked=item.playback_evidence?.completed===true;
    const host=el('div',undefined,'music-release-state'),label=el('label',undefined,'music-release-status-field');
    const caption=el('span',ui(locked?'重听计划':'发行收藏状态'),'music-release-status-label');
    const values=locked?{'':ui('无重听计划'),wishlist:ui('想再听'),listening:ui('正在重听')}:{'':ui('未标记'),...statuses};
    let selected=(locked?item.listening_intent:item.status)||'',menu=null,dismissOnClick=false;
    const trigger=el('button',undefined,'music-release-status-trigger');trigger.type='button';
    const text=el('span',undefined,'music-release-status-value'),dot=el('span',undefined,'music-release-status-dot');
    dot.setAttribute('aria-hidden','true');
    const arrow=document.createElementNS('http://www.w3.org/2000/svg','svg');
    arrow.setAttribute('viewBox','0 0 20 20');arrow.setAttribute('aria-hidden','true');
    arrow.classList.add('music-release-status-chevron');
    const path=document.createElementNS(arrow.namespaceURI,'path');path.setAttribute('d','m6 8 4 4 4-4');arrow.append(path);
    trigger.append(dot,text,arrow);trigger.setAttribute('aria-haspopup','menu');trigger.setAttribute('aria-expanded','false');
    const key='music-release-status-'+crypto.randomUUID();caption.id=key+'-label';text.id=key+'-value';
    trigger.setAttribute('aria-labelledby',caption.id+' '+text.id);
    const draw=()=>{window.ShirosI18n.text(text,values[selected]||values['']);trigger.dataset.state=selected;};
    const close=()=>{if(menu?.matches(':popover-open'))menu.hidePopover();};
    async function choose(value){
      close();if(value===selected)return;
      const previous=selected;selected=value;draw();trigger.disabled=true;note('',trigger);
      try{
        const result=await api(locked?'listening-intent':'save',locked?{id:item.id,revision:item.revision,intent:value||null}:{id:item.id,revision:item.revision,object:{status:value||null}});
        if(browseItem?.id===item.id)browseItem=result.item;
        await load();if(selectedId===item.id)await open(item.id);
      }catch(error){selected=previous;draw();note(error.message,trigger);}
      finally{trigger.disabled=false;}
    }
    function show(preferLast=false){
      if(menu?.matches(':popover-open'))return;
      const popup=el('div',undefined,'music-release-status-menu');menu=popup;popup.popover='auto';
      popup.id=key+'-menu';popup.setAttribute('role','menu');popup.setAttribute('aria-labelledby',caption.id);
      trigger.setAttribute('aria-controls',popup.id);
      for(const [value,name]of Object.entries(values)){
        const choice=button('',()=>choose(value),'music-release-status-option');
        choice.setAttribute('role','menuitemradio');choice.setAttribute('aria-checked',String(value===selected));
        const check=el('span',value===selected?'✓':'','music-release-status-check');check.setAttribute('aria-hidden','true');
        choice.append(el('span',name),check);popup.append(choice);
      }
      const dismiss=event=>{if(event?.target===popup)return;close();};
      popup.addEventListener('beforetoggle',event=>trigger.setAttribute('aria-expanded',String(event.newState==='open')));
      popup.addEventListener('toggle',event=>{
        if(event.newState!=='closed')return;
        document.removeEventListener('scroll',dismiss,true);window.removeEventListener('resize',dismiss);
        document.removeEventListener('shiros-music-close',dismiss);popup.remove();
        if(menu===popup)menu=null;trigger.removeAttribute('aria-controls');
        if(trigger.isConnected&&document.activeElement===document.body)trigger.focus({preventScroll:true});
      });
      popup.addEventListener('keydown',event=>{
        const choices=[...popup.querySelectorAll('button')],index=choices.indexOf(document.activeElement);
        if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
          event.preventDefault();choices[event.key==='Home'?0:event.key==='End'?choices.length-1:(index+(event.key==='ArrowDown'?1:-1)+choices.length)%choices.length]?.focus();
        }else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();trigger.focus({preventScroll:true});}
        else if(event.key==='Tab'){close();trigger.focus({preventScroll:true});}
      });
      document.body.append(popup);popup.showPopover();
      const rect=trigger.getBoundingClientRect(),height=popup.offsetHeight;
      popup.style.left=Math.max(12,Math.min(rect.left,innerWidth-popup.offsetWidth-12))+'px';
      popup.style.top=Math.max(12,rect.bottom+height+8>innerHeight?rect.top-height-7:rect.bottom+7)+'px';
      (popup.querySelector('[aria-checked=true]')||popup.querySelector(preferLast?'button:last-child':'button'))?.focus({preventScroll:true});
      document.addEventListener('scroll',dismiss,true);window.addEventListener('resize',dismiss);
      document.addEventListener('shiros-music-close',dismiss);
    }
    trigger.addEventListener('pointerdown',()=>{dismissOnClick=!!menu?.matches(':popover-open');});
    trigger.addEventListener('click',()=>{if(dismissOnClick){dismissOnClick=false;close();return;}if(menu?.matches(':popover-open'))close();else show();});
    trigger.addEventListener('keydown',event=>{if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();show(event.key==='ArrowUp');}});
    if(locked)host.append(el('strong',ui('听过 · 播放确认'),'music-playback-confirmed'));
    label.append(caption,trigger);host.append(label);draw();
    if(item.listening_summary)host.append(el('small',ui('已记录 {0} 次聆听',item.listening_summary.events)));
    return host;
  }
  async function releasePlaybackHistory(item){
    const {d,form}=dialog(ui('发行聆听记录 · {0}',item.title));form.append(el('p',ui('以下为播放器事件结构示例，尚未接入真实播放。'),'taxonomy-help'));const proof=item.playback_evidence;
    if(proof)form.append(el('p',ui('完整覆盖 {0} / {1} 首曲目',proof.complete_tracks,proof.tracks)));
    const result=await api('listening',{id:item.id,limit:100,timezone:'Asia/Shanghai'}),list=el('ol',undefined,'music-review-history');
    for(const event of result.items){const row=el('li');row.append(el('time',date(event.started_at)),el('h3',event.track_title),el('p',ui('示例播放区间 {0}–{1} 秒',event.from_seconds,event.to_seconds)));
      for(const [key,label]of [['recording_ids','关联录音'],['work_ids','关联作品']]){const links=el('div',undefined,'music-event-attribution');links.append(el('small',ui(label)));for(const id of event[key]||[]){const target=(await api('detail',{id})).item;links.append(button(target.title,()=>{d.close();return navigate(id,target);},'art-link'));}row.append(links);}list.append(row);}
    if(!result.items.length)list.append(el('p',ui('还没有播放器记录')));form.append(list,button(ui('关闭'),()=>d.close()));d.showModal();
  }
  async function legacyReviewHistory(item){
    const {d,form}=dialog(ui('历史发行评价 · {0}',item.title));const list=el('ol',undefined,'music-review-history');
    for(const row of item.reviews||[]){const entry=el('li');entry.append(el('time',date(row.original_at||row.created_at)),ratingDisplay(row.rating,row.rating_max),el('p',row.comment));list.append(entry);}
    form.append(list,button(ui('导出历史评价'),async()=>{const data=await api('review-export',{id:item.id});downloadReviewFile(JSON.stringify(data,null,2),'shiros-legacy-release-reviews.json');}),button(ui('关闭'),()=>d.close()));d.showModal();
  }
  async function reviewHistory(item){
    if(!canReview(item)){if(item.kind==='release')return legacyReviewHistory(item);throw new Error(ui('此条目不单独评分。'));}

    let current=(await api('detail',{id:item.id})).item;const {d,form}=dialog(ui("评价 · {0}", current.title));
    const actions=el('div',undefined,'music-actions'),list=el('ol',undefined,'music-review-history');
    actions.append(button(ui("新增评价"),()=>{d.close();return review(current);}),button(ui("导入历史评价"),()=>importReviewHistory(current,async updated=>{current=updated;render();await updateReviewViews(updated);})),button(ui("导出历史评价"),async()=>{const data=await api('review-export',{id:current.id});downloadReviewFile(JSON.stringify(data,null,2),'shiros-review-history.json');}));form.append(actions,list,button(ui("关闭"),()=>d.close()));
    function render(){list.replaceChildren();if(!current.reviews.length)list.append(el('p',ui("暂无评价记录。")));for(const r of current.reviews){const entry=el('li'),head=el('div',undefined,'music-review-heading'),remove=button(ui("删除"),()=>confirm.hidden=false,'danger-button');head.append(ratingDisplay(r.rating,r.rating_max),remove);entry.append(el('time',date(r.original_at||r.created_at)),head,el('p',r.comment||ui("无文字评价")));const origins={manual:ui("新增评价"),douban:ui("豆瓣导入"),import:ui("文件导入"),history_manual:ui("手动补录")};entry.append(el('small',ui("{0}{1}", origins[r.origin]||r.origin, r.original_at?ui(" · 系统录入时间 ")+date(r.created_at):r.origin==='import'?ui(" · 文件未提供原始日期"):'')));
      const confirm=el('div',undefined,'music-review-confirm');confirm.hidden=true;confirm.append(el('p',ui("删除这条评价？当前评分将按剩余最近评价重新计算。")),button(ui("取消删除"),()=>confirm.hidden=true),button(ui("确认删除"),async()=>{const controls=confirm.querySelectorAll('button');controls.forEach(b=>b.disabled=true);try{const result=await api('review-delete',{id:current.id,revision:current.revision,review_id:r.id});current=result.item;render();await updateReviewViews(current);}finally{controls.forEach(b=>b.disabled=false);}},'danger-button'));entry.append(confirm);list.append(entry);
    }}render();d.showModal();
  }
  function importReviewHistory(item,onSaved){
    const {d,form}=dialog(ui("导入历史评价 · {0}", item.title)),mode=field(form,ui("导入方式"),'select');options(mode,{manual:ui("手动补录"),file:ui("文件导入")},'manual');
    const manual=el('section'),files=el('section');form.append(manual,files);
    const when=field(manual,ui("评价日期"),'date',today());when.required=true;when.max=today();
    const rating=field(manual,ui("历史评分"),'select');options(rating,{'0':ui("未评分"),...Object.fromEntries(Array.from({length:7},(_,i)=>[String(i+1),ui("{0} / 7 星", i+1)]))});const comment=field(manual,ui("历史评价"),'textarea');comment.maxLength=20000;
    const file=field(files,ui("选择评价文件"),'file');file.accept='.json,.csv';file.required=true;const format=field(files,ui("文件格式"),'select');options(format,{json:'JSON',csv:'CSV'});
    files.append(button(ui("下载 CSV 模板"),()=>downloadReviewFile('date,rating,rating_scale,comment\n','shiros-review-template.csv')),el('p',ui("模板列：date（YYYY-MM-DD 或带时区日期）、rating（0–7）、rating_scale（5 或 7）、comment。日期可留空，按系统导入时间记录。"),'taxonomy-help'));
    let content='',filename='',previewed='';const preview=el('div',undefined,'music-review-preview');files.append(button(ui("预览导入"),async()=>{if(!content)throw new Error(ui("请先选择评价文件。"));const result=await api('review-import-preview',{id:item.id,content,format:format.value,filename});previewed=format.value+'\n'+content;preview.replaceChildren(el('p',ui("{0} 条评价 · 新增 {1} 条 · 重复 {2} 条", result.count, result.new, result.skipped)));for(const row of result.items)preview.append(el('p',ui("{0} · {1} · {2}", row.date?date(row.date):ui("未提供原始日期"), row.rating?ui("{0} / {1} 星",row.rating,row.rating_scale):ui("未评分"), row.comment)));}),preview);
    file.addEventListener('change',guarded(async()=>{content=previewed='';preview.replaceChildren();const selected=file.files[0];if(!selected)return;if(selected.size>300000)throw new Error(ui("文件超过 300 KB，请拆分后导入。"));filename=selected.name;format.value=filename.toLowerCase().endsWith('.csv')?'csv':'json';content=await selected.text();}));format.addEventListener('change',()=>{previewed='';preview.replaceChildren();});
    const toggle=()=>{manual.hidden=mode.value!=='manual';files.hidden=mode.value!=='file';for(const input of manual.querySelectorAll('input,textarea,select'))input.disabled=manual.hidden;for(const input of files.querySelectorAll('input,textarea,select'))input.disabled=files.hidden;};mode.addEventListener('change',toggle);toggle();
    submit(d,form,ui("保存历史评价"),async()=>{let result,message;if(mode.value==='manual'){if(!when.value||when.value>today())throw new Error(ui("评价日期不能晚于北京时间当天。"));result=await api('review-history-add',{id:item.id,revision:item.revision,historical_date:when.value,rating:Number(rating.value)||null,rating_scale:7,comment:comment.value});message=ui("已补录历史评价");}else{if(previewed!==format.value+'\n'+content)throw new Error(ui("请先预览当前评价文件。"));result=await api('review-import',{id:item.id,revision:item.revision,content,format:format.value,filename});message=ui("已导入 {0} 条评价，忽略重复 {1} 条", result.imported, result.skipped);}await onSaved(result.item);return message;});
  }
  async function load(append=false) {
    listController?.abort();const controller=new AbortController();listController=controller;const seq=++sequence;try{if(!append)pageReady=false;
    if(!append)more.hidden=true;
    const isProfile=browseItem&&['person','group','organization'].includes(browseItem.kind);
    if(!append&&isProfile){if(!await renderProfile(browseItem,seq))return;}else if(!append&&browseItem?.kind==='work'){if(!await renderWork(browseItem,seq))return;}else if(!append&&browseItem?.kind==='recording'){renderRecordingGroup(browseItem);}else if(!append){profileHeader.hidden=true;profileHeader.replaceChildren();}
    if(seq!==sequence||controller.signal.aborted)return;
    updateContext();
    const people=['person','group','organization'].includes(currentKind()),filtering=!browseItem&&!people&&profileTab!=='recordings'&&$('#music-rated-only').checked,unrated=!browseItem&&!people&&profileTab!=='recordings'&&$('#music-unrated').checked;
    const payload={query:$('#music-search').value.trim(),cross_library:false,root_recordings:currentKind()==='recording'&&!browseItem,root_works:currentKind()==='work'&&browseItem?.kind!=='work',person_id:people?null:$('#music-person-filter').value||null,date_from:people||currentKind()==='work'?null:monthBoundary($('#music-date-from').value,false),date_to:people||currentKind()==='work'?null:monthBoundary($('#music-date-to').value,true),view,kind:currentKind(),kinds:!browseItem&&library==='people'&&$('#music-kind').value==='people'?['person','group','organization']:[],status:currentKind()==='release'?$('#music-status').value||null:null,tag_id:selectedTag,...(people?{genre_id:null,genre_all_ids:[]}:selectedGenreFilter()),identity_id:people?selectedIdentity:null,untagged,offset,limit:24,sort:sortSelect.value,group_releases:currentKind()==='release'&&!!browseItem&&!$('#music-search').value.trim(),rating_min:filtering?Number($('#music-rating-min').value):null,rating_max:filtering?Number($('#music-rating-max').value):null,unrated};
    if(continuous)payload.offset=append?displayItems.length:0;
    let r;
    if(browseItem?.kind==='release'){await renderRelease(browseItem,seq);if(seq===sequence){profileHeader.removeAttribute('aria-busy');profileHeader.hidden=true;displayItems=[];pageReady=true;}return;}
    if(isProfile&&!profileTab)r={items:[],total:0};else r=browseItem?await browseResults(browseItem,payload,controller.signal):await api('list',payload,controller.signal);
    if(seq!==sequence)return;
    browsePage.hidden=true;$('#music-grid').hidden=false;$('.music-pagination').hidden=continuous;renderBrowseHeading();
    total=r.total;resetPrefetchBudget();const grid=$('#music-grid'),fragment=document.createDocumentFragment(),subrecordings=browseItem?.kind==='recording'&&profileTab==='recordings',subworks=(browseItem?.kind==='work'&&profileTab==='children'&&!['collection','folder','album'].includes(browseItem.work_form))||subrecordings;grid.classList.toggle('music-list-mode',listMode);grid.classList.toggle('music-portrait-grid',people);grid.classList.toggle('music-subwork-list',subworks);
    for(const item of r.items) {
      if(subworks){const row=el('div',undefined,'music-subwork-row'),b=button('',()=>open(item.id),'music-subwork-select');b.dataset.musicId=item.id;b.append(el('span',String((append?displayItems.length:offset)+fragment.childElementCount+1).padStart(2,'0'),'music-subwork-index'),el('span',item.title,'music-subwork-name'));row.append(b);fragment.append(row);continue;}
      const b=el('button',undefined,'music-card');b.type='button';
      b.title = item.title;
      b.classList.toggle('selected',item.id===selectedId);b.dataset.musicId=item.id;b.setAttribute('aria-pressed',String(item.id===selectedId));
      // A fallback sleeve keeps its colour across sorting, paging and filtering.
      if(!item.image_id) b.dataset.sleeve=String(Array.from(String(item.id || item.title)).reduce((h,c)=>(h*31+c.codePointAt(0))>>>0,0)%6);
      const artwork=el('div',item.title.slice(0,1),'music-cover');artwork.dataset.kind=item.kind;
      artwork.setAttribute('aria-hidden', 'true');
      // Artwork loads once the row is near the viewport; the list itself paints first.
      watchArtwork(artwork,item);
      const copy=el('div',undefined,'music-card-copy');copy.append(el('strong',item.title));if(canReview(item)&&item.rating)copy.append(ratingDisplay(item.rating,item.rating_scale||7));
      b.append(artwork,copy);b.addEventListener('click',guarded(()=>navigate(item.id,item)));schedulePrefetch(b,item);fragment.append(b);
    }
    if(!r.items.length&&(!isProfile||profileTab))fragment.append(el('p',payload.query?ui("当前栏目没有匹配结果。"):subworks?(subrecordings?ui("没有符合筛选条件的子录音。"):ui("没有符合筛选条件的子作品。")):browseItem?.kind==='work'?ui("此作品尚未关联录音，可以添加录音。"):browseItem?.kind==='recording'?ui("此录音尚未关联匹配的发行；可以添加包含它的发行或 Bootleg。"):ui("还没有匹配的音乐。可以新建档案，或导入豆瓣收藏。"),'music-empty'));
    displayItems=append?[...displayItems,...r.items.filter(item=>!renderedIds.has(item.id))]:r.items;
    if(append){for(const child of [...fragment.children]){const id=gridRowId(child);if(!id)continue;if(renderedIds.has(id))child.remove();else renderedIds.add(id);}grid.insertBefore(fragment,more);}else{renderedIds.clear();for(const child of fragment.children){const id=gridRowId(child);if(id)renderedIds.add(id);}grid.replaceChildren(fragment,more);}if(!append)window.ShirosMotion.enter(grid);
    const shown=displayItems.length;more.hidden=!continuous||shown>=total||!r.items.length;window.ShirosI18n.text(more, ui("已显示 {0} / {1} · 继续显示", shown, total));
    window.ShirosI18n.text($('#music-page'), ui("{0}–{1} / {2}", total?offset+1:0, Math.min(offset+24,total), total));$('#music-prev').disabled=offset===0;$('#music-next').disabled=offset+24>=total;pageReady=true;
    }catch(error){if(error.name!=='AbortError')throw error;}finally{if(seq===sequence)listController=null;}
  }
  async function stats() { /* Activity is loaded only in the listening view. */ }
  let detailTrigger = null;
  function animateDetail(show){$('.music-library-body').classList.toggle('music-detail-open',show);}
  function closeDetail(){
    const wasOpen = Boolean(selectedId), detail = $('#music-detail');
    const returnFocus = detail.contains(document.activeElement) && detailTrigger?.isConnected
      ? detailTrigger : null;
    window.ShirosFeedback.clear(detail);
    detailSequence++;
    selectedId = null;
    detail.removeAttribute('aria-busy');
    detail.inert = true;
    detail.setAttribute('aria-hidden','true');
    animateDetail(false);
    document.querySelectorAll('.music-card').forEach(card=>{
      card.classList.remove('selected');
      card.setAttribute('aria-pressed','false');
    });
    if (returnFocus) returnFocus.focus({ preventScroll: true });
    detailTrigger = null;
    if(wasOpen) recordRecordingPosition(browseItem,false);
  }
  async function open(id) {
    if (!$('#music-detail').contains(document.activeElement)) {
      detailTrigger = $('#music-view').contains(document.activeElement) ? document.activeElement : null;
    }
    const seq=++detailSequence,summary=browseItem?.id===id?browseItem:displayItems.find(x=>x.id===id)||browseItem?.tracks?.find(x=>x.id===id)||browseItem?.contributors?.find(x=>x.id===id);selectedId=id;const host=$('#music-detail'),panel=el('div',undefined,'music-detail-content');host.replaceChildren(panel);host.scrollTop=0;host.inert=false;host.setAttribute('aria-hidden','false');animateDetail(true);
    document.querySelectorAll('.music-card').forEach(card=>{const selected=card.dataset.musicId===id;card.classList.toggle('selected',selected);card.setAttribute('aria-pressed',String(selected));});
    const heading=el('div',undefined,'music-detail-heading');heading.append(el('span',ui("档案详情")),button(ui("关闭"),closeDetail));panel.append(heading);
    if (detailTrigger) heading.querySelector('button').focus({preventScroll:true});
    const status=el('p','','music-local-message');status.setAttribute('role','status');status.hidden=true;panel.append(status);
    const pending=el('div',undefined,'music-detail-pending');if(summary?.title)pending.append(el('h2',summary.title));pending.append(el('div',undefined,'music-detail-skeleton'));panel.append(pending);host.setAttribute('aria-busy','true');let item;
    try{item=summary?.relations&&summary?.history?summary:(await (summary?.kind==='recording'?prepareRecording(summary):summary&&['release','work'].includes(summary.kind)?prepareDocument(summary):profileRequests.has(id)&&Date.now()-profileRequests.get(id).at<60000?profileRequests.get(id).detail:api('detail',{id}))).item;}catch(error){if(seq===detailSequence){host.removeAttribute('aria-busy');pending.remove();note(error.message,heading);}return;}
    if(seq!==detailSequence)return;host.removeAttribute('aria-busy');pending.remove();
    recordRecordingPosition(item, true);
    const hero=el('div',item.title.slice(0,1),'music-cover music-hero');hero.dataset.kind=item.kind;cover(item,true).then(loaded=>{if(seq===detailSequence&&hero.parentElement)hero.replaceWith(loaded);});
    if(browseItem?.id!==item.id){const destination={person:ui("人物主页"),group:ui("团体主页"),organization:ui("机构主页"),work:ui("作品页"),recording:ui("录音页"),release:ui("发行页"),track:ui("所属发行")};const target=item.kind==='track'?item.release_id:item.id;if(target){const link=button('',()=>navigate(target,item.kind==='track'?null:item),'music-detail-portrait-link');window.ShirosI18n.attribute(link, 'aria-label', ui("前往{0}", destination[item.kind]));link.append(hero);panel.append(link);}else panel.append(hero);}else panel.append(hero);
    panel.append(el('h2',item.title));
    const lifecycleRedirect=redirectNotice(item);if(lifecycleRedirect)panel.append(lifecycleRedirect);
    const metaLine=window.ShirosI18n.join([item.release_year,item.catalogue,item.barcode,statuses[item.status]].filter(Boolean));
    if(metaLine)panel.append(el('p',metaLine));
    const facts=el('dl',undefined,'music-profile-facts');for(const [key,label] of [['recorded_on',ui("录制日期")],['location',ui("录制地点")],['country',ui("国家 / 地区")],['born_on',ui("出生日期")],['died_on',ui("逝世日期")],['founded_on',ui("成立时间")],['dissolved_on',ui("解散 / 结束时间")]]){if(item[key])facts.append(el('dt',label),el('dd',item[key]));}if(facts.childElementCount)panel.append(facts);
    if(item.official_url){const official=el('a',ui("官方网站"));official.href=item.official_url;official.target='_blank';official.rel='noopener noreferrer';panel.append(official);}
    if(item.image_id&&item.image_info&&Object.values(item.image_info).some(Boolean)){const info=el('p',undefined,'music-image-credit');if(item.image_info.source_url){const link=el('a',ui("图片来源"));link.href=item.image_info.source_url;link.target='_blank';link.rel='noopener noreferrer';info.append(link);}for(const key of ['credit','license'])if(item.image_info[key])info.append(el('span',' · '+item.image_info[key]));panel.append(info);}
    if(item.description)panel.append(el('p',item.description,'music-description'));
    if(item.legacy_catalog_relations?.length){const legacy=el('section',undefined,'music-catalog-legacy');legacy.append(el('h3',ui("待核查的旧目录关联")));for(const relation of item.legacy_catalog_relations)legacy.append(button(relation.title,()=>navigate(relation.object_id),'music-catalog-work-link'));panel.append(legacy);}
    if(item.recording_history?.trim()){const history=el('section',undefined,'music-detail-section');history.append(el('h3',ui("录音历史")),el('p',item.recording_history,'music-description'));panel.append(history);}
    if(item.critical_reception?.trim()){const reception=el('section',undefined,'music-detail-section');reception.append(el('h3',ui("专业评价")),el('p',item.critical_reception,'music-description'));panel.append(reception);}
    if(['work','track'].includes(item.kind)&&!item.work_form&&item.lyrics?.trim()){const lyrics=el('section',undefined,'music-lyrics');lyrics.append(el('h3',ui("歌词")),el('p',item.lyrics,'music-description'));panel.append(lyrics);}
    if(item.source_notes?.trim()){const sources=el('details',undefined,'music-source-notes');sources.append(el('summary',ui("资料来源")),el('p',item.source_notes,'music-source-notes-body'));panel.append(sources);}
    if(item.personal_notes){const legacy=el('details');legacy.append(el('summary',ui("旧版记录")),el('p',item.personal_notes));panel.append(legacy);}
    if(item.aliases?.length)panel.append(el('p',ui("别名 · {0}", item.aliases.join(' / '))));
    if(item.roles?.length){const legacyRoles=el('details');legacyRoles.append(el('summary',ui("旧版身份备注")),el('p',item.roles.join(' / ')));panel.append(legacyRoles);}
    if(item.composed_on)panel.append(el('p',ui("创作时间 · {0}", item.composed_on)));
    if(item.released_on||item.medium||item.edition)panel.append(el('p',[item.released_on,item.medium,item.edition].filter(Boolean).join(' · ')));
    if(item.identities?.length){const badges=el('div',undefined,'music-identity-badges');for(const identity of item.identities||[]){if(['音乐家','团体','机构'].includes(identity.name))continue;badges.append(identityBadge(identity));}panel.append(badges);}
    if(item.genres?.length&&!['person','group','organization'].includes(item.kind))panel.append(el('p',ui("Genre · {0}", window.ShirosI18n.join(item.genres.map(t=>window.ShirosI18n.label(t.name)),' / ')),'music-genres'));if(!item.tags.length)panel.append(el('p',ui("无标签"),'music-tags'));if(item.tags.length)panel.append(el('p',item.tags.map(t=>t.name).join(' / '),'music-tags'));
    const actions=el('div',undefined,'music-actions music-detail-primary-actions');if(!item.catalog_redirect)actions.append(button(ui("编辑资料"),()=>edit(item)));else{panel.append(el('p',ui("旧作品集已转为作品目录，原始资料与历史已保留。"),'music-catalog-path'));actions.append(button(ui("打开作品目录"),()=>navigate(item.id)));}if(['recording','release','track'].includes(item.kind))actions.append(activityButton(item));
    panel.insertBefore(actions,panel.querySelector('h2')?.nextSibling||null);
    const lifecycle=lifecyclePanel(item);if(lifecycle)panel.append(lifecycle);
    if(item.kind==='release'){panel.insertBefore(releaseStatusControl(item),actions);panel.insertBefore(membershipControls(item),actions);if(item.reviews?.length)actions.append(button(ui('历史发行评价'),()=>legacyReviewHistory(item)));}
    if(canReview(item)){const review=el('section',undefined,'music-personal-review');review.append(el('h3',ui("个人评价")),ratingDisplay(item.rating,item.rating_scale||7));if(item.reviews[0]?.comment)review.append(el('p',item.reviews[0].comment,'music-review-comment'));panel.append(review);}
    if(item.kind==='release'){const ratings=recordingRatings(item);if(ratings)panel.append(ratings);}
    if(item.douban_id){const imported=el('details',undefined,'music-import-info');imported.append(el('summary',ui("豆瓣收藏记录")));const row=el('p',ui("豆瓣 #{0} · {1} · {2} ", item.douban_id, statuses[item.douban_status]||'', item.marked_at||ui("标记时间未知")));row.append(ratingDisplay(item.douban_rating,5));imported.append(row);panel.append(imported);}
    // Full tracks and relationships belong on the entity page, not this quick detail panel.
    if(item.sources?.length){
      panel.append(el('h3',ui("播放来源")));
      for(const s of item.sources) {const a=el('a',ui("{0} ↗", s.platform),'music-source');a.href=s.url;a.target='_blank';a.rel='noopener noreferrer';panel.append(a);}
    }
    const history=el('details');history.append(el('summary',ui("{0} · 修订 {1}", item.kind==='release'?ui('历史发行评价与操作'):item.parent_recording_count?ui("操作历史"):ui("评分与操作历史"), item.revision)));for(const r of (item.parent_recording_count?[]:item.reviews)){const row=el('p',date(r.created_at)+' · ');row.append(ratingDisplay(r.rating,r.rating_max),el('span',' · '+r.comment+' · '+r.origin));history.append(row);}for(const h of item.history)history.append(el('p',ui("v{0} · {1} · {2} · 来源 {3}", h.revision, h.action, date(h.created_at), h.source_id)));panel.append(history);
  }
  async function promoteTrack(item,onSaved=null){
    const {d,form}=dialog(ui("建立独立录音 · {0}", item.title));
    const search=field(form,ui("查找所属整张录音 / 录音组"),'text'),select=field(form,ui("所属整张录音 / 录音组"),'select');let seq=0;
    async function candidates(){const request=++seq,result=await api('list',{kind:'recording',root_recordings:true,query:search.value.trim(),limit:100});if(request!==seq)return;const available=new Set(result.items.map(r=>r.id)),preferred=item.relations.find(r=>r.role==='recording'&&available.has(r.object_id))?.object_id;options(select,Object.fromEntries(result.items.map(r=>[r.id,r.title])),preferred);}
    let timer;search.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>candidates().catch(error=>note(error.message,form)),200);});await candidates();
    submit(d,form,ui("仅建立这条录音"),async()=>{if(!select.value)throw new Error(ui("请先选择所属整张录音或录音组。"));const result=await api('track-promote',{id:item.id,revision:item.revision,recording_id:select.value});if(onSaved)await onSaved();else await after(result.item.id);return result.duplicate?ui("已关联现有独立录音"):ui("已建立独立录音");});
  }
  async function after(id) {profileCacheKey=null;if(browseItem)browseItem=(await api('detail',{id:browseItem.id})).item;await load();await open(id);await stats();}
  async function edit(item=null,preset=null,onSaved=null) {
    const {d,form}=dialog(item?ui("编辑资料"):ui("新建音乐档案"));d.classList.add('music-entry-dialog');
    let editorChanged=false,refreshEditor=null,refreshTrackList=()=>{};
    if(item){const tools=el('section',undefined,'music-editor-tools'),toolActions=el('div',undefined,'music-actions'),sources=el('div',undefined,'music-editor-sources');tools.append(toolActions,sources);form.append(tools);
      refreshEditor=async()=>{editorChanged=true;item=(await api('detail',{id:item.id})).item;renderTools();refreshTrackList();};
      function renderTools(){toolActions.replaceChildren(button(ui("添加音源"),()=>source(item,refreshEditor)),button(item.image_id?ui("替换图片"):ui("导入图片"),()=>imageImport(item,refreshEditor)));if(item.image_id)toolActions.append(button(ui("调整取景"),()=>imageFrame(item,refreshEditor)),button(ui("移除当前图片"),async()=>{await api('image-remove',{id:item.id,revision:item.revision});await refreshEditor();}));if(item.kind==='recording'&&!item.parent_recording_count)toolActions.append(button(ui("添加子录音"),()=>edit(null,{kind:'recording',relations:[{object_id:item.id,role:'parent_recording',title:item.title}]},refreshEditor)));if(item.kind==='work')toolActions.append(button(ui("添加录音"),()=>edit(null,{kind:'recording',relations:[{object_id:item.id,role:'work',title:item.title}]},refreshEditor)),button(ui("添加子作品"),()=>edit(null,{kind:'work',relations:[{object_id:item.id,role:'parent_work',title:item.title}]},refreshEditor)));if(item.kind==='recording')toolActions.append(button(ui("添加发行 / Bootleg"),()=>edit(null,{kind:'release',relations:[{object_id:item.id,role:'recording',title:item.title}]},refreshEditor)));if(item.kind==='track')toolActions.append(button(ui("为此曲目建立独立录音"),()=>promoteTrack(item,refreshEditor)));sources.replaceChildren();for(const entry of item.sources||[]){const link=el('a',entry.platform+' ↗','music-source');link.href=entry.url;link.target='_blank';link.rel='noopener noreferrer';sources.append(link);}}
      renderTools();d.addEventListener('close',()=>{if(editorChanged)after(item.id).catch(error=>note(error.message));});
    }
    const kind=field(form,ui("类型"),'select');options(kind,kinds,item?.kind||preset?.kind||($('#music-kind').value==='people'?'person':$('#music-kind').value));if(item?.kind!=='track'&&preset?.kind!=='track')kind.querySelector('option[value="track"]').remove();kind.disabled=!!item||preset?.kind==='track';
    const title=field(form,ui("名称"),'text',item?.title);title.required=true;title.maxLength=500;
    const categories=el('section',undefined,'music-category-picker');categories.append(el('h3',ui("作品大类")));form.append(categories);const selectedClasses=new Set(item?.music_classes||[]);let relationClasses=new Set(item?.music_classes||[]);for(const [key,name] of Object.entries(musicClasses)){const label=el('label',undefined,'music-category-chip'),check=el('input');check.type='checkbox';check.value=key;check.checked=selectedClasses.has(key);window.ShirosI18n.attribute(check, 'aria-label', ui("大类 {0}", name));check.addEventListener('change',()=>{if(check.checked)selectedClasses.add(key);else selectedClasses.delete(key);refreshRoleTree();});label.append(check,el('span',name));categories.append(label);}
    const release=el('div');form.append(release);const year=field(release,ui("发行年份（未知留空）"),'number',item?.release_year);year.min=1;year.max=9999;
    const barcode=field(release,ui("条码"),'text',item?.barcode);barcode.pattern='[0-9]{8,14}';barcode.maxLength=14;window.ShirosI18n.attribute(barcode, 'title', ui("填写 8–14 位数字，或留空"));const state=field(release,ui("聆听状态"),'select');options(state,{'':ui("未标记"),...statuses},item?.status||'');if(item?.playback_evidence?.completed){state.disabled=true;state.after(el('small',ui('听过 · 播放确认')));}
    const catalogueInput=field(form,ui("作品编号 / 目录号"),'text',item?.catalogue);catalogueInput.maxLength=100;
    const introduction=field(form,ui("介绍与来源"),'textarea',item?.description);
    const recordingHistory=field(form,ui("录音历史"),'textarea',item?.recording_history),criticalReception=field(form,ui("专业评价（附来源）"),'textarea',item?.critical_reception),lyrics=field(form,ui("歌词"),'textarea',item?.lyrics);for(const input of [recordingHistory,criticalReception,lyrics])input.maxLength=20000;
    const sourceNotes=field(form,ui("资料来源"),'textarea',item?.source_notes);
    const aliases=field(form,ui("别名（每行一个）"),'textarea',item?.aliases?.join('\n'));
    const roleNames=field(form,ui("人物 / 组织角色（每行一个）"),'textarea',item?.roles?.join('\n'));
    const profileFields=el('fieldset',undefined,'music-profile-fields');profileFields.append(el('legend',ui("人物 / 组织资料")));form.append(profileFields);
    const country=field(profileFields,ui("国家 / 地区"),'text',item?.country),official=field(profileFields,ui("官方网站"),'url',item?.official_url),born=field(profileFields,ui("出生日期（未知留空）"),'date',item?.born_on),died=field(profileFields,ui("逝世日期（未知留空）"),'date',item?.died_on),founded=field(profileFields,ui("成立时间（可仅填年份）"),'text',item?.founded_on),dissolved=field(profileFields,ui("解散 / 结束时间（可仅填年份）"),'text',item?.dissolved_on);country.maxLength=200;official.maxLength=2000;founded.maxLength=dissolved.maxLength=100;

    const recorded=field(form,ui("录制日期（未知留空）"),'date',item?.recorded_on),location=field(form,ui("录制地点"),'text',item?.location),composed=field(form,ui("创作时间"),'text',item?.composed_on),released=field(form,ui("发行日期"),'date',item?.released_on),medium=field(form,ui("介质"),'text',item?.medium),edition=field(form,ui("发行版本"),'text',item?.edition);
    let locationEdited=false;location.addEventListener('input',()=>{locationEdited=true;});
    const recordingForm=field(form,ui('录音形态'),'select');options(recordingForm,{'':ui('未指定'),album:ui('整张专辑'),compilation:ui('精选辑')},item?.recording_form||'');
    const releaseForm=field(form,ui('发行形态'),'select');options(releaseForm,{'':ui('未指定'),album:ui('专辑'),compilation:ui('精选辑')},item?.release_form||'');
    const workForm=field(form,ui("作品形态"),'select');options(workForm,{'':ui("独立作品"),'album':ui("专辑"),'collection':ui("作品集"),'folder':ui("作品分组")},item?.work_form||'');
    const tagSelection=picker(form,'tag',item?.tags);const genreBox=el('div');form.append(genreBox);const genreSelection=picker(genreBox,'genre',item?.kind==='work'?item.genres:[],node=>{const seen=new Set();while(node&&!seen.has(node.id)){seen.add(node.id);if(node.music_class)return relationClasses.has(node.music_class)||selectedClasses.has(node.music_class);node=tags.find(t=>t.id===node.parent_id);}return true;});const identityBox=el('div');form.append(identityBox);const identitySelection=picker(identityBox,'identity',item?.identities,node=>!identityRootKind(node)||identityRootKind(node)===kind.value);
    const trackFields=el('div');form.append(trackFields);const disc=field(trackFields,ui("碟号"),'number',item?.disc||1),position=field(trackFields,ui("音轨序号"),'number',item?.position||preset?.position||1),duration=field(trackFields,ui("时长（秒，未知留空）"),'number',item?.duration_seconds);disc.min=position.min=1;disc.max=100;position.max=1000;duration.min=1;
    const relationRoles={work:['composer','arranger','publisher','parent_work'],recording:['work','arranger','conductor','performer','singer','ensemble','parent_recording'],release:['recording','work','arranger','label','publisher','reissue_of'],person:['collaborator'],group:['member','former_member','chief_conductor','suborganization','collaborator'],organization:['member','former_member','suborganization','collaborator'],track:['recording','work','arranger','conductor','performer','singer','ensemble']};
    const targetKinds={composer:['person','group','organization'],arranger:['person','group'],conductor:['person'],performer:['person','group'],singer:['person'],ensemble:['group'],label:['organization'],publisher:['organization','group'],work:['work'],parent_work:['work'],parent_recording:['recording'],recording:['recording'],reissue_of:['release'],member:['person'],former_member:['person'],chief_conductor:['person'],suborganization:['group','organization'],collaborator:['person','group','organization']};
    const relations=el('section',undefined,'music-association-editor'),relationHeading=el('h3'),relationHelp=el('p','','subheading');relations.append(relationHeading,relationHelp);form.append(relations);
    let chosen=(item?.relations||preset?.relations||[]).map(r=>({...r})),activeKind=kind.value;const drafts=new Map([[activeKind,chosen]]);
    const originalRecordingRelations=JSON.stringify(chosen);
    const chosenDetails=el('details',undefined,'music-linked-drawer'),chosenHeading=el('summary'),chosenBox=el('div',undefined,'music-chosen-relations');chosenDetails.open=chosen.length>0&&chosen.length<=6;chosenDetails.append(chosenHeading,chosenBox);relations.append(chosenDetails);
    const role=field(relations,ui("关联类型"),'select'),targetSearch=field(relations,ui("搜索关联档案"),'search'),target=el('div',undefined,'music-association-choices');target.setAttribute('role','group');window.ShirosI18n.attribute(target, 'aria-label', ui("可选关联档案"));relations.append(target);
    const selected=new Map(),selectionKey=(id,credit=role.value)=>credit+'|'+id,pageSize=50;let targetOffset=0,targetSequence=0,targetController,searchTimer;
    const roleTree=el('div',undefined,'music-credit-tree');roleTree.setAttribute('role','tree');window.ShirosI18n.attribute(roleTree, 'aria-label', ui("关联树"));role.parentElement.after(roleTree);role.parentElement.hidden=true;let selectedPart='',contextSequence=0;d.addEventListener('close',()=>contextSequence++);
    async function refreshRoleTree(){
      const seq=++contextSequence;let result;
      try{result=await api('relation-context',{relations:chosen.map(({object_id,role})=>({object_id,role}))});}catch(e){if(d.open&&seq===contextSequence)note(e.message,d);return;}
      if(seq!==contextSequence||!d.open)return;setIdentityCatalogue(result.identity_catalogue);relationClasses=new Set([...result.classes,...(kind.value==='work'?selectedClasses:[])]);genreSelection.refresh();roleTree.replaceChildren();
      function branch(label,entries,host=roleTree,open=false){if(!entries.length)return;const group=el('details');group.open=open||entries.some(([key,part=''])=>role.value===key&&selectedPart===part);group.append(el('summary',label));const leaves=el('div',undefined,'music-credit-leaves');group.append(leaves);for(const [key,part=''] of entries){const b=button(part?window.ShirosI18n.label(part):relationName(key),()=>{role.value=key;selectedPart=part;updateAdd();for(const x of roleTree.querySelectorAll('button')){x.classList.toggle('selected',x===b);x.setAttribute('aria-selected',String(x===b));}window.ShirosI18n.attribute(targetSearch,'placeholder',ui('查找 {0} 的姓名、名称或别名…',part?window.ShirosI18n.label(part):relationName(key)));refreshTargets();},'music-credit-choice');b.setAttribute('role','treeitem');b.setAttribute('aria-selected',String(role.value===key&&selectedPart===part));b.dataset.role=key;b.dataset.part=part;b.classList.toggle('selected',role.value===key&&selectedPart===part);leaves.append(b);}host.append(group);}
      branch(ui("基础关联"),relationRoles[kind.value].filter(key=>!['conductor','performer','singer','ensemble'].includes(key)).map(key=>[key]),roleTree,true);
      if(['recording','track'].includes(kind.value)&&relationClasses.size){branch(ui("演出身份"),[['conductor'],['performer'],['singer'],['ensemble']],roleTree,true);const families=el('details',undefined,'music-instrument-tree');families.open=!!selectedPart;families.append(el('summary',ui("具体演出分工")));for(const [group,parts] of Object.entries(partGroups)){const entries=parts.filter(part=>partClasses[part]?.some(cls=>relationClasses.has(cls))).map(part=>[partRoles[part],part]);branch(window.ShirosI18n.label(group),entries,families);}roleTree.append(families);}
      else if(['recording','track'].includes(kind.value))roleTree.append(el('p',ui("先添加关联作品并选择作品大类，再选择演出身份。"),'taxonomy-help'));
      const leaves=[...roleTree.querySelectorAll('button')];if(!leaves.some(b=>b.dataset.role===role.value&&b.dataset.part===selectedPart)&&leaves.length){role.value=leaves[0].dataset.role;selectedPart=leaves[0].dataset.part;leaves[0].classList.add('selected');updateAdd();refreshTargets();}filterRoles();
    }
    const pager=el('div',undefined,'music-association-pager'),pageLabel=el('span'),previous=button(ui("上一页"),()=>{targetOffset=Math.max(0,targetOffset-pageSize);refreshTargets(false);}),next=button(ui("下一页"),()=>{targetOffset+=pageSize;refreshTargets(false);});pager.append(previous,pageLabel,next);relations.append(pager);
    const pending=el('div',undefined,'music-pending-selection');pending.setAttribute('aria-live','polite');const updateAdd=()=>{window.ShirosI18n.text(add, ui('添加所选关联（{0}）',selected.size));add.disabled=!selected.size;pending.replaceChildren();if(selected.size){pending.append(el('span',ui('待添加 · {0}',selected.size)));for(const [key,entry] of selected)pending.append(button(ui('{0} · {1} ×',entry.performance_role?window.ShirosI18n.label(entry.performance_role):relationName(entry.role),entry.title),()=>{selected.delete(key);updateAdd();if(entry.role===role.value){const check=target.querySelector(`[data-target-id="${entry.id}"]`);if(check)check.checked=false;}},'music-selection-chip'));}else pending.append(el('span',ui('勾选下方条目，再添加到关联。')));};
    const add=button(ui("添加所选关联"),()=>{if(!selected.size)throw new Error(ui("请勾选一个或多个关联档案。"));const limit=kind.value==='track'?50:100;if(chosen.length+selected.size>limit)throw new Error(ui("最多可添加 {0} 条关联。", limit));for(const [,o] of selected){if(!chosen.some(x=>x.object_id===o.id&&x.role===o.role))chosen.push({object_id:o.id,role:o.role,title:o.title,performance_role:o.performance_role});}selected.clear();updateAdd();chosenDetails.open=true;renderChosen();refreshRoleTree();refreshTargets();},'primary-button');relations.append(add);
    const layout=el('div',undefined,'music-association-layout'),rolePane=el('aside',undefined,'music-relation-role-pane'),resultsPane=el('section',undefined,'music-relation-result-pane'),roleSearch=el('input');roleSearch.type='search';window.ShirosI18n.attribute(roleSearch,'placeholder',ui('搜索角色或乐器…'));window.ShirosI18n.attribute(roleSearch,'aria-label',ui('搜索关联角色'));const addBar=el('div',undefined,'music-association-addbar');addBar.append(add);rolePane.append(roleSearch,roleTree);resultsPane.append(targetSearch.parentElement,pending,target,pager,addBar);layout.append(rolePane,resultsPane);relations.insertBefore(layout,chosenDetails);updateAdd();
    function filterRoles(){const query=roleSearch.value.trim().toLocaleLowerCase();for(const b of roleTree.querySelectorAll('button'))b.hidden=!!query&&![b.textContent,b.dataset.part,roles[b.dataset.role]?.source||''].join(' ').toLocaleLowerCase().includes(query);for(const branch of [...roleTree.querySelectorAll('details')].reverse()){branch.hidden=!branch.querySelector('button:not([hidden])');if(query&&!branch.hidden)branch.open=true;}}roleSearch.addEventListener('input',filterRoles);
    function invalidateTargets(){targetSequence++;targetController?.abort();clearTimeout(searchTimer);target.replaceChildren();previous.disabled=next.disabled=true;window.ShirosI18n.text(pageLabel, '');}
    d.addEventListener('close',invalidateTargets);
    function relationName(value){if(value==='work'&&['recording','track'].includes(kind.value))return ui("演奏作品");return roles[value]||value;}
    function renderChosen(){chosenBox.replaceChildren();window.ShirosI18n.text(chosenHeading, ui("已关联 · {0}", chosen.length));chosen.forEach((r,index)=>{const box=el('div',undefined,'music-relation-editor'),head=el('div',undefined,'music-relation-heading');head.append(el('span',ui('{0} · {1}',r.performance_role?window.ShirosI18n.label(r.performance_role):relationName(r.role),r.title)),button(ui("移除"),()=>{chosen.splice(index,1);renderChosen();refreshRoleTree();refreshTargets(false);}));box.append(head);const evidence=el('details'),summary=el('summary',ui("日期与来源"));evidence.append(summary);for(const [key,label,type] of [['started_on',ui("开始日期"),'date'],['ended_on',ui("结束日期"),'date'],['source_text',ui("关系来源"),'text']]){const input=field(evidence,label,type,r[key]);input.addEventListener('input',()=>r[key]=input.value||null);}if(['performer','singer','ensemble'].includes(r.role)&&['recording','track'].includes(kind.value)){const parts=el('details',undefined,'music-chosen-part-tree'),summary=el('summary',r.performance_role?window.ShirosI18n.label(r.performance_role):ui("选择具体分工"));parts.append(summary);parts.append(button(ui("未指定"),()=>{r.performance_role='';window.ShirosI18n.text(summary, ui("选择具体分工"));}));for(const [group,names] of Object.entries(partGroups)){const available=names.filter(name=>partRoles[name]===r.role&&(name===r.performance_role||partClasses[name].some(cls=>relationClasses.has(cls))));if(!available.length)continue;const family=el('details');family.open=available.includes(r.performance_role);family.append(el('summary',window.ShirosI18n.label(group)));const leaves=el('div',undefined,'music-credit-leaves');for(const name of available)leaves.append(button(window.ShirosI18n.label(name),()=>{r.performance_role=name;window.ShirosI18n.text(summary, window.ShirosI18n.label(name));parts.open=false;window.ShirosI18n.text(head.firstChild, ui('{0} · {1}',window.ShirosI18n.label(name),r.title));},'music-credit-choice'));family.append(leaves);parts.append(family);}box.append(parts);} box.append(evidence);chosenBox.append(box);});}
    async function refreshTargets(reset=true){
      invalidateTargets();if(reset)targetOffset=0;updateAdd();const request=targetSequence;targetController=new AbortController();
      try{
        const result=await api('relation-options',{kinds:targetKinds[role.value],relation_role:role.value,id:item?.id||null,query:targetSearch.value.trim(),offset:targetOffset,limit:pageSize},targetController.signal);
        if(request!==targetSequence||!d.open)return;
        for(const o of result.items.filter(o=>o.id!==item?.id)){const label=el('label',undefined,'music-association-choice'),check=el('input');check.type='checkbox';check.value=o.id;const linked=chosen.some(r=>r.object_id===o.id&&r.role===role.value);check.checked=linked||selected.has(selectionKey(o.id));check.disabled=linked;check.dataset.targetId=o.id;label.classList.toggle('already-linked',linked);window.ShirosI18n.attribute(check, 'aria-label', o.title);check.onchange=()=>{if(check.checked)selected.set(selectionKey(o.id),{...o,role:role.value,performance_role:selectedPart});else selected.delete(selectionKey(o.id));updateAdd();};label.append(check,el('span',o.title),el('small',linked?ui('已关联'):kinds[o.kind]));target.append(label);}
        if(!target.childElementCount)target.append(el('p',result.total?ui("本页档案均已关联。"):ui("没有匹配档案；可更换搜索词或先新建档案。"),'taxonomy-help'));
        window.ShirosI18n.text(pageLabel, result.total?`${targetOffset+1}–${Math.min(targetOffset+pageSize,result.total)} / ${result.total}`:ui("0 条"));previous.disabled=targetOffset===0;next.disabled=targetOffset+pageSize>=result.total;pager.hidden=result.total<=pageSize;
      }catch(error){if(error.name!=='AbortError'&&request===targetSequence&&d.open){note(error.message,d);target.append(button(ui("重试关联列表"),()=>refreshTargets(false)));}}
    }
    function configureRelations(){if(activeKind!==kind.value){drafts.set(activeKind,chosen);activeKind=kind.value;chosen=drafts.get(activeKind)||[];drafts.set(activeKind,chosen);}selected.clear();updateAdd();role.replaceChildren();options(role,Object.fromEntries(relationRoles[kind.value].map(key=>[key,relationName(key)])));window.ShirosI18n.text(relationHeading, ({work:ui("作曲、改编与出版"),recording:ui("作品与演出人员"),release:ui("收录与发行资料"),person:ui("合作关系"),group:ui("成员与合作关系"),organization:ui("成员与下属机构"),track:ui("曲目关联")})[kind.value]);window.ShirosI18n.text(relationHelp, kind.value==='person'?ui("团体成员与指挥任职请在相应团体档案中添加，人物详情会显示关联。"):ui("可勾选多个档案并累计添加；同一位音乐家可分别担任不同角色。"));targetSearch.value='';selectedPart='';renderChosen();refreshRoleTree();refreshTargets();}
    role.addEventListener('change',()=>{selectedPart='';selected.clear();updateAdd();refreshTargets();});targetSearch.addEventListener('input',()=>{invalidateTargets();searchTimer=setTimeout(()=>refreshTargets(),250);});
    if(item?.kind==='release'){
      const manager=el('section',undefined,'music-track-editor'),head=el('div',undefined,'music-track-editor-heading'),list=el('div',undefined,'music-track-editor-list');
      head.append(el('h3',ui('已有曲目')),button(ui('新增曲目'),()=>edit(null,{kind:'track',release:item,position:Math.max(0,...item.tracks.filter(t=>t.disc===1).map(t=>t.position))+1},refreshEditor)));manager.append(head,list);release.prepend(manager);
      refreshTrackList=()=>{list.replaceChildren();for(const t of item.tracks){const row=el('div',undefined,'music-track-editor-row'),copy=el('div'),actions=el('div',undefined,'music-track-editor-actions');row.dataset.trackId=t.id;
        copy.append(el('small',`Disc ${t.disc} · ${t.position}`),el('span',t.title));actions.append(button(ui('编辑'),async()=>edit((await api('detail',{id:t.id})).item,{release:item},refreshEditor)),button(ui('移除'),()=>removeReleaseTrack(item,t,refreshEditor),'secondary-button music-track-remove'));row.append(copy,actions);list.append(row);}if(!item.tracks.length)list.append(el('p',ui('暂无曲目'),'taxonomy-help'));};refreshTrackList();
    }
    const setLabel=(input,text)=>{window.ShirosI18n.text(input.parentElement.firstChild, text);window.ShirosI18n.attribute(input, 'aria-label', text);};
    const showField=(input,show)=>{input.parentElement.hidden=!show;input.disabled=!show;};
    const toggle=()=>{const k=kind.value,isRelease=k==='release';showField(workForm,k==='work');showField(recordingForm,k==='recording');showField(releaseForm,isRelease);profileFields.hidden=!['person','group','organization'].includes(k);for(const input of profileFields.querySelectorAll('input'))input.disabled=profileFields.hidden;for(const input of [born,died])showField(input,k==='person');for(const input of [founded,dissolved])showField(input,['group','organization'].includes(k));categories.hidden=k!=='work';for(const x of categories.querySelectorAll('input'))x.disabled=categories.hidden;release.hidden=!isRelease;for(const x of release.querySelectorAll('input,select,textarea'))x.disabled=!isRelease;state.disabled=!isRelease||item?.playback_evidence?.completed===true;identityBox.hidden=!['person','group','organization'].includes(k);identitySelection.refresh();for(const x of identityBox.querySelectorAll('input'))x.disabled=identityBox.hidden;genreBox.hidden=k!=='work';for(const x of genreBox.querySelectorAll('input'))x.disabled=k!=='work';trackFields.hidden=k!=='track';for(const x of trackFields.querySelectorAll('input'))x.disabled=k!=='track';showField(aliases,k!=='track');showField(catalogueInput,['work','release'].includes(k));setLabel(catalogueInput,k==='work'?ui("作品编号（如 Op. / BWV / K.）"):ui("发行目录号"));for(const input of [recorded,location])showField(input,k==='recording');showField(composed,k==='work');showField(recordingHistory,k==='recording');showField(criticalReception,['work','recording','release','track'].includes(k));showField(lyrics,k==='track'||k==='work'&&!workForm.value);for(const input of [released,medium,edition])showField(input,isRelease);showField(roleNames,false);setLabel(roleNames,k==='person'?ui("身份 / 专长（每行一个）"):k==='group'?ui("团体类型（每行一个）"):ui("机构类型（每行一个）"));configureRelations();};workForm.addEventListener('change',()=>showField(lyrics,kind.value==='work'&&!workForm.value));kind.addEventListener('change',toggle);toggle();
    submit(d,form,ui("保存档案"),async()=> {
      title.value=title.value.trim();if(kind.value==='work'&&!selectedClasses.size&&!chosen.some(r=>r.role==='parent_work')&&!item)throw new Error(ui("请先选择作品大类（可多选）。"));if(!title.value)throw new Error(ui("请填写档案名称。"));
      for(const r of chosen)if(r.started_on&&r.ended_on&&r.ended_on<r.started_on)throw new Error(ui("“{0}”的结束日期不能早于开始日期。", r.title));
      const isRelease=kind.value==='release';if(isRelease&&!chosen.some(r=>r.role==='recording')&&!(item?.recording_ids||[]).length&&!item)throw new Error(ui("请先关联此发行收录的录音；Bootleg 也应关联实际录音。"));const tracks=[];
      if(selected.size)throw new Error(ui("还有勾选的关联未添加，请先点击“添加所选关联”。"));
      const relationValues=chosen.map(({object_id,role,started_on,ended_on,source_text,performance_role})=>({object_id,role,started_on:started_on||null,ended_on:ended_on||null,source_text:source_text||'',performance_role:performance_role||''}));
      if(kind.value==='track'){
        const value={title:title.value,disc:Number(disc.value),position:Number(position.value),duration_seconds:duration.value?Number(duration.value):null,relations:relationValues,description:introduction.value,source_notes:sourceNotes.value,lyrics:lyrics.value,critical_reception:criticalReception.value,personal_notes:item?.personal_notes||'',tag_ids:tagSelection()};
        if(item)await api('track-save',{id:item.id,revision:item.revision,release_revision:preset?.release?.revision||null,track:value});
        else await api('save',{id:preset.release.id,revision:preset.release.revision,object:{tracks:[value]}});
        editorChanged=false;if(onSaved)await onSaved();else await after(item?.id||preset.release.id);return;
      }

      const object={kind:kind.value,title:title.value,description:introduction.value,aliases:aliases.value.split('\n').filter(x=>x.trim()),roles:item?.roles||[],recorded_on:kind.value==='recording'?recorded.value||null:null,location:kind.value==='recording'?location.value:'',work_form:kind.value==='work'?workForm.value:'',composed_on:kind.value==='work'?composed.value:'',released_on:isRelease?released.value||null:null,medium:isRelease?medium.value:'',edition:isRelease?edition.value:'',release_year:isRelease&&year.value?Number(year.value):null,barcode:isRelease?barcode.value||null:null,catalogue:['release','work'].includes(kind.value)?catalogueInput.value||null:null,status:isRelease?state.value||null:null,tag_ids:tagSelection(),genre_ids:kind.value==='work'?genreSelection():[],relations:relationValues,tracks};

      if(item&&kind.value==='recording'){if(!locationEdited)delete object.location;if(JSON.stringify(chosen)===originalRecordingRelations)delete object.relations;}
      const isProfile=['person','group','organization'].includes(kind.value);Object.assign(object,{country:isProfile?country.value:'',official_url:isProfile?official.value:'',born_on:kind.value==='person'?born.value||null:null,died_on:kind.value==='person'?died.value||null:null,founded_on:['group','organization'].includes(kind.value)?founded.value:'',dissolved_on:['group','organization'].includes(kind.value)?dissolved.value:''});
      object.recording_form=kind.value==='recording'?recordingForm.value:'';object.release_form=isRelease?releaseForm.value:'';
      object.music_classes=kind.value==='work'?[...selectedClasses]:[];object.identity_ids=['person','group','organization'].includes(kind.value)?identitySelection():[];object.source_notes=sourceNotes.value;object.lyrics=kind.value==='work'&&!workForm.value?lyrics.value:'';object.recording_history=kind.value==='recording'?recordingHistory.value:'';object.critical_reception=['work','recording','release'].includes(kind.value)?criticalReception.value:'';object.personal_notes=item?.personal_notes||'';const result=await api('save',{id:item?.id||null,revision:item?.revision||null,object});editorChanged=false;if(onSaved)await onSaved(result.item);else await after(result.item.id);
    });
  }
  function removeReleaseTrack(release,track,onSaved){
    const {d,form}=dialog(ui('移除曲目'));form.append(el('p',track.title));
    const reason=field(form,ui('移除原因'),'text',ui('调整发行曲目'));reason.required=true;reason.maxLength=2000;
    submit(d,form,ui('确认移除'),async()=>{await api('track-remove',{id:release.id,revision:release.revision,object_ids:[track.id],source_revisions:{[track.id]:track.revision},confirm:true,reason:reason.value});await onSaved();});
  }
  function review(item){const {d,form}=dialog(ui("新增评价 · {0}", item.title));let selected=item.rating_scale===7?item.rating||0:0;const stars=el('div',undefined,'music-rating-stars');window.ShirosI18n.attribute(stars, 'aria-label', ui("七星评分"));const output=el('p');const draw=value=>{[...stars.children].forEach((b,i)=>{window.ShirosI18n.text(b, i<value?'★':'☆');b.setAttribute('aria-pressed',String(i+1===selected));});window.ShirosI18n.text(output, value?ui("{0} / 7 星", value):ui("未评分"));};for(let i=1;i<=7;i++){const b=button('☆',()=>{selected=i;draw(selected);},'music-rating-star');window.ShirosI18n.attribute(b, 'aria-label', ui("{0} 星", i));b.addEventListener('mouseenter',()=>draw(i));b.addEventListener('focus',()=>draw(i));stars.append(b);}stars.addEventListener('mouseleave',()=>draw(selected));stars.addEventListener('focusout',()=>draw(selected));form.append(stars,output,button(ui("取消评分"),()=>{selected=0;draw(0);}));draw(selected);if(item.rating_scale===5&&item.rating)form.append(el('p',ui("历史评价 · {0}/5 星", item.rating)));const comment=field(form,ui("评论（可选）"),'textarea',item.reviews[0]?.comment);submit(d,form,ui("保存评价"),async()=>{await api('review',{id:item.id,revision:item.revision,rating:selected||null,rating_scale:7,comment:comment.value});await after(item.id);});}
  function source(item,onSaved=null){const {d,form}=dialog(ui("添加外部音源"));const url=field(form,ui("音源链接"),'url');url.required=true;const platform=field(form,ui("平台"),'text','external');platform.required=true;submit(d,form,ui("保存音源"),async()=>{await api('source',{id:item.id,revision:item.revision,url:url.value,platform:platform.value});if(onSaved)await onSaved();else await after(item.id);});}
  function importing(){const {d,form}=dialog(ui("导入豆瓣收藏"));const help=el('details');help.append(el('summary',ui("格式")),el('p',ui("每行需要 douban_id、title、status（想听 / 在听 / 听过）；可选 rating（1–5 或空）、comment、marked_at、release_year。JSON 使用数组或 {\"items\": [...]}。首次继承评分；再次导入保留手动评价。")));form.append(help);const file=field(form,ui("CSV / JSON 文件"),'file');file.accept='.csv,.json';const format=field(form,ui("格式"),'select');options(format,{json:'JSON',csv:'CSV'});const content=field(form,ui("也可粘贴内容"),'textarea');let filename='douban.json',previewed='';const preview=el('p');form.append(preview);file.addEventListener('change',guarded(async()=>{const f=file.files[0];if(!f)return;if(f.size>300000)throw new Error(ui("请将大文件拆为每批最多 1000 条、300 KB 的文件。"));filename=f.name;format.value=f.name.toLowerCase().endsWith('.csv')?'csv':'json';content.value=await f.text();}));form.append(button(ui("预览导入"),async()=>{const r=await api('import-preview',{content:content.value,format:format.value,filename});previewed=format.value+'\n'+content.value;window.ShirosI18n.text(preview, ui("已验证 {0} 条：{1}", r.count, r.items.slice(0,5).map(x=>x.object.title).join('、')));}));submit(d,form,ui("确认导入"),async()=>{if(previewed!==format.value+'\n'+content.value)throw new Error(ui("请先预览当前文件。"));const r=await api('import',{content:content.value,format:format.value,filename});await load();return ui("导入完成：新增 {0}，更新 {1}，未变 {2}", r.created, r.updated, r.unchanged);});}
  $('#music-new').addEventListener('click',guarded(()=>edit()));$('#music-import').addEventListener('click',importing);
  $('#music-export').addEventListener('click',guarded(async()=>{const data=await api('export');const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download='shiros-music.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);note(ui("音乐档案已导出"));}));
  function configureLibrary(){$('#music-status').value='';$('#music-search').value='';$('#music-person-filter').value='';for(const id of ['music-date-from','music-date-to']){$('#'+id).value='';$('#'+id).dispatchEvent(new Event('input'));}$('#music-rated-only').checked=$('#music-unrated').checked=false;drawRatingRange();classificationSearch.value='';const permitted=library==='people'?['people','person','group','organization']:[library];for(const option of $('#music-kind').options){option.hidden=!permitted.includes(option.value);option.disabled=option.hidden;}$('#music-kind').value=permitted[0];$('#music-kind').hidden=library!=='people';$('#music-status').hidden=true;$('.music-collections').hidden=library!=='release';$('#music-global-people').hidden=library!=='people';syncLibraryTabs();selectedIdentity=null;selectedGenre=null;selectedTag=null;untagged=false;renderTrees();updateContext(false);}
  function syncListeningTabs(){
    const tabs=$('#music-status-tabs');if(!tabs)return;
    tabs.hidden=!!browseItem||library!=='release'||!$('#music-listening-panel').hidden;
    const status=library==='release'?$('#music-status').value:'';
    for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.listeningStatus===status));
  }
  for(const b of $('#music-status-tabs').children)b.addEventListener('click',guarded(async()=>{
    if(library!=='release')return;
    const status=b.dataset.listeningStatus;cancelListLoad();searchController.cancel();closeDetail();
    browseScope=null;offset=0;$('#music-status').value=status;updateCollections();syncListeningTabs();await load();
  }));
  for(const b of $('#music-tabs').querySelectorAll('button'))b.addEventListener('click',guarded(async()=>{if(library===b.dataset.library&&view==='all'&&!browseItem&&$('#music-listening-panel').hidden)return;const same=library===b.dataset.library,root=same?browseStack[0]:null,previous=snapshot();previous.stack=[...browseStack];if(!same){if(previous.browseScope){previous.browseScope=null;previous.cache=null;}libraryPages.set(library,previous);}resetBrowse();library=b.dataset.library;view='all';offset=0;closeDetail();$('#music-listening-panel').hidden=true;$('.music-library-body').hidden=false;$('.music-toolbar').hidden=false;for(const x of $('#music-tabs').children)x.classList.toggle('active',x===b);configureLibrary();const cached=same?root:libraryPages.get(library);if(cached?.browseScope){cached.browseScope=null;cached.cache=null;}if(freshCache(cached)){browseStack.push(...(cached.stack||[]));restorePage(cached);return;}updateCollections();await load();}));
  const searchController=window.ShirosMusicSearch.attach({input:$('#music-search'),filter:$('#music-person-filter'),api,context:()=>({key:[library,currentKind(),browseItem?.id||'',profileTab||''].join(':'),allowProfiles:!['person','group','organization'].includes(currentKind())&&browseItem?.kind!=='release'}),invalidate:()=>{browseScope=null;listController?.abort();sequence++;pageReady=false;more.hidden=true;},changed:async()=>{offset=0;await load();},onError:error=>note(error.message,$('#music-search'))});
  configureLibrary();
  function updateCollections(){for(const [key,id] of [['featured','music-featured'],['frequent','music-frequent']]){const b=$('#'+id);b.classList.toggle('active',view===key);b.setAttribute('aria-pressed',String(view===key));}$('#music-collection-back').hidden=view==='all';$('#music-kind').disabled=view!=='all';syncToolbar();}
  async function collection(key,status=''){resetBrowse();if(library!=='release'){library='release';configureLibrary();}view=key;offset=0;$('#music-status').value=status;$('#music-search').value='';selectedTag=selectedGenre=selectedIdentity=null;untagged=false;$('#music-person-filter').value='';$('#music-date-from').value=$('#music-date-to').value='';for(const id of ['music-date-from','music-date-to'])$('#'+id).dispatchEvent(new Event('input'));$('#music-rated-only').checked=$('#music-unrated').checked=false;window.ShirosI18n.text($('#music-rating-range'), ui("不限评分"));$('#music-kind').value='release';closeDetail();renderTrees();updateCollections();await load();}
  $('#music-global-people').addEventListener('click',()=>document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'art',target:{panel:'people',from:'music'}}})));
  $('#music-featured').addEventListener('click',guarded(()=>collection(view==='featured'?'all':'featured')));$('#music-frequent').addEventListener('click',guarded(()=>collection(view==='frequent'?'all':'frequent')));$('#music-collection-back').addEventListener('click',guarded(()=>collection('all')));
  for(const id of ['music-date-from','music-date-to']){const input=$('#'+id),wrap=el('div',undefined,'music-month-input'),display=el('span','YYYY/MM','music-month-value');input.before(wrap);wrap.append(display,input,el('span','▦','month-calendar'));const draw=()=>{wrap.dataset.empty=String(!input.value);window.ShirosI18n.text(display,input.value?input.value.replace('-','/'):'YYYY/MM');};input.addEventListener('input',draw);input.addEventListener('change',draw);input.addEventListener('click',()=>{try{input.showPicker();}catch(error){/* Native keyboard editing remains available. */}});draw();}
  function monthBoundary(value,last){if(!value)return null;const [year,month]=value.split('-').map(Number);return `${value}-${last?new Date(Date.UTC(year,month,0)).getUTCDate():'01'}`;}
  const resizeDetail=()=>{const width=$('.music-layout').getBoundingClientRect().width;$('#music-detail').style.setProperty('--detail-width',`${Math.max(innerWidth<=650?180:240,width*(innerWidth<=650?.58:.38)-8)}px`);};new ResizeObserver(resizeDetail).observe($('.music-layout'));resizeDetail();$('#music-detail').inert=true;$('#music-detail').setAttribute('aria-hidden','true');
  function drawRatingRange(){const min=$('#music-rating-min'),max=$('#music-rating-max'),rail=$('.music-dual-range');rail.style.setProperty('--range-start',`${Number(min.value)/7*100}%`);rail.style.setProperty('--range-end',`${Number(max.value)/7*100}%`);min.style.zIndex=Number(min.value)===7?'4':'2';window.ShirosI18n.text($('#music-rating-range'), $('#music-rated-only').checked?ui("{0}–{1} 星", min.value, max.value):$('#music-unrated').checked?ui("未评分"):ui("不限评分"));}
  for(const id of ['music-rating-min','music-rating-max'])$('#'+id).addEventListener('input',()=>{const min=$('#music-rating-min'),max=$('#music-rating-max');if(Number(min.value)>Number(max.value)){if(id==='music-rating-min')min.value=max.value;else max.value=min.value;}$('#music-rated-only').checked=true;$('#music-unrated').checked=false;drawRatingRange();});drawRatingRange();
  for(const id of ['music-rating-min','music-rating-max','music-rated-only','music-unrated'])$('#'+id).addEventListener('change',guarded(async()=>{browseScope=null;if(id==='music-unrated'&&$('#music-unrated').checked)$('#music-rated-only').checked=false;if(id==='music-rated-only'&&$('#music-rated-only').checked)$('#music-unrated').checked=false;if(Number($('#music-rating-min').value)>Number($('#music-rating-max').value)){if(id==='music-rating-max')$('#music-rating-min').value=$('#music-rating-max').value;else $('#music-rating-max').value=$('#music-rating-min').value;}window.ShirosI18n.text($('#music-rating-range'), $('#music-rated-only').checked?ui("{0}–{1} 星", $('#music-rating-min').value, $('#music-rating-max').value):$('#music-unrated').checked?ui("未评分"):ui("不限评分"));drawRatingRange();offset=0;await load();}));
  async function openListening(){
    closeDetail();cancelListLoad();searchController.cancel();const panel=$('#music-listening-panel');panel.hidden=false;$('.music-library-body').hidden=true;$('.music-toolbar').hidden=true;$('#music-rating-filter').hidden=true;syncListeningTabs();syncMusicBreadcrumbs();
    panel.replaceChildren(el('p',ui("正在读取聆听记录…"),'music-empty'));
    const [summary,history]=await Promise.all([api('stats'),api('listening',{limit:100,timezone:'Asia/Shanghai'})]);
    if(panel.hidden)return;
    const returnLibrary=returnToMusicLibrary;
    const heading=el('header',undefined,'music-listening-heading');heading.append(button(ui("返回资料库"),returnLibrary,'secondary-button'));panel.replaceChildren(heading);
    const stats=el('div',undefined,'music-listening-metrics'),s=summary.listening;
    const duration=seconds=>{if(seconds===null||seconds===undefined)return ui("时长未知");const minutes=Math.round(seconds/60);return minutes>=60?ui("{0} 小时 {1} 分钟", Math.floor(minutes/60), minutes%60):ui("{0} 分钟", minutes);};
    for(const [label,value,unit] of [[ui("聆听记录"),s.events,ui("次")],[ui("已知时长"),duration(s.actual_seconds||0),''],[ui("时长待补"),s.events-s.known_duration_events,ui("次")]]){const card=el('section',undefined,'music-listening-metric');card.append(el('span',label),el('strong',String(value)),el('small',unit));stats.append(card);}heading.prepend(stats);
    const layout=el('div',undefined,'music-listening-overview'),period=el('section',undefined,'music-listening-card'),periodHeader=el('div',undefined,'music-listening-section-heading'),tabs=el('div',undefined,'music-listening-period-tabs'),periodRows=el('div',undefined,'music-listening-period-rows');tabs.setAttribute('role','group');window.ShirosI18n.attribute(tabs, 'aria-label', ui("聆听统计周期"));periodHeader.append(el('h3',ui("聆听节奏")),tabs);period.append(periodHeader,periodRows);layout.append(period);
    const showPeriod=key=>{periodRows.replaceChildren();for(const b of tabs.children){b.classList.toggle('active',b.dataset.period===key);b.setAttribute('aria-pressed',String(b.dataset.period===key));}const rows=history[key];if(!rows.length){periodRows.append(el('p',ui("暂无统计"),'music-listening-empty'));return;}const highest=Math.max(...rows.map(row=>Number(row.events)),1);for(const row of rows){const entry=el('div',undefined,'music-listening-period-row'),bar=el('div',undefined,'music-listening-bar');bar.style.setProperty('--listen-width',`${Number(row.events)/highest*100}%`);entry.append(el('time',row.day),bar,el('span',ui("{0} 次 · {1}", row.events, duration(row.actual_seconds))));periodRows.append(entry);}};
    for(const [key,label] of [['daily',ui("日")],['weekly',ui("周")],['monthly',ui("月")]]){const b=button(label,()=>showPeriod(key));b.dataset.period=key;tabs.append(b);}showPeriod('daily');
    const associated=el('section',undefined,'music-listening-card');associated.append(el('h3',ui("关联档案")));const entities=el('div',undefined,'music-listening-entities');for(const row of history.entities){const b=button('',()=>{returnLibrary();return open(row.id);},'music-listening-entity');b.append(el('span',row.title),el('small',ui("{0} 次", row.events)));entities.append(b);}if(!history.entities.length)entities.append(el('p',ui("暂无关联统计"),'music-listening-empty'));for(const [label,rows]of [[ui('关联录音'),history.recordings||[]],[ui('关联作品'),history.works||[]]]){if(!rows.length)continue;entities.append(el('h4',label));for(const row of rows){const b=button('',()=>{returnLibrary();return open(row.id);},'music-listening-entity');b.append(el('span',row.title),el('small',ui('{0} 次',row.events)));entities.append(b);}}associated.append(entities);layout.append(associated);
    const section=el('section',undefined,'music-listening-card music-listening-history'),historyHeader=el('div',undefined,'music-listening-section-heading');historyHeader.append(el('h3',ui("聆听历史")),el('small',ui("按北京时间显示")));section.append(historyHeader);const entries=el('div',undefined,'music-listening-events');section.append(entries);let shown=0;
    const appendHistory=rows=>{for(const row of rows){const b=button('',()=>{returnLibrary();return open(row.object_id);},'music-listening-event'),copy=el('div');copy.append(el('strong',row.title),el('span',[row.synthetic?ui('播放器示例'):({external:ui("外部导入"),manual:ui("手工登记"),playback:ui("真实播放"),unknown:ui("来源未标明")})[row.event_kind]||ui("来源未标明"),row.platform,duration(row.actual_seconds)].filter(Boolean).join(' · ')));b.append(copy,el('time',date(row.started_at)));entries.append(b);}shown+=rows.length;};appendHistory(history.items);
    if(!history.items.length){const empty=el('div',undefined,'music-listening-empty-state');empty.append(el('span','♫','music-listening-symbol'),el('h4',ui("还没有聆听记录")),button(ui("选择录音或专辑"),()=>{returnLibrary();$('#music-tabs button[data-library="recording"]').click();}));entries.append(empty);}
    const more=button(ui("加载更早记录"),async()=>{more.disabled=true;try{const result=await api('listening',{offset:shown,limit:100,timezone:'Asia/Shanghai'});appendHistory(result.items);more.hidden=shown>=s.events||!result.items.length;}finally{more.disabled=false;}});more.hidden=shown>=s.events;section.append(more);const content=el('div',undefined,'music-listening-content');content.append(section,layout);panel.append(content);
  }
  $('#music-listening').addEventListener('click',guarded(openListening));
  $('.music-library-body').addEventListener('click',event=>{if(event.target===$('.music-library-body')||event.target===$('#music-grid')||event.target===$('.music-layout')||event.target===$('.music-layout>div'))closeDetail();});
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || $('#music-view').classList.contains('hidden')
        || document.querySelector('dialog[open],:popover-open')) return;
    if (classifications.contains(event.target) && compactDirectory.matches) {
      event.preventDefault();
      showClassifications(false);
      return;
    }
    if (selectedId) closeDetail();
  });
  for(const id of ['music-kind','music-status','music-person-filter','music-date-from','music-date-to'])$('#'+id).addEventListener('change',guarded(async()=>{browseScope=null;offset=0;await load();}));
  $('#music-prev').addEventListener('click',guarded(async()=>{offset=Math.max(0,offset-24);await load();}));$('#music-next').addEventListener('click',guarded(async()=>{offset+=24;await load();}));
  $('#music-all-tags').addEventListener('click',guarded(async()=>{browseScope=null;selectedTag=null;selectedGenre=null;selectedIdentity=null;untagged=false;offset=0;renderTrees();await load();}));
  $('#music-untagged').addEventListener('click',guarded(async()=>{browseScope=null;selectedTag=null;untagged=true;offset=0;renderTrees();await load();}));
  $('#music-taxonomy-manage').addEventListener('click',guarded(manageTaxonomy));
  document.addEventListener('shiros-music-close',()=>{sortMenu?.hidePopover();suspendedPosition=snapshot();cancelListLoad();browseSequence++;});
  const openMusicView = guarded(async event=>{
    const target=event?.detail;
    if(target){
      suspendedPosition=null;resetBrowse();closeDetail();
      const targetLibrary = target.position?.library || target.library;
      library=['recording','release','work','people'].includes(targetLibrary)?targetLibrary:(target.collection||Object.hasOwn(statuses,target.status)?'release':'recording');
      view='all';offset=0;$('#music-status').value='';configureLibrary();
      syncLibraryTabs();
      $('#music-listening-panel').hidden=true;$('.music-library-body').hidden=false;$('.music-toolbar').hidden=false;
      const hasCollection = ['featured','frequent'].includes(target.collection);
      if (target.position || target.listening || target.id || hasCollection) {
        window.ShirosArtNavigation.set([{label:'音乐'}]);
      } else {
        if (library === 'release' && Object.hasOwn(statuses,target.status)) $('#music-status').value=target.status;
        syncMusicBreadcrumbs();
      }
      const targetSequence=sequence;await loadTags();
      if(targetSequence!==sequence||$('#music-view').classList.contains('hidden'))return;
      if (target.position) {
        const {position, stack} = target;
        const seq = ++browseSequence;
        const item = position.id ? (await api('detail',{id:position.id})).item : null;
        if (seq !== browseSequence) return;
        browseItem = item;
        browseStack.push(...stack);
        restoreFilters(position);
        renderBrowseHeading();
        if (target.listening) { pageReady = false; return openListening(); }
        syncMusicBreadcrumbs();
        return restorePosition(position, seq);
      }
      if (target.listening) return openListening();
      if(target.id){
        await navigate(target.id);
        if(browseItem?.id !== target.id) return;
        if(browseItem.kind === 'recording'){
          const section = target.recordingSection;
          if(section !== profileTab && (['release','work'].includes(section) || (section === 'recordings' && browseItem.child_recording_count))){
            profileTab = section;
            await load();
          }
          if(target.recordingPanel) await open(target.id);
        }
        if(target.edit && ['person','group','organization'].includes(browseItem.kind)) await edit(browseItem);
        return;
      }
      if(hasCollection){await collection(target.collection,target.status);return;}
      updateCollections();await load();return;
    }
const openingSequence=sequence,previous=suspendedPosition||(pageReady?snapshot():null);suspendedPosition=null;syncMusicBreadcrumbs();if(freshCache(previous)){restorePage(previous);return;}try{await api('taxonomy-seed');}catch(e){/* Readers use existing catalogues without write rights. */}await loadTags();if(sequence!==openingSequence)return;if(freshCache(previous))restorePage(previous);else if(previous)await restorePosition(previous);else await load();await stats();});
  document.addEventListener('shiros-music-open', event => {
    const pending = openMusicView(event);
    event.waitUntil?.(pending);
  });

  /* --- Artwork pipeline: deduplicated reads, a bounded cache and viewport-gated loads. --- */
  function imageEvict(id){const entry=imageCache.get(id);if(!entry)return;if(!entry.settled)return;entry.images=entry.images.filter(ref=>ref.deref());if(entry.images.length)return;imageCache.delete(id);const at=imageOrder.indexOf(id);if(at>=0)imageOrder.splice(at,1);if(entry.url)URL.revokeObjectURL(entry.url);}
  function imageRemember(id,entry){imageCache.set(id,entry);imageOrder.push(id);for(const oldest of [...imageOrder]){if(imageCache.size<=IMAGE_CACHE_LIMIT)break;imageEvict(oldest);}}
  function imageSlot(){if(imageSlots>0){imageSlots--;return Promise.resolve();}return new Promise(resolve=>imageWait.push(resolve));}
  function imageRelease(){const next=imageWait.shift();if(next)next();else imageSlots++;}
  function loadArtwork(item,isCurrent=()=>true,variant='card'){
    const id=item.image_id+':'+variant,known=imageCache.get(id);
    if(known){const at=imageOrder.indexOf(id);if(at>=0){imageOrder.splice(at,1);imageOrder.push(id);}return known.promise;}
    const entry={url:'',promise:null,images:[],settled:false};
    entry.promise=(async()=>{await imageSlot();try{
      if(!isCurrent())throw new DOMException('Artwork left the active page','AbortError');
      const response=await fetch('/ui-api/music/image-read',{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify({id:item.image_id,image_variant:variant})});
      if(!response.ok)throw new Error(ui("图片加载失败"));
      const blob=await response.blob();if(!blob.size)throw new Error(ui("图片加载失败"));
      entry.url=URL.createObjectURL(blob);return entry.url;
    }finally{entry.settled=true;imageRelease();}})();
    imageRemember(id,entry);entry.promise.catch(()=>{if(imageCache.get(id)===entry){imageCache.delete(id);const at=imageOrder.indexOf(id);if(at>=0)imageOrder.splice(at,1);}});return entry.promise;
  }
  function fillArtwork(host,item){cover(item,false,()=>host.isConnected).then(loaded=>{if(host.isConnected)host.replaceWith(loaded);}).catch(()=>{});}
  function watchArtwork(host,item){
    host.__musicRow=item;
    if(!artworkObserver)artworkObserver=new IntersectionObserver(entries=>{
      for(const entry of entries){if(!entry.isIntersecting)continue;const row=entry.target;artworkObserver.unobserve(row);if(row.__musicRow)fillArtwork(row,row.__musicRow);}
    },{root:listHost,rootMargin:'200px'});
    artworkObserver.observe(host);
  }
  function gridRowId(node){return node?.dataset?.musicId||node?.querySelector?.('[data-music-id]')?.dataset?.musicId||null;}

  /* --- Hover prefetch: 160 ms pointer intent, one request per card, budgeted per page. --- */
  const PREFETCH_BUDGET=6;let prefetchBudget=PREFETCH_BUDGET;
  function resetPrefetchBudget(){prefetchBudget=PREFETCH_BUDGET;}
  function warm(promise){if(promise&&typeof promise.catch==='function')promise.catch(()=>{});}
  function prefetchCard(item){
    if(item.kind==='recording')return prepareReleaseList(item);
    if(['person','group','organization'].includes(item.kind))return null;
    if(['release','work'].includes(item.kind))return prepareDocument(item);
    return null;
  }
  function schedulePrefetch(card,item){
    let timer=0,warmed=false;const cancel=()=>{if(timer){clearTimeout(timer);timer=0;}};
    const prepare=()=>{if(warmed||!card.isConnected||prefetchBudget<=0)return;warmed=true;prefetchBudget--;warm(prefetchCard(item));};
    card.addEventListener('pointerenter',()=>{if(timer||warmed||prefetchBudget<=0)return;timer=setTimeout(()=>{timer=0;prepare();},160);});
    card.addEventListener('pointerleave',cancel);card.addEventListener('blur',cancel);
    card.addEventListener('focus',prepare,{once:true});
  }

  /* --- Identity badges: people, groups and organizations share one chip. The taxonomy
     root kind and the full path stay as data, so no class grows a style of its own. --- */
  function identityBadge(identity){const badge=el('span',window.ShirosI18n.label(identity.name));const root=identityRootKind(identity);if(identity.id)badge.dataset.identityId=identity.id;if(root)badge.dataset.identityKind=root;if(identity.derived||identity.derived_only)badge.dataset.identityDerived='true';const path=nodePath(identity,true);if(path)window.ShirosI18n.attribute(badge,'title',path);return badge;}
  function identityRootKind(node){const seen=new Set();while(node?.parent_id&&!seen.has(node.id)){seen.add(node.id);node=tags.find(tag=>tag.id===node.parent_id);}return ({'音乐家':'person','团体':'group','机构':'organization'})[node?.name]||'';}

  /* --- Lifecycle: preview a merge, confirm it, or archive / delete one record. --- */
  // Every lifecycle call body is built here so a rename in MusicRequest is a one-line change.
  // id is the surviving record, object_ids are absorbed or removed, confirm must be explicitly true.
  const LIFECYCLE_MESSAGES = {'music.archive_reason_required':ui("归档需要填写原因。"),'music.archive_in_use':ui("这份档案仍被其他档案引用，请先解除关联再归档。"),'music.merge_required':ui("请选择要合并的档案。"),'music.merge_target_in_sources':ui("目标档案不能同时是要并入的档案。"),'music.merge_kind_mismatch':ui("只有同类型档案可以合并。"),'music.merge_work_form_mismatch':ui("作品形态不同，不能合并：专辑、作品集与独立作品无法互相吸收。"),'music.merge_class_mismatch':ui("两份档案的大类不同，不能合并；请先确认作品大类。"),'music.merge_identity_conflict':ui("人物 / 组织资料冲突，不能合并；请先核对生卒、成立或解散时间。"),'music.merge_release_mismatch':ui("两份曲目属于不同发行，不能合并。"),'music.merge_track_position_conflict':ui("碟号与音轨序号冲突，请调整后再合并。"),'music.merge_collection_membership':ui("收藏成员关系存在差异，请核对合并预览。"),'music.merge_grouped_recording_history':ui("整张录音的分组历史不同，不能合并。"),'music.merge_image_conflict':ui("两份档案都有图片，请核对合并后保留的图片。"),'music.merge_token_required':ui("请先预览合并结果再确认。"),'music.merge_token_conflict':ui("预览已过期，请重新预览后再合并。"),'music.merge_stale_preview':ui("档案在预览后发生了变化，请重新预览。"),'music.merge_reason_required':ui("合并需要填写原因。"),'music.confirmation_required':ui("这份操作需要明确确认后才会执行。"),'music.delete_required':ui("删除需要选择档案并填写原因。"),'music.delete_in_use':ui("这份档案仍被其他档案引用，请先解除关联再删除。"),'music.delete_personal_history':ui("这份档案带有我的评分、聆听或收藏记录，不能删除；可以改为归档。"),'music.delete_confirm_required':ui("请输入“删除”以确认。")};
  for(const [code,text] of Object.entries(LIFECYCLE_MESSAGES))messages[code]=text;
  messages['music.identity_kind_mismatch']=ui("这个身份分类不适用于当前档案类型，请选择对应的人物、团体或机构分类。");
  messages['music.restore_reason_required']=ui("恢复归档需要填写原因。");
  messages['music.not_archived']=ui("这份档案当前未归档，请刷新资料库。");
  messages['music.restore_requires_backup']=ui("这份档案已并入其他档案，需要从备份恢复。");
  const lifecycleKinds=['work','recording','release','person','group','organization'];
  const transferLabels={relations_out:ui("对外关联"),relations_in:ui("被引用关联"),relation_duplicates:ui("重复关联"),tracks:ui("曲目"),tracks_renumbered:ui("需重新编号曲目"),reviews:ui("评价"),memberships:ui("收藏"),listening:ui("聆听记录"),playback_sources:ui("音源"),tags:ui("标签"),genres:ui("风格"),identities:ui("身份"),child_recordings:ui("子录音"),images:ui("图片")};
  function lifecyclePayload(action,item,extra={}){
    if(action==='archive')return {object_ids:[item.id],source_revisions:{[item.id]:item.revision},reason:extra.reason||'',confirm:true};
    if(action==='delete')return {object_ids:[item.id],source_revisions:{[item.id]:item.revision},reason:extra.reason||'',confirm:true};
    if(action==='unarchive')return {object_ids:[item.id],reason:extra.reason||'',confirm:true};
    if(action==='merge-preview')return {id:extra.targetId||null,object_ids:[item.id],renumber_tracks:false};
    return {id:extra.targetId||null,object_ids:[item.id],source_revisions:extra.sourceRevisions||{[item.id]:item.revision},renumber_tracks:false,reason:extra.reason||'',token:extra.token||'',confirm:true};
  }
  function lifecyclePanel(item){
    if(!lifecycleKinds.includes(item.kind))return null;
    const panel=el('details',undefined,'music-lifecycle');
    panel.append(el('summary',ui("更多操作")),el('p',ui("归档会从资料库隐藏这份档案；合并会把内容并入另一份档案；删除为逻辑删除，保留审计记录与删除标记。三种操作都会写入历史。"),'music-lifecycle-note'));
    const row=el('div',undefined,'music-lifecycle-actions');
    row.append(button(ui("合并到其他档案…"),()=>mergePreview(item)),button(ui("归档"),()=>archiveItem(item)),button(ui("删除"),()=>deleteItem(item),'secondary-button music-lifecycle-danger'));
    panel.append(row);return panel;
  }
  function redirectNotice(item){
    const redirect=item.lifecycle_redirect;if(!redirect)return null;
    const banner=el('p',undefined,'music-lifecycle-note');
    banner.append(el('strong',ui("旧链接已指向这份档案")),el('span',ui("{0} · {1}", redirect.action==='deleted'?ui("已删除"):ui("已合并"), redirect.reason||ui("未记录原因"))));
    return banner;
  }
  async function afterLifecycle(item){
    closeDetail();
    if(browseItem?.id===item.id){resetBrowse();browseItem=null;profileTab=null;renderBrowseHeading();}
    await load();
  }
  function mergeTargetPicker(form,item,onChange){
    const chosen={id:null,title:''};let lookupSequence=0,lookupController=null,timer;
    const owner=form.closest('dialog');owner.addEventListener('close',()=>{lookupSequence++;lookupController?.abort();clearTimeout(timer);});
    const search=field(form,ui("查找目标档案"),'search');
    const results=el('div',undefined,'music-merge-picker');results.setAttribute('role','listbox');window.ShirosI18n.attribute(results,'aria-label',ui("可合并的目标档案"));
    async function draw(){
      const request=++lookupSequence;lookupController?.abort();lookupController=new AbortController();
      results.replaceChildren(el('p',ui("正在查找…"),'taxonomy-help'));
      let response;try{response=await api('list',{kind:item.kind,kinds:[],query:search.value.trim(),limit:20,offset:0,view:'all',cross_library:false},lookupController.signal);}catch(error){if(error.name!=='AbortError'&&request===lookupSequence&&owner.open)results.replaceChildren(el('p',error.message,'taxonomy-help'));return;}
      if(request!==lookupSequence||!owner.open)return;
      const rows=(response.items||[]).filter(row=>row.id!==item.id);results.replaceChildren();
      if(!rows.length)results.append(el('p',ui("没有匹配的档案。"),'taxonomy-help'));
      for(const row of rows){
        const choice=button('',()=>{chosen.id=row.id;chosen.title=row.title;for(const other of results.children){const active=other===choice;other.classList?.toggle('selected',active);other.setAttribute?.('aria-selected',String(active));}if(onChange)onChange();},'music-merge-choice');
        choice.setAttribute('role','option');choice.setAttribute('aria-selected','false');choice.append(el('span',row.title),el('small',kinds[row.kind]||row.kind));results.append(choice);
      }
    }
    search.addEventListener('input',()=>{lookupSequence++;lookupController?.abort();chosen.id=null;chosen.title='';if(onChange)onChange();results.replaceChildren();clearTimeout(timer);timer=setTimeout(()=>draw().catch(()=>{}),200);});
    form.append(search,el('p',ui("选择合并后保留的档案；当前档案的关联与历史会并入其中。"),'music-lifecycle-note'),results);
    draw().catch(()=>{});return chosen;
  }
  function mergePreview(item){
    const {d,form}=dialog(ui("合并档案 · {0}", item.title));
    form.append(el('p',ui("先预览两侧的档案数量，确认后当前档案并入目标档案。"),'music-lifecycle-note'));
    const preview=el('div',undefined,'music-merge-preview');preview.hidden=true;
    let previewed='',token='',blocked=false,sourceRevisions={},previewSequence=0,previewController=null;
    const reset=()=>{previewSequence++;previewController?.abort();previewed='';token='';blocked=false;sourceRevisions={};preview.hidden=true;preview.replaceChildren();};
    d.addEventListener('close',reset);
    const chosen=mergeTargetPicker(form,item,reset);
    form.append(preview);
    const reason=field(form,ui("合并原因"),'text');reason.required=true;
    form.append(button(ui("预览合并"),async()=>{
      if(!chosen.id)throw new Error(LIFECYCLE_MESSAGES['music.merge_required']);
      const targetId=chosen.id;reset();const request=previewSequence;previewController=new AbortController();
      const data=await api('merge-preview',lifecyclePayload('merge-preview',item,{targetId}),previewController.signal);
      if(!d.open||request!==previewSequence||chosen.id!==targetId)return;
      const plan=data?.preview||{};previewed=targetId;token=data?.token||plan.token||'';blocked=Boolean(data?.blocking||plan.blocking||(plan.conflicts||[]).some(conflict=>conflict.blocking));
      sourceRevisions=Object.fromEntries((plan.sources||[]).filter(source=>source.id&&Number.isInteger(source.revision)).map(source=>[source.id,source.revision]));
      preview.hidden=false;preview.replaceChildren();
      preview.append(el('p',ui("并入 {0}",(plan.target||{}).title||chosen.title)));
      for(const source of plan.sources||[])preview.append(el('p',ui("来自 {0} · {1}", source.title||'', kinds[source.kind]||source.kind||'')));
      const counts=Object.entries(plan.transfer||{}).filter(([,value])=>typeof value==='number'&&value>0);
      if(counts.length){const table=el('table'),head=el('tr');head.append(el('th',ui("并入内容")),el('th',ui("数量")));table.append(head);
        for(const [key,value] of counts){const row=el('tr');row.append(el('td',transferLabels[key]||key),el('td',String(value)));table.append(row);}preview.append(table);
      }else preview.append(el('p',ui("没有需要转移的内容。")));
      for(const conflict of plan.conflicts||[]){if(!conflict||typeof conflict!=='object')continue;const code=String(conflict.code||'');preview.append(el('p',ui("{0} · {1}", ui("{0} · {1}",conflict.blocking?ui("阻塞"):ui("提示"),code?messages[code]||code:ui("冲突")), conflict.field||''),'music-merge-conflict'+(conflict.blocking?' blocking':'')));}
      preview.append(el('p',blocked?ui("存在阻塞合并的冲突，请先处理后再确认。"):ui("两侧档案可以合并。"),'music-merge-verdict'));
    },'secondary-button'));
    submit(d,form,ui("确认合并"),async()=>{
      if(!chosen.id)throw new Error(LIFECYCLE_MESSAGES['music.merge_required']);
      if(previewed!==chosen.id||!token)throw new Error(LIFECYCLE_MESSAGES['music.merge_token_required']);
      if(blocked)throw new Error(ui("存在阻塞合并的冲突，请先处理后再确认。"));
      const result=await api('merge-commit',lifecyclePayload('merge-commit',item,{targetId:chosen.id,reason:reason.value.trim(),token,sourceRevisions}));
      await afterLifecycle(item);
      return result?.duplicate?ui("这次合并已经执行过了。"):ui("已并入 {0}", chosen.title);
    });
  }
  function archiveItem(item){
    const {d,form}=dialog(ui("归档档案 · {0}", item.title));
    form.append(el('p',ui("归档会从资料库隐藏这份档案，历史仍然保留；若仍被其他档案引用，需要先解除关联。"),'music-lifecycle-note'));
    const reason=field(form,ui("归档原因"),'text');reason.required=true;
    submit(d,form,ui("确认归档"),async()=>{
      const result=await api('archive',lifecyclePayload('archive',item,{reason:reason.value.trim()}));
      const kept=Object.values(result?.protected||{}).some(value=>typeof value==='number'&&value>0);
      await afterLifecycle(item);
      showArchiveRecovery(item);
      return kept?ui("已归档 {0} 份档案；我的评分、收藏与聆听记录仍然保留。",result?.archived??1):ui("已归档 {0} 份档案", result?.archived??1);
    });
  }
  let archiveRecovery=null;
  function showArchiveRecovery(item){
    archiveRecovery?.remove();
    const bar=el('section',undefined,'music-archive-recovery');archiveRecovery=bar;bar.setAttribute('aria-label',String(ui("恢复归档")));
    bar.append(el('span',ui("已归档 · {0}",item.title)),button(ui("恢复归档"),()=>{
      const {d,form}=dialog(ui("恢复归档 · {0}",item.title));
      form.append(el('p',ui("恢复后，这份档案会重新显示在资料库，原有资料与历史保留。"),'music-lifecycle-note'));
      const reason=field(form,ui("恢复原因"),'text');reason.required=true;
      submit(d,form,ui("确认恢复"),async()=>{
        const result=await api('unarchive',lifecyclePayload('unarchive',item,{reason:reason.value.trim()}));
        bar.remove();if(archiveRecovery===bar)archiveRecovery=null;
        await load();return ui("已恢复 {0} 份档案",result?.restored??1);
      });
    }));listHost.prepend(bar);
  }
  function deleteItem(item){
    const {d,form}=dialog(ui("删除档案 · {0}", item.title));
    form.append(el('p',ui("删除会将这份档案标记为已删除，并保留审计记录与删除标记；带有我的评分或聆听记录的档案请使用归档。"),'music-lifecycle-note'));
    const reason=field(form,ui("删除原因"),'text');reason.required=true;
    const confirmation=field(form,ui("输入“{0}”以确认", String(ui("删除"))),'text');confirmation.autocomplete='off';
    submit(d,form,ui("确认删除"),async()=>{
      if(confirmation.value.trim()!==String(ui("删除")))throw new Error(messages['music.delete_confirm_required']);
      const result=await api('delete',lifecyclePayload('delete',item,{reason:reason.value.trim()}));
      await afterLifecycle(item);
      return ui("已删除 {0} 份档案", result?.deleted??1);
    },'danger-button');
  }

})();

