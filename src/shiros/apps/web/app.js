(() => {
  const ui = window.ShirosI18n.message;
  window.ShirosI18n.register({
    '返回列表':'Back to list', '返回队列':'Back to queue',
    '还没有对话档案':'No archived conversations', '选择一份对话档案':'Select a conversation',
    '查看存档的对话内容和来源':'View archived messages and their sources',
    '还没有工作报告':'No work reports', '还没有日记':'No journal entries',
    '清除搜索':'Clear search',
    '等待审核':'Awaiting review', '来源标识':'Source identifiers', '提交人':'Submitted by',
    '本机录入':'Local entry', '放弃尚未保存的审核修改？':'Discard unsaved review changes?',
  });
  window.ShirosI18n.register({"对话归档":"Conversation archives","{0} 份对话档案":"{0} conversation archives","日记":"Diary","按日记日期":"By diary date","日期存疑":"Undated","{0} 篇日记":"{0} diary entries"});
  "use strict";
  const tokenFromHash = new URLSearchParams(location.hash.slice(1)).get(
    "token",
  );
  let token = tokenFromHash || sessionStorage.getItem("shiros-token") || "";
  if (tokenFromHash) {
    sessionStorage.setItem("shiros-token", tokenFromHash);
    history.replaceState(null, "", location.pathname + location.search);
  }
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [
    ...root.querySelectorAll(selector),
  ];
  const dict = {
    zh: {
      workspace: "个人工作区",
      navConversation: "对话",
      navMemory: "记忆",
      musicTitle: "音乐库",
      navReview: "待审",
      navImport: "导入",
      navMaintenance: "维护",
      localOnly: "仅本机",
      localWorkspace: "本机工作区",
      lockedTitle: "会话未开启",
      lockedCopy: "请通过 shiros open 打开本机会话。",
      personalKnowledge: "个人知识",
      memoryTitle: "记忆",
      memorySub: "已确认并可供检索的内容",
      addMemory: "添加记忆",
      searchPlaceholder: "搜索记忆…",
      selectMemory: "选择一条记忆",
      selectMemorySub: "查看内容、来源与记录时间",
      humanReview: "人工确认",
      reviewTitle: "待审队列",
      reviewSub: "审核通过后可供检索",
      selectCandidate: "选择待审内容",
      selectCandidateSub: "审阅来源并决定是否保留",
      bringKnowledge: "导入内容",
      importTitle: "新增记忆",
      importSub: "预览内容后提交审核",
      sourceContent: "来源内容",
      titleLabel: "标题",
      titlePlaceholder: "例如：写作偏好",
      contentLabel: "文本内容",
      loadExample: "载入示例",
      contentPlaceholder: "输入或粘贴记忆正文…",
      chooseFile: "选择文件",
      preview: "预览",
      sendToReview: "送交审核",
      previewTitle: "预览",
      notPreviewed: "尚未预览",
      previewHelp: "填写标题与正文后预览处理结果。",
      privacyNote: "原文不落盘；确认送审后仅保存安全文本。",
      confirmAction: "确认操作",
      cancel: "取消",
      confirm: "确认",
      created: "记录时间",
      updated: "更新时间",
      source: "来源",
      evidenceLevel: "证据等级",
      status: "状态",
      provenance: "来源记录",
      memoryContent: "记忆内容",
      candidateContent: "审核内容",
      editedContent: "可编辑文本",
      approve: "批准",
      reject: "拒绝",
      saveEdit: "保存修改",
      revoke: "撤销",
      hide: "隐藏",
      unhide: "取消隐藏",
      noMemories: "还没有记忆",
      noMemoriesSub: "提交内容并通过审核后显示。",
      startImport: "开始导入",
      noCandidates: "队列为空",
      noCandidatesSub: "新导入的内容会先出现在待审队列。",
      noResults: "没有匹配结果",
      noResultsSub: "请调整搜索关键词。",
      emptyTitle: "请填写标题",
      emptyText: "请填写文本内容",
      previewFirst: "请先预览这份内容",
      previewSuccess: "预览已就绪",
      notEligible: "安全文本未获准保存",
      safeTextLabel: "安全文本（送审内容）",
      stageSuccess: "已送交审核",
      approvedSuccess: "记忆已批准",
      rejectedSuccess: "已拒绝该候选内容",
      savedSuccess: "修改已保存",
      revokedSuccess: "已撤销",
      hiddenSuccess: "显示状态已更新",
      approveTitle: "批准这条内容？",
      approveCopy: "批准后，这条内容会成为可检索记忆。",
      rejectTitle: "拒绝这条内容？",
      rejectCopy: "拒绝后候选内容将退出待审队列。",
      revokeTitle: "撤销这条记录？",
      revokeCopy: "此操作会撤销选定来源或记忆。",
      confirmApprove: "批准",
      confirmReject: "拒绝",
      confirmRevoke: "撤销",
      permission: "会话已失效，请重新运行 shiros open。",
      actionDenied: "当前身份无权执行此操作。",
      loadFailed: "暂时无法读取数据，请重试。",
      actionFailed: "操作未完成，请重试。",
      previewFailed: "预览失败，请检查内容后重试。",
      kindText: "文本",
      kindMarkdown: "Markdown",
      kindJson: "JSON",
      kindCsv: "CSV",
      chars: "字符",
      privacySafe: "隐私检查",
      allowed: "可送审",
      blocked: "需检查",
      hideLabel: "已隐藏",
      visibleLabel: "可见",
      searchCount: "条记录",
      fileInvalid: "请选择 .txt、.md、.json 或 .csv 文件。",
      fileTooLarge: "文件内容超过 1,000 万字符限制。",
      revokeSource: "来源",
      revokeMemory: "记忆",
      revisionConflict: "候选内容已变化，请重新选择并检查后批准。",
      memoryRevisionConflict: "正式记忆已更新，这条修订基于旧版本。请基于最新内容重新提交修订；直接重试不会生效。",
      approvedRefreshFailed: "已批准，但列表刷新失败，请刷新页面。",
      candidateClosed: "这条内容已处理，请刷新待审队列。",
      unsaved: "有未保存的修改",
    },
    en: {
      workspace: "WORKSPACE",
      navConversation: "Chat",
      navMemory: "Memory",
      musicTitle: "Music",
      navReview: "Review",
      navImport: "Import",
      navMaintenance: "Maintenance",
      localOnly: "Local only",
      localWorkspace: "LOCAL WORKSPACE",
      lockedTitle: "Session not open",
      lockedCopy: "Open this local session with shiros open.",
      personalKnowledge: "PERSONAL KNOWLEDGE",
      memoryTitle: "Memory",
      memorySub: "Confirmed content available for retrieval",
      addMemory: "Add memory",
      searchPlaceholder: "Search memories…",
      selectMemory: "Select a memory",
      selectMemorySub: "View content, provenance and timestamps",
      humanReview: "HUMAN REVIEW",
      reviewTitle: "Review queue",
      reviewSub: "Nothing enters long-term memory before approval",
      selectCandidate: "Select an item to review",
      selectCandidateSub: "Inspect its source and decide whether to keep it",
      bringKnowledge: "BRING IN KNOWLEDGE",
      importTitle: "Add memory",
      importSub: "Preview the content before submitting it for review",
      sourceContent: "Source content",
      titleLabel: "Title",
      titlePlaceholder: "e.g. Writing preferences",
      contentLabel: "Text content",
      loadExample: "Load example",
      contentPlaceholder: "Type or paste something you want remembered…",
      chooseFile: "Choose file",
      preview: "Preview",
      sendToReview: "Send to review",
      previewTitle: "Preview",
      notPreviewed: "Not previewed",
      previewHelp: "Enter a title and text, then preview the result.",
      privacyNote:
        "Imported source text is handled in this page. A review item is saved only when you explicitly submit it.",
      confirmAction: "CONFIRM ACTION",
      cancel: "Cancel",
      confirm: "Confirm",
      created: "Created",
      updated: "Updated",
      source: "Source",
      evidenceLevel: "Evidence level",
      status: "Status",
      provenance: "Provenance",
      memoryContent: "Memory content",
      candidateContent: "Review content",
      editedContent: "Editable text",
      approve: "Approve",
      reject: "Reject",
      saveEdit: "Save changes",
      revoke: "Revoke",
      hide: "Hide",
      unhide: "Unhide",
      noMemories: "No memories yet",
      noMemoriesSub: "Imported content appears here after review and approval.",
      startImport: "Start import",
      noCandidates: "Queue is clear",
      noCandidatesSub: "New imports appear here for review.",
      noResults: "No matches found",
      noResultsSub: "Try another search term.",
      emptyTitle: "Enter a title",
      emptyText: "Enter some text content",
      previewFirst: "Preview this content first",
      previewSuccess: "Preview is ready",
      stageSuccess: "Sent to review",
      approvedSuccess: "Memory approved",
      rejectedSuccess: "Candidate rejected",
      savedSuccess: "Changes saved",
      revokedSuccess: "Record revoked",
      hiddenSuccess: "Visibility updated",
      approveTitle: "Approve this item?",
      approveCopy:
        "This will make the content available as a searchable memory.",
      rejectTitle: "Reject this item?",
      rejectCopy: "The candidate will leave the review queue.",
      revokeTitle: "Revoke this record?",
      revokeCopy: "This will revoke the selected source or memory.",
      confirmApprove: "Approve",
      confirmReject: "Reject",
      confirmRevoke: "Revoke",
      permission: "Session expired. Run shiros open again.",
      actionDenied: "You do not have permission for this action.",
      loadFailed: "Could not load data. Please retry.",
      actionFailed: "Action did not complete. Please retry.",
      previewFailed: "Preview failed. Check the content and try again.",
      kindText: "Text",
      kindMarkdown: "Markdown",
      kindJson: "JSON",
      kindCsv: "CSV",
      chars: "characters",
      privacySafe: "Privacy check",
      allowed: "Ready to submit",
      blocked: "Needs review",
      hideLabel: "Hidden",
      visibleLabel: "Visible",
      searchCount: "items",
      fileInvalid: "Choose a .txt, .md, .json or .csv file.",
      fileTooLarge: "File exceeds the 10,000,000 character limit.",
      revokeSource: "Source",
      revokeMemory: "Memory",
      revisionConflict: "This candidate changed. Reopen and review it before approving.",
      memoryRevisionConflict: "The memory has changed since this revision was proposed. Submit a revision based on the latest content; retrying will not resolve this conflict.",
      approvedRefreshFailed: "Approved, but the list could not refresh. Refresh the page.",
      candidateClosed: "This item has already been processed. Refresh the review queue.",
      unsaved: "Unsaved changes",
    },
  };
  Object.assign(dict.zh, {
    libraryTitle: "全部记忆", groupTags: "标签分组", byDate: "添加日期",
    recentMemories: "最近添加", expandMemories: "分类浏览", collapseMemories: "收起",
    recentCount: "已显示", totalCount: "共",
    manageTags: "管理标签", tags: "标签", saveTags: "保存标签", noTags: "暂无标签",
    editTag: "编辑标签", newTag: "＋ 新建标签", tagName: "标签名称", parentTag: "上级标签",
    rootTag: "顶层", allMemories: "全部记忆", chooseTag: "选择一个标签",
    tagInvalid: "标签名称重复、层级无效或操作未完成。", tagsSaved: "标签已保存",
    privacyNote: "原文不落盘；提交后仅保存安全文本。",
    safeTextLabel: "安全文本",
    reviewSub: "敏感或无法确定安全的内容等待审核", importSub: "预览并提交内容",
    sendToReview: "提交记忆", allowed: "可提交", noCandidatesSub: "暂无需要人工审核的内容。",
    noMemoriesSub: "已通过审核的记忆会显示在这里。",
    notEligible: "安全文本未获准保存",
    searchCount: "条记录",
    findTags: "搜索标签", selectedTags: "已选标签", noTagMatch: "未找到标签",
    clearTags: "清空选择", includesChildren: "含下级标签", autoApproved: "已自动存入记忆库",
    removeTagSelection: "取消标签",
    proposedTitle: "记忆标题", proposedSources: "结构化来源记录",
    targetMemory: "目标记忆", baseRevision: "原修订版本",
    invalidSources: "来源记录须为有效的 JSON 对象数组。",
    sourceRecords: "来源记录", originalProvenance: "原始来源（历史记录）",
    sourceKind: "来源类型", sourceLocator: "来源位置", observedAt: "来源时间",
  });
  Object.assign(dict.en, {
    libraryTitle: "All memories", groupTags: "Tag groups", byDate: "Date added",
    recentMemories: "Recently added", expandMemories: "Browse categories", collapseMemories: "Collapse",
    recentCount: "Showing", totalCount: "Total",
    manageTags: "Manage tags", tags: "Tags", saveTags: "Save tags", noTags: "No tags yet",
    editTag: "Edit tag", newTag: "+ New tag", tagName: "Tag name", parentTag: "Parent tag",
    rootTag: "Root", allMemories: "All memories", chooseTag: "Select a tag",
    tagInvalid: "Duplicate name, invalid hierarchy, or action did not complete.", tagsSaved: "Tags saved",
    privacyNote:
      "Source text is not written to disk. After submission, only safe text is saved.",
    safeTextLabel: "Safe text to submit",
    reviewSub: "Sensitive or uncertain content awaiting review", importSub: "Preview and submit content",
    sendToReview: "Submit memory", allowed: "Ready to submit", noCandidatesSub: "No content needs manual review.",
    noMemoriesSub: "Approved memories appear here.",
    notEligible: "Safe text is not eligible for storage",
    searchCount: "items",
    findTags: "Search tags", selectedTags: "Selected tags", noTagMatch: "No matching tags",
    clearTags: "Clear selection", includesChildren: "Including nested tags", autoApproved: "Saved to memory automatically",
    removeTagSelection: "Remove tag selection",
    proposedTitle: "Memory title", proposedSources: "Structured source records",
    targetMemory: "Target memory", baseRevision: "Base revision",
    invalidSources: "Source records must be a valid JSON array of objects.",
    sourceRecords: "Source records", originalProvenance: "Original source (history)",
    sourceKind: "Source kind", sourceLocator: "Source location", observedAt: "Source date",
  });
  let lang = localStorage.getItem("shiros-locale") === "en" ? "en" : "zh";
  let currentView = "conversation",
    memories = [],
    candidates = [],
    selectedMemory = null,
    selectedCandidate = null,
    previewId = null,
    toastTimer,
    searchTimer,
    searchRevision = 0;
  let tags = [], libraryItems = [], libraryMode = "tags", libraryTag = null,
    libraryOffset = 0, libraryTotal = 0, libraryRevision = 0;
  const libraryCache = new Map();
  let activeLibraryKey = '', libraryLoading = false, tagsLoadedAt = 0, libraryLoadedAt = 0;
  let librarySearchTimer, libraryRequestController, memoryRequestController;
  let memorySearchTotal = 0, memoryIndexScrollTop = 0, memorySearchInfo;
  let personRelation = null, diaryDay = null, reportCategory = "";
  const searchModes = {
    keyword: ["关键词", "Keyword"], light: ["轻量", "Light"],
    medium: ["中度", "Medium"], deep: ["深度", "Deep"],
  };
  let memoryMode = localStorage.getItem("shiros-memory-mode") || "keyword";
  if (!Object.hasOwn(searchModes, memoryMode)) memoryMode = "keyword";
  const libraryModeForSearch = () => ["tags", "date"].includes(libraryMode) ? memoryMode : "keyword";
  function syncSearchModes() {
    for (const el of $$(".memory-search-mode")) {
      el.replaceChildren(...Object.entries(searchModes).map(([value, labels]) =>
        new Option(labels[lang === "zh" ? 0 : 1], value)));
      el.value = memoryMode;
      el.setAttribute("aria-label", lang === "zh" ? "记忆检索模式" : "Memory search mode");
      el.title = lang === "zh"
        ? "关键词：标题与全文匹配。轻量：关键词与向量混合。中度：增加重排。深度：再尝试改写查询。后三种最多返回 20 条。"
        : "Keyword: literal match. Light: hybrid. Medium: reranking. Deep: query expansion. Ranked modes return up to 20 memories.";
    }
  }
  function searchStatus(info) {
    if (!info) return "";
    const zh = lang === "zh";
    const label = searchModes[info.mode]?.[zh ? 0 : 1] || (zh ? "混合" : "Hybrid");
    const suffix = info.warning || info.mode === "keyword" ? (zh ? " · 已降级" : " · Fallback")
      : info.expansion === "unavailable" ? (zh ? " · 改写不可用" : " · Expansion unavailable")
      : info.expansion === "skipped" ? (zh ? " · 未改写" : " · No expansion") : "";
    return " · " + label + suffix;
  }
  function memorySearchOptions(query, mode) {
    return query && mode !== "keyword" ? { memory_mode: mode } : {};
  }
  const libraryQuery = () => $('#library-search').value.trim();
  const libraryKey = () => JSON.stringify([libraryMode, libraryMode === 'tags' ? libraryTag : '', libraryQuery(), libraryModeForSearch(),
    libraryMode === 'person_note' ? personRelation : null, datedDiaryMode() ? diaryDay : null, libraryMode === 'logs' ? reportCategory : null]);
  const personalModes = new Set(["diary", "ai_diary", "person_note", "logs"]);
  const personalArchiveView = () => currentView === "library" && personalModes.has(libraryMode);
  const datedDiaryMode = () => libraryMode === "diary" || libraryMode === "ai_diary";
  const readActions = new Set(['session','memories','library','diary-calendar','tags','memory-tags','memory',
    'memory-editor','memory-preview','memory-text','memory-sources','operational-logs','queue','inspect','preview','evidence-backfill-queue']);
  const dateFormatters = new Map();
  const libraryLimit = 50;
  const memoryPageSize = 50;
  let memoryTotal = 0, memoryLoading = false, memoryHasMore = false;
  const memoryDrafts = new Map();
  const expandedTags = new Set(), pickerExpansion = new Map(), tagDrafts = new Map();
  const tr = (key) => dict[lang][key] || key;
  const text = (node, value) => {
    window.ShirosI18n.text(node, value == null ? "" : value);
  };

  /* Universal Topbar Breadcrumb & History Navigation Engine */
  const navHistory = [];
  let navIndex = -1;
  let navRestore = null;
  let activeCrumbs = [{ label: "记忆" }];

  function syncHistoryButtons() {
    const backBtn = $("#topbar-nav-back");
    const fwdBtn = $("#topbar-nav-forward");
    if (backBtn) backBtn.disabled = !!navRestore || navIndex <= 0;
    if (fwdBtn) fwdBtn.disabled = !!navRestore || navIndex < 0 || navIndex >= navHistory.length - 1;
  }

  function renderTopbarCrumbs(segments = activeCrumbs) {
    activeCrumbs = Array.isArray(segments) && segments.length ? segments : [{ label: String(segments || "") }];
    const host = $("#view-title");
    if (!host) return;
    window.ShirosI18n.attribute(host, "aria-label", ui("当前位置"));
    host.classList.toggle("art-trail", activeCrumbs.length > 1);
    host.replaceChildren();
    activeCrumbs.forEach((rawSeg, idx) => {
      const seg = typeof rawSeg === "string" ? { label: rawSeg } : (rawSeg || { label: "" });
      const isLast = idx === activeCrumbs.length - 1;
      const displayLabel = seg.raw ? String(seg.label ?? "") : ui(String(seg.label ?? ""), ...(seg.args || []));
      if (!isLast && typeof seg.onClick === "function") {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "crumb-link";
        text(btn, displayLabel);
        window.ShirosI18n.attribute(btn, "title", displayLabel);
        if (seg.ariaLabel) window.ShirosI18n.attribute(btn, "aria-label", ui(seg.ariaLabel));
        btn.addEventListener("click", () => seg.onClick());
        host.append(btn);
      } else {
        const span = document.createElement("span");
        span.className = isLast ? "crumb-current" : "crumb-label";
        if (isLast) span.setAttribute("aria-current", "page");
        text(span, displayLabel);
        window.ShirosI18n.attribute(span, "title", displayLabel);
        host.append(span);
      }
      if (typeof seg.onBind === "function") seg.onBind(host.lastElementChild);
      if (!isLast) {
        const sep = document.createElement("span");
        sep.className = "crumb-sep";
        sep.setAttribute("aria-hidden", "true");
        sep.textContent = "›";
        host.append(sep);
      }
    });
    host.scrollLeft = host.scrollWidth;
  }

  const trailHost = $("#view-title");
  new ResizeObserver(() => {
    if (!trailHost.contains(document.activeElement)) trailHost.scrollLeft = trailHost.scrollWidth;
  }).observe(trailHost);

  const academicSession = crypto.randomUUID();
  let academicEpoch = 0;
  let restoringBrowser = false;
  let queuedPop = null;
  const academicParams = ['view', 'tab', 'entry', 'project', 'book', 'chapter', 'reading', 'lecture', 'citation', 'path', 'mode', 'node', 'center', 'depth'];
  const validId = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
  function academicUrl(route) {
    const url = new URL(location.href);
    for (const name of academicParams) url.searchParams.delete(name);
    if (!route) return url;
    url.searchParams.set('view', 'kb');
    if (route.tab !== 'entries') url.searchParams.set('tab', route.tab);
    const graph = route.graph;
    for (const [name, value] of Object.entries({
      lecture: route.lectureId || graph?.lectureId,
      entry: route.entryId, book: route.monographId, chapter: route.chapterId, reading: route.readingId,
      project: graph?.projectId || (route.tab === 'entries' && !route.entryId ? route.filters?.project_id : null),
      node: graph?.id, center: graph?.homeId,
    })) if (validId(value)) url.searchParams.set(name, value);
    if (route.position) url.searchParams.set('citation', String(route.position));
    if (graph) {
      if (graph.lectureId) {
        if (graph.context || graph.route) url.searchParams.set('path', graph.context ? 'global' : '1');
        if (graph.occurrence >= 0) url.searchParams.set('citation', String(graph.occurrence + 1));
      }
      url.searchParams.set('mode', graph.mode || 'global');
      if (graph.mode === 'ego' && Number(graph.depth) > 1) url.searchParams.set('depth', String(graph.depth));
    }
    return url;
  }

  function academicTarget(params) {
    const getId = name => validId(params.get(name)) ? params.get(name) : null;
    const tab = ['entries', 'lectures', 'projects', 'graph', 'shirlean', 'lean', 'python'].includes(params.get('tab')) ? params.get('tab') : 'entries';
    const target = { root: true, tab };
    if (tab === 'entries') {
      target.entryId = getId('entry');
      if (getId('project')) target.filters = { project_id: getId('project') };
    }
    if (tab === 'lectures') {
      target.lectureId = getId('lecture');
      const position = Number(params.get('citation'));
      if (Number.isSafeInteger(position) && position > 0) target.position = position;
    }
    if (tab === 'projects') {
      target.monographId = getId('book');
      target.chapterId = getId('chapter'); target.readingId = getId('reading');
    }
    if (tab === 'graph') {
      target.graph = { id: getId('node'), homeId: getId('center'), projectId: getId('project') || '',
        mode: ['ego','dag','global'].includes(params.get('mode')) ? params.get('mode') : 'global' };
      if (getId('lecture')) Object.assign(target.graph,
        { lectureId: getId('lecture'), route: params.get('path') === '1', showArrows: true,
          context: params.get('path') === 'global', occurrence: Number(params.get('citation')) - 1 });
      const depth = Number(params.get('depth'));
      if (Number.isInteger(depth) && depth >= 1 && depth <= 3) target.graph.depth = depth;
    }
    return target;
  }

  function storeAcademicHistory(entry, replace) {
    // Embedded pages keep their own navigation stacks. pushState in a frame
    // would insert entries into the host's shared browser back/forward list.
    if (window !== window.top) return;
    let old = history.state?.shirosAcademic;
    const wasAcademic = new URLSearchParams(location.search).get('view') === 'kb';
    const maintenance = entry.key.startsWith('view:knowledge:');
    const wasMaintenance = old?.session === academicSession && old.key.startsWith('view:knowledge:');
    if (!entry.academicRoute && !maintenance && !wasMaintenance
      && (!wasAcademic || old?.session !== academicSession)) return;
    // Ordinary workspaces use the in-app trail. Mark the preceding location
    // when maintenance starts a browser-history segment from one of them.
    const previous = navHistory[navIndex];
    if (maintenance && !replace && !wasAcademic && previous && previous.key !== old?.key) {
      old = {session:academicSession, epoch:++academicEpoch, position:0, key:previous.key};
      history.replaceState({...history.state, shirosAcademic:old}, '');
      previous.browserMark = old;
    }
    const url = academicUrl(entry.academicRoute);
    const same = old?.session === academicSession && old.key === entry.key;
    // The server's initial deep link already occupies the current browser entry.
    const replaceCurrent = replace || same || (wasAcademic && !old);
    const position = (old?.session === academicSession ? old.position : 0) + (replaceCurrent ? 0 : 1);
    if (!wasAcademic && !replaceCurrent && !maintenance && !wasMaintenance) academicEpoch++;
    const mark = { session: academicSession, epoch: academicEpoch, position, key: entry.key };
    const method = replaceCurrent ? 'replaceState' : 'pushState';
    history[method]({ ...history.state, shirosAcademic: mark }, '', url);
    entry.browserMark = mark;
  }

  function recordNavHistory(entry) {
    if (!entry || typeof entry.restore !== "function" || !entry.key) return;
    if (navRestore) {
      if (navRestore.lastEntry?.key === navRestore.targetKey && entry.key !== navRestore.targetKey) {
        navHistory[navIndex] = { ...navRestore.lastEntry, browserMark: navHistory[navIndex].browserMark };
        navRestore = null;
      } else {
        navRestore.lastEntry = entry;
        return;
      }
    }
    const current = navHistory[navIndex];
    if (current && current.key === entry.key) {
      current.restore = entry.restore;
      if (entry.academicRoute) {
        storeAcademicHistory(entry, true);
        current.browserMark = entry.browserMark;
      }
      syncHistoryButtons();
      return;
    }
    storeAcademicHistory(entry, !!entry.replace);
    if (entry.replace && navIndex >= 0) {
      navHistory[navIndex] = entry;
      syncHistoryButtons();
      return;
    }
    navHistory.splice(navIndex + 1);
    navHistory.push(entry);
    if (navHistory.length > 80) {
      navHistory.shift();
    } else {
      navIndex++;
    }
    syncHistoryButtons();
  }

  async function stepNavHistory(delta, fromBrowser = false) {
    const targetIdx = navIndex + delta;
    if (navRestore || targetIdx < 0 || targetIdx >= navHistory.length) return;
    const target = navHistory[targetIdx];
    const current = navHistory[navIndex];
    const mark = history.state?.shirosAcademic;
    if (!fromBrowser && mark?.session === academicSession && current.browserMark?.key === mark.key
      && target.browserMark?.epoch === mark.epoch && target.browserMark.position !== mark.position) {
      history.go(target.browserMark.position - mark.position);
      return;
    }
    const originalIndex = navIndex;
    const restoration = { lastEntry: null, targetKey: target.key };
    navIndex = targetIdx;
    navRestore = restoration;
    syncHistoryButtons();
    try {
      const success = await target.restore();
      if (success === false) {
        navIndex = originalIndex;
        return false;
      }
      if (navRestore === restoration && restoration.lastEntry) {
        const restored = restoration.lastEntry;
        if (fromBrowser) restored.browserMark = target.browserMark;
        else storeAcademicHistory(restored, true);
        navHistory[targetIdx] = restored;
      }
      return true;
    } catch (error) {
      if (navRestore === restoration) notice(errorMessage(error, "loadFailed"));
    } finally {
      if (navRestore === restoration) navRestore = null;
      syncHistoryButtons();
    }
  }

  async function restoreBrowserLocation(event) {
    if (restoringBrowser) { queuedPop = event; return; }
    const mark = event.state?.shirosAcademic;
    const idx = mark?.session === academicSession
      ? navHistory.findIndex(entry => entry.key === mark.key && entry.browserMark?.epoch === mark.epoch
          && entry.browserMark.position === mark.position) : -1;
    restoringBrowser = true;
    try {
      if (idx >= 0) {
        if (idx !== navIndex) {
          const origin = navHistory[navIndex]?.browserMark;
          const ok = await stepNavHistory(idx - navIndex, true);
          if (ok === false && origin?.epoch === mark.epoch) history.go(origin.position - mark.position);
        }
      } else {
        const params = new URLSearchParams(location.search);
        if (params.get('view') === 'kb') await showView('kb', academicTarget(params));
        else if (currentView === 'kb') await showView(params.get('view') === 'memory' ? 'memory' : 'conversation', {root:true});
      }
    } finally {
      restoringBrowser = false;
      const next = queuedPop;
      queuedPop = null;
      if (next) restoreBrowserLocation(next);
    }
  }
  window.addEventListener('popstate', restoreBrowserLocation);

  let workspaceOpenSequence = 0;
  function openViewEvent(name, target) {
    const sequence = ++workspaceOpenSequence;
    const assets = window.ShirosWorkspaceAssets;
    const host = document.getElementById(`${name}-view`);
    host.querySelector(":scope > .workspace-load-status")?.remove();
    if (!assets.needed(name)) return dispatchViewOpen(name, target);

    const status = document.createElement("div");
    status.className = "workspace-load-status";
    status.setAttribute("role", "status");
    text(status, lang === "zh" ? "正在打开工作区…" : "Opening workspace…");
    host.prepend(status);
    const current = () => currentView === name && sequence === workspaceOpenSequence;
    return assets.load(name).then(() => {
      status.remove();
      if (current()) return dispatchViewOpen(name, target);
    }, () => {
      if (!current()) { status.remove(); return; }
      text(status, tr("loadFailed"));
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "secondary-button";
      text(retry, lang === "zh" ? "重试" : "Retry");
      retry.onclick = () => openViewEvent(name, target);
      status.append(retry);
      return false;
    });
  }

  function dispatchViewOpen(name, target) {
    let pending;
    const event = new CustomEvent(`shiros-${name}-open`, { detail: target });
    event.waitUntil = (work) => { pending = work; };
    document.dispatchEvent(event);
    return pending;
  }

  window.ShirosNavigation = {
    setCrumbs(segments, historyEntry = null) {
      renderTopbarCrumbs(segments);
      if (historyEntry) recordNavHistory(historyEntry);
    },
    refresh() {
      renderTopbarCrumbs(activeCrumbs);
    },
    back: () => stepNavHistory(-1),
    forward: () => stepNavHistory(1),
    showView: (name, target) => showView(name, target),
  };

  $("#topbar-nav-back")?.addEventListener("click", () => stepNavHistory(-1));
  $("#topbar-nav-forward")?.addEventListener("click", () => stepNavHistory(1));
  window.addEventListener("keydown", (event) => {
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        stepNavHistory(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        stepNavHistory(1);
      }
    }
  });
  window.addEventListener("mouseup", (event) => {
    if (event.button === 3) {
      event.preventDefault();
      stepNavHistory(-1);
    } else if (event.button === 4) {
      event.preventDefault();
      stepNavHistory(1);
    }
  });

  function tagChain(tagId) {
    const chain = [];
    const seen = new Set();
    let cur = tags.find((t) => t.id === tagId);
    while (cur && !seen.has(cur.id)) {
      chain.unshift(cur);
      seen.add(cur.id);
      cur = tags.find((t) => t.id === cur.parent_id);
    }
    return chain;
  }

  function clearMemoryDetail() {
    if (!selectedMemory) return;
    const panel = $("#memory-detail");
    panel.detailRevision = (panel.detailRevision || 0) + 1;
    panel.readerController?.abort();
    selectedMemory = null;
    panel.removeAttribute("aria-busy");
    const activeRow = $("#memory-list .list-item.selected");
    delete panel.dataset.memoryId;
    const listToggle = $("#memory-sidebar-toggle");
    if (listToggle.getAttribute("aria-expanded") === "false") listToggle.click();
    if (activeRow && currentView === "memory") {
      $("#memory-list").scrollTop = memoryIndexScrollTop;
      activeRow.scrollIntoView({block: "nearest"});
    }
    if (activeRow) {
      activeRow.classList.remove("selected");
      activeRow.setAttribute("aria-pressed", "false");
    }
    emptyList(panel, tr("selectMemory"), tr("selectMemorySub"));
    updateAppBreadcrumbs();
  }

  function clearLibraryDetail() {
    if (!selectedMemory) return;
    resetLibraryDetail(libraryMode === "person_note");
    updateAppBreadcrumbs();
  }

  function resetLibraryDetail(peopleMode) {
    const panel = $("#library-detail");
    panel.detailRevision = (panel.detailRevision || 0) + 1;
    panel.readerController?.abort();
    if (panel.dataset.memoryId) selectedMemory = null;
    panel.removeAttribute("aria-busy");
    delete panel.dataset.memoryId;
    const toggle = $("#library-sidebar-toggle");
    if (toggle.getAttribute("aria-expanded") === "false") toggle.click();
    $$("#library-list .list-item.selected").forEach((button) => {
      button.classList.remove("selected");
      button.setAttribute("aria-pressed", "false");
    });
    emptyList(
      panel,
      peopleMode ? ui("选择一份人物档案") : libraryMode === "conversations" ? ui("选择一份对话档案") : tr("selectMemory"),
      peopleMode ? ui("从左边选择人物，或新建一份档案。") : libraryMode === "conversations" ? ui("查看存档的对话内容和来源") : tr("selectMemorySub"),
    );
  }

  function clearCandidateDetail() {
    if (!selectedCandidate) return;
    if (!canLeaveReview()) return;
    selectedCandidate = null;
    $$("#review-list .list-item.selected").forEach((b) => {
      b.classList.remove("selected");
      b.setAttribute("aria-pressed", "false");
    });
    $("#review-detail").replaceChildren();
    updateAppBreadcrumbs();
  }
  function canLeaveReview() {
    return !$("#candidate-edit[data-dirty]") ||
      window.confirm(String(ui("放弃尚未保存的审核修改？")));
  }

  // On small screens, let the list and the reader share the full height.
  // Reuse the same selection and history logic as the breadcrumb controls.
  function backToList(context, label, anchor, clear) {
    const back = document.createElement("button");
    back.type = "button";
    back.className = "secondary-button library-back";
    back.id = context + "-list-return";
    text(back, label);
    back.addEventListener("click", () => {
      const row = $("#" + context + "-list .list-item.selected");
      clear();
      row?.focus({preventScroll:true});
      row?.scrollIntoView({block:"nearest"});
    });
    anchor.before(back);
  }
  backToList("library", ui("返回列表"), $("#library-sidebar-toggle"), clearLibraryDetail);
  backToList("review", ui("返回队列"), $("#review-view h1"), clearCandidateDetail);

  function updateAppBreadcrumbs(replaceHistory = false) {
    if (currentView === "conversation") {
      window.ShirosNavigation.setCrumbs([{label: tr("navConversation")}], {
        key: "view:conversation", replace: replaceHistory,
        restore: () => showView("conversation", {root:true}),
      });
      return;
    }
    if (["art", "music", "files", "knowledge", "finance", "kb"].includes(currentView)) return;
    if (currentView === "memory") {
      const memId = $("#memory-detail").dataset.memoryId;
      const crumbs = [
        { label: tr("memoryTitle"), onClick: () => clearMemoryDetail() },
      ];
      if (memId && selectedMemory) {
        crumbs.push({ label: titleOf(selectedMemory), raw: true });
      }
      window.ShirosNavigation.setCrumbs(crumbs, {
        key: `view:memory:${memId || ""}`,
        replace: replaceHistory,
        restore: async () => {
          const restoration = navRestore;
          await showView("memory");
          if (restoration !== navRestore) return;
          if (memId) await selectMemory(memId, "memory");
          else clearMemoryDetail();
        },
      });
      return;
    }
    if (currentView === "import") {
      window.ShirosNavigation.setCrumbs(
        [
          { label: tr("memoryTitle"), onClick: () => showView("memory", { root: true }) },
          { label: tr("importTitle") },
        ],
        {
          key: "view:import",
          replace: replaceHistory,
          restore: () => showView("import"),
        },
      );
      return;
    }
    if (currentView === "review") {
      const candId = selectedCandidate?.id;
      const crumbs = [
        { label: tr("navReview"), onClick: candId ? () => clearCandidateDetail() : null },
      ];
      if (selectedCandidate) {
        crumbs.push({ label: titleOf(selectedCandidate), raw: true });
      }
      window.ShirosNavigation.setCrumbs(crumbs, {
        key: `view:review:${candId || ""}`,
        replace: replaceHistory,
        restore: async () => {
          const restoration = navRestore;
          await showView("review");
          if (restoration !== navRestore) return;
          if (candId && candidates.some((candidate) => String(candidateId(candidate)) === String(candId))) await selectCandidate(candId);
          else clearCandidateDetail();
        },
      });
      return;
    }
    if (currentView === "personal") {
      window.ShirosNavigation.setCrumbs(
        [
          { label: "个人" },
        ],
        {
          key: "view:personal",
          replace: replaceHistory,
          restore: () => showView("personal"),
        },
      );
      return;
    }
    if (currentView === "library") {
      const memId = activeLibraryKey === libraryKey() ? $("#library-detail").dataset.memoryId : null;
      if (personalArchiveView()) {
        const mode = libraryMode;
        const modeLabels = {
          diary: "日记库",
          ai_diary: "AI 日记",
          person_note: "人物库",
          logs: "工作库",
        };
        const subFilter =
          datedDiaryMode() ? diaryDay : mode === "person_note" ? personRelation : mode === "logs" ? reportCategory : null;
        const crumbs = [
          { label: "个人", onClick: () => showView("personal") },
          {
            label: modeLabels[mode] || mode,
            onClick: subFilter || memId
              ? () => {
                  saveLibraryState();
                  if (datedDiaryMode()) diaryDay = null;
                  if (mode === "person_note") personRelation = null;
                  if (mode === "logs") reportCategory = "";
                  syncPersonalNavigation();
                  libraryOffset = 0;
                  loadLibrary().catch((e) => notice(errorMessage(e)));
                }
              : null,
          },
        ];
        if (subFilter) {
          const filterLabel = mode === "logs" ? (reportLabels[subFilter] || subFilter) : subFilter;
          crumbs.push({
            label: filterLabel,
            raw: datedDiaryMode(),
            onClick: memId ? () => clearLibraryDetail() : null,
          });
        }
        if (memId && selectedMemory) {
          const rawTitle = titleOf(selectedMemory);
          const displayTitle =
            mode === "person_note" && window.ShirosPeople?.profileName
              ? window.ShirosPeople.profileName(rawTitle) || rawTitle
              : rawTitle;
          crumbs.push({ label: displayTitle, raw: true });
        }
        window.ShirosNavigation.setCrumbs(crumbs, {
          key: `view:personal:${mode}:${subFilter || ""}:${memId || ""}`,
          replace: replaceHistory,
          restore: async () => {
            saveLibraryState();
            libraryMode = mode;
            if (datedDiaryMode()) diaryDay = subFilter || null;
            if (mode === "person_note") personRelation = subFilter || null;
            if (mode === "logs") reportCategory = subFilter || "";
            libraryOffset = 0;
            const restoration = navRestore;
            await showView("library", { restore: true });
            if (restoration !== navRestore) return;
            await loadLibrary();
            if (restoration !== navRestore) return;
            if (memId) await selectMemory(memId, "library");
            else clearLibraryDetail();
          },
        });
        return;
      }

      // Memory library modes: tags, date, conversations
      const mode = libraryMode;
      const tagId = mode === "tags" ? libraryTag : null;
      const modeLabel = mode === "tags" ? tr("groupTags") : "对话归档";
      const switchMode = (targetMode, targetTag = null) => {
        saveLibraryState();
        libraryMode = targetMode;
        libraryTag = targetTag;
        libraryOffset = 0;
        $$("[data-library-mode]").forEach((b) => {
          const active = b.dataset.libraryMode === libraryMode;
          b.classList.toggle("active", active);
          b.setAttribute("aria-pressed", String(active));
        });
        if (currentView !== "library") showView("library");
        else loadLibrary().catch((e) => notice(errorMessage(e)));
      };
      const crumbs = [
        { label: tr("memoryTitle"), onClick: () => showView("memory", { root: true }) },
        { label: tr("allMemories"), onClick: () => switchMode("date") },
        ...(mode !== "date" ? [{
          label: modeLabel,
          onClick: () => switchMode(mode),
        }] : []),
      ];
      if (mode === "tags" && tagId) {
        if (tagId === "__none__") {
          crumbs.push({
            label: "无标签",
            onClick: memId ? () => clearLibraryDetail() : null,
          });
        } else {
          const chain = tagChain(tagId);
          chain.forEach((t, idx) => {
            const isTargetTag = idx === chain.length - 1;
            crumbs.push({
              label: t.name,
              raw: true,
              onClick: !isTargetTag
                ? () => {
                    expandedTags.add(t.id);
                    switchMode("tags", t.id);
                  }
                : memId
                  ? () => clearLibraryDetail()
                  : null,
            });
          });
        }
      }
      if (memId && selectedMemory) {
        crumbs.push({ label: titleOf(selectedMemory), raw: true });
      }
      window.ShirosNavigation.setCrumbs(crumbs, {
        key: `view:library:${mode}:${tagId || ""}:${memId || ""}`,
        replace: replaceHistory,
        restore: async () => {
          saveLibraryState();
          libraryMode = mode;
          libraryTag = tagId;
          libraryOffset = 0;
          $$("[data-library-mode]").forEach((b) => {
            const active = b.dataset.libraryMode === libraryMode;
            b.classList.toggle("active", active);
            b.setAttribute("aria-pressed", String(active));
          });
          const restoration = navRestore;
          await showView("library", { restore: true });
          if (restoration !== navRestore) return;
          await loadTags();
          if (restoration !== navRestore) return;
          await loadLibrary();
          if (restoration !== navRestore) return;
          if (memId) await selectMemory(memId, "library");
          else clearLibraryDetail();
        },
      });
    }
  }

  function applyLanguage() {
    window.ShirosI18n.setLocale(lang);
    syncSearchModes();
    $("#queue-total").hidden = currentView !== "review";
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    $$("[data-i18n]").forEach((el) => text(el, tr(el.dataset.i18n)));
    $$("[data-i18n-placeholder]").forEach((el) =>
      window.ShirosI18n.attribute(el, "placeholder", tr(el.dataset.i18nPlaceholder)),
    );
    window.ShirosI18n.text($("#desktop-settings-open span"), ui("设置"));
    if (["conversation", "memory", "library", "review", "import", "personal"].includes(currentView)) {
      updateAppBreadcrumbs(true);
    } else {
      window.ShirosNavigation.refresh();
    }
  }
  function notice(message, info = false) {
    const el = $("#notice");
    text(el, message);
    el.classList.toggle("info", info);
    el.classList.remove("hidden");
  }
  function clearNotice() {
    $("#notice").classList.add("hidden");
  }
  function toast(message) {
    const el = $("#toast");
    text(el, message);
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2800);
  }
  async function exportMemory(id, anchor) {
    try {
      const response = await window.ShirosMotion.request('/ui-api/export-md', {
        method: 'POST', headers: {'Content-Type': 'application/json', 'X-Shiros-Token': token},
        body: JSON.stringify(id ? {id} : {}),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(ui('操作失败：{0}', data.error || response.status));
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = id ? 'shiros-memory.md' : 'shiros-memories.md';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (error) {
      window.ShirosFeedback.show(error.message, anchor, 'error');
    }
  }
  $('#export-memories-md').onclick = () => exportMemory(null, $('.view:not(.hidden)'));
  document.addEventListener('shiros-memory-selected', ({detail: {id, panel}}) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary-button memory-export-button';
    text(button, ui('导出此记忆 .md'));
    button.onclick = () => exportMemory(id, panel);
    (panel.querySelector('.memory-body-actions') || panel).prepend(button);
  });
  const memoryId = (item) => item.memory_id ?? item.id ?? "";
  const candidateId = (item) => item.id ?? item.candidate_id ?? "";
  const titleOf = (item) =>
    item.title ||
    item.label ||
    (lang === "zh" ? ui("未命名内容") : "Untitled item");
  const contentOf = (item) =>
    item.text ?? item.content ?? item.normalized_text ?? item.body ?? "";
  function date(value) {
    if (!value) return "—";
    const d = new Date(value);
    return Number.isNaN(d.valueOf())
      ? String(value)
      : (() => {
          if (!dateFormatters.has(lang)) dateFormatters.set(lang,
            new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en", {dateStyle: "medium", timeStyle: "short"}));
          return dateFormatters.get(lang).format(d);
        })();
  }
  function kindName(value) {
    if (String(value).startsWith("art.")) return (lang === "zh" ? "艺术库 · " : "Art · ") + String(value).slice(4);
    const names = {
      text: "kindText",
      markdown: "kindMarkdown",
      md: "kindMarkdown",
      json: "kindJson",
      csv: "kindCsv",
    };
    return tr(names[String(value || "text").toLowerCase()] || "kindText");
  }
  let sessionCheck;
  async function api(action, payload = {}, signal) {
    if (!token)
      throw Object.assign(new Error("permission.denied"), {
        code: "permission.denied",
      });
    const response = await window.ShirosMotion.request(`/ui-api/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shiros-Token": token },
      body: JSON.stringify(payload), signal,
    });
    let data = {};
    try {
      data = await response.json();
    } catch (_) {}
    if (!response.ok) {
      const code =
        data.error ||
        (response.status === 403 ? "permission.denied" : "request.failed");
      if (response.status === 403 && code === "permission.denied") {
        if (action === "session") {
          sessionStorage.removeItem("shiros-token");
          token = "";
          lockWorkbench();
        } else if (token) {
          sessionCheck ??= api("session").catch(() => {}).finally(() => { sessionCheck = null; });
          await sessionCheck;
        }
      }
      if (action === "library" && payload.memory_mode && response.status === 422)
        throw Object.assign(new Error(code), { code: "memory.restart_required" });
      throw Object.assign(new Error(code), { code, status: response.status });
    }
    if (!readActions.has(action)) { libraryCache.clear(); tagsLoadedAt = 0; libraryLoadedAt = 0; }
    if (['tag-create', 'tag-update', 'tag-delete'].includes(action))
      document.dispatchEvent(new CustomEvent('shiros-memory-tags-changed'));
    if (['approve', 'revoke', 'edit', 'memory-edit', 'evidence-confirm', 'set-memory-tags'].includes(action) ||
        (action === 'personal-entry-save' && (data.edited || data.status === 'approved')))
      document.dispatchEvent(new CustomEvent('shiros-memory-changed'));
    return data;
  }
  function lockWorkbench() {
    const screen = $("#locked-screen");
    $(".shell").inert = true;
    if (!screen.classList.contains("hidden")) return;
    document.querySelectorAll("dialog[open]").forEach(dialog => dialog.close());
    screen.classList.remove("hidden");
    screen.focus();
  }
  function errorMessage(error, fallback = "actionFailed") {
    if (error.code === "memory.restart_required") return lang === "zh"
      ? "请重启工作台后台以启用语义检索，关键词模式仍可用。"
      : "Restart the workbench service for semantic search. Keyword search is still available.";
    if (error.code === "candidate.revision_conflict") return tr("revisionConflict");
    if (error.code === "memory.revision_conflict") return tr("memoryRevisionConflict");
    if (error.code === "candidate.closed") return tr("candidateClosed");
    if (error.code === "permission.denied") {
      return tr(token ? "actionDenied" : "permission");
    }
    return tr(fallback);
  }
  if (!token) lockWorkbench();
  function renderStats(stats = {}) {
    if (stats.memories != null) memoryTotal = stats.memories;
    text($("#memory-count"), memoryTotal);
    const pending = stats.queue_total ?? stats.candidates;
    if (pending != null) {
      text($("#candidate-count"), pending);
      text($("#queue-total"), pending);
    }
  }
  async function loadSession() {
    try {
      const data = await api("session");
      window.ShirosResume?.init(data.resume);
      if (data.locale && ["zh", "en"].includes(data.locale)) lang = data.locale;
      if (data.scope) text($("#scope-label"), data.scope);
      renderStats(data.stats);
      applyLanguage();
    } catch (e) {
      notice(errorMessage(e, "loadFailed"));
    }
  }
  function memoryTimestamp(item) {
    return item.added_at || item.created_at || item.updated_at || item.observed_at;
  }

  function indexExcerpt(body) {
    // Imported records often open with a block of catalogue fields.
    const lines = body.slice(0, 2000).split(/\r?\n|(?=【[^【】\n]{1,12}】)/u)
      .map(line => line.trim()).filter(Boolean);
    const prose = lines.filter(line => !/^#{1,6}\s|^【[^】]+】$/u.test(line));
    const fields = /^【(?:记录类型|主题|日期|时间范围|适用范围|环境|状态)】/u;
    const excerpt = prose.find(line => !fields.test(line)) || prose.find(line => /^【状态】/u.test(line)) || prose[0] || lines[0] || "";
    return excerpt.replace(/^(?:#{1,6}|[-*+]|\d+[.)])\s+/u, "")
      .replace(/^【([^】]+)】\s*(?=\S)/u, "$1 · ")
      .replace(/`([^`\n]+)`/g, "$1").slice(0, 260);
  }

  function indexHeading(button, title, fullTitle, sourceKind) {
    const parts = String(fullTitle).split(/｜|\s+\|\s+/u).map(part => part.trim());
    const structured = parts.length === 3 && parts.every(Boolean) && !/^\d{4}[-年/]/u.test(parts[2]);
    const line = document.createElement("span");
    line.className = "index-context";
    const domain = document.createElement("span");
    domain.className = "index-domain";
    text(domain, structured ? parts[0] : sourceKind);
    line.append(domain);
    if (structured) {
      const category = document.createElement("span");
      category.className = "index-record-type";
      text(category, parts[2]);
      line.append(category);
      text(title, parts[1]);
    }
    button.title = String(fullTitle);
    button.append(line);
    return structured;
  }

  function markMemoryMatches(node, terms) {
    const parts = node.textContent.split(terms);
    if (parts.length === 1) return;
    node.replaceChildren(...parts.map((part, index) => {
      if (index % 2 === 0) return document.createTextNode(part);
      const mark = document.createElement("mark");
      mark.textContent = part;
      return mark;
    }));
  }

  function card(item, selected, type, terms) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `list-item${selected ? " selected" : ""}`;
    button.dataset.memoryId = String(memoryId(item));
    button.setAttribute("aria-pressed", String(selected));
    const title = document.createElement("span");
    title.className = "item-title";
    const fullTitle = titleOf(item);
    const index = type === "memory";
    text(title, fullTitle);
    const snippet = document.createElement("span");
    snippet.className = "item-snippet";
    const body = String(item.search_excerpt || contentOf(item));
    let excerpt = index ? indexExcerpt(body) : body.slice(0, 400);
    const hit = terms && body.match(terms);
    if (hit && !terms.test(excerpt)) {
      const start = Math.max(0, hit.index - 20);
      excerpt = (start ? "…" : "") + body.slice(start, hit.index + hit[0].length + 100).trim();
    }
    text(snippet, excerpt);
    const meta = document.createElement("span");
    meta.className = "item-meta";
    const kind = type === "library" && libraryMode === "logs" && reportLabels[item.category]
      ? ui(reportLabels[item.category]) : kindName(item.kind || item.source_kind);
    const structured = index && indexHeading(button, title, fullTitle, kind);
    if (!index || (structured && kind !== tr("kindText"))) {
      const tag = document.createElement("span");
      tag.className = "item-kind";
      text(tag, kind);
      meta.append(tag);
    }
    if (item.evidence && item.evidence.ev) {
      const evBadge = document.createElement("span");
      evBadge.className = "item-kind";
      text(evBadge, `${item.evidence.ev}·${item.evidence.label}`);
      meta.append(evBadge);
    }
    const when = document.createElement("span");
    when.className = "item-date";
    text(when, date(memoryTimestamp(item)));
    meta.append(when);
    button.append(title, snippet, meta);
    if (terms) {
      button.querySelectorAll(".index-domain, .index-record-type, .item-title, .item-snippet")
        .forEach(node => markMemoryMatches(node, terms));
    }
    button.addEventListener("click", () => {
      if (type !== "memory" && type !== "library") return selectCandidate(candidateId(item));
      const opening = selectMemory(memoryId(item), type);
      if (type === "memory" || (innerWidth <= 850 && !personalArchiveView())) {
        const panel = $("#" + type + "-detail");
        panel.tabIndex = -1;
        panel.focus({preventScroll:true});
      }
      return opening;
    });
    return button;
  }
  function emptyList(container, heading, sub, action) {
    const wrap = document.createElement("div");
    wrap.className = "empty-list";
    const h = document.createElement("strong");
    text(h, heading);
    const p = document.createElement("span");
    text(p, sub);
    wrap.append(h, p);
    if (action) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "secondary-button empty-cta";
      text(b, action.label);
      b.addEventListener("click", action.run);
      wrap.append(b);
    }
    container.replaceChildren(wrap);
  }
  function renderMemoryList(appendFrom = 0) {
    const list = $("#memory-list"),
      filtered = memories;
    const search = $("#memory-search");
    const query = search.value.trim();
    text($("#memory-result-meta"), query
      ? `${filtered.length} / ${memorySearchTotal} ${tr("searchCount")}${searchStatus(memorySearchInfo)}`
      : `${tr("recentCount")} ${filtered.length} / ${tr("totalCount")} ${memoryTotal}`);
    if (!filtered.length) {
      emptyList(
        list,
        query ? tr("noResults") : tr("noMemories"),
        query ? tr("noResultsSub") : tr("noMemoriesSub"),
        query
          ? { label: lang === "zh" ? "清除搜索" : "Clear search", run: () => {
              search.value = "";
              search.dispatchEvent(new Event("input", {bubbles: true}));
              search.focus();
            } }
          : { label: tr("startImport"), run: () => showView("import") },
      );
      return;
    }
    if (!appendFrom) list.replaceChildren();
    const fragment = document.createDocumentFragment();
    const groupByMonth = !query;
    const terms = query && new RegExp("(" + query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "iu");
    const monthFormat = new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en", {year: "numeric", month: "long"});
    const monthOf = item => {
      const value = memoryTimestamp(item);
      const d = value && new Date(value);
      if (!d || !Number.isFinite(d.getTime())) return lang === "zh" ? "未注明日期" : "Undated";
      return monthFormat.format(d);
    };
    let previous = appendFrom && groupByMonth ? monthOf(filtered[appendFrom - 1]) : "";
    for (const item of filtered.slice(appendFrom)) {
      if (groupByMonth) {
        const month = monthOf(item);
        if (month !== previous) {
          const heading = document.createElement("h2");
          heading.className = "index-month";
          text(heading, month);
          fragment.append(heading);
        }
        previous = month;
      }
      fragment.append(card(item, String(memoryId(item)) === String(selectedMemory?.id), "memory", terms));
    }
    list.append(fragment);
  }
  function createMeta(label, value) {
    const cell = document.createElement("div");
    cell.className = "meta-cell";
    const l = document.createElement("span");
    l.className = "meta-label";
    text(l, label);
    const v = document.createElement("span");
    v.className = "meta-value";
    text(v, value);
    cell.append(l, v);
    return cell;
  }
  function evidenceDescription(provenance, evidence) {
    if (evidence && evidence.ev) {
      return `${evidence.ev} · ${evidence.label} (${evidence.fresh || "evergreen"})`;
    }
    const labels = {
      fact: ["E5 · 核实事实", "E5 · Verified fact"],
      explicit_statement: ["E4 · 亲述", "E4 · Explicit statement"],
      derived_fact: ["E3 · 派生", "E3 · Derived fact"],
      pattern: ["E2 · 规律", "E2 · Pattern"],
      inference: ["E1 · 推断", "E1 · Inference"],
      hypothesis: ["E0 · 假说", "E0 · Hypothesis"],
      model_guess: ["E0 · 待核", "E0 · Unverified"],
    };
    const column = lang === "zh" ? 0 : 1;
    const label = (labels[provenance.level] || ["E0 · 待核", "E0 · Unverified"])[column];
    const status = provenance.verified === true
      ? ["已核验", "Verified"]
      : provenance.level === "model_guess" && provenance.confidence === 0
        ? ["尚未评定", "Not assessed"]
        : ["未独立核验", "Not independently verified"];
    return `${label} · ${status[column]}`;
  }
  function detailHeader(item, actions = []) {
    const header = document.createElement("div");
    header.className = "detail-header";
    const h = document.createElement("h2");
    text(h, titleOf(item));
    const buttons = document.createElement("div");
    buttons.className = "detail-actions";
    actions.forEach(({ label, cls, run }) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = cls || "secondary-button";
      text(b, label);
      b.addEventListener("click", async (event) => {
        b.disabled = true;
        try { await run(event); }
        catch (error) { if (error.name !== 'AbortError') notice(errorMessage(error)); }
        finally { b.disabled = false; }
      });
      buttons.append(b);
    });
    header.append(h, buttons);
    return header;
  }
  function contentBlock(value, label, options = {}) {
    const block = document.createElement("section"), h = document.createElement("h3");
    text(h, label);
    const prose = document.createElement("div"); prose.className = "prose";
    block.className = "source-block"; block.append(h, prose);
    let status;
    if (options.mainBody) {
      prose.classList.add("memory-body-reader");
      status = document.createElement('span'); status.className = 'reader-status';
      text(status, lang === 'zh' ? '向下滚动继续阅读' : 'Scroll down to continue reading');
      h.append(status);
    }
    window.ShirosTextScroll.mount(prose, {
      text: String(value || "—"), retryLabel: lang === "zh" ? "重新加载" : "Retry",
      ...options,
      onComplete: () => {
        if (status) text(status, lang === 'zh' ? '全文已加载' : 'Full text loaded');
      },
    });
    return block;
  }
  async function selectMemory(id, context = "memory") {
    const panel = $(`#${context}-detail`);
    const revision = panel.detailRevision = (panel.detailRevision || 0) + 1;
    panel.readerController?.abort(); panel.readerController = new AbortController();
    const signal = panel.readerController.signal;
    const item = (context === "library" ? libraryItems : memories).find((m) => String(memoryId(m)) === String(id));
    const isPerson = context === 'library' && libraryMode === 'person_note';
    selectedMemory = { ...(item || {}), id };
    $$(`#${context}-list .list-item`).forEach(button => {
      const selected = button.dataset.memoryId === String(id);
      button.classList.toggle('selected', selected); button.setAttribute('aria-pressed', String(selected));
    });
    const openingFromIndex = context === "memory" && currentView === context && !panel.dataset.memoryId;
    if (openingFromIndex) memoryIndexScrollTop = $("#memory-list").scrollTop;
    panel.dataset.memoryId = String(id);
    if (openingFromIndex && innerWidth > 850) {
      $("#memory-list .list-item.selected")?.scrollIntoView({block: "nearest"});
    }
    if (currentView === context) updateAppBreadcrumbs();
    if (isPerson) emptyList(panel, ui('加载人物档案…'), '');
    else panel.replaceChildren(detailHeader(item || {}, []));
    panel.scrollTop = 0;
    panel.setAttribute("aria-busy", "true");
    try {
      const data = await api("memory-preview", { id }, signal);
      if (revision !== panel.detailRevision) return;
      const memory = data.memory || data;
      selectedMemory = { ...memory, id: memoryId(memory) || id };
      if (currentView === context) updateAppBreadcrumbs(true);
      const revoke = () =>
        confirmAction(
          "revokeTitle",
          "revokeCopy",
          "confirmRevoke",
          async () => {
            await api("revoke", { id: memoryId(memory) || id, kind: "memory" });
            toast(tr("revokedSuccess"));
            if (context === "memory") clearMemoryDetail();
            else clearLibraryDetail();
            if (context === "library") await loadLibrary(); else await refreshMemory();
          },
        );
      const actions = [];
      if (memory.evidence?.ev !== "E5") {
        actions.push({
          label: lang === "zh" ? "确认为已核实 (E5)" : "Confirm Verified (E5)",
          cls: "secondary-button",
          run: async () => {
            await api("evidence-confirm", {
              id: memoryId(memory) || id,
              target_code: "E5",
            });
            toast(lang === "zh" ? "已升格为 E5 已核实" : "Promoted to E5 Verified");
            if (context === "library") {
              await loadLibrary();
              await selectMemory(id, context);
            } else await refreshMemory();
          },
        });
      }
      actions.push({ label: tr("revoke"), cls: "danger-button", run: revoke });
      let metadataPanel = panel;
      if (isPerson) {
        await mountPersonDetail(panel, id, memory, data, signal);
        if (signal.aborted) return;
        metadataPanel = document.createElement('details');
        metadataPanel.className = 'people-record-details';
        const summary = document.createElement('summary');
        text(summary, ui('记录详情'));
        metadataPanel.append(summary, detailHeader(memory, actions));
        panel.append(metadataPanel);
      } else {
        const header = detailHeader(memory, actions);
        panel.replaceChildren(header);
        if (context === "memory") {
          const heading = header.querySelector("h2");
          const identity = document.createElement("div");
          identity.className = "memory-record-heading";
          indexHeading(identity, heading, titleOf(memory), kindName(memory.kind || memory.source_kind));
          header.prepend(identity);
          identity.append(heading);
        }
        panel.append(contentBlock(contentOf(memory), tr("memoryContent"), {
          hasMore: data.has_more, nextOffset: data.next_offset, signal, mainBody: true,
          loadMore: offset => api("memory-text", {id, revision: memory.revision, text_offset: offset}, signal),
          onError: error => notice(errorMessage(error, "loadFailed")),
        }));
        const body = panel.querySelector('.source-block');
        const editButton = document.createElement('button');
        editButton.type = 'button'; editButton.className = 'secondary-button memory-edit-button';
        text(editButton, memoryDrafts.has(String(id)) ? (lang === 'zh' ? '继续编辑' : 'Resume editing') : (lang === 'zh' ? '编辑正文' : 'Edit text'));
        const bodyActions = document.createElement('div'); bodyActions.className = 'memory-body-actions';
        bodyActions.append(editButton); body.append(bodyActions);
        editButton.onclick = () => editMemoryInline(id, context, body, editButton, signal);
        if (context === "memory") body.after(header.querySelector(".detail-actions"));
        window.ShirosMemoryControls.fitReader(panel, signal);
        window.ShirosMemoryControls.scrollTop(body.querySelector('.memory-body-reader'), '正文回到顶部');
      }
      document.dispatchEvent(new CustomEvent("shiros-memory-selected", {detail: {id, panel}}));
      await loadTags();
      if (revision !== panel.detailRevision) return;
      const assigned = memory.tags || (await api("memory-tags", { id })).items || [];
      if (revision !== panel.detailRevision) return;
      metadataPanel.append(tagPicker(id, assigned, context));
      const meta = document.createElement("div");
      meta.className = "meta-grid";
      meta.append(
        createMeta(tr("created"), date(memory.created_at)),
        createMeta(lang === "zh" ? ui("版本") : "Revision", memory.revision),
        createMeta(tr("source"), data.source?.title || memory.provenance?.source_id || "—"),
        createMeta(
          tr("status"),
          memory.hidden ? tr("hideLabel") : tr("visibleLabel"),
        ),
      );
      metadataPanel.append(meta);
      const sourceDisclosure = document.createElement('details');
      sourceDisclosure.className = 'memory-source-disclosure';
      const sourceSummary = document.createElement('summary');
      text(sourceSummary, tr('originalProvenance')); sourceDisclosure.append(sourceSummary);
      const sourceContents = document.createElement('div'); sourceDisclosure.append(sourceContents);
      metadataPanel.append(sourceDisclosure);
      let sourcesLoaded = false, sourcesLoading = false;
      sourceDisclosure.addEventListener('toggle', async () => {
        if (!sourceDisclosure.open || sourcesLoaded || sourcesLoading || signal.aborted) return;
        sourcesLoading = true; sourceDisclosure.setAttribute('aria-busy', 'true');
        try {
          const sourceData = await api('memory-sources', {id, revision: memory.revision}, signal);
          if (signal.aborted) return;
          sourceContents.replaceChildren();
          if (Array.isArray(sourceData.source_records) && sourceData.source_records.length) {
            const records = document.createElement("section");
            records.className = "source-records";
            const heading = document.createElement("h3");
            text(heading, tr("sourceRecords"));
            records.append(heading);
            sourceData.source_records.forEach((record) => {
              const entry = contentBlock(record.text, record.title || record.kind || tr("source"));
              const details = document.createElement("div");
              details.className = "meta-grid";
              details.append(
                createMeta(tr("sourceKind"), record.kind),
                createMeta(tr("sourceLocator"), record.locator || "—"),
                createMeta(tr("observedAt"), date(record.observed_at)),
                createMeta("ID", record.id),
              );
              entry.append(details);
              records.append(entry);
            });
            sourceContents.append(records);
          }
          const source = sourceData.source;
          const provenance = memory.provenance || {};
          if (source && typeof source === "object") {
            const sourceMeta = document.createElement("div");
            sourceMeta.className = "meta-grid";
            sourceMeta.append(
              createMeta(
                tr("source"),
                provenance.source_id || source.id || "—",
              ),
              createMeta(
                tr("created"),
                date(provenance.observed_at || source.created_at),
              ),
              createMeta(lang === "zh" ? "证据性质与核验状态" : "Evidence and verification",
                evidenceDescription(provenance, memory.evidence)),
              createMeta(lang === "zh" ? "置信分值" : "Confidence score",
                provenance.level === "model_guess" && provenance.confidence === 0
                  ? (lang === "zh" ? "未评定（提交默认值）" : "Not assessed (submission default)")
                  : (lang === "zh" ? `原记录值 ${provenance.confidence ?? "—"} · 未校准`
                    : `Recorded value ${provenance.confidence ?? "—"} · Uncalibrated`)),
              createMeta(lang === "zh" ? ui("记录者") : "Recorded by", provenance.created_by),
            );
            sourceContents.append(sourceMeta);
            if (source.safe_text || source.text)
              sourceContents.append(
                contentBlock(source.safe_text || source.text, tr("originalProvenance")),
              );
          }
          sourcesLoaded = true;
        } catch (error) {
          if (error.name !== 'AbortError') notice(errorMessage(error, 'loadFailed'));
        } finally { sourcesLoading = false; sourceDisclosure.removeAttribute('aria-busy'); }
      });
    } catch (e) {
      if (e.name !== 'AbortError' && revision === panel.detailRevision) {
        if (isPerson) emptyList(panel, tr('loadFailed'), '', {
          label: ui('重新加载档案'), run: () => selectMemory(id, context),
        });
        notice(errorMessage(e, "loadFailed"));
      }
    } finally {
      if (revision === panel.detailRevision) panel.removeAttribute("aria-busy");
    }
  }
  async function mountPersonDetail(panel, id, memory, data, signal) {
    const people = window.ShirosPeople;
    const title = titleOf(memory);
    const preview = contentOf(memory);
    const full = async () => {
      const result = await api('memory-editor', {id}, signal);
      if (result.memory.revision !== memory.revision)
        throw Object.assign(new Error('memory.revision_conflict'), {code: 'memory.revision_conflict'});
      return result.memory.text;
    };
    const body = data.has_more && people.header(preview) ? await full() : preview;
    const profile = people.parse(body);
    const lazyLegacyBody = !profile && data.has_more && body === preview;
    if (signal.aborted) return;
    let busy = false;
    const view = people.render({title, profile: profile || {...people.emptyProfile(), intro: lazyLegacyBody ? '' : body},
      legacy: !profile, edit: async add => {
        if (busy || signal.aborted) return;
        busy = true;
        try {
          const original = lazyLegacyBody ? await full() : body;
          if (signal.aborted) return;
          const titleInput = people.profileName(title);
          let previousPayload = '', requestId;
          const editor = people.editor({name: titleInput,
            profile: profile || {...people.emptyProfile(), intro: original},
            failure: errorMessage, cancel: () => {
              editor.form.remove(); view.hidden = false;
              view.querySelector('.people-actions button:last-child')?.focus();
            },
            save: async (subject, value) => {
              const payload = JSON.stringify([subject, value]);
              if (payload !== previousPayload) { previousPayload = payload; requestId = crypto.randomUUID(); }
              const result = await api('personal-entry-save', {personal_entry: 'person_note',
                id, revision: memory.revision, request_id: requestId, title: subject, text: value});
              if (result.review_required) toast(ui('已提交待审'));
              else if (result.edited) toast(ui('人物档案已保存'));
              else throw new Error('personal_entry.not_saved');
              if (signal.aborted || !personalArchiveView() || libraryMode !== 'person_note') return;
              if (result.edited && personRelation && personRelation !== people.header(value)?.relation) personRelation = null;
              await loadLibrary();
              if (personalArchiveView() && libraryMode === 'person_note' && libraryItems.some(item => String(memoryId(item)) === String(id)))
                await selectMemory(id, 'library');
            },
          });
          view.hidden = true;
          view.before(editor.form);
          if (add) editor.addEvent(); else editor.focus();
        } catch (error) { if (error.name !== 'AbortError') notice(errorMessage(error)); }
        finally { busy = false; }
      }});
    if (lazyLegacyBody) view.querySelector('.people-timeline').before(contentBlock(body, ui('原始记录'), {
      hasMore: true, nextOffset: data.next_offset, signal,
      loadMore: offset => api('memory-text', {id, revision: memory.revision, text_offset: offset}, signal),
      onError: error => notice(errorMessage(error, 'loadFailed')),
    }));
    panel.replaceChildren(view);
  }
  async function editMemoryInline(id, context, body, button, signal) {
    const key = String(id);
    button.disabled = true;
    try {
      let draft = memoryDrafts.get(key);
      if (!draft) {
        const data = await api('memory-editor', {id}, signal);
        if (signal.aborted) return;
        draft = {text: data.memory.text, revision: data.memory.revision, request_id: crypto.randomUUID()};
        memoryDrafts.set(key, draft);
      }
      const editor = document.createElement('div'); editor.className = 'memory-inline-editor';
      const input = document.createElement('textarea'); input.className = 'memory-body-edit';
      input.setAttribute('aria-label', lang === 'zh' ? '编辑记忆正文' : 'Edit memory text');
      input.value = draft.text; input.spellcheck = false;
      input.addEventListener('input', () => { draft.text = input.value; draft.request_id = crypto.randomUUID(); });
      const actions = document.createElement('div'); actions.className = 'memory-editor-actions';
      const save = document.createElement('button'), cancel = document.createElement('button');
      save.type = cancel.type = 'button'; save.className = 'primary-button'; cancel.className = 'secondary-button';
      text(save, lang === 'zh' ? '保存' : 'Save'); text(cancel, lang === 'zh' ? '取消' : 'Cancel');
      const message = document.createElement('p'); message.className = 'memory-editor-status'; message.setAttribute('role', 'status');
      const reader = body.querySelector('.memory-body-reader'), status = body.querySelector('.reader-status');
      reader.hidden = status.hidden = button.hidden = true;
      const footer = body.querySelector('.memory-body-actions');
      actions.append(save, cancel); editor.append(input, message); footer.before(editor); footer.append(actions);
      window.ShirosMemoryControls.scrollTop(input, '编辑正文回到顶部');
      input.focus();
      cancel.onclick = () => {
        memoryDrafts.delete(key); editor.remove(); actions.remove(); reader.hidden = status.hidden = button.hidden = false;
        button.disabled = false; text(button, lang === 'zh' ? '编辑正文' : 'Edit text'); button.focus();
      };
      save.onclick = async () => {
        save.disabled = cancel.disabled = input.disabled = true; text(message, lang === 'zh' ? '正在保存…' : 'Saving…');
        try {
          const result = await api('memory-edit', {id, ...draft});
          if (!result.edited) {
            text(message, lang === 'zh' ? '修改已提交审核，正文将在通过后更新。' : 'Changes submitted for review.');
            return;
          }
          memoryDrafts.delete(key);
          // Keep loaded cards and their scroll positions; refresh this item's snippet only.
          for (const items of [memories, libraryItems]) {
            const item = items.find(m => String(memoryId(m)) === key);
            if (item) item.text = draft.text.slice(0, 400);
          }
          document.querySelectorAll('.list-item').forEach(card => {
            if (card.dataset.memoryId === key) text(card.querySelector('.item-snippet'), draft.text.slice(0, 400));
          });
          toast(lang === 'zh' ? '正文已保存' : 'Text saved');
          if (!signal.aborted) await selectMemory(id, context);
        } catch (error) {
          text(message, errorMessage(error));
        } finally { save.disabled = cancel.disabled = input.disabled = false; }
      };
    } catch (error) { if (error.name !== 'AbortError') notice(errorMessage(error)); }
    finally { button.disabled = false; }
  }
  async function refreshMemory(query = $("#memory-search").value.trim(), append = false) {
    if (append && (memoryLoading || !memoryHasMore)) return;
    clearTimeout(searchTimer);
    memoryRequestController?.abort();
    const controller = new AbortController(); memoryRequestController = controller;
    const revision = append ? searchRevision : ++searchRevision;
    memoryLoading = true;
    try {
      const from = append ? memories.length : 0;
      if (query && memoryMode !== "keyword") text($("#memory-result-meta"), lang === "zh" ? "检索中…" : "Searching…");
      const data = await api("library", { query, ...memorySearchOptions(query, memoryMode), offset: from, limit: memoryPageSize }, controller.signal);
      if (revision !== searchRevision) return;
      const items = Array.isArray(data.items) ? data.items : [];
      memories = append ? memories.concat(items) : items;
      if (!query) renderStats({ memories: data.total || 0 });
      memorySearchTotal = data.total || 0;
      memoryHasMore = items.length > 0 && memories.length < memorySearchTotal;
      memorySearchInfo = data.search;
      renderMemoryList(from);
      if (!append) $("#memory-list").scrollTop = 0;
      if (!append && selectedMemory && currentView === "memory") {
        const id = memoryId(selectedMemory);
        if (memories.some(m => String(memoryId(m)) === String(id))) await selectMemory(id);
        else clearMemoryDetail();
      }
    } catch (error) {
      if (error.name !== 'AbortError') {
        if (revision === searchRevision) text($("#memory-result-meta"), tr("loadFailed"));
        throw error;
      }
    }
    finally { if (revision === searchRevision) { memoryLoading = false; memoryRequestController = null; } }
  }
  $('#memory-list').addEventListener('scroll', () => {
    const list = $('#memory-list');
    if (list.scrollHeight - list.clientHeight - list.scrollTop < 500)
      refreshMemory(undefined, true).catch(error => notice(errorMessage(error)));
  }, {passive: true});
  async function loadQueue() {
    const data = await api("queue");
    candidates = Array.isArray(data.items) ? data.items : [];
    renderStats({ queue_total: candidates.length });
    const list = $("#review-list");
    if (!candidates.length) {
      emptyList(list, tr("noCandidates"), tr("noCandidatesSub"));
      $("#review-detail").replaceChildren();
      selectedCandidate = null;
      if (currentView === "review") updateAppBreadcrumbs();
      return;
    }
    list.replaceChildren(
      ...candidates.map((item) =>
        card(
          item,
          String(candidateId(item)) === String(selectedCandidate?.id),
          "candidate",
        ),
      ),
    );
    if (
      selectedCandidate &&
      !candidates.some(
        (i) => String(candidateId(i)) === String(selectedCandidate.id),
      )
    )
      selectedCandidate = null;
    if (!selectedCandidate) $("#review-detail").replaceChildren();
    if (currentView === "review") updateAppBreadcrumbs();
  }
  async function selectCandidate(id) {
    const item = candidates.find((c) => String(candidateId(c)) === String(id));
    if (!item) return;
    if (!canLeaveReview()) return;
    selectedCandidate = { ...item, id };
    if (currentView === "review") updateAppBreadcrumbs();
    await loadQueue();
    if (selectedCandidate?.id !== id) return;
    const panel = $("#review-detail");
    panel.scrollTop = 0;
    panel.tabIndex = -1;
    if (currentView === "review") panel.focus({preventScroll:true});
    if (item.library === "art") {
      await window.ShirosContentReview.render(panel, item, async () => {
        selectedCandidate = null;
        await loadQueue();
      });
      return;
    }
    panel.setAttribute("aria-busy", "true");
    try {
      const data = await api("inspect", { id });
      if (selectedCandidate?.id !== id) return;
      const candidate = data.candidate || item;
      selectedCandidate = { ...candidate, id: candidateId(candidate) || id };
      if (currentView === "review") updateAppBreadcrumbs();
      const edit = document.createElement("textarea");
      edit.className = "review-edit";
      edit.id = "candidate-edit";
      edit.value = contentOf(candidate);
      window.ShirosI18n.attribute(edit, "aria-label", tr("editedContent"));
      const label = document.createElement("label");
      label.className = "edit-label";
      label.htmlFor = "candidate-edit";
      text(label, tr("editedContent"));
      const targetEdit = Boolean(candidate.target_memory_id);
      const titleInput = document.createElement("input");
      titleInput.type = "text";
      titleInput.className = "text-input";
      titleInput.id = "candidate-title";
      titleInput.value = candidate.proposed_title ?? data.source?.title ?? "";
      const originalTitle = titleInput.value;
      const titleLabel = document.createElement("label");
      titleLabel.className = "edit-label";
      titleLabel.htmlFor = titleInput.id;
      text(titleLabel, tr("proposedTitle"));
      const sourcesInput = document.createElement("textarea");
      sourcesInput.className = "review-edit source-records-edit";
      sourcesInput.id = "candidate-sources";
      sourcesInput.value = JSON.stringify(candidate.proposed_sources || [], null, 2);
      const originalSources = sourcesInput.value;
      const sourcesLabel = document.createElement("label");
      sourcesLabel.className = "edit-label";
      sourcesLabel.htmlFor = sourcesInput.id;
      text(sourcesLabel, tr("proposedSources"));
      const sourcesError = document.createElement("p");
      sourcesError.className = "form-error";
      sourcesError.setAttribute("role", "status");
      function parseSources() {
        const value = JSON.parse(sourcesInput.value);
        if (!Array.isArray(value) || value.some((record) => !record || typeof record !== "object" || Array.isArray(record)))
          throw new Error(tr("invalidSources"));
        return value;
      }
      const actions = [
        {
          label: tr("reject"),
          cls: "danger-button",
          run: () =>
            confirmAction(
              "rejectTitle",
              "rejectCopy",
              "confirmReject",
              async () => {
                await api("reject", { id });
                toast(tr("rejectedSuccess"));
                selectedCandidate = null;
                await loadQueue();
              },
            ),
        },
        {
          label: tr("approve"),
          cls: "primary-button",
          run: () =>
            confirmAction(
              "approveTitle",
              "approveCopy",
              "confirmApprove",
              async () => {
                await api("approve", { id, revision: candidate.revision });
                toast(tr("approvedSuccess"));
                selectedCandidate = null;
                $("#review-detail").replaceChildren();
                const refreshed = await Promise.allSettled([refreshMemory(), loadQueue()]);
                if (refreshed.some((result) => result.status === "rejected"))
                  toast(tr("approvedRefreshFailed"));
              },
            ),
        },
      ];
      panel.replaceChildren(detailHeader(candidate, actions));
      if (data.content_review) {
        const policy = document.createElement("p");
        policy.textContent = (lang === "zh" ? "一般记忆库 · " : "Memory library · ") +
          data.content_review.policy + " · " + data.content_review.reviewer;
        panel.append(policy);
        for (const reason of data.content_review.reasons || []) {
          const why = document.createElement("p");
          why.textContent = window.ShirosContentReview.reasonText(reason);
          panel.append(why);
        }
      }

      const metadata = document.createElement("p");
      metadata.className = "edit-label";
      const origin = data.source?.origin;
      const sourceLabel = origin === "manual-browser-input" ? ui("本机录入") : origin || "—";
      const level = candidate.suggested_fact_level;
      text(metadata, ui("{0}: {1} · {2}: {3}", tr("source"), sourceLabel,
        tr("evidenceLevel"), level ? evidenceDescription({level}) : "—"));
      panel.append(metadata);
      if (targetEdit) {
        const target = document.createElement("div");
        target.className = "meta-grid";
        target.append(
          createMeta(tr("targetMemory"), candidate.target_memory_id),
          createMeta(tr("baseRevision"), candidate.expected_memory_revision),
        );
        panel.append(target, titleLabel, titleInput);
      }
      panel.append(label, edit);
      if (targetEdit) panel.append(sourcesLabel, sourcesInput, sourcesError);
      const commands = document.createElement("div");
      commands.className = "review-commands";
      const revoke = document.createElement("button");
      revoke.type = "button";
      revoke.className = "danger-button spacer";
      text(revoke, tr("revoke"));
      revoke.addEventListener("click", () =>
        confirmAction(
          "revokeTitle",
          "revokeCopy",
          "confirmRevoke",
          async () => {
            await api("revoke", {
              id: candidate.source_id,
              kind: "intake_source",
            });
            toast(tr("revokedSuccess"));
            selectedCandidate = null;
            await loadQueue();
          },
        ),
      );
      const save = document.createElement("button");
      save.type = "button";
      save.className = "secondary-button";
      text(save, tr("saveEdit"));
      save.addEventListener("click", async () => {
        save.disabled = true;
        try {
          const payload = { id, text: edit.value };
          if (targetEdit) {
            payload.title = titleInput.value;
            payload.sources = parseSources();
          }
          const updated = await api("edit", payload);
          edit.removeAttribute("data-dirty");
          selectedCandidate = updated.candidate || updated;
          toast(tr("savedSuccess"));
          await loadQueue();
          await selectCandidate(id);
        } catch (e) {
          notice(errorMessage(e));
        } finally {
          updateDirtyState();
        }
      });
      function updateDirtyState() {
        const dirty = edit.value !== contentOf(candidate) || (targetEdit &&
          (titleInput.value !== originalTitle || sourcesInput.value !== originalSources));
        edit.toggleAttribute("data-dirty", dirty);
        let valid = true;
        if (targetEdit) {
          try { parseSources(); } catch { valid = false; }
          text(sourcesError, valid ? "" : tr("invalidSources"));
          sourcesInput.setAttribute("aria-invalid", String(!valid));
        }
        panel.querySelector(".primary-button").disabled = dirty || !valid;
        save.disabled = !dirty || !valid;
        text(label, dirty ? tr("unsaved") : tr("editedContent"));
      }
      [edit, titleInput, sourcesInput].forEach((field) => field.addEventListener("input", updateDirtyState));
      updateDirtyState();
      commands.append(revoke, save);
      panel.append(commands);
      if (data.source || data.history) {
        const meta = document.createElement("div");
        meta.className = "meta-grid";
        const source = data.source || {};
        meta.append(
          createMeta(
            tr("source"),
            source.title || source.kind || sourceLabel,
          ),
          createMeta(
            tr("created"),
            date(source.observed_at || candidate.created_at),
          ),
          createMeta(tr("status"), candidate.status === "pending" ? ui("等待审核") : candidate.status || "—"),
        );
        panel.append(meta);
        if (source.id || source.source_id || source.created_by) {
          const ids = document.createElement("details"), heading = document.createElement("summary");
          ids.className = "review-source-ids";
          text(heading, ui("来源标识"));
          ids.append(heading, createMeta(tr("source"), source.source_id || source.id || "—"),
            createMeta(ui("提交人"), source.created_by || "—"));
          panel.append(ids);
        }
        if (source.safe_text || source.text || source.original_text)
          panel.append(
            contentBlock(
              source.safe_text || source.text || source.original_text,
              tr("provenance"),
            ),
          );
      }
    } catch (e) {
      notice(errorMessage(e, "loadFailed"));
    } finally {
      panel.removeAttribute("aria-busy");
    }
  }
  const viewVisits=new Map();
  function showView(name, target = null) {
    if (currentView === 'kb' && name !== 'kb' && window.ShirosKB?.canLeave?.() === false) return false;
    if (target?.root && !restoringBrowser) navRestore = null;
    if (currentView === name && viewVisits.has(name) && !target) {
      closeDrawer();
      if (name === 'art') return openViewEvent('art');
      return;
    }
    if (currentView === "library" && name !== "library") saveLibraryState();
    window.ShirosResume?.leave();
    if (currentView === "music" && name !== "music") {
      document.dispatchEvent(new Event("shiros-music-close"));
    }
    if (currentView === "personal" && name !== "personal") {
      journalRequest?.abort();
      calendarRequest?.abort();
      clearTimeout(personalMidnight);
    }
    if (currentView === "art" && name !== "art") document.dispatchEvent(new Event("shiros-art-close"));
    if (currentView === "files" && name !== "files") document.dispatchEvent(new Event("shiros-files-close"));
    if (currentView === "knowledge" && name !== "knowledge") document.dispatchEvent(new Event("shiros-knowledge-close"));
    if (currentView === "kb" && name !== "kb") document.dispatchEvent(new Event("shiros-kb-close"));
    const recent=Date.now()-(viewVisits.get(name)||0)<15000;if(!recent)viewVisits.set(name,Date.now());
    currentView = name;
    if (["memory", "library"].includes(name) && selectedMemory && !$(
      `#${name}-detail`
    ).dataset.memoryId) {
      if ($("#memory-detail").dataset.memoryId) clearMemoryDetail();
      else clearLibraryDetail();
    }
    if (target?.root && name === "memory") clearMemoryDetail();
    if (target?.root && name === "review") clearCandidateDetail();
    syncPersonalNavigation();
    $("#queue-total").hidden = name !== "review";
    clearNotice();
    $$(".view").forEach((v) =>
      v.classList.toggle("hidden", v.id !== `${name}-view`),
    );
    $$(".nav-item").forEach((button) => {
      const view = button.dataset.view;
      const active = view === name || (name === "music" && view === "art")
        || (name === "finance" && view === "personal")
        || (name === "library" && view === (personalArchiveView() ? "personal" : "memory"));
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    window.ShirosMotion.enter(document.getElementById(`${name}-view`));
    closeDrawer();
    if (["conversation", "memory", "review", "library", "import", "personal"].includes(name)) {
      updateAppBreadcrumbs();
    }
    if (["art", "music", "files", "knowledge", "finance", "kb"].includes(name))
      return openViewEvent(name, target);
    if (name === "conversation") return window.ShirosConversation?.activate();
    if (name === "personal") { renderPersonalDate(); renderRecentJournal(); }
    if (name === "memory"&&!recent)
      return refreshMemory().catch((e) => notice(errorMessage(e, "loadFailed")));
    if (name === "review"&&!recent)
      return loadQueue().catch((e) => notice(errorMessage(e, "loadFailed")));
    if (name === "library" && !target?.restore && (target?.entryId || !recent || activeLibraryKey !== libraryKey() || (datedDiaryMode() && diaryDay)))
      return loadTags().then(loadLibrary).then(() => {
        if (target?.entryId && currentView === "library" && target.mode === libraryMode && target.day === diaryDay)
          return selectMemory(target.entryId, "library");
        if (currentView === "library" && datedDiaryMode() && diaryDay && !selectedMemory && libraryItems.length)
          return selectMemory(memoryId(libraryItems[0]), "library");
        if (currentView === "library" && selectedMemory && libraryItems.some((item) =>
          String(memoryId(item)) === String(selectedMemory.id)))
          return selectMemory(selectedMemory.id, "library");
      }).catch((e) => notice(errorMessage(e, "loadFailed")));
  }
  const reportLabels = {"": "全部报告", batch_report: "批次整理", import_report: "资料导入",
    continuation_report: "阶段续作", maintenance_report: "维护运维", technical_report: "技术变更"};
  const personalCreateLabels = {diary: "写日记", person_note: "新建人物档案", logs: "新建工作报告"};
  function syncPeopleFilters(active) {
    const filters = $('#people-filters');
    filters.hidden = !active;
    if (!active) return;
    if (!filters.childElementCount) {
      for (const relation of [null, ...window.ShirosPeople.relations]) {
        const button = document.createElement('button');
        button.type = 'button'; button.dataset.relation = relation || '';
        text(button, ui(relation || '全部关系'));
        button.onclick = () => {
          if (personRelation === relation) return;
          saveLibraryState(); personRelation = relation;
          loadLibrary().catch(error => notice(errorMessage(error)));
        };
        filters.append(button);
      }
    }
    for (const button of filters.children)
      button.setAttribute('aria-pressed', String(button.dataset.relation === (personRelation || '')));
  }
  function syncPersonalNavigation() {
    const archived = personalArchiveView();
    const mode = currentView === "personal" ? "personal" : currentView === "finance" ? "finance" : archived ? libraryMode : null;
    $("#personal-navigation").classList.toggle("hidden", !mode);
    $("#library-view").classList.toggle("personal-archive-view", archived);
    $('#library-view').classList.toggle('people-library-view', mode === 'person_note');
    syncPeopleFilters(mode === 'person_note');
    const reports = $("#report-filters");
    reports.hidden = mode !== "logs";
    if (mode === "logs" && !reports.childElementCount) {
      for (const [key, label] of Object.entries(reportLabels)) {
        const button = document.createElement("button");
        button.type = "button"; button.dataset.category = key;
        text(button, ui(label));
        button.onclick = () => {
          if (reportCategory === key) return;
          saveLibraryState(); reportCategory = key;
          syncPersonalNavigation();
          loadLibrary().catch(error => notice(errorMessage(error)));
        };
        reports.append(button);
      }
    }
    for (const button of reports.children)
      button.setAttribute("aria-pressed", String(button.dataset.category === reportCategory));
    $("#ai-diary-task").classList.toggle("hidden", mode !== "ai_diary");
    const createLabel = personalCreateLabels[mode];
    const create = $("#personal-entry-add");
    create.classList.toggle("hidden", !createLabel);
    if (createLabel) text(create, ui(createLabel));
    $$("[data-personal-mode]").forEach(button => {
      if (button.dataset.personalMode === mode) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
  }
  function openPersonalArchive(mode, day = null, entryId = null) {
    if (personalArchiveView() && libraryMode === mode && diaryDay === day) return;
    saveLibraryState();
    diaryDay = day;
    libraryMode = mode;
    libraryTag = null;
    libraryOffset = 0;
    $("#library-search").value = "";
    if (day) libraryCache.delete(libraryKey());
    showView("library", entryId ? {entryId, mode, day} : mode);
  }
  $("#private-space-open").addEventListener("click", () => window.location.assign("/private-space"));
  $$("[data-personal-mode], [data-personal-destination]").forEach(button => button.addEventListener("click", () => {
    const mode = button.dataset.personalMode || button.dataset.personalDestination;
    if (mode === "personal" || mode === "finance") showView(mode);
    else openPersonalArchive(mode);
  }));
  $("#personal-write-diary").addEventListener("click", () => {
    openPersonalArchive("diary");
    $("#personal-entry-add").click();
  });


  let personalMidnight, shownMonth = null, calendarRequest;
  const localDay = d => [String(d.getFullYear()).padStart(4, "0"), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");

  let journalKind = "diary", journalRequest;
  const journalKinds = $$("[data-journal-kind]");
  for (const button of journalKinds) {
    button.addEventListener("click", () => {
      if (journalKind === button.dataset.journalKind) return;
      journalKind = button.dataset.journalKind;
      renderRecentJournal();
    });
  }
  $("#journal-archive").addEventListener("click", () => openPersonalArchive(journalKind));

  function journalRow(item, mode) {
    const entry = document.createElement("button");
    entry.type = "button";
    entry.className = "journal-entry";
    const key = item.diary_date, date = key && new Date(key + "T00:00:00");
    const stamp = document.createElement(date && Number.isFinite(date.getTime()) ? "time" : "span");
    if (stamp.tagName === "TIME") {
      const number = document.createElement("strong");
      number.textContent = String(date.getDate()).padStart(2, "0");
      const month = document.createElement("span");
      month.textContent = date.toLocaleDateString(window.ShirosI18n.locale, {year: "numeric", month: "short"});
      stamp.dateTime = key;
      stamp.setAttribute("aria-label", date.toLocaleDateString(window.ShirosI18n.locale, {dateStyle: "long"}));
      stamp.append(number, month);
    } else {
      text(stamp, ui("日期存疑"));
    }
    const copy = document.createElement("span");
    copy.className = "journal-entry-copy";
    const rawTitle = String(titleOf(item));
    const parts = rawTitle.split(/[｜|]/u).map(part => part.trim());
    const topic = parts.length === 3 ? parts[1] : rawTitle;
    const subject = key ? topic.replace(key, "").trim() : topic;
    if (subject) {
      const title = document.createElement("strong");
      title.textContent = subject;
      copy.append(title);
    }
    const body = contentOf(item).replace(/^\s*\d{4}[./年-]\d{1,2}[./月-]\d{1,2}日?[^\S\n]*(?:\r?\n|$)/u, "");
    const snippet = indexExcerpt(body);
    if (snippet || !subject) {
      const preview = document.createElement("span");
      text(preview, snippet || ui(mode === "diary" ? "个人日记" : "AI 日记"));
      copy.append(preview);
    }
    entry.append(stamp, copy);
    entry.onclick = () => openPersonalArchive(mode, key || null, memoryId(item));
    return entry;
  }

  async function renderRecentJournal() {
    if (currentView !== "personal") return;
    journalRequest?.abort();
    const controller = journalRequest = new AbortController(), mode = journalKind;
    const list = $("#journal-recent-list"), archive = $("#journal-archive");
    for (const button of journalKinds) button.setAttribute("aria-pressed", String(button.dataset.journalKind === mode));
    const message = value => {
      const row = document.createElement("p");
      row.className = "journal-message";
      row.setAttribute("role", "status");
      text(row, ui(value));
      list.replaceChildren(row);
      return row;
    };
    if (list.dataset.mode !== mode || !list.childElementCount) {
      message("正在读取…");
      list.dataset.mode = mode;
      text(archive, ui(mode === "diary" ? "打开日记库" : "打开 AI 日记库"));
    }
    list.setAttribute("aria-busy", "true");
    try {
      const page = await api("library", {...diaryPartition(mode), offset: 0, limit: 4}, controller.signal);
      if (controller.signal.aborted) return;
      if (page.items.length) list.replaceChildren(...page.items.map(item => journalRow(item, mode)));
      else message(mode === "diary" ? "还没有个人日记" : "还没有 AI 日记");
      text(archive, page.total ? ui("查看全部 {0} 篇", page.total) : ui(mode === "diary" ? "打开日记库" : "打开 AI 日记库"));
    } catch (error) {
      if (controller.signal.aborted) return;
      const row = message("日记加载失败");
      text(archive, ui(mode === "diary" ? "打开日记库" : "打开 AI 日记库"));
      const retry = document.createElement("button");
      retry.type = "button";
      text(retry, ui("重试"));
      retry.onclick = renderRecentJournal;
      row.append(retry);
    } finally {
      if (!controller.signal.aborted) list.removeAttribute("aria-busy");
    }
  }

  function switchMonth(offset) {
    const base = shownMonth || new Date();
    const next = new Date(base.getFullYear(), base.getMonth() + offset, 1);
    if (next.getFullYear() < 100 || next.getFullYear() > 9999) return;
    shownMonth = next;
    renderPersonalDate();
  }
  $("#personal-prev-month").onclick = () => switchMonth(-1);
  $("#personal-next-month").onclick = () => switchMonth(1);
  $("#personal-current-month").onclick = () => {
    shownMonth = null;
    renderPersonalDate();
    $("#personal-prev-month").focus();
  };
  // An open desktop workbench can serve the new assets before its Python process restarts.
  async function legacyDiaryRows(prefix, query, signal, mode) {
    const entries = [];
    let offset = 0;
    while (true) {
      const page = await api("library", {...diaryPartition(mode), query: query || prefix, offset, limit: 100}, signal);
      entries.push(...page.items.filter(item => item.diary_date?.startsWith(prefix)));
      offset += page.items.length;
      if (!page.items.length || offset >= page.total) return entries;
    }
  }
  function diaryPartition(mode) {
    return mode === "ai_diary" ? {personal_archive: mode} : {diary: true};
  }
  async function legacyMarkers(month, signal, mode) {
    const days = {};
    for (const item of await legacyDiaryRows(month + "-", "", signal, mode))
      days[item.diary_date] = (days[item.diary_date] || 0) + 1;
    return days;
  }
  async function diaryMarkers(month, signal) {
    try {
      const counts = await api("diary-calendar", {diary_month: month}, signal);
      return [counts.days, counts.ai_days ?? await legacyMarkers(month, signal, "ai_diary")];
    } catch (error) {
      if (error.status !== 422) throw error;
      return Promise.all(["diary", "ai_diary"].map(mode => legacyMarkers(month, signal, mode)));
    }
  }
  async function dayEntries(day, query, offset, signal, mode) {
    try {
      return await api("library", {...diaryPartition(mode), diary_day: day, query, offset, limit: libraryLimit}, signal);
    } catch (error) {
      if (error.status !== 422 && !(mode === "ai_diary" && error.code === "request.invalid")) throw error;
      const rows = await legacyDiaryRows(day, query, signal, mode);
      return {items: rows.slice(offset, offset + libraryLimit), total: rows.length};
    }
  }
  function chooseDiary(key, personal, ai) {
    if (!personal || !ai) return openPersonalArchive(ai ? "ai_diary" : "diary", key);
    const panel = $("#diary-choice");
    const heading = document.createElement("strong");
    heading.textContent = key;
    panel.replaceChildren(heading);
    for (const [mode, label, count] of [["diary", "个人日记", personal], ["ai_diary", "AI 日记", ai]]) {
      const button = document.createElement("button");
      button.type = "button"; button.className = mode === "diary" ? "personal-dot" : "ai-dot";
      text(button, ui("{0} · {1} 篇", ui(label), count));
      button.onclick = () => openPersonalArchive(mode, key);
      const group = document.createElement("div"); group.className = "diary-choice-group";
      group.append(button); panel.append(group);
      dayEntries(key, "", 0, calendarRequest.signal, mode).then(page => {
        if (!group.isConnected || panel.hidden) return;
        for (const item of page.items.slice(0, 4)) {
          const entry = document.createElement("button"); entry.type = "button";
          const title = titleOf(item).split(/[｜|]/)[1] || titleOf(item);
          entry.textContent = title.replace(key, "").trim() || title;
          entry.onclick = () => openPersonalArchive(mode, key, memoryId(item));
          group.append(entry);
        }
      }).catch(error => { if (error.name !== "AbortError" && group.isConnected) notice(errorMessage(error)); });
    }
    panel.hidden = false;
    panel.querySelector("button").focus();
  }
  async function renderPersonalDate() {
    if (currentView !== "personal") return;
    calendarRequest?.abort();
    const controller = calendarRequest = new AbortController();
    const now = new Date(), display = shownMonth || now;
    const year = display.getFullYear(), month = display.getMonth();
    const locale = window.ShirosI18n.locale, todayKey = localDay(now);
    $("#personal-month").textContent = display.toLocaleDateString(locale, {year: "numeric", month: "long"});
    const today = $("#personal-today");
    today.dateTime = todayKey;
    today.querySelector("strong").textContent = now.toLocaleDateString(locale, {month: "long", day: "numeric"});
    today.querySelector("span").textContent = now.toLocaleDateString(locale, {weekday: "long"});
    $("#personal-current-month").hidden = year === now.getFullYear() && month === now.getMonth();
    const calendar = $("#personal-calendar");
    $("#diary-choice").hidden = true;
    calendar.replaceChildren();
    const weekdayFormat = new Intl.DateTimeFormat(locale, {weekday: "narrow"});
    for (let i = 0; i < 7; i++) {
      const day = document.createElement("small");
      day.textContent = weekdayFormat.format(new Date(2024, 0, 1 + i));
      calendar.append(day);
    }
    const firstColumn = (new Date(year, month, 1).getDay() + 6) % 7;
    const length = new Date(year, month + 1, 0).getDate();
    for (let n = 1; n <= length; n++) {
      const day = document.createElement("button");
      const key = localDay(new Date(year, month, n));
      day.type = "button"; day.dataset.day = key; day.textContent = n;
      day.setAttribute("aria-label", key);
      if (n === 1) day.style.gridColumnStart = String(firstColumn + 1);
      if (key === todayKey) { day.className = "today"; day.setAttribute("aria-current", "date"); }
      day.disabled = true;
      calendar.append(day);
    }
    clearTimeout(personalMidnight);
    personalMidnight = setTimeout(renderPersonalDate, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now);
    const status = $("#personal-calendar-status");
    status.textContent = "";
    try {
      const [days, aiDays] = await diaryMarkers(localDay(display).slice(0, 7), controller.signal);
      if (controller.signal.aborted) return;
      for (const button of calendar.querySelectorAll("[data-day]")) {
        const key = button.dataset.day, personal = days[key] || 0, ai = aiDays[key] || 0;
        button.disabled = false;
        button.classList.toggle("has-diary", personal > 0);
        button.classList.toggle("has-ai-diary", ai > 0);
        button.onclick = () => chooseDiary(key, personal, ai);
        const labels = [key];
        if (personal) labels.push(ui("{0} · {1} 篇", ui("个人日记"), personal));
        if (ai) labels.push(ui("{0} · {1} 篇", ui("AI 日记"), ai));
        button.setAttribute("aria-label", labels.join(" · "));
      }
    } catch (error) {
      if (!controller.signal.aborted) text(status, ui("日记标记加载失败"));
    }
  }
  document.addEventListener("shiros-locale-changed", renderPersonalDate);
  document.addEventListener("shiros-memory-changed", renderPersonalDate);
  window.addEventListener("focus", renderPersonalDate);
  document.addEventListener("shiros-locale-changed", renderRecentJournal);
  document.addEventListener("shiros-memory-changed", renderRecentJournal);
  window.addEventListener("focus", renderRecentJournal);
  function personalDialog(title) {
    const dialog = document.createElement("dialog");
    dialog.className = "finance-dialog personal-entry-dialog";
    const heading = document.createElement("h2");
    heading.id = "personal-dialog-heading";
    dialog.setAttribute("aria-labelledby", heading.id);
    text(heading, ui(title));
    dialog.append(heading);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove(), {once: true});
    return dialog;
  }
  function personalField(form, label, input) {
    const field = document.createElement("label");
    field.className = "finance-field";
    const caption = document.createElement("span");
    text(caption, ui(label));
    field.append(caption, input);
    form.append(field);
  }
  function createPerson() {
    const dialog = personalDialog(personalCreateLabels.person_note);
    dialog.classList.add('people-dialog');
    const editor = window.ShirosPeople.editor({events: false, suggestRelation: true, failure: errorMessage,
      cancel: () => dialog.close(), save: async (title, body) => {
        const result = await api('personal-entry-save', {personal_entry: 'person_note', title, text: body});
        if (result.status !== 'approved' && result.status !== 'pending') throw new Error('personal_entry.not_saved');
        dialog.close();
        if (result.status === 'pending') { toast(ui('已提交待审')); return; }
        if (!personalArchiveView() || libraryMode !== 'person_note') return;
        personRelation = null;
        $('#library-search').value = '';
        await loadLibrary();
        if (personalArchiveView() && libraryMode === 'person_note') await selectMemory(result.memory_id, 'library');
      },
    });
    dialog.append(editor.form);
    dialog.showModal();
    editor.focus();
  }
  $("#personal-entry-add").addEventListener("click", () => {
    const mode = libraryMode;
    if (mode === 'person_note') return createPerson();
    const kind = mode === "logs" ? "report" : mode;
    if (!personalCreateLabels[mode]) return;
    const dialog = personalDialog(personalCreateLabels[mode]);
    const form = document.createElement("form");
    const title = document.createElement("input");
    title.required = mode !== "diary";
    title.maxLength = mode === "diary" ? 160 : 180;
    const date = document.createElement("input");
    if (mode === "diary") {
      date.type = "date";
      date.required = true;
      const now = new Date();
      date.value = diaryDay || [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
      personalField(form, "日记日期", date);
    }
    personalField(form, mode === "diary" ? "标题（可选）" : "标题", title);
    const body = document.createElement("textarea");
    body.rows = 9;
    body.maxLength = 100000;
    body.required = true;
    personalField(form, "正文", body);
    const error = document.createElement("p");
    error.className = "finance-form-error";
    error.setAttribute("role", "alert");
    const footer = document.createElement("footer");
    footer.className = "finance-dialog-footer";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "secondary-button";
    text(cancel, tr("cancel"));
    cancel.onclick = () => dialog.close();
    const save = document.createElement("button");
    save.type = "submit";
    save.className = "primary-button";
    text(save, ui("保存"));
    footer.append(cancel, save);
    form.append(error, footer);
    dialog.append(form);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const subject = mode === "diary" ? [date.value, title.value.trim()].filter(Boolean).join(" ") : title.value.trim();
      save.disabled = true;
      text(error, "");
      try {
        const result = await api("personal-entry-save", {personal_entry: kind, title: subject, text: body.value});
        if (result.status !== "approved" && result.status !== "pending") {
          throw new Error("personal_entry.not_saved");
        }
        dialog.close();
        if (result.status === "pending") toast(ui("已提交待审"));
        else {
          $("#library-search").value = "";
          await loadLibrary();
          if (result.memory_id && libraryMode === mode && currentView === "library")
            await selectMemory(result.memory_id, "library");
        }
      } catch (failure) {
        text(error, failure.code === "request.invalid" ? ui("请填写正文，标题中避免使用竖线或斜杠。") : errorMessage(failure));
      } finally { save.disabled = false; }
    });
    dialog.showModal();
  });
  $("#ai-diary-task").addEventListener("click", () => {
    const dialog = personalDialog("每日总结任务");
    const instructions = document.createElement("p");
    text(instructions, ui("在 ChatGPT 或 Codex 的任务设置中选择每日运行时间，并使用下面的提示词。生成的条目会显示在 AI 日记中。"));
    const prompt = document.createElement("textarea");
    prompt.rows = 10;
    prompt.readOnly = true;
    prompt.setAttribute("aria-label", "每日总结任务提示词");
    prompt.value = "按北京时间总结当天我和 AI 的工作与对话。先读取 ShirOS 工作报告和已归档对话，以及你当前有权限访问的当天聊天。只写能从来源确认的进展、决定与待办，附上来源标题和 ShirOS ID。不要转录隐私细节或编造未见到的对话。如果没有当天可核对的资料，不创建记录。用 knowledge_query(action='ai-diaries', payload={query:当天日期}) 检查当天是否已有条目。标题使用「个人｜YYYY-MM-DD｜AI日记」。首次用 propose_memory 保存，后续更新须先 fetch 并按当前修订编辑同一条。检查保存结果。";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "secondary-button";
    text(copy, ui("复制任务提示词"));
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(prompt.value);
        text(copy, ui("已复制"));
      } catch (_) { prompt.select(); }
    };
    const close = document.createElement("button");
    close.type = "button";
    close.className = "secondary-button";
    text(close, ui("关闭"));
    close.onclick = () => dialog.close();
    const footer = document.createElement("footer");
    footer.className = "finance-dialog-footer";
    footer.append(copy, close);
    const field = document.createElement("div");
    personalField(field, "任务提示词", prompt);
    dialog.append(instructions, field, footer);
    dialog.showModal();
  });
  function tagPath(tag) {
    const names = [], seen = new Set();
    while (tag && !seen.has(tag.id)) {
      names.unshift(tag.name);
      seen.add(tag.id);
      tag = tags.find((t) => t.id === tag.parent_id);
    }
    return names.join(" / ");
  }
  async function loadTags() {
    if (Date.now() - tagsLoadedAt < 30000) return;
    const data = await api("tags");
    tags = data.items || []; tagsLoadedAt = Date.now();
    renderTagTree();
  }
  function renderTagTree() {
    const tree = $("#tag-tree");
    const scroll = tree.scrollTop;
    const query = $("#tag-search").value.trim().toLocaleLowerCase();
    const matching = matchingTags(query);
    tree.classList.toggle("hidden", libraryMode !== "tags");
    $("#tag-filter").classList.toggle("hidden", libraryMode !== "tags");
    $("#library-tag-nav").classList.toggle("hidden", libraryMode !== "tags");
    $(".library-layout").classList.toggle("library-tags-mode", libraryMode === "tags");
    $("#memory-untagged").classList.toggle("selected", libraryTag === "__none__");
    $("#memory-untagged").setAttribute("aria-pressed", String(libraryTag === "__none__"));
    tree.replaceChildren();
    const seen = new Set();
    function append(parent, target) {
      tags.filter((t) => (t.parent_id || null) === parent).forEach((tag) => {
        if (seen.has(tag.id)) return;
        seen.add(tag.id);
        if (query && !matching.has(tag.id)) return;
        const row = document.createElement("div");
        row.className = "tag-row";
        const select = document.createElement("button");
        select.type = "button";
        select.className = `tag-select${libraryTag === tag.id ? " selected" : ""}`;
        select.setAttribute("aria-pressed", String(libraryTag === tag.id));
        const icon=document.createElement("span");icon.className="library-tag-icon";icon.setAttribute("aria-hidden","true");const caption=document.createElement("span");caption.className="library-tag-name";text(caption,tag.name);select.append(icon,caption);
        window.ShirosI18n.attribute(select, 'title', tagPath(tag));
        select.addEventListener("click", () => {
          saveLibraryState();
          libraryTag = tag.id;
          libraryOffset = 0;
          loadLibrary().catch((e) => notice(errorMessage(e)));
        });
        const children = document.createElement("div");
        children.className = "tag-children";
        const hasChildren = tags.some((t) => t.parent_id === tag.id);
        const expanded = Boolean(query) || expandedTags.has(tag.id);
        children.classList.toggle("hidden", !expanded);
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "tag-toggle";
        text(toggle, hasChildren ? expanded ? "▾" : "▸" : "");
        toggle.disabled = !hasChildren;
        window.ShirosI18n.attribute(toggle, "aria-label", ui("展开或收起 {0}",tag.name));
        if (hasChildren) toggle.setAttribute("aria-expanded", String(expanded));
        toggle.addEventListener("click", () => {
          const collapsed = children.classList.toggle("hidden");
          if (collapsed) expandedTags.delete(tag.id); else expandedTags.add(tag.id);
          text(toggle, collapsed ? "▸" : "▾");
          toggle.setAttribute("aria-expanded", String(!collapsed));
        });
        row.append(toggle, select);
        target.append(row, children);
        append(tag.id, children);
      });
    }
    append(null, tree);
    if (!tags.length) emptyList(tree, tr("noTags"), "", {label: tr("newTag"), run: openTagDialog});
    else if (!tree.childElementCount) emptyList(tree, tr("noTagMatch"), "");
    tree.scrollTop = scroll;
  }
  $("#memory-tags-expand").addEventListener("click",()=>{for(const tag of tags)if(tags.some(child=>child.parent_id===tag.id))expandedTags.add(tag.id);renderTagTree();});
  $("#memory-tags-collapse").addEventListener("click",()=>{expandedTags.clear();$("#tag-search").value="";renderTagTree();});
  function matchingTags(query) {
    const matching = new Set();
    for (const tag of tags) {
      if (!tagPath(tag).toLocaleLowerCase().includes(query)) continue;
      let current = tag;
      const seen = new Set();
      while (current && !seen.has(current.id)) {
        seen.add(current.id);
        matching.add(current.id);
        current = tags.find((t) => t.id === current.parent_id);
      }
    }
    return matching;
  }
  $("#memory-untagged").addEventListener("click", () => {libraryTag="__none__";libraryOffset=0;loadLibrary().catch((e)=>notice(errorMessage(e)));});
  $("#tag-search").addEventListener("input", renderTagTree);
  function tagPicker(id, assigned, context) {
    const section = document.createElement("section");
    section.className = "tag-editor source-block";
    const heading = document.createElement("h3");
    text(heading, tr("tags"));
    const choices = document.createElement("div");
    choices.className = "tag-choices";
    const selected = tagDrafts.get(id) || new Set(assigned.map((tag) => typeof tag === "string" ? tag : tag.id));
    for (const tagId of selected) if (!tags.some((tag) => tag.id === tagId)) selected.delete(tagId);
    const expanded = pickerExpansion.get(id) || new Set();
    if (!pickerExpansion.has(id)) {
      for (const tagId of selected) {
        let tag = tags.find((t) => t.id === tagId);
        const seen = new Set();
        while (tag?.parent_id && !seen.has(tag.id)) {
          seen.add(tag.id); expanded.add(tag.parent_id);
          tag = tags.find((t) => t.id === tag.parent_id);
        }
      }
      pickerExpansion.set(id, expanded);
    }
    const search = document.createElement("input");
    search.type = "search";
    search.className = "text-input tag-picker-search";
    window.ShirosI18n.attribute(search, 'placeholder', tr("findTags"));
    window.ShirosI18n.attribute(search, "aria-label", tr("findTags"));
    const summary = document.createElement("div");
    summary.className = "tag-selection-summary";
    const picked = document.createElement("div");
    picked.className = "tag-picked";
    function updateSummary() {
      text(summary, ui("{0} · {1} / 30", tr("selectedTags"), selected.size));
      picked.replaceChildren();
      for (const tagId of selected) {
        const tag = tags.find((t) => t.id === tagId);
        const chip = document.createElement("button");
        chip.type = "button"; chip.className = "tag-chip";
        text(chip, ui("{0} ×", tagPath(tag)));
        window.ShirosI18n.attribute(chip, 'title', ui("{0} {1}", tr("removeTagSelection"), tagPath(tag)));
        chip.addEventListener("click", () => { selected.delete(tagId); tagDrafts.set(id, selected); renderChoices(); });
        picked.append(chip);
      }
    }
    function renderChoices() {
      const scroll = choices.scrollTop;
      choices.replaceChildren();
      const query = search.value.trim().toLocaleLowerCase();
      const matching = matchingTags(query), seen = new Set();
      function append(parent, target) {
        tags.filter((t) => (t.parent_id || null) === parent).forEach((tag) => {
          if (seen.has(tag.id) || (query && !matching.has(tag.id))) return;
          seen.add(tag.id);
          const row = document.createElement("div"); row.className = "tag-row";
          const children = document.createElement("div"); children.className = "tag-children";
          const hasChildren = tags.some((t) => t.parent_id === tag.id);
          const open = Boolean(query) || expanded.has(tag.id);
          children.classList.toggle("hidden", !open);
          const toggle = document.createElement("button");
          toggle.type = "button"; toggle.className = "tag-toggle"; toggle.disabled = !hasChildren;
          text(toggle, hasChildren ? open ? "▾" : "▸" : "·");
          window.ShirosI18n.attribute(toggle, "aria-label", tag.name);
          if (hasChildren) toggle.setAttribute("aria-expanded", String(open));
          toggle.addEventListener("click", () => {
            const collapsed = children.classList.toggle("hidden");
            if (collapsed) expanded.delete(tag.id); else expanded.add(tag.id);
            text(toggle, collapsed ? "▸" : "▾"); toggle.setAttribute("aria-expanded", String(!collapsed));
          });
          const label = document.createElement("label"); window.ShirosI18n.attribute(label, 'title', tagPath(tag));
          const checkbox = document.createElement("input");
          checkbox.type = "checkbox"; checkbox.value = tag.id; checkbox.checked = selected.has(tag.id);
          checkbox.addEventListener("change", () => {
            if (checkbox.checked && selected.size >= 30) { checkbox.checked = false; return; }
            if (checkbox.checked) selected.add(tag.id); else selected.delete(tag.id);
            tagDrafts.set(id, selected); updateSummary();
          });
          const caption = document.createElement("span"); text(caption, tag.name);
          label.append(checkbox, caption); row.append(toggle, label); target.append(row, children);
          append(tag.id, children);
        });
      }
      append(null, choices);
      if (!choices.childElementCount) text(choices, tr(tags.length ? "noTagMatch" : "noTags"));
      choices.scrollTop = scroll; updateSummary();
    }
    search.addEventListener("input", renderChoices);
    renderChoices();
    const actions = document.createElement("div");
    actions.className = "tag-actions";
    const noTagsButton=document.createElement('button');noTagsButton.type='button';noTagsButton.className='secondary-button';text(noTagsButton,ui("无标签"));noTagsButton.addEventListener('click',()=>{selected.clear();tagDrafts.set(id,selected);renderChoices();});actions.append(noTagsButton);
    const save = document.createElement("button");
    save.className = "secondary-button";
    save.type = "button";
    text(save, tr("saveTags"));
    save.addEventListener("click", async () => {
      save.disabled = true;
      try {
        await api("set-memory-tags", { id, tag_ids: [...selected] });
        tagDrafts.delete(id);
        toast(tr("tagsSaved"));
        if (context === "library") await loadLibrary();
      } catch (e) { notice(errorMessage(e)); }
      finally { save.disabled = false; }
    });
    const manage = document.createElement("button");
    manage.className = "text-button";
    manage.type = "button";
    text(manage, tr("manageTags"));
    manage.addEventListener("click", openTagDialog);
    const clear = document.createElement("button");
    clear.type = "button"; clear.className = "text-button"; text(clear, tr("clearTags"));
    clear.addEventListener("click", () => { selected.clear(); tagDrafts.set(id, selected); renderChoices(); });
    actions.append(save, manage, clear);
    section.append(heading, search, summary, picked, choices, actions);
    return section;
  }
  function renderLibraryList(appendFrom = 0) {
    const list = $("#library-list");
    if (!appendFrom) list.replaceChildren();
    if (!libraryItems.length) {
      if (libraryMode === 'person_note' && !libraryQuery()) {
        emptyList(list, ui(personRelation ? '这个分类还没有人物档案' : '还没有人物档案'), '');
        return;
      }
      const empty = {conversations:"还没有对话档案", logs:"还没有工作报告", diary:"还没有日记", ai_diary:"还没有日记"};
      const heading = libraryMode === "tags" && !libraryTag ? tr("chooseTag") :
        empty[libraryMode] ? ui(empty[libraryMode]) : tr("noMemories");
      const resetSearch = () => {
        const input = $("#library-search");
        input.value = "";
        input.focus();
        input.dispatchEvent(new Event("input", {bubbles:true}));
      };
      emptyList(list, libraryQuery() ? tr("noResults") : heading, "",
        libraryQuery() ? {label:ui("清除搜索"), run:resetSearch} : null);
      return;
    }
    let lastDate = appendFrom ? list.querySelector('.date-divider:last-of-type')?.textContent || '' : '';
    for (const item of libraryItems.slice(appendFrom)) {
      if (!librarySearchInfo && (libraryMode === "date" || libraryMode === "logs" || datedDiaryMode() || libraryMode === "conversations")) {
        const d = new Date(datedDiaryMode() ? (item.diary_date ? item.diary_date+"T00:00:00" : NaN) : (item.added_at || item.created_at || item.observed_at));
        const key = Number.isNaN(d.valueOf()) ? (datedDiaryMode() ? ui("日期存疑") : "—") : d.toLocaleDateString(lang === "zh" ? "zh-CN" : "en");
        if (key !== lastDate) {
          const heading = document.createElement("h3");
          heading.className = "date-divider";
          text(heading, key);
          list.append(heading);
          lastDate = key;
        }
      }
      const id = String(memoryId(item)), selected = id === String(selectedMemory?.id);
      list.append(libraryMode === 'person_note'
        ? window.ShirosPeople.card({title: titleOf(item), body: contentOf(item), id, selected, open: () => selectMemory(id, 'library')})
        : card(item, selected, 'library'));
    }
  }
  let librarySearchInfo;
  function saveLibraryState() {
    if (!activeLibraryKey || !libraryLoadedAt || libraryLoading) return;
    const list = $('#library-list');
    libraryCache.set(activeLibraryKey, {search: librarySearchInfo, items: libraryItems, total: libraryTotal,
      nodes: Array.from(list.childNodes), scroll: list.scrollTop, time: libraryLoadedAt});
    while (libraryCache.size > 12) libraryCache.delete(libraryCache.keys().next().value);
  }
  async function loadLibrary(append = false, { preserveDetail = false } = {}) {
    if (append && (libraryLoading || libraryItems.length >= libraryTotal)) return;
    clearTimeout(librarySearchTimer);
    libraryRequestController?.abort();
    const controller = new AbortController(); libraryRequestController = controller;
    const query = libraryQuery();
    const revision = ++libraryRevision;
    const key = libraryKey();
    const cached = !append && libraryCache.get(key);
    const usableCache = cached && Date.now() - cached.time < 30000;
    const appendFrom = append ? libraryItems.length : 0;
    libraryOffset = appendFrom;
    libraryLoading = true;
    activeLibraryKey = key;
    const peopleMode = libraryMode === 'person_note';
    syncPeopleFilters(peopleMode);
    if (!append) {
      libraryLoadedAt = 0;
      if (!preserveDetail) resetLibraryDetail(peopleMode);
      if (!usableCache) $('#library-list').replaceChildren();
    }
    try {
      const selectedTag = tags.find((tag) => tag.id === libraryTag);
      const location=$("#library-location");location.replaceChildren();
      const personalTitles = {logs: "工作报告", diary: "日记", ai_diary: "AI 日记", person_note: "人物档案"};
      const title=document.createElement("strong");text(title,personalTitles[libraryMode]?ui(personalTitles[libraryMode]):libraryMode==="conversations"?ui("对话归档"):libraryMode==="date"?tr("allMemories"):libraryTag==="__none__"?ui("无标签"):selectedTag?.name||ui("标签分组"));
      if(libraryMode==="tags"&&selectedTag?.parent_id){const path=document.createElement("small");path.className="library-parent-path";text(path,tagPath(tags.find(tag=>tag.id===selectedTag.parent_id)));location.append(path);}
      const scope=document.createElement("small");text(scope,libraryMode==="logs"?ui("续作、批次、导入与维护工作记录"):datedDiaryMode()?(diaryDay || ui("按日记日期")):libraryMode==="person_note"?"":libraryMode==="conversations"?tr("byDate"):libraryMode==="date"?tr("byDate"):selectedTag?tr("includesChildren"):libraryTag==="__none__"?ui("尚未分配标签的记忆"):ui("选择左侧标签查看记忆"));location.append(title,scope);
      renderTagTree();
      const search = $('#library-search');
      $('#library-search-mode').hidden = !["tags", "date"].includes(libraryMode);
      const memory_mode = libraryModeForSearch();
      if (query && memory_mode !== "keyword") text($("#library-result-meta"), lang === "zh" ? "检索中…" : "Searching…");
      const searchScope = selectedTag && libraryMode === 'tags' ? selectedTag.name : libraryMode === 'tags' && !libraryTag ? tr('allMemories') : title.textContent;
      window.ShirosI18n.attribute(search, 'placeholder', peopleMode ? ui('按称呼、别名或往来内容搜索…') : lang === 'zh' ? `搜索${searchScope}的标题与全文…` : `Search ${searchScope}…`);
      window.ShirosI18n.attribute(search, 'aria-label', peopleMode ? ui('按称呼、别名或往来内容搜索…') : lang === 'zh' ? `搜索${searchScope}的标题与全文` : `Search ${searchScope}`);
      if (memory_mode !== "keyword") {
        window.ShirosI18n.attribute(search, "placeholder", lang === "zh" ? "输入问题或关键词…" : "Ask a question or enter keywords…");
      }
      if (libraryMode === 'tags' && !libraryTag && query) {
        text(title, tr('allMemories')); text(scope, memory_mode === 'keyword' ? (lang === 'zh' ? '搜索标题与全文' : 'Search titles and full text') : (lang === 'zh' ? '相关记忆 · 最多 20 条' : 'Top 20 memories'));
      }
      if (!append && currentView === "library") updateAppBreadcrumbs();
      const data = usableCache ? cached : libraryMode === "logs"
        ? await api("operational-logs", { query, log_category: reportCategory || null, offset: libraryOffset, limit: libraryLimit }, controller.signal)
        : libraryMode === "tags" && !libraryTag && !query ? {items: [], total: 0} :
        datedDiaryMode() && diaryDay ? await dayEntries(diaryDay, query, libraryOffset, controller.signal, libraryMode) :
        await api("library", { query, ...memorySearchOptions(query, memory_mode), diary: libraryMode === "diary", conversations: libraryMode === "conversations", personal_archive: ["ai_diary","person_note"].includes(libraryMode) ? libraryMode : null, person_relation: peopleMode ? personRelation : null, tag_id: libraryMode === "tags" && libraryTag !== "__none__" ? libraryTag : null, untagged: libraryMode === "tags" && libraryTag === "__none__", offset: libraryOffset, limit: libraryLimit }, controller.signal);
      if (revision !== libraryRevision) return;
      libraryItems = append ? libraryItems.concat(data.items || []) : data.items || [];
      librarySearchInfo = data.search;
      libraryTotal = data.total || 0;
      if (!libraryTotal && datedDiaryMode() && diaryDay && !query)
        emptyList($("#library-detail"), ui("这一天还没有日记"), diaryDay);
      libraryLoadedAt = usableCache ? cached.time : Date.now();
      if (libraryMode === "date" && !query) renderStats({ memories: libraryTotal });
      if (usableCache) {
        $('#library-list').replaceChildren(...cached.nodes);
        $('#library-list').scrollTop = cached.scroll;
        $$('#library-list .list-item.selected').forEach(button => {
          button.classList.remove('selected'); button.setAttribute('aria-pressed', 'false');
        });
      } else {
        renderLibraryList(appendFrom);
        if (!append) $('#library-list').scrollTop = 0;
      }
      text($("#library-result-meta"), libraryMode === "logs" ? ui("{0} 份工作报告", libraryTotal) : datedDiaryMode() ? ui("{0} 篇日记",libraryTotal) : libraryMode === "person_note" ? ui("{0} 份人物档案",libraryTotal) : libraryMode === "conversations" ? ui("{0} 份对话档案",libraryTotal) : libraryTotal===1?ui("1 条记忆"):ui("{0} 条记忆",libraryTotal));
      if (data.search) $("#library-result-meta").append(searchStatus(data.search));
      text($("#library-page"), ui("{0}–{1} / {2}", libraryTotal ? 1 : 0, Math.min(libraryItems.length, libraryTotal), libraryTotal));
      $("#library-prev").disabled = libraryOffset === 0;
      $("#library-next").disabled = libraryOffset + libraryLimit >= libraryTotal;
    } catch (error) {
      if (error.name !== 'AbortError') {
        if (revision === libraryRevision) text($("#library-result-meta"), tr("loadFailed"));
        throw error;
      }
    }
    finally {
      if (revision === libraryRevision) { libraryLoading = false; libraryRequestController = null; saveLibraryState(); }
    }
  }
  function queueLibrarySearch(event) {
    if (event.isComposing) return;
    clearTimeout(librarySearchTimer);
    saveLibraryState();
    libraryRevision++; libraryRequestController?.abort();
    libraryLoading = true; libraryLoadedAt = 0;
    librarySearchTimer = setTimeout(() => loadLibrary().catch(error => notice(errorMessage(error))), libraryModeForSearch() === "keyword" ? 180 : 600);
  }
  $('#library-search').addEventListener('input', queueLibrarySearch);
  $('#library-search').addEventListener('compositionend', queueLibrarySearch);
  $("#library-search").addEventListener("keydown", e => {
    if (e.key !== "Enter" || e.isComposing || e.keyCode === 229 || e.repeat) return;
    e.preventDefault();
    loadLibrary().catch(error => notice(errorMessage(error)));
  });
  $('#library-list').addEventListener('scroll', () => {
    const list = $('#library-list');
    if (currentView === 'library' && list.scrollHeight - list.clientHeight - list.scrollTop < 500)
      loadLibrary(true).catch(error => notice(errorMessage(error)));
  }, {passive: true});
  function populateTagForm() {
    const id = $("#tag-existing").value;
    const tag = tags.find((t) => t.id === id);
    $("#tag-name").value = tag?.name || "";
    const excluded = new Set(id ? [id] : []);
    for (let i = 0; i < tags.length; i++)
      tags.forEach((t) => { if (excluded.has(t.parent_id)) excluded.add(t.id); });
    $("#tag-parent").replaceChildren(new Option(tr("rootTag"), ""),
      ...tags.filter((t) => !excluded.has(t.id)).map((t) => new Option(tagPath(t), t.id)));
    $("#tag-parent").value = tag?.parent_id || "";
    text($("#tag-error"), "");
  }
  async function openTagDialog(){try{await window.ShirosTagManager.open({sections:[{id:'memory',name:ui("记忆标签")}],list:async()=> (await api('tags')).items,save:async({current,name,parent_id})=>{const result=await api(current?'tag-update':'tag-create',{...(current?{id:current.id}:{}),name,parent_id});return result.tag||result;},remove:async node=>{try{return await api('tag-delete',{id:node.id});}catch(e){throw new Error(e.code==='tag.has_children'?ui("请先移动或删除下级标签。"):e.code==='permission.denied'?ui("当前身份不能删除标签。"):ui("删除未完成，请重新打开后再试。"));}},changed:async()=>{await loadTags();if(libraryTag&&!tags.some(t=>t.id===libraryTag))libraryTag=null;await loadLibrary();}});}catch(e){notice(errorMessage(e));}}
  $("#manage-tags").addEventListener("click", openTagDialog);
  $("#tag-dialog-close").addEventListener("click", () => $("#tag-dialog").close());
  $("#tag-existing").addEventListener("change", populateTagForm);
  $("#tag-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const save = $("#tag-save");
    save.disabled = true;
    try {
      const id = $("#tag-existing").value;
      await api(id ? "tag-update" : "tag-create", { ...(id ? {id} : {}), name: $("#tag-name").value.trim(), parent_id: $("#tag-parent").value || null });
      await loadTags();
      $("#tag-dialog").close();
      toast(tr("tagsSaved"));
      if (selectedMemory) await selectMemory(selectedMemory.id, currentView === "library" ? "library" : "memory");
    } catch (e) { text($("#tag-error"), errorMessage(e, "tagInvalid")); }
    finally { save.disabled = false; }
  });
  $$("[data-library-mode]").forEach((button) => button.addEventListener("click", () => {
    if (libraryMode === button.dataset.libraryMode) return;
    saveLibraryState();
    libraryMode = button.dataset.libraryMode;
    libraryOffset = 0;
    $$("[data-library-mode]").forEach((b) => {
      b.classList.toggle("active", b === button);
      b.setAttribute("aria-pressed", String(b === button));
    });
    loadLibrary().catch((e) => notice(errorMessage(e)));
  }));
  for (const [selector, delta] of [["#library-prev", -1], ["#library-next", 1]])
    $(selector).addEventListener("click", () => {
      libraryOffset = Math.max(0, libraryOffset + delta * libraryLimit);
      loadLibrary().catch((e) => notice(errorMessage(e)));
    });
  function confirmAction(titleKey, copyKey, confirmKey, action) {
    const dialog = $("#confirm-dialog");
    text($("#dialog-title"), tr(titleKey));
    text($("#dialog-copy"), tr(copyKey));
    const confirm = $("#dialog-confirm");
    text(confirm, tr(confirmKey));
    dialog.showModal();
    const handler = async (event) => {
      if (event.submitter?.value !== "confirm") return;
      event.preventDefault();
      confirm.disabled = true;
      try {
        await action();
        await loadSession();
        dialog.close();
      } catch (e) {
        notice(errorMessage(e));
      } finally {
        confirm.disabled = false;
      }
    };
    dialog.addEventListener("submit", handler);
    dialog.addEventListener(
      "close",
      () => dialog.removeEventListener("submit", handler),
      { once: true },
    );
  }
  function countChars() {
    text($("#char-count"), ui("{0} / 10,000,000", $("#import-text").value.length.toLocaleString()));
    $("#stage-button").disabled = !previewId;
  }
  function importKind(file) {
    const ext = file.name.split(".").pop().toLowerCase();
    return (
      { txt: "text", md: "markdown", json: "json", csv: "csv" }[ext] || "text"
    );
  }
  function renderPreview(data) {
    const body = $("#preview-body"),
      h = document.createElement("h3"),
      label = document.createElement("span"),
      pre = document.createElement("pre"),
      safe =
        data.privacy?.safe_text ?? data.safe_text ?? data.normalized_text ?? "";
    text(h, data.title || $("#import-title").value.trim());
    text(label, tr("safeTextLabel"));
    label.className = "meta-label";
    text(pre, safe);
    body.replaceChildren(h, label, pre);
    const stats = document.createElement("div");
    stats.className = "preview-stats";
    const a = document.createElement("span");
    text(a, ui("{0} {1}", safe.length, tr("chars")));
    const b = document.createElement("span");
    text(
      b,
      ui("{0}: {1}", tr("privacySafe"), data.privacy?.persistence_allowed === false ? tr("blocked") : tr("allowed")),
    );
    stats.append(a, b);
    body.append(stats);
    const allowed = data.privacy?.persistence_allowed !== false;
    previewId = allowed ? data.id : null;
    $("#stage-button").disabled = !allowed || !previewId;
    text(
      $("#preview-state"),
      allowed ? tr("previewSuccess") : tr("notEligible"),
    );
  }
  async function previewImport() {
    const title = $("#import-title").value.trim(),
      content = $("#import-text").value;
    if (!title) {
      toast(tr("emptyTitle"));
      $("#import-title").focus();
      return;
    }
    if (!content.trim()) {
      toast(tr("emptyText"));
      $("#import-text").focus();
      return;
    }
    const button = $("#preview-button");
    button.disabled = true;
    try {
      const file = $("#import-file").files[0];
      const data = await api("preview", {
        title,
        text: content,
        kind: file ? importKind(file) : "text",
      });
      previewId = data.id;
      renderPreview(data);
      countChars();
    } catch (e) {
      notice(errorMessage(e, "previewFailed"));
    } finally {
      button.disabled = false;
    }
  }
  async function stageImport() {
    if (!previewId) {
      toast(tr("previewFirst"));
      return;
    }
    const button = $("#stage-button");
    button.disabled = true;
    try {
      const result = await api("stage", { id: previewId });
      const approved = result.status === "approved";
      toast(tr(approved ? "autoApproved" : "stageSuccess"));
      previewId = null;
      $("#import-title").value = "";
      $("#import-text").value = "";
      window.ShirosI18n.text($("#file-name"), "");
      $("#import-file").value = "";
      $("#preview-body").replaceChildren();
      const p = document.createElement("p");
      p.className = "muted";
      text(p, tr("previewHelp"));
      $("#preview-body").append(p);
      text($("#preview-state"), tr("notPreviewed"));
      countChars();
      await loadQueue();
      showView(approved ? "memory" : "review");
    } catch (e) {
      notice(errorMessage(e));
      button.disabled = false;
    }
  }
  document.addEventListener("shiros-language-select", (event) => {
    if (!["zh", "en"].includes(event.detail?.language)) return;
    lang = event.detail.language;
    localStorage.setItem("shiros-locale", lang);
    applyLanguage();
    renderMemoryList();
    if (currentView === "review") loadQueue();
    if (currentView === "library") {
      const id = $("#library-detail").dataset.memoryId;
      loadLibrary(false, { preserveDetail: Boolean(id) }).then(() => {
        if (id && currentView === "library" && $("#library-detail").dataset.memoryId === id) return selectMemory(id, "library");
      }).catch((e) => notice(errorMessage(e)));
    } else if (currentView === "memory" && selectedMemory) {
      selectMemory(memoryId(selectedMemory), "memory");
    }
  });
  $$(".nav-item").forEach((button) =>
    button.addEventListener("click", () => showView(button.dataset.view, { root: true })),
  );
  $("#memory-return").addEventListener("click", () => {
    const row = $("#memory-list .list-item.selected");
    clearMemoryDetail();
    (row || $("#memory-search")).focus({preventScroll: true});
  });
  $("#go-import").addEventListener("click", () => showView("import"));
  $("#expand-memory").addEventListener("click", () => {
    $('#library-search').value = $('#memory-search').value;
    libraryMode = "date";
    libraryTag = null;
    libraryOffset = 0;
    $$("[data-library-mode]").forEach((button) => {
      const active = button.dataset.libraryMode === libraryMode;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    showView("library");
  });
  $("#open-conversation-archives")?.addEventListener("click", () => { libraryMode="conversations";libraryTag=null;libraryOffset=0; $$("[data-library-mode]").forEach(b=>{const active=b.dataset.libraryMode===libraryMode;b.classList.toggle("active",active);b.setAttribute("aria-pressed",String(active));});showView("library");});
  $("#open-diary")?.addEventListener("click", () => { libraryMode="diary";libraryTag=null;libraryOffset=0;$$("[data-library-mode]").forEach(b=>{const active=b.dataset.libraryMode===libraryMode;b.classList.toggle("active",active);b.setAttribute("aria-pressed",String(active));});showView("library");});
  $("#open-operational-logs")?.addEventListener("click", () => {
    libraryMode = "logs";
    libraryTag = null;
    libraryOffset = 0;
    $$("[data-library-mode]").forEach((button) => {
      const active = button.dataset.libraryMode === libraryMode;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    showView("library");
  });
  $("#collapse-memory").addEventListener("click", () => {
    $("#memory-search").value = libraryQuery();
    viewVisits.delete('memory');
    showView("memory");
  });
  $("#choose-import-file").addEventListener("click", () => $("#import-file").click());
  const navToggle = $('#mobile-nav-toggle');
  const sidebar = $('.sidebar');
  $('.crumb').prepend(navToggle);
  function updateSidebar() {
    const mobile = innerWidth <= 650;
    if (!mobile && sidebar.classList.contains('open')) {
      sidebar.classList.remove('open');
      if (document.body.classList.contains('sidebar-hidden')) {
        document.body.classList.remove('sidebar-hidden');
        try { localStorage.setItem('shiros-sidebar-hidden', 'false'); } catch (_) {}
      }
    }
    const expanded = mobile ? sidebar.classList.contains('open') : !document.body.classList.contains('sidebar-hidden');
    const label = ui(expanded ? '隐藏工作区侧栏' : '显示工作区侧栏');
    window.ShirosI18n.attribute(navToggle, 'aria-label', label);
    window.ShirosI18n.attribute(navToggle, 'title', label);
    navToggle.setAttribute('aria-expanded', String(expanded));
    sidebar.inert = !expanded;
    $('.main-area').inert = mobile && expanded;
  }
  function closeDrawer() {
    if (!sidebar.classList.contains('open')) return;
    sidebar.classList.remove('open');
    updateSidebar();
    if (innerWidth <= 650) navToggle.focus();
  }
  try {
    document.body.classList.toggle('sidebar-hidden', localStorage.getItem('shiros-sidebar-hidden') === 'true');
  } catch (_) {}
  updateSidebar();
  navToggle.addEventListener('click', () => {
    if (innerWidth <= 650) {
      sidebar.classList.toggle('open');
    } else {
      const hidden = document.body.classList.toggle('sidebar-hidden');
      try { localStorage.setItem('shiros-sidebar-hidden', String(hidden)); } catch (_) {}
    }
    updateSidebar();
    if (innerWidth <= 650 && !sidebar.inert) sidebar.querySelector('.nav-item.active')?.focus();
  });
  const closeRail = $('#sidebar-close');
  if (closeRail) {
    window.ShirosI18n.attribute(closeRail, 'aria-label', ui('关闭侧栏'));
    closeRail.addEventListener('click', closeDrawer);
  }
  $('.nav-scrim').addEventListener('click', closeDrawer);
  window.addEventListener('resize', updateSidebar);
  function queueMemorySearch(event) {
    if (event.isComposing) return;
    if (innerWidth <= 850 && selectedMemory && currentView === "memory") clearMemoryDetail();
    clearTimeout(searchTimer);
    searchRevision++; memoryRequestController?.abort(); memoryLoading = true;
    searchTimer = setTimeout(
      () => refreshMemory().catch((e) => notice(errorMessage(e, "loadFailed"))),
      memoryMode === "keyword" ? 180 : 600,
    );
  }
  for (const el of $$(".memory-search-mode")) {
    el.addEventListener("change", () => {
      memoryMode = el.value;
      viewVisits.delete("memory");
      localStorage.setItem("shiros-memory-mode", memoryMode);
      syncSearchModes();
      if (el.id === "library-search-mode") {
        saveLibraryState();
        loadLibrary().catch(e => notice(errorMessage(e)));
      } else {
        refreshMemory().catch(e => notice(errorMessage(e)));
      }
    });
  }
  $('#memory-search').addEventListener('input', queueMemorySearch);
  $('#memory-search').addEventListener('compositionend', queueMemorySearch);
  $("#memory-search").addEventListener("keydown", e => {
    if (e.key !== "Enter" || e.isComposing || e.keyCode === 229 || e.repeat) return;
    e.preventDefault();
    refreshMemory().catch(error => notice(errorMessage(error)));
  });
  $("#load-example").addEventListener("click", () => {
    if (lang === "zh") {
      $("#import-title").value = "写作偏好";
      $("#import-text").value =
        "我偏好清晰、直接的表达。技术说明先给结论，再补充必要背景。列表保持精简，避免重复的信息。";
    } else {
      $("#import-title").value = "Writing preferences";
      $("#import-text").value =
        "I prefer clear, direct writing. Technical explanations should lead with the conclusion, then add the context needed to act. Keep lists concise and avoid repeating information.";
    }
    previewId = null;
    window.ShirosI18n.text($("#preview-state"), tr("notPreviewed"));
    text($("#file-name"), "");
    $("#import-file").value = "";
    countChars();
  });
  $("#import-text").addEventListener("input", () => {
    previewId = null;
    countChars();
  });
  $("#import-title").addEventListener("input", () => {
    previewId = null;
    countChars();
  });
  $("#import-cancel-button")?.addEventListener("click", () => showView("memory"));
  $("#preview-button").addEventListener("click", previewImport);
  $("#stage-button").addEventListener("click", stageImport);
  $("#import-file").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    if (!/\.(txt|md|json|csv)$/i.test(file.name)) {
      toast(tr("fileInvalid"));
      event.target.value = "";
      return;
    }
    if (file.size > 40000000) {
      toast(tr("fileTooLarge"));
      event.target.value = "";
      return;
    }
    try {
      const bytes = await file.arrayBuffer();
      const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (content.length > 10000000) {
        toast(tr("fileTooLarge"));
        event.target.value = "";
        return;
      }
      $("#import-text").value = content;
      const title = file.name.replace(/\.[^.]+$/, "").slice(0, 200);
      $("#import-title").value = title;
      text($("#file-name"), file.name);
      previewId = null;
      countChars();
    } catch (_) {
      toast(tr("fileInvalid"));
    }
  });
  document.addEventListener("keydown", (event) => {
    if (
      event.key === "/" &&
      !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName) &&
      ['memory','library'].includes(currentView)
    ) {
      event.preventDefault();
      $(currentView === 'library' ? '#library-search' : '#memory-search').focus();
    }
    if (event.key === "Escape") closeDrawer();
  });
  document.addEventListener("shiros-navigate", event => {
    const {view, target} = event.detail || {};
    if (["conversation", "art", "music", "review", "kb", "files"].includes(view)) showView(view, target);
  });
  applyLanguage();
  document.addEventListener('shiros-open-memory',async event=>{if(!event.detail?.id)return;await showView('memory');selectMemory(event.detail.id,'memory').catch(e=>notice(errorMessage(e)));});
  countChars();
  loadSession();
  const initialView = new URLSearchParams(location.search);
  if (initialView.get("view") === "kb") {
    const target = academicTarget(initialView);
    window.addEventListener("DOMContentLoaded", () => showView("kb", target), { once: true });
  } else if (initialView.get("view") === "personal") {
    showView("personal", { root: true });
    const url = new URL(location.href);
    url.searchParams.delete("view");
    history.replaceState(null, "", url);
  } else if (initialView.get("view") === "memory" || location.hash === "#memory") {
    showView("memory", { root: true });
  } else {
    window.addEventListener("DOMContentLoaded", () => showView("conversation", { root: true }), { once: true });
  }
})();
