/* The only editable text node contains at most one small chapter slice. */
(() => {
  'use strict';
  async function open({work,current,kind,people,helpers,onSaved}){
    const {ui,node,button,dialog,field,choice,personPicker,submitDialog,api}=helpers;
    const {d,form}=dialog(current?'编辑正文':kind==='original'?'添加原文':'添加译文','lit-text-dialog lit-chapter-dialog');
    const metadata=node('div',undefined,'lit-text-metadata');form.append(metadata);
    const lang=helpers.languagePicker(metadata,'语言',[current?.language||(kind==='original'?work.language:'zh')||'zh'],false);
    const translator=kind==='translation'?personPicker(metadata,'译者',people,current?.translator):node('select');if(kind==='translation')translator.required=true;
    const tools=node('div',undefined,'lit-text-import'),file=node('input');file.type='file';file.accept='.txt,.md,.markdown,text/plain,text/markdown';file.hidden=true;
    const choose=button(ui(current?'替换全文文件':'导入文件'),()=>file.click(),'secondary-button');
    const encoding=choice('文件编码',{'auto':'自动识别编码','utf-8':'UTF-8','gb18030':'GB18030 / GBK','utf-16le':'UTF-16 LE','utf-16be':'UTF-16 BE'},'auto',()=>{});encoding.className='lit-import-encoding';
    const exportButton=button(ui('导出全文'),()=>run(async()=>{await commit();const blob=await ask('export');const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=work.title+'.md';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}), 'secondary-button');
    tools.append(choose,encoding,exportButton,file);form.append(tools);
    const layout=node('div',undefined,'lit-editor-layout'),nav=node('nav',undefined,'lit-editor-chapters'),pane=node('div',undefined,'lit-editor-pane');nav.setAttribute('aria-label',ui('编辑章节'));layout.append(nav,pane);form.append(layout);
    const title=field(pane,'章节标题',node('input'));title.maxLength=500;title.required=true;
    const body=field(pane,'正文',node('textarea'));body.spellcheck=false;body.closest('label').classList.add('lit-body-field');body.setAttribute('dir','auto');
    const pager=node('div',undefined,'lit-editor-pager'),pageLabel=node('span'),prev=button('←',()=>navigate(section,page-1),'secondary-button'),next=button('→',()=>navigate(section,page+1),'secondary-button');prev.setAttribute('aria-label',ui('上一段'));next.setAttribute('aria-label',ui('下一段'));pager.append(prev,pageLabel,next);pane.append(pager);
    const meter=node('div',undefined,'lit-text-meter'),fileInfo=node('span',ui('正在读取章节…')),counter=node('span');meter.append(fileInfo,counter);form.append(meter);
    const worker=new Worker('/assets/literature-editor-worker.js'),pending=new Map();let serial=0,section=0,page=0,index=[],pageDirty=false,dirty=false,busy=true,saving=false,replacing=!current,disposed=false,navButtons=[];
    const ask=(action,value={})=>new Promise((resolve,reject)=>{if(disposed){reject(new Error('closed'));return;}const id=++serial;pending.set(id,{resolve,reject});worker.postMessage({id,action,...value});});
    worker.onmessage=({data})=>{const request=pending.get(data.id);if(!request)return;pending.delete(data.id);data.error?request.reject(Object.assign(new Error(data.error),{code:data.error})):request.resolve(data.result);};
    worker.onerror=()=>{for(const request of pending.values())request.reject(Object.assign(new Error(),{code:'literature.editor_failed'}));pending.clear();};
    const fail=error=>{const codes={'literature.text_too_large':'正文超过 1,000 万字符，请分卷导入。','literature.invalid_text':'请填写章节标题和正文。','literature.file_type':'请选择 TXT 或 Markdown 文件。','literature.file_encoding':'文件编码无法识别，请切换编码后重试。','literature.empty_file':'文件中没有正文。','literature.file_too_large':'文件超过 40 MB，请分卷导入。'};const host=form.querySelector('.lit-feedback');if(host)host.textContent=codes[error.code]?ui(codes[error.code]):helpers.message(error);};
    function controls(){body.disabled=title.disabled=busy;choose.disabled=encoding.disabled=exportButton.disabled=busy;prev.disabled=busy||page===0;next.disabled=busy||page+1>=(index[section]?.pages||0);for(const b of navButtons)b.disabled=busy;const save=form.querySelector('[type=submit]');if(save)save.disabled=busy;}
    async function run(fn){if(busy)return;busy=true;controls();try{await fn();}catch(error){if(!disposed)fail(error);}finally{busy=false;if(!disposed)controls();}}
    function paintNav(){const scroll=nav.scrollTop,focused=nav.contains(document.activeElement);nav.replaceChildren();navButtons=index.map((item,i)=>{const b=button(item.title,()=>navigate(i,0),'lit-editor-chapter');b.setAttribute('aria-label',item.title);b.setAttribute('aria-current',String(i===section));b.classList.toggle('is-dirty',item.dirty);nav.append(b);return b;});nav.scrollTop=scroll;if(focused)navButtons[section]?.focus({preventScroll:true});}
    async function commit(){if(!pageDirty)return;index=await ask('set',{section,page,body:body.value,title:title.value});pageDirty=false;}
    async function show(){const value=await ask('page',{section,page});if(disposed)return;page=Math.min(page,value.pages-1);title.value=value.title;body.value=value.body;body.scrollTop=0;pageDirty=false;pageLabel.textContent=ui('第 {0} / {1} 段',page+1,value.pages);counter.textContent=ui('{0} 字符',value.body.length.toLocaleString());fileInfo.textContent=ui('{0} 个章节',index.length);paintNav();}
    async function navigate(to,part){if(to<0||to>=index.length)return;await run(async()=>{await commit();section=to;page=Math.max(0,Math.min(part,index[section].pages-1));await show();});}
    const touched=()=>{dirty=pageDirty=true;counter.textContent=ui('{0} 字符',body.value.length.toLocaleString());navButtons[section]?.classList.add('is-dirty');};body.addEventListener('input',touched);title.addEventListener('input',touched);metadata.addEventListener('change',()=>{dirty=true;});
    // Large clipboard inserts are split in the worker before they reach a textarea.
    body.addEventListener('paste',event=>{const text=event.clipboardData?.getData('text/plain');if(!text||text.length+body.value.length-(body.selectionEnd-body.selectionStart)<=20000)return;event.preventDefault();const wholeBook=!current&&index.length===1&&!body.value.trim(),value=body.value.slice(0,body.selectionStart)+text+body.value.slice(body.selectionEnd);dirty=true;run(async()=>{index=wholeBook?await ask('paste-book',{body:value}):await ask('set',{section,page,body:value,title:title.value});if(wholeBook)section=page=0;pageDirty=false;await show();});});
    async function importFile(value){await run(async()=>{await commit();const result=await ask('import',{file:value,encoding:encoding.value});index=result.index;section=page=0;replacing=dirty=true;pageDirty=false;await show();fileInfo.textContent=result.name+' · '+result.encoding.toUpperCase();});}
    file.addEventListener('change',()=>{if(file.files[0])importFile(file.files[0]);file.value='';});
    d.addEventListener('dragover',event=>{if([...event.dataTransfer.types].includes('Files'))event.preventDefault();});d.addEventListener('drop',event=>{if(!event.dataTransfer.files.length)return;event.preventDefault();if(event.dataTransfer.files.length===1)importFile(event.dataTransfer.files[0]);});
    const close=d.close.bind(d);d.close=()=>{if(saving)return;if(dirty&&!confirm(ui('放弃尚未保存的修改？')))return;close();};d.addEventListener('cancel',event=>{event.preventDefault();d.close();});
    d.addEventListener('close',()=>{disposed=true;worker.terminate();for(const request of pending.values())request.reject(new Error('closed'));pending.clear();});
    submitDialog(d,form,'保存正文',async()=>{
      if(busy)return false;busy=saving=true;controls();
      try{await commit();const prepared=await ask('prepare',{metadata:{id:work.id,revision:work.revision,text_id:current?.id||null,kind,language:lang.value,translator_id:kind==='translation'?translator.value:null},replacing});const result=await api(prepared.action,prepared.payload);await onSaved(result,prepared,current,{language:lang.value,translator:kind==='translation'?people.find(p=>p.id===translator.value):null});dirty=false;return true;}
      catch(error){fail(error);return false;}finally{busy=saving=false;controls();}
    });
    controls();try{index=await ask('init',{sections:current?.sections||[]});await show();}catch(error){if(!disposed)fail(error);}finally{busy=false;if(!disposed)controls();}
  }
  window.ShirosLiteratureEditor={open};
})();
