/* One short-lived, noninteractive hint for the shell and lazy-loaded workspaces. */
(() => {
  "use strict";
  const tip = document.createElement("div");
  tip.id = "shiros-hint";
  tip.setAttribute("role", "tooltip");
  tip.setAttribute("popover", "manual");
  const topLayer = typeof tip.showPopover === "function";
  const targetSelector = "[data-hint],[title],button[aria-label],a[aria-label],[role=button][aria-label]";
  let current, title, timer, visible = false, lastClose = 0;
  const removal = new MutationObserver(() => {
    if (current && (!current.isConnected || !tip.isConnected || !current.getClientRects().length)) release();
  });
  const watcher = new MutationObserver(() => {
    if (!current) return;
    // A model, language, status or navigation change can replace the label in place.
    if (current.getAttribute("title") !== "") {
      title = current.getAttribute("title");
      if (title !== null) current.setAttribute("title","");
    }
    if (visible) show();
  });
  function label() {
    const explicit = current.dataset.hint || title;
    if (explicit) return explicit.trim();
    if (!current.matches("button,a,[role=button]") || current.textContent.trim()) return "";
    return current.getAttribute("aria-label")?.trim() || "";
  }
  function hide() {
    clearTimeout(timer);
    if (!visible) return;
    removal.disconnect();
    lastClose = performance.now();
    const ids = (current.getAttribute("aria-describedby") || "").split(/\s+/).filter(id=>id && id!==tip.id);
    if (ids.length) current.setAttribute("aria-describedby",ids.join(" "));
    else current.removeAttribute("aria-describedby");
    if (topLayer && tip.matches(":popover-open")) tip.hidePopover();
    tip.remove();visible=false;
  }
  function release() {
    hide();
    watcher.disconnect();
    if (current && title != null && current.getAttribute("title")==="") current.setAttribute("title",title);
    current=null;title=null;
  }
  function position() {
    const box = current.getBoundingClientRect();
    const width=tip.offsetWidth, height=tip.offsetHeight, gap=9, edge=9;
    const vw=document.documentElement.clientWidth, vh=document.documentElement.clientHeight;
    const sidebar=current.closest("#workspace-sidebar");
    const right=sidebar?.getBoundingClientRect().right;
    let x=box.left+(box.width-width)/2, y=box.bottom+gap;
    if (current.matches('[role=option]') && box.left>width+gap+edge) {
      x=box.left-gap-width;y=box.top+(box.height-height)/2;
    } else if (sidebar && current.classList.contains("brand")) {
      x=box.left+6; y=box.bottom+6;
    } else if (sidebar && right+gap+width+edge<=vw) {
      x=right+gap;y=box.top+(box.height-height)/2;
    } else if (y+height>vh-edge && box.top>height+gap) y=box.top-height-gap;
    tip.style.left=Math.round(Math.max(edge,Math.min(vw-width-edge,x)))+"px";
    tip.style.top=Math.round(Math.max(edge,Math.min(vh-height-edge,y)))+"px";
  }
  function show() {
    if (!current?.isConnected || !current.getClientRects().length || current.closest("[hidden],[inert]")) {
      release();return;
    }
    const text=label();
    if (!text || current.matches('[aria-expanded=true]:not(.brand)')) {hide();return;}
    tip.textContent=text;
    if (!visible) {
      const host = current.closest("dialog[open]") || document.body;
      host.append(tip);
      if (topLayer) tip.showPopover();
      const ids=(current.getAttribute("aria-describedby")||"").split(/\s+/).filter(Boolean);
      current.setAttribute("aria-describedby",[...new Set([...ids,tip.id])].join(" "));
      visible=true;
      removal.observe(document.body,{childList:true,subtree:true});
    }
    position();
  }
  function enter(event, keyboard=false) {
    const element = event.target;
    if (!(element instanceof Element) || event.pointerType==="touch" || event.buttons ||
        element.closest('[inert], [role=tooltip], option, [contenteditable=true]')) return;
    const target = element.closest(targetSelector);
    if (target===current) return;
    release();
    if (!target || target===document.body || target===document.documentElement) return;
    current=target;title=target.getAttribute("title");
    // Suppress only the browser tooltip while this control owns the pointer.
    // Other controls, option metadata, form values and stored titles are untouched.
    if (title) current.setAttribute("title","");
    watcher.observe(current,{attributes:true,attributeFilter:["title","data-hint","aria-label","aria-expanded"]});
    if (!label()) {release();return;}
    const quick=lastClose && performance.now()-lastClose<350;
    timer=setTimeout(show,keyboard?100:quick?110:360);
  }
  document.addEventListener("pointerover",e=>enter(e),true);
  document.addEventListener("pointerout",e=>{
    if (current && current.contains(e.target) && (!(e.relatedTarget instanceof Node) || !current.contains(e.relatedTarget))) release();
  },true);
  document.addEventListener("focusin",e=>{
    if (e.target.matches(":focus-visible")) enter(e,true);
  },true);
  document.addEventListener("focusout",e=>{if (current?.contains(e.target)) release();},true);
  document.addEventListener("keydown",e=>{if (e.key==="Escape" && visible) {
    hide();e.preventDefault();e.stopPropagation();
  }else hide();},true);
  for (const type of ["pointerdown","scroll","input","close","cancel","dragstart"]) {
    document.addEventListener(type,hide,true);
  }
  window.addEventListener("resize",hide);
  window.addEventListener("blur",release);
  window.addEventListener("pagehide",release);
})();
