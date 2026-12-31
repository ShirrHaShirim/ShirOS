/* The composer and transcript own navigation. ShirCode receives one explicit snapshot. */
(() => {
  "use strict";
  function create({$, el, button, query, activate, locked, notify, resize, refs, stopLean,projectId,createSource}) {
    const sc = window.ShirCode;
    const controls = $("code-controls");
    controls.innerHTML = `
      <div class="ai-code-pickers">
        <select id="ai-code-language" aria-label="编程语言">
          <option value="python">Python</option><option value="lean">Lean 4</option>
        </select>
        <select id="ai-code-task" aria-label="代码任务"></select>
        <select id="ai-code-model" aria-label="ShirCode 模型"></select>
      </div>
      <div id="ai-code-source" hidden></div>
      <input type="file" id="ai-code-file" hidden accept=".py,.lean">`;
    const language = $("code-language"), task = $("code-task"), model = $("code-model");
    const source = $("code-source"), file = $("code-file");
    const versions = new Map();
    const label = lang => lang === "lean" ? "Lean 4" : "Python";
    let basis = null, state, attachment = 0, serial = 0;
    const hasAttachment = () => !!(basis?.code || basis?.diagnostics);
    model.onchange = () => { model.title = model.selectedOptions[0]?.title || "ShirCode 模型"; };
    function configure(next) {
      state = next;
      sc.fillModels(model, state, hasAttachment());
    }
    function models() {
      return Array.from(model.options, option => ({
        value:option.value, label:option.label, selected:option.selected,
        disabled:model.disabled || option.disabled || locked()
      }));
    }
    function chooseModel(value) {
      if (!models().some(o => o.value === value && !o.disabled)) return false;
      if (value === model.value) return true;
      model.value = value;
      model.dispatchEvent(new Event("input", {bubbles:true}));
      model.dispatchEvent(new Event("change", {bubbles:true}));
      return true;
    }
    function select(item) {
      attachment++;
      basis = item;
      if (state) sc.fillModels(model, state, hasAttachment());
      source.replaceChildren();
      source.hidden = !item;
      language.disabled = !!item;
      if (!item) {
        task.replaceChildren(new Option("新建程序", "create"));
        return;
      }
      language.value = item.language;
      task.replaceChildren(new Option("修改", "revise"), new Option("审查", "review"), new Option("解释", "explain"));
      const preview = el("details");
      preview.append(el("summary",item.title + (item.diagnostics ? " · 附诊断" : "")),el("pre",item.code));
      if (item.diagnostics) preview.append(el("pre",item.diagnostics));
      source.append(preview,button("移除",() => { if (!locked()) { select(null); query.focus(); } }));
    }
    function use(item) {
      if (locked()) return;
      select(item);
      activate();
      query.focus();
    }
    file.onchange = async () => {
      const selected = file.files[0];
      file.value = "";
      if (!selected || locked()) return;
      if (!/\.(py|lean)$/i.test(selected.name) || selected.size > 2097152) {
        notify("请选择不超过 524288 个字符的 Python 或 Lean 源码。",true);return;
      }
      const revision = ++attachment;
      try {
        const code = await selected.text();
        if (revision !== attachment || locked() || controls.hidden) return;
        if (!code.trim() || code.length > 524288 || code.includes("\0")) throw Error();
        use({code, language:/\.lean$/i.test(selected.name) ? "lean" : "python", title:selected.name});
      } catch { notify("源码为空、过长或无法读取。",true); }
    };
    function build(instruction,project) {
      if (instruction.length > 12000) throw Error("编程要求最多 12000 个字符。");
      if (!state || model.selectedIndex < 0) throw Error("请先选择 ShirCode 模型。");
      const profile = model.value, p = profile && state.settings.profiles[profile];
      const issue = sc.modelIssue(state, profile, hasAttachment()||!!project);
      if (issue) throw Error(issue + " · 请检查模型设置");
      const remote = !!p && !sc.local(p);
      if (remote) {
        const fields = ["本轮要求", project&&"项目指引和相关只读文件节选",basis && "当前源码", basis?.diagnostics && "诊断"].filter(Boolean);
        const target = sc.destination(state, profile);
        if (!confirm("将" + fields.join("、") + "发送至 " + target + "，可能产生费用。继续？")) return;
      }
      attachment++;
      return {profile, turn:basis?.turn || null, code_request:{
        instruction, language:language.value, task:task.value, code:basis?.code || "",
        diagnostics:basis?.diagnostics || "", selection:false, send_external:remote
      }};
    }
    function render(group, text, meta, id, original) {
      const info = meta.shircode;
      const card = el("section",null,"ai-code-card");
      const note = el("div",null,"ai-code-note");
      note.setAttribute("role","status");
      const actions = el("div",null,"ai-tools");
      const heading = label(info.language) + " · " + (info.proposal ? "版本 " + (++serial) :
        info.task === "review" ? "审查" : "解释");
      const copy = button("复制",async () => {
        await navigator.clipboard.writeText(text);copy.textContent="已复制";
        setTimeout(() => copy.textContent="复制",1600);
      });
      actions.append(copy);
      card.append(el("strong","ShirCode  /  " + heading));
      if (!info.proposal) {
        const reply = el("div",null,"ai-reply");
        window.ShirosSources.renderText(reply,text,meta,refs.read);
        card.append(reply);
      } else {
        const item = {language:info.language,code:text,turn:id,title:heading};
        const previous = versions.get(info.parent)?.code ?? original;
        if (id) versions.set(id,item);
        const pre = el("pre"), program = el("code",text);
        pre.tabIndex = 0;pre.append(program);card.append(pre);
        if (previous) {
          const delta = el("div",null,"ai-code-diff");
          delta.hidden = true;
          const toggle = button("对比修改",() => {
            if (!delta.childElementCount) delta.append(window.ShirosCodeDiff.render(previous,text));
            pre.hidden = !pre.hidden;delta.hidden = !pre.hidden;
            toggle.textContent = pre.hidden ? "查看源码" : "对比修改";
          });
          actions.append(toggle);card.append(delta);
        }
        const lean = info.language === "lean";
        const repair = button("根据诊断修复",() => {
          if (locked()) return;
          use({...item,diagnostics:repair.issue});
          if (!query.value) query.value="请根据本机诊断修复这版代码，保留其他功能。";
          resize();query.focus();
        });
        repair.hidden = true;
        let checking = null, leanRun = null;
        const checkLabel = lean ? "本机编译" : "检查语法";
        const check = button(checkLabel,async () => {
          if (checking) {
            checking.abort();
            if (leanRun) stopLean(leanRun);
            return;
          }
          checking = new AbortController();
          check.textContent = "停止检查";repair.hidden = true;
          note.textContent = "正在本机检查…";
          try {
            const result = await sc.checkCode({code:text,lean,signal:checking.signal,onRun:id=>leanRun=id});
            note.textContent = result ? result.issue || result.passed : "已取消编译。";
            if (result?.issue) {repair.issue=result.issue.slice(0,2400);repair.hidden=false;}
          } catch (e) {note.textContent = checking.signal.aborted ? "已停止检查。" : e.message;}
          finally {checking=null;check.textContent=checkLabel;}
        });
        actions.append(button("接着修改",() => use(item)),check,repair,button("打开工作台",async () => {
          if (locked()) return;
          await window.ShirosWorkspaceAssets.load("kb");
          if (!group.isConnected || locked()) return;
          window.ShirosKB[lean ? "openLeanFile" : "openPythonFile"]({
            filename:lean ? "Main.lean" : "draft.py",draft:true
          },text);
        }));
        if (original !== undefined) select(item);
      }
      if(info.proposal&&id&&projectId?.())actions.append(button("保存到工作区",()=>createSource(id,info.language)));
      if(info.stages?.length&&!group.querySelector(".sc-live-stage"))sc.renderStages(group,info.stages);
      if(info.interactions?.length&&!group.querySelector(".sc-live")){
        const record=el("details");record.append(el("summary","交互记录"),el("pre",info.interactions.join("\n")));card.prepend(record);
      }
      card.append(note,actions);
      group.append(card,window.ShirosSources.refs(meta,refs.read));
    }
    function resume(turn) {
      const info = turn.metadata.shircode;
      const latest = versions.get(info.proposal ? turn.id : info.parent);
      if (latest) select(latest);
      else language.value=info.language;
      activate();
    }
    function busy(value) {
      model.disabled=task.disabled=value;
      language.disabled=value || !!basis;
      for (const b of source.querySelectorAll("button")) b.disabled=value;
    }
    function snapshot() {
      return {basis,serial,versions:new Map(versions),language:language.value,task:task.value,model:model.value};
    }
    function restore(saved) {
      serial=saved.serial;versions.clear();
      saved.versions.forEach((v,k)=>versions.set(k,v));
      language.value=saved.language;
      select(saved.basis);task.value=saved.task;
      model.value=saved.model;
      if(model.selectedIndex<0)model.selectedIndex=0;
      model.onchange?.();
    }
    function reset() {
      versions.clear();serial=0;select(null);
      model.selectedIndex=0;model.onchange?.();language.value="python";
    }
    select(null);
    return {configure,models,chooseModel,reset,render,resume,build,busy,use,snapshot,restore,attach:()=>file.click(),
      hasFile:()=>!!basis && !basis.turn};
  }
  window.ShirCodeChat = {create};
})();
