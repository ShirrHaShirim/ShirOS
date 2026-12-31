/* The composer has a single anchored picker. Only the rich-answer preference persists. */
(() => {
  "use strict";
  const families={codex:"Codex",antigravity:"Antigravity",deepseek:"DeepSeek Harness",opencode:"OpenCode"};
  const accounts=window.ShirosAccounts;
  const richKey = "shiros-interactive-answers";
  const titles = { agents: "Harness", chat: "对话模型", code: "ShirCode 模型" };
  function node(tag, text, cls) {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function button(text, fn, cls) {
    const b = node("button", text, cls);
    b.type = "button";
    b.onclick = fn;
    return b;
  }
  function row(...items) {
    const wrap = node("div", null, "hm-row");
    wrap.append(...items);
    return wrap;
  }
  function field(label, select) {
    const wrap = node("label", null, "hm-field");
    if(!select.classList.contains("model-effort"))select.setAttribute("aria-label", label);
    wrap.append(node("span", label), select);
    return wrap;
  }
  function duration(mins) {
    if (!mins) return "";
    if (mins % 1440 === 0) return mins / 1440 + " 天";
    if (mins % 60 === 0) return mins / 60 + " 小时";
    return mins + " 分钟";
  }
  function drawQuota(host, profile, result, showAll) {
    host.replaceChildren();
    if (profile === "opencode") {
      host.append(node("small", "本机运行，不使用云端额度"));
      return;
    }
    if (!result || result.loading || result.error) {
      host.append(node("small", !result ? "尚未查询" : result.error || "正在查询…"));
      return;
    }
    const items = result.quota || [];
    for (const q of showAll ? items.slice(0, 2) : items) {
      if (q.balance != null) {
        host.append(row(node("span", q.available === false ? "余额 · 不可用" : "余额"),
          node("b", [q.currency, q.balance].filter(x => x != null).join(" "))));
      } else if (Number.isFinite(q.remaining)) {
        const label = [q.group, duration(q.minutes) || q.name].filter(Boolean).join(" · ") || "额度";
        const bar = node("meter");
        bar.max = 100;
        bar.value = q.remaining;
        bar.setAttribute("aria-label", label + "剩余百分比");
        host.append(row(node("span", label), node("b", "剩余 " + q.remaining + "%")), bar);
        const date = new Date(q.resetDate || q.resets * 1000);
        if ((q.resetDate || q.resets) && !isNaN(date)) {
          const options = {month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit"};
          host.append(node("small", date.toLocaleString(undefined, options) + " 重置"));
        }
      }
    }
    if (!host.childElementCount) host.append(node("small", "当前模型未返回额度"));
    if (showAll && items.length > 2) host.append(button("查看全部 " + items.length + " 项额度", showAll));
  }

  function create({anchor, code, chat, codeChat, getChat, onSelect, onRich, onChat, onCode, getEffort, request}) {
    const unified=!chat&&!code;
    const triggers = { agents: anchor, code:code||anchor, chat:chat||anchor };
    for (const trigger of new Set(Object.values(triggers))) {
      trigger.setAttribute("aria-haspopup", "dialog");
      trigger.setAttribute("aria-expanded", "false");
    }
    // Cache discovery only. Authority, working directories and shared turns stay with the conversation.
    const records=new Map(), inflight=new Map(), quotas=new Map();
    let active, rich = false;
    function remember(id,data){
      if(!data?.identity||!Array.isArray(data.models)||!data.models.length)return;
      const previous=records.get(id);
      const older=previous?.identity===data.identity?previous:null;
      records.set(id,{models:data.models,identity:data.identity,capabilities:data.capabilities,
        quota:data.quota??older?.quota,quotaAt:data.quota?.length?Date.now():older?.quotaAt,at:Date.now()});
    }
    document.addEventListener("shiros:native-index",e=>{
      const {profile,data}=e.detail;
      if(!data||records.get(profile)?.identity!==data.identity)records.delete(profile);
      if(!inflight.has(profile)&&!active)remember(profile,data);
    });
    function invalidate(id){records.delete(id);quotas.delete(id)}
    document.addEventListener("shiros:account-login",e=>invalidate(e.detail));
    try { rich = localStorage.getItem(richKey) === "1"; } catch {}
    function richControl() {
      const wrap = node("label", null, "hm-rich");
      const input = node("input");
      input.type = "checkbox";
      input.setAttribute("role", "switch");
      input.checked = rich;
      input.onchange = () => {
        rich = input.checked;
        try { localStorage.setItem(richKey, rich ? "1" : "0"); } catch {}
        onRich(rich);
      };
      wrap.append(node("span", "交互式智能图文"), input);
      return wrap;
    }
    function close(restore = false) {
      if (!active) return;
      const {trigger, menu, controller} = active;
      active = null;
      controller.abort();
      trigger.setAttribute("aria-expanded", "false");
      trigger.removeAttribute("aria-controls");
      menu.remove();
      if (restore === true) trigger.focus({preventScroll:true});
    }

    function models({kind, body, signal}, cfg) {
      const coding = kind === "code";
      const list = node("div", null, "hm-models");
      const source = coding ? document.getElementById("ai-code-model") : getChat();
      const choices = () => coding ? codeChat.models() : Array.from(source.options, o => ({
        value:o.value, label:o.label, selected:o.selected, title:o.title,
        disabled:source.disabled || o.matches(":disabled")
      }));
      function render() {
        const items = choices();
        list.replaceChildren();
        for (const o of items) {
          const b = button("", () => {
            if (signal.aborted || !choices().some(x => x.value === o.value && !x.disabled)) return;
            close(true);
            (coding ? onCode : onChat)(o.value);
          }, "hm-model");
          b.setAttribute("aria-pressed", String(o.selected&&(!cfg||coding)));
          b.disabled = !!o.disabled;
          const label = node("span", o.label);
          if (o.title && o.title !== o.label) label.append(node("small", o.title));
          b.append(label);
          list.append(b);
          if(o.selected&&(!cfg||coding)&&!o.disabled){
            const entry=getEffort?.(o.value);
            if(entry?.levels.length){
              const setting=window.ShirosInputs.slider("推理强度","跟随模型");
              setting.configure(entry.levels,entry.value,entry.brand);
              setting.oninput=()=>entry.set(setting.value);
              const wrap=field("推理强度",setting);
              wrap.classList.add("hm-api-effort");list.append(wrap);
            }
          }
        }
        if (!items.length) list.append(node("small", "暂无模型"));
      }
      list.onkeydown = event => {
        const buttons = [...list.querySelectorAll("button:enabled")];
        const i = buttons.indexOf(event.target);
        if (i < 0) return;
        const moves = {ArrowDown:(i + 1) % buttons.length, ArrowUp:(i || buttons.length) - 1,
          Home:0, End:buttons.length - 1};
        if (!Object.hasOwn(moves, event.key)) return;
        event.preventDefault();
        buttons[moves[event.key]].focus();
      };
      if(unified)body.append(node("small","本机与 API","hm-section"));
      body.append(list);
      if(unified&&!coding){
        const harnesses=node("div",null,"hm-models hm-harnesses");
        const providers=["codex","opencode","antigravity","deepseek"];
        for(const key of providers){
          const selected=accounts.family(cfg?.profile)===key;
          const profile=selected?cfg.profile:accounts.selected(key);
          const label={codex:"Codex",opencode:"OpenCode",antigravity:"Antigravity",deepseek:"DeepSeek Harness"}[key];
          const b=button("",()=>{close();open("agents",selected?cfg:{profile})},"hm-model hm-client");
          b.dataset.profile=key;
          b.setAttribute("aria-pressed",String(selected));
          const title=node("span",label);
          const note=selected?window.ShirosInputs.modelName(cfg.model):({opencode:"原生账号与本机模型",codex:"OpenAI",antigravity:"Google",deepseek:"DeepSeek API"})[key];
          title.append(node("small",note));b.append(title);
          harnesses.append(b);
        }
        body.append(node("small","Harness","hm-section"),harnesses);
      }
      if(!coding)body.append(richControl());
      if(unified)body.append(button("配置 API 与模型",()=>{close();window.ShirosAPISettings.open()},"hm-config"));
      render();
      if (source) {
        const observer = new MutationObserver(render);
        observer.observe(source, {childList:true, subtree:true, attributes:true,
          attributeFilter:["disabled", "label", "selected", "title", "value"]});
        signal.addEventListener("abort", () => observer.disconnect());
      }
      return body.querySelector('button[aria-pressed=true]:enabled') || list.querySelector("button:enabled");
    }

    function agents({menu, head, body, signal}, cfg) {
      const provider = node("select"), model = node("select"), share = node("select");
      const profile={value:cfg?.profile||accounts.selected("codex")};
      const profiles=Object.fromEntries(accounts.all().map(e=>[e.id,accounts.title(e.id)]));
      for(const [id,label] of Object.entries(families))provider.add(new Option(label,id));
      provider.value=accounts.family(profile.value);
      const accountRow=node("div",null,"hm-field hm-account"),slot=node("div",null,"hm-account-slot");
      accountRow.append(node("span","账号"),slot);
      if(unified){
        const confirmed=cfg?.identity?cfg:null;
        head.prepend(button("‹ 返回",()=>{close();open("chat",previousChoice)},"hm-back"));
        if(!confirmed)cfg=null;
      }
      for (const count of [0, 2, 5, 10]) {
        share.add(new Option(count ? "附带最近 " + count + " 轮中的其他问答" : "沿用原生会话，不另附历史", String(count)));
      }
      share.add(new Option("自定最近轮数", "custom"));
      share.add(new Option("本对话全部其他问答", "-1"));
      const count=node("input"), mode=node("select"), folder=node("input");
      const effort=window.ShirosInputs.slider(),effortRow=field("思考等级",effort),effortHint=node("small",null,"hm-note");
      const inputs=window.ShirosInputs;
      const capabilities=()=>current()?.capabilities?.[model.value];
      const orch=inputs.orchestrator(()=>{updateQuota(profile.value);describe()});
      function setEffort(saved,roles){
        orch.configure(current()?.capabilities,model.value,roles);
        inputs.efforts(effort,capabilities(),saved,provider.value,model.value);
        effortRow.hidden=effort.hidden;
        effortHint.textContent=inputs.hint(effort.value);
        effortHint.hidden=!effortHint.textContent;
      }
      effort.oninput=()=>{effortHint.textContent=inputs.hint(effort.value);effortHint.hidden=!effortHint.textContent};
      count.type="number";count.min="1";count.max="2147483647";count.required=true;
      mode.add(new Option("只读对话","chat"));
      mode.add(new Option("原生工作模式","work"));
      mode.add(new Option("Skydive 桌面操作","skydive"));
      folder.placeholder="新会话目录，留空使用专用目录";
      const countRow=field("最近轮数",count),modeRow=field("工作模式",mode),folderRow=field("工作目录",folder);
      const workNote=node("small",null,"hm-note");
      const scopeOptions=()=>({
        ...(effort.value?{effort:effort.value}:{}),
        ...(orch.value?{orchestrator:{...orch.value}}:{}),
        ...(capabilities()?.images?{acceptsImages:true}:{}),
        share_count:share.value==="custom"?Number(count.value):Number(share.value),
        ...(mode.value!=="chat"&&profile.value.startsWith("codex")?{
          work_mode:true,workspace:folder.value.trim(),...(mode.value==="skydive"?{skydive:true}:{})
        }:{})
      });
      const settings = node("div", null, "hm-settings");
      const quota = node("div", null, "hm-quota"), overview = node("div", null, "hm-overview");
      const note = node("small", null, "hm-note"), notice = node("small", null, "hm-notice");
      notice.setAttribute("role", "status");
      const details = node("details"), summary = node("summary"), checklist = node("div", null, "hm-checks");
      details.className="hm-delegation";
      const selectionLabel=node("span",null,"hm-delegates");
      summary.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="5" rx="1.3"/><path d="M12 8v4m-7 4v-4h14v4"/><rect x="2" y="16" width="6" height="5" rx="1.3"/><rect x="16" y="16" width="6" height="5" rx="1.3"/></svg>';
      summary.append(node("span","子智能体"),selectionLabel);
      details.append(summary, node("small", "允许将子任务和相关内容发给勾选的服务，可能计费。"), checklist);
      const cards = new Map();
      const current = () => records.get(profile.value);
      const checked = () => [...checklist.querySelectorAll("input:checked")].map(el => el.value);
      const apply = button("", async () => {
        const data = current();
        if (signal.aborted || apply.disabled || !data?.identity || !data.models.includes(model.value)) return;
        const selection = {profile:profile.value, model:model.value, identity:data.identity,
          delegates:checked(), ...scopeOptions()};
        const targets=selection.delegates.filter(id=>accounts.family(id)!==id||
          [selection.profile,...selection.delegates].filter(s=>accounts.family(s)===accounts.family(id)).length>1);
        if(targets.length){
          settings.inert=true;apply.disabled=true;
          notice.textContent="正在核对委派账号…";
          try{
            const pins=await Promise.all(targets.map(async id=>{
              const target=await request("native/options",{profile:id,quota:false});
              if(!target?.identity)throw Error();
              return [id,target.identity];
            }));
            if(signal.aborted||current()?.identity!==data.identity||profile.value!==selection.profile)return;
            selection.delegate_identities=Object.fromEntries(pins);
          }catch{
            notice.textContent="请先登录所选委派账号，再重试。";
            return;
          }finally{settings.inert=false;describe()}
        }
        close(true);
        onSelect(selection);
      }, "hm-apply");
      const history = button("原生历史", () => {
        close(true);
        window.ShirosAgents.open(profile.value);
      });
      const footer = row(history, apply);
      footer.classList.add("hm-footer");
      const refresh = button("刷新", () => load(profile.value));
      const quotaBox = node("div", null, "hm-card");
      quotaBox.append(row(node("strong", "余额与额度"), refresh), quota);
      const toggle = button("额度总览", () => {
        settings.hidden = footer.hidden = !settings.hidden;
        overview.hidden = !settings.hidden;
        toggle.textContent = settings.hidden ? "返回配置" : "额度总览";
        body.scrollTop = 0;
      }, "hm-toggle");
      const remote = Object.keys(profiles).filter(id => id !== "opencode");
      const all = button("刷新全部", () => remote.forEach(id => load(id)));
      overview.append(row(node("small", "向所有云端账号查询额度"), all));
      for (const id of remote) {
        const card = node("div", null, "hm-card"), host = node("div", null, "hm-quota");
        const reload = button("刷新", () => load(id));
        reload.setAttribute("aria-label", "刷新 " + profiles[id] + " 额度");
        card.append(row(node("strong", profiles[id]), reload), host);
        overview.append(card);
        cards.set(id, {host, reload});
        drawQuota(host, id);
      }
      overview.hidden = true;
      head.insertBefore(toggle, head.lastChild);
      settings.append(field("Harness", provider), accountRow,field("模型", model), effortRow,effortHint,orch,notice, quotaBox,
        modeRow,folderRow,workNote,field("附加历史", share),countRow,note,details,richControl());
      body.append(settings, overview);
      menu.append(footer);

      function describe() {
        const names = checked().map(id => profiles[id]);
        selectionLabel.textContent=names.length?"已选 "+names.length+" 项":"未启用";
        selectionLabel.title=names.join("、");summary.dataset.enabled=String(!!names.length);
        modeRow.hidden=!profile.value.startsWith("codex");
        folderRow.hidden=workNote.hidden=modeRow.hidden||mode.value==="chat";
        workNote.textContent=mode.value==="skydive"
          ?"使用 Codex 的桌面插件查看屏幕、操作键鼠。沿用本机 Codex 权限，每轮单独确认。"
          :"可执行命令、修改工作区文件并使用已配置的工具。续聊沿用原目录，审批请求由你处理。";
        countRow.hidden=share.value!=="custom";
        const n=scopeOptions().share_count;
        const scope = n===-1?"本次输入及本对话全部其他问答":n?"本次输入及最近 "+n+" 轮中的其他问答":"本次输入";
        note.textContent = profile.value === "opencode" ? scope + "由本机 Gemma 处理，不调用子智能体。"
          : "发送时将" + scope + "外发给 " + profiles[profile.value] + "，可能消耗额度。";
        if(n)note.textContent+=" 发送前可预览，不重复附带原线程的轮次。";
        apply.disabled = !current()?.identity || !model.value || (!countRow.hidden&&!count.validity.valid);
      }
      function permissions(saved) {
        setEffort(saved?.effort,saved?.orchestrator);
        updateQuota(profile.value);
        const n=saved?.share_count||0;
        share.value = [-1,0,2,5,10].includes(n)?String(n):"custom";
        count.value=share.value==="custom"?String(n):"20";
        mode.value=saved?.work_mode&&profile.value.startsWith("codex")?(saved.skydive?"skydive":"work"):"chat";
        folder.value=saved?.workspace||"";
        checklist.replaceChildren();
        details.hidden = provider.value === "opencode";
        details.open = false;
        if (!details.hidden) for (const [id, label] of Object.entries(profiles)) {
          if (id === profile.value||id.startsWith("opencode-")) continue;
          const check = node("input"), item = node("label");
          check.type = "checkbox";
          check.value = id;
          check.checked = !!saved?.delegates?.includes(id);
          check.onchange = describe;
          item.append(check, node("span", label));
          checklist.append(item);
        }
        describe();
      }
      function updateQuota(id) {
        const result=records.get(id)||{};
        const info=quotas.has(id)&&!result.quotaAt?{loading:true}:result;
        const card = cards.get(id);
        if (card) {
          card.reload.disabled = !!result.loading;
          drawQuota(card.host, id, info);
          all.disabled = remote.every(key => records.get(key)?.loading);
        }
        if (id !== profile.value) return;
        const selected=inputs.modelQuota(id,model.value,info.quota||[],orch.value);
        drawQuota(quota, id, {...info,quota:selected}, () => {
          toggle.click();
          card.host.parentElement.scrollIntoView({block:"nearest"});
          card.reload.focus({preventScroll:true});
        });
        refresh.disabled = !!result.loading;
      }
      function update(id){
        updateQuota(id);
        if(id!==profile.value)return;
        const result=records.get(id)||{};
        // A refresh can invalidate the saved scope. Never overwrite edits made during a pending request.
        mode.disabled=folder.disabled=count.disabled=share.disabled=model.disabled=details.inert=!result.identity;
        model.replaceChildren();
        setEffort();
        notice.textContent = id === "opencode" ? result.error || "" : "";
        if (!result.identity) {
          model.add(new Option(result.loading ? "正在连接…" : "暂无可用模型", ""));
        } else {
          for (const value of result.models) model.add(new Option(inputs.modelName(value,result.capabilities?.[value]),value));
          setEffort();
          if (cfg && cfg.profile === id) {
            if (cfg.identity !== result.identity || !result.models.includes(cfg.model)) {
              notice.textContent = "账号或模型已变化，请重新核对选择和发送范围。";
              permissions();
            } else {
              model.value = cfg.model;
              permissions(cfg);
            }
          }
          cfg = null;
        }
        updateQuota(id);
        describe();
      }
      async function load(id, preserve = true) {
        const cached=records.get(id);
        if(!preserve&&cached?.identity&&Date.now()-cached.at<300000){
          update(id);backgroundQuota(id);return;
        }
        if (preserve && id === profile.value && current()?.identity) {
          cfg = {profile:id, model:model.value, identity:current().identity,
            delegates:checked(), ...scopeOptions()};
        }
        if(!inflight.has(id)){
          records.set(id,{loading:true});
          const pending=request("native/options",{profile:id,quota:preserve}).then(data=>{
            if(!data?.identity||!data.models?.length)throw Error();
            remember(id,data);
            if(preserve)records.get(id).quotaAt=Date.now();
          }).catch(()=>records.set(id,{error:"暂时无法连接，请检查登录状态后刷新。"}))
            .finally(()=>inflight.delete(id));
          inflight.set(id,pending);
        }
        update(id);
        await inflight.get(id);
        if(signal.aborted)return;
        update(id);backgroundQuota(id);
      }
      async function backgroundQuota(id){
        const data=records.get(id);
        if(id==="opencode"||!data?.identity||Date.now()-(data.quotaAt||0)<60000)return;
        if(!quotas.has(id)){
          const task=request("native/quota",{profile:id,identity:data.identity}).then(reply=>{
            if(records.get(id)!==data)return;
            if(reply.identity!==data.identity){invalidate(id);return}
            data.quota=reply.quota;data.quotaAt=Date.now();
          }).catch(err=>{
            if(records.get(id)===data&&err.message==="changed")invalidate(id);
          }).finally(()=>{if(quotas.get(id)===task)quotas.delete(id)});
          quotas.set(id,task);
        }
        updateQuota(id);
        await quotas.get(id);
        if(signal.aborted)return;
        if(!records.has(id))load(id,false);
        else updateQuota(id);
      }
      function chooseProfile() {
        const focusId=profile.value;
        head.querySelector("strong").textContent=families[provider.value];
        apply.textContent="使用 "+families[provider.value];
        slot.replaceChildren(accounts.picker(focusId,id=>{
          if(signal.aborted||focusId!==profile.value)return;
          if(id===focusId)invalidate(id);
          close();open("agents",{profile:id});
        }));
        permissions();
        load(profile.value, false);
      }
      provider.onchange = () => { cfg=null;profile.value=accounts.selected(provider.value);chooseProfile() };
      document.addEventListener("shiros:accounts-changed",()=>{
        if(signal.aborted)return;
        for(const {id} of accounts.all())profiles[id]=accounts.title(id);
        const active=checked();
        if(!details.hidden){
          for(const {id} of accounts.all()){
            if(id===profile.value||id.startsWith("opencode-"))continue;
            let check=Array.from(checklist.querySelectorAll("input")).find(e=>e.value===id);
            if(!check){
              const item=node("label");check=node("input");check.type="checkbox";check.value=id;check.onchange=describe;
              item.append(check,node("span"));checklist.append(item);
            }
            check.nextElementSibling.textContent=profiles[id];
            check.checked=active.includes(id);
          }
        }
        describe();
      },{signal});
      model.onchange = () => permissions();
      share.onchange=mode.onchange=count.oninput=describe;
      chooseProfile();
      return provider;
    }

    let previousChoice=null;
    function open(kind = "agents", cfg = null) {
      if(kind==="chat")previousChoice=cfg;
      const trigger = triggers[kind];
      if (active?.trigger === trigger) return close(true);
      close();
      if (!trigger || trigger.disabled) return;
      const menu = node("div", null, "harness-menu");
      const controller = new AbortController(), {signal} = controller;
      menu.id = "ai-harness-menu";
      menu.dataset.kind = kind;
      menu.setAttribute("role", "dialog");
      const title=unified&&kind==="chat"?"模型与 Harness":titles[kind];
      menu.setAttribute("aria-label",title);
      if (menu.showPopover) menu.setAttribute("popover", "manual");
      trigger.setAttribute("aria-expanded", "true");
      trigger.setAttribute("aria-controls", menu.id);
      const exit = button("×", () => close(true), "hm-close");
      exit.setAttribute("aria-label", "关闭");
      const head = row(node("strong",title), exit), body = node("div", null, "hm-body");
      head.classList.add("hm-head");
      menu.append(head, body);
      active = {trigger, menu, controller, head, body, kind, signal};
      const first = kind === "agents" ? agents(active, cfg) : models(active,cfg);
      document.body.append(menu);
      menu.showPopover?.();

      function position() {
        if (signal.aborted) return;
        const rect = trigger.getBoundingClientRect(), viewport = window.visualViewport;
        const x = viewport?.offsetLeft || 0, y = viewport?.offsetTop || 0;
        const width = viewport?.width || innerWidth, height = viewport?.height || innerHeight;
        if (!rect.width || !rect.height || rect.bottom <= y || rect.top >= y + height ||
          rect.right <= x || rect.left >= x + width || trigger.disabled) return close();
        const above = rect.top - y - 16, below = y + height - rect.bottom - 16;
        const down = below >= above;
        menu.style.maxWidth = Math.max(1, width - 16) + "px";
        menu.style.maxHeight = Math.max(1, Math.min(610, Math.max(above, below))) + "px";
        const aligned=unified?rect.right-menu.offsetWidth:rect.left;
        menu.style.left = Math.max(x + 8, Math.min(aligned, x + width - 8 - menu.offsetWidth)) + "px";
        menu.style.top = (down ? rect.bottom + 8 : rect.top - 8 - menu.offsetHeight) + "px";
        menu.dataset.placement = down ? "below" : "above";
      }
      const observer = new ResizeObserver(position);
      observer.observe(menu);
      observer.observe(trigger);
      signal.addEventListener("abort", () => observer.disconnect());
      for (const host of [window, window.visualViewport]) {
        host?.addEventListener("resize", position, {signal});
        host?.addEventListener("scroll", position, {capture:true, signal});
      }
      const outside = event => {
        if (menu.contains(event.target) || trigger.contains(event.target)) return;
        if (event.target.closest("#ai-send")) {
          if (event.type !== "click") return;
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        close();
      };
      for (const name of ["pointerdown", "focusin", "click"]) {
        document.addEventListener(name, outside, {capture:true, signal});
      }
      document.addEventListener("keydown", e => {
        if (e.key === "Escape" && !e.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          close(true);
        }
      }, {signal});
      position();
      (first || exit).focus({preventScroll:true});
    }
    return {open, close, invalidate, rich:() => rich};
  }
  window.ShirosHarnessMenu = {create};
})();
