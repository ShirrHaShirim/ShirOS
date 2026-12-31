/* The browser retains original Files only in the current draft. */
(() => {
  "use strict";
  const captions = {none:"关闭",off:"关闭",minimal:"最低",low:"低",medium:"中",high:"高",xhigh:"极高",
    max:"最高",ultra:"Ultra",persistent:"持续模式"};
  const name = value => Object.hasOwn(captions,value) ? captions[value] : value;
  // Provider paths from Lobe Icons (MIT, see lobe-icons-LICENSE.txt). Keep all graphics offline.
  const marks = {
    "codex": "M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z",
    "antigravity": "M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z",
    "opencode": "M16 6H8v12h8V6zm4 16H4V2h16v20z",
    "deepseek": "M23.748 4.482c-.254-.124-.364.113-.512.234-.051.039-.094.09-.137.136-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.156-.708-.311-.955-.65-.172-.241-.219-.51-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.093.172.187.129.323-.082.28-.18.552-.266.833-.055.179-.137.217-.329.14a5.526 5.526 0 01-1.736-1.18c-.857-.828-1.631-1.742-2.597-2.458a11.365 11.365 0 00-.689-.471c-.985-.957.13-1.743.388-1.836.27-.098.093-.432-.779-.428-.872.004-1.67.295-2.687.684a3.055 3.055 0 01-.465.137 9.597 9.597 0 00-2.883-.102c-1.885.21-3.39 1.102-4.497 2.623C.082 8.606-.231 10.684.152 12.85c.403 2.284 1.569 4.175 3.36 5.653 1.858 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.133-.284 4.994-1.86.47.234.962.327 1.78.397.63.059 1.236-.03 1.705-.128.735-.156.684-.837.419-.961-2.155-1.004-1.682-.595-2.113-.926 1.096-1.296 2.746-2.642 3.392-7.003.05-.347.007-.565 0-.845-.004-.17.035-.237.23-.256a4.173 4.173 0 001.545-.475c1.396-.763 1.96-2.015 2.093-3.517.02-.23-.004-.467-.247-.588zM11.581 18c-2.089-1.642-3.102-2.183-3.52-2.16-.392.024-.321.471-.235.763.09.288.207.486.371.739.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.167-1.361-.802-2.5-1.86-3.301-3.307-.774-1.393-1.224-2.887-1.298-4.482-.02-.386.093-.522.477-.592a4.696 4.696 0 011.529-.039c2.132.312 3.946 1.265 5.468 2.774.868.86 1.525 1.887 2.202 2.891.72 1.066 1.494 2.082 2.48 2.914.348.292.625.514.891.677-.802.09-2.14.11-3.054-.614zm1-6.44a.306.306 0 01.415-.287.302.302 0 01.2.288.306.306 0 01-.31.307.303.303 0 01-.304-.308zm3.11 1.596c-.2.081-.399.151-.59.16a1.245 1.245 0 01-.798-.254c-.274-.23-.47-.358-.552-.758a1.73 1.73 0 01.016-.588c.07-.327-.008-.537-.239-.727-.187-.156-.426-.199-.688-.199a.559.559 0 01-.254-.078c-.11-.054-.2-.19-.114-.358.028-.054.16-.186.192-.21.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.391.451.462.576.685.914.176.265.336.537.445.848.067.195-.019.354-.25.452z",
    "claude": "M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z",
    "gemini": "M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z",
    "api": "M12 1L14.8 9.2L23 12L14.8 14.8L12 23L9.2 14.8L1 12L9.2 9.2Z"
};
  function slider(label="思考等级",fallback="跟随模型"){
    const element=(tag,cls)=>Object.assign(document.createElement(tag),{className:cls});
    const box=element("div","model-effort"),track=element("div","me-track");
    const guide=element("div","me-guide"),dots=element("div","me-stops");
    const thumb=element("div","me-knob"),range=element("input","me-input"),caption=element("output","me-value");
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("fill-rule","evenodd");
    svg.setAttribute("aria-hidden","true");thumb.append(svg);
    guide.append(dots,thumb);track.append(guide,range);box.append(track,caption);
    range.type="range";range.min=0;range.step=1;range.setAttribute("aria-label",label);
    caption.setAttribute("aria-hidden","true");
    box.hidden=true;box.value="";
    let values=[""],last=0;
    function paint(animate){
      const index=range.valueAsNumber||0,brand=box.dataset.brand;
      box.value=values[index]||"";
      const title=range.disabled?"跟随模型":box.value?name(box.value):fallback;
      caption.textContent=caption.title=title;
      range.setAttribute("aria-valuetext",title);
      box.style.setProperty("--progress",100*index/(Number(range.max)||1)+"%");
      for(const [i,dot] of Array.from(dots.children).entries()){
        dot.classList.toggle("passed",i<index);
        dot.classList.toggle("current",i===index);
      }
      if(animate&&last!==index&&!matchMedia("(prefers-reduced-motion: reduce)").matches){
        const dir=Math.sign(index-last);
        const motion={
          codex:["rotate("+(-dir*60)+"deg)","rotate(0)"],
          gemini:["rotate("+(-dir*42)+"deg) scale(.75)","rotate(5deg) scale(1.13)","rotate(0deg) scale(1)"],
          antigravity:["translateY(0)","translateY(-4px)","translateY(0)"],
          deepseek:["rotate(0)","translateY(-2px) rotate("+(-dir*16)+"deg)","rotate(0)"],
          claude:["rotate("+(-dir*24)+"deg) scale(.76)","rotate(0deg) scale(1.06)","rotate(0deg) scale(1)"],
          opencode:["scale(.84)","scale(1)"],
          api:["scale(.82)","scale(1)"]
        };
        for(const target of [svg,caption])target.getAnimations().forEach(a=>a.cancel());
        svg.animate({transform:motion[brand]},{duration:340,easing:"cubic-bezier(.22,.8,.25,1)"});
        caption.animate([{opacity:.4,transform:"translateY("+dir*4+"px)"},{opacity:1,transform:"none"}],{duration:150});
      }
      last=index;
    }
    box.configure=(levels,saved,profile="api",locked=false,nativeDefault="")=>{
      const brand=profile==="codex-alt"?"codex":Object.hasOwn(marks,profile)?profile:"api";
      if(box.dataset.brand!==brand){
        box.dataset.brand=brand;
        const shape=document.createElementNS(svg.namespaceURI,"path");
        shape.setAttribute("d",marks[brand]);svg.replaceChildren(shape);
        if(brand==="gemini"){
          shape.setAttribute("fill","#3186ff");
          for(const [x1,y1,x2,y2,color,fade] of [[7,15.5,11,12,"#08b962",1],[8,5.5,11.5,11,"#f94543",1],[3.5,13.5,17.5,12,"#fabc12",.46]]){
            const grad=document.createElementNS(svg.namespaceURI,"linearGradient");
            grad.id="me-"+crypto.randomUUID();
            for(const [k,v] of Object.entries({gradientUnits:"userSpaceOnUse",x1,y1,x2,y2}))grad.setAttribute(k,v);
            for(const offset of [0,fade]){
              const stop=document.createElementNS(svg.namespaceURI,"stop");
              stop.setAttribute("offset",offset);stop.setAttribute("stop-color",color);stop.setAttribute("stop-opacity",offset?0:1);
              grad.append(stop);
            }
            const layer=shape.cloneNode();layer.setAttribute("fill","url(#"+grad.id+")");
            svg.append(grad,layer);
          }
        }
        if(brand==="antigravity"){
          const grad=document.createElementNS(svg.namespaceURI,"linearGradient");
          grad.id="me-"+crypto.randomUUID();grad.setAttribute("x2","95%");grad.setAttribute("y2","30%");
          ["#4285f4","#6260e9","#f33f42","#ffb30f","#1ba764"].forEach((color,i)=>{
            const stop=document.createElementNS(svg.namespaceURI,"stop");
            stop.setAttribute("offset",i/4);stop.setAttribute("stop-color",color);grad.append(stop);
          });
          svg.prepend(grad);shape.setAttribute("fill","url(#"+grad.id+")");
        }
      }
      const native=levels.length>0&&levels.includes(nativeDefault);
      values=[...(native?[]:[""]),...new Set(levels.filter(Boolean))];
      box.levels=values.filter(Boolean);
      range.disabled=values.length===1;
      box.hidden=range.disabled&&!locked;
      range.max=values.length-1;range.value=Math.max(0,values.indexOf(values.includes(saved)?saved:nativeDefault));
      box.title=range.disabled?"当前模型未提供可调推理档位":values.map(v=>v?name(v):fallback).join(" · ");
      const labelled=native&&values.length>=2&&values.length<=4;
      box.classList.toggle("me-labelled",labelled);
      dots.setAttribute("aria-hidden","true");
      dots.replaceChildren(...values.map((v,i)=>{
        const dot=element("i","me-tick");
        if(labelled){
          const legend=element("b","me-label");legend.textContent=name(v);
          legend.onclick=e=>{
            e.preventDefault();range.value=String(i);range.focus({preventScroll:true});
            range.dispatchEvent(new Event("input",{bubbles:true}));
            range.dispatchEvent(new Event("change",{bubbles:true}));
          };
          dot.append(legend);
        }
        return dot;
      }));
      paint(false);
    };
    range.oninput=()=>paint(true);
    range.onchange=()=>paint(false);
    return box;
  }
  function efforts(box, capability, saved = "", profile, model="") {
    const agy=profile==="antigravity",claude=agy&&model.toLowerCase().startsWith("claude");
    if(capability?.orchestrator){box.configure([],"",profile);return}
    const levels=capability?.efforts||[];
    const preset=capability?.default_effort||(agy&&levels.includes("medium")?"medium":"");
    box.configure(levels,saved,claude?"claude":agy&&model.toLowerCase().startsWith("gemini")?"gemini":profile,!!capability,preset);
  }
  function modelQuota(profile,model,items,orchestration=null){
    if(profile!=="antigravity"||!model||!items.some(q=>q.families))return items;
    const families=new Set((orchestration?Object.values(orchestration):[model]).map(id=>id.toLowerCase().split("-")[0]));
    return items.filter(q=>q.families?.some(f=>families.has(f))).map(q=>({
      ...q,group:q.families.includes("claude")?"Claude 与 GPT 共享":q.families.includes("gemini")?"Gemini":q.group
    }));
  }
  function hint(value) {
    if(value==="ultra")return "Ultra 可自动委派子任务，可能增加用量。";
    if(value==="persistent")return "持续模式适合长任务。保持工作台连接，可随时停止。";
    return "";
  }
  function supported(file) {
    return ["image/png","image/jpeg","image/webp"].includes(file.type);
  }
  function merge(before, added) {
    const items=[...before,...added];
    if(!items.every(supported))throw Error("请选择 PNG、JPEG 或 WebP 图片。");
    if(items.length>10)throw Error("一次最多附带 10 张图片。");
    if(items.some(f=>f.size>11500000)||items.reduce((n,f)=>n+f.size,0)>22000000)
      throw Error("每张图片最多 11.5 MB，合计最多 22 MB。");
    return items;
  }
  function encode(files) {
    return Promise.all(files.map(file=>new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=reader.onabort=()=>reject(Error("图片读取失败，请重新选择。"));
      reader.readAsDataURL(file);
    })));
  }
  function draw(host,files,remove) {
    for(const url of host._images||[])URL.revokeObjectURL(url);
    host._images=[];
    host.replaceChildren();
    files.forEach((file,index)=>{
      const card=document.createElement("span"),img=document.createElement("img");
      card.className="model-thumbnail";
      img.src=URL.createObjectURL(file);host._images.push(img.src);
      img.alt=file.name;img.title=file.name;card.append(img);
      if(remove){
        const b=document.createElement("button");
        b.type="button";b.textContent="×";b.title="移除图片 "+(index+1);
        b.setAttribute("aria-label",b.title);
        b.onclick=()=>remove(index);card.append(b);
      }else{
        img.onload=img.onerror=()=>URL.revokeObjectURL(img.src);
      }
      host.append(card);
    });
  }
  function modelName(id,cap){
    const names={"gemini-4-neon":"Gemini Neon","gemini-4-carbon":"Gemini Carbon","gemini-helium":"Gemini Helium",
      "gemini-4-hydrogen":"Gemini Hydrogen","gemini-pro-orchestrator-neon":"Orchestrator · Gemini Neon",
      "gemini-pro-orchestrator":"Orchestrator · Gemini Carbon","claude-opus-5-5":"Claude Opus 5.5","claude-sonnet-5-5":"Claude Sonnet 5.5",
      "shiros/gemma":"Gemma 3 4B"};
    const label=Object.hasOwn(names,id)?names[id]:id;
    return cap?.public&&!cap?.connected?label+" · 公共模型":label;
  }
  function orchestrator(onChange){
    const root=document.createElement("section");
    root.className="model-orchestrator";root.hidden=true;root.value=null;
    root.configure=(caps,model,saved)=>{
      root.replaceChildren();root.value=null;root.hidden=true;
      const spec=caps?.[model]?.orchestrator;
      if(!spec?.planners?.length||!spec?.executors?.length)return;
      const toggle=document.createElement("input"),label=document.createElement("label"),roles=document.createElement("div");
      toggle.type="checkbox";toggle.checked=!!saved;toggle.setAttribute("aria-label","自定义分工");
      label.append(toggle,"自定义分工");
      const hint=document.createElement("small");
      hint.textContent="按当前会话传入，原端未回报实际使用的底层模型。";
      const rows={};
      function sync(){
        roles.hidden=!toggle.checked;
        root.value=toggle.checked?Object.fromEntries(Object.entries(rows).map(([role,row])=>
          [role,row.select.value+"-"+row.effort.value])):null;
      }
      for(const [role,title] of [["planner","规划"],["executor","执行"]]){
        const choices=spec[role+"s"].filter(id=>caps[id]?.efforts?.length);
        if(!choices.length){root.replaceChildren();return}
        const select=document.createElement("select"),text=document.createElement("span"),group=document.createElement("div");
        text.textContent=title+"模型";select.setAttribute("aria-label",text.textContent);
        const effort=slider(title+"强度");
        const original=choices.find(id=>caps[id].efforts.some(e=>saved?.[role]===id+"-"+e));
        for(const id of choices)select.add(new Option(modelName(id),id));
        select.value=original||(role==="planner"&&choices.includes(spec.preset)?spec.preset:choices[0]);
        rows[role]={select,effort};
        function paint(level){
          const id=select.value,cap=caps[id];
          efforts(effort,cap,level||cap.default_effort||(cap.efforts.includes("medium")?"medium":cap.efforts[0]),"antigravity",id);
        }
        paint(original?saved[role].slice(original.length+1):"");
        group.append(text,select);roles.append(group,effort);
        select.onchange=()=>{paint();sync();onChange()};
        effort.oninput=()=>{sync();onChange()};
      }
      roles.append(hint);root.append(label,roles);root.hidden=false;
      toggle.onchange=()=>{sync();onChange()};sync();
    };
    return root;
  }
  window.ShirosInputs = {name,slider,efforts,modelQuota,modelName,orchestrator,hint,supported,merge,encode,draw};
})();


// Account selectors in the composer and the native history share only slot metadata.
// Login credentials go directly to the owner-only setup route and never enter web storage.
(() => {
  "use strict";
  const names={codex:"Codex",deepseek:"DeepSeek Harness",antigravity:"Antigravity",opencode:"OpenCode"};
  const limits={codex:8,deepseek:8,antigravity:1,opencode:8};
  let entries=[{id:"codex",label:"账号 A"},{id:"codex-alt",label:"账号 B"},{id:"antigravity",label:"当前账号"},
    {id:"deepseek",label:"账号 A"},{id:"opencode",label:"本机 Gemma"},{id:"opencode-2",label:"原生账号"}];
  const family=id=>String(id||"").split("-")[0];
  const items=base=>entries.filter(a=>family(a.id)===base);
  const title=id=>{
    const base=family(id),entry=entries.find(a=>a.id===id);
    return entry?names[base]+" · "+entry.label:id;
  };
  function selected(base){
    try{
      const choice=localStorage.getItem("shiros-active-"+base);
      if(items(base).some(e=>e.id===choice))return choice;
    }catch{}
    return base==="opencode"&&items(base).some(e=>e.id==="opencode-2")?"opencode-2":base;
  }
  let cached=0,pending=null,version=0;
  async function api(action,data){
    const res=await fetch("/ui-api/native/"+action,{method:"POST",cache:"no-store",headers:{
      "Content-Type":"application/json","X-Shiros-Token":sessionStorage.getItem("shiros-token")||""
    },body:JSON.stringify(data)});
    const result=await res.json();
    if(!res.ok||result.error)throw Error(result.error||"failed");
    return result;
  }
  function absorb(data){
    if(!Array.isArray(data.items)||!data.items.some(e=>e.id==="codex")||
       !data.items.every(e=>Object.hasOwn(names,family(e.id))&&typeof e.label==="string"))return;
    const changed=JSON.stringify(data.items)!==JSON.stringify(entries);
    entries=data.items;cached=Date.now();
    if(data.limits)Object.assign(limits,data.limits);
    if(changed)document.dispatchEvent(new CustomEvent("shiros:accounts-changed"));
  }
  function refresh(){
    if(cached&&Date.now()-cached<60000)return Promise.resolve(entries);
    if(!pending){
      const id=version;
      pending=api("accounts",{profile:"codex"}).then(data=>{if(id===version)absorb(data)})
        .catch(()=>{}).finally(()=>pending=null);
    }
    return pending;
  }
  function picker(profile,onSelect){
    const base=family(profile),root=document.createElement("div"),line=document.createElement("div");
    root.className="h-account";line.className="ha-row";
    const select=document.createElement("select");
    select.setAttribute("aria-label","账号");
    const status=document.createElement("small");status.setAttribute("role","status");
    function redraw(){
      const rows=items(base).slice();
      if(!rows.some(e=>e.id===profile))rows.push({id:profile,label:title(profile)});
      select.replaceChildren(...rows.map(e=>new Option(e.label,e.id)));select.value=profile;
      add.hidden=rows.length>=limits[base];
    }
    function choose(id){
      try{localStorage.setItem("shiros-active-"+base,id)}catch{}
      onSelect(id);
    }
    function action(label,fn,cls){
      const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=fn;b.className=cls||"";
      return b;
    }
    const edit=document.createElement("div");edit.className="ha-form";edit.hidden=true;
    let input=null;
    function cancel(){
      if(input)input.value="";
      edit.replaceChildren();edit.hidden=true;
    }
    const errors={account_duplicate:"该名称已被使用。",account_limit:"当前档案数已达上限。",
      sensitive:"请勿在名称里填写密钥。",auth:"无法验证密钥。",invalid:"请核对填写的内容。"};
    async function save(kind,values){
      root.inert=true;
      try{
        const data=await api(kind,{profile:kind==="account-add"?base:profile,confirm:true,...values});
        ++version;absorb(data);
        const id=data.profile||profile;
        cancel();status.textContent="";
        if(kind==="login"){
          status.textContent="请在新窗口登录，完成后点击刷新。";return;
        }
        if(kind==="account-key")document.dispatchEvent(new CustomEvent("shiros:account-login",{detail:profile}));
        choose(id);
      }catch(e){status.textContent=errors[e.message]||"操作失败，请核对账号后重试。"}
      finally{root.inert=false}
    }
    function form(kind){
      cancel();status.textContent="";
      const key=kind==="account-key",add=kind==="account-add";
      input=document.createElement("input");input.autocomplete="off";input.type=key?"password":"text";
      input.maxLength=key?4096:32;input.spellcheck=false;
      input.placeholder=key?"DeepSeek API Key":add?"名称（可留空）":"账号名称";
      input.setAttribute("aria-label",input.placeholder);
      if(!key&&!add)input.value=select.selectedOptions[0].text;
      const submit=()=>{
        const value=input.value.trim();
        if(!value&&!add){input.focus();return}
        if(key)input.value="";
        save(kind,key?{key:value}:{label:value});
      };
      input.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();submit()}
        if(e.key==="Escape"){e.stopPropagation();cancel();select.focus()}};
      edit.append(input,action(key?"加密保存":add?"添加":"保存",submit),action("取消",cancel));
      if(key){
        const hint=document.createElement("small");
        hint.textContent="密钥按档案在本机加密保存。不同密钥可能共用余额。";edit.append(hint);
      }
      edit.hidden=false;input.focus();input.select();
    }
    const add=action("＋",()=>form("account-add"),"ha-add"),rename=action("改名",()=>form("account-name"));
    add.title="添加账号";add.setAttribute("aria-label",add.title);
    line.append(select,add,rename);
    if(profile!=="opencode"){
      const key=base==="deepseek";
      const login=action(key?"密钥":"登录",()=>key?form("account-key"):save("login",{}),"ha-login");
      login.title=key?"设置当前账号的 API Key":base==="antigravity"?"使用 Windows 当前共享登录":"登录所选账号";
      line.append(login);
      if(base==="antigravity")select.title="Antigravity 使用 Windows 共享登录";
    }
    select.onchange=()=>choose(select.value);
    root.append(line,edit,status);redraw();refresh().then(redraw);
    return root;
  }
  window.ShirosAccounts={family,items,title,selected,picker,refresh,all:()=>entries.slice()};
})();
