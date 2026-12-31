/* Session state is deliberately separate from knowledge, drafts and ShirCode jobs. */
(() => {
  "use strict";
  const accounts=window.ShirosAccounts;
  const labels={codex:"Codex",opencode:"OpenCode",antigravity:"Antigravity",deepseek:"DeepSeek"};
  const errors={
    skydive_missing:"请在当前 Codex 账号中安装并启用 Computer Use 插件。",
    skydive_unavailable:"Skydive 连接失败。请检查 Codex 桌面端、Windows 沙箱和 Computer Use 插件。",
    skydive_declined:"本轮未授权桌面操作，任务未发送。",
    vision:"当前模型无法直接识图，请更换模型或移除图片。",
    image:"图片无效或超出大小限制。请使用 PNG、JPEG 或 WebP。",
    effort:"模型不支持所选思考等级，请刷新后重新选择。",
    delegate_same_account:"主账号和子智能体使用了同一账号，请更换目标账号。",
    delegate_auth:"子智能体账号尚未登录，请先登录该账号或取消勾选。",
    delegate_changed:"子智能体的登录账号已变化，请重新核对并选择目标。",
    workspace:"请选择本机现有的工作目录，不能使用磁盘根目录。",
    policy:"Codex 返回的工作目录或权限与选择不一致，本轮未发送。",
    expired:"该审批已结束或失效。",
    no_archive:"没有找到本机 OpenCode 会话库。",archive_busy:"原库正在变化，请待原端写入结束后重试。",
    import_failed:"导入未完成，请刷新并核对副本。",imported:"已有同一会话的副本，请从列表打开。",
    auth:"请先在账号栏登录，完成后刷新。", unavailable:"暂时无法连接，请检查本机进程和登录状态。",
    empty_response:"模型结束了生成，但没有返回正文。请查看原生会话或切换模型。",
    sensitive:"检测到疑似密钥，请移除后重试。",history_size:"附带内容过长，请减少共享轮数。",model:"原端未接受所选模型，请重新选择。",delegates:"当前智能体不支持此委派配置。",
    missing:"未找到本机客户端。",verify:"连接程序尚未通过完整性校验。",denied:"仅工作台所有者可访问原生会话。",
    changed:"账号、会话或末轮已变化。请刷新并核对最新内容。",host:"这条对话正在当前 Codex 窗口中使用，在这里仅供阅读。",
    busy:"会话正在运行，请等待原端完成。",readonly:"原端不允许直接输入。",confirm:"请先确认发送范围。",
    load:"当前版本不支持恢复，请回到原端继续。",list:"当前版本未提供历史列表。",rpc:"客户端拒绝了请求，请刷新会话。",
    stopped:"已请求中止，请刷新核对原端状态。",timeout:"等待客户端超时，请先刷新查看原端记录。",
    closed:"连接已结束，请刷新查看原端记录。",incomplete:"本轮未完整结束，请核对原端记录。"
  };
  function node(tag,text,cls){
    const n=document.createElement(tag);
    if(text)n.textContent=text;
    if(cls)n.className=cls;
    return n;
  }
  function btn(text,onclick,cls){
    const b=node("button",text,cls);b.type="button";b.onclick=onclick;return b;
  }
  async function request(action,body){
    const response=await fetch("/ui-api/native/"+action,{method:"POST",
      headers:{"Content-Type":"application/json","X-Shiros-Token":sessionStorage.getItem("shiros-token")||""},
      body:JSON.stringify(body)});
    if(!response.ok)throw Error((await response.json()).error||"unavailable");
    return action==="send"?response:response.json();
  }
  const describe=e=>errors[e.message]||errors.unavailable;
  function sheet(title){
    const dialog=node("dialog",null,"nd-review");
    dialog.setAttribute("aria-label",title);
    dialog.append(node("strong",title));
    document.body.append(dialog);
    dialog.onclose=()=>dialog.remove();
    return dialog;
  }
  const workWarning="可执行命令、修改工作区文件并使用已配置的工具。Codex 请求额外权限时由你审批。";
  const skyWarning="Skydive 可查看屏幕、操作键鼠。窗口内容可能发送给 Codex，按本机配置逐轮确认权限。";
  async function preview(data){
    const d=sheet("确认发送给 "+accounts.title(data.profile));
    const note=node("p","正在核对原生会话和附带范围…");
    const actions=node("div",null,"nd-actions");
    actions.append(btn("取消",()=>d.close()));
    d.append(note,actions);
    const choice=new Promise(resolve=>d.addEventListener("close",()=>resolve(d.returnValue==="send"),{once:true}));
    d.showModal();
    try{
      const info=await request("preview",data);
      if(!d.open)return false;
      note.textContent=[data.model,data.effort?window.ShirosInputs.name(data.effort):"",data.images?.length?data.images.length+" 张图片":"",
        info.resume?"继续原会话":"新会话","另附 "+info.context.length+" 轮",
        "本次共 "+info.characters.toLocaleString()+" 字符"].filter(Boolean).join(" · ");
      if(data.delegates?.length){
        await accounts.refresh();
        if(!d.open)return false;
        const heading="确认发送给 "+accounts.title(data.profile);
        d.querySelector("strong").textContent=heading;
        d.setAttribute("aria-label",heading);
        const targets=node("div",null,"nd-destinations");
        targets.append(node("b","允许委派给"));
        for(const id of data.delegates)targets.append(node("span",accounts.title(id)));
        d.insertBefore(targets,actions);
      }
      if(info.workspace)d.insertBefore(node("p","工作目录 "+info.workspace+"\n"+(data.skydive?skyWarning:workWarning)),actions);
      if(info.context.length){
        const details=node("details");
        details.append(node("summary","查看附带的问答正文"));
        for(const turn of info.context)details.append(node("pre","问  "+turn.question+"\n\n答  "+turn.answer));
        d.insertBefore(details,actions);
      }
      d.insertBefore(node("pre",data.text),actions);
      actions.append(btn("确认发送",()=>d.close("send"),"nd-primary"));
      if(!await choice)return false;
      data.preview_stamp=info.stamp;
      return true;
    }catch(e){
      if(d.open)note.textContent=describe(e);
      await choice;return false;
    }
  }
  const reviews=new Map();
  function clearReview(id){
    const d=reviews.get(id);
    if(d){reviews.delete(id);d.close()}
  }
  function review(event,body){
    const id=body.run_id;
    if(event.kind==="resolved"){clearReview(id);return}
    if(event.kind!=="approval")return;
    const d=sheet(accounts.title(body.profile)+" · "+event.operation);
    reviews.set(id,d);
    d.append(node("p","当前任务 · "+body.text.slice(0,180)));
    if(event.detail)d.append(node("pre",event.detail));
    const fields=new Map();
    for(const q of event.questions||[]){
      const input=node("input");
      input.setAttribute("aria-label",q.question);
      const choices=node("div",null,"nd-choices");
      for(const opt of q.options||[]){
        choices.append(btn(opt.label+" · "+opt.description,()=>{input.value=opt.label}));
      }
      d.append(node("p",q.question),choices,input);
      fields.set(q.id,input);
    }
    const note=node("p"),actions=node("div",null,"nd-actions");
    async function decide(confirm){
      if(actions.inert)return;
      const answers=Object.fromEntries([...fields].map(([k,i])=>[k,i.value.trim()]));
      if(confirm&&Object.values(answers).some(v=>!v)){note.textContent="请填完问题再提交。";return}
      actions.inert=true;
      try{
        await request("review",{profile:body.profile,run_id:id,approval_id:event.approval_id,confirm,answers:confirm?answers:{}});
        if(reviews.get(id)===d)clearReview(id);
      }catch(e){note.textContent=describe(e);actions.inert=false}
    }
    d.oncancel=e=>{e.preventDefault();decide(false)};
    actions.append(btn(fields.size?"跳过":"拒绝",()=>decide(false)),
      btn(fields.size?"提交回答":event.operation==="本轮追加权限"?"允许本轮":"允许这一次",()=>decide(true),"nd-primary"));
    d.append(note,actions);
    d.showModal();
    actions.firstChild.focus({preventScroll:true});
  }
  function toolEvent(host,event){
    if(!event.item_id)return;
    let row=[...host.querySelectorAll(".nd-tool")].find(n=>n.dataset.item===event.item_id);
    if(!row){
      row=node("div",null,"nd-tool");row.dataset.item=event.item_id;host.append(row);
    }
    row.textContent=({completed:"已完成",failed:"失败",declined:"已拒绝",inProgress:"执行中"}[event.status]||event.status||"工具")+" · "+event.text;
  }
  const desk=node("dialog",null,"native-desk");
  desk.id="native-desk";desk.setAttribute("aria-labelledby","native-title");
  desk.innerHTML='<header><strong id="native-title">原生会话</strong><nav aria-label="选择 Harness"></nav>'+
    '<button type="button" class="nd-close" aria-label="关闭原生会话">×</button></header><div class="nd-host"></div>';
  const nav=desk.querySelector("nav"),host=desk.querySelector(".nd-host");
  desk.querySelector(".nd-close").onclick=()=>desk.close();
  const views=new Map();
  let selected="codex";
  const running=new Set(),changedAccounts=new Set();
  function clearPendingKey(){
    const key=host.querySelector('.nd-account-main input[type="password"]');
    if(key)key.value="";
  }
  desk.addEventListener("close",clearPendingKey);
  document.addEventListener("shiros:account-login",({detail:id})=>{
    if(!views.has(id))return;
    changedAccounts.add(id);
    // A login initiated here also invokes the picker's onSelect callback synchronously.
    queueMicrotask(()=>{
      if(changedAccounts.has(id)&&desk.open&&selected===id&&!running.has(id))views.get(id).refresh();
    });
  });
  document.addEventListener("shiros:accounts-changed",()=>{
    views.get(selected)?.syncName();
    showRunning();
  });
  function showRunning(){
    for(const b of nav.children){
      const active=[...running].filter(id=>accounts.family(id)===b.dataset.profile);
      b.classList.toggle("nd-running",!!active.length);
      b.title=active.length?active.map(id=>accounts.title(id)+" · 运行中").join("\n"):labels[b.dataset.profile];
    }
    const markers=host.querySelector(".nd-accounts-running");
    if(!markers)return;
    markers.replaceChildren();
    for(const id of running){
      if(accounts.family(id)!==accounts.family(selected))continue;
      const item=btn(accounts.title(id)+" · 运行中",()=>select(id),"nd-live-account");
      item.dataset.profile=id;
      item.setAttribute("aria-current",String(id===selected));
      markers.append(item);
    }
  }
  function duration(mins){
    if(!mins)return "限额";
    return mins%1440===0?mins/1440+" 天":mins%60===0?mins/60+" 小时":mins+" 分钟";
  }
  function pane(profile){
    const root=node("section",null,"nd-pane");
    root.dataset.profile=profile;
    root.innerHTML='<aside><div class="nd-row"><b>原生会话</b><button class="nd-reload">刷新</button>'+
      '<button class="nd-new">＋ 新建</button></div><div class="nd-account">'+
      '<div class="nd-account-main"></div><div class="nd-accounts-running"></div></div>'+
      '<input type="search" class="nd-search" placeholder="筛选已加载会话" aria-label="筛选已加载会话">'+
      '<div class="nd-list"></div><div class="nd-limits"></div></aside>'+
      '<section class="nd-main"><div class="nd-head"><button class="nd-back">‹ 历史</button>'+
      '<strong></strong><small></small><button type="button" class="nd-transfer" hidden>交接</button></div><div class="nd-messages" tabindex="0"></div>'+
      '<footer><div class="nd-notice" role="status"></div><label class="nd-consent"><input type="checkbox"><span></span></label>'+
      '<div class="nd-form"><textarea rows="2" maxlength="100000" placeholder="输入消息，Shift + Enter 换行" aria-label="原生会话消息"></textarea>'+
      '<button class="nd-send">发送</button><button class="nd-stop">停止</button></div></footer></section>';
    const $=s=>root.querySelector(s);
    const feed=$(".nd-messages"),list=$(".nd-list"),box=$("textarea"),search=$(".nd-search"),
      title=$(".nd-head strong"),meta=$(".nd-head small"),notice=$(".nd-notice"),check=$(".nd-consent input");
    const base=accounts.family(profile),local=profile==="opencode",codex=base==="codex";
    const externalOpenCode=base==="opencode"&&!local;
    const work=node("div",null,"nd-work"),mode=node("select"),folder=node("input"),hint=node("small");
    const inputs=window.ShirosInputs,models=node("select"),effort=inputs.slider(),reasonHint=node("small");
    const orch=inputs.orchestrator(()=>{check.checked=false;quota(quotaItems);controls()});
    const pictures=node("input"),strip=node("div",null,"model-images"),add=btn("＋ 图片",()=>pictures.click(),"nd-add-image");
    let caps={},images=[],failedNew="",quotaItems=[];
    const acceptsImages=()=>!!caps[models.value]?.images;
    function modelSettings(){
      return {model:models.value,effort:effort.value,...(orch.value?{orchestrator:structuredClone(orch.value)}:{})};
    }
    function updateEffort(value,orchestrator){
      inputs.efforts(effort,caps[models.value],value,base,models.value);
      orch.configure(caps,models.value,orchestrator);
      if(!orch.hidden)effort.hidden=true;
      quota(quotaItems);
      reasonHint.textContent=inputs.hint(effort.value);
      reasonHint.hidden=!reasonHint.textContent;
      add.hidden=!acceptsImages();
    }
    function updateModels(saved){
      const available=Object.keys(caps);
      models.replaceChildren(...available.map(id=>new Option(inputs.modelName(id,caps[id]),id)));
      models.hidden=!available.length||local;
      const target=saved?.model||info?.model;
      if(target&&available.includes(target))models.value=target;
      else if(!externalOpenCode&&info?.model&&!available.includes(info.model)){
        models.add(new Option("沿用原模型",""),0);models.value="";
      }
      const selected=saved?.model===models.value?saved:info?.model===models.value?info:null;
      updateEffort(selected?.effort||"",selected?.orchestrator);
    }
    function setImages(files){
      images=files;
      inputs.draw(strip,images,index=>setImages(images.filter((_,i)=>i!==index)));
      check.checked=false;controls();
    }
    function receive(files,event){
      if(!files?.length)return;
      event?.preventDefault();
      if(run||loading||!info||info.locked)return;
      if(!acceptsImages())return status(errors.vision,true);
      try{setImages(inputs.merge(images,files));status("");box.focus()}catch(e){status(e.message,true)}
    }
    mode.add(new Option("只读对话","chat"));mode.add(new Option("原生工作模式","work"));
    mode.add(new Option("Skydive 桌面操作","skydive"));
    mode.setAttribute("aria-label","工作模式");folder.setAttribute("aria-label","工作目录");
    folder.placeholder="新会话目录，留空使用专用目录";
    {
      models.setAttribute("aria-label",labels[base]+" 模型");
      pictures.type="file";pictures.multiple=true;pictures.hidden=true;pictures.accept="image/png,image/jpeg,image/webp";
      if(codex)work.append(mode,models,effort,orch,add,pictures,folder,reasonHint,hint,strip);
      else work.append(models,effort,orch,reasonHint);
      models.onchange=()=>{updateEffort("");details(active);check.checked=false;controls()};
      effort.oninput=()=>{reasonHint.textContent=inputs.hint(effort.value);reasonHint.hidden=!reasonHint.textContent;check.checked=false;controls()};
      pictures.onchange=()=>{receive(pictures.files);pictures.value=""};
      if(codex)box.addEventListener("paste",e=>receive(e.clipboardData?.files,e));
      if(codex)root.addEventListener("dragover",e=>{if(e.dataTransfer.types.includes("Files"))e.preventDefault()});
      if(codex)root.addEventListener("drop",e=>receive(e.dataTransfer.files,e));
      $(".nd-consent").before(work);
      mode.onchange=folder.oninput=()=>{check.checked=false;controls()};
    }
    const model=local?"Gemma 3 4B · 本机":base==="antigravity"?"Antigravity CLI":base==="deepseek"?"DeepSeek Harness":labels[base];
    const drafts=new Map();
    let verified="",needsLogin=false;
    const loginText=base==="deepseek"?"请先设置密钥。":"请先登录此账号。";
    let rows=[],cursor="",identity="",active=null,run=null,epoch=0,loading=false,info=null;
    const fields=()=>active?{session:active.id,handle:active.handle,cwd:active.cwd,page:active.page}:{};
    function status(text,bad=false){notice.textContent=text;notice.classList.toggle("nd-error",bad)}
    function controls(){
      const able=!!identity && !loading && !!info && !info.locked;
      work.hidden=!able||!!run||(!codex&&!Object.keys(caps).length);
      folder.hidden=!!active||mode.value==="chat";
      hint.hidden=mode.value==="chat";
      hint.textContent=(active?"工作目录 "+active.cwd+" · ":"")+(mode.value==="skydive"?skyWarning:workWarning);
      $(".nd-form").hidden=$(".nd-consent").hidden=!able&&!run;
      $(".nd-consent").hidden=!able||!!run;
      $(".nd-send").hidden=!!run;$(".nd-stop").hidden=!run;
      $(".nd-transfer").hidden=!run||!window.ShirosHandoff;
      check.disabled=externalOpenCode&&!models.value;
      $(".nd-send").disabled=!able||!check.checked||(!box.value.trim()&&!images.length)||
        check.disabled||(!acceptsImages()&&!!images.length);
      $(".nd-new").disabled=!!run||!identity||loading;
      $(".nd-reload").disabled=!!run;
      box.disabled=!!run;
      if($(".nd-import"))$(".nd-import").disabled=!!run||loading;
      for(const b of list.children)b.disabled=!!run||(loading&&b.classList.contains("nd-older"));
      if(!!run!==running.has(profile)){
        if(run)running.add(profile);else running.delete(profile);
        showRunning();
      }
    }
    function save(){
      if(box.value||images.length)drafts.set(active?.id||"",{text:box.value,images,...modelSettings()});
      else drafts.delete(active?.id||"");
    }
    function output(role,text){
      const msg=node(role==="summary"?"details":"article",null,"nd-"+role);
      if(role==="summary")msg.append(node("summary","推理摘要"));
      else msg.append(node("small",role==="user"?"你":accounts.title(profile)));
      msg.append(node("div",text?.trim()||""));return msg;
    }
    function displayTitle(item){
      if(local && /^New session - /.test(item.title))return "本地会话 · "+new Date(item.updated).toLocaleTimeString();
      return item.title;
    }
    function draw(){
      list.replaceChildren();
      const term=search.value.trim().toLowerCase();
      for(const item of rows){
        if(term&&!item.title.toLowerCase().includes(term))continue;
        const b=btn("",()=>open(item),"nd-item");
        b.setAttribute("aria-current",String(item.id===active?.id));
        const label=node("span",displayTitle(item));
        b.title=item.title;b.append(label);
        const date=item.updated?new Date(typeof item.updated==="number"?item.updated*1000:item.updated):null;
        const when=date&&!isNaN(date)?date.toLocaleString():"";
        b.append(node("small",(item.host?"只读 · "+when:when)+(drafts.has(item.id)?" · 草稿":"")));
        list.append(b);
      }
      if(!list.childElementCount)list.append(node("p",term?"未找到匹配会话":identity?"暂无原生会话":"等待连接"));
      if(cursor)list.append(btn("加载更多",()=>refresh(true),"nd-older"));
      controls();
    }
    function summary(){
      const brief=local?"独立会话使用本机 Gemma。":externalOpenCode?
        "使用所选 OpenCode 模型续聊，可能消耗对应服务商的额度。":base==="antigravity"?
        "要接续桌面会话，请打开 CLI，使用 /resume → Other 导入副本，然后刷新。发送消息会使用账号额度。":
        "消息由原生客户端处理，可能消耗账号额度。";
      feed.replaceChildren(node("div",brief+" 只发送这里输入的内容，原端保留自己的上下文。","nd-empty"));
    }
    function details(item){
      title.textContent=item?displayTitle(item):"新会话";
      const modelLabel=models.selectedOptions[0]?.text||(!externalOpenCode&&info?.model)||model;
      meta.textContent=[accounts.title(profile),modelLabel!==labels[base]&&modelLabel,item?.cwd].filter(Boolean).join("  ·  ");
      meta.title=item?.cwd||meta.textContent;
      $(".nd-consent span").textContent=local?"使用 "+accounts.title(profile)+" 的本机会话":(item?"确认其他窗口已停止生成，":"")+"同意发往 "+accounts.title(profile)+" 并使用原端上下文";
      if(externalOpenCode)$(".nd-consent span").textContent=models.value?
        (item?"确认其他窗口已停止生成，":"")+"同意通过 "+accounts.title(profile)+" 将输入和会话上下文发送给 "+modelLabel:
        "此账号尚未取得模型，请登录后刷新。";
    }
    async function older(cursor,button){
      const selected=info;
      button.disabled=true;
      try{
        const result=await request("read",{profile,...fields(),cursor});
        if(info!==selected||!feed.contains(button))return;
        const height=feed.scrollHeight;
        button.replaceWith(...result.messages.map(m=>output(m.role,m.text)));
        if(result.cursor)more(result.cursor);
        feed.scrollTop+=feed.scrollHeight-height;
      }catch(e){if(info===selected)status(describe(e),true)}
      finally{button.disabled=false}
    }
    function more(cursor){
      const b=btn("查看更早消息",()=>older(cursor,b),"nd-older");feed.prepend(b);
    }
    async function open(item,keep=false){
      if(run)return;
      const stamp=++epoch;
      if(!keep)mode.value="chat";
      save();active=item;info=null;loading=true;check.checked=false;
      const saved=drafts.get(active?.id||"");
      if(active?.id===failedNew)failedNew="";
      const settings=keep?modelSettings():saved;
      box.value=saved?.text||"";
      if(codex)setImages(saved?.images||[]);
      root.classList.add("nd-reading");
      if(!keep)feed.replaceChildren();
      details(item);draw();status(item?"正在读取原端记录…":"");controls();
      try{
        const result=item?await request("read",{profile,...fields()}):{revision:""};
        if(stamp!==epoch)return;
        info=result;
        updateModels(settings);
        if(item){
          const bottom=feed.scrollHeight-feed.scrollTop-feed.clientHeight<70;
          if(!keep||info.messages.length){
            feed.replaceChildren(...info.messages.map(m=>output(m.role,m.text)));
            if(info.cursor)more(info.cursor);
            if(!keep||bottom)feed.scrollTop=feed.scrollHeight;
          }
        }else summary();
        details(item);
        status(info.locked?errors[info.locked]:item?"原端历史已加载。":"");
      }catch(e){if(stamp===epoch)status(describe(e),true)}
      finally{if(stamp===epoch){loading=false;controls()}}
    }
    function quota(items){
      quotaItems=items;
      const values=inputs.modelQuota(base,models.value,items,orch.value);
      const area=$(".nd-limits");area.replaceChildren();
      area.setAttribute("aria-label",accounts.title(profile)+" 额度");
      if(!values.length)area.append(node("span",local?"本地推理 · 无云端额度":codex?"暂未取到账号额度":"未取得当前模型的额度"));
      for(const value of values){
        if(value.balance!=null){
          area.append(node("div","余额 "+value.balance+" "+(value.currency||"")+(value.available===false?" · 不可用":"")));continue;
        }
        const line=node("div",(value.minutes?duration(value.minutes):value.name||"限额")+"剩余 "+value.remaining+"%");
        if(value.group&&area.lastElementChild?.dataset.group!==value.group)area.append(node("b",value.group));
        if(value.group)line.dataset.group=value.group;
        const bar=node("meter");bar.min=0;bar.max=100;bar.value=value.remaining;
        line.append(bar);
        if(value.resets||value.resetDate)line.append(node("small",new Date(value.resetDate||value.resets*1000).toLocaleString()+" 重置"));
        area.append(line);
      }
    }
    async function refresh(append=false,sid="",locate=false,afterSend=false,index=null){
      if(run||append&&loading)return;
      if(!append&&changedAccounts.delete(profile)){
        index=null;check.checked=false;
        list.replaceChildren();feed.replaceChildren();quota([]);
        title.textContent=accounts.title(profile);meta.textContent="";
      }
      const stamp=++epoch;
      const page=append?cursor:"";
      loading=true;controls();status(append?"正在读取更多会话…":"正在读取会话…");
      try{
        const data=index||await request("list",{profile,cursor:page,quota:false,...(!append?{with_models:true}:{})});
        if(stamp!==epoch)return;
        if(verified&&verified!==data.identity){
          drafts.clear();active=null;box.value="";rows=[];feed.replaceChildren();
          if(codex)setImages([]);
          folder.value="";mode.value="chat";failedNew="";
          info=null;identity="";check.checked=false;sid="";search.value="";
          if(locate)throw Error("changed");
          if(append)return refresh();
        }
        if(needsLogin){
          const hint=$(".nd-account-main [role=status]");
          if(hint)hint.textContent="";
          needsLogin=false;
        }
        identity=verified=data.identity;cursor=data.cursor||"";
        if(!append){
          rows=[];quota(data.quota||[]);caps=data.capabilities||{};
          if(index&&!Object.keys(caps).length)request("options",{profile,quota:false}).then(reply=>{
            if(identity!==reply.identity||run||!reply.capabilities||Object.keys(caps).length)return;
            caps=reply.capabilities;
            if(!loading&&info){
              updateModels(drafts.get(active?.id||""));details(active);check.checked=false;controls();
            }
          }).catch(()=>{});
          if(!local&&!data.quota?.length)request("quota",{profile,identity}).then(reply=>{
            if(identity===reply.identity)quota(reply.quota||[]);
          }).catch(()=>{});
        }
        for(const item of data.items)if(!rows.some(row=>row.id===item.id))rows.push({page,...item});
        // A link from the main chat names an exact session, even on later pages.
        for(let n=1;locate&&cursor&&n<50&&!rows.some(row=>row.id===sid);n++){
          const next=cursor;
          const batch=await request("list",{profile,cursor:next,quota:false});
          if(stamp!==epoch)return;
          if(batch.identity!==identity)throw Error("changed");
          for(const item of batch.items)if(!rows.some(row=>row.id===item.id))rows.push({...item,page:next});
          cursor=batch.cursor===next?"":batch.cursor||"";
        }
        draw();
        if(append){status("");return}
        const target=rows.find(row=>row.id===(sid||active?.id||failedNew));
        // A new thread can be missing from the index after its first turn failed.
        // Recover the draft only after a successful same-account refresh.
        if(!sid&&!active&&!target&&failedNew&&!box.value&&!images.length){
          const pending=drafts.get(failedNew);
          if(pending){
            box.value=pending.text;images=pending.images;
            updateModels(pending);
            drafts.delete(failedNew);
          }
          failedNew="";
        }
        if(sid&&!target){
          info=null;
          if(locate)title.textContent="未找到会话";
          status(locate?"在此账号下未找到指定会话，请核对原端历史。":"会话尚未出现在首页，请刷新列表后核对。",true);return;
        }
        if(target||active||sid)await open(target||null,!!sid&&(!locate||afterSend));
        else{
          await open(null);
          root.classList.remove("nd-reading");
        }
      }catch(e){
        if(stamp!==epoch)return;
        status(describe(e),true);
        if(append)return;
        identity="";info=null;rows=[];cursor="";draw();quota([]);
        needsLogin=e.message==="auth";
        root.classList.toggle("nd-reading",!needsLogin);
        const loginHint=$(".nd-account-main [role=status]");
        if(loginHint)loginHint.textContent=needsLogin?loginText:"";
        if(!sid||locate){feed.replaceChildren();title.textContent=accounts.title(profile);meta.textContent=model}
        status("");
        const wrap=node("div",describe(e),"nd-empty");
        wrap.append(btn("重新连接",()=>refresh(false,sid,locate)));
        if(e.message==="auth"&&base==="antigravity")wrap.append(node("p","登录 CLI 后刷新。导入桌面会话请在 CLI 中选择 /resume → Other，导入后为独立副本。"));
        feed.append(wrap);
      }finally{if(stamp===epoch){loading=false;controls()}}
    }
    function append(container,text){
      const stick=feed.scrollHeight-feed.clientHeight-feed.scrollTop<75;
      if(container.parentNode!==feed)feed.append(container);
      container.lastChild.append(document.createTextNode(text));
      if(stick)feed.scrollTop=feed.scrollHeight;
    }
    async function send(){
      if(run||$(".nd-send").disabled||!info||info.locked)return;
      const text=box.value.trim()?box.value:"请查看所附图片。";
      const submitted={text:box.value,images,...modelSettings()};
      run=crypto.randomUUID();
      const body={profile,...fields(),identity,revision:info.revision,text,confirm:check.checked,run_id:run};
      if(codex&&mode.value!=="chat")Object.assign(body,{work_mode:true,skydive:mode.value==="skydive",workspace:active?"":folder.value.trim()});
      if(!local&&submitted.model)body.model=submitted.model;
      if(submitted.effort)body.effort=submitted.effort;
      if(submitted.orchestrator)body.orchestrator=submitted.orchestrator;
      if(codex)setImages([]);
      box.value="";save();check.checked=false;$(".nd-stop").disabled=false;
      feed.querySelector(".nd-empty")?.remove();feed.append(output("user",text));
      if(submitted.images.length){
        const sent=node("div",null,"model-images");inputs.draw(sent,submitted.images);feed.append(sent);
      }
      feed.scrollTop=feed.scrollHeight;status("正在核对会话…");controls();
      const reply=output("assistant",""),summary=output("summary","");
      let sid="",done=false,usage="",transfer=null;
      const chooser=new AbortController(),handoff=$(".nd-transfer");
      handoff.disabled=true;
      handoff.onclick=async()=>{
        const picked=await window.ShirosConversation.chooseHandoff({
          question:text,partial:reply.lastChild.textContent,origin:accounts.title(profile)+" · "+(body.model||model),
          signal:chooser.signal
        });
        if(!picked||run!==body.run_id||transfer)return;
        transfer=picked;
        handoff.disabled=$(".nd-stop").disabled=true;
        status("正在停止当前任务，等待原端确认…");
        try{
          const result=await request("stop",{profile,run_id:body.run_id});
          if(!result.stopping&&run===body.run_id){
            transfer=null;handoff.disabled=$(".nd-stop").disabled=false;
            status("原端未确认停止，请核对当前运行状态。",true);
          }
        }catch(e){
          if(run===body.run_id){
            transfer=null;handoff.disabled=$(".nd-stop").disabled=false;status(describe(e),true);
          }
        }
      };
      try{
        if(submitted.images.length)body.images=await inputs.encode(submitted.images);
        const response=await request("send",body);
        handoff.disabled=false;
        const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
        let tail="";
        while(true){
          const chunk=await reader.read();if(chunk.done)break;
          const lines=(tail+chunk.value).split("\n");tail=lines.pop();
          for(const line of lines){
            if(!line)continue;
            const event=JSON.parse(line);
            if(event.kind==="session"){sid=event.id;status("等待 "+accounts.title(profile)+" 回复…")}
            if(event.kind==="text"){append(reply,event.text);status("正在回复…")}
            if(event.kind==="summary")append(summary,event.text);
            review(event,body);
            if(event.kind==="activity"){status(event.item_id?"正在使用工具…":event.text);toolEvent(feed,event)}
            if(event.kind==="usage"&&event.used!=null)usage=" · "+event.used.toLocaleString()+(event.size?" / "+event.size.toLocaleString():"")+" tokens";
            if(event.kind==="done")done=true;
            if(event.kind==="error")throw Error(event.error);
          }
        }
        chooser.abort();
        if(!done||!sid)throw Error("incomplete");
        run=null;controls();
        document.dispatchEvent(new CustomEvent("shiros:native-saved",{detail:profile}));
        await refresh(false,sid,!!active?.page,true);
        if(info&&!info.locked&&active?.id===sid)status("已从原端重新读取"+usage);
      }catch(e){
        if(transfer&&e.message==="stopped"){
          info=null;run=null;controls();
          status("已停止，后续内容在工作台新对话中。");
          notice.append(btn("重新读取",()=>refresh(false,sid,!!sid)));
          const picked=transfer;
          transfer=null;
          if(desk.open&&selected===profile)desk.close();
          window.ShirosConversation.continueNative(picked);
          return;
        }
        if(sid&&!active){drafts.set(sid,submitted);failedNew=sid;box.value=""}
        else{box.value=submitted.text;if(codex)setImages(submitted.images);save()}
        info=null;run=null;status(describe(e)+" 原文已存为草稿，请先核对原端记录。",true);
        notice.append(btn("重新读取",()=>refresh(false,sid,!!sid)));
        if(sid&&!active)notice.append(btn("取回原文",async()=>{
          if(run||loading||!identity)return;
          await open(null);
          if(active||!info||drafts.get(sid)!==submitted)return;
          box.value=submitted.text;
          updateModels(submitted);
          if(codex)setImages(submitted.images);
          drafts.delete(sid);failedNew="";save();controls();box.focus();
        }));
        controls();
      }finally{chooser.abort();handoff.onclick=null;clearReview(body.run_id)}
    }
    $(".nd-stop").onclick=async()=>{
      const id=run;if(!id)return;
      $(".nd-stop").disabled=true;
      try{
        const data=await request("stop",{profile,run_id:id});
        if(id===run){status(data.stopping?"正在请求停止…":"正在核对运行状态…");$(".nd-stop").disabled=data.stopping}
      }catch(e){if(id===run){status(describe(e),true);$(".nd-stop").disabled=false}}
    };
    $(".nd-new").onclick=()=>open(null);$(".nd-reload").onclick=()=>refresh();
    $(".nd-back").onclick=()=>root.classList.remove("nd-reading");
    search.oninput=draw;check.onchange=controls;
    box.oninput=controls;
    box.onkeydown=e=>{
      if(e.key==="Enter"&&!e.isComposing&&e.keyCode!==229&&!e.shiftKey){e.preventDefault();send()}
    };
    $(".nd-send").onclick=send;
    async function archive(wanted=""){
      if(!local||run||loading)return;
      const popup=node("dialog",null,"nd-copy");
      const heading=node("div",null,"nd-row");
      popup.setAttribute("aria-label","从本机 OpenCode 导入");
      heading.append(node("strong","导入至 "+accounts.title(profile)),btn("关闭",()=>popup.close()));
      const note=node("p","临时复制会话库以读取目录，完成后清理。导入的副本与原会话分开保存，使用本机 Gemma 续聊。");
      const input=node("input",null,"nd-search"),items=node("div",null,"nd-list"),hint=node("p","正在读取本机目录…");
      input.type="search";input.placeholder="按标题查找";input.setAttribute("aria-label","查找原端会话");
      hint.setAttribute("role","status");
      const copy=btn("导入所选会话",async()=>{
        if(!choice||copy.disabled)return;
        copy.disabled=true;input.disabled=true;items.inert=true;
        hint.textContent="正在创建独立副本…";
        try{
          const result=await request("import",{profile,handle:choice.handle,session:choice.id,confirm:true});
          if(popup.open){
            popup.close();document.dispatchEvent(new CustomEvent("shiros:native-saved",{detail:profile}));
            await refresh(false,result.id,true)
          }
        }catch(e){
          hint.textContent=describe(e);
          input.disabled=false;items.inert=false;copy.disabled=false;
        }
      },"nd-copy-button");
      let choice=null;
      copy.disabled=true;popup.append(heading,note,input,items,hint,copy);
      popup.onclose=()=>{popup.remove();if(!identity&&!loading&&!run)refresh()};
      desk.append(popup);popup.showModal();
      try{
        const data=await request("archive",{profile});if(!popup.open)return;
        input.oninput=()=>{
          items.replaceChildren();choice=null;copy.disabled=true;
          for(const entry of data.items){
            if(!entry.title.toLowerCase().includes(input.value.trim().toLowerCase()))continue;
            const b=btn("",()=>{
              for(const other of items.children)other.setAttribute("aria-current",String(other===b));
              choice=entry;copy.disabled=false;hint.textContent="已选中 "+entry.title;
            },"nd-item");
            b.title=entry.title;b.append(node("span",entry.title),node("small",new Date(entry.updated*1000).toLocaleString()));items.append(b);
          }
          hint.textContent=items.childElementCount+" 条会话";
        };
        const chosen=data.items.find(x=>x.id===wanted);
        input.value=chosen?.title||"";input.oninput();input.focus();
        if(chosen)items.children[data.items.filter(x=>x.title.toLowerCase().includes(chosen.title.toLowerCase())).indexOf(chosen)]?.click();
      }catch(e){hint.textContent=describe(e)}
    }
    function accountPicker(){
      const container=$(".nd-account-main");
      const picker=accounts.picker(profile,id=>{
        if(!desk.open||selected!==profile||!host.contains(picker)||accounts.family(id)!==base)return;
        if(id!==profile){select(id);return}
        accountPicker();
        if(run){status("账号正在运行，结束后请刷新会话。");return}
        check.checked=false;
        feed.replaceChildren();list.replaceChildren();quota([]);
        refresh();
      });
      if(needsLogin)picker.querySelector("[role=status]").textContent=loginText;
      container.replaceChildren(picker);
    }
    if(local)$(".nd-account").append(btn("导入 OpenCode 会话",()=>archive(),"nd-import"));
    if(profile==="antigravity"){
      const b=btn("打开 CLI 导入会话",async()=>{
        try{await request("terminal",{profile,confirm:true});status("在 CLI 中选择 /resume → Other，导入独立副本后刷新。")}
        catch(e){status(describe(e),true)}
      });
      $(".nd-account").append(b);
    }
    function locate(sid,index){
      if(run){status("当前有会话正在生成，结束后请重新打开指定会话。",true);return}
      save();active=null;info=null;check.checked=false;search.value="";
      box.value=drafts.get("")?.text||"";
      if(codex)setImages(drafts.get("")?.images||[]);
      feed.replaceChildren();list.replaceChildren();
      root.classList.add("nd-reading");title.textContent="正在定位原生会话…";meta.textContent="";
      return refresh(false,sid,true,false,index);
    }
    function syncName(){
      if(info)details(active);
      quota(quotaItems);
    }
    return {root,refresh,locate,archive,accountPicker,syncName};
  }
  function select(profile,sid="",index=null){
    const base=accounts.family(profile);
    if(!Object.hasOwn(labels,base))return;
    clearPendingKey();
    selected=profile;
    for(const b of nav.children)b.setAttribute("aria-pressed",String(b.dataset.profile===base));
    const create=!views.has(profile);
    if(create)views.set(profile,pane(profile));
    const view=views.get(profile);host.replaceChildren(view.root);
    if(running.has(profile))view.root.classList.add("nd-reading");
    view.accountPicker();
    view.syncName();
    showRunning();
    if(index?.archive&&profile==="opencode")view.archive(sid);
    else if(sid)view.locate(sid,index);
    else if(create||changedAccounts.has(profile))view.refresh();
  }
  for(const k of ["codex","opencode","antigravity","deepseek"]){
    const b=btn(labels[k],()=>select(accounts.selected(k)));b.dataset.profile=k;nav.append(b);
  }
  window.ShirosAgents={preview,review,clearReview,toolEvent,describe:code=>errors[code]||errors.unavailable,open(profile,sid="",index=null){
    if(!profile)profile=accounts.selected(accounts.family(selected));
    if(!Object.hasOwn(labels,accounts.family(profile))||(index?.archive&&profile!=="opencode"))return;
    if(!desk.isConnected)document.body.append(desk);
    if(!desk.open)desk.showModal();
    select(profile,sid,index);
  }};
})();
