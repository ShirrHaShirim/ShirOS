/* Shared lightweight transitions and delayed, layout-neutral request feedback. */
(() => {
  'use strict';
  const pending = new WeakMap(), animations = new WeakMap();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  function enter(node) {
    if (!node || reduced.matches || !node.animate) return;
    animations.get(node)?.cancel();
    animations.set(node, node.animate([
      {opacity: .94, transform: 'translateY(4px)'},
      {opacity: 1, transform: 'translateY(0)'}
    ], {duration: 160, easing: 'cubic-bezier(.2,.7,.3,1)'}));
  }
  async function request(url, options) {
    const host = document.querySelector('.view:not(.hidden)');
    let state;
    if (host) {
      state = pending.get(host);
      if (!state) {
        state = {count: 0, timer: null}; pending.set(host, state);
      }
      state.count++;
      if (state.count === 1) state.timer = setTimeout(() => {
        host.classList.add('shiros-ui-busy'); host.setAttribute('aria-busy', 'true');
      }, 120);
    }
    try { return await fetch(url, options); }
    finally {
      if (state && --state.count === 0) {
        clearTimeout(state.timer); host.classList.remove('shiros-ui-busy');
        host.removeAttribute('aria-busy');
      }
    }
  }

  // Preserve the work DOM while its detail track expands or collapses.
  function detailPanel(layout, trigger, createPanel, initiallyOpen = false) {
    const slot = document.createElement('div'), clip = document.createElement('div');
    slot.className = 'art-detail-slot'; clip.className = 'art-detail-clip';
    slot.id = 'art-detail-' + crypto.randomUUID();
    slot.append(clip);
    const existing = layout.querySelector(':scope > .film-detail-panel');
    if (existing) clip.append(existing);
    layout.append(slot); layout.classList.add('art-details-layout');
    let desired = !!initiallyOpen, disposed = false, timer = null, revision = 0;
    const ensure = () => { if (!clip.firstElementChild) clip.append(createPanel()); };
    const accessibility = () => {
      trigger.setAttribute('aria-expanded', String(desired));
      trigger.setAttribute('aria-controls', slot.id);
      slot.inert = !desired; slot.setAttribute('aria-hidden', String(!desired));
    };
    function finish(token) {
      if (disposed || token !== revision) return;
      clearTimeout(timer); timer = null;
      layout.classList.remove('is-details-moving');
      layout.dataset.detailsState = desired ? 'open' : 'closed';
      if (!desired) clip.replaceChildren();
    }
    function set(open) {
      open = !!open;
      if (disposed || !layout.isConnected || open === desired) return;
      clearTimeout(timer);
      if (!open && slot.contains(document.activeElement)) trigger.focus({preventScroll:true});
      if (open) ensure();
      // Establish the current track before applying the next target, including reversals.
      layout.getBoundingClientRect();
      desired = open; const token = ++revision;
      accessibility(); layout.classList.add('is-details-moving');
      layout.dataset.detailsState = desired ? 'opening' : 'closing';
      layout.classList.toggle('is-details-open', desired);
      if (reduced.matches) finish(token);
      else timer = setTimeout(() => finish(token), 330);
    }
    const preference = () => { if (reduced.matches) finish(revision); };
    reduced.addEventListener('change', preference);
    if (desired) ensure();
    layout.classList.toggle('is-details-open', desired);
    layout.dataset.detailsState = desired ? 'open' : 'closed';
    accessibility();
    return {set, dispose() {
      disposed = true; revision++; clearTimeout(timer);
      reduced.removeEventListener('change', preference);
    }};
  }
  window.ShirosMotion = {enter, request, detailPanel};
})();
