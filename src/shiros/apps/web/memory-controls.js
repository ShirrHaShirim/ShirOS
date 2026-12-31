/* Small controls shared by the memory list and its nested readers. */
(() => {
  'use strict';
  const panes = new Map();
  let frame = 0;
  const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg>';
  function refresh() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      for (const [pane, button] of panes) {
        if (!pane.isConnected) { button.remove(); panes.delete(pane); visible.unobserve(pane); size.unobserve(pane); continue; }
        const box = pane.getBoundingClientRect();
        const parent = pane.closest('.detail-panel');
        const clip = parent && parent !== pane ? parent.getBoundingClientRect() : {top: 0, bottom: innerHeight};
        const bottom = Math.min(box.bottom, clip.bottom, innerHeight);
        button.hidden = pane.scrollTop < 240 || !pane.getClientRects().length || box.width < 55 || bottom - Math.max(box.top, clip.top) < 55;
        if (!button.hidden) {
          button.style.left = `${Math.min(box.right, innerWidth) - 46}px`;
          button.style.top = `${bottom - 43}px`;
        }
      }
    });
  }
  const visible = new IntersectionObserver(refresh), size = new ResizeObserver(refresh);
  function scrollTop(pane, label) {
    if (!pane || panes.has(pane)) return;
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'memory-back-top memory-icon-button'; button.hidden = true;
    button.title = label; button.setAttribute('aria-label', label);
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 11l6-6 6 6M12 5v14"/></svg>';
    button.onclick = () => pane.scrollTo({top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    panes.set(pane, button); document.body.append(button); visible.observe(pane); size.observe(pane); refresh();
  }
  function fitReader(panel, signal) {
    const fit = () => {
      const header = panel.querySelector('.detail-header');
      const height = Math.max(70, Math.min(560, panel.clientHeight * .62, panel.clientHeight - (header?.offsetHeight || 0) - 205));
      panel.style.setProperty('--memory-reader-height', `${Math.floor(height)}px`);
    };
    const observer = new ResizeObserver(fit); observer.observe(panel);
    const header = panel.querySelector('.detail-header'); if (header) observer.observe(header);
    signal.addEventListener('abort', () => observer.disconnect(), {once: true}); fit();
  }
  document.addEventListener('scroll', refresh, {capture: true, passive: true});
  window.addEventListener('resize', refresh);
  new MutationObserver(records => { if (records.some(r => r.removedNodes.length)) refresh(); })
    .observe(document.body, {childList: true, subtree: true});
  for (const context of ['memory', 'library']) {
    const button = document.getElementById(`${context}-sidebar-toggle`);
    const layout = document.querySelector(`.${context}-layout`);
    button.innerHTML = icon;
    button.onclick = () => {
      const collapsed = layout.classList.toggle('memory-sidebar-collapsed');
      document.getElementById(button.getAttribute('aria-controls')).inert = collapsed;
      button.setAttribute('aria-expanded', String(!collapsed));
      const label = collapsed ? '展开记忆列表' : '收起记忆列表';
      button.title = label; button.setAttribute('aria-label', label); refresh();
    };
    scrollTop(document.getElementById(`${context}-list`), '记忆列表回到顶部');
    scrollTop(document.getElementById(`${context}-detail`), '详情回到顶部');
  }
  scrollTop(document.getElementById('tag-tree'), '标签目录回到顶部');
  window.ShirosMemoryControls = {scrollTop, fitReader, refresh};
})();
