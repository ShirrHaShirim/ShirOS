/* Work on explicit snapshots. Only a completed proposal can reach an editor. */
(() => {
  "use strict";

  // Keep a small, page-local undo shelf. Never serialize source text or tokens.
  let owner, shelf = [];
  function syncOwner() {
    const token = sessionStorage.getItem("shiros-token");
    if (owner !== token) { shelf = []; owner = token; }
    return token;
  }
  window.addEventListener("pagehide", () => { shelf = []; owner = undefined; });

  const errors = {
    "run.closed":"本轮已结束，输入仍保留，请另行发送。",
    "run.expired":"此问题已经处理或已结束。",
    "run.invalid":"内容无效，请检查输入和选项。",
    "run.limit":"本轮已达到交互步数上限，请新开一轮继续。",
    "project.instructions":"无法读取项目的 AGENTS.md。",
    "project.sensitive":"项目指引包含疑似敏感字段，请核对。",
    "shircode_missing": "未找到 ShirCode 运行程序。请在工作台中检查安装。",
    "shircode_timeout": "ShirCode 响应超时。可以缩短代码或调整模型超时。",
    "context_overflow": "超过所选模型的上下文窗口。请只选中需要处理的代码。",
    "outbound.scope_denied": "请先在 API 设置中允许发送当前问题和所需附件。",
    "shircode_profile": "连接已停用或不支持文本生成，请重新选择模型。",
    "key_unavailable": "模型密钥不可用，请在 API 与模型中核对密钥或环境变量。",
    "gguf.server_missing": "本机推理运行库不可用。",
    "settings.changed": "模型配置已改变，请重新打开模型设置并核对权限。",
    "permission.denied": "权限不足，或输入中包含需要移除的凭据。",
    "request.invalid": "来源过长或后台版本过旧。请缩短选区并核对服务版本。"
  };

  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };

  const local = p => p.provider === "llama.cpp" || (p.provider === "opencode" && !p.base);
  const supportsText = (settings, key) => {
    const roles = Object.keys(settings.roles).filter(role => settings.roles[role] === key);
    return !roles.length || roles.some(role => !["embedding", "rerank", "transcription"].includes(role));
  };

  // The home composer and the editor use the same named connections. The empty
  // value always uses ShirCode's own local default, independent of the chat role.
  function modelIssue(state, key, hasAttachment) {
    if (state.shircode_available === false) return errors.shircode_missing;
    if (key === "") return "";
    const p = state.settings.profiles[key];
    if (!p?.enabled || !supportsText(state.settings, key)) return errors.shircode_profile;
    if (local(p)) return "";
    // If the state omits all grant metadata, defer to the server's mandatory check.
    if (p.allow === undefined && !state.grants) return "";
    if (!Array.isArray(p.allow) || !p.allow.includes("query")) return "需授权「当前问题」";
    if (hasAttachment && !p.allow.includes("attachment")) return "需授权「附件」";
    return "";
  }

  function destination(state, key) {
    const p = state.settings.profiles[key];
    return [key, p.model, p.base || state.bases?.[p.provider] || p.provider].join(" · ");
  }

  function fillModels(select, state, hasAttachment) {
    const previous = select.value;
    const model = state.shircode_default_model || "";
    const name = model.startsWith("gemma3:4b") ? "Gemma 3 4B" : model || "ShirCode";
    const options = [];
    function add(key, label, title) {
      const issue = modelIssue(state, key, hasAttachment);
      const option = new Option(issue ? label + " · " + issue : label, key);
      option.disabled = !!issue;
      option.title = [title, issue].filter(Boolean).join(" · ");
      options.push(option);
    }
    add("", "本机 · " + name, model || name);
    for (const [key, p] of Object.entries(state.settings.profiles)) {
      if (!p.enabled || !supportsText(state.settings, key)) continue;
      if(local(p) && (p.model==="shiros-retriever:4b" || (key==="GGUF" && p.model===model)))continue;
      const label = [local(p) ? "本机" : "外接", key, key !== p.model && p.model];
      add(key, label.filter(Boolean).join(" · "), p.provider + " · " + p.model);
    }
    select.replaceChildren(...options);
    // Keep an explicit choice visible even if adding code has made it ineligible.
    select.value = options.some(o => o.value === previous) ? previous : "";
    select.title = select.selectedOptions[0]?.title || "ShirCode 模型";
  }

  // A Lean compile can evaluate commands. Leave explicit evaluation and
  // metaprogramming for review instead of scheduling an automatic compile.
  const inspectFirst = source => /#\s*eval\b|\b(?:run_cmd|run_elab|initialize|builtin_initialize|macro_rules|macro|elab_rules|elab)\b/u.test(source);

  async function post(path, payload, signal) {
    const response = await fetch("/ui-api/" + path, {
      method: "POST", signal,
      headers: {
        "Content-Type": "application/json",
        "X-Shiros-Token": sessionStorage.getItem("shiros-token") || ""
      },
      body: JSON.stringify(payload)
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw Error(errors[data.detail] || errors[data.error] || "请求失败 · " + response.status);
    }
    return response;
  }

  // A streamed answer is never applicable until the final receipt arrives.
  async function* events(response, signal) {
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    try {
      for (;;) {
        const part = await reader.read();
        signal.throwIfAborted();
        buffer += part.value || "";
        const lines = buffer.split("\n");
        buffer = part.done ? "" : lines.pop();
        for (const line of lines) if (line.trim()) yield JSON.parse(line);
        if (part.done) return;
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }

  // Keep files local until the user submits this specific answer.
  function supplement(form, limits, control) {
    const area=el("div",null,"sc-live-drop"), note=el("textarea"), items=el("div",null,"sc-live-files");
    const help=el("small"), warning=el("small",null,"sc-live-warning"), files=[];
    note.setAttribute("aria-label","补充说明");
    note.rows=2;note.maxLength=12000;note.placeholder="补充说明（选填）";
    note.autocomplete="off";
    warning.setAttribute("role","alert");
    area.append(note);form.append(area,items,warning);
    let reading=false;
    function render(){
      items.replaceChildren();
      for(const file of files){
        const line=el("div"),remove=control("移除",()=>{
          files.splice(files.indexOf(file),1);render();
        });
        remove.setAttribute("aria-label","移除 "+file.name);
        line.append(el("span",file.name),remove);items.append(line);
      }
    }
    async function add(incoming){
      if(reading||form.inert||!incoming.length)return;
      if(!limits){warning.textContent="当前模型未授权发送附件。";return}
      reading=true;
      warning.textContent="";
      try{
        const selected=[...incoming];
        if(files.length+selected.length>limits.count)throw Error("最多添加 "+limits.count+" 个文件。");
        if([...files,...selected].reduce((size,f)=>size+f.size,0)>limits.bytes)
          throw Error("附件合计不能超过 "+limits.bytes/1024+" KB。");
        const batch=[];
        for(const file of selected){
          const dot=file.name.lastIndexOf(".");
          if(dot<1||file.name.length>240||!limits.extensions.includes(file.name.slice(dot+1).toLowerCase()))
            throw Error(file.name+" 不是支持的文本或源码文件。");
          let content;
          try{content=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer())}
          catch{throw Error(file.name+" 请使用 UTF-8 编码。")}
          if(!content||content.includes("\0"))throw Error(file.name+" 为空或含二进制内容。");
          batch.push({name:file.name,size:file.size,content});
        }
        files.push(...batch);render();
      }catch(error){warning.textContent=error.message}
      finally{reading=false}
    }
    if(limits){
      const picker=el("input"),bar=el("div",null,"sc-insert");
      picker.type="file";picker.hidden=true;picker.multiple=true;
      picker.accept=limits.extensions.map(ext=>"."+ext).join(",");
      picker.onchange=()=>{add(picker.files);picker.value=""};
      help.textContent="可拖入文本或源码 · 合计 "+limits.bytes/1024+" KB";
      bar.append(help,control("添加文件",()=>picker.click()),picker);area.append(bar);
    }
    area.ondragover=e=>{
      if(!e.dataTransfer.types.includes("Files"))return;
      e.preventDefault();e.stopPropagation();area.classList.add("is-dragging");
    };
    area.ondragleave=e=>{if(!area.contains(e.relatedTarget))area.classList.remove("is-dragging")};
    area.ondrop=e=>{
      area.classList.remove("is-dragging");
      if(!e.dataTransfer.types.includes("Files"))return;
      e.preventDefault();e.stopPropagation();add(e.dataTransfer.files);
    };
    note.onpaste=e=>{
      if(e.clipboardData?.files.length){
        e.preventDefault();e.stopPropagation();add(e.clipboardData.files);
      }
    };
    return ()=>{
      if(reading){warning.textContent="文件读取中，请稍候再提交。";return null}
      return {text:note.value.trim(),files:files.map(({name,content})=>({name,content}))};
    };
  }

  function renderStages(host,stages,before=null){
    for(const item of stages||[]){
      if(!item?.answer)continue;
      const section=el("section",null,"sc-live-stage");
      const details=el("details"),summary=el("summary","已完成 · "+(item.question||"上一项任务"));
      const copy=el("button",item.proposal?"复制源码":"复制结果");
      copy.type="button";
      copy.onclick=async()=>{
        try{await navigator.clipboard.writeText(item.answer);copy.textContent="已复制"}
        catch{details.open=true;copy.textContent="请手动复制"}
      };
      details.append(summary,el("pre",item.answer));
      section.append(details,copy);
      host.insertBefore(section,before);
    }
  }

  // A control belongs to one run, even if the user navigates to another conversation.
  function livePanel(host,answer,id,signal,remote,editor=false){
    const panel=el("section",null,"sc-live"),trace=el("details"),heading=el("summary","工作过程");
    const log=el("div"),feedback=el("small"),pending=el("div",null,"sc-queued");
    trace.append(heading,log);trace.open=true;
    panel.append(trace,pending,feedback);host.insertBefore(panel,answer);
    feedback.setAttribute("role","status");
    const consumed=new Set();
    let closed=false,form,summary,reasoning,team;
    function finish(){
      if(closed)return;
      closed=true;form?.remove();extra?.remove();trace.open=false;
      if(team)team.inert=true;
      feedback.textContent=pending.childElementCount?"未继续处理的输入已保留。":"";
      signal.removeEventListener("abort",finish);
    }
    function control(text,fn){
      const button=el("button",text);button.type="button";button.onclick=fn;return button;
    }
    const extra=editor?el("div",null,"sc-insert"):null;
    async function submit(input){
      if(closed||signal.aborted)return false;
      if(remote){
        const attached=input.files?.length?"及附件全文（"+input.files.map(f=>f.name).join("、")+"）":"";
        if(!confirm("将本次输入"+attached+"发送给当前外接模型，继续处理可能产生费用。继续？"))return false;
        if(attached)input.confirm_external=true;
      }
      try{
        const response=await post("assistant/shircode-input",{run_id:id,code_input:input},signal);
        const receipt=await response.json();
        if(!receipt.accepted)throw Error("输入未被接收");
        if(["steer","queue"].includes(input.kind)&&!consumed.has(receipt.input_id)){
          const row=el("p",(input.kind==="queue"?"排队 · ":"插话 · ")+input.text);
          row.dataset.id=receipt.input_id;pending.append(row);
          feedback.textContent=closed?"未继续处理的输入已保留。":
            input.kind==="queue"?"已排队，当前任务完成后继续":"已收到，下一步生效";
        }
        return true;
      }catch(e){feedback.textContent=e.message;return false}
    }
    if(extra){
      const input=el("input");input.placeholder="补充要求…";input.maxLength=12000;
      async function send(kind){
        const text=input.value.trim();
        if(!text||input.disabled)return;
        input.disabled=true;if(await submit({kind,text}))input.value="";
        input.disabled=false;input.focus();
      }
      input.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();send("steer")}};
      extra.append(input,control("插话",()=>send("steer")),control("排队",()=>send("queue")));
      panel.append(extra);
    }
    function question(event){
      form?.remove();
      form=el("form",null,"sc-live-form");
      form.append(el("strong",event.form.title));
      const values=[];
      for(const item of event.form.fields){
        const row=el("label"),input=el(item.type==="select"?"select":"input");
        row.append(el("span",item.label),input);input.setAttribute("aria-label",item.label);
        if(item.type==="select")for(const option of item.options)input.add(new Option(option,option));
        else if(item.type==="toggle")input.type="checkbox";
        else if(item.type==="range"){
          input.type="range";input.min=item.min;input.max=item.max;
          const value=el("output",input.value);row.append(value);input.oninput=()=>value.textContent=input.value;
        }else{input.maxLength=2000;input.required=true;input.autocomplete="off"}
        values.push(()=>[item.id,item.type==="toggle"?input.checked:item.type==="range"?input.valueAsNumber:input.value]);
        form.append(row);
      }
      const box=form;
      const more=supplement(box,event.attachments,control);
      async function reply(skip){
        if(box.inert)return;
        const additions=skip?{}:more();
        if(!additions)return;
        box.inert=true;
        const ok=await submit({kind:skip?"skip":"answer",panel:event.panel,
          values:skip?{}:Object.fromEntries(values.map(get=>get())),...additions});
        if(ok){
          box.remove();
          if(!closed&&form===box)feedback.textContent="已提交选择，继续处理…";
        }else box.inert=false;
      }
      form.onsubmit=e=>{e.preventDefault();reply(false)};
      const send=el("button","提交并继续","sc-live-primary");send.type="submit";
      const actions=el("div",null,"sc-insert");actions.append(control("跳过",()=>reply(true)),send);
      form.append(actions);panel.append(form);
      feedback.textContent="等待你的选择";
    }
    function receive(event){
      if(closed)return;
      if(event.step||event.progress){
        const text=event.progress||[event.agent,event.step].filter(Boolean).join(" · ");
        log.append(el("p",text));heading.textContent="工作过程 · "+text.slice(0,44);
      }
      if(event.summary){
        if(!summary){summary=el("p",null,"sc-summary");log.append(summary)}
        summary.append(document.createTextNode(event.summary));
      }
      if(event.reasoning){
        if(!reasoning){
          const toggle=el("details");
          reasoning=el("pre");
          toggle.append(el("summary","模型返回的推理内容"),reasoning);log.append(toggle);
        }
        reasoning.append(document.createTextNode(event.reasoning));
      }
      if(event.form)question(event);
      if(event.team){
        team=el("div",null,"sc-live-team");panel.append(team);
        window.ShirosDelegation.show(team,event,submit);
      }
      if(event.worker&&team)window.ShirosDelegation.update(team,event.worker);
      if(event.continue){
        if(event.stage)renderStages(host,[event.stage],panel);
        else if(event.checkpoint&&answer.textContent){
          const snapshot=el("details");snapshot.append(el("summary","阶段结果"),el("pre",answer.textContent));log.append(snapshot);
        }
        answer.textContent="";summary=reasoning=null;
        form?.remove();form=null;
        log.append(el("p",event.continue));feedback.textContent="继续处理中…";
        for(const uid of event.consumed||[])consumed.add(uid);
        for(const row of [...pending.children])if(consumed.has(row.dataset.id))row.remove();
      }
      if(event.done||event.error)finish();
    }
    signal.addEventListener("abort",finish,{once:true});
    return {submit,receive,finish};
  }

  function usage(c) {
    return [c.model, c.ms != null && (c.ms / 1000).toFixed(1) + " 秒",
      c.input != null && c.output != null && c.input + " / " + c.output + " Token",
      c.cached!=null&&"缓存命中 "+c.cached+" Token",
      c.cost != null && "费用 " + c.cost.toFixed(4)].filter(Boolean).join(" · ");
  }

  async function checkCode({code, lean, project = null, toolchain = "", signal, automatic = false, onRun = () => {}}) {
    let issue = "", passed, audit;
    if (!lean) {
      const response = await post("assistant/python-syntax", {
        code_request: {language: "python", task: "review", code}
      }, signal);
      const result = await response.json();
      if (result.ok === true) passed = "Python 语法检查通过，尚未执行。";
      else if (result.ok === false && result.message && result.line) {
        issue = "第 " + result.line + " 行 · " + result.message;
      } else throw Error(result.message || "语法检查未完成。");
    } else {
      const sources = project ? {...project.sources, [project.active]: code} : {Main: code};
      const hasCommands = Object.values(sources).some(inspectFirst);
      if (hasCommands) {
        if (automatic) return {skipped:true};
        if (!confirm("编译时可能执行源码中的命令。已审阅工程并继续编译？")) return null;
      }
      const leanRun = crypto.randomUUID();
      onRun(leanRun);
      try {
        const response = await post("lean/studio", {
          action: "check", run_id: leanRun, sources, entry: project?.entry || "Main", toolchain
        }, signal);
        const result = await response.json();
        audit = {
          toolchain: result.toolchain, modules: result.modules, axioms: result.axioms,
          audit_status: result.audit_status, audit_missing: result.audit_missing, custom: result.custom_axioms
        };
        const unfinished = result.has_sorry || result.status === "sorry" ||
          Object.values(result.axioms || {}).some(deps => deps.includes("sorryAx"));
        if (unfinished) {
          const names = Object.entries(result.axioms || {}).filter(([,deps]) => deps.includes("sorryAx"));
          issue = ["Lean · 证明未完成，仍含 sorry 或 admit。", ...names.map(([name]) => name)].join("\n");
        } else if (result.status === "verified" &&
            (result.audit_missing?.length || (result.audit_status && result.audit_status !== "complete"))) {
          issue = "Lean · 公理审计不完整，请检查声明依赖。";
        } else if (result.status === "verified") {
          const axioms = result.custom_axioms || [];
          passed = (hasCommands ? "Lean 编译通过，源码中的编译期命令可能已执行。" : "Lean 编译通过，未运行 main。") +
            (axioms.length ? "依赖自定义公理 · " + axioms.join("、") : "");
        } else if (result.status === "failed") {
          const failures = (result.diagnostics || []).filter(x => x.severity !== "information").slice(0,5);
          issue = ["Lean · " + result.status, ...failures.map(x => [x.module, x.line, x.message].filter(Boolean).join(" · "))].join("\n");
        } else {
          const reason = result.diagnostics?.find(x => x.message)?.message;
          throw Error(["Lean 编译未完成", result.status, reason].filter(Boolean).join(" · "));
        }
      } finally {
        onRun(null);
      }
    }
    signal.throwIfAborted();
    return {issue, passed, audit};
  }

  function open({editor, language = "python", instruction = "", title = "", diagnostics = "",
    code = "", busy = () => false, project = null, toolchain = ""} = {}) {
    if (document.querySelector("#shircode[open]")) return;
    const openingOwner = syncOwner();
    const before = editor?.value ?? code;
    const projectStamp = project ? JSON.stringify([project.active, project.entry, project.sources]) : "";
    const editorRef = editor ? new WeakRef(editor) : null;
    const start = editor?.selectionStart || 0, end = editor?.selectionEnd || 0;
    const d = el("dialog");
    d.id = "shircode";
    d.setAttribute("aria-labelledby", "sc-heading");
    d.innerHTML = `
      <header>
        <div class="sc-brand"><span aria-hidden="true">‹/›</span><h2 id="sc-heading">ShirCode</h2></div>
        <span class="sc-caption" id="sc-version"></span>
        <span class="sc-caption" id="sc-filename"></span>
        <button id="sc-stop" hidden>停止</button>
        <button id="sc-close" aria-label="关闭">×</button>
      </header>
      <div class="sc-body">
        <section class="sc-controls">
          <div class="sc-line">
            <label>语言<select id="sc-language"><option value="python">Python</option><option value="lean">Lean 4</option></select></label>
            <label>任务<select id="sc-task"><option value="create">编写新程序</option><option value="explain">解释代码</option><option value="review">审查代码</option><option value="revise">修改与修复</option></select></label>
          </div>
          <label>运行方式<select id="sc-profile"><option value="">ShirCode · 本机</option></select></label>
          <div id="sc-recover" class="sc-strip" hidden>
            <span id="sc-saved"></span>
            <button id="sc-restore">恢复提案</button><button id="sc-discard">清除</button>
          </div>
          <div id="sc-basis" class="sc-strip" hidden>
            <span id="sc-origin"></span><button id="sc-original">改用原稿</button>
          </div>
          <label>要求<textarea id="sc-request" rows="4" maxlength="12000" placeholder="想实现什么，或需要检查哪里？"></textarea></label>
          <label class="sc-check" id="sc-sel-label"><input type="checkbox" id="sc-sel">只处理选区</label>
          <label class="sc-check" id="sc-diag-label"><input type="checkbox" id="sc-diag">附上最近的诊断</label>
          <details id="sc-input"><summary>查看输入</summary><pre></pre></details>
          <button id="sc-local" hidden></button>
          <div id="sc-workflow">
            <label class="sc-check"><input type="checkbox" id="sc-verify"><span id="sc-verify-label"></span></label>
            <label class="sc-check" id="sc-retry-label" hidden><input type="checkbox" id="sc-retry">失败后附上诊断，自动修复一次</label>
            <span class="sc-caption" id="sc-scope" hidden></span>
          </div>
          <p class="sc-caption" id="sc-boundary"></p>
          <div class="sc-actions"><button id="sc-api">模型设置</button>
            <button id="sc-go" class="sc-primary" title="Ctrl + Enter" aria-keyshortcuts="Control+Enter Meta+Enter" disabled>开始</button>
          </div>
        </section>
        <section class="sc-review">
          <div class="sc-head"><strong id="sc-preview">预览</strong><span id="sc-use" class="sc-caption"></span></div>
          <details id="sc-trace" hidden><summary></summary><ol></ol></details>
          <div id="sc-history" hidden>
            <label>查看<select id="sc-revision"></select></label>
            <label>对比<select id="sc-base"></select></label>
          </div>
          <button id="sc-return" hidden>返回提案</button>
          <details id="sc-details" hidden><summary></summary><div></div></details>
          <div id="sc-output"></div>
          <div id="sc-note" role="status"></div>
          <footer hidden>
            <button id="sc-continue">接着修改</button>
            <button id="sc-check">本机检查</button><button id="sc-fix" hidden>根据诊断修复</button>
            <button id="sc-apply" class="sc-primary"></button>
          </footer>
        </section>
      </div>`;
    document.body.append(d);

    const $ = id => d.querySelector("#sc-" + id);
    const task = $("task"), lang = $("language"), profile = $("profile"), req = $("request");
    const note = $("note"), out = $("output"), apply = $("apply"), foot = d.querySelector("footer");
    const selection = $("sel"), diag = $("diag"), verify = $("verify"), retry = $("retry");
    const revision = $("revision"), baseline = $("base"), trace = $("trace");
    const history = [];
    let state, controller, active, leanRun, codeRun, ready = false, sequence = 0, loadError = "";
    let basis = null, submitted = false, scopeKey;
    const details = $("details");
    $("filename").textContent = title || "新草稿";
    lang.value = language;
    lang.disabled = !!editor || !!code;
    task.value = before.trim() ? (diagnostics ? "revise" : "explain") : "create";
    req.value = instruction.slice(0,12000);
    selection.checked = start !== end;
    $("sel-label").hidden = !selection.checked;
    $("diag-label").hidden = !diagnostics;
    const attached = () => selection.checked ? before.slice(start,end) : before;
    const diagnostic = () => !basis && diag.checked ? diagnostics.slice(0,16000) : "";
    const remote = () => !!profile.value && !local(state.settings.profiles[profile.value]);
    const editing = () => ["create", "revise"].includes(task.value);

    function hint(msg = "", bad = false) {
      note.textContent = msg;
      note.classList.toggle("sc-error", bad);
      if (bad && innerWidth <= 760) note.scrollIntoView({block: "nearest"});
    }

    function record(msg) {
      if (!msg) return;
      const list = trace.querySelector("ol");
      trace.hidden = false;
      if (list.childElementCount >= 60) list.firstChild.remove();
      list.append(el("li", msg));
      trace.querySelector("summary").textContent = "执行记录 · " + msg.split("\n")[0];
      list.scrollTop = list.scrollHeight;
    }

    function snapshotKey() {
      return {
        lang: lang.value, selected: selection.checked,
        from: selection.checked ? start : 0, to: selection.checked ? end : 0,
        before, projectStamp, toolchain, title, editorRef
      };
    }

    function sameSnapshot(k) {
      return k.lang === scopeKey.lang && k.selected === scopeKey.selected &&
        k.from === scopeKey.from && k.to === scopeKey.to && k.before === before &&
        k.projectStamp === projectStamp && k.toolchain === toolchain && k.title === title &&
        (editor ? k.editorRef?.deref() === editor : !k.editorRef);
    }

    function remember() {
      if (!history.length || submitted || syncOwner() !== openingOwner) return;
      const last = active && !active.original ? active : history.at(-1);
      shelf = shelf.filter(x => !sameSnapshot(x.key) && (!x.key.editorRef || x.key.editorRef.deref()));
      shelf.unshift({key: scopeKey, items: history.slice(), last: last.id, draft: req.value});
      shelf.length = Math.min(shelf.length, 4);
    }

    function recovery() {
      const saved = syncOwner() === openingOwner && shelf.find(x => sameSnapshot(x.key));
      $("recover").hidden = !saved || history.length > 0;
      if (!saved) return;
      $("saved").textContent = "本页暂存 " + saved.items.length + " 份提案 · 刷新后清除";
      $("discard").onclick = () => {
        shelf = shelf.filter(x => x !== saved);
        $("recover").hidden = true;
      };
      $("restore").onclick = () => {
        if (controller || syncOwner() !== openingOwner || !shelf.includes(saved) || !sameSnapshot(saved.key)) return;
        history.push(...saved.items);
        sequence = Math.max(sequence, Number(history.at(-1).id));
        if (!req.value) req.value = saved.draft;
        $("recover").hidden = true;
        task.value = before.trim() ? "revise" : "create";
        show(history.find(x => x.id === saved.last));
        record("已恢复本页暂存的提案，未发送资料");
        updateInput();
      };
    }

    function updateInput() {
      const source = basis?.code ?? attached();
      if (state) fillModels(profile, state, !!(source || diagnostic()));
      const origin = basis ? "提案 " + basis.id : selection.checked ? "选区" : "当前源码";
      $("basis").hidden = !basis;
      $("origin").textContent = "下次基于 " + origin;
      $("diag-label").hidden = !!basis || !diagnostics;
      $("input").hidden = !source && !diagnostic();
      $("input").querySelector("summary").textContent = origin +
        " · " + source.length.toLocaleString() + " 字符" + (diagnostic() ? " · 含诊断" : "");
      $("input").querySelector("pre").textContent = source + (diagnostic() ? "\n\n诊断\n" + diagnostic() : "");
      $("local").hidden = !before.trim() || !!basis || !!active?.original;
      $("local").textContent = lang.value === "lean" ? "在本机编译原稿" : "检查原稿语法";
      $("go").textContent = basis && editing() ? "继续修改" : "开始";
      for (const o of task.options) o.disabled = o.value === "create" ? !!basis || !!before.trim() : !basis && !before.trim();
      workflow();
      lock(!!controller);
    }

    function useBasis(item) {
      basis = item;
      diag.checked = false;
      task.value = basis || before.trim() ? "revise" : "create";
      updateInput();
      req.focus();
      req.select();
    }

    function workflow() {
      $("workflow").hidden = !editing();
      $("verify-label").textContent = lang.value === "lean" ? "生成后在本机编译" : "生成后在本机检查语法";
      $("retry-label").hidden = !verify.checked || remote();
      if ($("retry-label").hidden || !editing()) retry.checked = false;
      $("scope").hidden = !verify.checked;
      $("scope").textContent = (project ? "检查完整工程，" : "检查完整源码，") +
        (lang.value === "lean" ? "不运行 main。" : "不执行程序。") +
        (remote() ? "外接模型须手动确认修复。" : "");
      const issue = state && modelIssue(state, profile.value, !!((basis?.code ?? attached()) || diagnostic()));
      $("boundary").textContent = issue ? issue + " · 请检查模型设置" :
        remote() ? "外接服务 · " + destination(state, profile.value) : "在本机处理。只读取所列输入。";
    }

    function lock(on) {
      for (const n of [task, profile, selection, diag, req, verify, retry, revision, baseline, $("api"), $("check"), apply]) {
        n.disabled = on;
      }
      for (const id of ["local", "restore", "discard", "return", "continue", "original"]) $(id).disabled = on;
      $("fix").disabled = on || !ready;
      lang.disabled = on || !!editor || !!code;
      $("go").hidden = on;
      $("go").disabled = !ready || profile.selectedOptions[0]?.disabled ||
        (!(basis?.code ?? attached()).trim() && task.value !== "create");
      $("stop").hidden = !on;
    }

    function reset() {
      remember();
      scopeKey = snapshotKey();
      active = basis = null;
      history.length = 0;
      details.hidden = $("return").hidden = true;
      details.open = false;
      diag.checked = false;
      task.value = before.trim() ? (diagnostics ? "revise" : "explain") : "create";
      $("history").hidden = foot.hidden = trace.hidden = true;
      trace.querySelector("ol").replaceChildren();
      $("preview").textContent = "预览";
      $("use").textContent = "";
      out.replaceChildren(el("p", before ? "修改时逐行对比原文，确认后再应用到编辑器。" :
        "描述一段程序或一条定义，生成后可以在工作台继续编辑。", "sc-empty"));
      hint(loadError, !!loadError);
      recovery();
      updateInput();
    }

    async function load() {
      ready = false;
      $("go").disabled = $("fix").disabled = true;
      const next = await (await post("assistant/state", {})).json();
      if (!next.shircode_available) throw Error(errors.shircode_missing);
      if (!d.open || syncOwner() !== openingOwner) return;
      state = next;
      $("version").textContent = state.shircode_version || "";
      ready = true;
      loadError = "";
      updateInput();
      if (!active && !out.querySelector(".sc-answer")) hint();
    }

    function loadFailed(error) {
      loadError = error.message;
      hint(loadError, true);
    }

    function provenance(item) {
      const body = details.querySelector("div");
      body.replaceChildren();
      const sections = [];
      function add(title, text) {
        if (!text) return;
        sections.push(title);
        body.append(el("strong", title), el("pre", text));
      }
      const audit = item.audit;
      if (audit) {
        const labels = [audit.toolchain, audit.modules?.length && audit.modules.length + " 个模块"].filter(Boolean);
        const lines = Object.entries(audit.axioms || {}).map(([name, deps]) =>
          name + " → " + (deps.length ? deps.join("、") : "不依赖公理"));
        for (const missing of audit.audit_missing || []) lines.push(missing + " → 未取得依赖");
        if (!lines.length) lines.push(audit.audit_status === "complete" ? "没有可列出的定理依赖。" : "未取得完整公理审计。");
        add("公理审计", [...lines, labels.join(" · ")].filter(Boolean).join("\n"));
      }
      add("推理摘要", item.summary);
      add("交互记录", item.interactions?.join("\n"));
      add("本轮要求", item.instruction);
      if (sections.length === 1) body.querySelector("strong").remove();
      details.hidden = !sections.length;
      details.querySelector("summary").textContent = sections.join(" · ");
    }

    function show(item, base = "") {
      active = item;
      const previous = history.find(x => x.id === base && x !== item);
      const parent = item.parent ? " · 基于提案 " + item.parent : "";
      $("preview").textContent = item.original ? "原稿检查" : "提案 " + item.id + parent;
      $("return").hidden = !item.original || !history.length;
      $("return").textContent = "返回提案";
      provenance(item);
      $("use").textContent = item.usage;
      revision.replaceChildren();
      baseline.replaceChildren(new Option("原文", ""));
      for (const x of history) {
        const label = "提案 " + x.id + " · " + x.status;
        revision.add(new Option(label, x.id));
        if (x !== item) baseline.add(new Option("提案 " + x.id, x.id));
      }
      revision.value = item.id;
      baseline.value = previous?.id || "";
      $("history").hidden = item.original || history.length < 2;
      if (item.original) out.replaceChildren(el("pre", before, "sc-source"));
      else out.replaceChildren(window.ShirosCodeDiff.render(previous?.code ?? attached(), item.code));
      renderStages(out,item.stages,out.firstChild);
      out.scrollTop = 0;
      $("check").textContent = lang.value === "lean" ? "本机编译" : "检查语法";
      apply.textContent = editor ? (selection.checked ? "替换选区" : "应用到编辑器") :
        "打开为 " + lang.selectedOptions[0].textContent + " 草稿";
      $("fix").hidden = !item.issue;
      foot.hidden = false;
      apply.hidden = item.original || item.code === attached();
      $("continue").hidden = !!item.original || basis === item;
      updateInput();
      showStatus(item);
    }

    function showStatus(item) {
      const prior = !item.original && req.value !== item.instruction ? "要求已更改，当前仍显示先前的提案。\n" : "";
      hint(prior + item.note, !!item.issue);
    }

    async function generate(failed, signal) {
      const input = failed || basis;
      const spec = {
        language: lang.value, task: failed ? "revise" : task.value, instruction: req.value,
        code: input?.code ?? attached(), diagnostics: failed ? failed.issue : diagnostic(),
        selection: selection.checked, send_external: remote()
      };
      const issue = modelIssue(state, profile.value, !!(spec.code || spec.diagnostics));
      if (issue) throw Error(issue + " · 请检查模型设置");
      if (spec.send_external) {
        const content = ["当前要求", spec.code && (input && !input.original ? "提案 " + input.id : spec.selection ? "所选代码" : "源码"),
          spec.diagnostics && "诊断信息"].filter(Boolean).join("、");
        const extra = spec.diagnostics && (selection.checked || project) ?
          "诊断可能包含选区或当前模块以外的内容。" : "";
        if (!confirm("将" + content + "发送至 " + destination(state, profile.value) +
            "，可能产生费用。" + extra + "继续？")) return;
      }
      signal.throwIfAborted();
      if (syncOwner() !== openingOwner) throw Error("工作台身份已变化，请重新打开。");
      foot.hidden = $("history").hidden = details.hidden = $("return").hidden = true;
      const answer = el("div", null, "sc-answer");
      out.replaceChildren(answer);
      $("preview").textContent = "ShirCode";
      $("use").textContent = "";
      const sourceName = input && !input.original ? "提案 " + input.id : "原稿";
      record(failed ? "根据" + sourceName + "的诊断修复" : "开始 · " + task.selectedOptions[0].textContent +
        (basis ? " · 基于" + sourceName : ""));
      hint("正在调用 ShirCode…");
      const id=codeRun=crypto.randomUUID();
      const response = await post("assistant/shircode", {
        run_id:id,code_request: spec, profile: profile.value, settings_revision: state.settings_revision
      }, signal);
      const live=livePanel(out,answer,id,signal,spec.send_external,true);
      let receipt;
      try{for await (const event of events(response, signal)) {
        live.receive(event);
        signal.throwIfAborted();
        if (receipt) throw Error("生成回执重复或不完整，未修改源码。");
        if (event.error) throw Error(errors[event.detail] || errors[event.error] || "调用未完成 · " + (event.detail || event.error));
        if (event.step) record([event.agent, event.step].filter(Boolean).join(" · "));
        if (event.progress) record(event.progress);
        if (event.form || event.team) {
          hint("等待你的选择");
          out.querySelector(".sc-live-form,.sc-live-team:last-child")?.scrollIntoView({block:"nearest"});
        }
        if (event.continue) hint("继续处理中…");
        if (event.delta) {
          answer.append(document.createTextNode(event.delta));
          hint("正在生成…");
          out.scrollTop = out.scrollHeight;
        }
        if (event.done) receipt = event;
      }}finally{live.finish();codeRun=null}
      signal.throwIfAborted();
      if (!receipt) throw Error("生成中断，未修改源码。");
      if (!d.open || syncOwner() !== openingOwner) throw Error("工作台身份已变化，请重新打开。");
      const calls = receipt.calls || [];
      const summary = calls.map(c => typeof c.reasoning_summary === "string" ? c.reasoning_summary.trim() : "")
        .filter(Boolean).join("\n\n");
      for (const call of calls) record(usage(call));
      for (const warning of receipt.warnings || []) record("提示 · " + warning);
      $("use").textContent = usage(calls.at(-1) || {});
      if (innerWidth <= 760) d.querySelector(".sc-review").scrollIntoView({block: "start"});
      // A diagnostic repair always asks for a revision, even in the explanation view.
      const expectsCode = spec.task === "revise" || spec.task === "create";
      if (!expectsCode || typeof receipt.code !== "string" || !receipt.code.trim()) {
        if (expectsCode && active) throw Error("未得到完整且唯一的可用代码块，已保留当前版本。");
        window.ShirosSources?.renderText(answer, answer.textContent);
        provenance({summary, interactions:receipt.interactions, instruction: spec.instruction});
        $("return").hidden = !active && !history.length;
        $("return").textContent = active?.original ? "返回原稿检查" : "返回提案";
        out.scrollTop = 0;
        if (expectsCode) {
          record("未生成可用提案");
          hint("未得到完整且唯一的可用代码块，已保留原文。", true);
        } else {
          record("已完成");
          hint();
        }
        return;
      }
      if (input && receipt.code === input.code) {
        show(input);
        record(sourceName + "未变化");
        if (failed) hint("修复后代码未变化，仍未通过检查。\n" + failed.issue, true);
        else hint("这次生成没有改变" + sourceName + "，已保留原检查结果。");
        return;
      }
      if (receipt.code === attached() && active && !active.original) {
        show(active);
        hint("本轮返回了原稿，已保留先前的提案。");
        return;
      }
      const item = {
        id: String(++sequence), code: receipt.code, instruction: spec.instruction, usage: $("use").textContent,
        summary, interactions:receipt.interactions, stages:receipt.stages,
        parent: input && !input.original ? input.id : "",
        status: "未检查", issue: "", note: receipt.code === attached() ?
          "代码与原文相同，无需应用。" : "尚未检查。应用只会更新编辑器，不会自动运行或保存。"
      };
      history.push(item);
      if (history.length > 8) history.shift();
      $("recover").hidden = true;
      record("收到提案 " + item.id);
      if (basis || failed) {
        basis = item;
        task.value = "revise";
        diag.checked = false;
      }
      show(item, item.parent);
      return item;
    }

    async function checkDraft(item, signal, automatic = false) {
      const code = selection.checked ? before.slice(0,start) + item.code + before.slice(end) : item.code;
      const base = baseline.value;
      const lean = lang.value === "lean";
      const step = (item.original ? "原稿" : "提案 " + item.id) + (lean ? " · 本机编译" : " · 本机语法检查");
      record(step);
      hint("正在本机检查提案…");
      const checked = await checkCode({code, lean, project, toolchain, signal, automatic,
        onRun: id => { leanRun = id; }});
      if (!checked || checked.skipped) {
        if (checked?.skipped) {
          item.note = "工程含求值、初始化或元编程命令。请审阅代码后手动编译。";
          record("提案 " + item.id + " · 等待审阅");
        }
        show(item, base);
        return;
      }
      const {issue, passed, audit} = checked;
      item.audit = audit;
      item.issue = issue.slice(0,2400);
      item.status = issue ? "未通过" : audit?.custom?.length ? "通过 · 依赖自定义公理" : "通过";
      item.note = item.issue || passed;
      record(step + " · " + item.status);
      show(item, base);
    }

    // One cancellation scope spans generation, optional check, one repair and recheck.
    // A failed, cancelled or unchanged repair never triggers another attempt.
    async function run(action = "generate") {
      if (controller) return;
      if (syncOwner() !== openingOwner) return hint("工作台身份已变化，请重新打开。", true);
      const localCheck = action === "check" || action === "original";
      if ((!localCheck && !ready) || (!active && !["generate", "original"].includes(action))) return;
      if (action === "repair" && !active.issue) return;
      if (action === "generate" && task.value === "create" && !req.value.trim()) {
        hint("请填写要实现的功能。", true);
        req.focus();
        return;
      }
      controller = new AbortController();
      const {signal} = controller;
      lock(true);
      try {
        if (action === "original") {
          const sourceCheck = {original: true, returnId: active?.id,
            code: attached(), issue: "", usage: "", note: "未检查"};
          return await checkDraft(sourceCheck, signal);
        }
        if (action === "check") return await checkDraft(active, signal);
        const item = await generate(action === "repair" ? active : null, signal);
        signal.throwIfAborted();
        if (!item || !verify.checked || item.code === attached()) return;
        await checkDraft(item, signal, true);
        signal.throwIfAborted();
        if (action !== "generate" || !item.issue || !retry.checked || remote()) return;
        const fixed = await generate(item, signal);
        signal.throwIfAborted();
        if (fixed && fixed.code !== attached()) await checkDraft(fixed, signal, true);
      } catch (e) {
        const msg = signal.aborted ? "已停止，未修改源码。" : e.message;
        if (active && d.open) show(active, baseline.value);
        record(msg);
        hint([msg, active?.issue].filter(Boolean).join("\n"), true);
      } finally {
        codeRun=null;
        controller = null;
        lock(false);
      }
    }

    function stop() {
      if (!controller || controller.signal.aborted) return;
      if (codeRun) post("assistant/stop", {run_id: codeRun}).catch(() => {});
      controller.abort();
      if (leanRun) post("lean/studio-stop", {run_id: leanRun}).catch(() => {});
    }

    async function commit() {
      if (!active || controller || foot.hidden || apply.hidden || apply.disabled || syncOwner() !== openingOwner) return;
      const proposed = active.code;
      if (editor) {
        if (!editor.isConnected || editor.value !== before || busy()) {
          hint("源码或编辑状态已经变化，请重新打开 ShirCode 后比较。", true);
          return;
        }
        const from = selection.checked ? start : 0, to = selection.checked ? end : before.length;
        submitted = true;
        d.close();
        editor.focus();
        editor.setSelectionRange(from,to);
        document.execCommand?.("insertText", false, proposed);
        const expected = before.slice(0,from) + proposed + before.slice(to);
        if (editor.value !== expected) editor.value = expected;
        editor.dispatchEvent(new Event("input", {bubbles: true}));
        editor.setSelectionRange(from,from + proposed.length);
        return;
      }
      apply.disabled = true;
      try {
        await window.ShirosWorkspaceAssets.load("kb");
        if (!d.open || active?.code !== proposed || controller || syncOwner() !== openingOwner) return;
        const lean = lang.value === "lean";
        const ok = window.ShirosKB[lean ? "openLeanFile" : "openPythonFile"]({
          filename: lean ? "Main.lean" : "draft.py", draft: true
        }, proposed);
        if (ok !== false) { submitted = true; d.close(); }
      } catch {
        hint("工作台打开失败，草稿仍保留在这里。", true);
      } finally {
        apply.disabled = false;
      }
    }

    for (const control of [lang, selection]) control.onchange = reset;
    for (const control of [task, profile, diag]) control.onchange = updateInput;
    $("local").onclick = () => run("original");
    $("return").onclick = () => {
      const target = foot.hidden ? active : history.find(x => x.id === active?.returnId);
      if (target || history.length) show(target || history.at(-1));
    };
    $("continue").onclick = () => {
      if (!active || active.original) return;
      useBasis(active);
      show(active, baseline.value);
    };
    $("original").onclick = () => {
      useBasis(null);
      if (active) show(active, baseline.value);
    };
    verify.onchange = workflow;
    revision.onchange = () => {
      const selected = history.find(item => item.id === revision.value);
      // When following revisions, keep the next edit aligned with the visible code.
      if (basis) basis = selected;
      show(selected);
    };
    baseline.onchange = () => show(active, baseline.value);
    req.oninput = () => {
      if (active && !foot.hidden) showStatus(active);
    };
    req.onkeydown = e => {
      if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229 && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (!e.repeat && !$("go").disabled && !$("go").hidden) run();
      }
    };
    $("close").onclick = () => d.close();
    $("stop").onclick = stop;
    $("go").onclick = () => run();
    apply.onclick = commit;
    $("check").onclick = () => run("check");
    $("fix").onclick = () => run("repair");
    $("api").onclick = () => {
      window.ShirosAPISettings.open();
      const settings = document.querySelector(".desktop-settings-dialog");
      settings?.addEventListener("close", () => {
        if (d.isConnected) load().catch(loadFailed);
      }, {once: true});
    };
    d.onclose = () => {
      stop();
      if (submitted) shelf = shelf.filter(x => !sameSnapshot(x.key));
      else remember();
      d.remove();
    };
    reset();
    d.showModal();
    req.focus();
    load().catch(loadFailed);
  }
  window.ShirCode = {open, livePanel, renderStages, local, supportsText, events, checkCode, fillModels, modelIssue, destination};
})();
