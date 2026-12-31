/* One visible monitor per saved connection. Draft keys are queried only on click. */
(() => {
  'use strict';
  const I = window.ShirosI18n, t = I.message;
  I.register({
    'DeepSeek 余额':'DeepSeek balance', '查询余额':'Check balance', '刷新余额':'Refresh balance',
    '充值 {0}':'Paid {0}', '赠送 {0}':'Granted {0}', '查询中…':'Checking…',
    '余额较低':'Low balance', '账户不可用':'Account unavailable', '余额明细':'Balance details',
    '可用余额已不超过 1 个货币单位':'Available balances are at or below 1 currency unit',
    '无法查询余额，请重试':'Balance unavailable. Try again.',
    '请检查 DeepSeek 密钥':'Check your DeepSeek key',
    '查询频繁，请稍后再试':'Too many requests. Try later.',
    '配置已更新，请重新打开':'Settings changed. Reopen to refresh.',
    '自动更新间隔约 1 分钟':'Updates about once a minute',
    '更新于 {0}':'Updated at {0}', '仅手动查询':'Manual refresh only'
  });
  const channels = new Map();
  const POLL = 65000;
  let current;

  function supported(provider, base) {
    return ['deepseek','compatible','custom','opencode'].includes(provider) &&
      /^https:\/\/api\.deepseek\.com(?:\/v1)?\/*$/.test(base || '');
  }
  function saved(state, profile) {
    const p = state?.settings.profiles[profile];
    return !!p && supported(p.provider, p.base || state.bases?.[p.provider]) &&
      !!(p.key_env || state.stored_keys?.includes(profile));
  }
  function element(tag, cls, copy) {
    const n = document.createElement(tag);
    n.className = cls;
    if (copy != null) I.text(n, copy);
    return n;
  }
  function queryError(code) {
    if (['balance.auth','key_unavailable'].includes(code)) return t('请检查 DeepSeek 密钥');
    if (code === 'balance.rate_limit') return t('查询频繁，请稍后再试');
    if (code === 'settings.changed') return t('配置已更新，请重新打开');
    return t('无法查询余额，请重试');
  }
  function view(compact, auto, refresh) {
    const host = element('section', 'model-balance'+(compact?' mb-compact':''));
    I.attribute(host, 'aria-label', t('DeepSeek 余额'));
    const row = element('div','mb-row'), name = element('span','mb-label',t('DeepSeek 余额'));
    const amount = element('strong','mb-amount');
    amount.setAttribute('aria-live','polite');
    const warning = element('span','mb-warning'), timestamp = element('time','mb-time');
    const details = element('div','mb-details'), reload = element('button','mb-refresh');
    reload.type = 'button';
    I.attribute(reload,'aria-label',t('刷新余额'));
    I.attribute(reload,'title',t('刷新余额'));
    reload.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 5v5h-5M4 19v-5h5"/><path d="M20 10a8.25 8.25 0 0 0-14.3-3.2M4 14a8.25 8.25 0 0 0 14.3 3.2"/></svg>';
    reload.onclick = refresh;
    const query = element('span','',t('查询余额'));
    reload.prepend(query);
    const toggle = element('button','mb-toggle');
    toggle.type = 'button';
    I.attribute(toggle,'aria-label',t('余额明细'));
    toggle.setAttribute('aria-expanded','false');
    toggle.onclick = () => {
      details.hidden = !details.hidden;
      toggle.setAttribute('aria-expanded',String(!details.hidden));
    };
    details.hidden = compact;
    if (compact) {
      toggle.append(name,amount);
      row.append(toggle);
    } else row.append(name,amount);
    row.append(warning,timestamp,reload);
    host.append(row,details);
    function draw(data, error, pending) {
      reload.disabled = pending;
      query.hidden = auto || pending || !!data || !!error;
      host.setAttribute('aria-busy',String(pending));
      toggle.disabled = !data?.balance_infos.length;
      details.replaceChildren();
      warning.replaceChildren();
      I.attribute(warning,'title','');
      timestamp.replaceChildren();
      if (!data) {
        timestamp.removeAttribute('datetime');
        I.attribute(timestamp,'title','');
        host.dataset.state = error?'error':'idle';
        I.text(amount, error || t(pending || auto?'查询中…':'仅手动查询'));
        return;
      }
      const items = data.balance_infos;
      const low = items.every(item => Number(item.total_balance) <= 1);
      const status = !data.is_available?'unavailable':low?'low':'ok';
      host.dataset.state = status;
      if (status !== 'ok') {
        I.text(warning,t(status==='low'?'余额较低':'账户不可用'));
        if (status === 'low') I.attribute(warning,'title',t('可用余额已不超过 1 个货币单位'));
      }
      amount.textContent = items.map(i => i.currency+' '+i.total_balance).join(' · ');
      for (const item of items) {
        const pair = element('span','mb-pair');
        if (items.length > 1) pair.append(element('b','',item.currency));
        pair.append(element('span','',t('充值 {0}',item.topped_up_balance)),
          element('span','',t('赠送 {0}',item.granted_balance)));
        details.append(pair);
      }
      const when = I.date(data.checked_at,{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
      timestamp.dateTime = data.checked_at;
      I.text(timestamp, when);
      I.attribute(timestamp,'title',I.join([t('更新于 {0}',I.date(data.checked_at)),t(auto?'自动更新间隔约 1 分钟':'仅手动查询')]));
    }
    return {host,draw};
  }
  function channel(key, profile, revision, getCatalog) {
    const listeners = new Set();
    let timer, controller, data, error, next = 0;
    const draw = () => listeners.forEach(item => item.draw(data,error,!!controller));
    const active = () => !document.hidden && [...listeners].some(item =>
      item.auto && item.visible && item.host.isConnected);
    function schedule() {
      clearTimeout(timer);
      if (controller || !active()) return;
      const remaining = next-Date.now();
      if (remaining <= 0) load(false);
      else timer = setTimeout(() => load(false),remaining);
    }
    async function load(force) {
      if (controller || (!force && !active())) return;
      clearTimeout(timer);
      controller = new AbortController();
      error = null;
      draw();
      try {
        const body = {profile,settings_revision:source.revision,force};
        if (getCatalog) body.catalog = getCatalog();
        const response = await fetch('/ui-api/assistant/balance',{
          method:'POST',cache:'no-store',signal:controller.signal,
          headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},
          body:JSON.stringify(body)
        });
        const result = await response.json();
        if (!response.ok || !Array.isArray(result.balance_infos) ||
            (!result.balance_infos.length && result.is_available !== false)) {
          error = queryError(result.detail || result.error);
          data = null;
        } else data = result;
      } catch {
        error = queryError();
        data = null;
      } finally {
        controller = null;
        next = Date.now()+POLL;
        draw();
        schedule();
      }
    }
    function add(item,signal) {
      listeners.add(item);
      item.draw(data,error,!!controller);
      const observer = new IntersectionObserver(([entry])=>{
        item.visible = entry.isIntersecting;
        schedule();
      });
      observer.observe(item.host);
      signal.addEventListener('abort',()=>{
        observer.disconnect();
        listeners.delete(item);
        if (!listeners.size) {
          controller?.abort();
          document.removeEventListener('visibilitychange',schedule);
          channels.delete(key);
        }
        schedule();
      },{once:true});
    }
    document.addEventListener('visibilitychange',schedule);
    const source = {add,profile,load,active,revision};
    return source;
  }
  // Prompt-only saves advance the revision without changing connections or keys.
  document.addEventListener('shiros:prompts-saved',({detail})=>{
    for (const source of channels.values()) {
      if (source.revision === detail.previous) source.revision = detail.revision;
    }
  });
  function panel({profile,revision,auto,signal,compact=false,getCatalog}) {
    // Never use a key, a key hash or an environment variable in a channel identifier.
    const key = getCatalog ? Symbol() : JSON.stringify([profile,revision]);
    if (!channels.has(key)) channels.set(key, channel(key,profile,revision,getCatalog));
    const source = channels.get(key);
    const item = view(compact,auto,()=>source.load(true));
    item.auto = auto;
    source.add(item,signal);
    return item.host;
  }
  function composer(driver,state,profile) {
    const revision = state?.settings_revision;
    if (current && current.profile === profile && current.revision === revision) return;
    current?.controller.abort();
    current?.host.remove();
    current = null;
    if (!profile || !saved(state,profile) || !state.settings.profiles[profile].enabled) return;
    const controller = new AbortController();
    const host = panel({profile,revision,auto:true,signal:controller.signal,compact:true});
    driver.closest('.ai-bar').after(host);
    current = {controller,host,profile,revision};
  }
  function refresh(profile) {
    for (const source of channels.values()) {
      if (source.profile === profile && source.active()) source.load(true);
    }
  }
  window.ShirosBalance = {composer,panel,saved,supported,refresh};
})();
