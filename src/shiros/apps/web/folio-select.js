/* Keep native controls in forms and in the tab order. Render only the open list. */
(() => {
  'use strict';
  let openList = null;
  let sequence = 0;
  const english = () => document.documentElement.lang.startsWith('en');

  function single(select) {
    return select instanceof HTMLSelectElement && !select.multiple && select.size <= 1 &&
      !select.hidden && select.isConnected && !select.matches(':disabled') && select.getClientRects().length > 0;
  }

  function label(select) {
    if (select.hasAttribute('aria-label')) return select.getAttribute('aria-label');
    const ids = select.getAttribute('aria-labelledby')?.split(/\s+/) || [];
    const names = ids.map(id => document.getElementById(id)?.textContent.trim()).filter(Boolean);
    if (names.length) return names.join(' ');
    return Array.from(select.labels || [], element => {
      const copy = element.cloneNode(true);
      copy.querySelectorAll('select, button, input, textarea').forEach(node => node.remove());
      return copy.textContent.trim();
    }).filter(Boolean).join(' ') || select.title || (english() ? 'Options' : '选项');
  }

  function show(select) {
    openList?.close();
    const menu = document.createElement('div');
    menu.id = 'folio-options-' + ++sequence;
    menu.className = 'folio-menu';
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', label(select));
    menu.dir = getComputedStyle(select).direction;
    if (menu.showPopover) menu.setAttribute('popover', 'manual');
    const host = select.closest('dialog, [popover]') || document.body;
    const attrs = ['aria-expanded', 'aria-controls', 'aria-activedescendant'];
    const previous = attrs.map(name => select.getAttribute(name));
    const controller = new AbortController();
    const { signal } = controller;
    const observer = new MutationObserver(render);
    // A field can scroll behind its own pane while its rect is still inside the viewport.
    const visibility = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) close();
    });
    let rows = [];
    let enabled = [];
    let active;
    let selected;
    let prefix = '';
    let lastKey = 0;
    let geometry;
    let frame;
    openList = { select, close, keydown };

    function close() {
      if (signal.aborted) return;
      openList = null;
      controller.abort();
      observer.disconnect();
      visibility.disconnect();
      cancelAnimationFrame(frame);
      menu.remove();
      attrs.forEach((name, i) => {
        if (previous[i] === null) select.removeAttribute(name);
        else select.setAttribute(name, previous[i]);
      });
    }

    function reveal() {
      if (!active) return;
      const top = active.row.offsetTop;
      const bottom = top + active.row.offsetHeight;
      if (top < menu.scrollTop + 5) menu.scrollTop = top - 5;
      else if (bottom > menu.scrollTop + menu.clientHeight - 5) menu.scrollTop = bottom - menu.clientHeight + 5;
    }

    function highlight(entry, scroll = true) {
      if (active) delete active.row.dataset.active;
      active = entry;
      if (!active) {
        select.removeAttribute('aria-activedescendant');
        return;
      }
      active.row.dataset.active = 'true';
      select.setAttribute('aria-activedescendant', active.row.id);
      if (scroll) reveal();
    }

    function render() {
      if (!single(select)) return close();
      const contents = document.createDocumentFragment();
      rows = [];
      selected = select.selectedIndex;
      let lastGroup;
      for (const option of select.options) {
        const group = option.closest('optgroup');
        if (option.hidden || group?.hidden) continue;
        if (group && group !== lastGroup) {
          const title = document.createElement('div');
          title.className = 'folio-option-group';
          title.textContent = group.label;
          title.setAttribute('role', 'presentation');
          contents.append(title);
        }
        lastGroup = group;
        const row = document.createElement('div');
        row.className = 'folio-option';
        row.dataset.row = String(rows.length);
        row.id = menu.id + '-' + rows.length;
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(option.selected));
        if (group) row.setAttribute('aria-label', group.label + ' · ' + option.label);
        if (option.matches(':disabled')) row.setAttribute('aria-disabled', 'true');
        row.textContent = option.label || '　';
        if (option.title) row.title = option.title;
        contents.append(row);
        rows.push({ row, option });
      }
      if (!rows.length) {
        const empty = document.createElement('div');
        empty.className = 'folio-option-group';
        empty.textContent = english() ? 'No options' : '暂无选项';
        contents.append(empty);
      }
      menu.replaceChildren(contents);
      enabled = rows.filter(item => !item.row.hasAttribute('aria-disabled'));
      highlight(enabled.find(item => item.option.selected) || enabled[0], false);
      geometry = null;
      position();
    }

    function position() {
      const box = select.getBoundingClientRect();
      const viewport = window.visualViewport;
      const x = viewport?.offsetLeft || 0;
      const y = viewport?.offsetTop || 0;
      const w = viewport?.width || innerWidth;
      const h = viewport?.height || innerHeight;
      if (!box.width || !box.height || box.bottom <= y || box.top >= y + h ||
          box.right <= x || box.left >= x + w) return close();
      const next = [box.left, box.top, box.width, box.height, x, y, w, h].join();
      if (next === geometry) return;
      geometry = next;
      const margin = 8;
      const gap = 7;
      const width = Math.max(1, w - margin * 2);
      menu.style.minWidth = Math.min(width, Math.max(box.width, 178)) + 'px';
      menu.style.maxWidth = Math.min(width, Math.max(box.width, 388)) + 'px';
      const left = menu.dir === 'rtl' ? box.right - menu.offsetWidth : box.left;
      const dialogRect = host instanceof HTMLDialogElement ? host.getBoundingClientRect() : null;
      const bottomLimit = dialogRect ? Math.min(y + h - margin, dialogRect.bottom - 6) : y + h - margin;
      const topLimit = dialogRect ? Math.max(y + margin, dialogRect.top + 6) : y + margin;
      const below = bottomLimit - box.bottom - gap;
      const above = box.top - gap - topLimit;
      const maxMenuHeight = 336;
      const needed = Math.min(maxMenuHeight, menu.scrollHeight + 2);
      const down = below >= Math.min(220, needed) || below >= above;
      const avail = down ? (y + h - margin - box.bottom - gap) : (box.top - gap - y - margin);
      menu.style.maxHeight = Math.min(maxMenuHeight, h - 2 * margin, Math.max(80, avail)) + 'px';
      const top = down ? box.bottom + gap : box.top - gap - menu.offsetHeight;
      menu.style.top = Math.max(y + margin, Math.min(top, y + h - margin - menu.offsetHeight)) + 'px';
      menu.style.left = Math.max(x + margin, Math.min(left, x + w - margin - menu.offsetWidth)) + 'px';
      menu.dataset.placement = down ? 'below' : 'above';
      reveal();
    }

    // Watch layout shifts and silent script assignments only while the menu is visible.
    function follow() {
      if (!single(select) || !menu.isConnected || document.activeElement !== select ||
          (menu.showPopover && !menu.matches(':popover-open'))) return close();
      if (selected !== select.selectedIndex) render();
      else position();
      if (!signal.aborted) frame = requestAnimationFrame(follow);
    }

    function choose(entry) {
      if (!entry || !single(select) || entry.option.closest('select') !== select ||
          entry.option.matches(':disabled') || entry.option.hidden || entry.option.closest('optgroup')?.hidden) return;
      close();
      if (entry.option.selected) return;
      select.selectedIndex = entry.option.index;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function keydown(event) {
      const { key } = event;
      if (key === 'Tab') return close();
      event.preventDefault();
      event.stopPropagation();
      if (key === 'Escape' || key === 'F4' || (event.altKey && key === 'ArrowUp')) return close();
      if (event.altKey && key === 'ArrowDown') return;
      if (key === 'Enter' || key === ' ') return choose(active);
      if (!enabled.length) return;
      const index = enabled.indexOf(active);
      const count = enabled.length;
      const jump = Math.max(1, Math.floor(menu.clientHeight / active.row.offsetHeight) - 1);
      const next = (index + 1) % count;
      const prev = (index + count - 1) % count;
      const moves = {
        Home: 0, End: count - 1,
        ArrowDown: next, ArrowUp: prev,
        ArrowRight: menu.dir === 'rtl' ? prev : next, ArrowLeft: menu.dir === 'rtl' ? next : prev,
        PageUp: Math.max(0, index - jump), PageDown: Math.min(count - 1, index + jump),
      };
      if (Object.hasOwn(moves, key)) {
        prefix = '';
        return highlight(enabled[moves[key]]);
      }
      const now = performance.now();
      const letter = key.toLocaleLowerCase();
      prefix = now - lastKey > 750 || prefix === letter ? letter : prefix + letter;
      lastKey = now;
      for (let step = 0; step < count; step++) {
        const entry = enabled[(index + step + Number(prefix === letter)) % count];
        if (entry.option.label.trimStart().toLocaleLowerCase().startsWith(prefix)) return highlight(entry);
      }
    }

    function pointed(event) {
      const row = event.target.closest('.folio-option:not([aria-disabled])');
      return row && rows[Number(row.dataset.row)];
    }

    menu.addEventListener('mousedown', event => event.preventDefault());
    menu.addEventListener('pointermove', event => {
      const item = pointed(event);
      if (item && item !== active && event.pointerType !== 'touch') highlight(item, false);
    });
    menu.addEventListener('click', event => choose(pointed(event)));
    document.addEventListener('pointerdown', event => {
      if (event.target !== select && !menu.contains(event.target)) close();
    }, { capture: true, signal });
    window.addEventListener('blur', close, { signal });
    select.addEventListener('blur', close, { signal });
    host.addEventListener('close', close, { signal });
    host.append(menu);
    menu.showPopover?.();
    select.setAttribute('aria-expanded', 'true');
    select.setAttribute('aria-controls', menu.id);
    visibility.observe(select);
    observer.observe(select, { childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ['label', 'hidden', 'disabled', 'selected', 'multiple', 'size', 'title'] });
    render();
    if (!signal.aborted) frame = requestAnimationFrame(follow);
    return openList;
  }

  // The browser starts the system picker on mousedown. Click also covers label activation and touch.
  document.addEventListener('mousedown', event => {
    if (event.button !== 0 || !single(event.target)) return;
    event.preventDefault();
    event.target.focus({ preventScroll: true });
  }, true);
  document.addEventListener('click', event => {
    if (event.button !== 0 || !single(event.target)) return;
    event.preventDefault();
    if (openList?.select === event.target) return openList.close();
    event.target.focus({ preventScroll: true });
    show(event.target);
  }, true);
  document.addEventListener('keydown', event => {
    if (!single(event.target) || event.isComposing || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    const toggle = ['Enter', ' ', 'F4'].includes(event.key) || (event.altKey && event.key === 'ArrowDown');
    const horizontal = !event.altKey && ['ArrowLeft', 'ArrowRight'].includes(event.key);
    const move = horizontal || ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'].includes(event.key);
    const search = !event.altKey && event.key.length === 1;
    if (openList?.select === event.target) {
      if (toggle || move || search || ['Escape', 'Tab'].includes(event.key)) openList.keydown(event);
    } else if (toggle || move || search) {
      event.preventDefault();
      event.stopPropagation();
      const list = show(event.target);
      if (!toggle) list?.keydown(event);
    }
  }, true);
})();
