'use strict';
const el = id => document.getElementById(id);
const sessionKey = 'shiros-private-session';
let previewUrl, generation = 0;
let loginPending = null;
function clearPreview(){
  el('preview').replaceChildren();
  if(previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
}
function lock(){
  generation++; forgetCollection();
  for(const form of document.forms) form.reset();
  el('items').replaceChildren(); el('space').hidden = true; el('login').hidden = false;
  el('status').textContent = '';
}
function encode(bytes){
  let value = '';
  for(let i=0;i<bytes.length;i+=8192) value += String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(value);
}
async function api(path, payload, loginHeaders){
  const epoch = generation;
  const token = localStorage.getItem(sessionKey);
  const auth = loginHeaders || (token ? {'X-Private-Session':token} : {});
  const r = await fetch('/private-owner/'+path,{method:'POST',credentials:'omit',cache:'no-store',
    headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify(payload ?? null)});
  if(epoch !== generation) throw new Error('空间已锁定');
  if(r.status===403){
    if(!loginHeaders && token === localStorage.getItem(sessionKey)) localStorage.removeItem(sessionKey);
    lock();
    throw new Error(loginHeaders ? '密码或小时密钥有误' : '登录已退出');
  }
  if(r.status===409) throw new Error('此记录已更新，请重新打开后编辑');
  if(!r.ok) throw new Error('操作失败');
  const result = await r.json();
  if(epoch !== generation) throw new Error('空间已锁定');
  return result;
}
function handle(element,event,fn){
  element.addEventListener(event,async e=>{
    e.preventDefault();
    try{el('status').textContent='';await fn();}catch(err){el('status').textContent=err.message;}
  });
}
const sections = {
  profile:{title:'个人档案', short:'档案', add:'新建档案', singular:'份档案'},
  secrets:{title:'秘密手记', short:'手记', add:'写秘密', singular:'篇手记'},
  gallery:{title:'私人画廊', short:'画廊', add:'添加画作', singular:'幅画作'},
  files:{title:'私密文件', short:'文件', add:'存入文件', singular:'份文件'},
  passwords:{title:'密码夹', short:'密码', add:'添加账号', singular:'个账号'}
};
const schemas = {
  profile:[['name','姓名'],['gender','性别'],['phone','手机号','tel'],['identity','证件类型及号码','textarea'],['history','完整履历','textarea'],['notes','补充信息','textarea']],
  secrets:[['name','标题'],['body','正文','textarea']],
  passwords:[['name','服务名称'],['account','登录账号'],['url','登录地址'],['password','密码','password'],['notes','备注','textarea']]
};
let active='secrets', entries=[], page=1, category='', editing=null, renderId=0, viewId=0;
let viewing=null;
const perPage=12;
const thumbs=new Set();
function node(tag,text){
  const n=document.createElement(tag);
  if(text!==undefined)n.textContent=text;
  return n;
}
function actionButton(text,fn){
  const b=node('button',text);b.type='button';handle(b,'click',fn);return b;
}
function imageUrl(result){
  const bytes=Uint8Array.from(atob(result.data),c=>c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes],{type:result.mime}));
}
function closeEditor(){
  editing=null;el('editor').reset();el('fields').replaceChildren();el('editor').hidden=true;
}
function closeViewer(restoreFocus=false){
  const previous=viewing;
  viewing=null;
  viewId++;if(el('viewer').open)el('viewer').close();
  clearPreview();el('view-title').textContent='';el('view-actions').replaceChildren();
  el('view-position').textContent='';el('view-navigation').hidden=true;
  if(restoreFocus && previous){
    const tile=Array.from(el('items').children).find(row=>row.dataset.itemId===previous.id);
    tile?.focus();
  }
}
function releaseTiles(){
  renderId++;for(const url of thumbs)URL.revokeObjectURL(url);thumbs.clear();
}
function forgetCollection(){
  entries=[];category='';page=1;active='secrets';releaseTiles();closeViewer();closeEditor();
  el('category').replaceChildren();el('count').textContent='';el('page-number').textContent='';
}
function field(key,label,type='text',value='',required=false){
  const box=node('label',label);
  const input=node(type==='textarea'?'textarea':'input');
  if(type!=='textarea')input.type=type;
  input.name=key;input.required=required;input.autocomplete='off';
  if(type!=='file')input.value=value??'';
  if(key==='name')input.maxLength=255;
  if(key==='folder')input.maxLength=180;
  box.append(input);el('fields').append(box);return input;
}
function openEditor(item=null,data={}){
  closeViewer();closeEditor();editing=item;
  el('editor-title').textContent=item?'编辑'+sections[active].title:sections[active].add;
  if(schemas[active]){
    for(const [key,label,type] of schemas[active]){
      field(key,label,type,key==='name'?item?.name:data[key],key==='name'||(active==='secrets'&&key==='body'));
    }
  }else{
    if(item)field('name',active==='gallery'?'画作名称':'文件名称','text',item.name,true);
    field('folder',active==='gallery'?'分类':'文件夹路径','text',item?.folder??category);
    if(item){el('editor').hidden=false;el('fields').querySelector('input').focus();return;}
    const files=field('file',active==='gallery'?'图片（每幅最大 12 MiB）':'文件（每份最大 12 MiB）','file','',true);
    files.multiple=true;if(active==='gallery')files.accept='image/jpeg,image/png,image/webp,image/avif,image/gif';
  }
  el('editor').hidden=false;el('fields').querySelector('input,textarea').focus();
}
async function refresh(){
  entries=await api('list');render();
}
function filtered(){
  const list=entries.filter(item=>item.section===active && (!category || item.folder===category));
  if(active==='gallery')list.sort((a,b)=>a.folder.localeCompare(b.folder)||a.name.localeCompare(b.name,undefined,{numeric:true}));
  return list;
}
function render(){
  releaseTiles();
  const epoch=renderId;
  el('sections').replaceChildren(...Object.entries(sections).map(([key,section])=>{
    const b=actionButton('',()=>{
      active=key;page=1;category='';closeViewer();closeEditor();render();
      el('sections').querySelector('[aria-pressed="true"]').focus();
    });
    const full=node('span',section.title),short=node('span',section.short);
    full.className='section-full';short.className='section-short';b.append(full,short);
    b.setAttribute('aria-label',section.title);
    b.setAttribute('aria-pressed',String(key===active));return b;
  }));
  const group=sections[active], hasFolders=['gallery','files'].includes(active);
  el('section-title').textContent=group.title;el('add').textContent=group.add;
  el('collection-filter').hidden=!hasFolders;
  const categories=[...new Set(entries.filter(i=>i.section===active&&i.folder).map(i=>i.folder))].sort();
  if(!categories.includes(category))category='';
  el('filter-label').textContent=active==='files'?'文件夹':'画集';
  el('category').replaceChildren(new Option(active==='files'?'全部文件夹':'全部画集',''),...categories.map(c=>new Option(c,c)));
  el('category').value=category;
  const rows=filtered(),pages=Math.max(1,Math.ceil(rows.length/perPage));
  page=Math.min(page,pages);
  el('count').textContent=rows.length+' '+group.singular;
  el('items').className=active==='gallery'?'gallery-grid':'records';
  el('items').replaceChildren();
  const tiles=[];
  for(const item of rows.slice((page-1)*perPage,page*perPage)){
    const button=actionButton('',()=>showItem(item));button.className='entry';button.dataset.itemId=item.id;
    if(active==='gallery'){
      const img=node('img');img.alt='';img.draggable=false;
      button.append(img);tiles.push([item,img]);
    }
    button.append(node('strong',item.name));
    if(item.folder)button.append(node('small',item.folder));
    el('items').append(button);
  }
  if(!rows.length)el('items').append(node('p','此处暂无内容'));
  el('pager').hidden=pages<=1;el('prev').disabled=page<=1;el('next').disabled=page>=pages;
  el('page-number').textContent=page+' / '+pages;
  async function loadTiles(){
    while(tiles.length && epoch===renderId){
      const [item,img]=tiles.shift();
      try{
        const result=await api('thumbnail/'+item.id);
        if(epoch===renderId && result.format==='image'){
          const url=imageUrl(result);thumbs.add(url);img.src=url;
        }
      }catch(error){if(epoch===renderId)el('status').textContent=error.message;}
    }
  }
  for(let i=0;i<3;i++)loadTiles();
}
async function showItem(item){
  const epoch=++viewId;
  const focused=document.activeElement;
  if(el('view-actions').contains(focused))el('close-view').focus();
  viewing=item;clearPreview();el('view-actions').replaceChildren();
  el('view-title').textContent=item.name;el('preview').textContent='正在读取…';
  const isGallery=item.section==='gallery';
  el('view-navigation').hidden=!isGallery;
  el('view-position').textContent='';
  el('close-view').textContent=isGallery?'返回画廊':'关闭';
  if(isGallery){
    const list=filtered(),index=list.findIndex(entry=>entry.id===item.id);
    el('view-position').textContent=(category || '全部画集')+' · '+(index+1)+' / '+list.length;
    el('view-prev').disabled=index<=0;el('view-next').disabled=index>=list.length-1;
    if(focused===el('view-next') && focused.disabled)el('view-prev').focus();
    if(focused===el('view-prev') && focused.disabled)el('view-next').focus();
  }
  if(!el('viewer').open)el('viewer').showModal();
  let result;
  try{result=await api('read/'+item.id);}
  catch(error){if(epoch===viewId)el('preview').textContent=error.message;return;}
  if(epoch!==viewId)return;
  el('preview').replaceChildren();
  let data={};
  if(result.format==='image'){
    previewUrl=imageUrl(result);const img=node('img');img.alt=item.name;img.draggable=false;img.src=previewUrl;el('preview').append(img);
  }else if(result.format==='text'){
    if(['profile','passwords'].includes(item.section)){
      data=JSON.parse(result.text);const list=node('dl');
      for(const [key,label] of schemas[item.section]){
        if(key==='name'||!data[key])continue;
        list.append(node('dt',label));const value=node('dd');
        if(key==='password'){
          let shown=false;const mask=node('span','••••••••');
          const toggle=actionButton('显示',()=>{shown=!shown;mask.textContent=shown?data[key]:'••••••••';toggle.textContent=shown?'隐藏':'显示';});
          value.append(mask,toggle);
        }else value.textContent=data[key];
        list.append(value);
      }
      el('preview').append(list);
    }else{
      data={body:result.text};el('preview').append(node('pre',result.text));
    }
  }else el('preview').textContent='已加密保存。此格式暂不支持预览。';
  el('view-actions').append(actionButton(schemas[item.section]?'编辑':'整理',()=>openEditor(item,data)));
  el('view-actions').append(actionButton('删除',async()=>{
    if(confirm('删除「'+item.name+'」？')){await api('delete/'+item.id);closeViewer();await refresh();}
  }));
}
function stepGallery(offset){
  if(viewing?.section!=='gallery')return;
  const list=filtered(),next=list.findIndex(entry=>entry.id===viewing.id)+offset;
  if(!list[next])return;
  const nextPage=Math.floor(next/perPage)+1;
  if(page!==nextPage){page=nextPage;render();}
  return showItem(list[next]);
}
handle(el('editor'),'submit',async()=>{
  const form=el('editor'),values=new FormData(form),section=active,item=editing;
  const save=form.querySelector('button.primary');
  if(save.disabled)return;
  save.disabled=true;
  try{
    if(schemas[section]){
      const content=section==='secrets'?values.get('body'):JSON.stringify(Object.fromEntries(values));
      await api('save',{section,name:values.get('name'),mime:section==='secrets'?'text/plain':'application/json',
        data:encode(new TextEncoder().encode(content)),...(item?{id:item.id,revision:item.revision}:{})});
    }else if(item){
      await api('organize/'+item.id,{name:values.get('name'),mime:item.mime,data:'',folder:values.get('folder').trim(),revision:item.revision});
    }else{
      const files=values.getAll('file');
      if(files.some(f=>f.size>12*1024*1024))throw Error('单个文件超过 12 MiB');
      for(const file of files){
        await api('save',{section,name:file.name,folder:values.get('folder').trim(),mime:file.type||'application/octet-stream',
          data:encode(new Uint8Array(await file.arrayBuffer()))});
      }
    }
    closeEditor();await refresh();
  }finally{save.disabled=false;}
});
handle(el('add'),'click',()=>openEditor());
handle(el('cancel'),'click',closeEditor);
handle(el('close-view'),'click',()=>closeViewer(true));
handle(el('view-prev'),'click',()=>stepGallery(-1));
handle(el('view-next'),'click',()=>stepGallery(1));
el('viewer').addEventListener('cancel',e=>{e.preventDefault();closeViewer(true);});
el('viewer').addEventListener('keydown',event=>{
  if(viewing?.section!=='gallery' || event.ctrlKey || event.altKey || event.metaKey)return;
  if(event.key!=='ArrowLeft' && event.key!=='ArrowRight')return;
  event.preventDefault();stepGallery(event.key==='ArrowLeft'?-1:1);
});
el('category').onchange=()=>{category=el('category').value;page=1;render();};
el('prev').onclick=()=>{page--;render();};el('next').onclick=()=>{page++;render();};
for(const event of ['copy','cut','dragstart','contextmenu']){
  document.addEventListener(event,e=>{if(!el('space').hidden)e.preventDefault();},true);
}
document.addEventListener('keydown',e=>{
  if(!el('space').hidden && (e.ctrlKey||e.metaKey) && ['c','x','s','p'].includes(e.key.toLowerCase()))e.preventDefault();
});

async function openSpace(){
  await refresh();
  el('login').reset();el('login').hidden=true;el('space').hidden=false;
}
async function signOut(){
  if(loginPending) await loginPending.catch(()=>{});
  const token = localStorage.getItem(sessionKey);
  if(token){
    await api('logout');
    if(localStorage.getItem(sessionKey)===token) localStorage.removeItem(sessionKey);
  }
  lock();
}
function restore(){
  if(localStorage.getItem(sessionKey)){
    openSpace().catch(error=>{el('status').textContent=error.message;});
  }
}
handle(el('login'),'submit',async()=>{
  if(loginPending) return;
  const headers={'X-Passwd':encode(new TextEncoder().encode(el('passwd').value)),'X-PassKey':el('key').value};
  const button=el('login').querySelector('button');
  button.disabled=true;
  loginPending=(async()=>{
    const result=await api('login',null,headers);
    localStorage.setItem(sessionKey,result.session);
    await openSpace();
  })();
  try{await loginPending;}finally{loginPending=null;button.disabled=false;}
});
handle(el('lock'),'click',signOut);
window.addEventListener('pagehide',lock);
window.addEventListener('pageshow',restore);
window.addEventListener('storage',event=>{
  if(event.key===sessionKey || event.key===null){
    lock();restore();
  }
});
const exitLink = el('exit');
const hasWorkbenchSession = Boolean(sessionStorage.getItem('shiros-token'));
if (!hasWorkbenchSession) {
  exitLink.lastChild.textContent = ' 退出私人空间';
  exitLink.href = '/';
}
handle(exitLink,'click',async()=>{
  await signOut();
  if (!hasWorkbenchSession && history.length === 1) window.close();
  location.replace(exitLink.href);
});
