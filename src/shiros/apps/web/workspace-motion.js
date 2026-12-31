/* Single-choice controls share one moving highlight. Keep the application in
   charge of selection, navigation, fetching and focus, including full redraws. */
(() => {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const easing = 'cubic-bezier(.22,.75,.21,1)';
  const moving = new WeakMap(), active = new Set();
  const selected = ':scope > button:is([aria-current=page],[aria-selected=true],[aria-pressed=true],[aria-checked=true],.active,.is-current)';
  const canMove = () => !reduced.matches && typeof Element.prototype.animate === 'function';

  function animate(node, name, frames, duration, extra = {}) {
    const animation = node.animate(frames, {id: 'workspace-' + name, duration, easing, ...extra});
    active.add(animation);
    const done = () => active.delete(animation);
    animation.finished.then(done, done);
    return animation;
  }

  function reveal(node, direction = 1) {
    if (!canMove() || !node?.getClientRects().length) return;
    for (const effect of node.getAnimations()) {
      if (effect.id === 'workspace-content') effect.cancel();
    }
    animate(node, 'content', [
      {opacity: .42, translate: (direction * 10) + 'px 0'},
      {opacity: 1, translate: '0 0'},
    ], 225);
  }

  function position(group, button) {
    // Keep the coordinates local, including wrapped rows, scrolling and the
    // border of the containing block. A moving parent then carries both ends.
    const origin = group.getBoundingClientRect(), box = button.getBoundingClientRect();
    return {
      x: box.left - origin.left + group.scrollLeft - group.clientLeft,
      y: box.top - origin.top + group.scrollTop - group.clientTop,
      width: box.width, height: box.height
    };
  }

  function snapshot(group, button = group.querySelector(selected)) {
    const index = Array.prototype.indexOf.call(group.children, button);
    const flight = moving.get(group);
    if (flight) {
      // Sample the eased position instead of jumping to the destination of the
      // interrupted animation. Also works if the next render removes the group.
      const t = flight.animation.effect.getComputedTiming().progress ?? 0;
      const box = {};
      for (const key of ['x', 'y', 'width', 'height']) {
        box[key] = flight.from[key] + t * (flight.to[key] - flight.from[key]);
      }
      return {index, box, moving: true};
    }
    return {index, box: button?.getClientRects().length ? position(group, button) : null};
  }

  function slide(group, before) {
    const button = group.querySelector(selected);
    if (!canMove() || !button?.getClientRects().length ||
        !window.KeyframeEffect || !('pseudoElement' in KeyframeEffect.prototype)) return;
    const index = Array.prototype.indexOf.call(group.children, button);
    if (!before.moving && index === before.index) return;
    moving.get(group)?.stop();
    group.dataset.motionTrack = getComputedStyle(group).position === 'static' ? 'relative' : 'existing';
    // Resolve the final theme values with the old background transitions off.
    const style = getComputedStyle(button), after = getComputedStyle(button, '::after');
    const to = position(group, button);
    const from = before.box || {...to, x: to.x + to.width * .22, width: to.width * .56};
    const line = group.matches('.kb-nav-tabs,.st-nav,#sections') && after.display !== 'none' && after.content !== 'none';
    const paint = {
      backgroundColor: line ? after.backgroundColor : style.backgroundColor,
      borderRadius: line ? after.borderRadius : style.borderRadius,
      borderWidth: line ? '0px' : style.borderWidth,
      borderColor: style.borderColor, boxShadow: style.boxShadow
    };
    // Retain full button coordinates for a reversal, even when painting only
    // the underline. Applying its inset to the saved rectangle would compound.
    const frame = box => {
      const inset = line ? parseFloat(after.left) || 0 : 0;
      const height = line ? parseFloat(after.height) || 2 : box.height;
      const y = box.y + box.height - height - (line ? parseFloat(after.bottom) || 0 : 0);
      return {
        ...paint, transform: 'translate(' + (box.x + inset) + 'px,' + y + 'px)',
        width: Math.max(1, box.width - inset * 2) + 'px', height: height + 'px'
      };
    };
    button.dataset.motionTarget = '';
    const animation = animate(group, 'indicator', [
      {...frame(from), opacity: before.box ? 1 : 0}, {...frame(to), opacity: 1}
    ], 310, {pseudoElement: '::before', fill: 'both'});
    const stop = () => {
      if (moving.get(group)?.animation !== animation) return;
      moving.delete(group);
      animation.cancel();
      delete button.dataset.motionTarget;
      // Commit the native selected paint before restoring hover transitions.
      if (button.isConnected) void button.offsetWidth;
      delete group.dataset.motionTrack;
    };
    moving.set(group, {animation, from, to, stop});
    animation.finished.then(stop, stop);
  }

  // Only mutually exclusive groups belong here. The composer, membership
  // toggles, ratings and multi-selects have their own interaction models.
  const artResults = '.film-work-grid,.lit-work-grid,.visual-work-grid,.art-people-grid,.art-work-grid';
  const groups = new Map([
    ['.segmented', '#library-list'], ['#sections', '#items'], ['.sia-options'],
    ['.people-filters', '#library-list'], ['.journal-filters', '#journal-recent-list'],
    ['.finance-browse', '.finance-ledger-list'], ['.finance-templates'],
    ['.settings-navigation'], ['.theme-choices'], ['.appearance-presets'], ['.appearance-segmented'],
    ['.knowledge-tabs'], ['.knowledge-publication-mode'], ['.files-view-switch', '#files-list'],
    ['.kb-nav-tabs', '#kb-active-panel'], ['.kbl-ask-tiers', '.kbl-ask-mode-hint'],
    ['.kg-segments'], ['.kl-route-list'], ['.ls-modules'], ['.lr-controls'],
    ['.lean-info-tabs', '.lean-output-body'], ['.sl-bk-nav', '.sl-bk-body'],
    ['.sl-tabs', '.sl-output'], ['.sl-checks', '.sl-detail'], ['.sl-math-examples'],
    ['.sl-bk-actions', '.sl-sp-view'], ['.sl-br-methods'], ['.st-examples'],
    ['.cy-tabs', '.cy-body'], ['.ax-tabs', '.ax-results'], ['.st-nav', '.st-gridbox'],
    ['.art-library-tabs', artResults], ['.art-collection-nav', artResults],
    ['.lit-status-tabs', artResults], ['.film-status-tabs', artResults],
    ['#music-tabs'], ['.art-state-tabs'], ['.music-profile-tabs'], ['.music-collections'],
    ['.music-listening-period-tabs', '.music-listening-period-rows'],
    ['.taxonomy-tabs', '.taxonomy-manager'], ['.native-desk header nav'], ['.nd-account']
  ]);
  // These rails persist across views. They can also be changed by history,
  // keyboard shortcuts or links inside a workspace, without a tab click.
  for (const group of document.querySelectorAll('#workspace-sidebar .nav,.personal-navigation')) {
    let prior = group.querySelector(selected);
    new MutationObserver(() => {
      const target = group.querySelector(selected);
      if (prior && target && prior !== target && canMove()) slide(group, snapshot(group, prior));
      prior = target;
    }).observe(group, {subtree: true, attributes: true, attributeFilter: ['aria-current']});
  }
  const selectors = [...groups.keys()];
  const groupSelector = selectors.join(',');
  const waiting = new Map();
  function prepare(event) {
    if (!canMove() || !(event.target instanceof Element)) return;
    const button = event.target.closest('button');
    if (!button || button.disabled || !button.parentElement?.matches(groupSelector)) return;
    const group = button.parentElement;
    const selector = selectors.find(key => group.matches(key));
    if (!button.matches('[aria-selected],[aria-pressed],[aria-checked],[aria-current],[data-kb-tab],.taxonomy-tab')) return;
    const before = snapshot(group);
    if (event.type === 'click' && button === group.querySelector(selected)) return;
    const scope = group.closest('.view,dialog,#space') || group;
    const ordinal = [...scope.querySelectorAll(selector)].indexOf(group);
    waiting.get(selector)?.();
    // Some handlers swap a complete panel after an async read. Watch only
    // this interaction's workspace, and stop as soon as selection commits.
    const observer = new MutationObserver(() => {
      const next = group.isConnected ? group : scope.querySelectorAll(selector)[ordinal];
      const target = next?.querySelector(selected);
      if (!target?.getClientRects().length) return;
      const index = Array.prototype.indexOf.call(next.children, target);
      if (index === before.index) return;
      stop();
      slide(next, before);
      const content = groups.get(selector);
      const controlled = target.getAttribute('aria-controls');
      const panel = controlled ? document.getElementById(controlled) : content && scope.querySelector(content);
      if (!panel) return;
      const direction = index > before.index ? 1 : -1;
      const ready = () => panel.hasChildNodes() && panel.getAttribute('aria-busy') !== 'true';
      if (ready()) return reveal(panel, direction);
      const loaded = new MutationObserver(() => {
        if (!ready()) return;
        loaded.disconnect();
        clearTimeout(deadline);
        reveal(panel, direction);
      });
      loaded.observe(panel, {childList: true, attributes: true, attributeFilter: ['aria-busy']});
      const deadline = setTimeout(() => loaded.disconnect(), 3000);
    });
    const stop = () => {
      clearTimeout(timeout);
      observer.disconnect();
      waiting.delete(selector);
    };
    const timeout = setTimeout(stop, 2500);
    waiting.set(selector, stop);
    observer.observe(scope, {subtree: true, childList: true, attributes: true,
      attributeFilter: ['aria-pressed','aria-current','aria-selected','aria-checked','class']});
  }
  document.addEventListener('click', prepare, true);
  document.addEventListener('keydown', event => {
    if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key)) prepare(event);
  }, true);

  // Project selection replaces the entire catalog synchronously. Keep both
  // the shelf's vertical movement and each row's horizontal movement local.
  function project(root) {
    if (!canMove() || !root.querySelector('.kbl-shelf')) return;
    const rows = '.kbl-domain-strip,.kbl-sub-strip';
    const previous = [...root.querySelectorAll(rows)];
    const before = previous.map(row => snapshot(row));
    const depth = previous.findIndex(row => row.querySelector('[aria-current=page]'));
    const bounds = previous.map(row => row.getBoundingClientRect());
    const blocks = ['.kbl-search-tools','.kbl-controls','.kbl-shelf','.kbl-pins','.kbl-index'];
    const tops = blocks.map(key => root.querySelector(key)?.getBoundingClientRect().top);
    return () => {
      if (!canMove()) return;
      root.querySelectorAll(rows).forEach((row, i) => {
        const prior = before[i];
        if (!prior) return reveal(row);
        // The first selection on another level has no old pill in that row.
        // Translate the previous highlight into this row's coordinate system.
        const current = row.querySelector('[aria-current=page]');
        if (current && depth !== i && before[depth]?.box &&
            (!prior.box || row.children[prior.index] === current)) {
          const box = {...before[depth].box};
          box.x += bounds[depth].left - bounds[i].left;
          box.y += bounds[depth].top - bounds[i].top;
          slide(row, {box, index: -1});
        } else if (row.querySelector(selected)) slide(row, prior);
        else reveal(row);
      });
      blocks.forEach((key, i) => {
        const block = root.querySelector(key);
        if (!block?.getClientRects().length) return;
        const dy = tops[i] - block.getBoundingClientRect().top;
        if (Math.abs(dy) > 1 && Math.abs(dy) < innerHeight) {
          animate(block, 'layout', [{translate: '0 ' + dy + 'px'}, {translate: '0 0'}], 310);
        }
      });
      const banner = root.querySelector('.kbl-scope-banner');
      if (banner?.getClientRects().length) {
        const covered = Math.max(0, banner.getBoundingClientRect().bottom - tops[0]);
        if (covered) {
          animate(banner, 'banner', [
            {opacity: 0, clipPath: 'inset(0 0 ' + covered + 'px)'},
            {opacity: 1, clipPath: 'inset(0 0 0px)'}
          ], 310);
        } else reveal(banner);
      }
      reveal(root.querySelector('.kbl-epigraph figure'));
    };
  }
  reduced.addEventListener('change', () => {
    if (!reduced.matches) return;
    for (const stop of waiting.values()) stop();
    for (const animation of active) animation.cancel();
  });
  window.ShirosWorkspaceMotion = {project, reveal};
})();
