/* All retrieved text is rendered as text, never as markup. */
(() => {
  const ui = window.ShirosI18n.message;
  window.ShirosI18n.register({"综述审核":"Synthesis review","自动":"Automatic","人工":"Manual","领域综述与核心原则":"Domain syntheses and core principles"});
  'use strict';
  const $ = s => document.querySelector(s);
  const el = (tag, value = '', cls = '') => { const node = document.createElement(tag); window.ShirosI18n.text(node, value); node.className = cls; return node; };
  const labels = {queued:ui("等待整理"), claimed:ui("正在整理"), awaiting_review:ui("等待审核"), published:ui("已发布"), cancelled:ui("已取消")};
  const sections = {long_term:ui("长期信息"), current:ui("当前状态"), changes:ui("变化记录"), exceptions:ui("例外与边界"), unfinished:ui("未完成事项")};
  const reasons = {manual:ui("手动整理"), daily:ui("日常维护"), weekly:ui("每周回顾")};
  let domains = [], layers = [], jobs = [], offset = 0, jobTotal = null, deletionAvailable = false, refreshSequence = 0;
  let refreshController = null, detailController = null, lastRefresh = 0;
  window.ShirosI18n.register({
    '关闭提示':'Dismiss notification',
    '当前已发布':'Current published version','已发布 · 需要更新':'Published · needs update','候选已过期':'Stale candidate',
    '依赖已变化':'Dependencies changed',
    '依赖已变化，以下为当时发布的正文。':'Dependencies changed. The text below is the published historical version.',
    '历史修订':'Historical revision','更新于 {0}':'Updated {0}','暂无':'None','← 返回':'← Back',
    '综述正文':'Summary text','正文暂不可用':'Text unavailable','查看任务 →':'View task →',
    '候选尚未发布。阅读草稿与依据后，才可审核并发布。':'This candidate is unpublished. Read the draft and evidence before reviewing and publishing.',
    '建立更新任务':'Create update task','修订历史 · {0}':'Revision history · {0}','加载更多修订':'Load more revisions',
    '暂无历史修订':'No revision history','版本对照':'Compare versions','左侧修订':'Left revision','右侧修订':'Right revision',
    '依赖已过期或不可见，无法对照正文。':'Dependencies are stale or unavailable; text cannot be compared.',
    '内容相同':'Unchanged','有变化':'Changed','已发布任务的草稿':'Draft of published task',
    '草稿与基础修订对照':'Compare draft with base revision','基础修订 {0}':'Base revision {0}',
    '确认更新核心原则？这不会自动修改详细记录。':'Update core principles? Detailed records will remain unchanged.',
    '刷新状态':'Refresh status','综述已不可用':'Summary unavailable','返回列表并刷新状态。':'Return to the list and refresh.',
    '重试':'Retry','关联艺术档案':'Linked art archives','每个艺术门类只可关联一个领域。':'Each art type can be linked to one domain.',
    '保存领域设置':'Save domain settings','已关联：{0}':'Linked to: {0}','领域设置已保存。':'Domain settings saved.',
    '当前服务仅支持音乐关联。其他艺术门类需更新服务。':'This service supports music links only. Update the service for other art types.',
    '保存领域与所选艺术档案的关联？每个艺术门类只可关联一个领域。':'Save these art archive links? Each art type can be linked to one domain.',
    '基础修订 {0} · 更新于 {1}':'Base revision {0} · Updated {1}',
    '尚无已发布的核心原则':'No published core principles','尚无已发布的领域总结':'No published domain summary',
    '汇总领域总结中的共同原则。候选草稿需单独审核后发布。':'Shared principles from domain summaries. Candidate drafts require a separate review before publication.',
    '维护任务整理详细记录与关联艺术档案，草稿需审核后发布。':'Maintenance uses detailed records and linked art archives. Drafts require review before publication.',
    '修订历史':'Revision history','暂无历史修订':'No revision history','正在读取修订…':'Loading revision…',
    '正在读取草稿与依据…':'Loading draft and evidence…','修订读取失败':'Could not load revision',
    '音乐':'Music','文学':'Literature','影视':'Film & TV','绘画':'Painting','雕塑':'Sculpture','摄影':'Photography','建筑':'Architecture','戏剧':'Stage',
    '删除记录':'Delete record','取消并删除':'Cancel & delete','删除维护任务':'Delete maintenance task',
    '删除这条任务记录？已发布的综述和历史仍保留。':'Delete this task record? Published summaries and history will remain.',
    '取消并删除这条任务？未发布的草稿会随任务删除。':'Cancel and delete this task? Its unpublished draft will also be deleted.',
    '删除本页已结束任务':'Delete completed tasks on this page','删除本页的 {0} 条已结束任务？已发布的综述和历史仍保留。':'Delete {0} completed tasks on this page? Published summaries and history will remain.',
    '确认删除':'Delete','运行中，请先取消任务':'Running: cancel this task first','任务删除尚未接通':'Task deletion is not connected yet',
    '任务状态已变化，请刷新后重试。':'The task changed. Refresh and try again.','删除未完成，请重试。':'Could not delete. Please retry.',
    '当前身份不能删除这条任务。':'You cannot delete this task.','已删除 {0} 条任务记录':'Deleted {0} task records',
    '任务已删除，列表刷新失败，请刷新页面。':'The task was deleted, but the list could not refresh. Reload the page.',
    '任务取消后可以删除记录。':'You can delete the record after cancelling the task.',
    '这条任务已不存在，请刷新列表。':'This task is no longer available. Refresh the list.',
    '当前后端尚未支持任务删除。':'The current backend does not support task deletion yet.',
  });
  const taskErrors={
    'knowledge.job_changed':ui('任务状态已变化，请刷新后重试。'),
    'knowledge.job_running':ui('运行中，请先取消任务'),
    'knowledge.job_not_found':ui('这条任务已不存在，请刷新列表。'),
    'permission.denied':ui('当前身份不能删除这条任务。'),
  };
  const pageSize = 20;
  const headers = () => ({'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token') || ''});
  async function api(action, payload = {}, signal) {
    const response = await window.ShirosMotion.request('/ui-api/knowledge/' + action, {method:'POST', headers:headers(), body:JSON.stringify(payload), signal});
    const data = await response.json(); if (!response.ok) throw Object.assign(new Error(data.error || ui("暂时无法获取数据")),{code:data.error,status:response.status}); return data;
  }
  let messageTimer = null, messageEpoch = 0;
  function clearMessage() {
    clearTimeout(messageTimer); messageTimer = null;
    $('#knowledge-message').replaceChildren(); $('#knowledge-message').classList.remove('is-error');
  }
  function showMessage(message, error = false, epoch = messageEpoch) {
    if (epoch !== messageEpoch || $('#knowledge-view').classList.contains('hidden')) return;
    clearMessage();
    const notice = $('#knowledge-message'), copy = el('span',message,'knowledge-message-copy');
    const close = el('button','×','knowledge-message-close'); close.type = 'button';
    window.ShirosI18n.attribute(close,'aria-label',ui('关闭提示'));
    close.onclick = clearMessage; notice.classList.toggle('is-error',error); notice.append(copy,close);
    messageTimer = setTimeout(clearMessage,error ? 10000 : 5000);
  }
  document.addEventListener('shiros-knowledge-close',() => {
    messageEpoch++; clearMessage(); refreshSequence++; routeSequence++;
    refreshController?.abort(); refreshController = null;
    detailController?.abort(); detailController = null;
    $('#knowledge-refresh').disabled = false; $('#knowledge-view').setAttribute('aria-busy','false');
  });
  async function run(fn) {
    const epoch = messageEpoch;
    try { await fn(); } catch (error) { if(error.name !== 'AbortError')showMessage(ui("操作未完成：{0}", error.message),true,epoch); }
  }
  function selection(target, items, empty) {
    const selected = target.value; target.replaceChildren();
    if (!items.length) { const option = el('option', empty); option.value = ''; target.append(option); }
    for (const item of items) { const option = el('option', item.name); option.value = item.id; target.append(option); }
    if (items.some(x => x.id === selected)) target.value = selected;
    target.disabled = !items.length;
  }
  const nameOf = head => head?.layer === 'L0' ? ui("核心原则") : domains.find(d => d.id === head?.domain_key)?.name || ui("领域总结");
  const date = value => value && !Number.isNaN(Date.parse(value)) ? window.ShirosI18n.date(value, {timeZone:'Asia/Shanghai',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}) : '';
  function cardHeading(title, category, status, stateClass = '') {
    const heading = el('div', '', 'knowledge-card-heading'), info = el('div', '', 'knowledge-card-title');
    info.append(el('p', category, 'eyebrow'), el('h3', title));
    heading.append(info, el('span', status, 'knowledge-badge ' + stateClass));
    return heading;
  }
  function empty(title, copy) { const node = el('div', '', 'knowledge-empty'); node.append(el('span', '◇', 'knowledge-empty-mark'), el('h3', title), el('p', copy)); return node; }
  function body(node, value) {
    for (const [key, title] of Object.entries(sections)) {
      if (value?.[key] == null) continue;
      const section = el('section', '', 'knowledge-prose');
      section.append(el('h4', title), el('p', typeof value[key] === 'string' ? value[key] : JSON.stringify(value[key], null, 2))); node.append(section);
    }
  }
  function technical(title, value) {
    const detail = el('details', '', 'knowledge-technical'); detail.append(el('summary', title), el('pre', JSON.stringify(value, null, 2))); return detail;
  }
  const artNames = {music:'音乐',literature:'文学',film:'影视',painting:'绘画',sculpture:'雕塑',photography:'摄影',architecture:'建筑',stage:'戏剧'};
  let supportedArtTypes = ['music'], route = null, routeSequence = 0;
  const overview = $('#knowledge-view .knowledge-workspace');
  const detailPage = el('section', '', 'knowledge-detail'); detailPage.id = 'knowledge-detail'; detailPage.hidden = true;
  $('#knowledge-view').append(detailPage);
  const overviewPosition = {workspace:0, layers:0, jobs:0, focus:null};
  const preview = value => Object.values(value || {}).filter(x => typeof x === 'string').join(' ').replace(/\s+/g,' ').slice(0,180);
  const latest = item => item.versions?.find(v => v.revision === item.revision);
  function statusOf(item) { return !item.revision ? ui('尚未建立') : item.stale ? ui('已发布 · 需要更新') : ui('当前已发布'); }
  const unpublishedTitle = item => item.layer === 'L0' ? ui('尚无已发布的核心原则') : ui('尚无已发布的领域总结');
  const unpublishedCopy = item => item.layer === 'L0'
    ? ui('汇总领域总结中的共同原则。候选草稿需单独审核后发布。')
    : ui('维护任务整理详细记录与关联艺术档案，草稿需审核后发布。');
  function openCard(title, category, status, stateClass, copy, updated, onOpen) {
    const card = el('button', '', 'knowledge-card knowledge-open-card'); card.type = 'button';
    card.append(cardHeading(title, category, status, stateClass), el('p',copy,'knowledge-card-preview'));
    const meta = el('div','','knowledge-card-meta');
    meta.append(el('span',ui('更新于 {0}',date(updated) || ui('暂无'))), el('span',ui('查看详情 →'),'knowledge-card-link'));
    card.append(meta); card.onclick = () => run(onOpen); return card;
  }
  function renderLayers() {
    const list = $('#knowledge-layers'); list.replaceChildren();
    for (const item of layers) {
      const version = latest(item), pending = item.pending;
      const card = openCard(nameOf(item), item.layer === 'L0' ? ui('核心原则') : ui('领域总结'), statusOf(item),
        item.stale ? 'is-stale' : item.revision ? 'is-current' : '',
        preview(version?.body) || (item.revision ? ui('依赖已过期或不可见，正文暂不展示。') : unpublishedCopy(item)),
        pending?.updated_at || version?.created_at, () => navigate({kind:'layer',id:item.id,revision:item.revision}));
      card.dataset.headId = item.id;
      if (pending) card.append(el('span',pending.stale ? ui('候选已过期') : labels[pending.state] || pending.state,'knowledge-badge is-pending knowledge-card-pending'));
      list.append(card);
    }
    if (!layers.length) list.append(empty(ui('暂无综述'), ui('启用领域后建立维护任务。')));
    window.ShirosI18n.text($('#knowledge-synthesis-count'), layers.length);
  }
  function rememberScroll() {
    if (route) {
      route = {...route, scroll:detailPage.querySelector('.knowledge-detail-scroll')?.scrollTop || 0};
      syncKnowledgeBreadcrumbs();
    } else {
      overviewPosition.workspace = overview.scrollTop;
      overviewPosition.layers = $('#knowledge-layers').scrollTop; overviewPosition.jobs = $('#knowledge-jobs').scrollTop;
      overviewPosition.focus = document.activeElement?.closest('[data-head-id],[data-job-id]')?.dataset || null;
    }
  }
  async function navigate(next) {
    rememberScroll();
    await showRoute(next);
  }
  function back() {
    rememberScroll();
    return window.ShirosNavigation.back();
  }
  function action(label, fn, cls = 'secondary-button') {
    const button = el('button',label,cls); button.type = 'button'; button.onclick = () => run(fn); return button;
  }
  async function enqueueHead(item) {
    const epoch = messageEpoch;
    const result = await api('enqueue',{layer:item.layer,domain_id:item.layer === 'L1' ? item.domain_key : null,request_id:crypto.randomUUID()});
    showMessage(result.state === 'unchanged' ? ui('没有变化，无需新修订。') : ui('维护任务已建立，等待授权客户端整理与提交草稿。'),false,epoch);
    await refresh();
  }
  function comparison(node, before, after, beforeLabel, afterLabel) {
    node.replaceChildren();
    if (!before || !after) { node.append(el('p',ui('依赖已过期或不可见，无法对照正文。'),'knowledge-notice')); return; }
    for (const [key,title] of Object.entries(sections)) {
      const block = el('section','','knowledge-comparison-section');
      block.append(el('h4',title),el('span',before[key] === after[key] ? ui('内容相同') : ui('有变化'),'knowledge-caption'));
      const pair = el('div','','knowledge-comparison-pair');
      for (const [label,value] of [[beforeLabel,before[key]],[afterLabel,after[key]]]) {
        const column = el('div'); column.append(el('h5',label),el('p',value || ui('暂无'),'knowledge-evidence-text')); pair.append(column);
      }
      block.append(pair); node.append(block);
    }
  }
  function renderLayerDetail(content,item) {
    const versions = item.versions || [], version = versions.find(v => v.revision === route.revision) || (item.selectedVersion?.revision === route.revision ? item.selectedVersion : null);
    const badges = el('div','','knowledge-detail-actions');
    badges.append(el('span',route.revision === item.revision ? statusOf(item) : ui('历史修订'),'knowledge-badge ' + (version?.stale || item.stale ? 'is-stale' : 'is-current')));
    if (version) badges.append(el('span',ui('修订 {0} · {1}',version.revision,date(version.created_at)),'knowledge-caption'));
    content.append(badges);
    if (version?.body && (version.stale || item.stale))
      content.append(el('p',ui('依赖已变化，以下为当时发布的正文。'),'knowledge-notice'));
    if (item.pending) {
      const notice = el('div','','knowledge-pending-callout');
      notice.append(el('strong',item.pending.stale ? ui('候选已过期') : labels[item.pending.state] || item.pending.state),
        el('p',ui('候选尚未发布。阅读草稿与依据后，才可审核并发布。')),
        action(item.pending.state === 'awaiting_review' ? ui('阅读并审核 →') : ui('查看任务 →'),() => navigate({kind:'job',id:item.pending.id,headId:item.id})));
      content.append(notice);
    }
    const prose = el('section','','knowledge-full-body'); prose.append(el('h3',ui('综述正文')));
    if (version?.body) body(prose,version.body);
    else prose.append(empty(item.revision ? ui('正文暂不可用') : unpublishedTitle(item),item.revision ? ui('依赖已过期或不可见，正文暂不展示。') : unpublishedCopy(item)));
    if (!item.revision || item.stale) {
      const actions = el('div','','knowledge-body-actions');
      actions.append(action(!item.revision ? (item.layer === 'L0' ? ui('建立核心原则候选') : ui('建立领域维护任务')) : ui('建立更新任务'),() => enqueueHead(item)));
      prose.append(actions);
    }
    content.append(prose);
    if (!item.revision) {
      const future = el('section','','knowledge-revisions'); future.append(el('h3',ui('修订历史')),el('p',ui('暂无历史修订'),'knowledge-history-empty'));
      content.append(future); return;
    }
    const historySection = el('section','','knowledge-revisions'); historySection.append(el('h3',ui('修订历史 · {0}',item.version_count ?? versions.length)));
    const historyList = el('div','','knowledge-revision-cards');
    for (const v of versions) {
      const card = openCard(ui('修订 {0}',v.revision),nameOf(item),v.stale ? ui('依赖已变化') : v.revision === item.revision ? statusOf(item) : ui('历史修订'),v.stale ? 'is-stale' : v.revision === item.revision ? 'is-current' : 'is-history',
        preview(v.body) || ui('依赖已过期或不可见，正文暂不展示。'),v.created_at,() => navigate({kind:'layer',id:item.id,revision:v.revision}));
      card.dataset.revision = v.revision; historyList.append(card);
    }
    historySection.append(historyList);
    if (versions.length < (item.version_count || 0)) {
      const more = action(ui('加载更多修订'),async () => {
        more.disabled = true; const sequence = routeSequence;
        try {
          const packet = await api('versions',{id:item.id,offset:versions.length,limit:20},detailController?.signal);
          if (sequence !== routeSequence) return;
          if (packet.stale !== item.stale || packet.revision !== item.revision) { await refresh(); return; }
          item.versions = [...versions,...packet.items]; item.version_count = packet.total;
          const scroll = detailPage.querySelector('.knowledge-detail-scroll').scrollTop;
          await showRoute({...route,scroll},false);
        } finally { more.disabled = false; }
      }); historySection.append(more);
    }
    if (!versions.length) historySection.append(el('p',ui('暂无历史修订'),'knowledge-caption'));
    content.append(historySection);
    if (versions.length > 1) {
      const compare = el('section','','knowledge-compare'), controls = el('div','','knowledge-compare-controls');
      compare.append(el('h3',ui('版本对照')));
      const selectors = [el('select'),el('select')];
      selectors.forEach((select,index) => {
        const label = el('label',index ? ui('右侧修订') : ui('左侧修订'));
        for (const v of versions) { const option = el('option',ui('修订 {0}',v.revision)); option.value = v.revision; select.append(option); }
        select.value = String(index ? versions[0].revision : versions[1].revision); label.append(select); controls.append(label);
      });
      const output = el('div','','knowledge-comparison');
      const update = () => comparison(output,...selectors.map(select => versions.find(v => v.revision === Number(select.value))?.body),...selectors.map(select => ui('修订 {0}',select.value)));
      selectors.forEach(select => select.onchange = update); update(); compare.append(controls,output); content.append(compare);
    }
  }
  async function inspect(job,content,sequence,signal) {
    const data = await api('evidence',{id:job.id},signal); if (sequence !== routeSequence) return;
    const state = data.state || job.state, item = layers.find(x => x.id === job.head_id);
    content.append(el('span',labels[state] || state,'knowledge-badge state-' + state),el('p',ui('基础修订 {0} · {1}',data.base_revision ?? job.base_revision,date(job.updated_at || job.created_at)),'knowledge-caption'));
    if (data.stale) { content.append(empty(ui('候选已过期'),ui('当前候选不可审核。请重新建立维护任务。'))); if(item)content.append(action(ui('建立更新任务'),() => enqueueHead(item))); return; }
    const draft = el('section','','knowledge-draft'); draft.append(el('h3',state === 'published' ? ui('已发布任务的草稿') : ui('综述草稿')));
    if (data.draft) body(draft,data.draft); else draft.append(empty(ui('草稿尚未提交'),ui('等待授权客户端提交草稿。')));
    content.append(draft);
    if (data.draft && item) {
      const compare = el('section','','knowledge-compare'); compare.append(el('h3',ui('草稿与基础修订对照')));
      const output = el('div'); comparison(output,item.versions?.find(v => v.revision === data.base_revision)?.body,data.draft,ui('基础修订 {0}',data.base_revision),ui('综述草稿'));
      compare.append(output); content.append(compare);
    }
    const evidence = el('section','','knowledge-evidence'); evidence.append(el('h3',ui('依据与来源 · {0}',data.total || 0)));
    const list = el('div'), feedback = el('p','','knowledge-notice'); feedback.setAttribute('role','status'); let loaded = 0;
    const more = action(ui('加载更多依据'),async () => {
      more.disabled = true;
      try { const packet = await api('evidence',{id:job.id,offset:loaded},signal); if(sequence !== routeSequence)return; if(packet.stale || packet.state && packet.state !== state) await showRoute(route,false); else appendEvidence(packet); }
      catch(error) { if(error.name !== 'AbortError' && sequence === routeSequence)window.ShirosI18n.text(feedback,ui('依据加载失败：{0}',error.message)); }
      finally { more.disabled = false; }
    });
    function appendEvidence(packet) {
      for (const item of packet.items || []) {
        const detail = el('details','','knowledge-evidence-item');
        detail.append(el('summary',item.title || (item.layer ? nameOf(item) : item.name) || ui('来源记录')));
        if (item.text) detail.append(el('p',item.text,'knowledge-evidence-text'));
        if (item.versions?.[0]?.body) body(detail,item.versions[0].body);
        detail.append(technical(ui('来源详情'),item)); list.append(detail);
      }
      loaded += (packet.items || []).length; more.hidden = loaded >= (packet.total || 0);
    }
    appendEvidence(data); evidence.append(list,more); content.append(evidence,technical(ui('整理进度与依赖详情'),{progress:data.progress,dependencies:data.dependencies}));
    const footer = el('footer','','knowledge-detail-review'); footer.append(el('p',ui('发布前请核对来源、变化、例外与未完成事项。')));
    if (state === 'awaiting_review' && data.can_publish !== false) {
      const approve = action(ui('审核并发布'),async () => {
        if (!confirm(data.layer === 'L0' ? ui('确认更新核心原则？这不会自动修改详细记录。') : ui('确认这份综述准确保留变化、例外和未完成事项，并发布新修订？'))) return;
        approve.disabled = true;
        try { await api('publish',{id:job.id,layer:data.layer,expected_revision:data.base_revision,confirm:data.layer === 'L0'}); await refresh(); }
        catch(error) { window.ShirosI18n.text(feedback,ui('发布未完成：{0}',error.message)); }
        finally { approve.disabled = false; }
      },'primary-button'); footer.append(approve);
    }
    content.append(feedback,footer);
  }
  function syncKnowledgeBreadcrumbs() {
    if ($('#knowledge-view')?.classList.contains('hidden')) return;
    const isJobsTab = $('#knowledge-tab-jobs')?.getAttribute('aria-selected') === 'true';
    const tabKey = isJobsTab ? 'jobs' : 'synthesis';
    const currentRoute = route ? { ...route } : null;
    if (!currentRoute) {
      window.ShirosNavigation?.setCrumbs(
        [
          { label: '维护', onClick: () => showOverview(tabs[0]) },
          ...(isJobsTab ? [{label:'维护任务'}] : []),
        ],
        {
          key: `view:knowledge:tab:${tabKey}`,
          restore: async () => {
            await window.ShirosNavigation.showView('knowledge', {tab:tabKey});
          },
        },
      );
      return;
    }
    const item = layers.find(x => x.id === (currentRoute.kind === 'layer' ? currentRoute.id : currentRoute.headId));
    const itemName = item ? {label:nameOf(item),raw:true} : {label:currentRoute.kind === 'job' ? '任务详情' : '综述详情'};
    const crumbs = [
      { label: '维护', onClick: () => showOverview(tabs[0]) },
      ...(currentRoute.kind === 'job' ? [{label:'维护任务', onClick:()=>showOverview(tabs[1])}] : []),
      {
        ...itemName,
        onClick: currentRoute.kind === 'layer' && currentRoute.revision && item
          ? () => navigate({ kind: 'layer', id: item.id })
          : null,
      },
    ];
    if (currentRoute.kind === 'layer' && currentRoute.revision) {
      crumbs.push({ label: '修订 {0}', args: [currentRoute.revision] });
    }
    window.ShirosNavigation?.setCrumbs(crumbs, {
      key: `view:knowledge:${currentRoute.kind}:${currentRoute.id}:${currentRoute.revision || ''}`,
      restore: async () => {
        await window.ShirosNavigation.showView('knowledge', {tab:currentRoute.kind === 'job' ? 'jobs' : 'synthesis', route:currentRoute});
      },
    });
  }

  function showOverview(tab) {
    selectTab(tab, false);
    return showRoute(null);
  }

  async function showRoute(next,focus = true) {
    detailController?.abort();
    const controller = next ? new AbortController() : null; detailController = controller;
    route = next; const sequence = ++routeSequence;
    $('#knowledge-view').classList.toggle('is-reading',!!route); overview.hidden = !!route; detailPage.hidden = !route;
    syncKnowledgeBreadcrumbs();
    if (!route) {
      detailPage.replaceChildren();
      overview.scrollTop = overviewPosition.workspace;
      $('#knowledge-layers').scrollTop = overviewPosition.layers; $('#knowledge-jobs').scrollTop = overviewPosition.jobs;
      if(focus){const data=overviewPosition.focus; const card=data?.headId ? [...$('#knowledge-layers').children].find(n=>n.dataset.headId===data.headId) : data?.jobId ? [...$('#knowledge-jobs').children].find(n=>n.dataset.jobId===data.jobId)?.querySelector('button') : null; card?.focus({preventScroll:true});}
      return;
    }
    const item = layers.find(x => x.id === (route.kind === 'layer' ? route.id : route.headId));
    const header = el('header','','knowledge-detail-heading'), title = el('h2',item ? nameOf(item) : ui('维护任务'));
    title.tabIndex = -1; title.id = 'knowledge-detail-title';
    const copy = el('div'); copy.append(el('p',route.kind === 'job' ? ui('维护任务') : ui('综述与修订'),'eyebrow'),title);
    header.append(action(ui('← 返回'),back),copy,action(ui('刷新状态'),refresh));
    const content = el('div','','knowledge-detail-scroll'); content.tabIndex = 0; content.setAttribute('role','region'); content.setAttribute('aria-labelledby',title.id);
    detailPage.replaceChildren(header,content);
    if (route.kind === 'layer' && item) {
      if (route.revision && !item.versions?.some(v=>v.revision===route.revision)) {
        content.append(el('p',ui('正在读取修订…'),'knowledge-caption')); content.setAttribute('aria-busy','true');
        if(focus)title.focus({preventScroll:true});
        try {
          const packet = await api('versions',{id:item.id,offset:Math.max(0,item.revision-route.revision),limit:1},controller.signal);
          if(sequence!==routeSequence)return;
          if(packet.stale!==item.stale || packet.revision!==item.revision){await refresh();return;}
          item.selectedVersion=packet.items.find(v=>v.revision===route.revision);
        } catch(error) { if(sequence===routeSequence){content.replaceChildren(empty(ui('修订读取失败'),error.message),action(ui('重试'),()=>showRoute(route)));} return; }
        finally {content.setAttribute('aria-busy','false');}
        content.replaceChildren();
      }
      renderLayerDetail(content,item);
    }
    else if (route.kind === 'job') {
      const job = jobs.find(x => x.id === route.id) || {...item?.pending,id:route.id,head_id:item?.id};
      const loading = el('p',ui('正在读取草稿与依据…'),'knowledge-caption'); content.append(loading); content.setAttribute('aria-busy','true');
      if(focus)title.focus({preventScroll:true});
      try { await inspect(job,content,sequence,controller.signal); }
      catch(error) { if(sequence===routeSequence)content.append(empty(ui('暂时无法获取数据'),error.message),action(ui('重试'),()=>showRoute(route))); }
      finally { loading.remove(); content.setAttribute('aria-busy','false'); }
    } else content.append(empty(ui('综述已不可用'),ui('返回列表并刷新状态。')));
    if(sequence===routeSequence){
      content.scrollTop=route?.scroll || 0;
      if(focus && document.activeElement !== title)title.focus({preventScroll:true});
    }
  }
  function removeJobs(selected) {
    if(!deletionAvailable||!selected.length||selected.some(job=>job.state==='claimed'||job.can_delete===false))return;
    const active=selected.some(job=>!['published','cancelled'].includes(job.state));
    const dialog=el('dialog','','knowledge-delete-dialog'),form=el('form'),title=el('h2',ui('删除维护任务'));
    title.id='knowledge-delete-title';dialog.setAttribute('aria-labelledby',title.id);
    const copy=selected.length>1?ui('删除本页的 {0} 条已结束任务？已发布的综述和历史仍保留。',selected.length):ui(active?'取消并删除这条任务？未发布的草稿会随任务删除。':'删除这条任务记录？已发布的综述和历史仍保留。');
    form.append(title,el('p',copy));
    if(selected.length===1)form.append(el('p',nameOf(layers.find(head=>head.id===selected[0].head_id)),'knowledge-caption'));
    const feedback=el('p','','knowledge-delete-feedback');feedback.setAttribute('role','status');
    const actions=el('div','','knowledge-delete-actions'),cancel=el('button',ui('取消'),'secondary-button'),submit=el('button',ui('确认删除'),'danger-button');
    cancel.type='button';cancel.onclick=()=>dialog.close();submit.type='submit';actions.append(cancel,submit);form.append(feedback,actions);dialog.append(form);
    const request={ids:selected.map(job=>job.id),expected:selected.map(job=>({id:job.id,state:job.state,updated_at:job.updated_at})),cancel_active:active,confirm:true,request_id:crypto.randomUUID()};
    form.onsubmit=async event=>{
      event.preventDefault();if(submit.disabled)return;submit.disabled=cancel.disabled=true;let removed=false;
      const epoch = messageEpoch;
      try{
        const result=await api('delete',request);removed=true;dialog.close();
        try{await refresh();showMessage(ui('已删除 {0} 条任务记录',result.deleted),false,epoch);}
        catch(error){showMessage(ui('任务已删除，列表刷新失败，请刷新页面。'),true,epoch);}
      }catch(error){
        if(['knowledge.job_changed','knowledge.job_not_found'].includes(error.code)){
          dialog.close();await run(refresh);showMessage(taskErrors[error.code],true,epoch);
        }else window.ShirosI18n.text(feedback,taskErrors[error.code]||ui([404,405,501].includes(error.status)?'当前后端尚未支持任务删除。':'删除未完成，请重试。'));
      }finally{if(!removed){submit.disabled=cancel.disabled=false;}}
    };
    dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();cancel.focus();
  }
  const jobCleanup=el('button',ui('删除本页已结束任务'),'knowledge-text-button');jobCleanup.type='button';
  $('#knowledge-jobs-panel .knowledge-section-heading').append(jobCleanup);
  function renderJobs() {
    const container = $('#knowledge-jobs'); container.replaceChildren(); const filter = $('#knowledge-job-filter').value;
    const visible = jobs.filter(job => filter === 'all' || (filter === 'active' ? !['published','cancelled'].includes(job.state) : job.state === filter));
    for (const job of visible) {
      const card = el('article', '', 'knowledge-card knowledge-job');
      card.dataset.jobId=job.id;
      const head = layers.find(x => x.id === job.head_id);
      const top = cardHeading(nameOf(job.layer ? job : head), reasons[job.reason] || job.reason, labels[job.state] || job.state, 'state-' + job.state);
      const readCard = action('',() => navigate({kind:'job',id:job.id,headId:job.head_id}),'knowledge-job-open');
      readCard.append(top,el('p',head?.pending?.id===job.id ? head.pending.preview || labels[job.state] : labels[job.state],'knowledge-card-preview'),el('p',ui('基础修订 {0} · 更新于 {1}',job.base_revision,date(job.updated_at || job.created_at)),'knowledge-caption knowledge-card-meta')); card.append(readCard);
      const actions = el('div', '', 'knowledge-job-actions'), read = el('button', job.state === 'awaiting_review' ? ui("阅读并审核 →") : ui("查看详情 →"), 'secondary-button'); read.onclick = () => run(() => navigate({kind:'job',id:job.id,headId:job.head_id})); actions.append(read);
      if (!['published','cancelled'].includes(job.state)) { const cancel = el('button', ui("取消"), 'knowledge-text-button'); cancel.onclick = () => run(async () => { if (confirm(ui("取消此维护任务？已保存的记录和审计仍保留。"))) { await api('cancel', {id:job.id}); await refresh(); } }); actions.append(cancel); }
      const remove=el('button',ui(['published','cancelled'].includes(job.state)?'删除记录':'取消并删除'),'knowledge-task-delete');remove.type='button';
      remove.disabled=!deletionAvailable||job.can_delete===false||job.state==='claimed';remove.onclick=()=>removeJobs([job]);actions.append(remove);
      if(job.state==='claimed')card.append(el('p',ui('运行中，请先取消任务'),'knowledge-task-hint'));
      card.append(actions); container.append(card);
    }
    if (!visible.length) container.append(empty(filter === 'all' ? ui("暂无维护任务") : ui("本页没有这类任务"), filter === 'all' ? ui("选择领域并建立维护任务。") : ui("切换筛选或翻页查看。")));
    window.ShirosI18n.text($('#knowledge-jobs-count'), visible.length);
    const finished=visible.filter(job=>['published','cancelled'].includes(job.state)&&job.can_delete!==false);jobCleanup.hidden=!finished.length;jobCleanup.disabled=!deletionAvailable;jobCleanup.onclick=()=>removeJobs(finished);
    if(!deletionAvailable)container.prepend(el('p',ui('任务删除尚未接通'),'knowledge-task-hint'));
    $('#knowledge-jobs-prev').disabled = offset === 0; $('#knowledge-jobs-next').disabled = jobTotal===null?jobs.length<pageSize:offset+jobs.length>=jobTotal;
    $('#knowledge-job-pages').hidden = offset === 0 && (jobTotal===null?jobs.length<pageSize:jobTotal<=pageSize); window.ShirosI18n.text($('#knowledge-jobs-page'), ui("第 {0} 页", offset / pageSize + 1));
  }
  function renderStats(layersReady = true) {
    const stats = $('#knowledge-stats'); stats.replaceChildren();
    for (const [value, label] of [[domains.length,ui("已启用领域")], [layersReady ? layers.filter(x => x.revision && !x.stale).length : '…',ui("有效综述")], [layersReady ? layers.filter(x => x.stale).length : '…',ui("待建立 / 更新")], [jobs.filter(x => x.state === 'awaiting_review').length,ui("本页待审核")]]) {
      const node = el('div', '', 'knowledge-stat'); node.append(el('strong', String(value)), el('span', label)); stats.append(node);
    }
  }
  async function refreshControls(signal, seq) {
    const [result, taskResult, response] = await Promise.all([
      api('domains',{include_layers:false},signal), api('jobs',{offset,limit:pageSize},signal),
      fetch('/ui-api/tags',{method:'POST',headers:headers(),body:'{}',signal})
    ]);
    const tags = await response.json();
    if (!response.ok) throw new Error(tags.error || ui("标签读取失败"));
    if(seq!==refreshSequence || signal.aborted)return;
    publicationPolicy=result.publication_policy||{mode:"manual",can_configure:false};
    renderPublicationPolicy();
    domains=result.items; supportedArtTypes=result.art_types || ['music']; jobs=taskResult.items;
    jobTotal=Number.isFinite(taskResult.total)?taskResult.total:null;
    deletionAvailable=taskResult.capabilities?.delete_jobs===true;
    selection($('#knowledge-domain'), domains, ui("请先启用一个领域"));
    selection($('#knowledge-domain-root'), (tags.items || []).filter(t => !t.parent_id), ui("请先建立顶层标签"));
    $('#knowledge-enqueue').disabled = !domains.length;
    $('#knowledge-domain-enable').disabled = !$('#knowledge-domain-root').value;
    renderArtTypes(); renderJobs(); renderStats(false);
  }
  async function refresh() {
    if ($('#knowledge-view').classList.contains('hidden')) { lastRefresh = 0; return; }
    refreshController?.abort();
    const controller = new AbortController(); refreshController = controller;
    const seq=++refreshSequence,button = $('#knowledge-refresh'); button.disabled = true; $('#knowledge-view').setAttribute('aria-busy', 'true');
    try {
      const [result] = await Promise.all([
        api('layers',{},controller.signal), refreshControls(controller.signal,seq)
      ]);
      if(seq!==refreshSequence)return;
      layers=result.items;
      if(offset>0&&!jobs.length){offset=Math.max(0,offset-pageSize);await refresh();return;}
      renderLayers(); renderJobs(); renderStats();
      if (route?.kind === 'layer' && !layers.some(item => item.id === route.id)) {
        await showRoute(null,false);
      } else if(route)await showRoute(route,false);
      if(seq===refreshSequence)lastRefresh = performance.now();
    } finally { controller.abort(); if(seq===refreshSequence){refreshController = null; button.disabled = false; $('#knowledge-view').setAttribute('aria-busy', 'false');} }
  }
  let publicationPolicy={mode:'manual',can_configure:false};
  const publicationButtons=[...document.querySelectorAll('[data-publication-mode]')];
  function renderPublicationPolicy(){
    for(const button of publicationButtons){button.setAttribute('aria-pressed',String(button.dataset.publicationMode===publicationPolicy.mode));button.disabled=!publicationPolicy.can_configure;}
  }
  for(const button of publicationButtons)button.onclick=()=>run(async()=>{
    const mode=button.dataset.publicationMode;if(mode===publicationPolicy.mode)return;
    for(const item of publicationButtons)item.disabled=true;
    try{const result=await api('publication-policy-save',{publication_mode:mode});publicationPolicy={...publicationPolicy,mode:result.mode};renderPublicationPolicy();await refresh();}
    finally{renderPublicationPolicy();}
  });
  $('#knowledge-refresh').onclick = () => run(refresh);
  const tabs=[$('#knowledge-tab-synthesis'),$('#knowledge-tab-jobs')];
  function selectTab(tab,sync=true){for(const button of tabs){const active=button===tab;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;$('#'+button.getAttribute('aria-controls')).hidden=!active;}if(sync)syncKnowledgeBreadcrumbs();}
  for(const tab of tabs){tab.onclick=()=>selectTab(tab);tab.onkeydown=event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const next=event.key==='Home'?tabs[0]:event.key==='End'?tabs[1]:tabs[1-tabs.indexOf(tab)];selectTab(next);next.focus();};}
  $('#knowledge-job-filter').onchange = renderJobs;
  $('#knowledge-jobs-prev').onclick = () => run(async () => { offset = Math.max(0, offset - pageSize); await refresh(); });
  $('#knowledge-jobs-next').onclick = () => run(async () => { offset += pageSize; await refresh(); });
  function renderArtTypes() {
    const field = $('#knowledge-domain-art-types'); field.replaceChildren();
    const selected = $('#knowledge-domain-root').value, current = domains.find(d => d.id === selected);
    window.ShirosI18n.text($('#knowledge-domain-enable'),current ? ui('保存领域设置') : ui('启用领域维护'));
    for (const type of supportedArtTypes) {
      const owner = domains.find(d => (d.art_types || (d.music ? ['music'] : [])).includes(type));
      const label = el('label','','knowledge-checkbox'),input = el('input'); input.type = 'checkbox'; input.value = type;
      input.id = 'knowledge-domain-' + type; input.checked = !!(current?.art_types || (current?.music ? ['music'] : [])).includes(type);
      input.disabled = !!owner && owner.id !== selected;
      const copy = el('span',ui(artNames[type] || type)); if(input.disabled)copy.append(el('small',ui('已关联：{0}',owner.name)));
      label.append(input,copy); field.append(label);
    }
    if(supportedArtTypes.length===1)field.append(el('p',ui('当前服务仅支持音乐关联。其他艺术门类需更新服务。'),'knowledge-caption'));
  }
  $('#knowledge-domain-root').onchange = renderArtTypes;
  $('#knowledge-domain-enable').onclick = () => run(async () => {
    const epoch = messageEpoch;
    const id = $('#knowledge-domain-root').value; if (!id) throw new Error(ui('请先建立顶层标签'));
    if (!confirm(ui('保存领域与所选艺术档案的关联？每个艺术门类只可关联一个领域。'))) return;
    const types = [...$('#knowledge-domain-art-types').querySelectorAll('input:checked')].map(n=>n.value);
    await api('domain-enable',supportedArtTypes.length > 1 ? {domain_id:id,art_types:types} : {domain_id:id,music:types.includes('music')});
    showMessage(ui('领域设置已保存。'),false,epoch); await refresh();
  });
  $('#knowledge-enqueue').onclick = () => run(async () => { const epoch = messageEpoch, id = $('#knowledge-domain').value; if (!id) throw new Error(ui("请先启用一个领域")); const result = await api('enqueue', {domain_id:id,request_id:crypto.randomUUID()}); showMessage(result.state === 'unchanged' ? ui("没有变化，无需新修订。") : ui("维护任务已建立，等待授权客户端整理与提交草稿。"),false,epoch); offset = 0; await refresh(); });
  $('#knowledge-global').onclick = () => run(async () => { const epoch = messageEpoch; const result = await api('enqueue', {layer:'L0',request_id:crypto.randomUUID()}); showMessage(result.state === 'unchanged' ? ui("核心原则依赖没有变化。") : ui("核心原则候选任务已建立，整理后需人工审核。"),false,epoch); offset = 0; await refresh(); });
  function invalidateMemoryDependencies() {
    lastRefresh = 0; refreshSequence++;
    refreshController?.abort(); refreshController = null;
    run(refresh);
  }
  document.addEventListener('shiros-memory-tags-changed', invalidateMemoryDependencies);
  document.addEventListener('shiros-memory-changed', invalidateMemoryDependencies);
  document.addEventListener('shiros-knowledge-open', event => {
    const target = event.detail;
    if (target?.root || target?.tab) {
      selectTab(target.tab === 'jobs' ? tabs[1] : tabs[0], false);
      if (target.route) {
        route = target.route;
        syncKnowledgeBreadcrumbs();
      } else showRoute(null, false);
    } else syncKnowledgeBreadcrumbs();
    const pending = run(refresh);
    event.waitUntil?.(pending);
  });
})();
