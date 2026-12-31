/* Desktop-only controls use the window bridge, never a browser HTTP endpoint. */
(() => {
  'use strict';
  const ui = window.ShirosI18n.message;
  window.ShirosI18n.register({
    '系统提示词与 Skills':'System prompt & Skills','系统提示词':'System prompt','导入 SKILL.md':'Import SKILL.md',
    '添加 Skill':'Add Skill','保存指引':'Save instructions','指引已保存':'Instructions saved',
    '用于 ShirOS 对话与 ShirCode。启用的 Skills 按列表顺序加载。':'For ShirOS chat and ShirCode. Enabled Skills are loaded in list order.',
    '导入目录':'Import folder','添加资料':'Add resource','导入文件':'Import files',
    '资料':'Resources','随 Skill 加载':'Include with Skill','移除资料':'Remove resource','移除 Skill':'Remove Skill',
    '相对路径':'Relative path','资料内容':'Resource content','新资料':'New resource',
    '仅加载已勾选的资料，脚本作为文本读取。':'Only checked resources are included. Scripts are read as text.',
    '已选 {0} / {1}':'{0} of {1} selected','目录根层需有 SKILL.md。':'Select a folder containing SKILL.md at its root.',
    '已导入 {0} 份资料。':'Imported {0} resources.',
    '导入 {0} 份，跳过 {1} 份。请检查隐藏文件、敏感信息、重复路径、编码和大小。':'Imported {0}, skipped {1}. Check hidden files, sensitive data, duplicate paths, encoding and size.',
    '请选择非空的 UTF-8 Markdown 文件，最多 262144 字符，不能含密钥。':'Choose a nonempty UTF-8 Markdown file of up to 262144 characters without credentials.',
    '请填写 Skill 名称与指引内容。':'Enter a Skill name and instructions.',
    '请填写不重复的相对路径，不能使用隐藏目录或上级路径。':'Use a unique relative path without hidden or parent directories.',
    '最多可添加 128 个 Skill。':'You can add up to 128 Skills.',
    '每个 Skill 最多 256 份资料。':'Each Skill can hold up to 256 resources.',
    '每份最多 262144 字符，单次导入最多 8 MiB。':'Up to 262144 characters per file and 8 MiB per import.',
    '正在导入…':'Importing…','未保存':'Unsaved','配置过大，请移除部分资料。':'Configuration too large. Remove some resources.',
    '其他窗口更新了指引，草稿已保留，请核对后重新打开。':'Instructions changed elsewhere. Your draft is intact. Review it before reopening.',
    '允许将全局指引发送给选定的外接 API':'Allow sharing global instructions with the selected external API',
    '启用':'Enable','移除':'Remove','保存失败，请检查内容或重新打开设置。':'Save failed. Check the content or reopen settings.',
    '放弃未保存的指引？':'Discard unsaved instructions?','Skill 名称':'Skill name','指引内容':'Instructions',
    '外观与语言':'Appearance & language','API 与模型':'APIs & models','对话同步':'Chat sync',
    '内容审核':'Content review','窗口与后台':'Window & background','设置分类':'Settings categories',
    'Agent 连接':'Agent access','已授权客户端':'Authorized clients','刷新':'Refresh',
    '已连接':'Connected','未连接':'Disconnected','尚未连接':'Not connected yet','连接异常':'Connection error',
    '已连接 {0} · 已授权 {1}':'{0} connected · {1} authorized','模型':'Model','未提供':'Unavailable',
    '记忆读取':'Read memory','文件读写':'Files','学术读写':'Academic','Lean 验证':'Verify Lean',
    '艺术读写':'Art','音乐读写':'Music','财务读写':'Finance','权限未保存，请重试。':'Permission not saved. Try again.',
    '最近活动 · {0}':'Last active · {0}','暂无活动记录':'No activity yet','尚无已授权客户端':'No clients authorized yet',
    '连接信息读取失败，请刷新重试。':'Could not read connection status. Refresh to try again.',
    'API 设置暂不可用，请刷新工作台。':'API settings unavailable. Reload the workbench.',
  });
  const el=(tag,text='',cls='')=>{const node=document.createElement(tag);window.ShirosI18n.text(node, text);node.className=cls;return node;};
  const trigger=document.getElementById('desktop-settings-open');
  const skillChars=262144,importBytes=8*1024*1024;
  const validPath=path=>path.length<=300&&!/[\\:\x00-\x1f]/.test(path)&&
      path.split('/').every(part=>part.trim()&&!part.startsWith('.')&&part===part.trim());
  // Folder imports stay in the browser until the user reviews and saves the draft.
  function importable(path){
    return validPath(path)&&!/(^|\/)(node_modules|__pycache__|venv|dist|build)(\/|$)/i.test(path)&&
      !/(^|[._/-])(secrets?|credentials?|id_rsa|id_ed25519|private[_-]?key|tokens?|api[_-]?keys?|passwords?|auth|cookies?)([._/-]|$)/i.test(path)&&
      /(?:\.(?:md|mdx|markdown|txt|rst|adoc|tex|csv|tsv|log|json[cl5]?|ya?ml|toml|xml|ini|cfg|conf|html?|css|scss|svg|jinja2?|hbs|mustache|tmpl|tpl|sql|pyi?|[cm]?[jt]sx?|sh|zsh|bash|ps1|bat|cmd|rb|php|go|rs|swift|java|kt|c|h|cpp|hpp|cs|lean|lua|r|diff|patch)|(?:^|\/)(?:makefile|dockerfile|readme|license))$/i.test(path);
  }
  async function readText(file){
    if(!file.size||file.size>skillChars*4)return null;
    try{
      const content=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
      if(!content.trim()||content.length>skillChars||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(content))return null;
      if(/-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[a-z0-9_-]{20,}|gh[pousr]_[\w-]{20,}|AKIA[A-Z0-9]{16})\b|(?:api[_-]?key|token|password|secret)["']?\s*[:=]\s*["']?[a-z0-9_./+=-]{10,}|authorization["']?\s*[:=]\s*["']?bearer\s+\S{8,}/i.test(content))return null;
      return content;
    }catch{return null}
  }
  async function importResources(files,existing=[],used=0){
    const names=new Set(existing.map(path=>path.toLowerCase())),resources=[];
    for(const file of files){
      if(existing.length+resources.length>=256)break;
      const path=file.webkitRelativePath?.split('/').slice(1).join('/')||file.name;
      if(!importable(path)||names.has(path.toLowerCase())||used+file.size>importBytes)continue;
      const content=await readText(file);
      if(content===null)continue;
      resources.push({path,content,enabled:false});
      names.add(path.toLowerCase());used+=file.size;
    }
    return resources;
  }
  async function open(event){
    const openSidebar = document.querySelector('#workspace-sidebar.open');
    if (openSidebar) document.getElementById('sidebar-close')?.click();
    const requested = event?.detail?.page || 'appearance';
    const existing = document.querySelector('.desktop-settings-dialog[open]');
    if (existing) {
      existing.dispatchEvent(new CustomEvent('settings:page', {detail:requested}));
      return;
    }
    const dialog=el('dialog','','desktop-settings-dialog'),header=el('header','','desktop-settings-header'),title=el('h2',ui("设置"));
    title.id='desktop-settings-title';dialog.setAttribute('aria-labelledby',title.id);
    const close=el('button','×','settings-close');
    close.type='button';
    window.ShirosI18n.attribute(close,'aria-label',ui("关闭"));
    header.append(title,close);
    const navigation=el('div','','settings-navigation');
    navigation.setAttribute('role','tablist');
    window.ShirosI18n.attribute(navigation,'aria-label',ui('设置分类'));
    const content=el('div','','desktop-settings-content'),status=el('p','','desktop-settings-status');
    status.setAttribute('role','status');
    const tabs=new Map(),panels=new Map();
    const pages=[['appearance','外观与语言'],['api','API 与模型'],['prompts','系统提示词与 Skills'],['clients','Agent 连接'],
                 ['capture','对话同步'],['review','内容审核']];
    if(window.pywebview?.api) pages.push(['window','窗口与后台']);
    // Keep only the caption translatable so a live language change retains the icon.
    const symbols={
      appearance:'M12 3a9 9 0 1 0 0 18 2 2 0 0 0 2-2c0-1.6-2-2.4-2-4a2 2 0 0 1 2-2h4a3 3 0 0 0 3-3c0-4-4.5-7-9-7ZM7 12h.6M9 8h.6M14 7h.6M17 10h.6',
      api:'M7 7V3m10 4V3M5 7h14v2a7 7 0 0 1-14 0ZM12 16v5',
      prompts:'M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h4',
      clients:'M3 4h18v12H3ZM12 16v4m-4 0h8M7 8l2 2-2 2m5 0h4',
      capture:'M3 10a9 9 0 0 1 16-3l2 3m0-6v6h-6M21 14a9 9 0 0 1-16 3l-2-3m6 0H3v6',
      review:'M12 3 4 6v5c0 5 3 8 8 10 5-2 8-5 8-10V6ZM8.5 11.5l2.5 2.5 4.5-5',
      window:'M3 4h18v16H3ZM3 9h18M7 6.5h.5',
    };
    for(const [page,caption] of pages) {
      const tab=el('button','','settings-tab'),panel=el('div','','settings-page');
      const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
      icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');
      icon.setAttribute('width','18');icon.setAttribute('height','18');
      const path=document.createElementNS(icon.namespaceURI,'path');
      path.setAttribute('d',symbols[page]);icon.append(path);
      tab.append(icon,el('span',ui(caption)));
      tab.type='button';tab.id='settings-tab-'+page;tab.setAttribute('role','tab');
      panel.id='settings-page-'+page;panel.setAttribute('role','tabpanel');panel.hidden=true;
      panel.setAttribute('aria-labelledby',tab.id);tab.setAttribute('aria-controls',panel.id);
      tab.onclick=()=>activate(page,true);
      navigation.append(tab);content.append(panel);
      tabs.set(page,tab);panels.set(page,panel);
    }
    dialog.append(header,navigation,content);
    const clients=el('section','','desktop-settings-section settings-clients');
    const clientSummary=el('h3','','settings-clients-summary');
    const clientCaption=el('span',ui('Agent 连接'),'settings-clients-title');
    const clientCount=el('span','','settings-clients-count');
    clientSummary.append(clientCaption,clientCount);
    const clientList=el('div','','settings-client-list');
    const clientHead=el('div','','settings-clients-toolbar');
    const clientOverview=el('span',ui('已授权客户端'),'settings-clients-overview');
    const reloadClients=el('button',ui('刷新'),'secondary-button settings-clients-refresh');
    reloadClients.type='button';clientHead.append(clientOverview,reloadClients);
    clients.append(clientSummary,clientHead,clientList);
    const clientNames={chatgpt:'ChatGPT',codex:'Codex','claude-desktop':'Claude Desktop','deepseek-harness':'DeepSeek Harness',deepseek:'DeepSeek','gemini-desktop':'Gemini Desktop',opencode:'OpenCode',work:'ChatGPT Work',zcode:'ZCode',antigravity:'Antigravity'};
    function clientStatus(value){
      const state=['connected','disconnected','unobserved','error'].includes(value)?value:'error';
      const badge=el('span','','settings-client-status');badge.dataset.state=state;
      const dot=el('i','','settings-client-dot');dot.setAttribute('aria-hidden','true');
      badge.append(dot,el('span',ui(({connected:'已连接',disconnected:'未连接',unobserved:'尚未连接',error:'连接异常'})[state])));
      return badge;
    }
    async function loadClients(){
      if(reloadClients.disabled)return;
      reloadClients.disabled=true;clientList.setAttribute('aria-busy','true');
      try{
        const response=await fetch('/ui-api/client-connections',{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:'{}'});
        if(!response.ok)throw Error();
        const data=await response.json();if(!dialog.isConnected)return;
        // Polling must not interrupt keyboard navigation or an in-flight permission change.
        if(clientList.querySelector('button:disabled'))return;
        const focused=clientList.contains(document.activeElement)?document.activeElement:null;
        clientList.replaceChildren();
        const connected=data.items.filter(item=>item.status==='connected').length;
        window.ShirosI18n.text(clientCount,String(connected)+' / '+data.items.length);
        window.ShirosI18n.text(clientOverview,ui('已连接 {0} · 已授权 {1}',connected,data.items.length));
        for(const item of [...data.items].sort((a,b)=>({connected:0,error:1,disconnected:2,unobserved:3}[a.status]??1)-({connected:0,error:1,disconnected:2,unobserved:3}[b.status]??1))){
          const card=el('article','','settings-client-card');card.dataset.state=item.status;
          const head=el('div','','settings-client-heading'),identity=el('div','','settings-client-identity');
          const name=clientNames[item.client]||item.client;
          const monogram=el('span',name.slice(0,2).toUpperCase(),'settings-client-avatar');monogram.setAttribute('aria-hidden','true');
          identity.append(monogram,el('strong',name));head.append(identity,clientStatus(item.status));card.append(head);
          const sessions=item.sessions.filter(session=>session.connected),recent=item.sessions[0];
          const models=[...new Set((sessions.length?sessions:item.sessions.slice(0,1)).map(session=>session.model_name).filter(Boolean))];
          const model=el('div','','settings-client-model');model.append(el('span',ui('模型')),el('span',models.join('、')||ui('未提供')));card.append(model);
          const permissions=el('div','','settings-client-permissions');
          if(item.memory_read)permissions.append(el('span',ui('记忆读取')));
          for(const [capKey,label] of [['file_write','文件读写'],['kb_write','学术读写'],['lean_verify','Lean 验证'],['art_write','艺术读写'],['music_write','音乐读写'],['finance_write','财务读写']]){
            const toggle=el('button',ui(label),'cap-toggle-chip');
            toggle.dataset.client=item.client;toggle.dataset.capability=capKey;
            toggle.type='button';
            toggle.setAttribute('aria-pressed',String(Boolean(item[capKey])));
            toggle.onclick=async()=>{
              const next=toggle.getAttribute('aria-pressed')!=='true';
              toggle.disabled=true;
              try{
                const res=await fetch('/ui-api/client-permissions',{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify({client:item.client,capability:capKey,enabled:next})});
                if(!res.ok)throw Error();
                const updated=await res.json();
                toggle.setAttribute('aria-pressed',String(Boolean(updated.client?.[capKey])));
              }catch{
                window.ShirosI18n.text(status,ui('权限未保存，请重试。'));
              }finally{toggle.disabled=false;}
            };
            permissions.append(toggle);
          }
          card.append(permissions);
          card.append(el('small',recent?ui('最近活动 · {0}',new Date(recent.last_activity).toLocaleString()):ui('暂无活动记录'),'settings-client-activity'));
          clientList.append(card);
        }
        if(focused){
          const replacement=[...clientList.querySelectorAll('.cap-toggle-chip')].find(button=>
            button.dataset.client===focused.dataset.client&&button.dataset.capability===focused.dataset.capability);
          replacement?.focus({preventScroll:true});
        }
        if(!data.items.length)clientList.append(el('p',ui('尚无已授权客户端'),'settings-clients-empty'));
      }catch{
        clientList.replaceChildren();const error=el('div','','settings-clients-error');error.setAttribute('role','status');error.append(clientStatus('error'),el('span',ui('连接信息读取失败，请刷新重试。')));clientList.append(error);
      }finally{reloadClients.disabled=false;clientList.setAttribute('aria-busy','false');}
    }
    const native=el('section','','desktop-settings-section native-settings');
    const launch=el('button',ui('打开原生会话'),'secondary-button');
    launch.type='button';launch.id='settings-native-open';
    launch.onclick=()=>window.ShirosAgents.open();
    native.append(el('h3',ui('原生会话')),el('p','Codex · OpenCode · Antigravity'),launch);
    reloadClients.onclick=loadClients;panels.get('clients').append(native,clients);
    const appearance=el('section','','desktop-settings-section');appearance.append(el('h3',ui("颜色主题")),el('p',ui("选择后自动保存，重新打开时沿用。"),'desktop-settings-help'));
    const themeStatus=el('p','','desktop-settings-status');themeStatus.setAttribute('role','status');
    document.dispatchEvent(new CustomEvent('shiros-theme-render',{detail:{container:appearance,status:themeStatus}}));appearance.append(themeStatus);panels.get('appearance').append(appearance);
    const language=el('section','','desktop-settings-section');language.append(el('h3',ui("界面语言")));
    const select=el('select','','settings-language');window.ShirosI18n.attribute(select, 'aria-label', ui("界面语言"));
    for(const [value,label] of [['zh',ui("简体中文")],['en','English']]){const option=el('option',label);option.value=value;select.append(option);}
    select.value=document.documentElement.lang==='en'?'en':'zh';const syncLocale=()=>{select.value=window.ShirosI18n.language;};document.addEventListener('shiros-locale-changed',syncLocale);dialog.addEventListener('close',()=>document.removeEventListener('shiros-locale-changed',syncLocale),{once:true});select.onchange=()=>document.dispatchEvent(new CustomEvent('shiros-language-select',{detail:{language:select.value}}));language.append(select);panels.get('appearance').append(language);
    const behavior=el('section','','desktop-settings-section');behavior.append(el('h3',ui("窗口与后台")));
    behavior.hidden=!window.pywebview?.api;
    const row=el('div','','desktop-settings-row'),copy=el('div');copy.append(el('strong',ui("关闭窗口后在后台运行")),el('p',ui("开启：关闭窗口后保留托盘。关闭：退出桌面程序。"),'desktop-settings-help'));
    const toggle=el('button','','desktop-settings-switch');toggle.type='button';toggle.setAttribute('role','switch');window.ShirosI18n.attribute(toggle, 'aria-label', ui("关闭窗口后在后台运行"));toggle.setAttribute('aria-checked','false');toggle.disabled=true;
    const fullRow=el('div','','desktop-settings-row'),fullCopy=el('div');fullCopy.append(el('strong',ui("全屏显示")),el('p',ui("隐藏系统标题栏。F11 可切换全屏。"),'desktop-settings-help'));
    const fullToggle=el('button','','desktop-settings-switch');fullToggle.classList.add('settings-fullscreen');fullToggle.type='button';fullToggle.setAttribute('role','switch');window.ShirosI18n.attribute(fullToggle, 'aria-label', ui("全屏显示"));fullToggle.setAttribute('aria-checked','false');fullToggle.disabled=true;
    function update(value){toggle.setAttribute('aria-checked',String(value.background_mode));toggle.disabled=!value.background_supported;fullToggle.setAttribute('aria-checked',String(value.fullscreen));fullToggle.disabled=false;if(!value.background_supported)window.ShirosI18n.text(status, ui("此桌面版本暂不支持后台模式。"));}
    toggle.onclick=async()=>{const enabled=toggle.getAttribute('aria-checked')!=='true';toggle.disabled=true;try{update(await window.pywebview.api.set_background_mode(enabled));window.ShirosI18n.text(status, enabled?ui("后台模式已开启"):ui("后台模式已关闭"));}catch(error){window.ShirosI18n.text(status, ui("设置未保存，请重试。"));toggle.disabled=false;}};
    fullToggle.onclick=async()=>{fullToggle.disabled=true;try{update(await window.pywebview.api.set_fullscreen(fullToggle.getAttribute('aria-checked')!=='true'));window.ShirosI18n.text(status, ui("显示设置已保存"));}catch(error){window.ShirosI18n.text(status, ui("显示设置未保存，请重试。"));fullToggle.disabled=false;}};
    row.append(copy,toggle);fullRow.append(fullCopy,fullToggle);behavior.append(fullRow,row,el('p',ui("后台模式控制桌面窗口与系统托盘。"),'desktop-settings-note'));panels.get('window')?.append(behavior);
    const quit=el('button',ui("退出桌面程序"),'secondary-button settings-quit');
    quit.type='button';
    quit.onclick=async()=>{
      if(!canLeave()||!confirm(ui("退出 ShirOS 桌面程序？")))return;
      quit.disabled=true;
      try{await window.pywebview.api.quit_desktop();}
      catch(error){window.ShirosI18n.text(status, ui("退出未完成，请重试。"));quit.disabled=false;}
    };
    behavior.append(quit);
    let api, active, clientTimer, promptDirty=false,promptBusy=false;
    async function mountPrompts(panel){
      const root=el("section","","settings-prompts"),I=window.ShirosI18n;
      panel.append(root);
      const call=async(action,data={})=>{
        const r=await fetch("/ui-api/assistant/"+action,{method:"POST",
          headers:{"Content-Type":"application/json","X-Shiros-Token":sessionStorage.getItem("shiros-token")||""},
          body:JSON.stringify(data)});
        if(!r.ok)throw Error(String(r.status));
        return r.json();
      };
      let state;
      const info=el("p","","api-status");info.setAttribute("role","status");
      const notify=(text,error=false)=>{I.text(info,text);info.classList.toggle("api-error",error)};
      function busy(value){
        promptBusy=root.inert=value;
        root.setAttribute('aria-busy',String(value));
      }
      function dirty(){promptDirty=true;notify(ui("未保存"))}
      try{state=await call("state")}catch{root.append(el("p",ui("无法读取配置。")));return}
      const prompt=el("textarea"),label=el("label",ui("系统提示词"));
      prompt.rows=6;prompt.maxLength=64000;prompt.value=state.settings.system_prompt||"";
      label.append(prompt);
      function checkbox(caption,checked){
        const label=el("label","","api-checkbox"),input=el("input");
        input.type="checkbox";input.checked=checked;
        label.append(input,el("span",ui(caption)));return {label,input};
      }
      const allow=checkbox("允许将全局指引发送给选定的外接 API",!!state.settings.external_instructions);
      const list=el("div","","settings-skills"),tools=el("div","","skill-tools");
      function button(text,fn,cls="secondary-button"){
        const b=el("button",ui(text),cls);b.type="button";b.onclick=fn;return b;
      }
      function filePicker(mode,handle){
        const input=el("input");input.type="file";input.hidden=true;
        if(mode==="folder")input.webkitdirectory=true;
        if(mode==="skill")input.accept=".md,.markdown";else input.multiple=true;
        input.onchange=async()=>{
          const files=Array.from(input.files);input.value="";
          if(!files.length||promptBusy)return;
          busy(true);notify(ui("正在导入…"));
          try{await handle(files)}
          catch{notify(ui("请选择非空的 UTF-8 Markdown 文件，最多 262144 字符，不能含密钥。"),true)}
          finally{busy(false)}
        };
        return input;
      }
      const report=(count,total)=>notify(count===total?ui("已导入 {0} 份资料。",count):
        ui("导入 {0} 份，跳过 {1} 份。请检查隐藏文件、敏感信息、重复路径、编码和大小。",count,total-count),count!==total);
      function field(caption,value,maxLength,rows=0){
        const node=el(rows?"textarea":"input");
        if(rows){node.rows=rows;node.spellcheck=false}else node.type="text";
        I.attribute(node,"aria-label",ui(caption));I.attribute(node,"placeholder",ui(caption));
        node.maxLength=maxLength;node.value=value||"";return node;
      }
      const entries=new Map();
      function add(data={},open=true){
        if(entries.size>=128){notify(ui("最多可添加 128 个 Skill。"),true);return}
        const row=el("details","","skill-card"),head=el("summary"),title=el("span",data.name||"Skill","skill-title");
        const enabled=checkbox("启用",data.enabled!==false),count=el("small");
        const name=field("Skill 名称",data.name,120),content=field("指引内容",data.content,skillChars,6);
        name.oninput=()=>title.textContent=name.value||"Skill";
        head.append(title,count,enabled.label);
        const resources=el("div","","skill-resources"),files=new Map();
        function recount(){
          count.hidden=!files.size;
          I.text(count,ui("已选 {0} / {1}",Array.from(files.values()).filter(item=>item.include.checked).length,files.size));
        }
        function attach(item={},expand=false){
          if(files.size>=256){notify(ui("每个 Skill 最多 256 份资料。"),true);return}
          const detail=el("details","","skill-resource"),summary=el("summary");
          const caption=el("span","","skill-title"),include=checkbox("随 Skill 加载",!!item.enabled);
          const path=field("相对路径",item.path,300);
          const rename=()=>I.text(caption,path.value||ui("新资料"));
          rename();path.oninput=rename;include.input.onchange=recount;
          summary.append(caption,include.label);
          detail.append(summary);
          // Large reference files need an editor only when opened.
          const file={path,include:include.input,value:()=>item.content||""};
          function reveal(){
            if(!detail.open||path.isConnected)return;
            const text=field("资料内容",item.content,skillChars,6);
            file.value=()=>text.value;
            detail.append(path,text,button("移除资料",()=>{
              files.delete(detail);detail.remove();recount();dirty();
            },"api-remove"));
          }
          detail.ontoggle=reveal;
          resources.append(detail);files.set(detail,file);
          if(expand){detail.open=true;reveal();path.focus();dirty();recount()}
        }
        for(const item of data.resources||[])attach(item);
        recount();
        const picker=filePicker("resources",async selected=>{
          const items=await importResources(selected,Array.from(files.values(),file=>file.path.value.trim()));
          items.forEach(item=>attach(item));recount();
          if(items.length)dirty();
          report(items.length,selected.length);
        });
        const actions=el("div","","skill-tools skill-files");
        actions.append(el("strong",ui("资料")),button("添加资料",()=>attach({},true),"api-link"),
          button("导入文件",()=>picker.click(),"api-link"),picker);
        row.append(head,name,content,actions,el("p",ui("仅加载已勾选的资料，脚本作为文本读取。"),"api-note"),resources,
          button("移除 Skill",()=>{entries.delete(row);row.remove();dirty()},"api-remove"));
        row.open=open;list.append(row);entries.set(row,{name,content,enabled:enabled.input,files});
        if(open){dirty();row.scrollIntoView({block:"nearest"});name.focus({preventScroll:true})}
      }
      for(const skill of state.settings.skills||[])add(skill,false);
      async function importSkill(files,folder){
        const source=folder?files.find(file=>/^[^/]+\/skill\.md$/i.test(file.webkitRelativePath)):files[0];
        if(!source){notify(ui("目录根层需有 SKILL.md。"),true);return}
        const content=/\.(?:md|markdown)$/i.test(source.name)&&importable(source.name)&&await readText(source);
        if(!content){notify(ui("请选择非空的 UTF-8 Markdown 文件，最多 262144 字符，不能含密钥。"),true);return}
        if(entries.size>=128){notify(ui("最多可添加 128 个 Skill。"),true);return}
        const front=content.match(/^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
        const name=front?.match(/^name:[ \t]*(.+)$/m)?.[1]?.trim().replace(/^["']|["']$/g,"")||
          (folder?source.webkitRelativePath.split("/")[0]:source.name.replace(/\.(?:md|markdown)$/i,""));
        const resources=await importResources(files.filter(file=>file!==source),[],source.size);
        add({name:name.slice(0,120),content,resources});
        if(folder)report(resources.length,files.length-1);
      }
      const file=filePicker("skill",files=>importSkill(files,false)),folder=filePicker("folder",files=>importSkill(files,true));
      tools.append(el("strong","Skills"),button("添加 Skill",()=>add()),button("导入 SKILL.md",()=>file.click()),
        button("导入目录",()=>folder.click()),file,folder);
      function collect(){
        const skills=[];
        for(const [row,{name,content,enabled,files}] of entries){
          if(!name.value.trim()||!content.value.trim()){
            row.open=true;(name.value.trim()?content:name).focus();notify(ui("请填写 Skill 名称与指引内容。"),true);return;
          }
          const resources=[],paths=new Set();
          for(const [detail,item] of files){
            const path=item.path.value.trim(),key=path.toLowerCase();
            if(!validPath(path)||paths.has(key)){
              row.open=detail.open=true;detail.ontoggle();item.path.focus();
              notify(ui("请填写不重复的相对路径，不能使用隐藏目录或上级路径。"),true);return;
            }
            paths.add(key);resources.push({path,content:item.value(),enabled:item.include.checked});
          }
          skills.push({name:name.value.trim(),content:content.value,enabled:enabled.checked,resources});
        }
        return skills;
      }
      const current=({system_prompt="",skills=[],external_instructions=false})=>({system_prompt,skills,external_instructions});
      const save=button("保存指引",async()=>{
        const skills=collect();if(!skills)return;
        const instructions={system_prompt:prompt.value,skills,external_instructions:allow.input.checked};
        busy(true);
        try{
          // Merge API edits from the sibling pane without overwriting a concurrent prompt edit.
          const latest=await call("state"),previous=latest.settings_revision;
          if(previous!==state.settings_revision&&JSON.stringify(current(latest.settings))!==JSON.stringify(current(state.settings)))throw Error("409");
          const settings={...latest.settings,...instructions};
          const result=await call("configure",{settings,keys:{},settings_revision:previous});
          const revision=result.settings_revision||(await call("state")).settings_revision;
          state={settings,settings_revision:revision};
          promptDirty=false;notify(ui("指引已保存"));
          document.dispatchEvent(new CustomEvent("shiros:prompts-saved",{detail:{previous,revision,instructions}}));
          document.dispatchEvent(new CustomEvent("shiros:models-changed"));
        }catch(e){
          notify(ui(e.message==="409"?"其他窗口更新了指引，草稿已保留，请核对后重新打开。":
              e.message==="413"?"配置过大，请移除部分资料。":"保存失败，请检查内容或重新打开设置。"),true);
        }finally{busy(false)}
      },"primary-button");
      root.oninput=e=>{if(e.target.type!=="file")dirty()};
      const footer=el("div","","skill-footer");
      footer.append(info,save);
      root.append(el("h3",ui("系统提示词与 Skills")),el("p",ui("用于 ShirOS 对话与 ShirCode。启用的 Skills 按列表顺序加载。"),"api-note"),
        label,tools,el("p",ui("每份最多 262144 字符，单次导入最多 8 MiB。"),"api-note"),list,allow.label,footer);
    }
    const mounted = new Set();
    function activate(page,focus=false){
      if(!panels.has(page))page='appearance';
      const panel=panels.get(page), tab=tabs.get(page);
      for(const [key,button] of tabs){
        const selected=key===page;
        button.setAttribute('aria-selected',String(selected));button.tabIndex=selected?0:-1;
        panels.get(key).hidden=!selected;
      }
      if(active!==page){
        active=page;
        status.textContent='';
        panel.append(status);
        content.scrollTop=0;
        clearInterval(clientTimer);
        if(page==='clients'){
          loadClients();
          clientTimer=setInterval(()=>{if(dialog.open&&!document.hidden)loadClients();},10000);
        }
      }
      if(!mounted.has(page)){
        mounted.add(page);
        if(page==='prompts')mountPrompts(panel);
        if(page==='api'){
          if(window.ShirosAPISettings) api=window.ShirosAPISettings.mount(panel);
          else panel.append(el('p',ui('API 设置暂不可用，请刷新工作台。'),'desktop-settings-help'));
        }
        if(page==='capture'||page==='review'){
          const name=page==='capture'?'shiros-capture-settings':'shiros-content-review-settings';
          document.dispatchEvent(new CustomEvent(name,{detail:{container:panel}}));
        }
      }
      if(focus)tab.focus({preventScroll:true});
      tab.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    const canLeave=()=>!promptBusy&&(!api||api.canLeave())&&(!promptDirty||confirm(ui('放弃未保存的指引？')));
    close.onclick=()=>{if(canLeave())dialog.close();};
    dialog.addEventListener('cancel',e=>{if(!canLeave())e.preventDefault();});
    dialog.addEventListener('settings:page',e=>activate(e.detail,true));
    navigation.onkeydown=e=>{
      const order=[...tabs.keys()],i=order.indexOf(active);
      const target=({ArrowDown:i+1,ArrowRight:i+1,ArrowUp:i-1,ArrowLeft:i-1,Home:0,End:order.length-1})[e.key];
      if(typeof target!=='number')return;
      e.preventDefault();activate(order[(target+order.length)%order.length],true);
    };
    const horizontal=matchMedia('(max-width: 720px)');
    const orientation=()=>navigation.setAttribute('aria-orientation',horizontal.matches?'horizontal':'vertical');
    horizontal.addEventListener('change',orientation);orientation();
    dialog.addEventListener('close',()=>{
      clearInterval(clientTimer);api?.dispose();
      horizontal.removeEventListener('change',orientation);
      dialog.remove();
    },{once:true});
    document.body.append(dialog);dialog.showModal();activate(requested,true);
    if(window.pywebview?.api){try{update(await window.pywebview.api.get_settings());}catch(error){window.ShirosI18n.text(status, ui("桌面设置读取失败，请重新打开。"));}}
  }
  const minimize=document.getElementById('desktop-window-minimize'),maximize=document.getElementById('desktop-window-maximize'),close=document.getElementById('desktop-window-close');
  function enable(){minimize.hidden=maximize.hidden=close.hidden=!window.pywebview?.api;}
  minimize.onclick=()=>window.pywebview.api.minimize_window();maximize.onclick=async()=>{const saved=await window.pywebview.api.maximize_window();const toggle=document.querySelector('.desktop-settings-dialog .settings-fullscreen');if(toggle)toggle.setAttribute('aria-checked',String(saved.fullscreen));};close.onclick=()=>window.pywebview.api.close_window();
  const topbar=document.querySelector('.topbar');
  topbar.addEventListener('mousedown',event=>{if(event.button!==0||event.target.closest('button,input,select,a')||!window.pywebview?.api)return;const x=event.screenX,y=event.screenY;const stop=()=>{window.removeEventListener('mousemove',move);window.removeEventListener('mouseup',stop);};const move=e=>{if(!(e.buttons&1)){stop();return;}if(Math.hypot(e.screenX-x,e.screenY-y)<6)return;stop();window.pywebview.api.drag_window();};window.addEventListener('mousemove',move);window.addEventListener('mouseup',stop);});
  topbar.addEventListener('dblclick',event=>{if(event.target.closest('button,input,select,a')||!window.pywebview?.api)return;window.pywebview.api.maximize_window();});
  document.addEventListener('keydown',async event=>{if(event.key!=='F11'||!window.pywebview?.api||event.repeat)return;event.preventDefault();try{const value=await window.pywebview.api.get_settings();const saved=await window.pywebview.api.set_fullscreen(!value.fullscreen);const toggle=document.querySelector('.desktop-settings-dialog .settings-fullscreen');if(toggle)toggle.setAttribute('aria-checked',String(saved.fullscreen));}catch(error){}});
  window.addEventListener('pywebviewready',enable);enable();
  const edges=['top','right','bottom','left','top-left','top-right','bottom-left','bottom-right'];
  for(const edge of edges){const handle=el('div','','window-resize-handle resize-'+edge);handle.dataset.resize=edge;handle.setAttribute('aria-hidden','true');handle.hidden=true;handle.addEventListener('pointerdown',event=>{if(event.button!==0||!window.pywebview?.api)return;event.preventDefault();event.stopPropagation();window.pywebview.api.resize_window(edge);});document.body.append(handle);}
  async function refreshResize(){if(!window.pywebview?.api)return;try{const settings=await window.pywebview.api.get_settings();document.querySelectorAll('.window-resize-handle').forEach(handle=>handle.hidden=!settings.resizable);}catch(error){}}
  let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(refreshResize,120);});window.addEventListener('pywebviewready',refreshResize);refreshResize();
  async function syncNativeLanguage(){if(!window.pywebview?.api?.set_interface_language)return;try{await window.pywebview.api.set_interface_language(window.ShirosI18n.language);}catch(error){window.ShirosFeedback.show(ui('桌面语言未同步，请重试。'),document.querySelector('.desktop-settings-dialog')||document.body);}}
  document.addEventListener('shiros-locale-changed',syncNativeLanguage);window.addEventListener('pywebviewready',syncNativeLanguage);syncNativeLanguage();
  trigger.onclick=open;document.addEventListener('shiros-desktop-settings',open);
})();
