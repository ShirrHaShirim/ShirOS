/* Preview a single, editable turn. Only the caller can interrupt or start a run. */
(() => {
  "use strict";
  const harnesses={codex:"Codex",antigravity:"Antigravity",deepseek:"DeepSeek Harness",opencode:"OpenCode"};
  function el(tag,text="",cls=""){
    const node=document.createElement(tag);
    if(text)node.textContent=text;
    if(cls)node.className=cls;
    return node;
  }
  function field(label,control){
    const box=el("label","","ah-field");
    control.setAttribute("aria-label",label);
    box.append(el("span",label),control);
    return box;
  }
  function button(label,fn,cls="secondary-button"){
    const node=el("button",label,cls);
    node.type="button";node.onclick=fn;return node;
  }
  function targets(select,state,canUseHarness){
    const settings=state.settings,profiles=new Map();
    const groups=["本机","外接 API","Harness"].map(label=>Object.assign(el("optgroup"),{label}));
    for(const [id,p] of Object.entries(settings.profiles)){
      const roles=Object.keys(settings.roles||{}).filter(role=>settings.roles[role]===id);
      const local=p.provider==="llama.cpp"||(p.provider==="opencode"&&!p.base);
      if(!p.enabled||!p.model||local&&p.model==="shiros-retriever:4b"||
        roles.length&&roles.every(role=>["embedding","rerank","transcription"].includes(role)))continue;
      const address=p.base||state.bases?.[p.provider]||"";
      let reason="";
      if(!local&&!p.allow?.includes("query"))reason="需授权当前问题";
      if(p.provider==="opencode"&&state.shircode_available===false)reason="运行程序不可用";
      const key="profile:"+id;
      const option=new Option([id,id!==p.model?p.model:"",reason].filter(Boolean).join(" · "),key);
      option.disabled=!!reason;
      groups[local?0:1].append(option);
      if(!reason)profiles.set(key,{id,local,address,model:p.model});
    }
    if(canUseHarness)for(const [id,label] of Object.entries(harnesses))groups[2].append(new Option(label,"harness:"+id));
    select.add(new Option("选择模型或 Harness","",true,true));
    select.append(...groups.filter(group=>group.children.length));
    return profiles;
  }
  function choose({state,question="",partial="",origin="",signal,fromDesk=false}){
    if(signal?.aborted||!state?.settings?.profiles||document.querySelector(".assistant-handoff[open]"))return Promise.resolve(null);
    const accounts=window.ShirosAccounts,inputs=window.ShirosInputs;
    return new Promise(resolve=>{
      const dialog=el("dialog","","assistant-handoff");
      const title=el("h2","切换模型或 Harness"),head=el("header"),body=el("div","","ah-body"),footer=el("footer");
      const source=el("p","当前正在使用 "+origin,"ah-origin");
      title.id="ah-title";dialog.setAttribute("aria-labelledby",title.id);
      const target=el("select"),profiles=targets(target,state,accounts&&inputs);
      const native=el("div","","ah-native"),slots=el("div","","ah-slots"),models=el("select");
      const effort=inputs?.slider("推理强度"),orch=inputs?.orchestrator(update);
      const note=el("p","","ah-note"),status=el("p","","ah-status"),recipient=el("p","","ah-recipient");
      const text=el("textarea"),counter=el("small"),editor=field("交接内容",text);
      text.value=partial?"原问题\n"+question+"\n\n已输出的回答（请接着完成）\n"+partial:question;
      text.rows=7;text.spellcheck=false;
      editor.firstChild.append(counter);
      const confirm=button("确认切换并发送",submit,"primary-button");
      let pending,options,account,closed=false;
      const cancel=()=>finish(null),retry=button("重试",()=>load(account),"ah-retry");
      head.append(title,button("×",cancel,"ah-close"));
      head.lastChild.setAttribute("aria-label","取消切换");
      const accountBox=el("div","","ah-account");
      slots.append(accountBox,field("模型",models));
      native.append(slots);
      if(effort)native.append(effort,orch,note);
      native.hidden=retry.hidden=true;
      const line=el("div","","ah-line");line.append(status,retry);
      status.setAttribute("role","status");recipient.setAttribute("aria-live","polite");
      const guidance=el("p",(fromDesk?"确认后停止原请求，在工作台新对话里接手。":"确认后停止原请求，保留已输出的文字。")+"不会附带其他历史、附件或工具授权。","ah-guide");
      body.append(source,field("切换到",target),native,line,guidance,editor);
      const actions=el("div","","ah-actions");
      actions.append(button("取消",cancel),confirm);
      footer.append(recipient,actions);dialog.append(head,body,footer);
      function finish(value){
        if(closed)return;
        closed=true;pending?.abort();signal?.removeEventListener("abort",cancel);
        if(dialog.open)dialog.close();
        dialog.remove();resolve(value);
      }
      function update(){
        const api=profiles.get(target.value),isNative=!native.hidden;
        const limit=isNative?100000:2000000;
        const length=text.value.length;
        counter.textContent=length.toLocaleString()+" / "+limit.toLocaleString();
        counter.classList.toggle("ah-error",length>limit);
        let destination="";
        if(api){
          destination=(api.local?"本机处理":"发送至")+" · "+[api.id,api.model,api.address].filter(Boolean).join(" · ");
        }else if(isNative&&options?.identity&&options.models.includes(models.value)&&models.value){
          const cap=options.capabilities?.[models.value];
          destination=(account==="opencode"?"本机处理":"发送至")+" · "+accounts.title(account)+" · "+inputs.modelName(models.value,cap);
          note.textContent=inputs.hint(effort.value);
        }
        recipient.textContent=destination;
        confirm.disabled=!destination||!text.value.trim()||length>limit||!!signal?.aborted;
      }
      function submit(){
        update();
        if(closed||confirm.disabled)return;
        const profile=profiles.get(target.value)?.id||"";
        const agent=profile?null:{
          profile:account,model:models.value,identity:options.identity,
          ...(effort.value?{effort:effort.value}:{}),
          ...(orch.value?{orchestrator:{...orch.value}}:{}),
          delegates:[],share_count:0,acceptsImages:!!options.capabilities?.[models.value]?.images
        };
        finish({text:text.value.trim(),profile,agent});
      }
      function configure(){
        const caps=options.capabilities||{};
        inputs.efforts(effort,caps[models.value],"",accounts.family(account),models.value);
        orch.configure(caps,models.value);
        update();
      }
      async function load(id){
        pending?.abort();options=null;account=id;
        const request=new AbortController();pending=request;
        // Reuse account metadata without modifying the user's default account or exposing setup actions.
        const picker=accounts.picker(id,load),selector=picker.querySelector("select");
        selector.onchange=()=>load(selector.value);
        accountBox.replaceChildren(field("账号",selector));
        models.replaceChildren(new Option("正在读取模型…",""));models.disabled=true;
        status.textContent=note.textContent="";retry.hidden=effort.hidden=orch.hidden=true;
        update();
        try{
          const response=await fetch("/ui-api/native/options",{method:"POST",cache:"no-store",signal:request.signal,
            headers:{"Content-Type":"application/json","X-Shiros-Token":sessionStorage.getItem("shiros-token")||""},
            body:JSON.stringify({profile:id,quota:false})});
          const data=await response.json();
          if(request.signal.aborted||closed)return;
          if(!response.ok||data.error||!data.identity||!Array.isArray(data.models))throw Error();
          const choices=data.models.filter(name=>typeof name==="string"&&name&&name.length<=200);
          if(!choices.length)throw Error();
          models.replaceChildren(...choices.map(name=>new Option(inputs.modelName(name,data.capabilities?.[name]),name)));
          options=data;models.disabled=false;configure();
        }catch{
          if(request.signal.aborted||closed)return;
          options=null;models.disabled=true;models.replaceChildren(new Option("暂无可用模型",""));
          status.textContent="无法读取模型，请检查登录状态。原任务仍在运行。";retry.hidden=false;
          update();
        }
      }
      target.onchange=()=>{
        pending?.abort();options=null;status.textContent="";retry.hidden=true;
        native.hidden=!target.value.startsWith("harness:");
        if(!native.hidden)load(accounts.selected(target.value.slice(8)));
        else update();
      };
      models.onchange=configure;text.oninput=update;
      if(effort)effort.oninput=update;
      dialog.oncancel=dialog.onclose=cancel;
      signal?.addEventListener("abort",cancel,{once:true});
      document.body.append(dialog);dialog.showModal();update();target.focus();
    });
  }
  window.ShirosHandoff={choose};
})();
