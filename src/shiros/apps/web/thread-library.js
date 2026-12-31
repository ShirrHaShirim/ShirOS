/* Projects and tags organize private conversations, independently of retrieval scopes. */
(() => {
  "use strict";
  function create({host,el,button,icon,modal,sub,label,change,remove,update}) {
    const expanded=new Set();
    const groups={project:"项目",tag:"标签"};
    let nodes=new Map(), threads=[], filter=null;
    function path(id) {
      const parts=[], seen=new Set();
      for(let n=nodes.get(id);n&&!seen.has(n.id);n=nodes.get(n.parent)) {
        parts.unshift(n.name);seen.add(n.id);
      }
      return parts.join(" / ");
    }
    const member=(t,node)=>node.kind==="project"?t.project===node.id:t.tags?.includes(node.id);
    function includes(t,node) {
      const ids=node.kind==="project"?[t.project]:t.tags||[];
      return ids.some(id=>{
        for(let n=nodes.get(id);n;n=nodes.get(n.parent))if(n.id===node.id)return true;
        return false;
      });
    }
    function toggle(id) {
      if(expanded.has(id))expanded.delete(id);else expanded.add(id);
      update();
      const active=host.querySelector('[data-node="'+id+'"]');
      const opener=active?.querySelector(".ai-tree-arrow");
      if(opener&&matchMedia("(prefers-reduced-motion:no-preference)").matches){
        const open=expanded.has(id);
        opener.querySelector("svg").animate([{transform:open?"rotate(-90deg)":"rotate(0)"},{transform:open?"rotate(0)":"rotate(-90deg)"}],{duration:170,easing:"ease-out"});
        if(open)for(let row=active.nextElementSibling;row&&!row.classList.contains("ai-tree-root");row=row.nextElementSibling){
          row.animate([{opacity:0,transform:"translateY(-4px)"},{opacity:1,transform:"none"}],{duration:170,easing:"ease-out"});
        }
      }
    }
    function tool(copy,glyph,action) {
      const b=button("",action,"ai-tree-tool");b.title=copy;b.setAttribute("aria-label",copy);
      b.innerHTML=icon(glyph);return b;
    }
    function select(id) {
      filter=id===filter?null:id;update();
    }
    function row(node,depth) {
      const box=el("div",null,"ai-tree-row"), nested=children.get(node.id);
      box.dataset.node=node.id;
      const parent=!depth, open=expanded.has(node.id);
      const disclosure=tool((open?"收起":"展开")+node.name,"more",()=>toggle(node.id));
      disclosure.setAttribute("aria-expanded",String(open));
      disclosure.classList.add("ai-tree-arrow");
      if(!parent&&!nested)disclosure.style.visibility="hidden";
      const title=button(node.name,()=>parent?toggle(node.id):select(node.id),"ai-tree-name");
      title.title=parent?node.name:path(node.id);
      if(parent) {
        box.classList.add("ai-tree-root");
        title.setAttribute("aria-expanded",String(open));
      } else {
        if(filter===node.id)title.setAttribute("aria-current","true");
        box.style.paddingLeft=Math.min(depth-1,4)*10+"px";
      }
      const count=parent?threads.filter(t=>node.kind==="project"?t.project:t.tags?.length).length:
        threads.filter(t=>includes(t,node)).length;
      box.append(disclosure,title,el("span",String(count),"ai-tree-count"));
      box.append(parent?tool("新建"+node.name,"add",()=>edit(node.kind)):
        tool("管理"+groups[node.kind]+" · "+node.name,"dots",()=>edit(node.kind,node)));
      host.append(box);
      if(!open)return;
      if(nested)for(const child of nested)row(child,depth+1);
      else if(parent)host.append(button("新建"+node.name,()=>edit(node.kind),"ai-tree-empty"));
    }
    const children=new Map();
    function draw(state) {
      nodes=new Map((state.collections||[]).map(n=>[n.id,n]));
      threads=state.threads;
      children.clear();
      for(const n of nodes.values()){
        const key=n.parent||n.kind;
        if(!children.has(key))children.set(key,[]);
        children.get(key).push(n);
      }
      if(!nodes.has(filter))filter=null;
      host.replaceChildren();
      for(const [kind,name] of Object.entries(groups))row({id:kind,name,kind},0);
      if(filter) {
        const clear=button(path(filter)+"  ×",()=>select(null),"ai-tree-clear");
        clear.title="清除筛选 · "+path(filter);
        host.append(clear);
      }
    }
    function field(value=""){
      const input=el("input");input.required=true;input.maxLength=100;input.value=value;input.autocomplete="off";
      return input;
    }
    function formFor(heading,name,onSave) {
      const body=modal(heading,"organize");
      const form=el("form",null,"ai-organize"),footer=el("div",null,"ai-organize-actions");
      const save=el("button","保存","ai-primary");save.type="submit";
      footer.append(save);form.append(label("名称",name),footer);body.append(form);
      form.onsubmit=async event=>{
        event.preventDefault();
        if(!name.value.trim()||save.disabled)return;
        save.disabled=true;
        try{
          await onSave();
          if(form.isConnected)sub.close();
        }catch(e){document.getElementById("ai-error").textContent=e.message}
        finally{save.disabled=false}
      };
      name.focus();name.select();
      return {form,footer};
    }
    function edit(kind,node=null,parent=null) {
      const name=field(node?.name);
      const title=groups[kind];
      const dir=el("input"),readOnly=el("textarea"),rules=el("textarea");
      const config=node?.configuration||{};
      dir.value=config.workspace||"";dir.placeholder="本机绝对路径，留空禁用写入";
      readOnly.value=(config.readonly||[]).join("\n");readOnly.rows=3;readOnly.placeholder="每行一个目录";
      rules.rows=5;rules.maxLength=32000;rules.value=config.instructions||"";
      const {form,footer}=formFor((node?"管理":"新建")+title,name,async()=>{
        expanded.add(parent?.id||kind);expanded.add(kind);
        const configuration=kind==="project"?{workspace:dir.value.trim(),instructions:rules.value,
          readonly:readOnly.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)}:undefined;
        await change({action:node?"rename":"create",kind,node:node?.id,parent:parent?.id,name:name.value.trim(),configuration});
      });
      const ancestor=parent?.id||node?.parent;
      if(ancestor)form.prepend(el("small","上级"+title+" · "+path(ancestor)));
      if(kind==="project"){
        footer.before(label("工作区",dir),label("只读目录",readOnly),label("项目提示词",rules),
          el("small","ShirCode 继承上级项目提示词和 AGENTS.md，可读取上级内容。仅可在自己的工作区确认新建文件。"));
      }
      if(!node)return;
      footer.prepend(button("新建子"+title,()=>edit(kind,null,node)),button("删除",async()=>{
        if(children.has(node.id))throw Error("请先处理下级"+title+"。");
        const n=threads.filter(t=>member(t,node)).length;
        if(!confirm("删除「"+node.name+"」？将解除 "+n+" 条对话的关联，所有对话都会保留。"))return;
        await change({action:"remove",kind,node:node.id});sub.close();
      },"ai-remove-link"));
    }
    function organize(t) {
      const name=field(t.title),projects=el("select"),tags=el("fieldset");
      projects.add(new Option("未分配项目",""));
      tags.append(el("legend","标签 · 可多选"));
      const choices=[];
      for(const n of [...nodes.values()].sort((a,b)=>path(a.id).localeCompare(path(b.id)))){
        if(n.kind==="project")projects.add(new Option(path(n.id),n.id));
        else {
          const check=el("input");check.type="checkbox";check.value=n.id;
          check.checked=!!t.tags?.includes(n.id);choices.push(check);
          tags.append(label(path(n.id),check));
        }
      }
      if(!choices.length)tags.append(el("small","可通过历史侧栏的「＋」新建标签。"));
      projects.value=t.project||"";
      const {footer}=formFor("整理对话",name,()=>change({
        action:"classify",name:name.value.trim(),project:projects.value||null,
        tags:choices.filter(c=>c.checked).map(c=>c.value)
      },t.id));
      footer.before(label("项目",projects),tags);
      footer.prepend(button("删除对话",async()=>{if(await remove(t))sub.close()},"ai-remove-link"));
    }
    function labels(t) {
      return [t.project&&path(t.project),...(t.tags||[]).map(id=>"#"+path(id))].filter(Boolean).join(" · ");
    }
    function initial() {
      const n=nodes.get(filter);
      return n?{project:n.kind==="project"?n.id:null,tags:n.kind==="tag"?[n.id]:[]}:null;
    }
    return {draw,organize,labels,initial,clear:()=>{filter=null},
      matches:t=>!filter||includes(t,nodes.get(filter))};
  }
  window.ShirosThreadLibrary={create};
})();
