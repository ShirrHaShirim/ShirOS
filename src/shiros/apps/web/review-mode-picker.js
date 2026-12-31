/* Select-only combobox, shared by standalone controls and native select adapters. */
((root, factory) => {
  const picker = factory();
  if (typeof module === 'object' && module.exports) module.exports = picker;
  if (root) root.ShirosReviewModePicker = picker;
})(typeof window === 'undefined' ? null : window, () => {
  let sequence = 0;

  function create(config, environment = { document, window }) {
    const { document: doc, window: win } = environment;
    let options = config.options;
    const trigger = doc.createElement('button');
    const text = doc.createElement('span');
    const chevron = doc.createElement('span');
    const popup = doc.createElement('div');
    const id = `review-mode-menu-${++sequence}`;
    let value = config.value;
    let fallbackLabel = '';
    let disabled = Boolean(config.disabled);
    let opened = false;
    let active = Math.max(0, options.findIndex(option => option.value === value));
    let destroyed = false;
    let pointerWasOpen = false;
    let dialog = null;

    trigger.type = 'button';
    trigger.className = ['review-mode-picker', config.triggerClass].filter(Boolean).join(' ');
    if (config.library) trigger.dataset.reviewLibrary = config.library;
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-label', config.label);
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-controls', id);
    trigger.setAttribute('aria-expanded', 'false');
    text.className = 'review-mode-picker-label';
    chevron.className = 'review-mode-picker-chevron';
    chevron.setAttribute('aria-hidden', 'true');
    trigger.append(text, chevron);

    popup.id = id;
    popup.className = ['review-mode-menu', config.menuClass].filter(Boolean).join(' ');
    popup.setAttribute('role', 'listbox');
    popup.setAttribute('aria-label', config.label);
    popup.setAttribute('popover', 'auto');
    const nativePopover = typeof popup.showPopover === 'function';
    if (!nativePopover) {
      popup.removeAttribute('popover');
      popup.hidden = true;
    }

    let entries = [];
    let emptyNode = null;
    function populateEntries() {
      entries.forEach(row => row.remove());
      emptyNode?.remove();
      emptyNode = null;
      entries = options.map(makeEntry);
      if (!entries.length) {
        emptyNode = doc.createElement('div');
        emptyNode.className = 'folio-option-group';
        emptyNode.textContent = doc.documentElement?.lang?.startsWith('en') ? 'No options' : '暂无选项';
        popup.append(emptyNode);
      }
    }
    populateEntries();
    function makeEntry(option, index) {
      const row = doc.createElement('div');
      const name = doc.createElement('span');
      const check = doc.createElement('span');
      row.id = `${id}-${index}`;
      row.className = 'review-mode-option';
      row.setAttribute('role', 'option');
      row.tabIndex = -1;
      row.dataset.value = option.nativeValue ?? option.value;
      if (option.disabled) row.setAttribute('aria-disabled', 'true');
      name.textContent = option.label;
      check.textContent = '✓';
      check.className = 'review-mode-option-check';
      check.setAttribute('aria-hidden', 'true');
      row.append(name, check);
      row.addEventListener('pointerdown', event => event.preventDefault());
      row.addEventListener('pointermove', () => setActive(index));
      row.addEventListener('click', () => choose(index));
      popup.append(row);
      return row;
    }

    function paint() {
      text.textContent = options.find(option => option.value === value)?.label ?? fallbackLabel;
      trigger.disabled = disabled || !options.some(option => !option.disabled);
      entries.forEach((row, index) => {
        row.setAttribute('aria-selected', String(options[index].value === value));
        row.dataset.active = String(opened && index === active);
      });
    }

    function setActive(index) {
      if (!opened || disabled || !options[index] || options[index].disabled) return;
      active = index;
      trigger.setAttribute('aria-activedescendant', entries[active].id);
      paint();
      entries[active].scrollIntoView({ block: 'nearest' });
    }

    function move(index, direction) {
      for (let count = 0; count < options.length; count++, index += direction) {
        const next = (index + options.length) % options.length;
        if (!options[next].disabled) { setActive(next); return; }
      }
    }

    function position() {
      if (!opened) return;
      const anchor = (config.anchorElement || trigger).getBoundingClientRect();
      const viewport = win.visualViewport;
      const width = viewport?.width || win.innerWidth;
      const height = viewport?.height || win.innerHeight;
      const offsetX = viewport?.offsetLeft || 0;
      const offsetY = viewport?.offsetTop || 0;
      const margin = 12;
      const gap = 7;
      if (anchor.bottom < offsetY + margin || anchor.top > offsetY + height - margin) {
        close(false);
        return;
      }
      const minW = Math.max(anchor.width, config.minWidth ?? 280);
      const maxW = Math.max(0, Math.min(config.maxWidth ?? 360, width - margin * 2));
      if (config.fitContent) {
        popup.style.width = 'max-content';
        popup.style.minWidth = `${Math.min(minW, maxW)}px`;
        popup.style.maxWidth = `${maxW}px`;
      } else {
        const fixedWidth = Math.max(0, Math.min(minW, width - margin * 2));
        popup.style.width = `${fixedWidth}px`;
      }
      const menuWidth = popup.offsetWidth || Math.max(0, Math.min(minW, width - margin * 2));
      const naturalHeight = Math.min(popup.scrollHeight || options.length * 46 + 16, config.maxHeight ?? Infinity);
      const below = offsetY + height - margin - anchor.bottom - gap;
      const above = anchor.top - offsetY - margin - gap;
      const useBelow = below >= Math.min(naturalHeight, 160) || below >= above;
      const room = Math.max(0, Math.min(height - margin * 2, useBelow ? below : above, config.maxHeight ?? Infinity));
      const menuHeight = Math.min(naturalHeight, room);
      const rtl = win.getComputedStyle?.(trigger).direction === 'rtl';
      const leftAligned = (config.align === 'start') !== rtl;
      const left = Math.max(offsetX + margin,
        Math.min(leftAligned ? anchor.left : anchor.right - menuWidth, offsetX + width - margin - menuWidth));
      const wantedTop = useBelow ? anchor.bottom + gap : anchor.top - gap - menuHeight;
      const top = Math.max(offsetY + margin,
        Math.min(wantedTop, offsetY + height - margin - menuHeight));
      popup.style.left = `${left}px`;
      popup.style.top = `${top}px`;
      popup.style.maxHeight = `${room}px`;
      popup.dataset.placement = useBelow ? 'below' : 'above';
    }

    function outside(event) {
      if (!trigger.contains(event.target) && !popup.contains(event.target)) close(false);
    }

    function observe(enabled) {
      const method = enabled ? 'addEventListener' : 'removeEventListener';
      doc[method]('pointerdown', outside, true);
      win[method]('resize', position);
      win[method]('scroll', position, true);
      win.visualViewport?.[method]('resize', position);
      win.visualViewport?.[method]('scroll', position);
    }

    function closed() {
      opened = false;
      trigger.setAttribute('aria-expanded', 'false');
      trigger.removeAttribute('aria-activedescendant');
      observe(false);
      paint();
    }

    function close(restoreFocus = true) {
      if (opened) {
        if (nativePopover) {
          if (popup.matches(':popover-open')) popup.hidePopover();
        } else popup.hidden = true;
        closed();
      }
      if (restoreFocus && !disabled && trigger.isConnected) trigger.focus();
    }

    function open() {
      if (trigger.disabled || destroyed || opened) return;
      dialog?.removeEventListener('close', dialogClosed);
      dialog = trigger.closest('dialog');
      (dialog || doc.body).append(popup);
      opened = true;
      active = Math.max(0, options.findIndex(option => option.value === value));
      if (nativePopover) popup.showPopover();
      else popup.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      position();
      if (!opened) return;
      move(active, 1);
      observe(true);
      dialog?.addEventListener('close', dialogClosed, { once: true });
    }

    function dialogClosed() {
      close(false);
      popup.remove();
    }

    function choose(index) {
      if (disabled || destroyed || !opened || !options[index] || options[index].disabled) return;
      const previous = value;
      value = options[index].value;
      paint();
      close(true);
      if (value === previous) return;
      // The caller retains all persistence/revision/error logic.
      const change = config.onChange?.(value);
      Promise.resolve(change).catch(() => {
        value = previous;
        paint();
      }).finally(() => {
        if (!destroyed && !disabled && trigger.isConnected && doc.activeElement === doc.body) {
          trigger.focus();
        }
      });
    }

    function destroy() {
      close(false);
      destroyed = true;
      dialog?.removeEventListener('close', dialogClosed);
      popup.remove();
    }

    trigger.addEventListener('pointerdown', () => { pointerWasOpen = opened; });
    trigger.addEventListener('click', () => {
      const wasOpen = pointerWasOpen;
      pointerWasOpen = false;
      if (wasOpen || opened) close(true);
      else open();
    });
    trigger.addEventListener('keydown', event => {
      if (disabled) return;
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        const wasOpen = opened;
        open();
        if (event.key === 'Home') move(0, 1);
        else if (event.key === 'End') move(options.length - 1, -1);
        else if (wasOpen) {
          const step = event.key === 'ArrowDown' ? 1 : -1;
          move(active + step, step);
        }
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (opened) choose(active);
        else open();
      } else if (event.key === 'Escape' && opened) {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      } else if (event.key === 'Tab') close(false);
    });
    popup.addEventListener('toggle', event => {
      if (event.newState === 'closed' && opened &&
          (!nativePopover || !popup.matches(':popover-open'))) closed();
    });
    paint();
    return {
      element: trigger,
      get value() { return value; },
      setValue(next) { value = next; paint(); },
      setDisabled(next) { disabled = Boolean(next); if (disabled) close(false); paint(); },
      sync(state) {
        const previousActive = options[active]?.value;
        const changed = state.options.length !== options.length || state.options.some((next, i) => {
          const prior = options[i];
          return next.value !== prior.value || next.nativeValue !== prior.nativeValue ||
            next.label !== prior.label || next.disabled !== prior.disabled;
        });
        if (changed) {
          options = state.options;
          populateEntries();
        }
        const previousValue = value;
        value = state.value;
        disabled = state.disabled;
        fallbackLabel = state.fallbackLabel;
        trigger.setAttribute('aria-label', state.label);
        popup.setAttribute('aria-label', state.label);
        paint();
        if (trigger.disabled) close(false);
        else if (opened && (changed || previousValue !== value)) {
          const target = previousValue !== value ? value : previousActive;
          move(Math.max(0, options.findIndex(option => option.value === target)), 1);
          position();
        }
      },
      close,
      destroy,
    };
  }

  function enhance(select, config = {}) {
    const doc = select.ownerDocument;
    const win = doc.defaultView;
    const wasHidden = select.hidden;
    function accessibleName() {
      const explicit = select.getAttribute('aria-label');
      if (explicit) return explicit;
      const ids = select.getAttribute('aria-labelledby')?.trim().split(/\s+/) || [];
      const referenced = ids.map(id => doc.getElementById(id)?.textContent.trim()).filter(Boolean).join(' ');
      if (referenced) return referenced;
      return Array.from(select.labels || [], label => {
        const copy = label.cloneNode(true);
        copy.querySelectorAll('select, button, input, textarea').forEach(control => control.remove());
        return copy.textContent.trim();
      }).filter(Boolean).join(' ');
    }
    function read() {
      const options = Array.from(select.options)
        .filter(option => !option.hidden && !option.closest('optgroup')?.hidden)
        .map(option => ({
          value: String(option.index), nativeValue: option.value, label: option.label,
          disabled: option.disabled || Boolean(option.closest('optgroup')?.disabled),
        }));
      return {
        options, value: String(select.selectedIndex), disabled: select.matches(':disabled'),
        fallbackLabel: select.selectedOptions[0]?.label || '',
        label: accessibleName(),
      };
    }
    const picker = create({
      ...config, ...read(),
      onChange(index) {
        select.selectedIndex = Number(index);
        select.dispatchEvent(new win.Event('change', {bubbles: true}));
        sync();
      },
    }, {document: doc, window: win});
    let destroyed = false;
    function sync() { if (!destroyed) picker.sync(read()); }
    const invalid = event => { event.preventDefault(); picker.element.focus(); };
    select.hidden = true;
    select.after(picker.element);
    select.addEventListener('change', sync);
    select.addEventListener('invalid', invalid);
    sync();
    return {
      element: picker.element, sync, close: () => picker.close(false),
      destroy() {
        if (destroyed) return;
        destroyed = true;
        select.removeEventListener('change', sync);
        select.removeEventListener('invalid', invalid);
        picker.destroy();
        picker.element.remove();
        select.hidden = wasHidden;
      },
    };
  }

  return { create, enhance };
});
