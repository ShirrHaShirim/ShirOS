/* Private, per-owner model routing. The server only returns key presence. */
(() => {
  'use strict';
  const I = window.ShirosI18n, t = I.message;
  const BASE = 'gemma3:4b-it-q4_K_M', RETRIEVER = 'shiros-retriever:4b';
  // Standard USD rates per million tokens. Only used for the official OpenAI endpoint.
  const gptDefaults = new Map([
    ['gpt-6.3-astra',[1050000,128000,8,40]],['gpt-6.2-astra',[1050000,128000,8,40]],
    ['gpt-6.2-sol',[1050000,128000,2,10]],['gpt-6-luna',[1050000,128000,.1,.5]],
    ['gpt-5.5',[1050000,128000,5,30]],['gpt-5.4',[1050000,128000,2.5,15]],
    ['gpt-5.4-mini',[400000,128000,.75,4.5]],['gpt-5.2',[400000,128000,1.75,14]],
    ['gpt-5-mini',[400000,128000,.25,2]],['gpt-5',[400000,128000,1.25,10]]
  ]);
  const providers = {
    'llama.cpp': 'llama.cpp', opencode:'ShirCode', compatible:'OpenAI 兼容接口',
    openai:'OpenAI', deepseek:'DeepSeek', gemini:'Gemini', anthropic:'Anthropic', custom:'自定义服务',
  };
  const labels = {
    chat:'对话',reason:'规划与推理',rewrite:'查询改写',embedding:'向量',rerank:'重排',summary:'摘要',ocr:'文字识别',vision:'视觉',transcription:'语音转写',
    query:'当前问题',history:'会话历史',attachment:'附件',memory:'普通记忆',knowledge:'知识卡',file:'文件',music:'音乐',
    art:'艺术',diary:'日记',person:'人物档案',conversation:'对话归档',report:'工作报告',finance:'财务',
    keyword:'关键词',light:'轻量',medium:'中度',deep:'深度',research:'研究',auto:'自动',
  };
  I.register({
    '获取模型':'Fetch models','搜索模型':'Search models','获取中…':'Loading…','选择模型或手动输入':'Select a model or enter an ID',
    '已读取 {0} 个模型':'Loaded {0} models','没有匹配的模型':'No matches','模型支持直接识图':'Supports image input',
    '请先保存环境变量配置。':'Save the environment variable configuration first.',
    '无法读取模型列表，可手动填写模型 ID。':'Could not load models. Enter an ID manually.',
    '请检查密钥和模型列表访问权限。':'Check your key and access to the model list.',
    '留空不限时':'Blank for no read timeout','跟随模型':'Model default','留空不估算':'Blank for no estimate',
    '填入模型参数':'Apply model defaults','已匹配模型参数':'Model defaults available',
    '参考标准单价为美元，长上下文和缓存等会影响实付费用。':'Standard rates in USD. Long inputs and caching affect actual charges.',
    'API 与模型':'APIs & models', '角色分配':'Model roles', '添加 API':'Add API',
    '添加 ShirCode 配置':'Add ShirCode connection', 'OpenAI 兼容接口':'OpenAI compatible', '自定义服务':'Custom service',
    '本机':'Local', '外接':'External', '已停用':'Disabled', '已启用':'Enabled', '允许发送 {0} 项':'{0} allowed sources',
    '当前分配':'Active roles', '费用':'Cost', '已保存更改':'Changes saved', '正在读取配置…':'Loading settings…',
    '一份配置可以承担多个角色。外接服务只接收你允许发送的内容。':'One connection can serve multiple roles. External services only receive authorized content.',
    '服务商':'Provider', '知识卡':'Knowledge cards','文件':'Files','音乐':'Music','日记':'Diary','艺术':'Art','财务':'Finance','关键词':'Keyword','自动':'Auto',
    '停止等待':'Stop waiting','已停止等待测试结果。':'Stopped waiting for the result.', '配置名称':'Connection name', '模型 ID':'Model ID', '服务地址':'Base URL',
    '本机模型':'Local model', '外接 API':'External API', '运行方式':'Run with',
    '本机引擎已就绪':'Local engine ready', '引擎不可用':'Engine unavailable',
    '可为本机模型和外接 API 分别保存配置。':'Save separate connections for local models and external APIs.',
    '请检查 ShirCode 运行文件，恢复后重新检测。':'Check the ShirCode runtime files and try again.',
    '此后台尚未提供 ShirCode 引擎状态，请重新启动工作台。':'Restart the workbench to load a backend that reports ShirCode status.',
    '重新检测':'Check again',
    'ShirCode 通过本机 llama.cpp 运行此模型。':'ShirCode runs this model locally through llama.cpp.',
    '使用 OpenAI 兼容接口。编程时需允许发送当前问题，附带源码或诊断还需允许发送附件。':'Use an OpenAI-compatible API. Allow the current question for coding and attachments when sending code or diagnostics.',
    '外接备用':'External fallback', '若切换到外接备用模型，将按其授权发送资料。':'When using an external fallback, its own data permissions apply.',
    'ShirOS 直接启动本机模型。':'ShirOS runs this model locally.',
    '密钥来源':'Key source', '本机加密保存':'Store on this device', '环境变量':'Environment variable', '无密钥':'No key',
    '已保存，留空保留':'Stored · leave blank to keep', '输入新密钥':'Enter new key',
    '由当前 Windows 用户加密保存。':'Encrypted for the current Windows account.',
    '本机加密存储不可用，请使用专用环境变量。':'Secure storage unavailable. Use a dedicated environment variable.',
    '将移除已保存的密钥。':'The saved key will be removed.', '清除密钥':'Clear key', '保留密钥':'Keep key',
    '已更换服务地址或服务商。请重新填写密钥并确认授权。':'Provider or address changed. Enter a new key and review permissions.',
    '请选择允许发送的内容':'Allow sending', '当前问题用于对话和连接测试。未勾选的资料不会发送到此服务。':'Allow the current question for chat and testing. Unchecked sources stay private.',
    '启用此配置':'Enable connection', '设为默认对话模型':'Use as default chat model', '默认对话模型':'Default chat model',
    '高级参数':'Advanced', '上下文窗口':'Context window', '最大输出 Token':'Max output tokens',
    '超时（秒）':'Timeout (s)', '并发数':'Concurrency', '重试次数':'Retries', '备用生成模型':'Fallback model',
    '每百万输入 Token 单价':'Price per million input tokens', '每百万输出 Token 单价':'Price per million output tokens',
    '默认检索模式':'Default retrieval mode', '内置 E5':'Built-in E5', '内置 MiniLM':'Built-in MiniLM',
    '随规划模型':'Use planning model', '不使用':'None', '无备用':'No fallback',
    '选择已启用的配置。对话必须分配模型，其他角色可单独设置。':'Assign enabled models. Chat requires a model. Other roles are optional.',
    '返回列表':'Back to list', '保存配置':'Save connection', '保存分配':'Save roles', '删除配置':'Delete connection',
    '测试连接':'Test connection', '测试角色':'Test role', '先保存并启用配置，再测试连接。':'Save and enable the connection before testing.',
    '连接测试只发送固定测试文本，调用外接服务可能计费。继续？':'The test sends fixed test text. External calls may incur a charge. Continue?',
    '正在测试连接…':'Testing connection…', '连接正常 · {0}':'Connected · {0}', '正在保存…':'Saving…',
    '确定删除配置「{0}」及其保存的密钥？':'Delete “{0}” and its stored key?', '放弃未保存的 API 设置？':'Discard unsaved API settings?',
    '请先在角色分配中更换此配置，或移除其他配置对它的备用引用。':'Reassign this connection and remove fallback references first.',
    '配置名称只能含文字、数字、空格、点、短横线或下划线。':'Use letters, numbers, spaces, dots, hyphens or underscores.',
    '此配置名称已存在。':'This connection name already exists.', '请填写模型 ID。':'Enter a model ID.',
    '请输入 HTTPS 地址，或本机回环地址。地址中不能包含密钥或参数。':'Enter an HTTPS or loopback URL without credentials or parameters.',
    '请填写以 SHIROS_AI_ 开头的专用环境变量名。':'Use a dedicated environment variable starting with SHIROS_AI_.',
    '请填写密钥，或选择无密钥。':'Enter a key or choose No key.', '最大输出必须小于上下文窗口。':'Max output must fit inside the context window.',
    '此配置不能承担已分配的角色，请先调整角色分配。':'This connection cannot serve the assigned roles. Reassign them first.',
    '已分配的配置不能停用，请先调整角色分配或备用模型。':'Reassign the connection and any fallbacks before disabling.',
    '请先启用配置。':'Enable this connection first.', '请先授权发送当前问题。':'Allow the current question first.',
    '角色不支持此模型。':'Unsupported role for this model.', '设置已从其他窗口更新，请重新打开后核对。':'Settings changed in another window. Reopen and check the latest version.',
    '没有管理模型的权限。':'You do not have permission to manage models.', '密钥不可用，请核对密钥或环境变量。':'Check the saved key or environment variable.',
    '连接失败，请核对服务地址、模型 ID、密钥及本机运行环境。':'Check the URL, model ID, key and local runtime.',
    '设置未保存，请核对配置与权限。':'Settings not saved. Check the configuration and permissions.',
    '无法读取模型配置。':'Could not load model settings.', '重新读取':'Retry', '未保存':'Unsaved',
    '对话':'Chat','规划与推理':'Reasoning','查询改写':'Query rewrite','向量':'Embeddings','重排':'Reranker','摘要':'Summary',
    '文字识别':'OCR','视觉':'Vision','当前问题':'Current question','会话历史':'Chat history','普通记忆':'Memory',
    '语音转写':'Transcription','仅本机识别':'Local recognition only',
    '图片和语音使用外接 API 时，需在对应配置中允许发送附件。语音转写支持 OpenAI 或兼容的 /audio/transcriptions 接口。':'For image and audio APIs, allow attachments on the connection. Transcription requires an OpenAI-compatible /audio/transcriptions endpoint.',
    '请在附件识别中选择音频，使用外接 API 测试语音转写。':'To test transcription, select an audio file in attachment recognition and use the external API.',
    '附件':'Attachments','人物档案':'People','对话归档':'Chat archives','工作报告':'Reports','轻量':'Light','中度':'Medium','深度':'Deep','研究':'Research',
  });
  function node(tag, text='', cls='') {
    const n=document.createElement(tag);
    if(cls)n.className=cls;
    I.text(n,text);
    return n;
  }
  function button(copy,run,cls='secondary-button'){
    const b=node('button',copy,cls);
    b.type='button'; b.onclick=run;
    return b;
  }
  function field(caption,input,wide=false){
    const box=node('label','','api-field'+(wide?' api-wide':''));
    box.append(node('span',caption),input);
    return box;
  }
  function input(value='',type='text'){
    const n=node('input');
    n.type=type; n.value=value??''; n.autocomplete='off'; n.spellcheck=false;
    return n;
  }
  function select(options,value){
    const n=node('select');
    for(const [key,caption] of options){
      const item=node('option',caption);
      item.value=key;
      n.append(item);
    }
    n.value=value;
    return n;
  }
  function toggle(caption,checked=false){
    const box=node('label','','api-checkbox'), control=input('','checkbox');
    control.checked=checked;box.append(control,node('span',caption));
    return {box,control};
  }
  const note=copy=>node('p',copy,'api-note');
  const fallbackLabel=role=>t(({embedding:'内置 E5',rerank:'内置 MiniLM',rewrite:'随规划模型',transcription:'仅本机识别'})[role]||'不使用');
  const isLocal=p=>p.provider==='llama.cpp'||(p.provider==='opencode'&&!p.base);
  function supports(p,role){
    if(role==='transcription')return ['openai','compatible','custom'].includes(p.provider);
    if(p.provider==='opencode')return ['chat','reason','rewrite','summary'].includes(role);
    if(p.provider!=='llama.cpp')return true;
    return !['embedding','rerank'].includes(role)&&(!['ocr','vision'].includes(role)||p.model===BASE);
  }
  function messageFor(response, action){
    const code=response.error;
    if(code==='settings.changed')return t('设置已从其他窗口更新，请重新打开后核对。');
    if(code==='permission.denied')return t('没有管理模型的权限。');
    if(code==='PolicyDenied'||code==='outbound.scope_denied')return t('请先授权发送当前问题。');
    if([code,response.detail].includes('key_unavailable'))return t('密钥不可用，请核对密钥或环境变量。');
    if(action==='models'){
      if(response.detail==='catalog.auth')return t('请检查密钥和模型列表访问权限。');
      if(response.detail==='catalog.save_env')return t('请先保存环境变量配置。');
      return t('无法读取模型列表，可手动填写模型 ID。');
    }
    if(action==='state')return t('无法读取模型配置。');
    return action==='test'?t('连接失败，请核对服务地址、模型 ID、密钥及本机运行环境。'):t('设置未保存，请核对配置与权限。');
  }
  function mount(panel){
    const root=node('section','','api-settings');
    panel.append(root);
    const lifetime=new AbortController();
    let state,dirty=false,busy=false,revision,keys,profiles,roles,body,status,actions,probeRequest;
    document.addEventListener('shiros:prompts-saved',({detail})=>{
      if(state && revision===detail.previous){
        Object.assign(state.settings,detail.instructions);
        revision=state.settings_revision=detail.revision;
      }
    },{signal:lifetime.signal});
    const balance=window.ShirosBalance;
    let monitors;
    async function request(action,data={},signal=lifetime.signal){
      const response=await fetch('/ui-api/assistant/'+action,{
        method:'POST',signal,cache:'no-store',
        headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},
        body:JSON.stringify(data),
      });
      const value=await response.json();
      if(!response.ok)throw new Error(messageFor(value,action),{cause:'request'});
      return value;
    }
    function notify(copy,error=false){
      I.text(status,copy);status.classList.toggle('api-error',error);
    }
    function report(error,action){
      if(!lifetime.signal.aborted)notify(error?.cause==='request'?error.message:messageFor({},action),true);
    }
    function lock(value){
      busy=value;
      root.setAttribute('aria-busy',String(value));
      body.inert=value; actions.inert=value; root.querySelector('.api-head').inert=value;
    }
    function canLeave(){
      return (!busy||Boolean(probeRequest))&&(!dirty||window.confirm(t('放弃未保存的 API 设置？')));
    }
    function clearKey(){
      for(const target of root.querySelectorAll('input[type="password"]'))target.value='';
    }
    function dispose(){
      monitors?.abort();
      lifetime.abort();probeRequest?.abort();clearKey();root.replaceChildren();
    }
    function change(){
      if(!dirty)notify(t('未保存'));
      dirty=true;
    }
    // The overview is rebuilt on return. Keep the keyboard position even if profiles reorder.
    let origin;
    function page(caption,back=false){
      monitors?.abort();
      monitors=new AbortController();
      if(back){
        const trigger=document.activeElement;
        origin={profile:trigger?.dataset.profile,
          control:trigger?.dataset.overviewAction,scroll:body?.scrollTop||0,outer:root.scrollTop};
      }
      clearKey();dirty=false;
      const head=node('div','','api-head'),title=node('h3',caption);
      if(back)title.title=title.textContent;
      if(back)head.append(button(t('返回列表'),()=>{if(canLeave())overview(true);},'api-back'));
      head.append(title);
      body=node('div','','api-main');
      status=node('p','','api-status');status.setAttribute('role','status');
      actions=node('div','','api-actions');
      const footer=node('div','','api-footer');
      footer.append(status,actions);
      root.replaceChildren(head,body,footer);
      root.scrollTop=0;
      panel.parentElement.scrollTop=0;
      return head;
    }
    async function reload(message,focus=false){
      page(t('API 与模型'));
      notify(t('正在读取配置…'));
      try{
        state=await request('state');
        if(lifetime.signal.aborted)return;
        revision=state.settings_revision;
        keys=new Set(state.stored_keys||[]);
        profiles=state.settings.profiles;roles=state.settings.roles;
        overview(focus);
        if(message)notify(message);
      }catch(error){
        report(error,'state');
        actions.append(button(t('重新读取'),()=>reload(null,true)));
      }
    }
    async function save(settings,changes={}){
      if(busy)return;
      lock(true);notify(t('正在保存…'));
      try{
        await request('configure',{settings,keys:changes,settings_revision:revision});
      }catch(error){
        report(error,'configure');lock(false);return;
      }
      dirty=false;
      clearKey();
      document.dispatchEvent(new CustomEvent('shiros:models-changed'));
      if(!lifetime.signal.aborted)await reload(t('已保存更改'),true);
      lock(false);
    }
    const assigned=name=>state.roles.filter(role=>roles[role]===name);
    const referenced=name=>assigned(name).length||Object.values(profiles).some(p=>p.fallback===name);
    // Keep the persisted provider ID and user-supplied connection names stable.
    const providerName=k=>t(providers[k]||k);
    const unavailable=p=>p.provider==='opencode'&&!state.shircode_available;
    const unavailableText=()=>t(state.shircode_available===undefined?
      '此后台尚未提供 ShirCode 引擎状态，请重新启动工作台。':'请检查 ShirCode 运行文件，恢复后重新检测。');
    const externalFallback=name=>!!name&&profiles[name]&&!isLocal(profiles[name]);
    function profileDetails(p){
      const details=[providerName(p.provider),p.model];
      if(!isLocal(p)){
        try{details.push(new URL(p.base||state.bases[p.provider]).host);}
        catch{/* Keep invalid legacy connections editable. */}
      }
      return I.join(details);
    }
    function overview(focus=false){
      const head=page(t('API 与模型'));
      const add=button(t('添加 API'),()=>edit(null,'compatible'),'primary-button');
      const assign=button(t('角色分配'),editRoles);
      assign.dataset.overviewAction='roles';
      head.append(assign,add);
      body.append(note(t('一份配置可以承担多个角色。外接服务只接收你允许发送的内容。')));
      const list=node('div','','api-list');
      const sorted=Object.keys(profiles).sort((a,b)=>Number(b===roles.chat)-Number(a===roles.chat));
      for(const name of sorted){
        const p=profiles[name],row=button('',()=>edit(name),'api-row');
        row.dataset.profile=name;
        row.dataset.location=isLocal(p)?'local':'remote';
        const text=node('span','','api-description');
        text.append(node('strong',name),node('span',profileDetails(p),'api-note'));
        const info=node('span','','api-tags');
        if(name===roles.chat)info.append(node('span',t('默认对话模型'),'api-default'));
        const status=!p.enabled?'已停用':unavailable(p)?'引擎不可用':isLocal(p)?'本机':'外接';
        info.append(node('span',t(status),p.enabled&&!unavailable(p)?'':'api-disabled'));
        if(p.enabled&&externalFallback(p.fallback))info.append(node('span',t('外接备用'),'api-fallback'));
        if(!isLocal(p)&&p.enabled)info.append(node('span',t('允许发送 {0} 项',p.allow.length)));
        const glyph=node('span','','api-chevron');glyph.setAttribute('aria-hidden','true');
        row.append(text,info,glyph);list.append(row);
        if(balance?.saved(state,name)){
          list.append(balance.panel({profile:name,revision,auto:p.enabled,signal:monitors.signal}));
        }
      }
      body.append(list);
      if(Object.hasOwn(state.bases,'opencode')){
        const ready=state.shircode_available;
        const option=node('div','','api-shircode'),info=node('div','','api-engine-info');
        const title=node('div','','api-engine-title');
        title.append(node('strong',I.join(['ShirCode',ready&&state.shircode_version].filter(Boolean),' ')),
          node('span',t(ready?'本机引擎已就绪':'引擎不可用'),ready?'api-ready':'api-unavailable'));
        info.append(title,note(ready?t('可为本机模型和外接 API 分别保存配置。'):unavailableText()));
        const link=ready?button(t('添加 ShirCode 配置'),()=>edit(null,'opencode')):
          button(t('重新检测'),()=>reload(null,true));
        link.dataset.overviewAction='shircode';
        option.append(info,link);
        body.append(option);
      }
      const routing=node('div','','api-routing');
      routing.append(node('h4',t('当前分配')));
      const rows=node('dl');
      for(const role of state.roles){
        const pair=node('div');
        pair.append(node('dt',t(labels[role])),node('dd',roles[role]||fallbackLabel(role)));
        rows.append(pair);
      }
      routing.append(rows);body.append(routing);
      if(focus&&panel.offsetParent){
        const target=origin?.profile?[...list.children].find(row=>row.dataset.profile===origin.profile):
          origin?.control?[...root.querySelectorAll('[data-overview-action]')].find(el=>el.dataset.overviewAction===origin.control):null;
        body.scrollTop=origin?.scroll||0;
        root.scrollTop=origin?.outer||0;
        (target||add).focus({preventScroll:true});
        target?.scrollIntoView({block:'nearest',inline:'nearest'});
      }
      origin=null;
    }
    function editRoles(){
      page(t('角色分配'),true);
      const hint=note(t('选择已启用的配置。对话必须分配模型，其他角色可单独设置。'));
      const grid=node('div','','api-grid');
      const mode=select(state.modes.map(m=>[m,t(labels[m]||m)]),state.settings.mode);
      const selectors=new Map();
      for(const role of state.roles){
        const choices=Object.entries(profiles)
          .filter(([name,p])=>((p.enabled&&!unavailable(p))||name===roles[role])&&supports(p,role))
          .map(([name,p])=>[name,!p.enabled?I.join([name,t('已停用')]):unavailable(p)?I.join([name,t('引擎不可用')]):name]);
        if(role!=='chat')choices.unshift(['',fallbackLabel(role)]);
        const control=select(choices,roles[role]||'');
        selectors.set(role,control);grid.append(field(t(labels[role]),control));
      }
      grid.append(field(t('默认检索模式'),mode));
      grid.addEventListener('change',change);
      body.append(hint,grid);
      if(state.roles.includes('transcription'))body.append(note(t('图片和语音使用外接 API 时，需在对应配置中允许发送附件。语音转写支持 OpenAI 或兼容的 /audio/transcriptions 接口。')));
      actions.append(button(t('保存分配'),()=>{
        const rows={};
        for(const [role,control] of selectors){
          if(!control.value&&role!=='chat')continue;
          if(!profiles[control.value]?.enabled){notify(t('请先启用配置。'),true);control.focus();return;}
          rows[role]=control.value;
        }
        save({...state.settings,roles:rows,mode:mode.value});
      },'primary-button'));
      selectors.get('chat')?.focus({preventScroll:true});
    }
    function edit(original,initialProvider){
      const adding=original===null;
      const previous=adding?{
        provider:initialProvider,enabled:false,model:initialProvider==='opencode'?BASE:'',base:'',
        allow:[],key_env:'',fallback:'',window:8192,output:1024,temperature:0.1,timeout:90,
        concurrency:1,retries:0,input_price:null,output_price:null,
      }:profiles[original];
      const hasKey=keys.has(original);
      let defaultName='';
      if(initialProvider==='opencode'){
        defaultName='ShirCode';
        for(let i=2;Object.hasOwn(profiles,defaultName);i++)defaultName='ShirCode '+i;
      }
      page(adding?t(initialProvider==='opencode'?'添加 ShirCode 配置':'添加 API'):original,true);
      const form=node('div','','api-editor');
      const grid=node('div','','api-grid'),connection=node('div','','api-grid');
      const name=input(original||defaultName);
      name.readOnly=!adding; name.maxLength=64;
      const provider=select(Object.keys(state.bases).map(k=>[k,providerName(k)]),previous.provider);
      if(!state.shircode_available){
        const engine=provider.querySelector('option[value="opencode"]');
        if(engine)engine.disabled=true;
      }
      const method=select([['local',t('本机模型')],['remote',t('外接 API')]],previous.base?'remote':'local');
      const methodBox=field(t('运行方式'),method),detail=note('');
      const base=input(previous.base),model=input(isLocal(previous)?'':previous.model);
      model.maxLength=200;
      const preset=select([[BASE,BASE],[RETRIEVER,RETRIEVER]],isLocal(previous)?previous.model:BASE);
      const presetBox=field(t('本机模型'),preset);
      const enabled=toggle(t('启用此配置'),previous.enabled);
      const primary=toggle(t('设为默认对话模型'),original===roles.chat);
      primary.control.disabled=original===roles.chat;
      const switches=node('div','','api-switches');
      const images=toggle(t('模型支持直接识图'),!!previous.image_input);
      switches.append(enabled.box,primary.box,images.box);
      grid.append(field(t('配置名称'),name),field(t('服务商'),provider),methodBox,presetBox);
      form.append(grid,detail,connection);
      const keyOptions=[['key',t('本机加密保存')],['env',t('环境变量')],['none',t('无密钥')]];
      const auth=select(keyOptions,previous.key_env?'env':hasKey||adding&&state.key_storage?'key':'none');
      auth.options[0].disabled=!state.key_storage;
      const password=input('','password');
      password.autocomplete='new-password';password.maxLength=4096;
      const env=input(previous.key_env);env.placeholder='SHIROS_AI_…';env.maxLength=74;
      const keyBox=field('API Key',password),envBox=field(t('环境变量'),env);
      const secure=node('div','','api-key-info api-wide');
      const keyMessage=note(''),clear=button('',()=>{auth.value=auth.value==='key'?'none':'key';change();showKey();},'api-link');
      secure.append(keyMessage,clear);
      const modelBox=field(t('模型 ID'),model);
      model.placeholder=t('选择模型或手动输入');
      const fetchModels=button(t('获取模型'),loadModels,'api-link api-fetch-models');
      const box=node('div','','api-model-box');
      box.append(modelBox,fetchModels);
      const results=node('div','','api-model-results api-wide'),filter=input('','search'),choices=node('div');
      filter.placeholder=t('搜索模型');filter.setAttribute('aria-label',filter.placeholder);
      results.append(filter,choices);results.hidden=true;
      connection.append(box,field(t('服务地址'),base),results,field(t('密钥来源'),auth),keyBox,envBox,secure);
      const access=node('fieldset','','api-permissions'),checks=new Map();
      const allowances=node('div','','api-allowances');
      for(const key of Object.keys(labels).filter(k=>state.grants.includes(k))){
        const choice=toggle(t(labels[key]),previous.allow.includes(key));
        checks.set(key,choice.control);allowances.append(choice.box);
      }
      access.append(node('legend',t('请选择允许发送的内容')),note(t('当前问题用于对话和连接测试。未勾选的资料不会发送到此服务。')),allowances);
      form.append(switches,access);
      const advanced=node('details','','api-advanced'),numbers=new Map();
      const params=node('div','','api-grid');
      const presetLine=node('div','','api-preset');
      const fill=button(t('填入模型参数'),()=>{applyDefaults(true);change();},'api-link');
      const prices=note(t('参考标准单价为美元，长上下文和缓存等会影响实付费用。'));
      presetLine.append(node('span',t('已匹配模型参数')),fill);
      presetLine.hidden=prices.hidden=true;
      advanced.append(node('summary',t('高级参数')),presetLine,params,prices);
      for(const [key,caption,min,max,step] of [
        ['window','上下文窗口',1024,4194304,1],['output','最大输出 Token',32,393216,1],
        ['temperature','Temperature',0,2,'any'],['timeout','超时（秒）',1,1800,'any'],
        ['concurrency','并发数',1,32,1],['retries','重试次数',0,3,1],
        ['input_price','每百万输入 Token 单价',0,null,'any'],['output_price','每百万输出 Token 单价',0,null,'any'],
      ]){
        const control=input(previous[key],'number');
        control.min=min;if(max!==null)control.max=max;
        control.step=step;control.required=!key.endsWith('_price')&&key!=='temperature';
        if(key.endsWith('_price'))control.placeholder=t('留空不估算');
        if(key==='temperature')control.placeholder=t('跟随模型');
        params.append(field(t(caption),control));numbers.set(key,control);
      }
      const effort=window.ShirosInputs.slider("推理强度","跟随模型");
      const effortField=node("div","","api-field api-wide");
      effortField.append(node("span","推理强度"),effort);params.prepend(effortField);
      let entries=new Map(), lookup, defaults=null,lastModel;
      const edited=new Set();
      for(const [key,control] of numbers)control.oninput=()=>edited.add(key);
      images.control.onchange=()=>edited.add('images');
      function applyDefaults(force=false,initial=false){
        const id=model.value.trim(),official=endpoint()==='https://api.openai.com/v1';
        const meta=entries.get(id);
        const gpt=official&&gptDefaults.get(id.replace(/-\d{4}-\d\d-\d\d$/,''));
        const deep=/^https:\/\/api\.deepseek\.com(?:\/v1)?$/.test(endpoint())&&/^deepseek-(?:flash|v4-(?:flash|pro))$/.test(id);
        const saved=initial&&lastModel==null?previous.effort:lastModel===id?effort.value:"";
        const levels=meta?.efforts?.length?meta.efforts:deep?["none","low","high","max"]:gpt?
          (/^gpt-5(-mini)?$/.test(id)?["minimal","low","medium","high"]:["low","medium","high","xhigh"]):
          !changedService()&&id===previous.model?(previous.effort_levels?.length?previous.effort_levels:saved?[saved]:[]):[];
        effort.configure(levels,saved,deep?"deepseek":official?"codex":"api");
        effortField.hidden=effort.hidden;lastModel=id;
        const before=defaults;
        defaults=gpt?{window:gpt[0],output:gpt[1],input_price:gpt[2],output_price:gpt[3],
          temperature:null,images:true}:deep?{window:1000000,output:384000,temperature:null,images:id!=="deepseek-v4-pro"}:meta?Object.fromEntries(Object.entries(meta).filter(([k])=>!['id','efforts'].includes(k))):{};
        presetLine.hidden=!Object.keys(defaults).length;
        prices.hidden=!gpt;
        const fixed=official&&/^(?:gpt-[56](?:[.-]|$)|o[134](?:-|$))/.test(id);
        numbers.get('temperature').readOnly=fixed;
        if(initial)return;
        for(const key of new Set([...Object.keys(before||{}),...Object.keys(defaults)])){
          if(!force&&edited.has(key))continue;
          const value=Object.hasOwn(defaults,key)?defaults[key]:previous[key];
          if(key==='images')images.control.checked=!!value&&!local();
          else if(numbers.has(key))numbers.get(key).value=value??'';
          if(force)edited.delete(key);
        }
        if(fixed)numbers.get('temperature').value='';
      }
      function resetModels(){
        lookup?.abort();lookup=null;entries.clear();results.hidden=true;
        choices.replaceChildren();filter.value='';fetchModels.disabled=false;
        I.text(fetchModels,t('获取模型'));
      }
      function renderModels(){
        const term=filter.value.trim().toLowerCase(),list=document.createDocumentFragment();
        for(const id of entries.keys()){
          if(!id.toLowerCase().includes(term))continue;
          const pick=button(id,()=>{
            model.value=id;results.hidden=true;applyDefaults();change();model.focus();
          },'api-candidate');
          pick.setAttribute('aria-pressed',String(id===model.value));list.append(pick);
        }
        choices.replaceChildren(list.childElementCount?list:note(t('没有匹配的模型')));
      }
      async function loadModels(){
        if(lookup||busy||local())return;
        const authMode=auth.value==='key'&&!password.value.trim()&&hasKey&&!changedService()?'stored':auth.value;
        if(!endpoint())return invalid(base,'请输入 HTTPS 地址，或本机回环地址。地址中不能包含密钥或参数。');
        if(authMode==='key'&&!password.value.trim())return invalid(password,'请填写密钥，或选择无密钥。');
        const catalog={provider:provider.value,base:base.value.trim().replace(/\/+$/,''),auth:authMode};
        if(authMode==='key')catalog.key=password.value.trim();
        if(authMode==='env')catalog.key_env=env.value.trim();
        const token=lookup=new AbortController();
        fetchModels.disabled=true;I.text(fetchModels,t('获取中…'));
        try{
          const data=await request('models',{catalog,profile:original||'',settings_revision:revision},
            AbortSignal.any([token.signal,lifetime.signal]));
          if(lookup!==token||!form.isConnected)return;
          entries=new Map(data.models.map(item=>[item.id,item]));
          filter.value='';renderModels();results.hidden=false;filter.focus();
          applyDefaults(false,true);notify(t('已读取 {0} 个模型',entries.size));
        }catch(error){if(lookup===token&&form.isConnected)report(error,'models')}
        finally{if(lookup===token){lookup=null;fetchModels.disabled=false;I.text(fetchModels,t('获取模型'))}}
      }
      filter.oninput=renderModels;
      filter.onkeydown=e=>{
        if(e.key==='Escape'||e.key==='Enter'&&!e.isComposing){
          e.preventDefault();e.stopPropagation();
          if(e.key==='Enter')choices.querySelector('button')?.click();
          else{results.hidden=true;model.focus()}
        }
      };
      model.oninput=()=>{applyDefaults();if(entries.size){filter.value=model.value;renderModels();results.hidden=false}};
      model.onclick=()=>{if(entries.size&&results.hidden){filter.value='';renderModels();results.hidden=false}};
      password.oninput=env.oninput=()=>{resetModels();showBalance()};
      const fallbackOptions=Object.entries(profiles)
        .filter(([key,p])=>key!==original&&((p.enabled&&!unavailable(p))||key===previous.fallback))
        .map(([key,p])=>[key,I.join([key,t(unavailable(p)?'引擎不可用':isLocal(p)?'本机':'外接')])]);
      const fallback=select([['',t('无备用')],...fallbackOptions],previous.fallback);
      const fallbackNote=note(t('若切换到外接备用模型，将按其授权发送资料。'));
      fallbackNote.classList.add('api-wide');
      const showFallback=()=>{fallbackNote.hidden=!externalFallback(fallback.value);};
      fallback.onchange=showFallback;
      params.append(field(t('备用生成模型'),fallback,true),fallbackNote);
      form.append(advanced);
      body.append(form);
      if(!adding){
        const test=node('div','','api-probe');
        const supported=state.roles.filter(r=>supports(previous,r));
        const role=select(supported.map(r=>[r,t(labels[r])]),assigned(original)[0]||'chat');
        const probe=button(t('测试连接'),async()=>{
          if(busy)return;
          if(dirty||!previous.enabled){notify(t('先保存并启用配置，再测试连接。'),true);return;}
          if(role.value==='transcription'){notify(t('请在附件识别中选择音频，使用外接 API 测试语音转写。'));return;}
          if(!isLocal(previous)){
            if(!previous.allow.includes('query')){notify(t('请先授权发送当前问题。'),true);return;}
            if(!window.confirm(t('连接测试只发送固定测试文本，调用外接服务可能计费。继续？')))return;
          }
          probeRequest=new AbortController();
          const stop=button(t('停止等待'),()=>probeRequest.abort(),'api-link');
          lock(true);notify(t('正在测试连接…'));
          status.after(stop);stop.focus();
          try{
            const result=await request('test',{profile:original,role:role.value,settings_revision:revision},probeRequest.signal);
            const call=result.calls?.[0];
            if(!call||call.status!=='ok')throw new Error();
            const parts=[call.model,call.ms+' ms'];
            if(call.input!=null&&call.output!=null)parts.push(call.input+' + '+call.output+' Token');
            if(call.cost!=null)parts.push(I.join([t('费用'),Number(call.cost.toFixed(8))],' '));
            notify(t('连接正常 · {0}',I.join(parts)));
            balance?.refresh(original);
          }catch(error){
            if(probeRequest.signal.aborted)notify(t('已停止等待测试结果。'));
            else report(error,'test');
          }finally{
            stop.remove();probeRequest=null;
            if(!lifetime.signal.aborted){lock(false);probe.focus({preventScroll:true});}
          }
        });
        probe.disabled=unavailable(previous);
        test.append(field(t('测试角色'),role),probe);
        body.append(test);
      }
      function local(){
        return provider.value==='llama.cpp'||(provider.value==='opencode'&&method.value==='local');
      }
      const endpoint=()=>base.value.trim().replace(/\/+$/,'')||state.bases[provider.value];
      function changedService(){
        return !adding&&(provider.value!==previous.provider||local()!==isLocal(previous)||
          (!local()&&endpoint()!==(previous.base.replace(/\/+$/,'')||state.bases[previous.provider])));
      }
      let watch,monitor;
      function showBalance(){
        watch?.abort();
        monitor?.remove();
        if(!balance?.supported(provider.value,endpoint()))return;
        const stored=original&&!changedService()&&balance.saved(state,original)&&(
          (auth.value==='key'&&hasKey&&!password.value.trim())||
          (auth.value==='env'&&previous.key_env===env.value.trim()));
        // A newly entered key must not start background traffic before the user asks.
        if(!stored&&(auth.value!=='key'||!password.value.trim()))return;
        watch=new AbortController();
        monitor=balance.panel({profile:original||'',revision,auto:!!stored&&previous.enabled,
          signal:AbortSignal.any([monitors.signal,watch.signal]),
          getCatalog:stored?null:()=>({provider:provider.value,base:base.value.trim().replace(/\/+$/,''),
            auth:'key',key:password.value.trim()})});
        monitor.classList.add('api-wide');
        connection.append(monitor);
      }
      function showKey(){
        const keep=hasKey&&!changedService()&&auth.value==='key';
        keyBox.hidden=auth.value!=='key';envBox.hidden=auth.value!=='env';
        clear.hidden=!hasKey||changedService()||auth.value==='env'||!state.key_storage;
        I.text(clear,t(keep?'清除密钥':'保留密钥'));
        password.disabled=!state.key_storage;
        I.attribute(password,'placeholder',t(keep?'已保存，留空保留':'输入新密钥'));
        if(keyBox.hidden)password.value='';
        let help='';
        if(!state.key_storage)help=t('本机加密存储不可用，请使用专用环境变量。');
        else if(hasKey&&auth.value!=='key')help=t('将移除已保存的密钥。');
        else if(changedService()&&hasKey)help=t('已更换服务地址或服务商。请重新填写密钥并确认授权。');
        else if(auth.value==='key')help=t('由当前 Windows 用户加密保存。');
        I.text(keyMessage,help); secure.hidden=!help&&clear.hidden;
        showBalance();
      }
      function showProvider(){
        const managed=local(),shirCode=provider.value==='opencode';
        methodBox.hidden=!shirCode;presetBox.hidden=!managed;
        access.hidden=connection.hidden=managed;
        images.box.hidden=managed;
        base.placeholder=state.bases[provider.value]||'https://…/v1';
        const timeout=numbers.get('timeout');
        timeout.required=managed;
        timeout.placeholder=managed?'':t('留空不限时');
        if(managed&&!timeout.value)timeout.value='90';
        for(const key of ['input_price','output_price','concurrency'])numbers.get(key).parentElement.hidden=managed;
        const text=shirCode?(!state.shircode_available?unavailableText():t(managed?
          'ShirCode 通过本机 llama.cpp 运行此模型。':'使用 OpenAI 兼容接口。编程时需允许发送当前问题，附带源码或诊断还需允许发送附件。')):
          managed?t('ShirOS 直接启动本机模型。'):'';
        I.text(detail,text);detail.hidden=!text;
        showFallback();
        showKey();
      }
      function resetAccess(){
        images.control.checked=false;
        enabled.control.checked=false;
        if(!primary.control.disabled)primary.control.checked=false;
        for(const check of checks.values())check.checked=false;
        fallback.value='';showFallback();env.value=password.value='';
        auth.value=state.key_storage?'key':'none';
      }
      provider.onchange=()=>{
        method.value='local';base.value=model.value='';preset.value=BASE;
        resetModels();applyDefaults();resetAccess();showProvider();
      };
      method.onchange=()=>{base.value=model.value='';resetModels();applyDefaults();resetAccess();showProvider();};
      base.oninput=()=>{
        resetModels();applyDefaults();if(changedService())resetAccess();
        showKey();
      };
      auth.onchange=()=>{resetModels();showKey()};
      applyDefaults(false,true);
      for(const event of ['input','change'])form.addEventListener(event,e=>{if(e.target!==filter)change()});
      showProvider();
      if(!adding)actions.append(button(t('删除配置'),()=>{
        if(referenced(original)){notify(t('请先在角色分配中更换此配置，或移除其他配置对它的备用引用。'),true);return;}
        if(!window.confirm(t('确定删除配置「{0}」及其保存的密钥？',original)))return;
        const remaining={...profiles};delete remaining[original];
        save({...state.settings,profiles:remaining});
      },'api-remove'));
      function invalid(control,message){
        notify(t(message),true);control?.focus();
      }
      actions.append(button(t('保存配置'),()=>{
        const id=name.value.trim();
        if(!/^[\p{L}\p{N}_ .-]{1,64}$/u.test(id))return invalid(name,'配置名称只能含文字、数字、空格、点、短横线或下划线。');
        if(adding&&Object.hasOwn(profiles,id))return invalid(name,'此配置名称已存在。');
        const managed=local();
        const p={...previous,provider:provider.value,enabled:enabled.control.checked,model:managed?preset.value:model.value.trim(),
          base:managed?'':base.value.trim().replace(/\/+$/,''),fallback:fallback.value,key_env:'',
          image_input:!managed&&images.control.checked,effort:managed?"":effort.value,
          effort_levels:managed?[]:effort.levels,
          allow:managed?[]:[...checks].filter(([,check])=>check.checked).map(([key])=>key)};
        if(unavailable(p)&&p.enabled&&(!previous.enabled||previous.provider!=='opencode'||(primary.control.checked&&roles.chat!==id))){
          notify(unavailableText(),true);provider.focus();return;
        }
        if(!p.model)return invalid(model,'请填写模型 ID。');
        const changes=Object.create(null);
        if(!managed){
          const bad='请输入 HTTPS 地址，或本机回环地址。地址中不能包含密钥或参数。';
          try{
            const url=new URL(endpoint());
            const loopback=url.protocol==='http:'&&['127.0.0.1','[::1]'].includes(url.hostname);
            if((url.protocol!=='https:'&&!loopback)||url.username||url.password||/[\s\\?#]/.test(endpoint()))return invalid(base,bad);
          }catch{return invalid(base,bad);}
        }
        if(managed||auth.value!=='key'){
          if(hasKey)changes[id]=null;
          if(!managed&&auth.value==='env'){
            p.key_env=env.value.trim();
            if(!/^SHIROS_AI_[A-Z0-9_]{1,64}$/.test(p.key_env))return invalid(env,'请填写以 SHIROS_AI_ 开头的专用环境变量名。');
          }
        }else if(password.value.trim()){
          if(!/^[!-~]+$/.test(password.value.trim()))return invalid(password,'密钥不可用，请核对密钥或环境变量。');
          changes[id]=password.value.trim();
        }else if(!hasKey||changedService())return invalid(password,'请填写密钥，或选择无密钥。');
        if(primary.control.checked&&!p.enabled)return invalid(enabled.control,'请先启用配置。');
        if(!adding&&!p.enabled&&referenced(id))return invalid(enabled.control,'已分配的配置不能停用，请先调整角色分配或备用模型。');
        if(assigned(id).some(role=>!supports(p,role)))return invalid(provider,'此配置不能承担已分配的角色，请先调整角色分配。');
        for(const [key,control] of numbers){
          if(control.parentElement.hidden){p[key]=key==='concurrency'?1:null;continue;}
          if(!control.checkValidity()){advanced.open=true;control.reportValidity();return;}
          p[key]=control.value===''?null:control.valueAsNumber;
        }
        if(p.output>=p.window){
          advanced.open=true;return invalid(numbers.get('output'),'最大输出必须小于上下文窗口。');
        }
        const nextRoles=primary.control.checked?{...roles,chat:id}:roles;
        save({...state.settings,profiles:{...profiles,[id]:p},roles:nextRoles},changes);
      },'primary-button'));
      (adding?name:provider).focus({preventScroll:true});
    }
    reload();
    return {canLeave,dispose};
  }
  window.ShirosAPISettings={
    mount,
    open(){document.dispatchEvent(new CustomEvent('shiros-desktop-settings',{detail:{page:'api'}}));},
  };
})();
