/* The top document owns live, same-origin pages. Switching never reloads a view. */
(() => {
  'use strict';
  if (window !== window.top || document.querySelector('.shell').inert) return;

  const home = { id: 1, win: window };
  const pages = [home];
  let active = home, nextId = 2, loading = false, locked = false;
  const labels = {
    '工作台页面': 'Workspace pages', '新建页面': 'New page',
    '新建独立窗口': 'New window', '关闭页面': 'Close page',
    '主页签': 'Main tab', '进行中': 'In progress',
    '页面加载失败，请重试。': 'Could not load the page. Try again.',
    '无法打开独立窗口，请检查弹窗权限。': 'Could not open a window. Check popup permissions.',
    '此页有未保存的内容或正在进行的任务。仍要关闭吗？':
      'This page has unsaved work or a running task. Close it anyway?',
  };
  const icons = {
    add: 'M5 12h14M12 5v14',
    pop: 'M13 4h7v7M20 4l-9 9M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5',
    close: 'M6 6l12 12M18 6 6 18',
  };
  function titleFor(page) {
    const doc = page.win.document;
    const location = doc.querySelector('#view-title .crumb-current');
    const section = doc.querySelector('.nav-item[aria-current=page] span:nth-child(2)');
    return location?.textContent.trim() || section?.textContent.trim() || 'ShirOS';
  }

  function notify(message) {
    const w = active.win;
    w.ShirosFeedback.show(w.ShirosI18n.message(message), w.document.querySelector('.main-area'));
  }

  async function openWindow(privateSpace = false) {
    if (locked) return;
    try {
      if (window.pywebview?.api || window.chrome?.webview) {
        await window.pywebview.api.open_workspace_window(privateSpace);
        return;
      }
      // Same-origin windows inherit a copy of sessionStorage at creation.
      // Sever the opener immediately. No token goes through a URL or message.
      const child = window.open(privateSpace ? '/private-space' : '/', '_blank',
        'popup,width=1160,height=800,resizable=yes');
      if (!child) throw new Error('popup-blocked');
      child.opener = null;
    } catch {
      notify('无法打开独立窗口，请检查弹窗权限。');
    }
  }

  function iconButton(doc, label, glyph) {
    const button = doc.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.dataset.hint = label;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', icons[glyph]);
    svg.append(path);
    button.append(svg);
    return button;
  }

  function draw(focus = false) {
    if (locked) return;
    const { bar, win } = active, doc = win.document;
    const t = source => String(win.ShirosI18n.message(source));
    const list = doc.createElement('div');
    list.className = 'workspace-tab-list';
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-label', t('工作台页面'));
    list.addEventListener('wheel', event => {
      if (event.ctrlKey || event.deltaX || list.scrollWidth <= list.clientWidth) return;
      event.preventDefault();
      list.scrollLeft += event.deltaY;
    }, { passive: false });
    const hadFocus = bar.contains(doc.activeElement);
    let selected;
    for (const page of pages) {
      const item = doc.createElement('div');
      item.className = 'workspace-tab';
      item.dataset.pageId = page.id;
      item.classList.toggle('is-active', page === active);
      item.classList.toggle('is-busy', page.busy);
      const tab = doc.createElement('button');
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(page === active));
      tab.tabIndex = page === active ? 0 : -1;
      tab.textContent = page.title;
      const number = doc.createElement('span');
      number.className = 'workspace-tab-number';
      number.textContent = page.id;
      tab.prepend(number);
      const name = [page.id, page.title, page === home && t('主页签'), page.busy && t('进行中')]
        .filter(Boolean).join(' · ');
      tab.setAttribute('aria-label', name);
      tab.dataset.hint = name;
      tab.onclick = () => select(page, true);
      tab.onkeydown = event => {
        const index = pages.indexOf(page), count = pages.length;
        const next = { ArrowLeft: (index + count - 1) % count,
          ArrowRight: (index + 1) % count, Home: 0, End: count - 1 };
        if (Object.hasOwn(next, event.key)) {
          event.preventDefault();
          select(pages[next[event.key]], true);
        } else if (event.key === 'Delete') {
          event.preventDefault();
          close(page);
        }
      };
      if (page === active) selected = tab;
      item.append(tab);
      if (page !== home) {
        const remove = iconButton(doc, t('关闭页面') + ' · ' + page.id, 'close');
        remove.className = 'workspace-tab-close';
        remove.onclick = () => close(page);
        item.onauxclick = event => { if (event.button === 1) close(page); };
        item.append(remove);
      }
      list.append(item);
    }
    const add = iconButton(doc, t('新建页面'), 'add');
    add.id = 'workspace-tab-new';
    add.disabled = loading;
    add.onclick = () => openPage();
    const pop = iconButton(doc, t('新建独立窗口'), 'pop');
    pop.id = 'workspace-window-new';
    pop.onclick = () => openWindow();
    bar.classList.toggle('is-single', pages.length === 1);
    bar.replaceChildren(list, add, pop);
    selected?.parentElement.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (focus || hadFocus) (selected?.offsetWidth ? selected : add).focus({ preventScroll: true });
  }

  function select(page, focus = false) {
    if (locked || !pages.includes(page)) return;
    active = page;
    const shell = document.querySelector('.shell');
    shell.inert = active !== home;
    shell.classList.toggle('workspace-inactive', shell.inert);
    for (const other of pages) {
      if (!other.frame) continue;
      other.frame.inert = other !== active;
      other.frame.classList.toggle('workspace-inactive', other.frame.inert);
    }
    page.win.focus();
    draw(focus);
  }

  function close(page) {
    if (locked || page === home || !pages.includes(page)) return;
    // Removing an iframe bypasses the browser's normal beforeunload prompt.
    // Ask the existing editor, attachment and conversation guards first.
    const canClose = page.win.dispatchEvent(new page.win.Event('beforeunload', { cancelable: true }));
    if (!canClose && !active.win.confirm(String(active.win.ShirosI18n.message(
      '此页有未保存的内容或正在进行的任务。仍要关闭吗？')))) return;
    const index = pages.indexOf(page);
    pages.splice(index, 1);
    page.observer.disconnect();
    // Hidden bars also own click handlers. Drop their references to this page.
    for (const other of pages)
      other.bar.querySelector('[data-page-id="' + page.id + '"]')?.remove();
    page.frame.remove();
    select(page === active ? pages[Math.min(index, pages.length - 1)] : active, true);
  }

  function openPage(view = 'conversation') {
    if (loading || locked) return;
    const source = active;
    loading = true;
    active.bar.querySelector('#workspace-tab-new').disabled = true;
    const frame = document.createElement('iframe');
    frame.className = 'workspace-page workspace-inactive';
    frame.inert = true;
    frame.title = 'ShirOS';
    frame.src = '/workspace-page';
    frame.addEventListener('load', () => {
      loading = false;
      const win = frame.contentWindow;
      if (locked || !frame.contentDocument || !win?.ShirosNavigation ||
          !win.document.querySelector('.topbar')) {
        frame.remove();
        if (!locked) {
          draw();
          notify('页面加载失败，请重试。');
        }
        return;
      }
      const page = { id: nextId++, frame, win };
      pages.push(page);
      bind(page);
      // A modal or another tab opened while the page loaded keeps its focus.
      const foreground = active === source && !source.win.document.querySelector('dialog[open]');
      if (foreground) select(page);
      if (view !== 'conversation') win.ShirosNavigation.showView(view, { root: true });
      else if (foreground) win.document.querySelector('#ai-query')?.focus({ preventScroll: true });
    }, { once: true });
    document.body.append(frame);
  }

  function lockAll() {
    locked = true;
    for (const page of pages) {
      const doc = page.win.document;
      doc.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
      doc.querySelector('.shell').inert = true;
      doc.querySelector('#locked-screen').classList.remove('hidden');
    }
    active.win.document.querySelector('#locked-screen').focus();
  }

  function bind(page) {
    const { win } = page, doc = win.document;
    win.ShirosI18n.register(labels);
    page.bar = doc.createElement('div');
    page.bar.className = 'workspace-tabs';
    doc.querySelector('.topbar .top-actions').before(page.bar);
    const screen = doc.querySelector('#locked-screen');
    const stop = doc.querySelector('#ai-stop');
    const update = () => {
      if (locked) return;
      if (!screen.classList.contains('hidden')) { lockAll(); return; }
      const title = titleFor(page), busy = !!stop && !stop.hidden;
      if (title === page.title && busy === page.busy) return;
      Object.assign(page, { title, busy });
      if (page.frame) page.frame.title = title;
      draw();
    };
    page.observer = new win.MutationObserver(update);
    page.observer.observe(screen, { attributes: true, attributeFilter: ['class'] });
    page.observer.observe(doc.querySelector('#view-title'),
      { childList: true, subtree: true, characterData: true });
    if (stop) page.observer.observe(stop, { attributes: true, attributeFilter: ['hidden'] });
    if (page.frame) {
      const connect = () => {
        if (!page.frame.isConnected) return;
        win.pywebview = { api: window.pywebview.api };
        win.dispatchEvent(new win.Event('pywebviewready'));
      };
      if (window.pywebview?.api) connect();
      else if (window.chrome?.webview) window.addEventListener('pywebviewready', connect, { once: true });
    }
    const openFromNav = event => {
      const button = event.target.closest('#workspace-sidebar .nav-item[data-view]');
      if (!button || button.disabled || button.hidden || event.shiftKey || event.altKey) return;
      if (!(event.button === 1 || (event.button === 0 && (event.ctrlKey || event.metaKey)))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      openPage(button.dataset.view);
    };
    doc.addEventListener('click', openFromNav, true);
    doc.addEventListener('auxclick', openFromNav, true);
    doc.querySelector('#private-space-open').addEventListener('click', event => {
      if (pages.length === 1 && !loading) return;
      event.stopImmediatePropagation();
      openWindow(true);
    }, true);
    doc.addEventListener('shiros-locale-changed', () => { if (page === active) draw(); });
    win.addEventListener('resize', () => {
      if (page === active) page.bar.querySelector('.workspace-tab.is-active')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    win.addEventListener('storage', event => {
      if (event.key === 'shiros-locale' && win.ShirosI18n.language !== event.newValue)
        doc.dispatchEvent(new win.CustomEvent('shiros-language-select',
          { detail: { language: event.newValue } }));
    });
    update();
  }

  bind(home);
})();
