/* Workbench runs and ShirCode local jobs. The server owns execution and history. A view may be
   closed at any time without cancelling its job or transferring chat attachments. */
(() => {
  "use strict";

  const modes = {
    auto: ["自动", "由 ShirCode 根据目标选择处理方式。"],
    plan: ["规划", "分解目标，整理前提和后续步骤。"],
    research: ["研究", "结合所选资料分析问题，给出可回查的依据。"],
    execute: ["执行", "在本机整理、分析和核对资料。不会改写文件或业务记录。"],
    review: ["独立复核", "请审阅智能体核对论据、遗漏和不确定性。"],
  };
  const statuses = {
    queued:"排队中", running:"运行中", stopping:"正在停止", stopped:"已停止",
    interrupted:"已中断", failed:"未完成", done:"已完成", completed:"已完成", error:"失败", timeout:"已超时",
  };
  const origins = {chat:"普通对话",search:"检索",shircode:"ShirCode 对话"};
  const originLabel=key=>Object.hasOwn(origins,key)?origins[key]:window.ShirosAccounts?.title(key)||key;
  const runStatus=key=>key==="failed"?"失败":Object.hasOwn(statuses,key)?statuses[key]:key;
  const needsCheck = info => (info?.warnings||[]).some(w=>/^citations\.|\.(output_limit|incomplete)$/.test(w));
  const active = job => ["queued","running","stopping"].includes(job?.status);
  const errors = {
    "workspace.denied":"此本地工程未获授权，请重新选择。",
    "workspace.changed":"工程配置有变动，请重新打开并核对。",
    "not_found":"找不到这个项目或任务，请刷新列表。",
    "local_only":"后台任务仅支持已启用的本机模型。",
    "invalid_sources":"所选资料库不可用，请调整范围。",
    "already_running":"这个任务正在运行，请刷新列表。",
    "not_retryable":"当前状态不支持重新执行。",
    "id_conflict":"此任务已提交，请刷新列表核对。",
    "queue_full":"队列已满，请稍后重试。",
    "jobs.unavailable":"任务服务暂时不可用，请稍后重试。",
    "interrupted":"工作台连接中断，请确认后重新执行。",
    "execution_failed":"执行失败，请查看已完成步骤并核对模型。",
    "settings.changed":"模型设置已更新，请关闭任务面板后重新打开。",
    "permission.denied":"当前账户无权使用本机任务。",
    "request.invalid":"请核对任务内容和所选资料。",
    "empty_result":"模型两次未返回可用内容，可换模型或缩短输入后重试。",
    "context_overflow":"超出模型窗口，请缩短任务或项目说明。",
    "shircode_missing":"未找到 ShirCode，请核对本机运行环境。",
    "gguf.server_missing":"未找到本机推理运行库。",
    "opencode_missing":"未找到本机智能体运行程序。",
    "shircode_unavailable":"本机运行程序暂时不可用。",
    "denied":"当前账户无权查看或管理这些运行记录。",
    "unavailable":"运行记录暂时不可用，请刷新重试。",
    "response.invalid":"无法读取返回内容，请刷新重试。",
  };
  const errorText = key => Object.hasOwn(errors,key) ? errors[key] :
    "操作未完成，请核对任务与本机运行环境。" + (/^[\w.-]{1,72}$/.test(key || "") ? " · "+key : "");
  const el = (tag, text, cls) => {
    const n=document.createElement(tag);
    if(text!=null)n.textContent=text;
    if(cls)n.className=cls;
    return n;
  };
  function stamp(value,full=false) {
    const date=new Date(value);
    return value && Number.isFinite(date.valueOf())
      ? date.toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",
        ...(full?{year:"numeric",second:"2-digit",hour12:false}:{})}) : "";
  }
  async function request(action, body={}) {
    const path=action.includes("/") ? action : "shircode/"+action;
    let r;
    try {
      r=await fetch("/ui-api/"+path,{
        method:"POST",signal:AbortSignal.timeout(20000),body:JSON.stringify(body),
        headers:{"Content-Type":"application/json","X-Shiros-Token":sessionStorage.getItem("shiros-token")||""},
      });
    } catch (_) {throw Error("暂时无法连接本机工作台，请刷新任务列表核对提交状态。")}
    const data=await r.json().catch(()=>({error:"response.invalid"}));
    if(!r.ok||data.error)throw Error(errorText(data.error||data.detail));
    return data;
  }

  const markup=`
    <header class="sj-row">
      <h2 id="sj-heading">任务</h2>
      <div class="sj-row sj-switch" role="group" aria-label="任务视图">
        <button id="sj-runs-tab" aria-controls="sj-runs">运行与历史</button>
        <button id="sj-queue-tab" aria-controls="sj-queue">ShirCode 队列</button>
      </div>
      <div id="sj-actions" class="sj-row">
        <span class="sj-local">仅本机</span>
        <button id="sj-history" aria-controls="sj-records" aria-expanded="false">任务记录</button><button id="sj-new">新任务</button>
      </div>
      <button id="sj-close" aria-label="关闭任务面板">×</button>
    </header>
    <section id="sj-runs" aria-labelledby="sj-runs-tab" hidden>
      <div class="sj-row sj-runs-bar">
        <span id="sj-run-count" role="status">正在读取运行记录…</span>
        <button id="sj-runs-refresh" aria-label="刷新运行记录">刷新</button>
      </div>
      <p id="sj-runs-error" role="alert" hidden></p>
      <div id="sj-run-list"></div>
    </section>
    <div id="sj-queue">
    <div id="sj-banner" role="alert" hidden></div>
    <div class="sj-body">
      <section id="sj-records" class="sj-rail" aria-label="任务记录">
        <div class="sj-row"><select aria-label="按项目筛选" id="sj-filter"><option value="">全部项目</option></select>
          <button id="sj-refresh" title="刷新任务列表" aria-label="刷新任务列表">↻</button></div>
        <div id="sj-list"></div>
        <div class="sj-row sj-pages"><button id="sj-prev">上一页</button><span id="sj-count"></span>
          <button id="sj-next">下一页</button></div>
      </section>
      <div class="sj-main">
        <form id="sj-edit" hidden>
          <div id="sj-fields">
            <div class="sj-row sj-project-row">
              <label>所属项目<select id="sj-project"><option value="">独立任务</option></select></label>
              <button type="button" id="sj-project-edit" hidden>编辑</button>
              <button type="button" id="sj-project-add">＋ 新建项目</button>
            </div>
            <details id="sj-guide" hidden><summary>随任务提供的项目说明</summary><p></p></details>
            <label for="sj-query">任务目标</label>
            <textarea id="sj-query" rows="4" placeholder="希望完成什么？可补充要求和验收条件。" required></textarea>
            <div id="sj-length" class="sj-note" hidden></div>
            <div id="sj-extra" class="sj-note" hidden>这里只带入首页文字。附件和固定资料保留在对话中。</div>
            <div class="sj-options">
              <label>模式<select id="sj-mode"></select></label>
              <label>模型<select id="sj-profile"><option value="">本机默认</option></select></label>
            </div>
            <label id="sj-review-box">独立复核模型<select id="sj-reviewer"><option value="">沿用主模型 · 独立上下文</option></select></label>
            <div id="sj-hint" class="sj-note"></div>
            <details id="sj-sources">
              <summary>可用资料<span id="sj-selected"></span></summary>
              <div id="sj-checks"></div>
            </details>
            <div id="sj-workspace-box" hidden>
              <label>附上本地工程摘要<select id="sj-workspace"><option value="">不附加</option></select></label>
              <p class="sj-note">仅在选定后读取文件清单、相关源码和 Git 摘要。</p>
            </div>
          </div>
          <div class="sj-row sj-submit">
            <span class="sj-note">提交后可关闭面板，工作台将在后台继续。</span>
            <button class="sj-primary" id="sj-submit" aria-keyshortcuts="Control+Enter Meta+Enter" title="Ctrl + Enter" disabled>提交任务</button>
          </div>
        </form>
        <section id="sj-detail" aria-label="任务详情" hidden>
          <div class="sj-row sj-state">
            <strong id="sj-status" role="status"></strong>
            <span id="sj-time" class="sj-note"></span>
            <button id="sj-stop" hidden>停止任务</button><button id="sj-retry" hidden>重新执行</button>
          </div>
          <h3 id="sj-title"></h3>
          <div id="sj-meta" class="sj-note"></div>
          <details id="sj-snapshot" hidden><summary>执行时的项目说明</summary><p></p></details>
          <div id="sj-events"></div>
          <p id="sj-problem" hidden></p>
          <div id="sj-result"></div>
        </section>
        <p id="sj-load" role="status">正在读取任务…</p>
      </div>
    </div>
    </div>`;

  function open({draft="",read,name=key=>key,onSubmit=()=>{},hasExtras=false,view}={}) {
    if(document.getElementById("shircode-tasks"))return;
    const dialog=el("dialog");
    dialog.id="shircode-tasks";
    dialog.setAttribute("aria-labelledby","sj-heading");
    dialog.innerHTML=markup;
    document.body.append(dialog);
    const $=id=>dialog.querySelector("#sj-"+id);
    const form=$("edit"), question=$("query"), mode=$("mode"), profile=$("profile");
    const filter=$("filter"), project=$("project"), main=dialog.querySelector(".sj-main");
    const pageSize=16;
    let state, projects=[], jobs=[], current=null, page=0, tick, seq=0, busy=false;
    let listSeq=0, lastList="", initial=draft, lastSubmit, lastRetry, initialising=false;
    const runs=$("runs"), queue=$("queue");
    const pending=new Set(), stopErrors=new Map();
    const runKey=run=>run.profile+":"+run.id;
    let runSeq=0, runTick, lastRuns="";
    function runRow(run) {
      const row=el("article",null,"sj-run"), head=el("div",null,"sj-run-head"), key=runKey(run);
      const labels=el("div",null,"sj-row");
      const badge=el("strong",runStatus(run.status),"sj-badge");
      badge.dataset.state=run.status;
      labels.append(badge,el("strong",originLabel(run.profile)),el("span",run.model,"sj-note"));
      head.append(labels);
      if(run.status==="running"){
        const stop=el("button",pending.has(key)?"正在停止…":"停止","sj-run-stop");
        stop.dataset.run=key;
        stop.setAttribute("aria-label","停止 "+(run.title||originLabel(run.profile)));
        stop.disabled=pending.has(key);
        stop.onclick=()=>stopRun(run,stop);
        head.append(stop);
      }else{
        pending.delete(key);stopErrors.delete(key);
      }
      const meta=el("div",null,"sj-row sj-note");
      for(const [label,value] of [["开始",run.started],["结束",run.finished]]){
        const text=stamp(value,true);
        if(text){
          const time=el("time",label+" "+text);
          time.dateTime=value;
          meta.append(time);
        }
      }
      meta.append(el("span",Number.isFinite(run.used)?run.used.toLocaleString("zh-CN")+" tokens":"用量未报告"));
      row.append(head,el("h3",run.title||"未命名任务"),meta);
      const error=stopErrors.get(key)||run.error;
      if(error)row.append(el("p",error,"sj-run-problem"));
      if(run.children?.length){
        const children=el("ul",null,"sj-children");
        children.setAttribute("aria-label","子调用");
        for(const child of run.children){
          const item=el("li"), state=el("span",runStatus(child.state));
          state.dataset.state=child.state;
          item.append(el("strong","子调用 · "+originLabel(child.target)),state);
          if(child.text&&child.text!==state.textContent)item.append(el("p",child.text));
          children.append(item);
        }
        row.append(children);
      }
      return row;
    }
    async function stopRun(run,button){
      const key=runKey(run);
      if(pending.has(key))return;
      pending.add(key);stopErrors.delete(key);
      button.disabled=true;button.textContent="正在停止…";
      try{
        const data=["chat","search","shircode"].includes(run.profile)
          ?await request("assistant/stop",{run_id:run.id})
          :await request("native/stop",{profile:run.profile,run_id:run.id});
        if(!data.stopping&&!data.stopped){
          pending.delete(key);
          stopErrors.set(key,"未找到正在运行的任务，请刷新核对状态。");
        }
      }catch(err){
        pending.delete(key);
        stopErrors.set(key,err.message);
      }
      if(!dialog.open)return;
      lastRuns="";
      if(stopErrors.has(key)){
        const current=Array.from($("run-list").querySelectorAll("button")).find(b=>b.dataset.run===key);
        current?.closest(".sj-run").replaceWith(runRow(run));
      }
      if(!runs.hidden)loadRuns();
    }
    async function loadRuns(){
      clearTimeout(runTick);
      if(runs.hidden||!dialog.open)return;
      const id=++runSeq, list=$("run-list"), problem=$("runs-error");
      $("runs-refresh").disabled=true;
      try{
        const {items}=await request("native/runs",{profile:"codex"});
        if(id!==runSeq||!dialog.open)return;
        if(!Array.isArray(items))throw Error(errors["response.invalid"]);
        if(items.some(run=>!Object.hasOwn(origins,run.profile)||run.children?.length)){
          await window.ShirosAccounts?.refresh();
          if(id!==runSeq||!dialog.open)return;
        }
        problem.hidden=true;
        const count=items.filter(r=>r.status==="running").length;
        const signature=JSON.stringify([items,window.ShirosAccounts?.all()]);
        if(signature!==lastRuns){
          const focus=document.activeElement?.dataset.run;
          items.sort((a,b)=>Number(b.status==="running")-Number(a.status==="running")||
            Date.parse(b.started)-Date.parse(a.started));
          list.replaceChildren(...items.map(runRow));
          if(focus)Array.from(list.querySelectorAll("button")).find(b=>b.dataset.run===focus)?.focus({preventScroll:true});
          $("run-count").textContent=items.length?count+" 项运行中 · 共 "+items.length+" 项":"暂无运行记录";
          lastRuns=signature;
        }
        if(count)runTick=setTimeout(loadRuns,2200);
      }catch(err){
        if(id!==runSeq||!dialog.open)return;
        lastRuns="";
        if(err.message===errors.denied)list.replaceChildren();
        problem.textContent=err.message+(list.childElementCount?" 下方显示上次读取的记录。":"");
        problem.hidden=false;
        if(!list.childElementCount)$("run-count").textContent="未能读取运行记录";
      }finally{
        if(id===runSeq)$("runs-refresh").disabled=false;
      }
    }
    function selectView(showRuns){
      runs.hidden=!showRuns;
      queue.hidden=$("actions").hidden=showRuns;
      $("runs-tab").setAttribute("aria-pressed",String(showRuns));
      $("queue-tab").setAttribute("aria-pressed",String(!showRuns));
      if(showRuns){
        clearTimeout(tick);
        loadRuns();
      }else{
        ++runSeq;clearTimeout(runTick);
        refresh();
      }
    }
    const inHistory=()=>dialog.dataset.page==="history";
    function selectPage(name){
      dialog.dataset.page=name;
      $("history").setAttribute("aria-expanded",String(inHistory()));
      $("history").textContent=inHistory()?"返回任务":"任务记录";
    }
    const checked=()=>Array.from($("checks").querySelectorAll("input:checked"),x=>x.value);
    function banner(message=""){
      $("banner").textContent=message;
      $("banner").hidden=!message;
    }
    function displayError(err){if(dialog.open)banner(err.message)}
    function lock(value) {
      busy=value;
      dialog.setAttribute("aria-busy",String(value));
      for(const n of [form,$("list"),$("new"),$("history"),$("stop"),$("retry"),filter,$("refresh"),dialog.querySelector(".sj-pages"),$("runs-tab")])
        n.inert=value;
      $("close").disabled=value;
      validate();
    }
    function validate() {
      $("review-box").hidden=mode.value==="plan";
      const q=question.value.trim(), sources=checked();
      const tooLong=q.length>32000 && Array.from(q).length>32000;
      $("submit").disabled=busy||!state||state.shircode_available===false||!q||tooLong;
      $("length").hidden=!tooLong;
      $("length").textContent=tooLong?"超过 32,000 字，请缩短任务目标。":"";
      $("selected").textContent=sources.length ? sources.map(name).join("、") : "不检索资料库";
      $("hint").textContent=state?.shircode_available===false ? errors.shircode_missing : !sources.length && ["research","execute"].includes(mode.value)
        ? "未选资料库时仅基于输入分析。展开「可用资料」可启用检索。" : modes[mode.value][1];
    }
    function showProject() {
      const notes=projects.find(p=>p.id===project.value)?.notes;
      $("guide").hidden=!notes;
      $("guide").querySelector("p").textContent=notes||"";
      $("project-edit").hidden=!project.value;
    }
    function projectOptions(data) {
      if(JSON.stringify(data)===JSON.stringify(projects))return;
      projects=data;
      for(const node of [project,filter]){
        const old=node.value;
        node.length=1;
        for(const p of projects)node.add(new Option(p.name,p.id));
        node.value=projects.some(p=>p.id===old)?old:"";
      }
      showProject();
    }
    function editProject(existing) {
      const editor=el("dialog");
      editor.id="sj-project-dialog";
      editor.setAttribute("aria-labelledby","sj-project-heading");
      editor.innerHTML=`<form novalidate>
        <h2 id="sj-project-heading"></h2>
        <label>项目名称<input required maxlength="100" autocomplete="off" aria-describedby="sj-project-error"></label>
        <label>项目说明<textarea rows="6" maxlength="8000" placeholder="背景、约定和目标。提交任务时会一并提供。"></textarea></label>
        <p class="sj-note">修改只对后续新任务生效。重新执行沿用原说明。</p>
        <p id="sj-project-error" role="alert" hidden></p>
        <div class="sj-row"><button type="button">取消</button><button class="sj-primary">保存项目</button></div>
      </form>`;
      dialog.append(editor);
      const [title,notes,cancel,save]=editor.querySelector("form").elements;
      const problem=editor.querySelector("[role=alert]");
      editor.querySelector("h2").textContent=existing?"编辑项目":"新建项目";
      title.value=existing?.name||"";
      notes.value=existing?.notes||"";
      cancel.onclick=()=>editor.close();
      editor.onclose=()=>editor.remove();
      editor.oncancel=e=>{if(save.disabled)e.preventDefault()};
      title.oninput=()=>{
        title.removeAttribute("aria-invalid");
        problem.hidden=true;
      };
      notes.onkeydown=e=>{
        if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)&&!e.isComposing&&e.keyCode!==229){
          e.preventDefault();
          if(!e.repeat&&!save.disabled)save.form.requestSubmit(save);
        }
      };
      editor.querySelector("form").onsubmit=async e=>{
        e.preventDefault();
        if(save.disabled)return;
        if(!title.value.trim()){
          problem.textContent="请填写项目名称。";problem.hidden=false;
          title.setAttribute("aria-invalid","true");title.focus();return;
        }
        save.disabled=cancel.disabled=title.disabled=notes.disabled=true;
        try {
          const reply=await request("project",{name:title.value.trim(),notes:notes.value.trim(),project_id:existing?.id});
          const p=reply.project;
          projectOptions([p,...projects.filter(x=>x.id!==p.id)]);
          project.value=p.id;
          showProject();
          editor.close();
          question.focus();
        } catch(err){problem.textContent=err.message;problem.hidden=false}
        finally {save.disabled=cancel.disabled=title.disabled=notes.disabled=false}
      };
      editor.showModal();
      title.focus();
    }
    function updateCurrent(){
      for(const item of $("list").querySelectorAll("button"))
        item.setAttribute("aria-current",String(item.dataset.id===current?.id));
    }
    function showList(data) {
      projectOptions(data.projects);
      const workspaces=data.workspaces||[], workspace=$("workspace");
      if(JSON.stringify([...workspace.options].slice(1).map(x=>x.value))!==JSON.stringify(workspaces)){
        const old=workspace.value;
        workspace.length=1;
        for(const item of workspaces)workspace.add(new Option(item,item));
        workspace.value=workspaces.includes(old)?old:"";
        $("workspace-box").hidden=!workspaces.length;
        if(old&&!workspace.value)banner(errors["workspace.changed"]);
      }
      jobs=data.jobs;
      const signature=JSON.stringify([jobs,data.total,page]);
      if(signature===lastList)return;
      lastList=signature;
      const list=$("list"), focus=document.activeElement?.dataset.id;
      const fragment=document.createDocumentFragment();
      let restore;
      for(const j of jobs){
        const row=el("button",null,"sj-job"), line=el("span",null,"sj-row");
        row.dataset.id=j.id;
        row.title=j.query;
        row.append(el("span",j.query,"sj-subject"));
        const badge=el("span",statuses[j.status],"sj-badge");
        badge.dataset.state=j.status;
        line.append(badge,el("span",modes[j.mode]?.[0]),el("time",stamp(j.created_at)));
        row.append(line);
        row.onclick=()=>loadJob(j.id);
        fragment.append(row);
        if(focus===j.id)restore=row;
      }
      if(!jobs.length)fragment.append(el("p","还没有任务。","sj-note"));
      list.replaceChildren(fragment);
      updateCurrent();
      restore?.focus({preventScroll:true});
      $("prev").disabled=page===0;
      $("next").disabled=(page+1)*pageSize>=data.total;
      $("count").textContent=data.total>pageSize
        ? (page+1)+" / "+Math.ceil(data.total/pageSize) : data.total+" 项";
    }
    async function list() {
      const id=++listSeq;
      const data=await request("list",{limit:pageSize,offset:page*pageSize,project_id:filter.value||undefined});
      if(id===listSeq&&dialog.open)showList(data);
    }
    function detail(job,first) {
      const previous=first?null:current;
      current=job;
      if(first){
        $("load").hidden=form.hidden=true;
        $("detail").hidden=false;
        selectPage("detail");
        main.scrollTop=0;
        $("result").replaceChildren();
        $("events").replaceChildren();
        $("snapshot").open=false;
        $("snapshot").hidden=!job.project_notes;
        $("snapshot").querySelector("p").textContent=job.project_notes||"";
        $("title").textContent=job.query;
        $("title").tabIndex=-1;
        $("title").focus({preventScroll:true});
        updateCurrent();
      }
      $("status").dataset.state=job.status;
      $("status").textContent=job.status==="done"&&needsCheck(job.result)?"草稿待核对":statuses[job.status];
      $("time").textContent=[stamp(job.created_at),job.retry_of&&"重新执行"].filter(Boolean).join(" · ");
      $("stop").hidden=!active(job);
      $("stop").disabled=job.status==="stopping";
      $("retry").hidden=!["stopped","interrupted","failed"].includes(job.status);
      $("retry").disabled=!state||state.shircode_available===false;
      const info=job.result||{}, calls=job.calls||[];
      $("meta").textContent=[
        projects.find(p=>p.id===job.project_id)?.name, modes[info.mode||job.mode]?.[0],
        job.profile||"本机默认", (job.sources||[]).map(name).join("、")||"仅输入",
        job.reviewer&&"复核 · "+job.reviewer,job.workspace&&"本地工程 · "+job.workspace, (info.agents||[]).join("、")
      ].filter(Boolean).join(" · ");
      $("problem").hidden=!job.error;
      $("problem").textContent=job.error?errorText(job.error):"";
      if(first||JSON.stringify(previous.events)!==JSON.stringify(job.events)){
        const trace=$("events");
        trace.replaceChildren();
        for(const event of job.events||[]){
          const row=el("div",null,"sj-event");
          row.append(el("span",event.agent||"ShirCode"),el("strong",event.step));
          if(typeof event.detail==="string"&&event.detail){
            if(event.detail.length>110){
              const more=el("details");
              more.append(el("summary","查看内容"),el("p",event.detail));
              row.append(more);
            }else row.append(el("span",event.detail));
          }
          trace.append(row);
        }
      }
      if(!active(job)){
        const result=$("result"), source=window.ShirosSources;
        const meta={context:{used:info.refs||[]},calls,warnings:info.warnings||[]};
        if(job.text){
          const heading=el("div",null,"sj-row");
          const copy=el("button","复制结果");
          copy.onclick=async()=>{
            try {await navigator.clipboard.writeText(job.text);copy.textContent="已复制"}
            catch(_){banner("剪贴板不可用，可选中正文后复制。")}
          };
          const incomplete=needsCheck(meta);
          heading.append(el("strong",job.status!=="done"?"未完成的输出":incomplete?"草稿 · 需核对":"结果"),copy);
          result.append(heading,source.renderText(el("div"),job.text,meta,read));
        }
        if(calls.length||meta.context.used.length||meta.warnings.length)result.append(source.refs(meta,read));
      }
    }
    // Only the selected job owns its detail view. An earlier poll must never
    // overwrite a later selection, a stop receipt or a freshly created retry.
    function schedule(){
      clearTimeout(tick);
      if(!dialog.open||queue.hidden||(!active(current)&&!jobs.some(active)))return;
      tick=setTimeout(async()=>{
        if(!dialog.open)return;
        if(!busy&&!document.hidden&&!dialog.querySelector("dialog[open]")){
          const id=seq;
          try{
            if(active(current)){
              const {job}=await request("detail",{id:current.id});
              if(id===seq&&dialog.open&&!busy)detail(job,false);
            }
            if(id===seq&&dialog.open&&!busy)await list();
          }catch(err){if(id===seq)displayError(err)}
        }
        schedule();
      },2200);
    }
    async function loadJob(jobId){
      if(busy||!state)return;
      const id=++seq;
      banner();
      try {
        const {job}=await request("detail",{id:jobId});
        if(id===seq&&dialog.open)detail(job,true);
      } catch(err){if(id===seq)displayError(err)}
      finally {schedule()}
    }
    function edit(){
      seq++;current=null;banner();
      selectPage("edit");
      $("load").hidden=$("detail").hidden=true;
      form.hidden=false;
      updateCurrent();
      main.scrollTop=$("fields").scrollTop=0;
      question.focus();
      schedule();
    }
    async function change(action,payload) {
      if(busy)return;
      seq++;listSeq++;
      clearTimeout(tick);
      banner();lock(true);
      try {
        const {job}=await request(action,payload);
        if(action==="retry")lastRetry=null;
        if(!dialog.open)return;
        if(action==="submit"){
          initial=question.value="";
          $("extra").hidden=true;
          $("workspace").value="";
          for(const check of $("checks").querySelectorAll("input"))check.checked=false;
          $("sources").open=false;
          lastSubmit=null;
          onSubmit(payload.query);
        }
        if(action!=="stop"){
          filter.value="";page=0;
        }
        detail(job,true);
        await list();
      } catch(err){displayError(err)}
      finally {lock(false);schedule()}
    }
    function submit(){
      if($("submit").disabled||busy)return;
      const body={query:question.value.trim(),mode:mode.value,sources:checked(),
        reviewer:mode.value==="plan"?undefined:$("reviewer").value||undefined,
        workspace:$("workspace").value||undefined,profile:profile.value,settings_revision:state.settings_revision,project_id:project.value||undefined};
      const key=JSON.stringify(body);
      if(lastSubmit?.key!==key)lastSubmit={key,id:crypto.randomUUID()};
      return change("submit",{...body,request_id:lastSubmit.id});
    }
    async function initialise(){
      if(initialising)return;
      initialising=true;
      banner();
      try {
        const [data]=await Promise.all([request("assistant/state"),list()]);
        if(!dialog.open)return;
        state=data;
        for(const [key,p] of Object.entries(state.settings.profiles)){
          if(p.enabled&&!p.fallback&&!p.base&&["llama.cpp","opencode","shircode"].includes(p.provider)){
            profile.add(new Option(key+" · "+p.model,key));
            $("reviewer").add(new Option(key+" · "+p.model,key));
          }
        }
        for(const source of state.sources){
          const label=el("label"), check=el("input");
          check.type="checkbox";check.value=source;
          label.append(check,name(source));
          $("checks").append(label);
        }
        validate();
        if(!draft&&!current&&active(jobs[0]))await loadJob(jobs[0].id);
        else if(!current)edit();
      }catch(err){$("load").textContent="加载失败，可点刷新重试。";displayError(err)}
      finally {initialising=false;schedule()}
    }
    async function refresh(){
      if(busy)return;
      if(!state)return initialise();
      banner();
      try{await list();schedule()}
      catch(err){displayError(err)}
    }
    function close(){
      if(busy)return;
      if(question.value!==initial && question.value.trim()&&!confirm("放弃未提交的任务修改？"))return;
      dialog.close();
    }
    for(const [id,[label]] of Object.entries(modes))mode.add(new Option(label,id));
    question.value=draft;
    $("extra").hidden=!hasExtras;
    $("project-add").onclick=()=>editProject();
    $("project-edit").onclick=()=>editProject(projects.find(p=>p.id===project.value));
    project.onchange=showProject;
    filter.onchange=()=>{page=0;refresh()};
    $("prev").onclick=()=>{page--;refresh()};
    $("next").onclick=()=>{page++;refresh()};
    $("refresh").onclick=refresh;
    $("runs-tab").onclick=()=>{if(runs.hidden)selectView(true)};
    $("queue-tab").onclick=()=>{if(queue.hidden)selectView(false)};
    $("runs-refresh").onclick=loadRuns;
    $("stop").onclick=()=>change("stop",{id:current.id});
    $("retry").onclick=()=>{
      if(lastRetry?.job!==current.id)lastRetry={job:current.id,id:crypto.randomUUID()};
      change("retry",{id:current.id,settings_revision:state.settings_revision,request_id:lastRetry.id});
    };
    $("history").onclick=()=>{
      selectPage(inHistory()?(current?"detail":"edit"):"history");
      if(inHistory()){refresh();filter.focus()}
      else if(current)$("title").focus();else question.focus();
    };
    $("new").onclick=()=>{if(state)edit();else refresh()};
    form.oninput=validate;
    form.onsubmit=e=>{e.preventDefault();submit()};
    question.onkeydown=e=>{
      if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)&&!e.isComposing&&e.keyCode!==229){
        e.preventDefault();
        if(!e.repeat)submit();
      }
    };
    $("close").onclick=close;
    dialog.oncancel=e=>{e.preventDefault();close()};
    dialog.onclose=()=>{seq++;listSeq++;runSeq++;clearTimeout(tick);clearTimeout(runTick);dialog.remove()};
    dialog.showModal();
    selectView(view?view==="runs":!draft.trim()&&!!window.ShirosAgents);
  }
  window.ShirCodeTasks={open};
})();
