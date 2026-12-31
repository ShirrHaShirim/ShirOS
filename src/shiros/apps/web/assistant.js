/* The home view owns the composer. Switching workspaces keeps unfinished input in memory. */
(() => {
  "use strict";
  const root = document.getElementById("ai-workspace");
  const $ = id => document.getElementById("ai-" + id);
  const paths = {
    agents:"M8 7h8a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3zM12 3v4m-3 5v2m6-2v2M2 12v3m20-3v3",
    add:"M12 5v14M5 12h14", send:"M12 19V5m-6 6 6-6 6 6",
    stop:"M7 7h10v10H7z", close:"M6 6l12 12M18 6 6 18",
    search:"M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0zM16 16l5 5",
    chat:"M20 11a8 8 0 0 1-8 8 9 9 0 0 1-3.6-.8L4 20l1.3-4.1A8 8 0 1 1 20 11z",
    history:"M3 11a9 9 0 1 1 2.8 7M3 5v6h6m3-4v5l3 2",
    controls:"M3 7h5m4 0h9M3 17h9m4 0h5M12 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm4 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
    tasks:"M8 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3M8 2h8v5H8zM8 14l3 3 5-6",
    dots:"M5 12h.1M12 12h.1M19 12h.1",
    code:"M8 6l-6 6 6 6m8-12 6 6-6 6M14 4l-4 16",
    copy:"M9 8h11v13H9zM15 5V3H4v13h2",
    fresh:"M13 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-8M18 3l3 3-10 10-4 1 1-4z",
    more:"M6 9l6 6 6-6", retry:"M4 11a8 8 0 1 1 2 7M4 5v6h6",
  };
  const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
  const tool = (id, title, glyph) => '<button type="button" id="ai-'+id+'" class="ai-tool" title="'+title+'" aria-label="'+title+'">'+icon(glyph)+'</button>';
  const labels = {
    input:"仅本轮输入",pinned:"固定资料",knowledge:"知识卡",memory:"记忆",file:"文件",music:"音乐",art:"艺术",
    finance:"财务",person:"人物档案",diary:"日记",report:"工作报告",conversation:"对话归档",
    keyword:"关键词",light:"轻量",medium:"中度",deep:"深度",research:"研究",auto:"自动",
    project:"项目",folder:"文件夹",tag_id:"记忆标签",kind:"音乐类型",
    work:"作品",recording:"录音",release:"发行",track:"曲目",group:"组合",organization:"机构"
  };
  const name = k => labels[k] || k;
  const el = (tag,copy,cls) => { const n=document.createElement(tag); if(copy!=null)n.textContent=copy; if(cls)n.className=cls;return n };
  const button = (title,fn,cls) => {
    const b=el("button",title,cls); b.type="button";
    b.onclick=()=>Promise.resolve().then(fn).catch(report);return b;
  };
  const option = (s,key,title=name(key)) => s.add(new Option(title,key));
  const label = (t,n) => {const l=el("label",t);l.append(n);return l};
  let state, thread=null, pins=[], controller=null, options, selecting=false, searching=false, coding=false;
  let refreshNumber=0, pending=null, follow=true;
  const parked=new Set();
  // Keep provider choices per thread without retaining every transcript in the DOM.
  const selectionsByThread=new Map();
  function session(id=null) {
    return {id, born:new Date().toISOString(),key:"local-"+crypto.randomUUID(), task:null, text:"", title:"", generation:null, images:[]};
  }
  let current=session();
  let scopes=["auto","all"], selections=[null,null], runId=null;
  function snapshotSelection(){
    return {
      sources:Array.from($("sources").querySelectorAll("input:checked"),s=>s.value),
      filters:Object.fromEntries(Array.from($("filters").querySelectorAll("select"),s=>[s.dataset.field,s.value]))
    };
  }
  function restoreSelection(){
    const choice=selections[Number(searching)];
    for(const s of $("sources").querySelectorAll("input"))
      s.checked=choice?choice.sources.includes(s.value):s.value==="knowledge";
    for(const s of $("filters").querySelectorAll("select"))s.value=choice?.filters[s.dataset.field]||"";
  }
  const canDiscard=()=>!(query.value||file.files.length||current.images.length||codeChat.hasFile())||confirm("放弃当前未发送的输入和附件？");
  const sub = el("dialog", null, "ai-sheet");
  sub.id="ai-sub";
  sub.setAttribute("aria-labelledby","ai-sheet-title");
  sub.innerHTML='<header><h2 id="ai-sheet-title"></h2>'+tool("close","关闭","close")+'</header><div class="ai-sheet-main"></div><p id="ai-error" role="alert"></p>';
  const prefs = el("dialog",null,"ai-sheet");
  prefs.id="ai-prefs";
  prefs.setAttribute("aria-label","对话与检索设置");
  prefs.innerHTML='<header><h2>对话与检索</h2>'+tool("prefs-close","完成","close")+'</header>'+
    '<div class="ai-sheet-main"><div class="ai-fields">'+
    '<label>检索模式<select id="ai-mode"></select></label><label>资料范围<select id="ai-scope">'+
    '<option value="auto">自动 · 知识、记忆、文件</option><option value="all">全部授权资料</option>'+
    '<option value="selected">选择资料库</option><option value="pinned">仅固定资料</option><option value="input">仅本轮输入</option></select></label></div>'+
    '<section id="ai-choice" hidden><div id="ai-sources"></div><div class="ai-fields" id="ai-filters"></div></section>'+
    '<div class="ai-fields"><label>候选数量<input type="number" min="1" max="20" id="ai-limit" placeholder="自动 · 最多 20 份"></label>'+
    '<label>回答前核对原文<select id="ai-review"><option value="auto">深度和研究 · 仅本机</option><option value="on">启用 · 可能额外计费</option><option value="off">关闭</option></select></label>'+
    '<label>图片处理<select id="ai-image"><option value="vision">视觉理解</option><option value="ocr">文字识别</option></select></label>'+
    '<div class="ai-checks"><label><input type="checkbox" id="ai-full">按需加载全文</label>'+
    '<label><input type="checkbox" id="ai-compress">长附件摘要</label></div></div>'+
    '<div id="ai-pins"></div><p id="ai-prefs-note"></p></div>'+
    '<footer><button id="ai-index">向量索引</button><button id="ai-models">API 与模型</button><button class="ai-primary" id="ai-apply">完成</button></footer>';
  document.body.append(sub,prefs);
  root.className="ai-empty";
  root.innerHTML='<section id="ai-flow" aria-label="对话与检索记录" aria-live="off" tabindex="0"></section>'+
    '<div class="ai-composer"><div id="ai-context"></div><div id="ai-code-controls" hidden></div>'+
    '<div id="ai-images" class="model-images" aria-label="待发送图片"></div>'+
    '<textarea id="ai-query" aria-label="输入问题或检索资料" rows="1" placeholder="问点什么，或搜索你的资料…" maxlength="2000000"></textarea>'+
    '<div class="ai-bar"><input id="ai-file" type="file" hidden accept=".txt,.md,.markdown,.pdf,.csv,.docx,.jpg,.jpeg,.png,.webp">'+
    '<input id="ai-pictures" type="file" multiple hidden accept="image/png,image/jpeg,image/webp">'+
    tool("attach","添加附件或打开 ShirCode","add")+
    '<div class="ai-switch" role="group" aria-label="输入方式"><button id="ai-chat" aria-pressed="true">'+icon("chat")+'对话</button>'+
    '<button id="ai-search" aria-pressed="false">'+icon("search")+'全站检索</button>'+
    '<button id="ai-code" aria-pressed="false">'+icon("code")+'ShirCode</button>'+
    '<button id="ai-tasks" aria-haspopup="dialog" title="运行与历史 · ShirCode 后台任务">'+icon("tasks")+'任务</button></div>'+
    '<span class="ai-space"></span><select id="ai-model" hidden aria-label="对话模型"></select>'+
    '<button id="ai-driver" type="button" aria-haspopup="dialog" aria-label="选择模型或 Harness">'+
      '<span>选择模型</span>'+icon("more")+'</button>'+
    tool("filter","检索范围与上下文","controls")+tool("history","历史对话","history")+tool("new","新对话","fresh")+
    '<button type="button" id="ai-queue" hidden>排队</button>'+tool("stop","停止生成","stop")+tool("send","发送 · Enter","send")+'</div>'+
    '<div id="ai-status" role="status"></div></div>';
  const query=$("query"), flow=$("flow"), file=$("file"), scope=$("scope");
  const inputs=window.ShirosInputs;
  function acceptsImages(){
    if(searching||coding)return false;
    return current.agent?!!current.agent.acceptsImages:!!state?.image_profiles?.includes($("model").value);
  }
  function drawImages(){
    inputs.draw($("images"),searching||coding?[]:current.images,index=>{
      current.images.splice(index,1);drawImages();query.focus();
    });
    size();
  }
  function attachImages(files){
    try{
      current.images=inputs.merge(current.images,files);
      status("");drawImages();query.focus();
    }catch(e){report(e)}
  }
  function showSent(group,files){
    if(!files.length)return;
    const host=el("div",null,"model-images");
    inputs.draw(host,files);group.querySelector(".ai-ask").after(host);
  }
  const render=window.ShirosSources;
  const codeChat=window.ShirCodeChat.create({
    $,el,button,query,activate:()=>setSearch(false,true),locked:()=>selecting,projectId,
    createSource:async(turn,language)=>{
      const filename=prompt("在当前项目工作区新建文件，不覆盖已有文件。",language==="lean"?"Main.lean":"main.py");
      if(!filename)return;
      const data=await api("create-source",{thread,turn,code_project:projectId(),filename});
      status("已创建 "+data.created);
    },
    notify:status,resize:size,refs:{read},stopLean:run_id=>request("lean/studio-stop",{run_id}).catch(()=>{})
  });
  const accounts=window.ShirosAccounts;
  const harnessNames=Object.fromEntries(accounts.all().map(a=>[a.id,accounts.title(a.id)]));
  function getEffort(id){
    const p=state?.settings?.profiles[id];
    if(!p||window.ShirCode.local(p))return;
    const endpoint=(p.base||state.bases?.[p.provider]||"").replace(/\/+$/,"");
    const deep=/^https:\/\/api\.deepseek\.com(?:\/v1)?$/.test(endpoint);
    const gpt=endpoint==="https://api.openai.com/v1";
    const levels=p.effort_levels?.length?p.effort_levels:
      deep&&/^deepseek-(?:flash|v4-(?:flash|pro))$/.test(p.model)?["none","low","high","max"]:[];
    const key=JSON.stringify([id,endpoint,p.model,p.effort]);
    current.efforts??=new Map();
    const saved=current.efforts.get(key);
    const value=saved===""||levels.includes(saved)?saved:p.effort||"";
    return {value,levels,brand:deep?"deepseek":gpt?"codex":"api",
      set:effort=>current.efforts.set(key,effort),changed:value!==(p.effort||"")};
  }
  function applyEffort(data){
    const selected=getEffort(data.profile);
    if(selected?.changed)data.effort=selected.value;
  }
  const menus=window.ShirosHarnessMenu?.create({
    getEffort,
    anchor:$("driver"),codeChat,getChat:()=>$("model"),
    onSelect:cfg=>{current.driver=cfg;setSearch(false,false,cfg);status()},
    onRich:()=>showContext(),
    onChat:value=>{current.driver=null;$("model").value=value;$("model").onchange();setSearch(false)},
    onCode:value=>{codeChat.chooseModel(value);updateDriver();query.focus()},
    request:(action,data)=>request(action,data)
  });
  const driver=$("driver");
  function updateDriver(){
    const cfg=current.agent, code=$("code-model")?.selectedOptions[0];
    const choice=coding?code:$("model").selectedOptions[0];
    const caption=cfg?accounts.title(cfg.profile):(choice?.label||"选择模型").replace(/^本机 · /,"");
    driver.querySelector("span").textContent=caption;
    driver.title=cfg?caption+" · "+cfg.model:choice?.title||caption;
    driver.setAttribute("aria-label",(coding?"ShirCode 模型":"模型与 Harness")+" · "+caption);
    driver.hidden=searching;
    window.ShirosBalance?.composer(driver,state,searching||cfg?'':choice?.value);
  }
  driver.onclick=()=>{
    if(current.task&&!current.task.search)return handoff().catch(report);
    menus.open(coding?"code":"chat",current.agent||null);
  };
  $("code-model")?.addEventListener("change",updateDriver);
  if($("code-model")){
    $("code-model").hidden=true;
    new MutationObserver(updateDriver).observe($("code-model"),{childList:true});
  }
  $("stop").hidden=$("new").hidden=true;
  $("send").disabled=true;
  const errors = {
    "image.invalid":"图片无效，请重新选择 PNG、JPEG 或 WebP。","image.size":"图片超出大小限制。",
    "image.unsupported":"当前模型不能直接接收图片，请检查模型能力和附件授权。",
    "collection.invalid_workspace":"请选择现有的本机绝对目录，不可使用根目录或链接。",
    "run.invalid":"请检查回答和附件内容。",
    "run.limit":"本次交互已到上限，请在新的任务里继续。",
    "run.closed":"任务已结束，这条输入还没发出。",
    "run.expired":"这个问题已处理或已过期。",
    "project.changed":"工作区或项目已变化，请核对后重新生成。",
    "project.readonly":"目标工作区为只读，无法创建文件。",
    "project.filename":"请输入工作区内的文件名，不能包含路径。",
    "project.exists":"文件已存在，请更换文件名。",
    "project.workspace":"请先为当前项目设置工作区。",
    "project.write":"工作区写入失败。","project.instructions":"请检查项目的 AGENTS.md。",
    "collection.duplicate":"同一层级已经有同名项目或标签。",
    "collection.has_children":"请先处理下级项目或标签。",
    "collection.unknown_collection":"项目或标签已变化，请重新打开历史对话。",
    "settings.changed":"其他窗口已更改模型配置。请核对模型和资料范围后重新发送。",
    "permission.denied":"无权执行这个操作。", "request.invalid":"请检查填写的参数。",
    stale_pin:"固定的原文已更新，请取消固定后重新检索。", "stale citation":"原文已更新或撤回，请重新检索。",
    "select a reference":"请先从检索结果固定一份原文。", "empty attachment":"附件未提取到文字。",
    PolicyDenied:"模型未启用或资料未获外发授权，请检查设置中的 API 与模型。",
    ModelError:"模型调用未完成，请检查模型和连接设置。", ValueError:"资料范围或输入无效，请核对后重试。",
    "gguf.server_missing":"本机未找到 llama.cpp 运行程序。", "file type":"不支持此文件类型。"
  };
  function message(data) {
    const code=data.detail||data.error;
    return errors[code] || [errors[data.error]||data.error, data.detail].filter(Boolean).join(" · ");
  }
  function status(text="",problem=false) {
    $("status").classList.toggle("ai-bad",problem);
    $("status").textContent=text;
  }
  function report(e) {
    const text=e.message||String(e);
    if(sub.open)$("error").textContent=text;
    else if(prefs.open)$("prefs-note").textContent=text;
    else status(text,true);
  }
  async function request(action,data={},signal,stream=false) {
    const r=await fetch("/ui-api/"+action,{method:"POST",headers:{"Content-Type":"application/json","X-Shiros-Token":sessionStorage.getItem("shiros-token")||""},body:JSON.stringify(data),signal});
    if(!r.ok){
      const problem=await r.json().catch(()=>({error:"请求失败 · "+r.status}));
      if(problem.error==="settings.changed")await refresh(true);
      throw Error(message(problem));
    }
    return stream?r:r.json();
  }
  const api=(a,d,s)=>request("assistant/"+a,d,s);
  function modal(title,kind="") {
    if(prefs.open)prefs.close();
    $("sheet-title").textContent=title;
    $("error").textContent="";
    sub.dataset.kind=kind;
    const body=el("div",null,"ai-sheet-main");
    sub.querySelector(".ai-sheet-main").replaceWith(body);
    if(!sub.open)sub.showModal();
    return body;
  }
  $("close").onclick=()=>sub.close();
  function size() {
    query.style.height="auto";
    query.style.height=Math.min(query.scrollHeight,Math.max(84,Math.min(innerHeight*.28,240)))+"px";
    const interacting=!!(coding&&current.task?.live);
    $("queue").hidden=!interacting;$("queue").disabled=!query.value.trim();
    $("send").hidden=!!controller&&!interacting;
    $("send").disabled=(!query.value.trim()&&!(current.images.length&&acceptsImages()))||!state||!!controller&&!interacting||selecting;
  }
  function scroll(force=false) {
    if(force||follow)flow.scrollTop=flow.scrollHeight;
  }
  flow.addEventListener("scroll",()=>{follow=flow.scrollHeight-flow.clientHeight-flow.scrollTop<80},{passive:true});
  function visibleTurn() {
    root.classList.remove("ai-empty");
    $("new").hidden=false;
  }
  const modeSwitch=root.querySelector(".ai-switch");
  const slider=el("span",null,"ai-slider");
  slider.setAttribute("aria-hidden","true");modeSwitch.prepend(slider);
  function slideMode(){
    const target=document.getElementById("shircode-tasks")?.open?$("tasks"):
      modeSwitch.querySelector('[aria-pressed="true"]');
    if(!target?.offsetWidth)return;
    slider.style.width=target.offsetWidth+"px";
    slider.style.height=target.offsetHeight+"px";
    slider.style.transform="translate("+target.offsetLeft+"px,"+target.offsetTop+"px)";
    modeSwitch.classList.add("ai-switch-ready");
  }
  const trackModes=new ResizeObserver(slideMode);
  for(const b of modeSwitch.querySelectorAll("button"))trackModes.observe(b);
  let motion;
  function setSearch(value,code=false,agent=null) {
    if(selecting)return;
    menus?.close();
    const before=modeSwitch.getBoundingClientRect(),changed=coding!==code;
    scopes[Number(searching)]=scope.value;
    selections[Number(searching)]=snapshotSelection();
    searching=value;coding=code;current.agent=agent;
    $("chat").setAttribute("aria-pressed",String(!value&&!code));
    $("code").setAttribute("aria-pressed",String(code));
    $("context").hidden=code;
    $("code-controls").hidden=!code;
    $("filter").hidden=!!agent||code;
    $("attach").title=code?"选择 Python 或 Lean 源码":"添加附件或打开 ShirCode";
    $("attach").setAttribute("aria-label",$("attach").title);
    $("search").setAttribute("aria-pressed",String(value));
    $("send").innerHTML=icon(value?"search":"send");
    $("send").title=value?"检索 · Enter":"发送 · Enter";
    $("send").setAttribute("aria-label",$("send").title);
    query.placeholder=code?"描述要编写或修改的程序…":value?"检索全部授权资料…":"问点什么，或搜索你的资料…";
    if(agent)query.placeholder="发给 "+harnessNames[agent.profile]+"…";
    $("attach").hidden=false;
    if(acceptsImages()){
      $("attach").title="添加图片或附件";$("attach").setAttribute("aria-label",$("attach").title);
    }else if(agent||value){
      $("attach").title="识别图片、文档或语音";$("attach").setAttribute("aria-label",$("attach").title);
    }
    updateDriver();
    scope.value=scopes[Number(value)];
    restoreSelection();
    syncScope();
    drawImages();
    slideMode();
    if(changed&&before.width&&matchMedia("(prefers-reduced-motion:no-preference)").matches){
      const composer=root.querySelector(".ai-composer");
      motion?.cancel();
      const delta=before.top-modeSwitch.getBoundingClientRect().top;
      motion=composer.animate([{translate:"0 "+delta+"px"},{translate:"0 0"}],
        {duration:220,easing:"cubic-bezier(.2,.75,.22,1)"});
    }
    query.focus();
  }
  function showContext() {
    const wrap=$("context");
    wrap.replaceChildren();
    if(menus?.rich()&&!searching&&!coding)wrap.append(el("small","智能图文","ai-agent-range"));
    if(current.agent){
      const cfg=current.agent, count=cfg.share_count;
      wrap.append(el("small",inputs.modelName(cfg.model),"ai-agent-model"));
      wrap.append(el("small",[cfg.skydive?"Skydive":cfg.work_mode?"原生工作模式":"",
        cfg.effort?inputs.name(cfg.effort):"",cfg.acceptsImages?"支持图片":"",
        count===-1?"附带全部其他问答":count?"附带最近 "+count+" 轮中的其他问答":"仅新增输入",
        cfg.delegates.length?"可委派给 "+cfg.delegates.map(k=>harnessNames[k]).join("、"):"",
        cfg.profile==="opencode"?"本机":"使用原端上下文 · 可能计费"].filter(Boolean).join(" · "),"ai-agent-range"));
      return;
    }
    if(!searching && file.files[0])wrap.append(button(file.files[0].name+"  ×",()=>{file.value="";showContext()}));
    if(scope.value!=="input")for(const p of pins)wrap.append(button(p.title+"  ×",()=>unpin(p)));
    if((searching&&scope.value!=="all")||(!searching&&scope.value!=="auto"))
      wrap.append(button(scope.value==="selected"?
        snapshotSelection().sources.map(name).join("、")||"未选资料库":scope.selectedOptions[0].textContent,openPrefs));
    if($("mode").value&&$("mode").value!=="auto")wrap.append(button(name($("mode").value),openPrefs));
  }
  async function refresh(initial=false) {
    const n=++refreshNumber;
    const data=await api("state");
    if(n!==refreshNumber)return;
    if(state && !initial && state.settings_revision!==data.settings_revision){
      state.threads=data.threads;state.collections=data.collections;
      status(errors["settings.changed"],true);
      return;
    }
    if(initial&&state)selections[Number(searching)]=snapshotSelection();
    state=data;
    accounts.refresh();
    if (!data.features?.includes("shircode")) {
      status("当前后台仍是旧版，重启工作台服务后可使用 ShirCode 和新的 API 设置。",true);
    }
    if(initial) {
      codeChat.configure(data);
      const model=$("model"),mode=$("mode");
      mode.replaceChildren(); state.modes.forEach(m=>option(mode,m)); mode.value=state.settings.mode;
      model.replaceChildren();
      for(const [k,p] of Object.entries(state.settings.profiles)){
        if(!p.enabled && k!==state.settings.roles.chat)continue;
        const roles=Object.keys(state.settings.roles).filter(role=>state.settings.roles[role]===k);
        if(k!==state.settings.roles.chat&&((window.ShirCode.local(p)&&p.model==="shiros-retriever:4b")
          ||(roles.length&&roles.every(role=>["embedding","transcription","rerank"].includes(role)))))continue;
        option(model,k,k==="GGUF"&&p.provider==="llama.cpp"&&p.model.startsWith("gemma3:")?"本机 · Gemma 3 4B":k);
        model.lastChild.title=(p.provider==="opencode"?"ShirCode":p.provider)+" · "+p.model;
        model.lastChild.disabled=!p.enabled;
        if(["opencode","shircode"].includes(p.provider) && state.shircode_available===false)
          model.lastChild.title+=" · 本机运行程序不可用";
      }
      model.value=state.settings.roles.chat;
      model.title=model.selectedOptions[0]?.title||"对话模型";
      updateDriver();
      $("sources").replaceChildren();
      for(const s of state.sources){
        const n=el("input");n.type="checkbox";n.value=s;n.checked=s==="knowledge";
        n.onchange=clearFilters;
        $("sources").append(label(name(s),n));
      }
      restoreSelection();showContext();size();
    }
  }
  function activate() {
    if(!sessionStorage.getItem("shiros-token"))return;
    if(!state&&!pending)pending=refresh(true).catch(report).finally(()=>pending=null);
    size();
    if(!document.querySelector("dialog[open]") && matchMedia("(pointer:fine)").matches)query.focus({preventScroll:true});
    requestAnimationFrame(()=>{slideMode();scroll()});
  }
  // A running request owns its transcript and cancellation token. Moving between
  // rooms detaches DOM nodes, never the stream, and retains unsent local input.
  function park() {
    if(thread)selectionsByThread.set(thread,{chat:$("model").value,code:$("code-model").value});
    if(!current.task&&!query.value&&!current.images.length&&!file.files.length&&!codeChat.hasFile()&&!pins.length&&!(current.driver&&thread))return;
    selections[Number(searching)]=snapshotSelection();scopes[Number(searching)]=scope.value;
    Object.assign(current,{
      id:thread, nodes:[...flow.childNodes],top:flow.scrollTop, draft:query.value,
      file:file.files[0], pins,scopes,selections,searching,coding,code:codeChat.snapshot(),
      model:$("model").value,mode:$("mode").value,follow,
      title:current.title||state.threads.find(t=>t.id===thread)?.title||query.value.slice(0,64)||"未发送的草稿"
    });
    parked.add(current);
  }
  function reset(id=null) {
    if(selecting)return false;
    menus?.close();
    current=session(id);controller=null;runId=null;
    codeChat.reset();thread=id;pins=[];file.value="";query.value="";status();
    const previous=selectionsByThread.get(id);
    if(state){
      const picker=$("model");
      picker.value=previous?.chat||state.settings.roles.chat;
      if(picker.selectedIndex<0||picker.selectedOptions[0]?.disabled)picker.value=state.settings.roles.chat;
      picker.onchange();
      if(previous?.code)codeChat.chooseModel(previous.code);
    }
    flow.replaceChildren();root.classList.add("ai-empty");
    $("new").hidden=true;follow=true;
    clearFilters();scopes=["auto","all"];selections=[null,null];restoreSelection();scope.value=searching?"all":"auto";
    setSearch(false);busy(false);return true;
  }
  function resumeRoom(room) {
    parked.delete(room);
    current=room;thread=room.id;controller=room.task?.controller||null;runId=room.task?.runId||null;
    flow.replaceChildren(...room.nodes);delete room.nodes;
    if(flow.childElementCount)visibleTurn();
    pins=room.pins;scopes=room.scopes;selections=room.selections;
    searching=room.searching;scope.value=scopes[Number(searching)];restoreSelection();
    codeChat.restore(room.code);
    if(Array.from($("model").options).some(o=>o.value===room.model)) {
      $("model").value=room.model;$("model").onchange();
    }
    $("mode").value=room.mode;
    if(room.file){const transfer=new DataTransfer();transfer.items.add(room.file);file.files=transfer.files}
    query.value=room.draft;
    setSearch(searching,room.coding,room.agent||null);
    if(room.generation){room.generation();room.generation=null}
    busy(!!controller);status(room.text);follow=room.follow;
    if(follow)scroll(true);else flow.scrollTop=room.top;
  }
  // One list for both the brand switch and the composer's history shortcut.
  const rail=document.getElementById("workspace-sidebar"), brand=rail.querySelector(".brand");
  const historyPane=$("sidebar-history"), threadList=el("div",null,"ai-threads");
  const findThread=el("input"), findBox=el("div",null,"ai-find");
  findThread.type="search";findThread.placeholder="查找历史对话";
  findThread.setAttribute("aria-label",findThread.placeholder);
  findBox.innerHTML=icon("search");findBox.append(findThread);
  const newThread=button("新对话",()=>startThread(),"ai-start");
  newThread.insertAdjacentHTML("afterbegin",icon("fresh"));
  const treeHost=el("div",null,"ai-tree"),listArea=el("div",null,"ai-rail-list");
  const sourcesIndex=new Map(),pendingIndex=new Set(),unavailable=new Set();
  const heading=el("div",null,"ai-history-title"),sync=button("",()=>syncHistory(true),"ai-tree-tool");
  sync.innerHTML=icon("retry");sync.title="刷新全部对话";sync.setAttribute("aria-label",sync.title);
  const syncStatus=el("span");
  heading.append(el("h2","历史对话"),syncStatus,sync);
  listArea.append(treeHost,heading,threadList);
  const sources={...harnessNames,archive:"OpenCode 原库"};
  document.addEventListener("shiros:accounts-changed",()=>{
    for(const a of accounts.all()){
      const fresh=!sources[a.id];
      sources[a.id]=harnessNames[a.id]=accounts.title(a.id);
      if(fresh&&!historyPane.hidden&&state?.features?.includes("native_index"))loadIndex(a.id,false);
    }
    if(state){drawThreads();updateDriver()}
  });
  document.addEventListener("shiros:account-login",e=>{
    sourcesIndex.delete(e.detail);
    if(!historyPane.hidden)loadIndex(e.detail,true);
  });
  async function loadIndex(key,force){
    const old=sourcesIndex.get(key);
    if(pendingIndex.has(key)||!force&&old&&Date.now()-old.at<120000)return;
    const archive=key==="archive",profile=archive?"opencode":key;
    pendingIndex.add(key);unavailable.delete(key);
    try{
      const data=await request(archive?"native/archive":"native/index",{profile});
      if(!Array.isArray(data.items)||!archive&&!data.identity)throw Error("index");
      sourcesIndex.set(key,{data:{...data,archive},at:Date.now()});
      if(!archive)document.dispatchEvent(new CustomEvent("shiros:native-index",{detail:{profile,data}}));
    }catch(e){
      sourcesIndex.delete(key);
      if(!["missing","no_archive","denied"].includes(e.message))unavailable.add(key);
      if(!archive)document.dispatchEvent(new CustomEvent("shiros:native-index",{detail:{profile}}));
    }finally{pendingIndex.delete(key);drawThreads()}
  }
  function syncHistory(force=false){
    if(!state?.features?.includes("native_index"))return;
    for(const key of Object.keys(sources))loadIndex(key,force);
    if(force)refresh(false).then(drawThreads).catch(report);
    drawThreads();
  }
  document.addEventListener("shiros:native-saved",e=>{
    sourcesIndex.delete(e.detail);
    if(!historyPane.hidden)loadIndex(e.detail,true);
  });
  function indexedThreads(saved){
    const known=new Map(),result=[];
    for(const t of saved)for(const [profile,id] of t.native||[])known.set(profile+"/"+id,t);
    for(const key of Object.keys(sources)){
      const index=sourcesIndex.get(key)?.data;
      if(!index)continue;
      const profile=index.archive?"opencode":key;
      for(const item of index.items){
        const id=profile+"/"+item.id,old=known.get(id);
        if(old){
          if(!old.origin)(old.aliases??=[]).push(sources[key]+" "+item.title);
          continue;
        }
        const raw=item.updated,when=new Date(typeof raw==="number"?raw*1000:raw);
        const t={id,origin:key,profile,sid:item.id,title:item.title,updated_at:isNaN(when)?"":when.toISOString()};
        result.push(t);known.set(id,t);
      }
    }
    return result;
  }
  function openBoard(){
    if(!window.ShirosBoard||!state)return status("发言板正在准备，请稍后再试。",true);
    return window.ShirosBoard.open(state);
  }
  const boardLink=button("发言板",openBoard,"ai-board-entry");
  boardLink.insertAdjacentHTML("afterbegin",icon("agents"));
  boardLink.id="ai-board";
  const homeActions=el("div",null,"ai-home-actions");
  homeActions.append(newThread,boardLink);
  historyPane.append(homeActions,findBox,listArea);
  async function changeOrganization(organization,id=null){
    const response=await api("organize",{organization,thread:id});
    state.threads=response.threads;state.collections=response.collections;
    drawThreads();
  }
  const library=window.ShirosThreadLibrary.create({host:treeHost,el,button,icon,modal,sub,label,
    change:changeOrganization,remove:removeThread,update:()=>{
      if(!current.id&&!current.task)current.classification=library.initial();
      drawThreads();
    }});
  async function removeThread(t){
    const room=[current,...parked].find(r=>(r.id||r.key)===t.id);
    if(room?.task)throw Error("这条对话仍在生成，请先停止该对话的生成。");
    if(selecting||!confirm("删除此对话及全部历史消息？"))return false;
    selecting=true;lockHistory();size();
    try{
      if(!t.id.startsWith("local-"))await api("forget",{thread:t.id});
      state.threads=state.threads.filter(x=>x.id!==t.id);
      selectionsByThread.delete(t.id);
    }finally{selecting=false;lockHistory();size()}
    if(room===current)reset();else if(room)parked.delete(room);
    drawThreads();return true;
  }
  function closeMobileRail(){
    if(rail.classList.contains("open"))document.getElementById("sidebar-close").click();
    query.focus({preventScroll:true});
  }
  function reveal(target){
    if(!matchMedia("(prefers-reduced-motion: no-preference)").matches)return;
    target.animate([{opacity:.3,translate:"0 6px"},{opacity:1,translate:"0 0"}],
      {duration:190,easing:"cubic-bezier(.2,.75,.22,1)"});
  }
  function startThread(){
    if(selecting)return;
    park();reset();current.classification=library.initial();
    findThread.value="";drawThreads();closeMobileRail();
    reveal(root.querySelector(".ai-composer"));
  }
  function syncBrand(){
    const home=$("open").getAttribute("aria-current")==="page";
    if(!home)historyPane.hidden=true;
    const navigation=document.getElementById("rail-navigation");
    navigation.hidden=navigation.inert=!historyPane.hidden;
    historyPane.inert=historyPane.hidden;
    const en=window.ShirosI18n?.language==="en";
    const label=home?(historyPane.hidden?(en?"Show chat history":"切换到历史对话"):
      (en?"Show workspace":"返回工作区导航")):(en?"Back to chat":"返回对话");
    brand.dataset.hint=label;brand.setAttribute("aria-label","ShirOS · "+label);
    if(home)brand.setAttribute("aria-expanded",String(!historyPane.hidden));
    else brand.removeAttribute("aria-expanded");
  }
  document.addEventListener("shiros-locale-changed",syncBrand);
  new MutationObserver(syncBrand).observe($("open"),{attributes:true,attributeFilter:["aria-current"]});
  syncBrand();
  const activeProject=el("div","","ai-code-project");
  $("code-controls").prepend(activeProject);
  function drawThreads(){
    if(!state)return;
    const project=projectId();
    const target=state.collections?.find(n=>n.id===project);
    activeProject.hidden=!target;
    activeProject.textContent=target?"项目 · "+target.name:"";
    activeProject.title=target?.configuration?.workspace||"";
    if(historyPane.hidden)return;
    library.draw(state);
    const term=findThread.value.trim().toLowerCase();
    const rows=document.createDocumentFragment();
    const rooms=new Map([...parked,current].map(r=>[r.id||r.key,r]));
    const saved=new Map(state.threads.map(t=>[t.id,{...t}]));
    const native=indexedThreads(saved.values());
    const live=[...rooms.entries()].filter(([id,r])=>r.task||(!saved.has(id)&&r.title))
      .map(([id,r])=>saved.get(id)||{id,title:r.title,...r.classification});
    const activeIds=new Set(live.map(t=>t.id));
    const timeline=[...saved.values(),...native].filter(t=>!activeIds.has(t.id));
    timeline.sort((a,b)=>(Date.parse(b.updated_at)||0)-(Date.parse(a.updated_at)||0));
    syncStatus.textContent=pendingIndex.size?"同步中":unavailable.size?unavailable.size+" 个来源未连接":"";
    syncStatus.title=[...unavailable].map(k=>sources[k]).join("、");
    sync.classList.toggle("ai-syncing",pendingIndex.size>0);
    for(const t of [...live,...timeline]){
      const room=rooms.get(t.id),labels=library.labels(t);
      if(!room?.task&&!library.matches(t))continue;
      const source=t.origin?sources[t.origin]:[...new Set((t.native||[]).map(([k])=>sources[k]))].join(" · ")||"ShirOS";
      if(![t.title,labels,source,...t.aliases||[]].join(" ").toLowerCase().includes(term))continue;
      const tr=el("div",null,"ai-thread");
      const open=button(t.title,()=>{
        if(!t.origin)return selectThread(t.id);
        const index=sourcesIndex.get(t.origin)?.data;
        if(index&&!selecting){closeMobileRail();window.ShirosAgents.open(t.profile,t.sid,index)}
      });
      if(t.origin)tr.dataset.source=t.origin;
      open.title=t.title;
      if(room?.task) {
        open.prepend(el("span",null,"ai-in-progress"));
        open.append(el("small",room.task.search?"检索中":"生成中"));
      } else if(labels||room?.draft)open.append(el("small",[room?.draft&&"草稿",labels].filter(Boolean).join(" · ")));
      const updated=t.updated_at||room?.born;
      if(updated){
        const date=new Date(updated);
        const clock=el("time",date.toLocaleString(),"ai-thread-time");
        if(t.origin||t.native?.length)clock.textContent=source+" · "+date.toLocaleString(undefined,{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
        clock.title=date.toLocaleString();
        clock.dateTime=updated;open.append(clock);
      }
      if(room===current)open.setAttribute("aria-current","true");
      tr.append(open);
      if(!t.origin&&(!t.id.startsWith("local-")||!room?.task)){
        const temp=t.id.startsWith("local-");
        const edit=button("",()=>temp?removeThread(t):library.organize(t),"ai-delete");
        edit.title=temp?"移除草稿":"整理对话";
        edit.setAttribute("aria-label",edit.title+" · "+t.title);
        edit.innerHTML=icon(temp?"close":"dots");tr.append(edit);
      }
      rows.append(tr);
    }
    if(!rows.childElementCount)rows.append(el("p",pendingIndex.size?"正在同步对话…":term?"没有匹配的对话":"还没有保存的对话。"));
    threadList.replaceChildren(rows);lockHistory();
  }
  function lockHistory(){
    for(const b of historyPane.querySelectorAll("button"))b.disabled=selecting;
  }
  async function selectThread(id){
    if(selecting)return;
    if(id===(current.id||current.key)){closeMobileRail();return}
    const room=[...parked].find(r=>(r.id||r.key)===id);
    if(room){
      park();reset();resumeRoom(room);drawThreads();closeMobileRail();reveal(flow);return;
    }
    selecting=true;size();lockHistory();query.readOnly=true;
    let d;
    try{d=await api("history",{thread:id})}
    finally{selecting=false;size();lockHistory();query.readOnly=false}
    if(historyPane.hidden||$("open").getAttribute("aria-current")!=="page")return;
    if(!d.turns.length){
      await refresh(false);drawThreads();throw Error("这条对话已不可用。");
    }
    park();reset(id);
    for(const turn of d.turns){
      const count=turn.metadata.native?.images||turn.metadata.images;
      const group=ask(turn.question,count?"图片 × "+count:"");
      answer(group,turn.answer,turn.question,turn.id,turn.metadata);
      if(turn.created_at)group.title=new Date(turn.created_at).toLocaleString();
    }
    const latest=d.turns.at(-1);
    if(latest?.metadata?.shircode){
      codeChat.resume(latest);
      if(!selectionsByThread.has(id)&&latest.metadata.profile && latest.metadata.profile!=="__shircode__"){
        const prior=latest.metadata.profile;
        if(prior!=="GGUF"&&!codeChat.chooseModel(prior))status("上次使用的 ShirCode 模型不可用，请在发送前重新选择。",true);
      }
    }
    drawThreads();scroll(true);closeMobileRail();reveal(flow);
  }
  async function openHistory(){
    if(rail.inert)document.getElementById("mobile-nav-toggle").click();
    historyPane.hidden=false;syncBrand();
    if(!state)threadList.replaceChildren(el("p","正在读取…"));
    drawThreads();
    if(matchMedia("(pointer:fine)").matches)findThread.focus({preventScroll:true});
    try{
      if(pending)await pending;
      else await refresh(!state);
      syncHistory();drawThreads();
    }catch(e){
      threadList.replaceChildren(el("p","读取失败，请重试。"),button("重试",openHistory));throw e;
    }
  }
  function toggleHistory(){
    if(historyPane.hidden){openHistory().catch(report);return}
    historyPane.hidden=true;syncBrand();brand.focus();
  }
  findThread.oninput=drawThreads;
  historyPane.addEventListener("keydown",e=>{
    if(e.key==="Escape"){
      e.preventDefault();e.stopPropagation();
      if(findThread.value){findThread.value="";drawThreads();findThread.focus()}
      else toggleHistory();
    }else if(e.key==="Enter"&&e.target===findThread&&!e.isComposing){
      threadList.querySelector(".ai-thread button")?.click();
    }
  });
  function savedThread(){
    if(!historyPane.hidden)refresh(false).then(drawThreads).catch(report);
  }
  function unpin(p){pins=pins.filter(x=>x!==p);showPins()}
  function showPins(){
    $("pins").replaceChildren();
    for(const p of pins)$("pins").append(button(p.title+" ×",()=>unpin(p)));
    showContext();
  }
  function pin(h){
    if(!pins.some(p=>p.id===h.id&&p.source===h.source)){
      pins.push({...h,anchor:h.hit_start??h.lo??h.start});
    }
    if(scope.value==="input")scope.value="pinned";
    showPins();query.focus();
  }
  function clearFilters(){for(const f of $("filters").querySelectorAll("select"))f.value=""}
  async function filters(){
    if(options)return;
    const data=await api("options");
    if(options)return;
    options=data;
    for(const key of ["project","folder","tag_id","kind"]){
      const s=el("select");s.dataset.field=key;option(s,"","不限");
      for(const item of options[key]||["work","recording","release","track","person","group","organization"].map(id=>({id,title:name(id)})))option(s,item.id,item.title);
      s.onchange=()=>{
        const value=s.value;clearFilters();s.value=value;
        if(value)for(const c of $("sources").querySelectorAll("input"))
          c.checked=c.value===({project:"knowledge",folder:"file",tag_id:"memory",kind:"music"})[key];
      };
      $("filters").append(label(name(key),s));
    }
  }
  function syncScope(){
    $("choice").hidden=scope.value!=="selected";
    if(!$("choice").hidden)filters().catch(report);
    $("prefs-note").textContent=scope.value==="input"?"本轮不读取历史和已固定资料。":
      scope.value==="pinned"?"本轮只读取固定的原文，不带入历史。":
      "检索会使用所选资料范围。外接模型按各自的资料授权调用。";
    showContext();
  }
  function openPrefs(){
    if(!state){activate();return}
    scope.querySelector('[value="input"]').disabled=searching;
    syncScope();showPins();prefs.showModal();
  }
  async function read(h) {
    const n=modal(h.title,"source"); n.textContent="正在读取原文…";
    let r;
    try {
      r=await api("read",{pins:[{source:h.source,id:h.id,revision:h.revision,fingerprint:h.fingerprint}]});
    }catch(e){
      n.textContent="来源已变更或无权读取，请重新检索。";
      return;
    }
    if(!n.isConnected||!sub.open)return;
    n.replaceChildren(render.original(h,r));
  }
  function exportDraft(q,text,card,turn,meta) {
    const body=modal(card?"整理为知识卡草稿":"提取为候选记忆","draft");
    const form=el("form",null,"ai-draft"),title=el("input"),editor=el("textarea");
    const ref=thread;
    title.required=editor.required=true; title.maxLength=160;
    title.value=q.replace(/\s+/g," ").slice(0,80);
    editor.value=text;editor.rows=Math.min(14,Math.max(6,Math.ceil(text.length/55)+3));
    const count=el("span"),foot=el("footer"),save=el("button",card?"保存草稿":"提交待审","ai-primary");
    const note=el("div",null,"ai-draft-note");
    const used=meta.context?.used||[];
    note.append(el("span",card?"知识卡 · 阅读笔记":"普通记忆 · 待审核"),count);
    const changed=()=>{
      count.textContent=editor.value.length.toLocaleString()+" 字";
      save.disabled=!title.value.trim()||!editor.value.trim();
    };
    title.oninput=editor.oninput=changed;changed();
    form.append(note,label("标题",title),label("正文",editor));
    const provenance=el("div",null,"ai-provenance");
    provenance.append(el("span","来源 · 本轮对话"+(used.length?"，含 "+used.length+" 份引用":"")));
    for(const hit of used)provenance.append(el("span","["+hit.n+"] "+hit.title));
    foot.append(button("取消",()=>sub.close()),save);
    form.append(provenance,foot);body.append(form);
    form.onsubmit=async e=>{
      e.preventDefault();if(save.disabled)return;
      save.disabled=title.disabled=editor.disabled=true;
      try {
        const refs=used.map(h=>"["+h.n+"] "+h.title).join("\n");
        const source="来源 · ShirOS 对话「"+q.replace(/\s+/g," ").slice(0,80)+"」";
        const data=editor.value.trim()+"\n\n"+source+(refs?"\n"+refs:"");
        if(card)await request("kb/entry-save",{
          request_id:crypto.randomUUID(),title:title.value.trim(),kind:"reading_note",
          status:"draft",epistemic_level:"E0",body:data,
          metadata:{assistant:{thread:ref,turn,refs:used.map(({n,source,id,revision,citation})=>({n,source,id,revision,citation}))}},
        });
        else{const p=await request("preview",{title:title.value.trim(),kind:"markdown",text:data});await request("stage",{id:p.id})}
        if(body.isConnected)sub.close();
        status(card?"已保存到知识库草稿":"已提交候选记忆，等待审核");
      }catch(err){save.disabled=title.disabled=editor.disabled=false;report(err)}
    };
    title.focus();title.select();
  }
  function ask(q,attachment="") {
    visibleTurn();
    const group=el("article",null,"ai-turn");
    group.append(el("div",q,"ai-ask"));
    if(attachment)group.append(el("small",attachment,"ai-attachment"));
    flow.append(group);scroll(true);return group;
  }
  function showProcess(node,kind,chunk){
    if(!chunk||!node)return;
    let panel=node.parentElement.querySelector(".ai-model-process[data-kind="+kind+"]");
    if(!panel){
      panel=el("details",null,"ai-model-process");
      panel.dataset.kind=kind;
      panel.append(el("summary",kind==="reasoning"?"思考过程":"思考摘要"),el("div"));
      node.before(panel);
    }
    panel.lastChild.append(document.createTextNode(chunk));
  }
  function answer(group,text,q,id,meta,node,attachment) {
    if(meta.shircode)return codeChat.render(group,text,meta,id);
    if(!node){node=el("div",null,"ai-reply");group.append(node)}
    render.renderText(node,text,meta,read,prompt=>{
      if(query.value.trim()&&query.value.trim()!==prompt&&!confirm("替换当前草稿？"))return;
      query.value=prompt;size();query.focus();
    });
    const actions=el("div",null,"ai-tools");
    const copy=button("复制",async()=>{
      await navigator.clipboard.writeText(text);copy.textContent="已复制";
      setTimeout(()=>copy.textContent="复制",1800);
    });
    const replay=meta.replay;
    const again=button(replay?"重新生成":"复用问题",async()=>{
      if(controller)return;
      if(!replay){
        if(!canDiscard())return;
        query.value=q;size();query.focus();
        status("这条历史未记录完整的模型与范围，请核对后发送。");return;
      }
      if(replay.settings_revision!==state.settings_revision){
        status("模型配置已变化，请核对当前模型和范围，再手动发送。",true);return;
      }
      if(replay.attachment&&!attachment){
        const form=modal("重新选择原附件","add");
        form.append(el("p","历史记录没有保存附件原件，请重新选择 "+replay.attachment));
        const input=el("input");input.type="file";form.append(input);
        input.onchange=()=>{
          const restored=input.files[0];if(!restored)return;
          if(restored.name!==replay.attachment){$("error").textContent="文件名与原附件不一致。";return}
          sub.close();run(false,q,id,replay,restored).catch(report);
        };
        return;
      }
      return run(false,q,id,replay,attachment);
    });
    actions.append(copy,again,button("整理为知识卡",()=>exportDraft(q,text,true,id,meta)),button("提取候选记忆",()=>exportDraft(q,text,false,id,meta)));
    if(meta.native){
      const n=meta.native;
      const detail=el("details",null,"ai-native-detail");
      detail.append(el("summary",[harnessNames[n.profile],n.model,n.skydive?"Skydive":n.work_mode?"原生工作模式":"",
        n.effort?inputs.name(n.effort):"",
        n.used!=null?n.used.toLocaleString()+(n.window?" / "+n.window.toLocaleString():"")+" tokens":"",
        n.shared?"附带 "+n.shared+" 轮":""].filter(Boolean).join(" · ")));
      if(n.summary&&!group.querySelector(".ai-model-process[data-kind=summary]"))showProcess(node,"summary",n.summary);
      for(const child of n.children||[])detail.append(el("p",harnessNames[child.target]+" · "+child.text));
      detail.append(button("查看原生会话",()=>window.ShirosAgents.open(n.profile,n.id)));
      group.append(detail,actions);
    }else group.append(render.refs(meta,read),actions);
    if(/^```(?:python|py|lean4?)\s*$/im.test(text)){
      const match=text.match(/^```(python|py|lean4?)[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/im);
      if(match)actions.append(button("用 ShirCode 继续",()=>codeChat.use({title:"对话中的代码",
        language:match[1].toLowerCase().startsWith("py")?"python":"lean",code:match[2]
      })));
    }
  }
  function uploading(f,signal) {
    if(f.size>11500000)throw Error("附件超出 11.5 MB");
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      const stop=()=>reader.abort();
      signal.addEventListener("abort",stop,{once:true});
      reader.onloadend=()=>signal.removeEventListener("abort",stop);
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(Error("附件读取失败"));
      reader.onabort=()=>reject(new DOMException("停止","AbortError"));
      reader.readAsDataURL(f);
    });
  }
  function busy(value) {
    $("stop").hidden=!value;$("send").hidden=value;
    const steering=value&&coding&&current.task?.live;
    driver.classList.toggle("ai-can-transfer",!!(value&&!current.task?.search));
    if(value&&!current.task?.search){
      driver.title="切换模型或 Harness，交接当前任务";
      driver.setAttribute("aria-label",driver.title);
    }else if(state)updateDriver();
    if(coding){
      query.placeholder=steering?"补充要求，Enter 插话，或点排队…":"描述要编写或修改的程序…";
      $("send").title=steering?"插话 · Enter":"发送 · Enter";
      $("send").setAttribute("aria-label",$("send").title);
    }
    lockHistory();size();
  }
  function beginRequest(q,search=false){
    const owner=current;
    controller=new AbortController();
    let release;
    const finished=new Promise(resolve=>{release=resolve});
    const chooser=new AbortController();
    const task=owner.task={controller,runId,search,question:q,origin:driver.title,finished,chooser};
    owner.title=state.threads.find(t=>t.id===owner.id)?.title||owner.title||q.slice(0,64);
    drawThreads();
    return {
      owner,signal:controller.signal,task,
      status(text="",bad=false){
        owner.text=text;
        if(current===owner)status(text,bad);
      },
      scroll(force=false){if(current===owner)scroll(force)},
      saved(id){
        const assignment=owner.id?null:owner.classification;
        owner.id=id;
        if(current===owner)thread=id;
        if(assignment){
          changeOrganization({action:"classify",name:owner.title,...assignment},id)
            .catch(()=>{savedThread();report(Error("对话已保存，项目或标签已变化，请重新整理。"))});
        }else savedThread();
      },
      transferred(group){
        if(!task.transfer)return false;
        group.append(el("small","已请求停止，以下由新模型接手。","ai-agent-heading"));
        this.status();this.scroll();
        return true;
      },
      finish(){
        chooser.abort();release();
        owner.task=null;
        if(current===owner){controller=null;runId=null;busy(false)}
        drawThreads();
      }
    };
  }
  async function runCode(q){
    const project=projectId();
    const spec=codeChat.build(q,project);
    if(!spec)return;
    const req=spec.code_request, inline=state.features?.includes("shircode_inline");
    const data={profile:spec.profile,code_request:req,code_project:project,settings_revision:state.settings_revision};
    applyEffort(data);
    if(inline){
      runId=crypto.randomUUID();
      Object.assign(data,{code_inline:true,thread,turn:spec.turn,run_id:runId});
    }
    const job=beginRequest(q),signal=job.signal;
    query.value="";busy(true);follow=true;
    const group=ask(q), node=el("pre",null,"ai-code-stream");
    job.task.node=node;
    group.append(node);query.focus();job.status("ShirCode 正在准备…");
    let receipt,live;
    try{
      const response=await request("assistant/shircode",data,signal,true);
      if(inline){
        live=window.ShirCode.livePanel(group,node,data.run_id,signal,req.send_external);
        job.owner.task.live=live;
        if(current===job.owner){busy(true);query.focus()}
      }
      for await(const event of window.ShirCode.events(response,signal)){
        signal.throwIfAborted();
        if(receipt)throw Error("生成回执异常。");
        live?.receive(event);
        if(event.form||event.team||event.worker||event.summary||event.progress||event.continue)job.scroll();
        if(event.error)throw Error(message(event));
        if(event.step)job.status([event.agent,event.step].filter(Boolean).join(" · "));
        if(event.delta){node.append(document.createTextNode(event.delta));job.status("正在生成…");job.scroll()}
        if(event.done)receipt=event;
      }
      signal.throwIfAborted();
      if(!receipt)throw Error("生成中断。");
      if(["create","revise"].includes(req.task)&&!receipt.code)
        throw Error("未收到完整且可用的单份源码，已保留原始输出。");
      if(!receipt.code&&!node.textContent.trim())throw Error("未收到有效回复。");
      if(receipt.saved)job.saved(receipt.thread);
      window.ShirosBalance?.refresh(spec.profile);
      const meta={calls:receipt.calls,warnings:receipt.warnings,
        shircode:{language:req.language,task:req.task,proposal:!!receipt.code,parent:spec.turn,interactions:receipt.interactions,stages:receipt.stages}};
      const complete=()=>{
        codeChat.render(group,receipt.code||node.textContent,meta,receipt.turn,req.code);
        node.remove();
      };
      if(current===job.owner)complete();
      else job.owner.generation=complete;
      if(!receipt.saved)group.append(el("div","本轮未写入历史，请及时复制需要的内容。","ai-failed"));
      job.status();job.scroll();
    }catch(e){
      if(job.transferred(group))return;
      if(current===job.owner){if(!query.value)query.value=q}
      else if(!job.owner.draft)job.owner.draft=q;
      group.append(el("div",signal.aborted?"已停止生成。":e.message,"ai-failed"));
      job.status();job.scroll();
    }finally{live?.finish();job.finish()}
  }
  function projectId(){
    const saved=state?.threads?.find(t=>t.id===thread);
    return saved?saved.project||null:current.classification?.project||null;
  }
  async function insertCode(kind){
    const text=query.value.trim(),owner=current,live=owner.task?.live;
    if(!live||!text||owner.posting)return;
    if(text.length>12000)throw Error("编程要求最多 12000 个字符。");
    owner.posting=true;
    try{
      if(await live.submit({kind,text})){
        if(current===owner&&query.value.trim()===text){query.value="";size();query.focus()}
        else if(current!==owner&&owner.draft?.trim()===text)owner.draft="";
      }
    }finally{owner.posting=false}
  }
  $("queue").onclick=()=>insertCode("queue").catch(report);
  async function runAgent(q,transfer=false){
    const cfg=current.agent;
    const images=transfer?[]:current.images;
    runId=crypto.randomUUID();
    const data={...cfg,inline:true,thread,run_id:runId,confirm:true,text:q,interactive:!!menus?.rich()};
    delete data.acceptsImages;
    if(transfer)Object.assign(data,{handoff:true,interactive:false,work_mode:false,skydive:false,share_count:0,delegates:[]});
    if(cfg.share_count||cfg.work_mode||images.length||cfg.delegates?.length){
      const owner=current;
      selecting=true;size();lockHistory();
      try{
        if(images.length)data.images=await inputs.encode(images);
        if((cfg.share_count||cfg.work_mode||cfg.delegates?.length)&&!await window.ShirosAgents.preview(data))return;
        if(current!==owner||current.agent!==cfg||thread!==data.thread||current.images!==images)return;
      }finally{selecting=false;size();lockHistory()}
    }
    const job=beginRequest(q),signal=job.signal;
    job.owner.task.profile=cfg.profile;
    if(!transfer){current.images=[];drawImages();query.value=""}
    busy(true);query.focus();follow=true;
    const group=ask(q),provider=harnessNames[cfg.profile];
    showSent(group,images);
    const head=el("small",provider+" · "+cfg.model,"ai-agent-heading"),node=el("div","","ai-reply");
    job.task.node=node;group.append(head,node);
    job.status("正在核对原生会话…");
    let saved=false;
    try{
      const stream=await request("native/send",data,signal,true);
      const reader=stream.body.pipeThrough(new TextDecoderStream()).getReader();
      let tail="";
      for(;;){
        const step=await reader.read();if(step.done)break;
        const lines=(tail+step.value).split("\n");tail=lines.pop();
        for(const line of lines){
          if(!line)continue;
          const e=JSON.parse(line);
          if(e.kind==="error"){
            if(["changed","auth","model"].includes(e.error))menus.invalidate(cfg.profile);
            throw Error(window.ShirosAgents.describe(e.error));
          }
          if(e.kind==="approval"||e.kind==="resolved")window.ShirosAgents.review(e,data);
          if(e.kind==="session")job.status(provider+" 正在生成…");
          if(e.kind==="delegation")job.status("子智能体 · "+harnessNames[e.target]+" · "+e.text);
          if(e.kind==="activity"){
            job.status(e.item_id?"正在使用工具…":e.text);
            if(e.item_id)window.ShirosAgents.toolEvent(group,e);
          }
          if(e.kind==="summary"||e.kind==="reasoning")showProcess(node,e.kind,e.text);
          if(e.kind==="text")node.append(document.createTextNode(e.text));
          if(e.kind==="saved"){
            saved=true;job.saved(e.thread);head.remove();
            answer(group,node.textContent,q,e.turn,e.meta,node);
            job.status();
          }
          job.scroll();
        }
      }
      if(!saved)throw Error("未收到完整回执，请核对原生会话记录。");
    }catch(err){
      if(saved||job.transferred(group))return;
      const note=el("div",signal.aborted?"已请求停止，原端可能已保存部分回复。":err.message,"ai-failed");
      note.append(button("恢复输入",()=>{if(!(query.value||current.images.length)||confirm("替换当前草稿？")){
        query.value=q;current.images=images.slice();drawImages();query.focus();
      }}));
      group.append(note);job.status();job.scroll();
    }finally{window.ShirosAgents.clearReview?.(data.run_id);job.finish()}
  }
  async function run(search=searching,q=query.value.trim(),turn=null,replay=null,savedFile=null,transfer=false){
    if(controller&&coding&&current.task?.live&&!turn)return insertCode("steer");
    if(controller||selecting||!state)return;
    const images=transfer||turn||search||coding?[]:current.images;
    if(images.length&&!acceptsImages()){status(errors["image.unsupported"],true);return}
    if(!q&&images.length)q="请查看所附图片。";
    if(!q)return;
    if(coding&&!turn)return runCode(q);
    if(current.agent&&!turn)return runAgent(q,transfer);
    const chosen=replay?.scope||scope.value;
    if(!replay&&chosen==="selected"&&!$("sources").querySelector("input:checked")){
      status("请先选择资料库。",true);openPrefs();return;
    }
    if(!replay&&chosen==="pinned"&&!pins.length){status(errors["select a reference"],true);return}
    if(!replay&&!$("limit").checkValidity()){openPrefs();$("limit").reportValidity();return}
    const data={query:q,thread,turn,interactive:!!menus?.rich(),settings_revision:state.settings_revision,scope:chosen,mode:$("mode").value,profile:$("model").value,full:$("full").checked,
      compress:$("compress").checked,role:$("image").value,review:$("review").value,
      pins:pins.map(({source,id,revision,fingerprint,anchor})=>({source,id,revision,fingerprint,anchor})),
      sources:Array.from($("sources").querySelectorAll("input:checked"),n=>n.value)};
    if($("limit").value)data.limit=Number($("limit").value);
    if(chosen==="selected")for(const s of $("filters").querySelectorAll("select"))if(s.value)data[s.dataset.field]=s.value;
    if(replay){
      Object.assign(data,replay);delete data.attachment;
      for(const key of ["project","folder","kind","tag_id","limit"])if(!replay[key])delete data[key];
    }
    if(!search)applyEffort(data);
    if(transfer)Object.assign(data,{handoff:true,scope:"input",interactive:false,sources:[],pins:[],review:"off"});
    const upload=transfer?null:turn?savedFile:(!search&&file.files[0]);
    runId=crypto.randomUUID();
    if(runId)data.run_id=runId;
    const job=beginRequest(q,search),signal=job.signal;
    if(!turn&&!transfer){query.value="";if(upload)file.value="";if(images.length)current.images=[];drawImages();showContext()}
    busy(true);
    const group=ask(q,upload?.name);
    showSent(group,images);
    query.focus();follow=true;
    job.status(upload?"正在读取附件…":chosen==="input"?"正在连接模型…":"正在检索资料…");
    let node,done=false;
    try{
      if(upload){data.filename=upload.name;data.upload=await uploading(upload,signal)}
      if(images.length)data.images=await inputs.encode(images);
      if(search){
        const result=await api("search",data,signal);
        group.append(render.results(result,{search:true,read,pin}),button("用这个问题对话",()=>{
          if(controller)return;
          if(query.value.trim()&&query.value.trim()!==q&&!confirm("替换当前输入？"))return;
          setSearch(false,false,current.driver||null);query.value=q;size();query.focus();
        },"ai-followup"));
        job.status();job.scroll(true);if(current===job.owner)group.scrollIntoView({block:"start"});return;
      }
      const response=await request("assistant/chat",data,signal,true);
      const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer="";
      for(;;){
        const step=await reader.read();
        buffer+=step.value||"";
        const lines=buffer.split("\n");buffer=step.done?"":lines.pop();
        for(const line of lines){
          if(!line.trim())continue;
          const event=JSON.parse(line);
          if(event.error)throw Error([message(event),...(event.warnings||[])].join(" · "));
          if(event.result){
            const d=event.result;
            if(d.mode!=="input")group.append(render.results(d,{search:false,read,pin}));
            job.status((d.context?.used?.length?"已选 "+d.context.used.length+" 份来源 · ":"")+"正在生成…");
            node=el("div","","ai-reply");job.task.node=node;group.append(node);
          }
          for(const kind of ["reasoning","summary"])showProcess(node,kind,event[kind]);
          if(event.delta)node.append(document.createTextNode(event.delta));
          if(event.replace!=null)node.textContent=event.replace;
          if(event.done){
            done=true;job.saved(event.thread);
            window.ShirosBalance?.refresh(data.profile||event.meta?.profile);
            answer(group,node.textContent,q,event.turn,event.meta,node,upload);
            job.status();
          }
          job.scroll();
        }
        if(step.done)break;
      }
      if(!done)throw Error("生成中断");
    }catch(e){
      const aborted=e.name==="AbortError";
      if(done){job.status("回答已保存，请从历史对话重新打开。",true);return}
      if(job.transferred(group))return;
      const note=el("div",aborted?"已停止，未完成本轮":"本轮未完成 · "+e.message,"ai-failed");
      const restore=()=>{
        if((current.images.length||query.value.trim()&&query.value.trim()!==q)&&!confirm("替换当前输入？"))return;
        query.value=q;current.images=images.slice();drawImages();
        if(upload&&!file.files.length){
          const items=new DataTransfer();items.items.add(upload);file.files=items.files;showContext();
        }
        size();query.focus();
      };
      note.append(button("恢复输入",restore));group.append(note);
      if(!aborted&&!turn){
        if(current===job.owner){if(!query.value)restore()}
        else if(!job.owner.draft){job.owner.draft=q;job.owner.file??=upload;if(!job.owner.images.length)job.owner.images=images}
      }
      job.status();job.scroll();
    }finally{job.finish()}
  }
  async function indexes(){
    const n=modal("向量索引","index");n.textContent="正在核对可见记录…";
    const d=await api("status");n.replaceChildren();
    for(const [key,r] of Object.entries(d.states)){
      const configured=key.endsWith("_configured"),s=key.replace("_configured","");
      const row=el("div",null,"ai-index-row"),count=r.indexed??r.ready;
      row.append(el("strong",name(s)+(configured?" · 配置模型":"")),el("span","已索引 "+count+" · 待处理 "+r.pending+" · 排除 "+r.excluded));
      if(r.failure)row.append(el("strong",r.failure,"ai-bad"));
      if(configured)row.append(button("索引下一批",async()=>{
        if(confirm("将最多 32 份授权原文发送给配置的向量模型，可能产生费用。继续？")){
          await api("index",{sources:[s],configured,settings_revision:state.settings_revision});await indexes()
        }
      }));
      row.append(button("重建",async()=>{
        if(confirm("清除该模块的派生索引并重新建立？配置模型需手动继续。")){
          await api("rebuild",{sources:[s],configured,settings_revision:state.settings_revision});await indexes()
        }
      }));n.append(row);
    }
    for(const issue of d.issues)n.append(el("p",issue.filename+" · "+issue.state));
    n.append(button("重试文件",async()=>{await api("retry");await indexes()}),button("刷新",indexes))
  }
  let composing=false;
  query.addEventListener("compositionstart",()=>composing=true);
  query.addEventListener("compositionend",()=>{composing=false;size()});
  query.oninput=size;
  query.onkeydown=e=>{
    if(e.key!=="Enter"||e.shiftKey||e.isComposing||composing||e.keyCode===229)return;
    e.preventDefault();
    if(!e.repeat)run().catch(report);
  };
  function recognize(file){
    const owner=current;
    if(!window.ShirosMedia){status("识别功能未加载，请刷新。",true);return}
    window.ShirosMedia.open({file,onText:text=>{
      if(owner!==current){owner.draft=[owner.draft,text].filter(Boolean).join("\n");return}
      query.value=[query.value.trimEnd(),text].filter(Boolean).join("\n");
      size();query.focus();
    }});
  }
  function receive(files,event){
    if(coding||!files?.length)return;
    event.preventDefault();
    if(acceptsImages()&&[...files].every(inputs.supported))return attachImages(files);
    if(files.length>1){status("请单独添加需要识别的文件。",true);return}
    recognize(files[0]);
  }
  query.addEventListener("paste",e=>receive(e.clipboardData?.files,e));
  const composer=root.querySelector(".ai-composer");
  composer.addEventListener("dragover",e=>{if(!coding&&e.dataTransfer.types.includes("Files"))e.preventDefault()});
  composer.addEventListener("drop",e=>receive(e.dataTransfer.files,e));
  $("pictures").onchange=()=>{attachImages($("pictures").files);$("pictures").value=""};
  $("attach").onclick=()=>{
    if(coding)return codeChat.attach();
    if(searching||current.agent&&!acceptsImages())return recognize();
    const body=modal("添加","add");
    const upload=button("上传附件",()=>{sub.close();file.click()});
    const code=button("ShirCode",()=>{
      sub.close();
      setSearch(false,true);
    });
    if(acceptsImages())body.append(button("添加图片",()=>{sub.close();$("pictures").click()}));
    if(!current.agent)body.append(upload);
    body.append(button("识别图片、文档或语音",()=>{sub.close();recognize()}));
    body.append(button("多人发言板",()=>{sub.close();return openBoard()}));
    if(!current.agent)body.append(code);
  };
  file.onchange=()=>{
    if(acceptsImages()&&file.files.length&&inputs.supported(file.files[0])){
      attachImages(file.files);file.value="";
    }
    showContext();query.focus();
  };
  $("new").onclick=startThread;
  $("chat").onclick=()=>{if(searching||coding)setSearch(false,false,current.driver||null);else query.focus()};
  $("code").onclick=()=>{if(!coding)setSearch(false,true);else query.focus()};
  $("search").onclick=()=>{if(!searching)setSearch(true);else query.focus()};
  $("tasks").onclick=()=>{
    if(!window.ShirCodeTasks){status("任务组件未加载，请刷新工作台。",true);return}
    const draft=query.value;
    window.ShirCodeTasks.open({
      draft,read,name,hasExtras:!!(file.files.length||pins.length),
      onSubmit:submitted=>{
        if(draft.trim()===submitted&&query.value===draft){query.value="";size()}
        if(!controller)status("已提交本机任务，可在「任务」中查看进度。");
      }
    });
    const tasks=document.getElementById("shircode-tasks");
    if(tasks?.open){slideMode();tasks.addEventListener("close",slideMode,{once:true})}
  };
  $("filter").onclick=openPrefs;
  $("prefs-close").onclick=$("apply").onclick=()=>{if($("limit").reportValidity())prefs.close()};
  prefs.onclose=()=>{showContext();query.focus()};
  $("index").onclick=()=>indexes().catch(report);
  $("history").onclick=()=>openHistory().catch(report);
  $("models").onclick=()=>{prefs.close();window.ShirosAPISettings.open()};
  $("model").onchange=()=>{$("model").title=$("model").selectedOptions[0]?.title||"对话模型";updateDriver()};
  scope.onchange=syncScope;
  $("send").onclick=()=>run().catch(report);
  async function handoff(){
    const owner=current,task=owner.task;
    if(!task||task.search||task.transfer||selecting)return;
    const picked=await window.ShirosHandoff.choose({
      state,question:task.question,partial:task.node?.textContent||"",origin:task.origin,signal:task.chooser.signal
    });
    if(!picked||owner!==current||task!==owner.task||task.transfer)return;
    if(!picked.agent&&!Array.from($("model").options).some(o=>o.value===picked.profile&&!o.disabled)){
      throw Error("目标模型已不可用，请重新选择。");
    }
    task.transfer=true;
    $("stop").click();
    await task.finished;
    if(current!==owner||owner.task)return;
    await acceptHandoff(picked);
  }
  async function acceptHandoff(picked,newChat=false){
    if(newChat){
      if(selecting)throw Error("对话正在切换，请稍后重试。");
      startThread();
    }
    current.driver=picked.agent||null;
    if(!picked.agent)$("model").value=picked.profile;
    setSearch(false,false,current.driver);
    await run(false,picked.text,null,{scope:"input"},null,true);
  }
  $("stop").onclick=()=>{
    const profile=current.task?.profile;
    if(runId&&profile)request("native/stop",{profile,run_id:runId}).catch(()=>{});
    else if(runId)api("stop",{run_id:runId}).catch(()=>{});
    controller?.abort();
  };
  window.addEventListener("resize",size);
  document.addEventListener("shiros:models-changed",()=>refresh(true).catch(report));
  window.addEventListener("beforeunload",event=>{
    if(!controller&&![...parked].some(r=>r.task||r.draft||r.file||r.images.length)&&!query.value&&!current.images.length&&!file.files.length&&!codeChat.hasFile())return;
    event.preventDefault();event.returnValue="";
  });
  window.ShirosConversation={activate,toggleHistory,
    chooseHandoff:opts=>window.ShirosHandoff.choose({...opts,state,fromDesk:true}),
    continueNative:picked=>acceptHandoff(picked,true).catch(report)
  };
})();
