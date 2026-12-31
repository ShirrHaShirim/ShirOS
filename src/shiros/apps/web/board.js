/* Private group workspace. Account handles travel only when a member is configured. */
(() => {
  "use strict";
  const svg = {
    board:"M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M7 8h10M7 13h6",
    plus:"M5 12h14M12 5v14", close:"M6 6l12 12M6 18 18 6", stop:"M6 6h12v12H6z",
    edit:"m15 5 4 4M4 20l5-1L21 7l-4-4L5 15z", more:"M5 12h.2M12 12h.2M19 12h.2",
    group:"M4 9h16M4 15h16M10 3 7 21M17 3l-3 18",
    person:"M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 20c0-8 16-8 16 0M17 4q5 3 1 7M19 14q3 1 3 5",
    notice:"M3 9h5l11-5v16L8 15H3zM7 15l2 5H6l-2-5M22 10v4",
    paper:"M5 3h9l5 5v13H5zM14 3v6h5M8 13h8M8 17h5",
    download:"M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
    send:"M12 20V4m-7 7 7-7 7 7", back:"m14 6-6 6 6 6", list:"M4 6h16M4 12h16M4 18h16",
    lock:"M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
    refresh:"M20 10a8 8 0 1 0-2 8M20 4v6h-6",
    clip:"M20 12 11 21a6 6 0 0 1-8-8L13 3a4 4 0 0 1 6 6L9 19a2 2 0 0 1-3-3l9-9"
  };
  function el(tag,cls="",...items) {
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    node.append(...items.filter(item=>item!=null));
    return node;
  }
  function icon(key) {
    const ns="http://www.w3.org/2000/svg", image=document.createElementNS(ns,"svg"), path=document.createElementNS(ns,"path");
    image.setAttribute("viewBox","0 0 24 24");
    image.setAttribute("width","18");image.setAttribute("height","18");image.setAttribute("fill","none");
    image.setAttribute("stroke","currentColor");image.setAttribute("stroke-width",key==="more"?3.5:1.75);
    image.setAttribute("stroke-linejoin","round");image.setAttribute("stroke-linecap","round");image.setAttribute("aria-hidden","true");
    path.setAttribute("d",svg[key]);image.append(path);return image;
  }
  const spacer=()=>el("span","sb-spacer");
  const help=text=>el("p","sb-help",text);
  const field=(name,control)=>el("label","sb-field",el("span","",name),control);
  const pair=(a,b)=>el("div","sb-pair",a,b);
  const heading=(title,...actions)=>el("div","sb-heading",el("strong","",title),spacer(),...actions);
  const running=job=>job.state==="running"||job.state==="queued";
  const errors={
    auth:"账号已退出，请重新登录。",profile:"模型配置不可用，请在成员设置中更换。",
    changed:"账号或配置已变化，请重新选择成员的模型和账号。",model:"当前账号没有这个模型。",
    effort:"当前模型不支持所选推理强度。",context_overflow:"上下文过长，请缩短消息或减少附件。",
    incomplete:"回复中断。",tool_denied:"发言板只读会话拦截了工具请求。",
    sensitive:"内容可能包含密钥，请检查消息和附件。",empty:"模型未返回正文。",
    denied:"请检查模型的发送授权。",attachment:"请授予模型附件权限后重试。",
    unavailable:"模型暂时不可用，请检查账号或网络。",output_limit:"本次输出超出长度限制。"
  };
  const explain=code=>Object.hasOwn(errors,code)?errors[code]:code;
  const bytes=size=>size<1024?size+" B":(size/1024).toFixed(1)+" KB";
  const clock=iso=>new Date(iso).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});
  const shortModel=member=>[window.ShirosInputs.modelName(member.model),window.ShirosInputs.name(member.effort||"")].filter(Boolean).join(" · ");
  function avatar(member) {
    const a=el("span","sb-avatar",Array.from(member.name||"?")[0]);
    a.dataset.hue=[...member.id].reduce((h,ch)=>(h+ch.charCodeAt(0))%6,0);
    a.setAttribute("aria-hidden","true");
    return a;
  }
  function button(label,fn,cls="sb-button",glyph=""){
    const b=el("button",cls);
    b.type="button";b.title=label;b.setAttribute("aria-label",label);b.onclick=fn;
    if(glyph)b.append(icon(glyph));
    if(!cls.includes("sb-icon"))b.append(label);
    return b;
  }
  const tool=(label,glyph,fn,cls="")=>button(label,fn,"sb-icon "+cls,glyph);
  function input(value,max,area=false) {
    const box=el(area?"textarea":"input","sb-input");
    box.maxLength=max;box.value=value||"";
    if(area)box.rows=4;
    return box;
  }
  function check(text,value=false) {
    const box=el("input");box.type="checkbox";box.checked=value;
    return [el("label","sb-check",box,text),box];
  }
  function select(title) {
    const box=el("select","sb-input");box.setAttribute("aria-label",title);return box;
  }
  async function post(action,body={},signal) {
    const response=await fetch("/ui-api/"+action,{method:"POST",cache:"no-store",signal,
      headers:{"Content-Type":"application/json","X-Shiros-Token":sessionStorage.getItem("shiros-token")||""},
      body:JSON.stringify(body)});
    const data=await response.json().catch(()=>({error:"response"}));
    if(!response.ok||data.error)throw Error(data.message||({
      auth:"请先在 Harness 账号设置里登录。",denied:"只有工作台所有者可以使用发言板。",
      changed:"登录状态已变化，重新选择账号后再试。"
    })[data.error]||"请求失败，请刷新后重试。");
    return data;
  }
  let visible;
  function open(state) {
    if(visible?.open){visible.focus();return}
    const root=el("dialog","sb-board"),inputs=window.ShirosInputs,accounts=window.ShirosAccounts;
    root.setAttribute("aria-label","发言板");
    const lifecycle=new AbortController(), signal=lifecycle.signal;
    const note=el("div","sb-error"),sync=el("small","sb-sync"),body=el("div","sb-body");
    const list=el("div","sb-rooms"),chat=el("section","sb-chat"),info=el("div","sb-info");
    const dismiss=button("收起侧栏",()=>side(""),"sb-icon sb-dismiss");
    const header=el("div","sb-top",icon("board"),el("strong","","发言板"),spacer(),sync,
      tool("刷新发言板","refresh",()=>poll(true)),tool("关闭发言板","close",()=>root.close()));
    note.setAttribute("role","status");
    body.append(list,chat,info,dismiss);
    root.append(header,body,note);document.body.append(root);root.showModal();visible=root;
    let room=null,rooms=[],target="",timer,operation=false,epoch=0,loading=true;
    let sheet,feed,composer,composeText,tags,menu,summary,sendButton,notice,threadTitle,activeCount,mentionButton;
    let people=[],agents=[],pending=[],detail,snapshotKey="",messageRev="",sidebarRev="",infoRev="";
    const drafts=new Map(),selected=new Set(),attachments=new Set();
    const lookup=id=>people.find(m=>m.id===id);
    const channel=()=>room?.id+"|"+target;
    const me=()=>({id:"me",name:room.nickname||"我"});
    const hideErrors=()=>{note.textContent=""};
    const report=e=>{if(!signal.aborted)(sheet?.open?sheet.querySelector(".sb-error"):note).textContent=e.message||"操作失败。"};
    function side(value){
      const current=root.dataset.side===value?"":value;
      root.dataset.side=current;chat.inert=!!current;
      list.inert=current==="members";info.inert=current==="rooms";
      if(current)(current==="members"?info:list).querySelector("button:enabled")?.focus({preventScroll:true});
    }
    window.addEventListener("resize",()=>{
      if(root.dataset.side&&getComputedStyle(dismiss).display==="none")side("");
    },{signal});
    function schedule(){
      clearTimeout(timer);
      if(!signal.aborted)timer=setTimeout(()=>poll(),pending.length?1000:3500);
    }
    async function poll(force=false,newRoom=""){
      if(signal.aborted||operation||(!force&&document.hidden)){schedule();return}
      const stamp=++epoch;
      clearTimeout(timer);
      if(newRoom)body.inert=true;
      try{
        if(force||loading)sync.textContent="同步中…";
        const data=await post("board/state",{room:newRoom||room?.id||undefined},signal);
        if(stamp!==epoch||signal.aborted)return;
        if(force)hideErrors();
        sync.textContent="";
        update(data);
      }catch(e){
        if(stamp!==epoch||signal.aborted)return;
        sync.textContent="未连接";
        if(loading||force)report(e);
      }finally{if(stamp===epoch){body.inert=false;schedule()}}
    }
    async function change(action,data,after,keepOpen=false){
      if(operation||signal.aborted)return false;
      const box=sheet;
      operation=true;epoch++;clearTimeout(timer);hideErrors();
      if(box){box.querySelector(".sb-error").textContent="";box.inert=true}
      body.inert=true;
      try{
        const snapshot=await post("board/"+action,{...action!=="create"?{room:room.id}:{},...data},signal);
        if(signal.aborted)return false;
        if(box?.open&&!keepOpen)box.close();
        update(snapshot);body.inert=false;
        after?.();
        return true;
      }catch(e){report(e);return false}
      finally{operation=false;body.inert=false;if(box)box.inert=false;schedule()}
    }
    function panel(title) {
      sheet?.close();
      const d=el("dialog","sb-sheet"),main=el("div","sb-sheet-body"),foot=el("div","sb-foot");
      d.setAttribute("aria-label",title);
      const error=el("div","sb-error");error.setAttribute("role","alert");
      const done=()=>d.close();
      d.append(el("div","sb-top",el("strong","",title),spacer(),tool("关闭","close",done)),main,error,foot);
      d.onclose=()=>{if(sheet===d)sheet=null;d.remove()};
      document.body.append(d);sheet=d;d.showModal();
      const cancel=button("取消",done);
      function submit(label,fn,cls="sb-primary") {
        const action=button(label,async()=>{
          if(action.disabled)return;
          action.disabled=true;error.textContent="";
          try{await fn()}catch(e){if(d.open)error.textContent=e.message}
          finally{action.disabled=false}
        },"sb-button "+cls);
        foot.append(spacer(),cancel,action);return action;
      }
      return {d,main,foot,submit};
    }
    function remember(){
      if(room&&composeText)drafts.set(channel(),{text:composeText.value,selected:[...selected],files:[...attachments]});
    }
    function restore(){
      const old=drafts.get(channel());
      selected.clear();attachments.clear();
      for(const id of old?.selected||[])selected.add(id);
      for(const id of old?.files||[])attachments.add(id);
      composeText.value=old?.text||"";
      menu.replaceChildren();menu.hidden=true;
    }
    function selectThread(id="",initial=""){
      if(sheet?.open)sheet.close();
      remember();target=id;side("");hideErrors();
      detail?.remove();detail=null;
      if(id){
        detail=taskPane(id,"",initial);feed.before(detail);detail.refresh();
      }
      restore();messageRev=sidebarRev="";draw(true);
      composeText.focus();
    }
    function update(data){
      const fresh=loading||room?.id!==data.room?.id;
      const key=JSON.stringify(data);
      if(key===snapshotKey){detail?.refresh();return}
      if(fresh)remember();
      snapshotKey=key;loading=false;rooms=data.rooms;room=data.room;
      root.dataset.empty=String(!room);
      if(fresh){
        target="";side("");detail=null;messageRev=sidebarRev=infoRev="";
        list.replaceChildren();chat.replaceChildren();info.replaceChildren();
      }
      if(!room){
        chat.replaceChildren(el("div","sb-empty",icon("board"),el("strong","","创建第一个群聊"),
          help("选择模型和成员，在同一个发言板里分配任务。"),
          button("新建群聊",()=>editRoom("create"),"sb-button sb-primary","plus")));
        return;
      }
      people=room.members;agents=people.filter(m=>m.active);
      pending=room.jobs.filter(running);
      if(fresh){createChat();restore()}
      draw(fresh);detail?.refresh();
    }
    function draw(jump=false) {
      if(!room)return;
      const member=lookup(target);
      threadTitle.textContent=(member?"私聊 · "+member.name:room.name)+(room.closed?" · 已结束":"");
      composer.hidden=!!room.closed;
      activeCount.textContent=pending.length?pending.length+" 项进行中":"";
      notice.hidden=!room.notice||!!member;
      if(notice.lastChild.textContent!==room.notice)notice.lastChild.textContent=room.notice;
      const leftKey=JSON.stringify([rooms,room.id,room.nickname,people,target]);
      if(sidebarRev!==leftKey){drawList();sidebarRev=leftKey}
      const rightKey=JSON.stringify([room.name,people,room.files,pending.map(j=>[j.id,j.state]),room.requests,room.closed]);
      if(infoRev!==rightKey){drawInfo();infoRev=rightKey}
      const messages=room.messages.filter(m=>target?(m.target==="me"&&m.author===target||m.target===target&&m.author==="me"):!m.target);
      const jobs=room.jobs.filter(j=>(j.target||"")===target&&(running(j)||j.state==="failed"||j.state==="stopped"));
      const timelineKey=JSON.stringify([messages,jobs,people,member?.id,room.files.map(f=>f.id)]);
      if(messageRev!==timelineKey){
        drawFeed(messages,jobs,jump);messageRev=timelineKey;
      }
      updateComposer();
    }
    function drawList(){
      const old=list.scrollTop;
      const roomList=el("div","sb-list"),children=el("div","sb-list"),privateList=el("div","sb-list");
      for(const r of rooms){
        const b=button(r.name,()=>{if(r.id===room.id)selectThread();else poll(true,r.id)},"sb-room");
        b.replaceChildren(icon("group"),el("span","",r.name+(r.closed?" · 已结束":"")));
        if(r.id===room.id&&!target)b.setAttribute("aria-current","true");
        (r.parent?children:roomList).append(b);
      }
      for(const m of people){
        if(!m.active&&!room.messages.some(x=>x.target===m.id||x.author===m.id&&x.target==="me"))continue;
        const b=button("私聊 "+m.name,()=>selectThread(m.id),"sb-room");
        b.replaceChildren(avatar(m),el("span","",m.name+(m.active?"":" · 已离开")));
        if(m.id===target)b.setAttribute("aria-current","true");
        privateList.append(b);
      }
      list.replaceChildren(button("新建群聊",()=>editRoom("create"),"sb-button sb-primary","plus"),heading("群聊"),roomList,
        ...children.childElementCount?[heading("临时子群"),children]:[],heading("私聊"),privateList,
        heading("房主查看"),button("成员互聊",audit,"sb-room","person"),spacer(),
        room.closed?el("span","sb-myname",me().name):button(me().name,()=>editRoom("settings"),"sb-myname","edit"));
      list.scrollTop=old;
    }

    function drawInfo() {
      const old=info.scrollTop;
      const invite=tool("邀请成员","plus",()=>editRoom("invite"));
      invite.disabled=agents.length>=16;
      const settings=tool("群设置","edit",()=>editRoom("settings"));
      info.replaceChildren(heading("群成员 · "+agents.length,room.closed?null:settings,room.closed||room.parent?null:invite));
      if(room.parent){
        info.append(button("返回主群",()=>poll(true,room.parent),"sb-button","back"));
        if(!room.closed)info.append(button("结束子群",closeChild,"sb-button sb-danger"));
      }
      if(!agents.length)info.append(help("邀请成员后就能分配任务。"));
      for(const m of agents){
        const name=button("给 "+m.name+" 发私信",()=>selectThread(m.id),"sb-person");
        name.replaceChildren(el("strong","",m.name),el("small","",shortModel(m)));
        const row=el("div","sb-member",linkAvatar(m),name,m.admin?el("span","sb-admin","管理"):null,
          room.closed?null:tool("管理 "+m.name,"more",()=>manage(m)));
        info.append(row);
      }
      const requests=(room.requests||[]).filter(req=>req.status==="pending");
      if(requests.length)info.append(heading("待批准子群 · "+requests.length),...requests.map(requestCard));
      const past=(room.requests||[]).filter(req=>req.status!=="pending");
      if(past.length)info.append(el("details","sb-request-history",el("summary","","子群审批记录 · "+past.length),
        ...past.reverse().map(requestCard)));
      if(pending.length){
        info.append(heading("任务 · "+pending.length));
        for(const job of pending) {
          const name=lookup(job.member)?.name||"已离开";
          info.append(el("div","sb-job",el("span","",name+" · "+(job.state==="queued"?"排队中":"运行中")),
            tool("停止 "+name+" 的任务","stop",()=>change("stop",{job:job.id}))));
        }
      }
      info.append(heading("群文件 · "+room.files.length,room.closed?null:tool("上传群文件","plus",()=>upload())));
      if(!room.files.length)info.append(help(room.closed?"没有群文件。":"拖入文件即可保存到群里。选择文本文件后才会随消息发送。"));
      for(const f of room.files) {
        const canAttach=f.text&&!room.closed;
        const file=button(canAttach?"附加 "+f.name:"下载 "+f.name,()=>canAttach?attach(f):download(f.id),"sb-person");
        file.replaceChildren(el("strong","",f.name),el("small","",bytes(f.size)+(canAttach?" · 可附加":" · 仅存档")));
        info.append(el("div","sb-file",icon("paper"),file,tool("下载 "+f.name,"download",()=>download(f.id)),
          room.closed?null:tool("移除 "+f.name,"close",()=>{
            const box=panel("移除群文件");
            box.main.append(el("strong","",f.name),help("移除后将无法再从群聊下载。"));
            box.submit("确认移除",()=>change("remove-file",{file:f.id},()=>{attachments.delete(f.id);updateComposer()}),"sb-danger");
          })));
      }
      info.scrollTop=old;
    }
    function attach(f) {
      if(attachments.has(f.id)){attachments.delete(f.id)}
      else{
        const total=room.files.filter(x=>attachments.has(x.id)).reduce((n,x)=>n+x.size,0);
        if(attachments.size>=6||total+f.size>262144){report(Error("每条消息最多附加 6 份文本，合计不超过 256 KB。"));return}
        attachments.add(f.id);
      }
      hideErrors();side("");updateComposer();composeText.focus();
    }
    async function download(id) {
      try{
        const data=await post("board/download",{room:room.id,file:id},signal);
        const uri=URL.createObjectURL(new Blob([Uint8Array.from(atob(data.data),c=>c.charCodeAt(0))]));
        const link=el("a");link.href=uri;link.download=data.name;link.click();
        setTimeout(()=>URL.revokeObjectURL(uri),10000);
      }catch(e){report(e)}
    }
    function upload(initial) {
      const box=panel("上传群文件"),picker=el("input","sb-input"),list=el("div","sb-member-list");
      picker.type="file";picker.multiple=true;
      const files=Array.from(initial||[]);
      let sent=0;
      const refresh=()=>{
        list.replaceChildren(...files.slice(sent).map(f=>el("div","sb-row",el("strong","",f.name),spacer(),help(bytes(f.size)))));
      };
      picker.onchange=()=>{sent=0;files.splice(0,files.length,...picker.files);refresh()};
      refresh();
      box.main.append(field("选择文件",picker),list,help("单个文件最大 4 MB。256 KB 以内的 UTF-8 文本可以附加给模型，其他文件仅在群内存档。"));
      box.submit("上传",async()=>{
        if(!files.length)throw Error("请选择文件。");
        if(files.some(f=>!f.size||f.size>4194304))throw Error("请选择大小在 1 B 到 4 MB 之间的文件。");
        while(sent<files.length&&box.d.open) {
          const f=files[sent],buf=new Uint8Array(await f.arrayBuffer());
          const payload={name:f.name};
          if(buf.length<=262144&&!buf.includes(0)){
            try{payload.content=new TextDecoder("utf-8",{fatal:true}).decode(buf)}catch{}
          }
          if(!payload.content){
            delete payload.content;
            let raw="";
            for(let i=0;i<buf.length;i+=8192)raw+=String.fromCharCode(...buf.subarray(i,i+8192));
            payload.data=btoa(raw);
          }
          if(!box.d.open||!await change("file",payload,null,sent+1<files.length))return;
          sent++;refresh();
        }
      });
    }
    function filesMenu() {
      const files=room.files.filter(f=>f.text);
      if(!files.length){upload();return}
      const box=panel("附加群文件");
      const choices=files.map(f=>{
        const [label,control]=check(f.name+" · "+bytes(f.size),attachments.has(f.id));
        box.main.append(label);return {f,control};
      });
      box.foot.append(button("上传文件",()=>upload(),"sb-button","clip"));
      box.submit("确定",()=>{
        const picked=choices.filter(x=>x.control.checked);
        if(picked.length>6||picked.reduce((n,x)=>n+x.f.size,0)>262144)throw Error("每条消息最多附加 6 份文本，合计不超过 256 KB。");
        attachments.clear();picked.forEach(x=>attachments.add(x.f.id));
        box.d.close();updateComposer();composeText.focus();
      });
    }
    function createChat() {
      threadTitle=el("strong");activeCount=el("span","sb-running");notice=el("div","sb-notice",icon("notice"),el("span"));
      feed=el("div","sb-feed");feed.setAttribute("aria-label","消息记录");feed.tabIndex=0;
      const back=tool("返回群聊","back",()=>selectThread());
      const title=el("div","sb-chat-head",tool("群聊与私聊","list",()=>side("rooms"),"sb-open-rooms"),back,
        threadTitle,spacer(),activeCount,tool("群成员与文件","person",()=>side("members"),"sb-open-members"));
      menu=el("div","sb-mentions");menu.hidden=true;
      tags=el("div","sb-tags");summary=el("span","sb-audience");
      composeText=input("",24000,true);composeText.className="sb-textarea";composeText.setAttribute("aria-label","编辑消息");
      composeText.oninput=()=>{updateComposer();suggest()};
      composeText.onkeydown=e=>{
        if(e.isComposing||e.keyCode===229)return;
        if(!menu.hidden&&(e.key==="ArrowDown"||e.key==="Enter")){
          e.preventDefault();
          if(e.key==="Enter")menu.firstElementChild?.click();
          else menu.firstElementChild?.focus();
        }else if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send()}
      };
      menu.onkeydown=e=>{
        if(!["ArrowDown","ArrowUp"].includes(e.key))return;
        e.preventDefault();
        const next=e.key==="ArrowDown"?e.target.nextElementSibling:e.target.previousElementSibling;
        (next||composeText).focus();
      };
      mentionButton=tool("提及成员","group",()=>menu.hidden?suggest(true):menu.hidden=true);
      mentionButton.textContent="@";
      sendButton=button("发送",send,"sb-button sb-primary","send");
      composer=el("div","sb-compose",menu,tags,composeText,el("div","sb-actions",mentionButton,
        tool("附加群文件","clip",filesMenu),summary,spacer(),sendButton));
      chat.replaceChildren(title,notice,feed,composer);
    }
    function suggest(buttonClick=false){
      menu.hidden=true;menu.replaceChildren();
      if(target||!agents.length)return;
      const end=composeText.selectionStart,match=/(?:^|\s)@([^@\s]*)$/.exec(composeText.value.slice(0,end));
      if(!buttonClick&&!match)return;
      const query=(match?.[1]||"").toLowerCase();
      const add=(name,ids)=>{
        if(!name.toLowerCase().includes(query))return;
        menu.append(button("@"+name,()=>{
          if(match)composeText.setRangeText("",end-query.length-1,end,"end");
          ids.forEach(id=>selected.add(id));
          menu.hidden=true;updateComposer();composeText.focus();
        },"sb-room"));
      };
      for(const m of agents)if(!selected.has(m.id))add(m.name,[m.id]);
      add("全体成员",agents.map(m=>m.id));
      menu.hidden=!menu.childElementCount;
    }
    function mentioned() {
      if(target)return [];
      const ids=new Set(selected);
      // Pasting a complete @name must route the same way as using the picker.
      const names=[...agents].sort((a,b)=>b.name.length-a.name.length);
      const text=composeText.value;
      for(const m of text.matchAll(/(?:^|\s)@/gu)){
        const at=m.index+m[0].length;
        const matches=name=>text.startsWith(name,at)&&(!text[at+name.length]||/[\s,，.。:：、!?！？]/u.test(text[at+name.length]));
        const member=names.find(person=>matches(person.name));
        if(member)ids.add(member.id);
        else if(matches("全体成员"))agents.forEach(a=>ids.add(a.id));
      }
      return [...ids];
    }
    function recipients(mentions) {
      if(target)return agents.filter(m=>m.id===target);
      if(mentions.length)return agents.filter(m=>mentions.includes(m.id));
      const managers=agents.filter(m=>m.admin);
      return managers.length?managers:agents;
    }
    function updateComposer() {
      const recipient=lookup(target),mentions=mentioned(),audience=recipients(mentions);
      threadTitle.previousElementSibling.hidden=!target;
      mentionButton.hidden=!!target;
      mentionButton.disabled=!agents.length;
      composeText.disabled=!!target&&!recipient?.active;
      composeText.placeholder=target?(recipient?.active?"私信 "+recipient.name:"对方已离开群聊"):"输入消息，@ 指定成员，Shift + Enter 换行";
      tags.replaceChildren();
      const chip=(name,set,id)=>{
        const b=button(name,()=>{set.delete(id);updateComposer();composeText.focus()},"sb-tag");
        b.append(icon("close"));b.setAttribute("aria-label","取消 "+name);tags.append(b);
      };
      selected.forEach(id=>chip("@"+(lookup(id)?.name||"已离开"),selected,id));
      attachments.forEach(id=>chip(room.files.find(f=>f.id===id)?.name||"文件已移除",attachments,id));
      summary.textContent=target?"仅双方可见":mentions.length?"指定 "+mentions.length+" 人回复":
        agents.some(m=>m.admin)?"管理员回复":agents.length?"全体回复":"请先邀请成员";
      summary.title=audience.map(m=>m.name).join("、");
      sendButton.disabled=!composeText.value.trim()||!audience.length;
    }
    function send() {
      if(sendButton.disabled||sheet?.open||operation)return;
      const text=composeText.value.trim(),mentions=mentioned(),dest=recipients(mentions),files=[...attachments];
      const items=room.files.filter(f=>attachments.has(f.id));
      if(items.length!==files.length||mentions.length>dest.length){report(Error("有成员或文件已被移除，请先移除对应标签。"));return}
      const fingerprint=()=>JSON.stringify([channel(),room.revision,room.files.filter(f=>attachments.has(f.id))]);
      const before=fingerprint(),revision=room.revision;
      const box=panel(target?"发送私信":"发送群消息");
      box.main.append(heading("本次回复 · "+dest.length),...dest.map(m=>el("div","sb-row",avatar(m),
        el("div","sb-person",el("strong","",m.name),el("small","",memberLabel(m))))));
      const others=target?[]:agents.filter(m=>!dest.includes(m));
      if(others.length)box.main.append(el("details","",el("summary","","其他可能参与协作的成员 · "+others.length),
        ...others.map(m=>help(m.name+" · "+memberLabel(m)))));
      if(items.length)box.main.append(help("附带文本内容 · "+items.map(f=>f.name).join("、")));
      box.main.append(help(target?"本次消息和双方的私聊记录会发送给对方使用的模型，可能产生费用。":
        "群消息和公告可供群成员使用。模型可能继续分派任务，相关消息和已选文件内容会发送至参与成员的服务商，可能产生费用。"));
      box.submit("确认发送",async()=>{
        if(fingerprint()!==before)throw Error("成员、公告或文件已变化，请重新确认。");
        await change("say",{text,mentions,target,files,confirm:true,revision},()=>{
          selected.clear();attachments.clear();composeText.value="";drafts.delete(channel());
          updateComposer();feed.scrollTop=feed.scrollHeight;composeText.focus();
        });
      });
    }
    function drawFeed(messages,jobs,jump) {
      const atEnd=jump||feed.scrollHeight-feed.scrollTop-feed.clientHeight<56,scroll=feed.scrollTop;
      const rows=[];
      function bubble(m,text,created,labels=[],job=null,id=job?.id){
        const own=m.id==="me",line=el("div","sb-byline",linkName(m,id),el("small","",clock(created)));
        if(job&&running(job))line.append(tool("停止任务","stop",()=>change("stop",{job:job.id})));
        const row=el("div","sb-message"+(own?" sb-own":""),linkAvatar(m,id),
          el("div","sb-content",line,el("div","sb-tags",...labels),el("div","sb-bubble",text)));
        row.dataset.id=id;row.dataset.created=created;rows.push(row);
      }
      for(const msg of messages){
        if(msg.author==="system"){
          const row=el("div","sb-system",msg.text);row.dataset.created=msg.created;rows.push(row);continue;
        }
        const labels=(msg.mentions||[]).map(id=>el("span","sb-tag","@"+(lookup(id)?.name||"已离开")));
        for(const f of msg.files||[])labels.push(room.files.some(x=>x.id===f.id)?button(f.name,()=>download(f.id),"sb-tag","paper"):el("span","sb-tag",f.name+" · 已移除"));
        bubble({id:msg.author,name:msg.name},msg.text,msg.created,labels,null,msg.id);
      }
      for(const job of jobs) {
        const m=lookup(job.member);
        if(!m)continue;
        const status=taskStates[job.state];
        bubble(m,explain(job.error)||job.text||status,job.created,[el("span","sb-tag",status)],job);
      }
      if(jobs.length)rows.sort((a,b)=>a.dataset.created.localeCompare(b.dataset.created));
      if(!messages.some(m=>m.author!=="system")&&!jobs.length){
        rows.push(el("div","sb-empty",icon(target?"lock":"group"),el("strong","",target?"与 "+lookup(target)?.name+" 私聊":room.name),
          help(target?"私聊消息不出现在群聊里。":agents.length?"@ 指定成员回复，或发给"+(agents.some(m=>m.admin)?"管理员":"全体成员")+"。":"先邀请一位成员加入。"),
          !target&&!agents.length&&!room.parent?button("邀请成员",()=>editRoom("invite"),"sb-button sb-primary","plus"):null));
      }
      feed.replaceChildren(...rows);feed.scrollTop=atEnd?feed.scrollHeight:scroll;
    }

    function memberLabel(m) {
      return [m.kind==="native"?accounts.title(m.profile):m.profile,shortModel(m)].filter(Boolean).join(" · ");
    }
    function memberCard(container,existing) {
      const host=el("div","sb-card"),name=input(existing?.name,40),count=el("input","sb-input");
      const [adminRow,admin]=check("群管理员",existing?.admin);
      name.placeholder="默认用模型名";count.type="number";count.min=1;count.max=16;count.value=1;count.required=true;
      const source=select("模型或 Harness 账号"),model=select("原生模型"),modelRow=field("模型",model);
      const effort=inputs.slider("推理强度"),orch=inputs.orchestrator(()=>{}),note=help("");
      const retry=button("重新读取",()=>load(),"sb-button","refresh");
      const configs=new Map(),api=el("optgroup"),native=el("optgroup");
      api.label="本机与 API";native.label="Harness 账号";
      source.add(new Option("选择模型或账号",""));
      const settings=state.settings;
      for(const [id,p] of Object.entries(settings.profiles)){
        if(!p.enabled||!p.model||p.model==="shiros-retriever:4b"||window.ShirCode?.supportsText?.(settings,id)===false)continue;
        const local=p.provider==="llama.cpp"||p.provider==="opencode"&&!p.base;
        const denied=!local&&!p.allow?.includes("query");
        const item=new Option([id,p.model!==id?p.model:"",denied?"未授权当前问题":""].filter(Boolean).join(" · "),"api:"+id);
        item.disabled=denied;api.append(item);
        if(!denied)configs.set(item.value,{p,local});
      }
      source.append(api,native);
      function populate() {
        const previous=source.value;
        native.replaceChildren(...accounts.all().map(a=>new Option(accounts.title(a.id),"native:"+a.id)));
        if(previous)source.value=previous;
      }
      populate();accounts.refresh().then(()=>{if(host.isConnected)populate()});
      let data,version=0;
      function setModel() {
        const id=model.value,cap=data.capabilities?.[id];
        inputs.efforts(effort,cap,existing?.model===id?existing.effort:"",accounts.family(source.value.slice(7)),id);
        orch.configure(data.capabilities||{},id,existing?.model===id?existing.orchestrator:null);
        note.textContent="";
      }
      async function load() {
        const seq=++version,value=source.value;
        modelRow.hidden=effort.hidden=orch.hidden=retry.hidden=true;
        data=null;note.textContent="";
        if(!value)return;
        if(value.startsWith("api:")){
          const cfg=configs.get(value);if(!cfg)return;
          const {p,local}=cfg;
          const base=(p.base||state.bases?.[p.provider]||"").replace(/\/+$/,"");
          const deep=/^https:\/\/api\.deepseek\.com(?:\/v1)?$/.test(base);
          const levels=p.effort_levels?.length?p.effort_levels:
            deep&&/^deepseek-(?:flash|v4-(?:flash|pro))$/.test(p.model)?["none","low","high","max"]:[];
          if(!local&&levels.length)effort.configure(levels,existing?.profile===value.slice(4)?existing.effort:p.effort,deep?"deepseek":base==="https://api.openai.com/v1"?"codex":"api");
          note.textContent=local?"本机处理":[base,!p.allow?.includes("history")?"不附带历史":"",!p.allow?.includes("attachment")?"未授权附件":""].filter(Boolean).join(" · ");
          return;
        }
        const profile=value.slice(7);
        note.textContent="正在读取原生模型…";
        try{
          const result=await post("native/options",{profile,quota:false},signal);
          if(seq!==version||!host.isConnected)return;
          if(!result.identity||!result.models?.length)throw Error("没有可用模型，请检查账号登录状态。");
          data=result;model.replaceChildren(...data.models.map(id=>new Option(inputs.modelName(id,data.capabilities?.[id]),id)));
          if(existing?.profile===profile&&data.models.includes(existing.model))model.value=existing.model;
          modelRow.hidden=false;setModel();
        }catch(e){
          if(seq===version){note.textContent=e.message;retry.hidden=false}
        }
      }
      model.onchange=setModel;source.onchange=load;
      if(!existing)host.append(el("div","sb-card-head",el("strong","","成员配置"),spacer(),tool("移除此配置","close",()=>host.remove())),
        pair(field("成员昵称",name),field("数量",count)));
      host.append(field("模型或 Harness 账号",source),modelRow,effort,orch,note,retry);
      if(!existing)host.append(adminRow);
      container.append(host);
      if(existing)source.value=existing.kind+":"+existing.profile;
      load();
      host.read=()=>{
        const cfg=configs.get(source.value),profile=source.value.slice(cfg?4:7);
        if(!cfg&&!data)throw Error("请为每组成员选择可用模型和账号。");
        if(!count.checkValidity())throw Error("成员数量应为 1 至 16 的整数。");
        const id=cfg?cfg.p.model:model.value;
        return {name:name.value.trim()||inputs.modelName(id).slice(0,40),profile,model:id,admin:admin.checked,
          count:count.valueAsNumber,effort:effort.hidden?"":effort.value||"",
          ...cfg?{kind:"api",settings_revision:state.settings_revision}:{kind:"native",identity:data.identity,
            ...orch.value?{orchestrator:orch.value}:{}}};
      };
      return host;
    }
    function editRoom(action) {
      const editing=action==="settings",invite=action==="invite";
      const box=panel(editing?"群设置":invite?"邀请成员":"新建群聊");
      const name=input(editing?room.name:"",64),nick=input(editing?room.nickname:"我",40),desc=input(editing?room.notice:"",4000,true);
      name.placeholder="群聊名称";desc.placeholder="成员可见的目标与分工";
      if(!invite)box.main.append(pair(field("群名称",name),field("我的昵称",nick)),field("群公告",desc));
      const cards=el("div","sb-member-list");
      if(!editing) {
        const add=button("添加一组",()=>{
          if(cards.childElementCount>=16)return;
          memberCard(cards).scrollIntoView({block:"nearest"});
        },"sb-button","plus");
        box.main.append(heading("邀请成员",add),help("最多 16 人。管理员可分派任务、邀请同配置成员、移除普通成员和修改昵称。"),cards);
        memberCard(cards);
      }
      box.submit(editing?"保存":invite?"确认邀请":"创建群聊",async()=>{
        if(!invite&&!name.value.trim())throw Error("请输入群名称。");
        const members=Array.from(cards.children,c=>c.read());
        if(invite&&!members.length)throw Error("请添加成员。");
        if(members.reduce((n,m)=>n+m.count,invite?agents.length:0)>16)throw Error("每群最多 16 位成员。");
        await change(action,{...invite?{}:{name:name.value.trim(),nickname:nick.value.trim()||"我",notice:desc.value.trim()},
          ...editing?{}:{members}});
      });
      if(!invite)name.focus();
    }
    function manage(m) {
      const box=panel("管理成员"),name=input(m.name,40),[row,admin]=check("群管理员",m.admin);
      box.main.append(help(memberLabel(m)),field("成员昵称",name),row);
      let card;
      if(!room.parent){
        const [label,toggle]=check("更换模型或账号");
        box.main.append(label);
        toggle.onchange=()=>{
          if(toggle.checked){
            card=memberCard(box.main,m);
            card.append(help("保存后将停止这位成员当前的任务。后续消息会交给新模型。"));
          }else{card?.remove();card=null}
        };
      }
      box.foot.append(button("移出群聊",()=>{
        const confirm=panel("移出群聊");
        confirm.main.append(el("strong","",m.name),help("移出后立即停止该成员正在运行和排队的任务，保留历史消息。"));
        confirm.submit("确认移出",()=>change("kick",{member:m.id}),"sb-danger");
      },"sb-button sb-danger"));
      box.submit("保存",async()=>{
        if(!name.value.trim())throw Error("请填写成员昵称。");
        await change("member",{member:m.id,name:name.value.trim(),admin:admin.checked,...card?{config:card.read()}:{}});
      });
    }

    const taskStates={queued:"排队中",running:"运行中",done:"已完成",failed:"失败",stopped:"已停止"};
    function taskPane(member,other="",initial="") {
      const label=other?(lookup(member)?.name||"成员")+" 的任务":"任务过程";
      const title=el("summary","",label),picker=select(label+"记录"),log=el("div","sb-task-log");
      const host=el("details","sb-task-detail",title,picker,log);
      let history=[],last="",chosen="",loading=false;
      host.open=!other;picker.hidden=true;
      function render(){
        const job=history.find(j=>j.id===picker.value);
        const previous=chosen===job?.id,open=new Set(previous?Array.from(log.querySelectorAll("details[open]"),d=>d.dataset.index):[]);
        const old=log.scrollTop,end=old+log.clientHeight>=log.scrollHeight-16;
        chosen=job?.id||"";
        log.replaceChildren();
        if(job){
          const privateThread=!!job.source?.target;
          if(!privateThread&&job.source?.text)log.append(help("群任务 · "+job.source.name),el("div","sb-bubble",job.source.text));
          const events=job.events||[];
          for(const [index,event] of events.entries()) {
            if(event.kind==="summary"||event.kind==="reasoning"){
              const item=el("details","",el("summary","",event.kind==="summary"?"思考摘要":"模型返回的思考"),el("pre","",event.text));
              item.dataset.index=index;item.open=open.has(String(index));log.append(item);
            }else log.append(help((event.kind==="tool"?"工具":"状态")+" · "+event.text));
          }
          if(job.error)log.append(el("div","sb-error",explain(job.error)));
          const answer=job.answer||job.text;
          if(privateThread&&!other){
            const msg=Array.from(feed.children).find(node=>node.dataset.id===(job.reply_id||job.id));
            if(msg)log.append(button("定位私聊回复",()=>{
              Array.from(feed.children).find(node=>node.dataset.id===(job.reply_id||job.id))?.scrollIntoView({block:"nearest"});
            },"sb-button"));
            else if(answer)log.append(el("div","sb-bubble",answer));
          }else if(answer&&(!other||!job.reply_id))log.append(el("div","sb-bubble",answer));
          if(running(job)&&!other)log.append(button("停止本次任务",()=>change("stop",{job:job.id}),"sb-button","stop"));
        }
        log.append(help("仅房主可查看。运行过程暂存于内存，保留运行中和最近 64 个已结束任务，重启服务后清空。"));
        log.scrollTop=previous?(end?log.scrollHeight:old):0;
      }
      picker.onchange=render;
      host.refresh=async()=>{
        if(loading||signal.aborted||!host.isConnected||other&&!host.open)return;
        loading=true;
        const channelId=room.id;
        try{
          const result=await post("board/detail",{room:channelId,member,target:other},signal);
          if(!host.isConnected||channelId!==room.id)return;
          const key=JSON.stringify(result.jobs);
          if(key===last)return;
          const before=picker.value!==history[0]?.id?picker.value:"";
          last=key;history=result.jobs.slice().sort((a,b)=>b.created.localeCompare(a.created));
          picker.replaceChildren(...history.map(j=>new Option(
            [new Date(j.created).toLocaleString(),j.source.target?"私聊":"群聊",taskStates[j.state],j.source.text.slice(0,36)].join(" · "),j.id)));
          const first=history.find(j=>initial&&(j.reply_id===initial||j.id===initial))?.id;
          if(first)picker.value=first;
          else if(before&&history.some(j=>j.id===before))picker.value=before;
          initial="";picker.hidden=!history.length;
          title.textContent=label+(history.length?" · "+history.length:" · 暂无记录");
          render();
        }catch(e){if(host.isConnected){last="";log.replaceChildren(help(e.message))}}
        finally{loading=false}
      };
      host.ontoggle=()=>{if(host.open)host.refresh()};
      return host;
    }
    function audit() {
      const box=panel("成员互聊 · 只读"),picker=select("选择互聊成员"),tasks=el("div","sb-member-list"),rows=el("div");
      box.main.append(help("仅房主可查阅，互聊内容不会加入群聊或你的私信。"),picker,tasks,rows);
      let history=[],last="",pairId="",refreshing=false,tick;
      const keyOf=m=>[m.author,m.target].sort().join("|");
      const memberName=id=>lookup(id)?.name||"已离开";
      function render(){
        const key=picker.value;
        if(!key){rows.replaceChildren(help("暂时没有成员互聊。"));tasks.replaceChildren();return}
        if(pairId!==key){
          pairId=key;
          const [a,b]=key.split("|");
          tasks.replaceChildren(taskPane(a,b),taskPane(b,a));
        }
        rows.replaceChildren(...history.filter(m=>keyOf(m)===key).map(m=>el("div","sb-message",
          linkAvatar({id:m.author,name:m.name},m.id),el("div","sb-content",
            el("div","sb-byline",linkName({id:m.author,name:m.name},m.id),el("small","",clock(m.created))),
            el("div","sb-bubble",m.text)))));
      }
      picker.onchange=render;
      async function refresh() {
        if(!box.d.open||refreshing)return;
        refreshing=true;
        try{
          const data=await post("board/audit",{room:room.id},signal);
          if(!box.d.open)return;
          const key=JSON.stringify(data.messages);
          if(key!==last){
            last=key;history=data.messages;
            const pairs=new Set(history.map(keyOf)),before=picker.value;
            picker.hidden=!pairs.size;
            picker.replaceChildren(...Array.from(pairs,id=>new Option(id.split("|").map(memberName).join(" ↔ "),id)));
            if(pairs.has(before))picker.value=before;
            render();
          }
          for(const task of tasks.children)task.refresh();
        }catch(e){if(box.d.open)report(e)}
        finally{refreshing=false;if(box.d.open)tick=setTimeout(refresh,2400)}
      }
      box.d.addEventListener("close",()=>clearTimeout(tick));
      refresh();
    }
    function linkAvatar(m,initial="") {
      if(!lookup(m.id))return avatar(m);
      const a=button("与 "+m.name+" 私聊",()=>selectThread(m.id,initial),"sb-avatar");
      a.dataset.hue=avatar(m).dataset.hue;
      a.textContent=Array.from(m.name)[0];return a;
    }
    function linkName(m,initial=""){
      return lookup(m.id)?button(m.name,()=>selectThread(m.id,initial),"sb-name"):el("strong","",m.name);
    }
    function requestCard(req) {
      const summary=el("div","sb-card",el("strong","",req.name),help((lookup(req.author)?.name||"成员")+" 申请创建临时子群"),
        help(req.participants.map(id=>lookup(id)?.name||"已离开").join("、")));
      if(req.status==="pending"){
        summary.append(el("div","sb-row",button("拒绝",()=>change("reject",{request:req.id})),
          button("批准建群",()=>change("approve",{request:req.id}),"sb-button sb-primary")));
      }else if(req.child)summary.append(button("打开子群",()=>poll(true,req.child)));
      else summary.append(help("已拒绝"));
      return summary;
    }
    function closeChild(){
      const box=panel("结束临时子群");
      box.main.append(el("strong","",room.name),help("结束后会停止全部子群任务，聊天记录和文件仍可查看。"));
      box.submit("确认结束",()=>change("close",{}),"sb-danger");
    }
    root.ondragover=e=>{if(e.dataTransfer.types.includes("Files"))e.preventDefault()};
    root.ondrop=e=>{
      e.preventDefault();
      if(room&&!room.closed&&e.dataTransfer.files.length&&!operation)upload(e.dataTransfer.files);
    };
    root.addEventListener("click",e=>{if(menu&&!menu.contains(e.target)&&e.target!==mentionButton)menu.hidden=true});
    root.oncancel=e=>{
      if(root.dataset.side){e.preventDefault();side("")}
      else if(menu&&!menu.hidden){e.preventDefault();menu.hidden=true}
    };
    root.onclose=()=>{lifecycle.abort();clearTimeout(timer);sheet?.close();root.remove();if(visible===root)visible=null};
    poll(true);
  }
  window.ShirosBoard={open};
})();
