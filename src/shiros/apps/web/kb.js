/* Academic research & work Knowledge Base:
   Card pool, lecture manuscripts, project reader,
   interactive SVG Dependency Graph, and Built-in Lean 4 Workbench.
   Pure DOM / SVG — zero innerHTML, aligned with ShirOS editorial design system. */
(() => {
  'use strict';
  const I = window.ShirosI18n;
  const ui = I.message;
  const R = () => window.ShirosKBRender;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  I.register({
    '问知识库': 'Ask the library',
    '文件预览加载失败，请再次打开。': 'Could not load the file preview. Select the file to retry.',
    '上一段原文': 'Previous passage',
    '下一段原文': 'Next passage',
    '问题最多可输入 4,000 个字符。': 'Questions support up to 4,000 characters.',
    '你的问题': 'Your question',
    '输入问题，查找相关原文': 'Enter a question to find relevant passages',
    '检索段落': 'Find passages',
    '打开卡片': 'Open card',
    '查看前后文': 'Show context',
    '收起前后文': 'Hide context',
    '正文第 {0}–{1} 字': 'Characters {0}–{1}',
    '这段原文已更新，请重新检索。': 'The passage has changed. Search again to refresh it.',
    '无法读取前后文，请重试。': 'Could not load the surrounding text. Please try again.',
    '正在检索段落…': 'Searching for passages…',
    '搜索强度': 'Search depth',
    '轻度搜索': 'Light search',
    '轻度 · 语义与关键词': 'Light · semantic and keyword',
    '中度 · 段落精排': 'Medium · rerank passages',
    '深入 · 扩展问题并精排': 'Deep · expand and rerank',
    '中度搜索': 'Medium search',
    '深入搜索': 'Deep search',
    '正在深入检索…': 'Searching more deeply…',
    '查看 Gemma 检索式': 'View Gemma search query',
    'Gemma 正忙': 'Gemma busy',
    'Gemma 请求超时': 'Gemma timed out',
    'Gemma 模型不可用': 'Gemma model unavailable',
    'Gemma 响应格式异常': 'Invalid Gemma response',
    'Gemma 服务不可用': 'Gemma service unavailable',
    'Gemma 未参与本次检索': 'Gemma unavailable for this search',
    '检索失败，显示上次的结果。': 'Search failed. Showing the previous results.',
    '相关段落 · {0}': 'Relevant passages · {0}',
    '未找到相关段落': 'No matching passages',
    '检索失败，请重试。': 'Search failed. Please try again.',
    '关键词匹配': 'Keyword matches',
    '部分卡片正在建立索引': 'Some cards are being indexed',
    '加载更多卡片': 'Load more cards',
    '项目目录': 'Project folders',
    '展开或收起子项目': 'Expand or collapse subprojects',
    '数学札记': 'Mathematical notes',
    '札记': 'Notes',
    '搜索标题、编号或正文': 'Search titles, codes or full text',
    '知识库': 'Knowledge library',
    '筛选': 'Filters',
    '目录': 'Index',
    '排序': 'Sort',
    '按匹配程度': 'Best match',
    '继续阅读': 'Continue reading',
    '清除继续阅读': 'Clear last read entry',
    '条目列表 · {0}': 'Entries · {0}',
    '搜索项目名称': 'Search project names',
    '讲义名称': 'Lecture',
    '条目数': 'Entries',
    '操作': 'Actions',
    '未找到匹配的项目': 'No matching projects',
    '暂无项目': 'No projects yet',
    '全局约定': 'Global conventions',
    '公理背景': 'Axiom system',
    '全部公理背景': 'All axiom systems',
    '编写表述与证明': 'Formalize statement and proof',
    '待形式化': 'Awaiting formalization',
    '搜索图谱条目…': 'Search graph entries…',
    '图谱条目': 'Graph entries',
    '当前 → {0} → 条目': 'Current → {0} → entry',
    '条目 → {0} → 当前': 'Entry → {0} → current',
    '全部项目': 'All projects',
    '当前条目': 'Current entry',
    '指向当前条目': 'Points to this entry',
    '当前条目指向': 'This entry points to',
    '关系类型': 'Relationship type',
    '全部关系': 'All relationships',
    '没有匹配的条目': 'No matching entries',
    '没有符合筛选条件的关系': 'No matching relationships',
    '暂无关系': 'No relationships yet',
    '{0} 项关系': '{0} relationships',
    '当前范围内暂无条目': 'No entries in this scope',
    '选择条目查看关系': 'Select an entry to explore its relationships',
    '图谱条目读取失败': 'Could not load graph entries',
    '条目关系读取失败': 'Could not load entry relationships',
    '条目搜索范围': 'Entry search scope',
    '选择条目': 'Select an entry',
    '正在读取项目…': 'Loading projects…',
    '从列表打开条目，或使用模板新建。': 'Open an entry from the list or create one from a template.',
    '返回条目列表': 'Back to entries',
    '返回目录': 'Back to catalog',
    '继续阅读': 'Resume reading',
    '条目列表': 'Entry list',
    '新建条目': 'New entry',
    '有未保存的修改，确定放弃编辑？': 'Discard unsaved changes?',
    '{0} · 项目连读': '{0} · Project reader',
    '学术': 'Academic',
    '学术首页': 'Academic Home',
    '学术桌面': 'Academic desk', '知识图谱': 'Knowledge graph',
    '桌面': 'Desk', '项目': 'Projects', '图谱': 'Graph', '新建': 'New', '工具': 'Tools',
    '学术导航': 'Academic navigation',
    '全部学术': 'All Academic',
    '知识库': 'Academic',
    '条目库': 'Entries',
    '项目管理': 'Manage projects',
    '依赖图谱': 'Dependency Graph',
    'Lean 4 工作台': 'Lean 4 Workbench',
    'Lean 4': 'Lean 4',
    'Python': 'Python',
    'Python 实验台': 'Python Lab',
    '研究专题与学科卷': 'Research Disciplines & Volumes',
    '条目索引': 'Entry Index',
    '切换 Lean 环境': 'Switch Lean Environment',
    '切换 Python 环境': 'Switch Python Environment',
    '进入工作台 →': 'Open Workbench →',
    '进入实验台 →': 'Open Python Lab →',
    '进入 Lean 4 工作台 →': 'Open Lean 4 Workbench →',
    '进入 Python 实验台 →': 'Open Python Lab →',
    '工作区': 'Workspaces',
    '独立工具链': 'Standalone Toolchains',
    '运行环境': 'Runtimes',
    '默认': 'Default',
    '换一条': 'Another',
    '数学事实': 'Theorem & Fact',
    '名言': 'Quote',
    '查看全部讲义 →': 'All Monographs →',
    '正在准备 Python 实验台…': 'Loading Python Lab…',
    '＋ 新建条目': '＋ New entry',
    '＋ 新建项目': '＋ New project',
    '搜索编号、标题或正文…': 'Search code, title, or prose…',
    '搜索定理、定义、编号、公式或项目…': 'Search theorems, definitions, codes, formulas…',
    '全部条目': 'All entries',
    '全部知识库': 'All Academic',
    '项目空间': 'Projects',
    '全部': 'All',
    '数学': 'Math',
    '形式数学': 'Formal Math',
    '文献': 'Literature',
    '工作': 'Work',
    '已证': 'Verified',
    '已验证': 'Verified',
    'Lean 已证': 'Lean Verified',
    '含 sorry': 'Has sorry',
    '验证失败': 'Failed',
    '待验证': 'Pending',
    '无 Lean': 'No Lean',
    '学术研究': 'Academic',
    '工作项目': 'Work',
    '基础参考': 'Reference',
    '编辑': 'Edit',
    '检视器': 'Inspector',
    '本节大纲': 'Outline',
    '更多操作': 'More actions',
    '保存': 'Save',
    '取消': 'Cancel',
    '关闭': 'Close',
    '删除': 'Delete',
    '刷新': 'Refresh',
    '分屏预览': 'Split preview',
    '专注写作': 'Focus write',
    '元数据与 Lean': 'Metadata & Lean',
    '运行 Lean 验证': 'Verify in Lean',
    '在 Lean 工作台打开': 'Open in Lean Workbench',
    '同步 .lean 文件': 'Sync .lean file',
    '导出 .md': 'Export .md',
    '存到文件库': 'Save to Files',
    '提炼到记忆': 'Promote to Memory',
    '修订历史': 'Revisions',
    '恢复到此版本': 'Revert to this revision',
    '已恢复到历史版本': 'Reverted to historical revision',
    '依赖与证明完备度': 'Dependencies & Proof Readiness',
    '依赖与关系': 'Relations',
    '反向引用': 'Backlinks',
    '跨模块关联': 'Cross-module Links',
    'Lean 4 形式化': 'Lean 4 Formalization',
    '＋ 添加关系': '＋ Add relation',
    '＋ 添加关联': '＋ Add link',
    '项目连读': 'Read project cards',
    '返回项目列表': 'Back to projects',
    '复制 BibTeX': 'Copy BibTeX',
    '已复制 BibTeX': 'BibTeX copied',
    '新建项目': 'New project',
    '编辑项目': 'Edit project',
    '添加关系': 'Add relation',
    '添加跨模块关联': 'Add cross-module link',
    '条目已保存': 'Entry saved',
    '项目已保存': 'Project saved',
    '关系已添加': 'Relation added',
    '关联已添加': 'Link added',
    '已保存到文件库': 'Saved to File Library',
    '已提交记忆候选': 'Submitted memory proposal',
    '已同步 .lean 文件': 'Synced .lean file',
    'Lean 工具链未安装': 'Lean 4 not installed',
    '适配画布': 'Fit view',
    '阅读条目': 'Open entry',
    '展开/收起导航': 'Toggle navigator',
    '形式化验证通过': 'Formally verified',
    '含未完成 sorry 占位': 'Contains unfinished sorry',
    '验证失败（存在错误）': 'Verification failed',
    '验证超时': 'Verification timed out',
    '沙箱安全拦截': 'Blocked by sandbox',
    'Lean 4 工具链未就绪': 'Lean 4 toolchain unavailable',
    '不含任何公理': 'No axioms used',
    '公理审计': 'Axiom Audit',
    '诊断信息': 'Diagnostics',
    '无诊断问题。': 'No diagnostics.',
    '▶ 运行验证 (Ctrl+Enter)': '▶ Verify (Ctrl+Enter)',
    '正在验证…': 'Verifying…',
    '从文件库载入 .lean': 'Load .lean from Files',
    '保存到文件库': 'Save to Files',
    '聚焦邻域': 'Focused Ego',
    '项目全景': 'Project DAG',
    '按编号': 'By code',
    '最近更新': 'Updated',
    '按标题': 'Title',
    '标签筛选': 'Tags',
    '清除筛选': 'Reset filters',
    '上一条': 'Previous',
    '下一条': 'Next',
    '查看图谱': 'View graph',
    '全部章节': 'All chapters',
    '独立研究与工程规范': 'Research & Engineering Specs',
    '复制定位符': 'Copy locator',
    '已复制定位符': 'Locator copied',
    '重算布局': 'Reset view',
    '正在准备 Lean 4 工作台…': 'Loading Lean 4 Workbench…',
  });

  const root = document.getElementById('kb-view');
  if (!root) return;

  const KIND_META = {
    definition: { label: '定义', en: 'Definition', group: 'formal', tone: 'def' },
    claim: { label: '声张', en: 'Claim', group: 'formal', tone: 'thm' },
    convention: { label: '全局约定', en: 'Convention', group: 'formal', tone: 'note' },
    axiom: { label: '公理', en: 'Axiom', group: 'formal', tone: 'axiom' },
    theorem: { label: '定理', en: 'Theorem', group: 'formal', tone: 'thm' },
    lemma: { label: '引理', en: 'Lemma', group: 'formal', tone: 'thm' },
    proposition: { label: '命题', en: 'Proposition', group: 'formal', tone: 'thm' },
    corollary: { label: '推论', en: 'Corollary', group: 'formal', tone: 'thm' },
    conjecture: { label: '猜想', en: 'Conjecture', group: 'formal', tone: 'conj' },
    proof: { label: '证明', en: 'Proof', group: 'formal', tone: 'proof' },
    concept: { label: '概念', en: 'Concept', group: 'academic', tone: 'def' },
    example: { label: '例子', en: 'Example', group: 'academic', tone: 'note' },
    counterexample: { label: '反例', en: 'Counterexample', group: 'academic', tone: 'warn' },
    remark: { label: '注记', en: 'Remark', group: 'academic', tone: 'note' },
    problem: { label: '问题', en: 'Problem', group: 'academic', tone: 'conj' },
    method: { label: '方法', en: 'Method', group: 'academic', tone: 'method' },
    paper: { label: '文献', en: 'Paper', group: 'literature', tone: 'lit' },
    reading_note: { label: '精读', en: 'Reading note', group: 'literature', tone: 'lit' },
    work_note: { label: '工作笔记', en: 'Work note', group: 'work', tone: 'work' },
    design_doc: { label: '方案规范', en: 'Design doc', group: 'work', tone: 'work' },
    decision: { label: '决策记录', en: 'Decision', group: 'work', tone: 'work' },
    idea: { label: '想法', en: 'Idea', group: 'work', tone: 'conj' },
  };
  const STATUS_LABELS = {
    draft: '草稿', working: '推进中', review: '待核查', verified: '已核验', archived: '归档',
  };
  const LEAN_LABELS = {
    none: '无 Lean', pending: '待验证', verified: '已证毕',
    sorry: '含 sorry', failed: '验证失败', timeout: '超时', rejected: '拦截',
  };
  const REL_LABELS = {
    depends_on: '依赖于', proves: '证明', generalizes: '推广', specializes: '特化',
    equivalent_to: '等价于', contradicts: '矛盾于', counterexample_of: '反例对应',
    cites: '引用', discusses: '讨论', supersedes: '取代', related_to: '相关',
  };
  const REL_TONES = {
    depends_on: 'accent',
    proves: 'ok',
    generalizes: 'kw',
    specializes: 'kw',
    equivalent_to: 'def',
    contradicts: 'err',
    counterexample_of: 'err',
    cites: 'muted',
    discusses: 'muted',
    supersedes: 'warn',
    related_to: 'muted',
  };
  const CAT_LABELS = { academic: '学术研究', work: '工作项目', reference: '基础参考' };

  function formalCard(kind) {
    const proof = ['claim', 'theorem', 'proposition', 'lemma', 'corollary'].includes(kind);
    return {
      kind, code: '', title: '', english_name: '', summary: '', lean_code: '',
      body: `:::${kind}\n\n:::${proof ? '\n\n:::proof\n\n:::' : ''}`,
    };
  }

  const ENTRY_STARTERS = {
    theorem: formalCard('theorem'),
    definition: {
      kind: 'definition', code: '', title: '', english_name: '', summary: '',
      body: ':::definition\n\n:::', lean_code: '',
    },
    paper: {
      kind: 'paper', code: '', title: '', english_name: '',
      summary: '核心问题、主要定理与方法摘要。',
      body: '## 研究动机与问题\n\n## 主要结论\n\n:::theorem 主定理\n\n:::\n\n## 关键技术与个人评注\n\n- ',
      lean_code: '',
    },
    design_doc: {
      kind: 'design_doc', code: 'RFC-01', title: '', english_name: '',
      summary: '背景目标、核心约束与最终方案摘要。',
      body: '## 背景与目标\n\n## 架构方案\n\n## 权衡与约束\n\n## 行动清单\n\n- [ ] ',
      lean_code: '',
    },
    blank: { kind: 'concept', code: '', title: '', english_name: '', summary: '', body: '', lean_code: '' },
  };

  const el = (tag, textVal = '', cls = '') => {
    const n = document.createElement(tag);
    if (textVal !== '' && textVal !== null && textVal !== undefined) I.text(n, textVal);
    if (cls) n.className = cls;
    return n;
  };
  const svgEl = (tag, attrs = {}) => {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };
  const mathEl = (tag, textVal, cls = '') => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (R()?.renderMathText) R().renderMathText(textVal || '', n);
    else n.textContent = textVal || '';
    return n;
  };
  const btn = (label, onclick, cls = 'secondary-button') => {
    const b = el('button', label, cls);
    b.type = 'button';
    if (onclick) b.onclick = () => Promise.resolve().then(onclick).catch(e => notify(e.message));
    return b;
  };
  const notify = (msg, severity = 'error') => window.ShirosFeedback?.show(msg, root, severity);

  function sidebarIconSvg() {
    const svg = svgEl('svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true' });
    svg.append(
      svgEl('rect', { x: 2.5, y: 3.5, width: 15, height: 13, rx: 2 }),
      svgEl('path', { d: 'M7.5 3.5v13' }),
    );
    return svg;
  }

  function cleanPlainTitle(textVal) {
    return String(textVal || '').replace(/\$([^$]+)\$/g, '$1');
  }

  async function api(path, payload = {}, signal) {
    const r = await window.ShirosMotion.request('/ui-api/' + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shiros-Token': sessionStorage.getItem('shiros-token') || '',
      },
      body: JSON.stringify(payload),
      signal,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const code = data.error || String(r.status);
      const map = {
        'kb.revision_conflict': '条目已在别处更新，请刷新后重试。',
        'kb.statement_required': '请填写数学陈述，再保存这张卡片。',
        'kb.proof_required': '请在「证明」段内填写推导，再保存这张卡片。',
        'kb.invalid_card_reference': String(ui('请检查嵌入卡片的编号或可用状态。')),
        'kb.invalid_lecture': String(ui('请输入讲义标题')),
        'kb.lecture_not_found': String(ui('讲义不存在或已删除。')),
        'kb.invalid_entry': '请填写有效的条目标题。',
        'kb.invalid_project': '请填写项目名称。',
        'kb.invalid_relation': '请选择不同的目标条目和关系类型。',
        'kb.invalid_url': '请输入有效的 http:// 或 https:// 链接（不含凭据）。',
        'privacy.credential_content_denied': '内容包含疑似密钥或凭据，已阻止保存。',
        'permission.denied': '当前会话缺少写入或验证权限。',
        'lean.empty_code': '请先输入 Lean 4 代码。',
      };
      throw new Error(map[code] || `操作失败：${code}`);
    }
    return data;
  }

  // State
  let activeTab = 'entries';
  let overview = null;
  let leanInfo = null;
  let pyInfo = null;
  let entries = [];
  let entriesLoaded = false;
  let allEntriesIndex = [];
  let entriesKey = '';
  let catalogTotal = 0;
  let workspaceRequest = new AbortController();
  let selectedEntryId = null;
  let selectedDetail = null;
  let lastReadingOutline = { headings: [], environments: [] };
  let navOpen = true;
  let inspectorOpen = false;
  let mobileReading = false;
  const paneScroll = new Map();
  let detailRequest;
  let listRequest;
  let overviewRequest;
  let monographRequest;
  let editorMode = null; // null | { entry, isNew, split, metaOpen, dirty, draft }
  let monographState = null; // null | { project, sections, activeChapterId }
  let disposeMonograph = null;
  let lectureView = null;
  let lectureState = {};
  function openLecture(id = null, position = null) {
    if (activeTab === 'lectures' && !leaveEditor()) return;
    lectureState = { id, position };
    if (activeTab === 'lectures') return renderShell();
    switchTab('lectures');
  }

  function renderLectures(panel) {
    lectureView = window.ShirosLectures.mount(panel, {
      api, el, btn, mathEl, dialog, renderRichText, notify, openEntry, openLecture,
      state: lectureState, kinds: KIND_META, getIndex: getGlobalIndex,
      openGraph(id) {
        graphState = { ...graphDefaults, lectureId: id, showArrows: true, route: true };
        graphDetail = null;
        switchTab('graph');
      },
      onRead(lecture, pane) {
        lectureState.title = lecture.title;
        syncBreadcrumbs();
        window.ShirosResume?.record({kind: 'lecture', id: lecture.id}, pane);
      },
    });
    return lectureView.ready;
  }
  const defaultFilters = { project_id: null, group: '', lean_status: '', tag: '', axiom_system: '', query: '', sort: 'code' };
  let filters = { ...defaultFilters };
  const graphDefaults = {
    id: null,
    homeId: null,
    query: '',
    projectId: '',
    offset: 0,
    relationType: '',
    mode: 'global', // global, project (dag), or local (ego)
    depth: 1,
  };
  let graphState = { ...graphDefaults };
  let graphDetail = null;
  let disposeGraph = null;
  let disposeShirLean = null;
  let searchTimer = null;
  let activePopup = null;
  const activePickers = [];
  let kbQuoteIndex = -1;
  const kbQuoteHistory = [];
  let wasShowingAcadHero = false;

  I.register({
    '数学札记 · 名言': 'Math Note · Quote',
    '上一条札记': 'Previous note',
    '换一条': 'Another',
    '聚焦阅读': 'Focus',
    '切换学术工具': 'Switch academic tool',
    '数学札记': 'Math Notes',
    '桌面': 'Desk',
    '项目': 'Projects',
    '图谱': 'Graph',
    '工具': 'Tools',
    '新建': 'New',
    '返回全部条目': 'All entries',
    '{0} 张卡片 · {1} 个项目': '{0} cards · {1} projects',
    '{0} 条目': '{0} entries',
    '按项目整理卡片，或按编号连读': 'Organize cards by project or read them in order',
    '专题与独立项目': 'Standalone Volumes',
    '轻度': 'Light',
    '中度': 'Medium',
    '深入': 'Deep',
    '语义与关键词': 'Semantic & keywords',
    '段落精排': 'Passage rerank',
    '扩展问题并精排': 'Query expansion & rerank',
    '输入数学概念、定理陈述或疑问，在知识池检索相关原文段落。': 'Enter a concept, theorem, or question to find matching passages in the card pool.',
  });

  function clearPickers() {
    while (activePickers.length) {
      try { activePickers.pop().destroy(); } catch { /* ignore */ }
    }
    window.ShirosKBLean?.disposePickers?.();
    window.ShirosKBPython?.disposePickers?.();
  }

  function enhanceSelect(select, config = {}) {
    if (!select || typeof window.ShirosReviewModePicker?.enhance !== 'function') return null;
    const picker = window.ShirosReviewModePicker.enhance(select, {
      menuClass: 'toolbar-picker-menu',
      maxHeight: 340,
      ...config,
    });
    activePickers.push(picker);
    return picker;
  }

  function rotateKBQuote() {
    const kbQuotes = window.ShirosKBQuotes || [];
    if (!kbQuotes.length) return;
    if (kbQuoteIndex >= 0 && kbQuoteIndex < kbQuotes.length) {
      kbQuoteHistory.push(kbQuoteIndex);
      if (kbQuoteHistory.length > 32) kbQuoteHistory.shift();
    }
    const rnd = crypto.getRandomValues(new Uint32Array(1))[0];
    kbQuoteIndex = kbQuoteIndex < 0
      ? rnd % kbQuotes.length
      : (kbQuoteIndex + 1 + (rnd % Math.max(1, kbQuotes.length - 1))) % kbQuotes.length;
  }

  function previousKBQuote() {
    const kbQuotes = window.ShirosKBQuotes || [];
    if (!kbQuotes.length) return;
    if (kbQuoteHistory.length) {
      kbQuoteIndex = kbQuoteHistory.pop();
    } else if (kbQuoteIndex > 0) {
      kbQuoteIndex -= 1;
    } else {
      kbQuoteIndex = kbQuotes.length - 1;
    }
  }
  const savedLeanWs = (() => { try { return localStorage.getItem('shiros-lean-workspace') || 'standalone'; } catch (_) { return 'standalone'; } })();
  const savedLeanTc = (() => { try { return localStorage.getItem('shiros-lean-toolchain') || ''; } catch (_) { return ''; } })();
  const savedPyEnv = (() => { try { return localStorage.getItem('shiros-python-env') || ''; } catch (_) { return ''; } })();
  let leanState = {
    code: '',
    title: 'Proof.lean',
    workspace: savedLeanWs,
    toolchain: savedLeanTc,
    kb_entry_id: null,
    kb_entry_title: '',
    file_id: null,
    file_revision: null,
    lastResult: null,
    runs: [],
    infoTab: 'diag',
    verifying: false,
  };
  window.addEventListener('beforeunload', event => {
    if (!leanState.dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });
  let pyState = {
    code: '',
    title: 'experiment.py',
    env: savedPyEnv,
    file_id: null,
    file_revision: null,
    lastResult: null,
    runs: [],
    infoTab: 'output',
    running: false,
  };

  function persistEnvPrefs() {
    try {
      localStorage.setItem('shiros-lean-workspace', leanState.workspace || 'standalone');
      localStorage.setItem('shiros-lean-toolchain', leanState.toolchain || '');
      if (pyState.env) localStorage.setItem('shiros-python-env', pyState.env);
    } catch (_) {}
  }

  function closePopup() {
    if (activePopup) { activePopup.remove(); activePopup = null; }
  }
  document.addEventListener('click', ev => {
    if (activePopup && !activePopup.contains(ev.target)) closePopup();
  });

  function openMenu(anchor, items, alignLeft = false) {
    closePopup();
    const menu = document.createElement('div');
    menu.className = 'kb-popover-menu';
    menu.setAttribute('role', 'menu');
    for (const item of items) {
      if (item === '---') {
        menu.append(document.createElement('hr'));
        continue;
      }
      if (item.section) {
        menu.append(el('div', item.section, 'kb-menu-section'));
        continue;
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'kb-menu-item' + (item.danger ? ' is-danger' : '') + (item.active ? ' is-active' : '');
      b.setAttribute('role', 'menuitem');
      const row = el('span', '', 'kb-menu-row');
      row.append(el('span', item.label, 'kb-menu-label'));
      if (item.badge || item.active) {
        const right = el('span', '', 'kb-menu-right');
        if (item.badge) right.append(el('span', item.badge, 'kb-menu-badge'));
        if (item.active) right.append(el('span', '✓', 'kb-menu-check'));
        row.append(right);
      }
      b.append(row);
      if (item.sub) b.append(el('small', item.sub, 'kb-menu-sub'));
      b.onclick = ev => {
        ev.stopPropagation();
        closePopup();
        Promise.resolve().then(item.action).catch(e => notify(e.message));
      };
      menu.append(b);
    }
    document.body.append(menu);
    const rect = anchor.getBoundingClientRect();
    const mw = menu.offsetWidth || 260;
    const mh = menu.offsetHeight || 220;
    const left = alignLeft
      ? Math.min(window.innerWidth - mw - 12, Math.max(12, rect.left))
      : Math.min(window.innerWidth - mw - 12, Math.max(12, rect.right - mw));
    const top = rect.bottom + mh + 12 > window.innerHeight
      ? Math.max(12, rect.top - mh - 6) : rect.bottom + 6;
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    activePopup = menu;
  }

  function dialog(titleText, wide = false) {
    const d = el('dialog', '', 'kb-dialog' + (wide ? ' kb-dialog-wide' : ''));
    const form = document.createElement('form');
    const header = el('header', '', 'kb-dialog-header');
    header.append(el('h2', titleText), btn('×', () => d.close(), 'kb-icon-btn'));
    const body = el('div', '', 'kb-dialog-body');
    const footer = el('footer', '', 'kb-dialog-footer');
    form.append(header, body, footer);
    d.append(form);
    document.body.append(d);
    d.addEventListener('close', () => d.remove(), { once: true });
    return { d, form, body, footer };
  }

  function field(parent, label, type = 'text', value = '') {
    const wrap = el('label', '', 'kb-field');
    wrap.append(el('span', label));
    const input = document.createElement(
      type === 'select' ? 'select' : type === 'textarea' ? 'textarea' : 'input'
    );
    if (input.tagName === 'INPUT') input.type = type;
    input.value = value ?? '';
    wrap.append(input);
    parent.append(wrap);
    return input;
  }

  function fillOptions(select, items, selected) {
    select.replaceChildren();
    for (const [val, label] of items) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      select.append(opt);
    }
    if (selected !== undefined && selected !== null) select.value = String(selected);
  }

  function downloadText(filename, content) {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function resolveWikiLink(targetKey, pool = allEntriesIndex.length ? allEntriesIndex : entries) {
    const key = String(targetKey || '').trim().toLowerCase();
    if (!key) return null;
    return pool.find(e => (e.code || '').toLowerCase() === key)
      || pool.find(e => (e.title || '').toLowerCase() === key)
      || pool.find(e => (e.english_name || '').toLowerCase() === key)
      || pool.find(e => (e.title || '').toLowerCase().includes(key))
      || null;
  }

  async function onWikiLinkClick(targetKey, resolved) {
    try {
      if (!resolved) {
        const origin = selectedEntryId;
        const tab = activeTab;
        const editor = editorMode;
        const { items: matches } = await api('kb/entry-index', { query: targetKey, sort: 'title' }, workspaceRequest.signal);
        if (origin !== selectedEntryId || tab !== activeTab || editor !== editorMode || root.classList.contains('hidden')) return;
        resolved = resolveWikiLink(targetKey, matches);
      }
      if (resolved) await openEntry(resolved.id);
      else startInlineEditor(null, { ...ENTRY_STARTERS.blank, title: targetKey });
    } catch (error) {
      notify(error.message);
    }
  }

  async function runInlinePythonBlock(codeText, outHost) {
    outHost.replaceChildren(el('div', '正在运行 Python 代码…', 'kb-muted-note'));
    try {
      const res = await api('python/run', {
        code: codeText,
        title: 'inline_snippet.py',
        env: pyState.env || pyInfo?.default_env || '',
        save_record: false,
      });
      outHost.replaceChildren();
      const head = el('div', '', 'kb-inline-py-head');
      const ok = res.status === 'ok';
      head.append(
        el('span', ok ? '执行成功' : (res.error?.type || '运行错误'), `kb-status-tag ${ok ? 'kb-tone-ok' : 'kb-tone-err'}`),
        el('small', `${res.duration_ms ?? 0} ms · ${res.env || 'academic'}${res.python_version ? ' · Py ' + res.python_version : ''}`),
      );
      outHost.append(head);
      for (const item of res.rich_outputs || []) {
        if (item.kind === 'latex') {
          const m = el('div', '', 'kb-math-display');
          R()?.renderMath(item.latex, m, true);
          outHost.append(m);
        } else if (item.kind === 'table') {
          const wrap = el('div', '', 'py-table-wrap');
          const table = document.createElement('table');
          table.className = 'py-result-table';
          if (item.headers?.length) {
            const thead = document.createElement('thead');
            const tr = document.createElement('tr');
            for (const h of item.headers) tr.append(el('th', h));
            thead.append(tr);
            table.append(thead);
          }
          const tbody = document.createElement('tbody');
          for (const r of item.rows || []) {
            const tr = document.createElement('tr');
            for (const c of r) tr.append(el('td', c));
            tbody.append(tr);
          }
          table.append(tbody);
          wrap.append(table);
          outHost.append(wrap);
        }
      }
      if (res.images?.length && window.ShirosKBPython?.base64ToBlobUrl) {
        const gal = el('div', '', 'py-figure-gallery');
        for (const imgObj of res.images) {
          const url = window.ShirosKBPython.base64ToBlobUrl(imgObj.data_b64, imgObj.mime || 'image/png');
          const fig = el('figure', '', 'py-figure-card');
          const img = document.createElement('img');
          img.src = url;
          img.alt = imgObj.title || 'Plot';
          fig.append(img);
          gal.append(fig);
        }
        outHost.append(gal);
      }
      if (res.stdout) {
        const pre = document.createElement('pre');
        pre.className = 'py-console-out';
        pre.textContent = res.stdout;
        outHost.append(pre);
      }
      if (res.stderr) {
        const pre = document.createElement('pre');
        pre.className = 'py-console-out is-err';
        pre.textContent = res.stderr;
        outHost.append(pre);
      }
    } catch (err) {
      outHost.replaceChildren(el('p', err.message, 'kb-muted-note'));
    }
  }

  function openCodeInPython(codeText, title = 'snippet.py') {
    if (window.ShirosKBPython?.allowReplace?.(pyState) === false) return false;
    pyState.code = codeText || '';
    pyState.title = title;
    pyState.file_id = null;
    pyState.file_revision = null;
    pyState.lastResult = null;
    pyState.infoTab = 'output';
    window.ShirosKBPython?.markOpened?.(pyState);
    switchTab('python');
  }

  function openCodeInLean(codeText, title = 'Snippet.lean') {
    if (window.ShirosKBLean?.allowReplace?.(leanState) === false) return false;
    leanState.code = codeText || '';
    leanState.title = title;
    leanState.kb_entry_id = null;
    leanState.kb_entry_title = '';
    leanState.file_id = null;
    leanState.file_revision = null;
    leanState.lastResult = null;
    leanState.infoTab = 'diag';
    window.ShirosKBLean?.markOpened?.(leanState);
    switchTab('lean');
  }

  function renderRichText(text, target, extraOpts = {}) {
    return R()?.renderMarkdown(text, target, {
      resolveWikiLink,
      onWikiLinkClick,
      onRunPython: runInlinePythonBlock,
      onOpenPython: code => openCodeInPython(code),
      onOpenLean: code => openCodeInLean(code),
      ...extraOpts,
    }) || { headings: [], environments: [] };
  }

  function getVisibleEntries() {
    if (!entriesLoaded || entriesKey !== currentListKey(true)) return [];
    if (!filters.group) return entries;
    if (filters.group === 'catalog') return entries.filter(item => item.is_catalog);
    if (filters.group.startsWith('kind:')) return entries.filter(item => item.kind === filters.group.slice(5));
    return entries.filter(item => {
      const grp = KIND_META[item.kind]?.group || 'academic';
      return filters.group === 'formal' ? (grp === 'formal' || grp === 'academic') : grp === filters.group;
    });
  }

  function projectStats(proj) {
    const subEntries = Number(proj.subtree_entry_count ?? proj.entry_count ?? 0);
    const directEntries = Number(proj.entry_count ?? 0);
    const subVerified = Number(proj.subtree_verified_count ?? proj.verified_count ?? 0);
    const subSorry = Number(proj.subtree_sorry_count ?? proj.sorry_count ?? 0);
    const subCompleted = Number(proj.subtree_completed_count ?? proj.completed_count ?? 0);
    const children = Number(proj.child_count ?? 0);
    return {
      entries: Math.max(subEntries, directEntries),
      directEntries,
      verified: subVerified,
      sorry: subSorry,
      completed: subCompleted,
      children,
    };
  }

  function updateHeaderLeanIndicator() {
    const dot = root.querySelector('.kb-lean-status-dot:not(.kb-py-status-dot)');
    if (dot) {
      const label = dot.querySelector('.kb-env-pill-label');
      if (!leanInfo) {
        dot.dataset.ok = 'loading';
        dot.title = 'Lean 4';
        if (label) label.textContent = 'Lean 4…';
      } else {
        const ws = leanState.workspace || 'standalone';
        const tc = ws === 'standalone' ? (leanState.toolchain || '') : '';
        const runtime = window.ShirosKBLean?.workspaceStatus(leanInfo, ws, tc);
        const ok = runtime ? runtime.available : Boolean(leanInfo.available);
        dot.dataset.ok = String(ok);
        dot.title = `${ws}${tc ? ' · ' + tc : ''} · ${runtime?.title || leanInfo.toolchain || 'Lean 4'}`;
        if (label) {
          const ver = String(runtime?.label || '').replace(/^Lean\s+/i, '');
          if (ok) {
            label.textContent = ws === 'standalone'
              ? `Lean ${ver || '4'}`
              : `${ws} · ${ver || '4'}`;
          } else {
            label.textContent = runtime?.label || String(ui('Lean 工具链未安装'));
          }
        }
      }
    }
    const pyDot = root.querySelector('.kb-py-status-dot');
    if (pyDot) {
      const label = pyDot.querySelector('.kb-env-pill-label');
      if (!pyInfo) {
        pyDot.dataset.ok = 'loading';
        if (label) label.textContent = 'Python…';
      } else {
        const cur = window.ShirosKBPython?.envStatus(pyInfo, pyState.env);
        const ok = Boolean(cur?.available);
        pyDot.dataset.ok = String(ok);
        pyDot.title = cur ? `${cur.label}${cur.packages?.length ? ' · ' + cur.packages.join(', ') : ''}` : 'Python';
        if (label) label.textContent = cur?.shortLabel || 'Python';
      }
    }
  }

  function openLeanEnvMenu(anchor) {
    const workspaces = leanInfo?.workspaces || ['standalone'];
    const toolchains = leanInfo?.toolchains || [];
    const items = [{ section: ui('工作区') }];
    for (const ws of workspaces) {
      const st = window.ShirosKBLean?.workspaceStatus(leanInfo, ws, '') || { available: true, label: 'Lean 4' };
      const isSelected = leanState.workspace === ws && (ws !== 'standalone' || !leanState.toolchain);
      const ver = String(st.label || '').replace(/^Lean\s+/i, '');
      const notes = [];
      if (ws !== 'standalone' && st.has_mathlib) notes.push('Mathlib');
      if (ws !== 'standalone' && st.available && st.built === false) notes.push('待 Lake 构建');
      items.push({
        label: ws === 'standalone' ? '默认独立环境 (standalone)' : ws,
        badge: ver || 'Lean 4',
        sub: notes.join(' · '),
        active: isSelected,
        action: () => {
          leanState.workspace = ws;
          leanState.toolchain = '';
          leanState.lastResult = null;
          persistEnvPrefs();
          updateHeaderLeanIndicator();
          notify(`已切换 Lean 环境：${ws} (${st.label})`, 'success');
          if (activeTab === 'lean' || (activeTab === 'entries' && !selectedDetail && !editorMode)) renderShell();
        },
      });
    }
    if (toolchains.length > 1) {
      items.push('---', { section: ui('独立工具链') });
      for (const tc of toolchains) {
        const active = leanState.workspace === 'standalone' && leanState.toolchain === tc.id;
        items.push({
          label: tc.label,
          badge: tc.is_default ? ui('默认') : '',
          sub: tc.id,
          active,
          action: () => {
            leanState.workspace = 'standalone';
            leanState.toolchain = tc.id;
            leanState.lastResult = null;
            persistEnvPrefs();
            updateHeaderLeanIndicator();
            notify(`已切换独立 Lean 工具链：${tc.label}`, 'success');
            if (activeTab === 'lean' || (activeTab === 'entries' && !selectedDetail && !editorMode)) renderShell();
          },
        });
      }
    }
    items.push('---', {
      label: '↻ 重新检测 Lean 环境',
      action: async () => {
        leanInfo = await api('lean/status', { refresh: true });
        updateHeaderLeanIndicator();
        notify('已刷新 Lean 环境列表。', 'success');
        if (activeTab === 'lean' || (activeTab === 'entries' && !selectedDetail && !editorMode)) renderShell();
      },
    });
    if (activeTab !== 'lean') {
      items.push({
        label: ui('进入 Lean 4 工作台 →'),
        action: () => switchTab('lean'),
      });
    }
    openMenu(anchor, items);
  }

  function openPythonEnvMenu(anchor) {
    const envs = pyInfo?.environments || [];
    const items = envs.length ? [{ section: ui('运行环境') }] : [];
    for (const env of envs) {
      items.push({
        label: env.label,
        badge: env.available ? (env.version || 'Python') : '不可用',
        sub: env.available && env.packages?.length ? env.packages.slice(0, 5).join(' · ') : '',
        active: (pyState.env || pyInfo?.default_env) === env.id,
        action: () => {
          pyState.env = env.id;
          persistEnvPrefs();
          updateHeaderLeanIndicator();
          notify(`已切换 Python 环境：${env.label} (Python ${env.version})`, 'success');
          if (activeTab === 'python' || (activeTab === 'entries' && !selectedDetail && !editorMode)) renderShell();
        },
      });
    }
    if (items.length) items.push('---');
    items.push({
      label: '↻ 重新检测 Python 环境',
      action: async () => {
        pyInfo = await api('python/status', { refresh: true });
        if (!pyState.env && pyInfo?.default_env) pyState.env = pyInfo.default_env;
        updateHeaderLeanIndicator();
        notify('已刷新 Python 环境列表。', 'success');
        if (activeTab === 'python' || (activeTab === 'entries' && !selectedDetail && !editorMode)) renderShell();
      },
    });
    if (activeTab !== 'python') {
      items.push({
        label: ui('进入 Python 实验台 →'),
        action: () => switchTab('python'),
      });
    }
    openMenu(anchor, items);
  }

  const kbTabs = {
    entries: '知识池',
    lectures: '讲义',
    projects: '项目管理',
    graph: '知识图谱',
    shirlean: 'ShirLean',
    lean: 'Lean 4',
    python: 'Python',
  };

  function recordReadingPosition() {
    if (root.classList.contains('hidden')) return;
    let location = null;
    if (activeTab === 'projects' && monographState) {
      location = {kind:'book', id:monographState.project.id,
        chapter:monographState.activeChapterId, reading:monographState.activeReadingId};
    }
    if (activeTab === 'entries' && selectedDetail && !editorMode) {
      location = {kind:'card', id:selectedDetail.entry.id, project_id:filters.project_id || null,
        group:filters.group.startsWith('kind:') ? null : filters.group || null,
        entry_kind:filters.group.startsWith('kind:') ? filters.group.slice(5) : null,
        lean_status:filters.lean_status || null, sort:filters.sort};
    }
    window.ShirosResume?.record(location, root.querySelector('.kb-paper-scroll'));
  }

  function syncBreadcrumbs() {
    if (!window.ShirosNavigation || root.classList.contains('hidden')) return;
    const destination = {
      tab: activeTab,
      lectureId: activeTab === 'lectures' ? lectureState.id : null,
      position: activeTab === 'lectures' ? lectureState.position : null,
      filters: { ...filters },
      entryId: activeTab === 'entries' ? selectedDetail?.entry.id : null,
      monographId: activeTab === 'projects' ? monographState?.project.id : null,
      chapterId: activeTab === 'projects' ? monographState?.activeChapterId : null,
      readingId: activeTab === 'projects' ? monographState?.activeReadingId : null,
      draft: activeTab === 'entries' ? editorMode : null,
      graph: activeTab === 'graph' ? { ...graphState } : null,
    };

    const crumbs = [{ label: '学术', onClick: () => window.ShirosNavigation.showView('kb', { root: true }) }];
    if (activeTab === 'lectures' && lectureState.id) {
      crumbs.push({ label: '讲义', onClick: () => openLecture() });
      if (lectureState.title) crumbs.push({ label: lectureState.title, raw: true });
    } else if (activeTab === 'projects' && monographState) {
      crumbs.push({ label: kbTabs.projects, onClick: () => { monographState = null; renderShell(); } });
      crumbs.push({ label: '{0} · 项目连读', args: [monographState.project.name] });
    } else if (activeTab === 'graph' && destination.graph.id) {
      const entry = graphDetail?.entry?.id === destination.graph.id
        ? graphDetail.entry : allEntriesIndex.find(item => item.id === destination.graph.id);
      crumbs.push({
        label: kbTabs.graph,
        onClick: () => { graphState = { ...graphDefaults }; renderShell(); },
      });
      if (entry) crumbs.push({ label: cleanPlainTitle([entry.code, entry.title].filter(Boolean).join(' ')), raw: true });
    } else if (activeTab !== 'entries') {
      crumbs.push({ label: kbTabs[activeTab] });
    } else {
      const project = selectedDetail
        ? selectedDetail.project : overview?.projects?.find(p => p.id === filters.project_id);
      if (project) crumbs.push({
        label: project.name, raw: true, onClick: () => openProjectEntries(project.id),
      });
      const entry = selectedDetail?.entry;
      if (entry) crumbs.push({
        label: cleanPlainTitle([entry.code, entry.title].filter(Boolean).join(' ')), raw: true,
        onClick: editorMode ? () => openEntry(entry.id) : null,
      });
      if (editorMode) crumbs.push({ label: editorMode.isNew ? '新建条目' : '编辑' });
    }
    window.ShirosNavigation.setCrumbs(crumbs, {
      key: JSON.stringify([
        'kb', destination.tab,
        destination.tab === 'entries' ? filters.project_id : null,
        destination.lectureId, destination.position, destination.graph?.lectureId, destination.graph?.route,
        destination.graph?.context, destination.graph?.occurrence,
        destination.entryId, destination.monographId, destination.chapterId, destination.readingId,
        Boolean(destination.draft), destination.graph?.mode, destination.graph?.projectId,
        destination.graph?.homeId, destination.graph?.id,
      ]),
      academicRoute: destination,
      restore: () => window.ShirosNavigation.showView('kb', destination),
    });
  }

  // --- Project Dialog ---
  function openProjectDialog(existing = null, defaultParentId = null) {
    const { d, form, body, footer } = dialog(existing ? ui('编辑项目') : ui('新建项目'));
    const grid = el('div', '', 'kb-form-grid');
    const name = field(grid, '项目名称 *', 'text', existing?.name || '');
    name.required = true; name.maxLength = 160;
    const en = field(grid, '英文名称 (English name)', 'text', existing?.english_name || '');
    en.maxLength = 160;
    const cat = field(grid, '分类', 'select');
    fillOptions(cat, [['academic', '学术研究 (Academic)'], ['work', '工作项目 (Work)'], ['reference', '基础参考 (Reference)']], existing?.category || 'academic');
    const st = field(grid, '状态', 'select');
    fillOptions(st, [['active', '进行中'], ['paused', '暂停'], ['completed', '已完成'], ['archived', '归档']], existing?.status || 'active');
    const parentSel = field(grid, '上级项目（支持多级目录）', 'select');
    const otherProjs = (overview?.projects || []).filter(p => p.id !== existing?.id);
    fillOptions(parentSel, [['', '无（顶层项目）'], ...otherProjs.map(p => [p.id, p.name])], existing?.parent_id || defaultParentId || '');
    const ws = field(grid, '默认 Lean 工作区', 'select');
    const wsList = leanInfo?.workspaces || [...new Set(['standalone', existing?.lean_workspace].filter(Boolean))];
    fillOptions(ws, [['', '自动 (standalone)'], ...wsList.map(w => [w, w])], existing?.lean_workspace || '');
    if (!leanInfo) {
      const controller = new AbortController();
      d.addEventListener('close', () => controller.abort(), { once: true });
      api('lean/status', {}, controller.signal).then(info => {
        if (controller.signal.aborted) return;
        leanInfo = info;
        const values = [...new Set([...wsList, ...(info.workspaces || [])])];
        fillOptions(ws, [['', '自动 (standalone)'], ...values.map(w => [w, w])], ws.value);
      }).catch(error => { if (!controller.signal.aborted) notify(error.message); });
    }
    const desc = field(body, '研究纲领 / 项目说明', 'textarea', existing?.description || '');
    desc.rows = 4;
    body.prepend(grid);

    const save = el('button', ui('保存'), 'primary-button');
    save.type = 'submit';
    footer.append(btn(ui('取消'), () => d.close()), save);
    form.onsubmit = async ev => {
      ev.preventDefault();
      save.disabled = true;
      try {
        await api('kb/project-save', {
          request_id: crypto.randomUUID(),
          ...(existing ? { id: existing.id, revision: existing.revision } : {}),
          name: name.value.trim(),
          english_name: en.value.trim(),
          category: cat.value,
          project_status: st.value,
          parent_id: parentSel.value || null,
          lean_workspace: ws.value,
          description: desc.value.trim(),
        });
        d.close();
        notify(ui('项目已保存'), 'success');
        await loadAll();
      } catch (e) { notify(e.message); save.disabled = false; }
    };
    d.showModal();
    name.focus();
  }

  // --- Relation Dialog ---
  async function openRelationDialog(entry) {
    const tab = activeTab;
    const index = await getGlobalIndex();
    if (activeTab !== tab || root.classList.contains('hidden') || !index) return;
    const { d, form, body, footer } = dialog(ui('添加关系'));
    const relType = field(body, '关系类型', 'select');
    fillOptions(relType, Object.entries(REL_LABELS), 'depends_on');
    const search = field(body, '筛选目标条目', 'text', '');
    const target = field(body, '目标条目', 'select');
    const pool = index.filter(e => e.id !== entry.id);
    function refreshOpts() {
      const q = search.value.trim().toLowerCase();
      const filtered = q ? pool.filter(e =>
        (e.title || '').toLowerCase().includes(q) || (e.code || '').toLowerCase().includes(q)
        || (e.english_name || '').toLowerCase().includes(q)
      ) : pool;
      fillOptions(target, filtered.map(e => [e.id, (e.code ? e.code + ' · ' : '') + cleanPlainTitle(e.title)]));
    }
    search.oninput = refreshOpts;
    refreshOpts();
    const note = field(body, '关系说明（可选，例如：引理 1.2 提供唯一性步骤）', 'text', '');
    const save = el('button', ui('保存'), 'primary-button');
    save.type = 'submit';
    if (!pool.length) {
      save.disabled = true;
      body.append(el('p', '学术库中暂无其他条目可供关联。', 'kb-muted-note'));
    }
    footer.append(btn(ui('取消'), () => d.close()), save);
    form.onsubmit = async ev => {
      ev.preventDefault();
      if (!target.value) return;
      save.disabled = true;
      try {
        await api('kb/relation-add', {
          request_id: crypto.randomUUID(),
          source_entry_id: entry.id,
          target_entry_id: target.value,
          relation_type: relType.value,
          note: note.value.trim(),
        });
        d.close();
        notify(ui('关系已添加'), 'success');
        if (activeTab === 'graph') renderShell();
        else await loadEntryDetail(entry.id);
      } catch (e) { notify(e.message); save.disabled = false; }
    };
    d.showModal();
  }

  // --- Cross-module Link Dialog ---
  function openLinkDialog(entry) {
    const { d, form, body, footer } = dialog(ui('添加跨模块关联'));
    const kind = field(body, '关联模块', 'select');
    fillOptions(kind, [
      ['file', '文件库 (PDF / Markdown / .lean)'],
      ['memory', '记忆库 (Memory)'],
      ['art', '艺术库 (Art)'],
      ['music', '音乐库 (Music)'],
      ['url', '外部文献链接 (arXiv / DOI / URL)'],
    ], 'file');
    const role = field(body, '关联角色', 'select');
    fillOptions(role, [
      ['primary_pdf', '论文原件 PDF'], ['lean_source', 'Lean 源码'],
      ['reference', '参考文献 / 资料'], ['notes', '笔记草稿'],
      ['evidence', '证据来源'], ['output', '产出文件'],
    ], 'reference');
    const searchInput = field(body, '搜索目标对象', 'text', '');
    const targetSelect = field(body, '选择对象', 'select');
    const urlInput = field(body, '链接地址 (https://...)', 'url', '');
    const labelInput = field(body, '显示名称（可选）', 'text', '');

    let candidates = [];
    async function refreshTargets() {
      const isUrl = kind.value === 'url';
      searchInput.parentElement.hidden = isUrl;
      targetSelect.parentElement.hidden = isUrl;
      urlInput.parentElement.hidden = !isUrl;
      if (isUrl) return;
      const res = await api('kb/search-link-targets', { target_kind: kind.value, query: searchInput.value.trim(), limit: 30 });
      candidates = res.items || [];
      fillOptions(targetSelect, candidates.map(c => [c.id, `${c.title}${c.meta ? ' · ' + c.meta : ''}`]));
    }
    kind.onchange = () => refreshTargets().catch(e => notify(e.message));
    let timer = null;
    searchInput.oninput = () => { clearTimeout(timer); timer = setTimeout(() => refreshTargets().catch(() => {}), 180); };
    refreshTargets().catch(() => {});

    const save = el('button', ui('保存'), 'primary-button');
    save.type = 'submit';
    footer.append(btn(ui('取消'), () => d.close()), save);
    form.onsubmit = async ev => {
      ev.preventDefault();
      save.disabled = true;
      try {
        const isUrl = kind.value === 'url';
        const chosen = candidates.find(c => c.id === targetSelect.value);
        await api('kb/link-add', {
          request_id: crypto.randomUUID(),
          entry_id: entry.id,
          target_kind: kind.value,
          target_id: isUrl ? null : (targetSelect.value || null),
          target_revision: chosen?.revision || null,
          target_locator: isUrl ? urlInput.value.trim() : (chosen?.locator || ''),
          label: labelInput.value.trim() || chosen?.title || '',
          role: role.value,
        });
        d.close();
        notify(ui('关联已添加'), 'success');
        await loadEntryDetail(entry.id);
      } catch (e) { notify(e.message); save.disabled = false; }
    };
    d.showModal();
  }

  // --- Revision History & Line Diff + Restore Dialog ---
  async function openRevisionsDialog(entry) {
    const res = await api('kb/entry-revisions', { id: entry.id, limit: 50 });
    const items = res.items || [];
    const { d, body, footer } = dialog(`${cleanPlainTitle(entry.title)} · ${ui('修订历史')}`, true);
    const split = el('div', '', 'kb-rev-split');
    const listCol = el('div', '', 'kb-rev-list');
    const diffCol = el('div', '', 'kb-rev-diff');
    diffCol.append(el('p', '选择左侧任一历史版本查看与当前版本的差异，或一键恢复。', 'kb-muted-note'));

    async function inspectRevision(item, btnNode) {
      listCol.querySelectorAll('.kb-rev-item').forEach(x => x.classList.remove('selected'));
      btnNode.classList.add('selected');
      diffCol.replaceChildren(el('p', '正在读取版本快照…', 'kb-muted-note'));
      const full = await api('kb/entry-revision-detail', { id: entry.id, target_revision: item.revision });
      const snap = full.revision;

      diffCol.replaceChildren();
      const head = el('div', '', 'kb-rev-diff-head');
      head.append(
        el('strong', `v${snap.revision} · ${cleanPlainTitle(snap.title)}`),
        el('small', `${new Date(snap.created_at).toLocaleString()}${snap.change_note ? ' · ' + snap.change_note : ''}`),
      );
      if (snap.revision !== entry.revision) {
        head.append(btn(ui('恢复到此版本'), async () => {
          await api('kb/entry-revert', {
            id: entry.id,
            revision: entry.revision,
            target_revision: snap.revision,
            request_id: crypto.randomUUID(),
          });
          d.close();
          notify(`${ui('已恢复到历史版本')} (v${snap.revision})`, 'success');
          await loadAll();
        }, 'primary-button'));
      }
      diffCol.append(head);

      const diffLines = R()?.computeLineDiff(snap.body || '', entry.body || '') || [];
      const diffBox = el('div', '', 'kb-diff-view');
      diffBox.append(el('div', `正文对比（v${snap.revision} → 当前 v${entry.revision}）`, 'kb-diff-caption'));
      const pre = document.createElement('div');
      pre.className = 'kb-diff-lines';
      for (const dl of diffLines) {
        const line = document.createElement('div');
        line.className = `kb-diff-line kb-diff-${dl.type}`;
        line.textContent = (dl.type === 'add' ? '+ ' : dl.type === 'del' ? '- ' : '  ') + dl.text;
        pre.append(line);
      }
      diffBox.append(pre);
      diffCol.append(diffBox);

      if (snap.lean_code && snap.lean_code !== entry.lean_code) {
        const leanDiff = el('div', '', 'kb-diff-view');
        leanDiff.append(el('div', 'Lean 4 源码对比', 'kb-diff-caption'));
        const lpre = document.createElement('div');
        lpre.className = 'kb-diff-lines';
        for (const dl of R()?.computeLineDiff(snap.lean_code || '', entry.lean_code || '') || []) {
          const line = document.createElement('div');
          line.className = `kb-diff-line kb-diff-${dl.type}`;
          line.textContent = (dl.type === 'add' ? '+ ' : dl.type === 'del' ? '- ' : '  ') + dl.text;
          lpre.append(line);
        }
        leanDiff.append(lpre);
        diffCol.append(leanDiff);
      }
    }

    for (const item of items) {
      const row = el('button', '', 'kb-rev-item');
      row.type = 'button';
      row.append(
        el('strong', `v${item.revision} · ${cleanPlainTitle(item.title)}`),
        el('small', `${KIND_META[item.kind]?.label || item.kind} · ${item.epistemic_level} · ${new Date(item.created_at).toLocaleString()}`),
      );
      if (item.change_note) row.append(el('span', item.change_note, 'kb-rev-note'));
      row.onclick = () => inspectRevision(item, row).catch(e => notify(e.message));
      listCol.append(row);
    }
    if (!items.length) listCol.append(el('p', '暂无历史记录。', 'kb-muted-note'));

    split.append(listCol, diffCol);
    body.append(split);
    footer.append(btn(ui('关闭'), () => d.close(), 'secondary-button'));
    d.showModal();
    const first = listCol.querySelector('.kb-rev-item');
    if (first && items.length) inspectRevision(items[0], first).catch(() => {});
  }

  // --- Inline Split Writing Studio ---
  async function startInlineEditor(existing = null, starter = null) {
    if (!overview) {
      const tab = activeTab;
      const signal = workspaceRequest.signal;
      await refreshMetadata(signal);
      if (signal.aborted || tab !== activeTab) return;
    }
    if (!leaveEditor()) return;
    detailRequest?.abort();
    mobileReading = true;
    const base = existing || starter || ENTRY_STARTERS.blank;
    const meta = { ...(existing?.metadata || {}) };
    editorMode = {
      isNew: !existing,
      entry: existing,
      split: true,
      metaOpen: !existing,
      dirty: false,
      saving: false,
      draft: {
        project_id: existing ? (existing.project_id || '') : (filters.project_id || ''),
        kind: base.kind || 'theorem',
        code: base.code || '',
        title: base.title || '',
        english_name: base.english_name || '',
        summary: base.summary || '',
        body: base.body || '',
        status: existing?.status || 'draft',
        epistemic_level: existing?.epistemic_level || 'E0',
        tags: (existing?.tags || []).join(', '),
        lean_code: base.lean_code || '',
        change_note: '',
        metadata: meta,
      },
    };
    activeTab = 'entries';
    renderShell();
    loadEntries({ listOnly: true });
  }

  function renderInlineEditor(pane) {
    const ed = editorMode;
    const d = ed.draft;
    const wrap = el('div', '', 'kb-studio');

    const bar = el('div', '', 'kb-studio-bar');
    const leftBar = el('div', '', 'kb-studio-bar-left');
    const codeInput = document.createElement('input');
    codeInput.type = 'text';
    codeInput.className = 'kb-studio-code';
    codeInput.placeholder = '编号如 Def 1.1';
    codeInput.value = d.code;
    codeInput.maxLength = 80;

    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.className = 'kb-studio-title';
    titleInput.placeholder = '输入条目标题…';
    titleInput.value = d.title;
    titleInput.maxLength = 250;

    const dirtyDot = el('span', ed.dirty ? '未保存' : '', 'kb-dirty-indicator');
    leftBar.append(codeInput, titleInput, dirtyDot);

    const rightBar = el('div', '', 'kb-studio-bar-right');
    const metaToggle = btn(ui('元数据与 Lean'), () => {
      ed.metaOpen = !ed.metaOpen;
      metaDrawer.hidden = !ed.metaOpen;
      metaToggle.setAttribute('aria-pressed', String(ed.metaOpen));
    }, 'kb-ghost-btn');
    metaToggle.setAttribute('aria-pressed', String(ed.metaOpen));

    const splitToggle = btn(ed.split ? ui('专注写作') : ui('分屏预览'), () => {
      ed.split = !ed.split;
      editorGrid.dataset.split = String(ed.split);
      I.text(splitToggle, ed.split ? ui('专注写作') : ui('分屏预览'));
      if (ed.split) paintPreview();
    }, 'kb-ghost-btn');

    const cancelBtn = btn(ui('取消'), () => {
      if (ed.dirty && !confirm(String(ui('有未保存的修改，确定放弃编辑？')))) return;
      ed.closed = true;
      editorMode = null;
      if (!selectedDetail) mobileReading = false;
      renderShell();
      if (!selectedDetail) loadEntries();
    }, 'secondary-button');

    const saveBtn = btn(`${ui('保存')} (Ctrl+S)`, () => saveInlineEditor(), 'primary-button');
    rightBar.append(metaToggle, splitToggle, cancelBtn, saveBtn);
    bar.append(leftBar, rightBar);

    const markDirty = () => {
      if (!ed.dirty) { ed.dirty = true; dirtyDot.textContent = '未保存'; }
    };
    codeInput.oninput = () => { d.code = codeInput.value; markDirty(); schedulePreview(); };
    titleInput.oninput = () => { d.title = titleInput.value; markDirty(); schedulePreview(); };

    const metaDrawer = el('div', '', 'kb-studio-meta');
    metaDrawer.hidden = !ed.metaOpen;

    const metaRow1 = el('div', '', 'kb-studio-meta-grid');
    const kindSel = field(metaRow1, '类型', 'select');
    fillOptions(kindSel, Object.entries(KIND_META).map(([k, v]) => [k, `${v.label} · ${v.en}`]), d.kind);
    const projSel = field(metaRow1, '所属项目', 'select');
    fillOptions(projSel, [['', '未分组'], ...(overview?.projects || []).map(p => [p.id, p.name])], d.project_id);
    const statusSel = field(metaRow1, '推进状态', 'select');
    fillOptions(statusSel, Object.entries(STATUS_LABELS), d.status);
    const epSel = field(metaRow1, '确信 / 证据等级', 'select');
    fillOptions(epSel, [
      ['E0', 'E0 · 草稿/猜想'], ['E1', 'E1 · 推断'], ['E2', 'E2 · 模式'],
      ['E3', 'E3 · 推导/文献'], ['E4', 'E4 · 亲述/决策'], ['E5', 'E5 · 已核实/证毕'],
    ], d.epistemic_level);
    const enInput = field(metaRow1, '英文术语名 (English)', 'text', d.english_name);
    const tagsInput = field(metaRow1, '标签（逗号分隔）', 'text', d.tags);

    kindSel.onchange = () => { d.kind = kindSel.value; markDirty(); renderDomainMeta(); };
    projSel.onchange = () => { d.project_id = projSel.value; markDirty(); };
    statusSel.onchange = () => { d.status = statusSel.value; markDirty(); };
    epSel.onchange = () => { d.epistemic_level = epSel.value; markDirty(); };
    enInput.oninput = () => { d.english_name = enInput.value; markDirty(); };
    tagsInput.oninput = () => { d.tags = tagsInput.value; markDirty(); };

    const domainMetaHost = el('div', '', 'kb-studio-meta-grid');
    function renderDomainMeta() {
      domainMetaHost.replaceChildren();
      const grp = KIND_META[d.kind]?.group || 'academic';
      const m = d.metadata || (d.metadata = {});
      if (grp === 'literature') {
        const authors = field(domainMetaHost, '作者 (Authors)', 'text', m.authors || '');
        const year = field(domainMetaHost, '年份 (Year)', 'text', m.year || '');
        const venue = field(domainMetaHost, '期刊 / 会议 (Venue)', 'text', m.venue || '');
        const arxiv = field(domainMetaHost, 'arXiv ID', 'text', m.arxiv_id || '');
        const doi = field(domainMetaHost, 'DOI', 'text', m.doi || '');
        const cite = field(domainMetaHost, 'BibTeX Key', 'text', m.citation_key || '');
        authors.oninput = () => { m.authors = authors.value; markDirty(); };
        year.oninput = () => { m.year = year.value; markDirty(); };
        venue.oninput = () => { m.venue = venue.value; markDirty(); };
        arxiv.oninput = () => { m.arxiv_id = arxiv.value; markDirty(); };
        doi.oninput = () => { m.doi = doi.value; markDirty(); };
        cite.oninput = () => { m.citation_key = cite.value; markDirty(); };
      } else if (grp === 'work') {
        const ds = field(domainMetaHost, '决策状态', 'select');
        fillOptions(ds, [['', '无'], ['proposed', '提议中'], ['accepted', '已采纳'], ['superseded', '已取代']], m.decision_status || '');
        const owner = field(domainMetaHost, '负责人 / 协作方', 'text', m.owner || '');
        const mile = field(domainMetaHost, '里程碑 / 关联版本', 'text', m.milestone || '');
        ds.onchange = () => { m.decision_status = ds.value; markDirty(); };
        owner.oninput = () => { m.owner = owner.value; markDirty(); };
        mile.oninput = () => { m.milestone = mile.value; markDirty(); };
      } else {
        const theory = field(domainMetaHost, '公理背景', 'text', m.axiom_system || '');
        theory.oninput = () => { m.axiom_system = theory.value; markDirty(); };
        const notation = field(domainMetaHost, '符号约定 (Notation，支持 LaTeX)', 'text', m.notation || '');
        const assumptions = field(domainMetaHost, '前提条件 (Assumptions)', 'text', m.assumptions || '');
        notation.oninput = () => { m.notation = notation.value; markDirty(); };
        assumptions.oninput = () => { m.assumptions = assumptions.value; markDirty(); };
      }
    }
    renderDomainMeta();

    const metaRow2 = el('div', '', 'kb-studio-meta-split');
    const summaryInput = field(metaRow2, '核心陈述 / 摘要（Statement / Summary，支持 LaTeX）', 'textarea', d.summary);
    summaryInput.rows = 3;
    summaryInput.oninput = () => { d.summary = summaryInput.value; markDirty(); schedulePreview(); };

    const leanInput = field(metaRow2, 'Lean 4 形式化源码（可选，修改后将重标待验证）', 'textarea', d.lean_code);
    leanInput.rows = 3;
    leanInput.className = 'lean-code-editor kb-inline-lean-input';
    leanInput.spellcheck = false;
    leanInput.oninput = () => { d.lean_code = leanInput.value; markDirty(); };

    metaDrawer.append(metaRow1, domainMetaHost, metaRow2);
    if (!ed.isNew) {
      const noteInput = field(metaDrawer, '本次修订说明（记录于不可变历史）', 'text', d.change_note);
      noteInput.oninput = () => { d.change_note = noteInput.value; };
    }

    const snippetBar = el('div', '', 'kb-snippet-bar');
    const snippets = [
      ['$x$', '$', '$', '行内公式'],
      ['$$', '\n$$\n', '\n$$\n', '独立公式块'],
      ['定理', '\n:::theorem 名称\n', '\n:::\n', '定理环境'],
      ['定义', '\n:::definition 名称\n', '\n:::\n', '定义环境'],
      ['引理', '\n:::lemma 名称\n', '\n:::\n', '引理环境'],
      ['证明', '\n:::proof\n', '\n:::\n', '证明环境'],
      ['约定', '\n:::convention\n', '\n:::\n', '本卡约定'],
      ['说明', '\n:::explanation\n', '\n:::\n', '说明'],
      ['注意', '\n:::warning\n', '\n:::\n', '注意'],
      ['注记', '\n:::remark\n', '\n:::\n', '注记环境'],
      ['[[引用]]', '[[', ']]', '双向引用条目'],
      ['Lean块', '\n```lean\n', '\n```\n', 'Lean 代码块'],
      ['Python块', '\n```python\n', '\n```\n', 'Python 可执行代码块'],
      ['清单', '\n- [ ] ', '', '任务清单'],
    ];
    for (const [label, pre, post, tip] of snippets) {
      const b = el('button', label, 'kb-snip-btn');
      b.type = 'button';
      b.title = tip;
      b.onclick = () => {
        const s = bodyArea.selectionStart, e = bodyArea.selectionEnd;
        const sel = bodyArea.value.slice(s, e);
        bodyArea.value = bodyArea.value.slice(0, s) + pre + sel + post + bodyArea.value.slice(e);
        bodyArea.selectionStart = s + pre.length;
        bodyArea.selectionEnd = s + pre.length + sel.length;
        bodyArea.focus();
        d.body = bodyArea.value;
        markDirty();
        schedulePreview();
      };
      snippetBar.append(b);
    }

    const editorGrid = el('div', '', 'kb-studio-grid');
    editorGrid.dataset.split = String(ed.split);

    const writeCol = el('div', '', 'kb-studio-write');
    const bodyArea = document.createElement('textarea');
    bodyArea.className = 'kb-studio-textarea';
    bodyArea.placeholder = '在此撰写严格论述（支持 Markdown、$LaTeX$、$$公式块$$、:::theorem / :::proof 环境与 [[双向引用]]）…';
    bodyArea.value = d.body;

    const wikiStrip = el('div', '', 'kb-wiki-suggest');
    wikiStrip.hidden = true;

    function updateWikiSuggest() {
      const pos = bodyArea.selectionStart || 0;
      const before = bodyArea.value.slice(Math.max(0, pos - 40), pos);
      const m = before.match(/\[\[([^\[\]\n]{0,30})$/);
      if (!m) { wikiStrip.hidden = true; return; }
      const q = m[1].trim().toLowerCase();
      const pool = allEntriesIndex.length ? allEntriesIndex : entries;
      const hits = pool
        .filter(e => !q || (e.title || '').toLowerCase().includes(q) || (e.code || '').toLowerCase().includes(q))
        .slice(0, 6);
      if (!hits.length) { wikiStrip.hidden = true; return; }
      wikiStrip.replaceChildren(el('small', '引用条目：'));
      for (const hit of hits) {
        const choice = el('button', (hit.code ? hit.code + ' ' : '') + cleanPlainTitle(hit.title), 'kb-wiki-chip');
        choice.type = 'button';
        choice.onclick = () => {
          const start = pos - m[0].length;
          const ins = `[[${hit.code || hit.title}|${hit.title}]]`;
          bodyArea.value = bodyArea.value.slice(0, start) + ins + bodyArea.value.slice(pos);
          bodyArea.selectionStart = bodyArea.selectionEnd = start + ins.length;
          bodyArea.focus();
          d.body = bodyArea.value;
          wikiStrip.hidden = true;
          markDirty();
          schedulePreview();
        };
        wikiStrip.append(choice);
      }
      wikiStrip.hidden = false;
    }

    const previewCol = el('div', '', 'kb-studio-preview');
    let previewTimer = null;
    function paintPreview() {
      if (!ed.split) return;
      previewCol.replaceChildren();
      const previewPaper = el('div', '', 'kb-reading-paper kb-preview-paper');
      if (d.code.trim()) previewPaper.append(el('div', d.code.trim(), 'kb-article-code'));
      previewPaper.append(mathEl('h1', d.title || '未命名条目', 'kb-article-title'));
      if (d.summary.trim()) {
        const sumBox = el('div', '', 'kb-statement-box');
        R()?.renderInline(d.summary, sumBox, { resolveWikiLink });
        previewPaper.append(sumBox);
      }
      const prose = el('div', '', 'kb-prose');
      renderRichText(d.body, prose, { idPrefix: 'kb-prev' });
      previewPaper.append(prose);
      previewCol.append(previewPaper);
    }
    function schedulePreview() {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(paintPreview, 120);
    }

    bodyArea.oninput = () => {
      d.body = bodyArea.value;
      markDirty();
      updateWikiSuggest();
      schedulePreview();
    };
    bodyArea.onkeydown = ev => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
        ev.preventDefault();
        saveInlineEditor();
      } else if (ev.key === 'Escape' && !wikiStrip.hidden) {
        wikiStrip.hidden = true;
      }
    };

    writeCol.append(snippetBar, bodyArea, wikiStrip);
    editorGrid.append(writeCol, previewCol);
    wrap.append(bar, metaDrawer, editorGrid);
    pane.replaceChildren(wrap);
    paintPreview();
    if (ed.isNew && !d.title) titleInput.focus();
    else bodyArea.focus();

    async function saveInlineEditor() {
      if (ed.saving) return;
      if (!d.title.trim()) { notify('请先填写条目标题。'); titleInput.focus(); return; }
      ed.saving = true;
      saveBtn.disabled = true;
      try {
        const cleanMeta = {};
        for (const [k, v] of Object.entries(d.metadata || {})) {
          if (typeof v === 'string' ? v.trim() : v !== null && v !== undefined) {
            cleanMeta[k] = typeof v === 'string' ? v.trim() : v;
          }
        }
        const tagList = d.tags.split(/[,，]/).map(s => s.trim()).filter(Boolean);
        const res = await api('kb/entry-save', {
          request_id: crypto.randomUUID(),
          ...(ed.entry ? { id: ed.entry.id, revision: ed.entry.revision } : {}),
          project_id: d.project_id || null,
          kind: d.kind,
          code: d.code.trim(),
          title: d.title.trim(),
          english_name: d.english_name.trim(),
          summary: d.summary.trim(),
          body: d.body,
          status: d.status,
          epistemic_level: d.epistemic_level,
          tags: tagList,
          metadata: cleanMeta,
          lean_code: d.lean_code,
          ...(d.change_note.trim() ? { change_note: d.change_note.trim() } : {}),
        });
        selectedEntryId = res.entry.id;
        ed.closed = true;
        editorMode = null;
        mobileReading = true;
        notify(ui('条目已保存'), 'success');
        await loadAll();
      } catch (e) {
        notify(e.message);
        ed.saving = false;
        saveBtn.disabled = false;
      }
    }
  }

  // --- Entries Tab: Dual-Mode (Full-Width Catalog Index OR Focused Reading/Writing Studio) ---
  function renderEntriesTab(container) {
    if (!selectedDetail && !editorMode) {
      renderCatalogIndex(container);
      return;
    }
    wasShowingAcadHero = false;
    renderReadingStudio(container);
  }

  const libraryDisclosure = new Map();
  let libraryFiltersOpen = false;
  let libraryTreeOpen = false;
  let libraryProjectQuery = '';
  const lastReadKey = 'shiros-kb-last-read';

  function libraryTree(projects) {
    const ids = new Set(projects.map(p => p.id));
    const children = new Map();
    for (const project of projects) {
      const parent = ids.has(project.parent_id) ? project.parent_id : '';
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent).push(project);
    }
    return children;
  }

  function libraryProjectActions(project, trigger) {
    openMenu(trigger, [
      { label: ui('查看图谱'), action: () => {
        graphState = { ...graphDefaults, projectId: project.id, mode: 'dag' };
        graphDetail = null;
        switchTab('graph');
      } },
      { label: ui('新建子项目'), action: () => openProjectDialog(null, project.id) },
      { label: ui('编辑项目'), action: () => openProjectDialog(project) },
      '---',
      { label: ui('导出 .md'), action: async () => {
        const doc = await api('kb/export-markdown', { project_id: project.id });
        downloadText(doc.filename, doc.markdown);
      } },
      { label: ui('存到文件库'), action: async () => {
        const res = await api('kb/export-to-file', { project_id: project.id, request_id: crypto.randomUUID() });
        notify(`${ui('已保存到文件库')}：${res.filename}`, 'success');
      } },
    ]);
  }

  function libraryMoreButton(project) {
    const button = el('button', '···', 'kbl-more');
    button.type = 'button';
    button.setAttribute('aria-label', String(ui('更多操作')) + ' · ' + project.name);
    button.setAttribute('aria-haspopup', 'menu');
    button.onclick = ev => {
      ev.stopPropagation();
      libraryProjectActions(project, button);
    };
    return button;
  }

  function renderLibraryBranches(target, children, directory, matches = null) {
    const tab = directory ? 'projects:' : 'cards:';
    const visited = new Set();
    const activePath = new Set();
    if (!directory && filters.project_id) {
      const byId = new Map((overview?.projects || []).map(p => [p.id, p]));
      let p = byId.get(filters.project_id);
      while (p?.parent_id && !activePath.has(p.parent_id)) {
        activePath.add(p.parent_id);
        p = byId.get(p.parent_id);
      }
    }
    function branch(project, depth, host) {
      if (visited.has(project.id) || (matches && !matches.has(project.id))) return;
      visited.add(project.id);
      const descendants = (children.get(project.id) || []).filter(p => !matches || matches.has(p.id));
      const wrap = el('div', '', 'kbl-branch');
      const row = el('div', '', 'kbl-branch-row');
      row.style.setProperty('--kbl-depth', String(depth));
      const primary = btn(project.name, () => {
        if (directory) return openMonograph(project.id);
        libraryTreeOpen = false;
        return openProjectEntries(project.id);
      }, 'kbl-project-name');
      primary.title = project.name;
      if (!directory && filters.project_id === project.id) {
        primary.setAttribute('aria-current', 'page');
        row.classList.add('is-current');
      }
      const nest = el('div', '', 'kbl-nested');
      if (descendants.length) {
        const key = tab + project.id;
        const open = matches !== null || (libraryDisclosure.get(key) ?? (depth === 0 || activePath.has(project.id)));
        const toggle = el('button', '', 'kbl-disclose');
        toggle.type = 'button';
        toggle.setAttribute('aria-label', String(ui('展开或收起子项目')) + ' · ' + project.name);
        toggle.setAttribute('aria-expanded', String(open));
        toggle.onclick = () => {
          const expand = nest.hidden;
          nest.hidden = !expand;
          libraryDisclosure.set(key, expand);
          toggle.setAttribute('aria-expanded', String(expand));
        };
        nest.hidden = !open;
        row.append(toggle);
      } else {
        row.append(el('span', '', 'kbl-leaf'));
      }
      row.append(primary, el('span', String(projectStats(project).entries), 'kbl-project-count'));
      if (directory) {
        const actions = el('div', '', 'kbl-proj-actions');
        actions.append(btn(ui('条目列表'), () => openProjectEntries(project.id), 'kbl-text'), libraryMoreButton(project));
        row.append(actions);
      }
      wrap.append(row);
      if (descendants.length) {
        for (const child of descendants) branch(child, depth + 1, nest);
        wrap.append(nest);
      }
      host.append(wrap);
    }
    for (const project of children.get('') || []) branch(project, 0, target);
  }

  function openLibraryNotes(onChange, returnFocus = null) {
    const quotes = window.ShirosKBQuotes || [];
    if (!quotes.length) return;
    const { d, body, footer } = dialog(ui('数学札记'));
    d.classList.add('kbl-notes');
    d.querySelector('h2').id = 'kbl-notes-title';
    d.setAttribute('aria-labelledby', 'kbl-notes-title');
    I.attribute(d.querySelector('.kb-dialog-header button'), 'aria-label', ui('关闭'));
    d.onkeydown = event => {
      event.stopPropagation();
      if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); d.close(); }
    };
    const text = el('blockquote', '', '');
    const source = el('figcaption', '', '');
    const draw = () => {
      if (kbQuoteIndex < 0 || kbQuoteIndex >= quotes.length) rotateKBQuote();
      const item = quotes[kbQuoteIndex];
      if (!item) return;
      const english = I.language === 'en';
      const excerpt = english ? item.en : item.zh;
      const citation = [english ? item.authorEn : item.authorZh, english ? item.sourceEn : item.sourceZh].filter(Boolean).join(' · ');
      const displayMath = (node, content) => {
        node.replaceChildren();
        if (R()?.renderMathText) R().renderMathText(content, node);
        else node.textContent = content;
      };
      displayMath(text, excerpt);
      displayMath(source, citation);
      if (typeof onChange === 'function') onChange();
    };
    const figure = el('figure', '', '');
    figure.setAttribute('aria-live', 'polite');
    figure.append(text, source);
    body.append(figure);
    footer.append(
      btn('‹ ' + ui('上一条札记'), () => { previousKBQuote(); draw(); }, 'secondary-button'),
      btn(ui('换一条'), () => { rotateKBQuote(); draw(); }, 'secondary-button kbl-next-note'),
    );
    const leave = () => d.close();
    document.addEventListener('shiros-kb-close', leave, { once: true });
    d.addEventListener('close', () => {
      document.removeEventListener('shiros-kb-close', leave);
      if (!root.classList.contains('hidden')) {
        const target = returnFocus?.isConnected ? returnFocus : root.querySelector('.kbl-epigraph-focus');
        target?.focus({ preventScroll: true });
      }
    }, { once: true });
    draw();
    d.showModal();
  }

  function askLibrary(initialQuestion) {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const { d, form, body, footer } = dialog(ui('问知识库'), true);
    d.classList.add('kbl-ask');
    d.setAttribute('aria-labelledby', 'kbl-ask-title');
    d.querySelector('h2').id = 'kbl-ask-title';
    const closeBtn = d.querySelector('.kb-dialog-header button');
    if (closeBtn) {
      closeBtn.classList.add('kbl-ask-close');
      I.attribute(closeBtn, 'aria-label', ui('关闭'));
    }
    d.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); d.close(); }
    });
    footer.remove();

    // Two-tier Editorial Query Composer (Zero native <select>)
    const composer = el('div', '', 'kbl-ask-composer');
    const inputShell = el('div', '', 'kbl-ask-input-shell');
    const searchIcon = svgEl('svg', {
      viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      'aria-hidden': 'true', class: 'kbl-ask-search-icon',
    });
    searchIcon.append(svgEl('circle', { cx: '11', cy: '11', r: '7' }), svgEl('path', { d: 'm20 20-3.8-3.8' }));
    const question = el('input');
    question.type = 'search';
    question.required = true;
    question.value = initialQuestion;
    I.attribute(question, 'aria-label', ui('你的问题'));
    I.attribute(question, 'placeholder', ui('你的问题'));
    const submit = el('button', ui('检索段落'), 'primary-button kbl-ask-submit');
    submit.type = 'submit';
    inputShell.append(searchIcon, question, submit);

    // Guard Chromium / WebKit IME candidate-confirm Enter (isComposing, keyCode=229, same-turn compositionend)
    let composing = false;
    let imeEndedThisTurn = false;
    let imeEnterPending = false;
    let imeConfirmConsumed = false;
    question.addEventListener('compositionstart', () => {
      composing = true;
      imeEndedThisTurn = false;
      imeEnterPending = false;
      imeConfirmConsumed = false;
    });
    question.addEventListener('compositionend', () => {
      composing = false;
      if (!imeConfirmConsumed) {
        imeEndedThisTurn = true;
        setTimeout(() => { imeEndedThisTurn = false; }, 0);
      }
    });
    question.addEventListener('keydown', event => {
      const isImeKey = composing || event.isComposing || event.keyCode === 229 || imeEndedThisTurn;
      if (event.key === 'Enter' || event.keyCode === 229) {
        if (isImeKey) {
          imeEnterPending = true;
          imeConfirmConsumed = true;
          imeEndedThisTurn = false;
          return;
        }
        imeEnterPending = false;
      }
    });
    submit.addEventListener('pointerdown', () => {
      composing = false;
      imeEnterPending = false;
      imeEndedThisTurn = false;
    });

    const modeRow = el('div', '', 'kbl-ask-mode-row');
    const modeGroup = el('div', '', 'kbl-ask-tiers');
    modeGroup.setAttribute('role', 'radiogroup');
    I.attribute(modeGroup, 'aria-label', ui('搜索强度'));
    const modeHint = el('span', '', 'kbl-ask-mode-hint');
    const tierLabels = { keyword:'关键词',research:'研究',auto:'自动',light: '轻度搜索', medium: '中度搜索', deep: '深入搜索' };
    const tierSpecs = [
      { value: 'light', short: '轻度', desc: '语义与关键词' },
      { value: 'medium', short: '中度', desc: '段落精排' },
      { value: 'deep', short: '深入', desc: '扩展问题并精排' },
      { value: 'research', short: '研究', desc: '分解问题并追查关联资料' },
      { value: 'auto', short: '自动', desc: '按查询复杂度选择策略' },
      { value: 'keyword', short: '关键词', desc: '原文匹配' },
    ];
    let currentMode = 'deep';
    const tierButtons = [];
    function setMode(next, focusBtn = false) {
      currentMode = next;
      const spec = tierSpecs.find(s => s.value === next) || tierSpecs[2];
      I.text(modeHint, ui(spec.desc));
      for (const b of tierButtons) {
        const active = b.dataset.mode === next;
        b.setAttribute('aria-checked', String(active));
        b.tabIndex = active ? 0 : -1;
        if (active && focusBtn) b.focus();
      }
    }
    tierSpecs.forEach((spec, idx) => {
      const b = el('button', ui(spec.short), 'kbl-ask-tier');
      b.type = 'button';
      b.role = 'radio';
      b.dataset.mode = spec.value;
      b.onclick = () => setMode(spec.value, false);
      b.onkeydown = ev => {
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') {
          ev.preventDefault();
          setMode(tierSpecs[(idx + 1) % tierSpecs.length].value, true);
        } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') {
          ev.preventDefault();
          setMode(tierSpecs[(idx - 1 + tierSpecs.length) % tierSpecs.length].value, true);
        }
      };
      tierButtons.push(b);
      modeGroup.append(b);
    });
    setMode('deep', false);
    modeRow.append(modeGroup, modeHint);
    composer.append(inputShell, modeRow);
    body.before(composer);

    const emptyGuide = el('div', '', 'kbl-ask-empty');
    emptyGuide.append(el('p', ui('输入数学概念、定理陈述或疑问，在知识池检索相关原文段落。')));
    const status = el('p', '', 'kbl-ask-status');
    status.setAttribute('role', 'status');
    const summary = el('div', '', 'kbl-ask-summary');
    summary.append(status);
    const results = el('div', '', 'kbl-passages');
    body.append(emptyGuide, summary, results);
    let controller;
    let activeQuery = '';
    let lastResponse;
    let navigatedOut = false;
    d.addEventListener('close', () => {
      controller?.abort();
      if (!navigatedOut && opener?.isConnected && !root.classList.contains('hidden')) {
        opener.focus({ preventScroll: true });
      }
    }, { once: true });

    function renderPassageText(target, passage) {
      target.replaceChildren();
      if (!R()?.renderMarkdown) { target.textContent = passage.text; return; }
      R().renderMarkdown(passage.text, target, {
        excerpt: true,
        idPrefix: `excerpt-${passage.id}-${passage.start}`,
        resolveWikiLink,
        async onWikiLinkClick(key, resolved) {
          navigatedOut = true;
          d.close();
          await onWikiLinkClick(key, resolved);
          if (document.activeElement === document.body) {
            (root.querySelector('.kb-article-title') || root.querySelector('.kb-paper-scroll'))?.focus({ preventScroll: true });
          }
        },
      });
    }

    function showHit(hit, signal) {
      const article = el('article', '', 'kbl-passage');
      const head = el('div', '', 'kbl-passage-head');
      const title = el('h3');
      title.append(mathEl('span', hit.title));
      const excerpt = el('div', '', 'kbl-passage-text');
      const location = el('small', '', 'kbl-passage-location');
      head.append(title, location);
      let match = hit;
      if (Number.isInteger(hit.hit_start) && Number.isInteger(hit.hit_end)) {
        const start = Math.max(hit.start, hit.hit_start);
        const end = Math.min(hit.end, hit.hit_end);
        if (start < end && (start !== hit.start || end !== hit.end)) {
          // Server offsets count Unicode characters, including supplementary math symbols.
          const chars = Array.from(hit.text);
          let from = start - hit.start, to = end - hit.start;
          // A chunk boundary can divide a LaTeX command. When nearby sentence
          // boundaries are available in the returned window, include the full sentence.
          const boundary = /[。！？；\n]/;
          for (let i = from - 1; i >= Math.max(0, from - 120); i--) {
            if (boundary.test(chars[i])) { from = i + 1; break; }
          }
          if (!boundary.test(chars[to - 1])) {
            for (let i = to; i < Math.min(chars.length, to + 120); i++) {
              if (boundary.test(chars[i])) { to = i + 1; break; }
            }
          }
          match = { ...hit, start: hit.start + from, end: hit.start + to, text: chars.slice(from, to).join('') };
        }
      }
      function showRange(passage) {
        const range = ui('正文第 {0}–{1} 字', passage.start + 1, passage.end);
        I.text(location, passage.section ? I.join([passage.section, range]) : range);
        renderPassageText(excerpt, passage);
      }
      const actions = el('div', '', 'kbl-passage-actions');
      const open = btn(ui('打开卡片') + ' →', () => {
        navigatedOut = true;
        d.close();
        return openEntry(hit.id, { focusPaper: true });
      }, 'kb-text-btn kbl-passage-open');
      let rangeWindow = null;
      const context = btn(ui('查看前后文'), () => {
        if (!rangeWindow) return loadWindow(hit.citation);
        setWindow(null);
      }, 'kb-text-btn');
      const previous = btn(ui('上一段原文'), () => loadWindow(rangeWindow.previous_citation, true), 'kb-text-btn');
      const next = btn(ui('下一段原文'), () => loadWindow(rangeWindow.next_citation, true), 'kb-text-btn');
      function setWindow(passage) {
        rangeWindow = passage;
        showRange(passage || match);
        I.text(context, passage ? ui('收起前后文') : ui('查看前后文'));
        context.setAttribute('aria-expanded', String(Boolean(passage)));
        previous.hidden = !passage?.previous_citation;
        next.hidden = !passage?.next_citation;
      }
      async function loadWindow(citation, move = false) {
        if (!citation || signal.aborted) return;
        for (const action of [context, previous, next]) action.disabled = true;
        try {
          const data = await api('kb/passages/read', { citation }, signal);
          if (signal.aborted) return;
          if (!data.result) {
            I.text(status, ui('这段原文已更新，请重新检索。'));
            return;
          }
          setWindow(data.result);
          if (move) {
            article.scrollIntoView({ block: 'start' });
            title.focus({ preventScroll: true });
          }
        } catch {
          if (!signal.aborted) I.text(status, ui('无法读取前后文，请重试。'));
        } finally {
          for (const action of [context, previous, next]) action.disabled = false;
        }
      }
      title.tabIndex = -1;
      setWindow(null);
      context.hidden = match.start === 0 && match.end === hit.document_chars;
      actions.append(context, previous, next, open);
      article.append(head, excerpt, actions);
      results.append(article);
    }

    question.oninput = () => {
      if (!activeQuery || question.value.trim() === activeQuery) return;
      controller?.abort();
      activeQuery = '';
      lastResponse = null;
      results.replaceChildren();
      results.setAttribute('aria-busy', 'false');
      I.text(status, '');
      emptyGuide.hidden = false;
    };
    async function runSearch(query, mode) {
      controller?.abort();
      if (activeQuery !== query) lastResponse = null;
      activeQuery = query;
      if (!query) { question.focus(); return; }
      emptyGuide.hidden = true;
      if (Array.from(query).length > 4000) {
        results.replaceChildren();
        results.setAttribute('aria-busy', 'false');
        I.text(status, ui('问题最多可输入 4,000 个字符。'));
        question.focus();
        return;
      }
      controller = new AbortController();
      const { signal } = controller;
      results.replaceChildren();
      results.setAttribute('aria-busy', 'true');
      body.scrollTop = 0;
      I.text(status, mode === 'deep' ? ui('正在深入检索…') : ui('正在检索段落…'));
      function renderResponse(data, previous = false) {
        const count = data.results.length ? ui('相关段落 · {0}', data.results.length) : ui('未找到相关段落');
        const expansion = data.query_expansion;
        const actual = data.mode === 'hybrid' ? 'light'
          : data.mode === 'deep' && expansion?.status !== 'applied' ? 'medium' : data.mode;
        const qualifiers = [count];
        if (previous) qualifiers.unshift(ui('检索失败，显示上次的结果。'));
        if (tierLabels[actual]) qualifiers.push(ui(tierLabels[actual]));
        if (expansion?.status === 'unavailable') {
          const reasons = {busy: 'Gemma 正忙', timeout: 'Gemma 请求超时',
            model_unavailable: 'Gemma 模型不可用', invalid_response: 'Gemma 响应格式异常',
            unavailable: 'Gemma 服务不可用'};
          qualifiers.push(ui(reasons[expansion.reason] || 'Gemma 未参与本次检索'));
        }
        if (expansion?.status === 'applied' && expansion.query) {
          const details = el('details', '', 'kbl-query-expansion');
          details.append(el('summary', ui('查看 Gemma 检索式')), el('p', expansion.query));
          results.append(details);
        }
        if (data.evidence?.status === 'insufficient') qualifiers.push(ui('资料不足，以下仅为候选'));
        if (data.trace?.warnings?.length || data.warning) qualifiers.push(ui('已降级'));
        if (data.trace) {
          const detail = el('details', '', 'kbl-query-expansion');
          detail.append(el('summary', ui('检索详情')), el('pre', JSON.stringify({...data.trace, warning:data.warning, evidence:data.evidence},null,2)));
          results.append(detail);
        }
        if (data.mode === 'keyword') qualifiers.push(ui('关键词匹配'));
        if (data.index?.knowledge?.pending) qualifiers.push(ui('部分卡片正在建立索引'));
        I.text(status, I.join(qualifiers));
        for (const hit of data.results) showHit(hit, signal);
      }
      try {
        const data = await api('kb/passages/search', { query, mode }, signal);
        if (signal.aborted) return;
        renderResponse(data);
        lastResponse = data;
      } catch {
        if (signal.aborted) return;
        results.replaceChildren();
        if (lastResponse) renderResponse(lastResponse, true);
        else I.text(status, ui('检索失败，请重试。'));
      } finally {
        if (!signal.aborted) results.setAttribute('aria-busy', 'false');
      }
    }
    form.onsubmit = event => {
      event.preventDefault();
      if (composing || imeEnterPending || imeEndedThisTurn) {
        imeEnterPending = false;
        imeEndedThisTurn = false;
        imeConfirmConsumed = true;
        return;
      }
      runSearch(question.value.trim(), currentMode);
    };
    d.showModal();
    question.focus();
    if (initialQuestion.trim()) form.requestSubmit();
  }

  // A small family of ruled curves. Each project keeps its print when filtered.
  const printPlates = new Map();
  function catalogPrint(plate = 0) {
    if (printPlates.has(plate)) return printPlates.get(plate).cloneNode(true);
    const svg = svgEl('svg', {
      class: 'kbl-print', 'aria-hidden': 'true', focusable: 'false',
      viewBox: plate ? '-210 -175 320 264' : '-160 -132 320 264',
      fill: 'none', stroke: 'currentColor', 'stroke-width': '.8',
    });
    const layer = (tag, attrs) => svg.append(svgEl(tag, attrs));
    const count = plate ? 22 : 46;
    const curve = plate % 3;
    const rings = [];
    for (let i = 0; i < count; i++) {
      const angle = 360 * i / count;
      const radians = angle * Math.PI / 180;
      const radius = 72 + (curve ? 16 * Math.sin(radians * (curve + 1)) : 0);
      const x = radius * Math.cos(radians), y = radius * Math.sin(radians);
      const dx = 54 * Math.cos(1.5 * radians), dy = 54 * Math.sin(1.5 * radians);
      const arc = `A54 ${curve === 1 ? 37 : 67} ${(1.5 * angle).toFixed(2)} 0 1 `;
      const start = `${(x + dx).toFixed(2)} ${(y + dy).toFixed(2)}`;
      rings.push(`M${start}${arc}${(x - dx).toFixed(2)} ${(y - dy).toFixed(2)}${arc}${start}Z`);
    }
    layer('path', { d: rings.join(''), transform: 'rotate(-26) scale(1 .76)' });
    if (!plate) {
      layer('circle', { r: 119, 'stroke-dasharray': '1 4', opacity: '.8' });
      layer('path', { d: 'M-154 75L154-75M-59-122L59 122M-8 0H8M0-8V8', opacity: '.68' });
      for (const [cx, cy] of [[-114, 56], [118, -58], [50, 103]]) {
        layer('circle', { cx, cy, r: 2.3, fill: 'currentColor' });
      }
    }
    printPlates.set(plate, svg);
    return svg.cloneNode(true);
  }

  function renderCatalogIndex(container) {
    const scroll = el('div', '', 'kb-catalog-scroll kbl-library');
    const projects = overview?.projects || [];
    const active = projects.find(p => p.id === filters.project_id) || null;
    const main = el('section', '', 'kbl-main');

    // The frontispiece belongs to the catalog, including its filtered project views.
    const epigraph = el('section', '', 'kbl-epigraph');
    epigraph.setAttribute('aria-label', String(ui('数学札记')));
    const epigraphBadge = el('span', '', 'kbl-epigraph-badge');
    const epigraphQuote = el('blockquote', '', '');
    const epigraphCite = el('figcaption', '', '');
    const epigraphFigure = el('figure', '', '');
    epigraphFigure.setAttribute('aria-live', 'polite');
    epigraphFigure.append(epigraphQuote, epigraphCite);
    const epigraphTop = el('div', '', 'kbl-epigraph-top');
    const epigraphBtns = el('div', '', 'kbl-epigraph-actions');
    const renderMathLine = (node, content) => {
      node.replaceChildren();
      if (R()?.renderMathText) R().renderMathText(content, node);
      else node.textContent = content;
    };
    const heroFoot = el('div', '', 'kbl-hero-foot');
    const heroStats = el('div', '', 'kbl-hero-stats');
    const resume = el('div', '', 'kbl-resume');
    heroFoot.append(heroStats, resume);

    function drawStats() {
      const total = overview?.total_entries ?? catalogTotal ?? 0;
      const vols = (overview?.projects || []).length;
      heroStats.replaceChildren();
      if (total || vols) {
        I.text(heroStats, I.message('{0} 张卡片 · {1} 个项目', total, vols));
      }
    }

    function drawResume() {
      resume.replaceChildren();
      resume.hidden = true;
      if (filters.project_id || filters.query.trim() || filters.group || filters.tag || filters.axiom_system || filters.lean_status) return;
      let id;
      try { id = sessionStorage.getItem(lastReadKey); } catch { return; }
      const item = id && (allEntriesIndex.find(entry => entry.id === id) || overview?.shortcuts?.find(entry => entry.id === id));
      if (!item) return;
      const link = btn(cleanPlainTitle(item.title), () => openEntry(id), 'kbl-resume-link');
      link.title = cleanPlainTitle(item.title);
      const dismiss = btn('×', () => {
        try { sessionStorage.removeItem(lastReadKey); } catch { /* storage unavailable */ }
        resume.hidden = true;
        input.focus({ preventScroll: true });
      }, 'kbl-more');
      I.attribute(dismiss, 'aria-label', ui('清除继续阅读'));
      I.attribute(dismiss, 'title', ui('清除继续阅读'));
      resume.append(el('span', ui('继续阅读') + ' ·'), link, dismiss);
      resume.hidden = false;
    }

    function drawEpigraph() {
      const quotes = window.ShirosKBQuotes || [];
      const show = Boolean(quotes.length);
      epigraph.hidden = !show;
      if (!show) return;
      if (!wasShowingAcadHero) {
        rotateKBQuote();
        wasShowingAcadHero = true;
      }
      const item = quotes[kbQuoteIndex];
      if (!item) return;
      const english = I.language === 'en';
      const excerpt = english ? item.en : item.zh;
      const author = english ? item.authorEn : item.authorZh;
      const source = english ? item.sourceEn : item.sourceZh;
      if (item.kind === 'fact') {
        const prefix = String(ui('数学札记'));
        renderMathLine(epigraphBadge, source ? `${prefix} · ${source}` : prefix);
        renderMathLine(epigraphCite, author || '');
      } else {
        I.text(epigraphBadge, ui('数学札记 · 名言'));
        renderMathLine(epigraphCite, [author, source].filter(Boolean).join(' · '));
      }
      renderMathLine(epigraphQuote, excerpt);
    }

    const prevQuoteBtn = btn('‹', () => { previousKBQuote(); drawEpigraph(); }, 'kbl-epigraph-btn');
    I.attribute(prevQuoteBtn, 'aria-label', ui('上一条札记'));
    I.attribute(prevQuoteBtn, 'title', ui('上一条札记'));
    const nextQuoteBtn = btn(ui('换一条'), () => { rotateKBQuote(); drawEpigraph(); }, 'kbl-epigraph-btn');
    const focusQuoteBtn = btn(ui('聚焦阅读'), () => openLibraryNotes(drawEpigraph, focusQuoteBtn), 'kbl-epigraph-btn kbl-epigraph-focus');
    focusQuoteBtn.setAttribute('aria-haspopup', 'dialog');
    epigraphBtns.append(prevQuoteBtn, nextQuoteBtn, focusQuoteBtn);
    epigraphTop.append(epigraphBadge, epigraphBtns);
    epigraph.append(catalogPrint(), epigraphTop, epigraphFigure, heroFoot);
    drawStats();
    drawEpigraph();

    // 1B. Active Scope Header (when scoped to a specific project/volume, full ancestor breadcrumbs)
    const scopeBanner = el('header', '', 'kbl-scope-banner');
    scopeBanner.hidden = !active;
    if (active) {
      const byId = new Map(projects.map(p => [p.id, p]));
      const ancestors = [];
      const seenAnc = new Set([active.id]);
      let anc = byId.get(active.parent_id);
      while (anc && !seenAnc.has(anc.id)) {
        seenAnc.add(anc.id);
        ancestors.unshift(anc);
        anc = byId.get(anc.parent_id);
      }
      const copy = el('div', '', 'kbl-scope-banner-copy');
      const eye = el('div', '', 'kbl-scope-eyebrow');
      eye.append(btn('← ' + ui('返回全部条目'), () => openProjectEntries(null), 'kbl-scope-back'));
      for (const a of ancestors) {
        eye.append(el('span', '/'), btn(a.name, () => openProjectEntries(a.id), 'kbl-scope-back'));
      }
      eye.append(el('span', '·'), el('span', I.message('{0} 条目', projectStats(active).entries)));
      copy.append(eye, el('h1', active.name));
      const actions = el('div', '', 'kbl-project-buttons');
      actions.append(btn(ui('项目连读'), () => {
        listRequest?.abort();
        clearTimeout(searchTimer);
        activeTab = 'projects';
        return openMonograph(active.id);
      }, 'secondary-button'), libraryMoreButton(active));
      scopeBanner.append(copy, actions);
    }

    // 2. Clean Search & Filter Bar
    const search = el('label', '', 'kbl-search');
    const input = document.createElement('input');
    input.type = 'search';
    input.id = 'kb-search-input';
    input.value = filters.query;
    I.attribute(input, 'placeholder', ui('搜索标题、编号或正文'));
    I.attribute(input, 'aria-label', ui('搜索标题、编号或正文'));
    let sortPicker = null;
    const runSearch = () => {
      filters.query = input.value;
      updateSortOptions();
      drawEpigraph();
      drawResume();
      listRequest?.abort();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => loadEntries({ listOnly: true }).catch(e => notify(e.message)), 160);
    };
    input.oninput = ev => { if (!ev.isComposing) runSearch(); };
    input.oncompositionstart = () => { clearTimeout(searchTimer); listRequest?.abort(); };
    input.oncompositionend = runSearch;
    search.append(input, el('kbd', '/'));

    const toolbar = el('div', '', 'kb-catalog-toolbar kbl-search-tools');
    const selectedCount = [filters.group, filters.tag, filters.axiom_system, filters.lean_status].filter(Boolean).length;
    const filterBtn = el('button', selectedCount ? `${ui('筛选')} · ${selectedCount}` : ui('筛选'), 'secondary-button kbl-filter-button');
    filterBtn.type = 'button';
    filterBtn.setAttribute('aria-expanded', String(libraryFiltersOpen));
    if (selectedCount) filterBtn.classList.add('is-active');
    const controls = el('div', '', 'kbl-controls');
    controls.id = 'kb-catalog-filters';
    filterBtn.setAttribute('aria-controls', controls.id);
    controls.hidden = !libraryFiltersOpen;
    filterBtn.onclick = () => {
      libraryFiltersOpen = !libraryFiltersOpen;
      controls.hidden = !libraryFiltersOpen;
      filterBtn.setAttribute('aria-expanded', String(libraryFiltersOpen));
      if (libraryFiltersOpen) {
        const delta = controls.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom;
        if (delta < 0) scroll.scrollTop += delta - 8;
        window.ShirosWorkspaceMotion?.reveal(controls);
      }
    };
    const filterPickers = new Map();
    function filter(label, key, choices) {
      const select = field(controls, label, 'select');
      select.setAttribute('aria-label', String(label));
      fillOptions(select, choices, filters[key]);
      select.dataset.filter = key;
      select.onchange = () => {
        filters[key] = select.value;
        loadEntries();
      };
      const picker = enhanceSelect(select, {
        minWidth: 160,
        triggerClass: 'kb-picker-trigger kb-picker-full',
      });
      if (picker) filterPickers.set(key, picker);
    }
    filter(ui('类型'), 'group', [
      ['', ui('全部')], ['formal', ui('数学')], ['literature', ui('文献类')], ['work', ui('工作')], ['catalog', ui('目录')],
      ...Object.entries(KIND_META).map(([key, meta]) => [`kind:${key}`, I.language === 'en' ? meta.en : meta.label]),
    ]);
    const theories = [...(overview?.axiom_systems || [])];
    if (filters.axiom_system && !theories.includes(filters.axiom_system)) theories.push(filters.axiom_system);
    filter(ui('公理背景'), 'axiom_system', [['', ui('全部')], ...theories.map(t => [t, t])]);
    const tags = new Set((overview?.tags || []).map(t => t.name));
    if (filters.tag) tags.add(filters.tag);
    filter(ui('标签'), 'tag', [['', ui('全部')], ...[...tags].map(t => [t, t])]);
    filter('Lean', 'lean_status', [['', ui('全部')], ...Object.entries(LEAN_LABELS).map(([key, label]) => [key, ui(label)])]);
    if (selectedCount) controls.append(btn(ui('清除筛选'), () => {
      filters = { ...filters, group: '', tag: '', axiom_system: '', lean_status: '' };
      return loadEntries();
    }, 'kbl-text'));
    const ask = btn(ui('问知识库'), () => askLibrary(input.value));
    ask.setAttribute('aria-haspopup', 'dialog');
    toolbar.append(search, ask, filterBtn);

    // 3. Whisper-Quiet Horizontal Discipline & Arbitrary-Depth Cascading Sub-Volume Ribbon
    const shelf = el('nav', '', 'kbl-shelf');
    shelf.setAttribute('aria-label', String(ui('项目目录')));
    const domainStrip = el('div', '', 'kbl-domain-strip');
    const subContainer = el('div', '', 'kbl-sub-levels');
    const disclosure = el('button', '', 'kbl-shelf-toggle');
    disclosure.type = 'button';
    disclosure.setAttribute('aria-expanded', 'false');
    domainStrip.id = 'kb-project-roots';
    subContainer.id = 'kb-project-branches';
    disclosure.setAttribute('aria-controls', domainStrip.id + ' ' + subContainer.id);
    disclosure.onclick = () => {
      const open = disclosure.getAttribute('aria-expanded') !== 'true';
      disclosure.setAttribute('aria-expanded', String(open));
      if (open) {
        window.ShirosWorkspaceMotion?.reveal(domainStrip);
        window.ShirosWorkspaceMotion?.reveal(subContainer);
      }
    };
    shelf.append(disclosure, domainStrip, subContainer);
    function drawShelf() {
      const listProjects = overview?.projects || [];
      const treeMap = libraryTree(listProjects);
      const byId = new Map(listProjects.map(p => [p.id, p]));
      const roots = treeMap.get('') || [];
      domainStrip.replaceChildren();
      subContainer.replaceChildren();
      shelf.hidden = !roots.length;
      if (!roots.length) return;
      disclosure.replaceChildren(el('span', ui('项目目录')),
        el('strong', byId.get(filters.project_id)?.name || ui('全部条目')));

      // Full ancestor chain from root -> ... -> active (supports arbitrary depth)
      const chain = [];
      if (filters.project_id && byId.has(filters.project_id)) {
        const seen = new Set();
        let cur = byId.get(filters.project_id);
        while (cur && !seen.has(cur.id)) {
          seen.add(cur.id);
          chain.unshift(cur.id);
          cur = cur.parent_id ? byId.get(cur.parent_id) : null;
        }
      }
      const chainSet = new Set(chain);
      const activeRootId = chain[0] || '';

      const allPill = el('button', '', 'kbl-domain-pill' + (!filters.project_id ? ' is-current' : ''));
      allPill.type = 'button';
      if (!filters.project_id) allPill.setAttribute('aria-current', 'page');
      allPill.append(el('span', ui('全部条目')));
      if (overview?.total_entries != null) allPill.append(el('small', String(overview.total_entries)));
      allPill.onclick = () => openProjectEntries(null);
      domainStrip.append(allPill);

      for (const rootProj of roots) {
        const isCurrent = filters.project_id === rootProj.id || activeRootId === rootProj.id;
        const pill = el('button', '', 'kbl-domain-pill' + (isCurrent ? ' is-current' : ''));
        pill.type = 'button';
        if (filters.project_id === rootProj.id) pill.setAttribute('aria-current', 'page');
        pill.append(el('span', rootProj.name), el('small', String(projectStats(rootProj).entries)));
        pill.onclick = () => openProjectEntries(rootProj.id);
        domainStrip.append(pill);
      }

      // Render cascading sub-volume rows for every parent along the active chain
      // (When on Desk root, show level-1 volumes of the primary domain so all top lectures stay 1 click away)
      const parentChain = chain.length
        ? chain
        : (roots.find(r => (treeMap.get(r.id) || []).length) ? [roots.find(r => (treeMap.get(r.id) || []).length).id] : []);

      let levelIdx = 0;
      for (const parentId of parentChain) {
        const kids = treeMap.get(parentId) || [];
        if (!kids.length) continue;
        const row = el('div', '', 'kbl-sub-strip');
        row.style.setProperty('--kbl-level', String(levelIdx));
        for (const sub of kids) {
          const isCurrent = filters.project_id === sub.id;
          const isAncestor = !isCurrent && chainSet.has(sub.id);
          const hasKids = (treeMap.get(sub.id) || []).length > 0;
          const chip = el('button', '', 'kbl-sub-chip' + (isCurrent ? ' is-current' : isAncestor ? ' is-ancestor' : ''));
          chip.type = 'button';
          if (isCurrent) chip.setAttribute('aria-current', 'page');
          chip.append(el('span', sub.name), el('small', String(projectStats(sub).entries)));
          if (hasKids) {
            chip.append(el('span', isCurrent || isAncestor ? '▾' : '▸', 'kbl-sub-chip-caret'));
          }
          chip.onclick = () => openProjectEntries(sub.id);
          row.append(chip);
        }
        subContainer.append(row);
        levelIdx += 1;
      }
      subContainer.hidden = !subContainer.childElementCount;
    }
    drawShelf();

    // 4. Inline Global Conventions Ledger
    const pins = el('section', '', 'kb-global-conventions kbl-pins');
    const pinLinks = el('div', '', 'kbl-pin-links');
    pins.append(el('h2', ui('全局约定') + '：'), pinLinks);
    function drawPins() {
      const conventions = (overview?.shortcuts || []).filter(entry => entry.kind === 'convention');
      pinLinks.replaceChildren(...conventions.map(entry =>
        btn(cleanPlainTitle(entry.title), () => openEntry(entry.id), 'kbl-pin')));
      pins.hidden = !conventions.length;
    }
    drawPins();
    drawResume();

    // 5. Swiss Table-of-Contents Entry Index
    const index = el('div', '', 'kbl-index');
    const heading = el('div', '', 'kbl-index-heading');
    const count = el('h2', '', 'kbl-count');
    count.setAttribute('aria-live', 'polite');
    const sort = document.createElement('select');
    sort.className = 'kbl-sort';
    sort.setAttribute('aria-label', String(ui('排序')));
    function updateSortOptions() {
      const searching = Boolean(filters.query.trim());
      const choices = [['code', ui('按编号')], ['title', ui('按标题')], ['updated', ui('最近更新')]];
      if (searching) choices.unshift(['relevance', ui('按匹配程度')]);
      fillOptions(sort, choices, searching && !filters.explicit_search_sort ? 'relevance' : filters.sort);
      sortPicker?.sync();
    }
    updateSortOptions();
    sort.onchange = () => {
      filters.explicit_search_sort = Boolean(filters.query.trim() && sort.value !== 'relevance');
      filters.sort = sort.value === 'relevance' ? 'code' : sort.value;
      loadEntries();
    };
    heading.append(count, sort);
    sortPicker = enhanceSelect(sort, {
      minWidth: 136,
      align: 'end',
      triggerClass: 'kb-picker-trigger kb-picker-quiet',
    });
    const list = el('div', '', 'kb-catalog-grid kbl-list');
    index.append(heading, list);

    main.append(epigraph, scopeBanner, toolbar, controls, shelf, pins, index);

    // Metadata may finish loading while the user is composing a search term.
    scroll.addEventListener('kb-library-metadata', () => {
      drawStats();
      drawPins();
      drawShelf();
      drawResume();
      const options = (key, values) => {
        const select = controls.querySelector(`select[data-filter="${key}"]`);
        const distinct = new Set(values.filter(Boolean));
        if (filters[key]) distinct.add(filters[key]);
        fillOptions(select, [['', ui('全部')], ...[...distinct].sort().map(t => [t, t])], filters[key]);
        filterPickers.get(key)?.sync();
      };
      options('tag', (overview?.tags || []).map(t => t.name));
      options('axiom_system', overview?.axiom_systems || []);
    });
    scroll.append(main);
    container.replaceChildren(scroll);
    renderCatalogCards(list, active);
  }

  function renderCatalogCards(host, activeProject) {
    const items = entriesLoaded && entriesKey === currentListKey(false) ? entries : [];
    const count = host.closest('.kbl-index')?.querySelector('.kbl-count');
    if (count) I.text(count, I.message('条目列表 · {0}', entriesKey === currentListKey(false) && entriesLoaded ? catalogTotal : '…'));
    host.replaceChildren();
    if (!items.length) {
      if (!entriesLoaded || entriesKey !== currentListKey(false)) {
        host.append(el('p', ui('正在加载学术条目…'), 'kb-muted-note'));
      } else if (overview?.total_entries === 0) {
        renderEmptyWelcome(host);
      } else {
        const note = el('div', '', 'kbl-empty');
        note.append(el('strong', ui('当前范围内暂无条目')));
        if (filters.query || filters.group || filters.tag || filters.axiom_system || filters.lean_status) {
          note.append(btn(ui('清除筛选'), () => {
            filters = { ...defaultFilters, project_id: filters.project_id };
            return loadEntries();
          }, 'kbl-text'));
        }
        host.append(note);
      }
      return;
    }
    const showProject = !activeProject || Number(activeProject.child_count) > 0;
    const frag = document.createDocumentFragment();
    for (const item of items) {
      const row = el('button', '', 'kb-entry-card kbl-entry');
      row.type = 'button';
      row.dataset.entryId = item.id;
      const kind = KIND_META[item.kind];
      row.title = cleanPlainTitle(item.title) + (showProject && item.project_name ? ' · ' + item.project_name : '');

      const codeCol = el('span', item.code || '—', 'kbl-code-col');
      const primary = el('span', '', 'kbl-entry-primary');
      primary.append(mathEl('span', item.title, 'kbl-entry-title'));
      const meta = el('span', '', 'kbl-entry-meta');
      const type = el('span', item.is_catalog ? ui('目录') : (I.language === 'en' ? kind?.en : kind?.label) || item.kind, 'kbl-kind');
      type.dataset.tone = item.is_catalog ? 'catalog' : kind?.tone || 'def';
      meta.append(type);
      if (item.lean_status && !['none', 'pending'].includes(item.lean_status)) {
        meta.append(el('small', `Lean · ${LEAN_LABELS[item.lean_status] || item.lean_status}`, 'kbl-lean-state'));
      }
      primary.append(meta);

      const aside = el('span', '', 'kbl-entry-aside');
      if (showProject && item.project_name) {
        aside.append(el('span', item.project_name, 'kbl-row-project'));
      }
      row.append(codeCol, primary, aside);
      row.onclick = () => openEntry(item.id).catch(e => notify(e.message));
      frag.append(row);
    }
    host.append(frag);
    if (items.length < catalogTotal) {
      host.append(btn(ui('加载更多卡片'), async () => {
        const next = items.length;
        await loadEntries({ listOnly: true, append: true });
        host.querySelectorAll('.kbl-entry')[next]?.focus({ preventScroll: true });
      }, 'secondary-button kb-catalog-more kbl-next'));
    }
  }


  function renderReadingStudio(container) {
    const layout = el('div', '', 'kb-workspace kb-reader-workspace');
    const effectiveNavOpen = editorMode?.split ? Boolean(editorMode.forceNav) : navOpen;
    layout.dataset.navOpen = String(effectiveNavOpen);
    layout.dataset.mobileReading = String(mobileReading || Boolean(editorMode));
    layout.dataset.inspectorOpen = String(inspectorOpen && !editorMode && Boolean(selectedDetail));

    // 1. Slim, Full-Height Left Entry Switcher Rail (no 3-decker cramped tree/tag wall!)
    const navCol = el('aside', '', 'kb-nav-rail');
    const railTop = el('div', '', 'kb-rail-top');
    const backBtn = btn(`← ${ui('返回目录')}`, () => {
      if (!leaveEditor()) return;
      clearSelection();
      renderShell();
      loadEntries();
    }, 'kb-ghost-btn kb-rail-back');

    const projects = overview?.projects || [];
    const activeProj = filters.project_id ? projects.find(p => p.id === filters.project_id) : null;
    const projPickerBtn = el('button', '', 'kb-rail-proj-btn');
    projPickerBtn.append(
      el('span', activeProj ? activeProj.name : ui('全部条目'), 'kb-rail-proj-label'),
      el('span', '', 'review-mode-picker-chevron'),
    );
    projPickerBtn.type = 'button';
    projPickerBtn.title = activeProj ? activeProj.name : String(ui('全部项目'));
    projPickerBtn.onclick = ev => {
      ev.stopPropagation();
      const menuItems = [
        {
          label: ui('全部条目'),
          sub: `${overview?.total_entries ?? entries.length} 条目`,
          active: filters.project_id === null,
          action: () => { filters.project_id = null; loadEntries(); },
        },
        '---',
        ...projects.map(p => ({
          label: (p.parent_id ? '↳ ' : '') + p.name,
          sub: `${projectStats(p).entries} 条目`,
          active: filters.project_id === p.id,
          action: () => { filters.project_id = p.id; loadEntries(); },
        })),
      ];
      openMenu(projPickerBtn, menuItems, true);
    };
    railTop.append(backBtn, projPickerBtn);
    navCol.append(railTop);

    const railSearchWrap = el('div', '', 'kb-rail-controls');
    const sbox = el('label', '', 'searchbox kb-searchbox');
    sbox.append(el('span', '⌕'));
    const sinput = document.createElement('input');
    sinput.type = 'search';
    sinput.id = 'kb-search-input';
    sinput.value = filters.query;
    I.attribute(sinput, 'placeholder', ui('搜索编号、标题或正文…'));
    I.attribute(sinput, 'aria-label', ui('搜索编号、标题或正文…'));
    const search = () => {
      filters.query = sinput.value;
      listRequest?.abort();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => loadEntries({ listOnly: true }).catch(e => notify(e.message)), 180);
    };
    sinput.oninput = event => { if (!event.isComposing) search(); };
    sinput.oncompositionstart = () => { clearTimeout(searchTimer); listRequest?.abort(); };
    sinput.oncompositionend = search;
    sbox.append(sinput);
    railSearchWrap.append(sbox);
    navCol.append(railSearchWrap);

    const listEl = el('div', '', 'kb-entry-list');
    const listPager = el('nav', '', 'kb-reader-list-pager');
    listPager.setAttribute('aria-label', ui('卡片列表分页'));
    navCol.append(listEl, listPager);
    renderEntryList(listEl);

    // 2. Center Editorial Reading Paper OR Inline Split Writing Studio
    const mainCol = el('section', '', 'kb-main-stage');
    if (editorMode) {
      renderInlineEditor(mainCol);
    } else if (selectedDetail) {
      renderReadingPaper(mainCol, selectedDetail);
    }

    // 3. Collapsible Right Inspector Drawer
    const inspCol = el('aside', '', 'kb-inspector');
    if (selectedDetail && !editorMode && inspectorOpen) {
      renderInspector(inspCol, selectedDetail);
    }

    layout.append(navCol, mainCol, inspCol);
    container.replaceChildren(layout);
  }

  I.register({
    '局部图谱': 'Local graph', '卡片列表分页': 'Card list pages', '关联卡片': 'Related cards',
    '项目目录': 'Project contents', '在本章查找': 'Find in chapter', '打开卡片': 'Open card',
    '没有匹配的条目': 'No matching entries', '章节': 'Chapter', '详情': 'Details',
  });

  const readerPageSize = 40;
  let railPage = 0;
  let railKey = '';
  let railSelectedId = null;

  function openReadingGraph(entry) {
    graphState = { ...graphDefaults, id: entry.id, projectId: '', mode: 'ego' };
    graphDetail = null;
    switchTab('graph');
  }

  function renderEntryList(listEl) {
    const visible = getVisibleEntries();
    const key = JSON.stringify(filters);
    const selected = visible.findIndex(item => item.id === selectedEntryId);
    const selectionChanged = railSelectedId !== selectedEntryId;
    if (key !== railKey) railPage = 0;
    if ((selectionChanged || key !== railKey) && selected >= 0) railPage = Math.floor(selected / readerPageSize);
    railKey = key;
    railSelectedId = selectedEntryId;
    const lastPage = Math.max(0, Math.ceil(visible.length / readerPageSize) - 1);
    railPage = Math.min(railPage, lastPage);
    const offset = railPage * readerPageSize;
    const parent = listEl.parentElement;
    const pager = parent?.querySelector('.kb-reader-list-pager');
    listEl.replaceChildren();
    if (!visible.length) {
      listEl.append(el('p', ui('当前范围内暂无条目'), 'kb-quiet-empty'));
      if (pager) pager.hidden = true;
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const item of visible.slice(offset, offset + readerPageSize)) {
      const row = el('button', '', 'kb-entry-row' + (item.id === selectedEntryId ? ' selected' : ''));
      row.type = 'button';
      row.dataset.entryId = item.id;
      row.setAttribute('aria-current', item.id === selectedEntryId ? 'page' : 'false');
      const heading = el('div', '', 'kb-entry-row-head');
      if (item.code) heading.append(el('span', item.code, 'kb-entry-code'));
      heading.append(el('span', KIND_META[item.kind]?.label || item.kind, 'kb-reader-kind'));
      if (item.lean_status && item.lean_status !== 'none') {
        const dot = el('i', '', 'kb-dot kb-dot-' + item.lean_status);
        dot.title = 'Lean · ' + (LEAN_LABELS[item.lean_status] || item.lean_status);
        heading.append(dot);
      }
      row.append(heading, mathEl('span', item.title, 'kb-entry-title'));
      row.title = cleanPlainTitle(item.title);
      row.onclick = () => openEntry(item.id).catch(err => notify(err.message));
      fragment.append(row);
    }
    listEl.append(fragment);
    if (pager) {
      pager.hidden = lastPage === 0;
      const flip = delta => {
        railPage += delta;
        renderEntryList(listEl);
        listEl.scrollTop = 0;
        const selector = railPage === 0 ? '.kb-page-next' : railPage === lastPage ? '.kb-page-prev' : delta < 0 ? '.kb-page-prev' : '.kb-page-next';
        pager.querySelector(selector)?.focus({ preventScroll: true });
      };
      const prev = btn('‹', () => flip(-1), 'kb-icon-btn kb-page-prev');
      const next = btn('›', () => flip(1), 'kb-icon-btn kb-page-next');
      prev.setAttribute('aria-label', ui('上一页'));
      next.setAttribute('aria-label', ui('下一页'));
      prev.disabled = !railPage;
      next.disabled = railPage === lastPage;
      pager.replaceChildren(prev, el('span', (offset + 1) + '–' + Math.min(offset + readerPageSize, visible.length) + ' / ' + visible.length), next);
    }
    if (selectionChanged && selected >= 0) requestAnimationFrame(() => {
      if (!listEl.isConnected || !listEl.clientHeight) return;
      const row = listEl.querySelector('.selected');
      if (!row) return;
      const rowBounds = row.getBoundingClientRect(), viewBounds = listEl.getBoundingClientRect();
      if (rowBounds.top < viewBounds.top || rowBounds.bottom > viewBounds.bottom) {
        listEl.scrollTop += rowBounds.top - viewBounds.top - Math.max(0, (viewBounds.height - rowBounds.height) / 2);
      }
    });
  }

  const expandedReadingSections = new Set();

  function restoreReadingSection(panel, key) {
    panel.open = expandedReadingSections.has(key);
    panel.querySelector('summary').addEventListener('click', () => {
      if (panel.open) expandedReadingSections.delete(key);
      else expandedReadingSections.add(key);
    });
  }

  function renderReadingLinks(detail) {
    const neighbors = new Map();
    function add(id, code, title, label) {
      if (!id) return;
      if (!neighbors.has(id)) neighbors.set(id, { id, code, title, labels: new Set() });
      neighbors.get(id).labels.add(label);
    }
    for (const edge of detail.outgoing_relations || []) {
      add(edge.other_id, edge.other_code, edge.other_title, (REL_LABELS[edge.relation_type] || edge.relation_type) + ' →');
    }
    for (const edge of detail.incoming_relations || []) {
      add(edge.other_id, edge.other_code, edge.other_title, '← ' + (REL_LABELS[edge.relation_type] || edge.relation_type));
    }
    for (const item of detail.backlinks || []) add(item.id, item.code, item.title, ui('反向引用'));
    if (!neighbors.size) return null;
    const panel = el('details', '', 'kb-reader-neighbors');
    const heading = el('summary', ui('关联卡片'));
    heading.append(el('span', String(neighbors.size)));
    panel.append(heading);
    restoreReadingSection(panel, detail.entry.id + ':links');
    const populate = () => {
      if (!panel.open || panel.children.length > 1) return;
      const links = el('div', '', 'kb-reader-neighbor-list');
      for (const item of neighbors.values()) {
        const link = el('button', '', 'kb-reader-link');
        link.type = 'button';
        link.append(el('small', [item.code, ...item.labels].filter(Boolean).join(' · ')), mathEl('span', item.title));
        link.onclick = () => openEntry(item.id).catch(err => notify(err.message));
        links.append(link);
      }
      panel.append(links);
    };
    panel.ontoggle = populate;
    populate();
    return panel;
  }

  function renderEmptyWelcome(stage) {
    const sheet = el('div', '', 'kb-welcome');
    sheet.append(
      el('h2', '开始构建你的学术空间', 'kb-welcome-title'),
      el('p', '选择模板创建第一条结构化数学、文献或工程规范条目。', 'kb-welcome-lead'),
    );
    const grid = el('div', '', 'kb-starter-grid');
    const starters = [
      ['Thm', '新建数学定理 / 引理', '自带 :::theorem / :::proof 环境与 LaTeX 实时预览，可绑定 Lean 4 形式化证明。', () => startInlineEditor(null, ENTRY_STARTERS.theorem)],
      ['Def', '新建定义', '给出定义，按需附上局部约定或例子。', () => startInlineEditor(null, ENTRY_STARTERS.definition)],
      ['Ref', '新建文献精读', '记录作者、arXiv / DOI、一键生成 BibTeX，并关联文件库中的原件 PDF。', () => startInlineEditor(null, ENTRY_STARTERS.paper)],
      ['RFC', '新建工作方案 / 决策', '结构化记录设计规范、架构权衡与可执行任务清单。', () => startInlineEditor(null, ENTRY_STARTERS.design_doc)],
    ];
    for (const [badge, title, desc, action] of starters) {
      const card = el('button', '', 'kb-starter-card');
      card.type = 'button';
      card.append(el('span', badge, 'kb-starter-badge'), el('strong', title), el('p', desc));
      card.onclick = action;
      grid.append(card);
    }
    sheet.append(grid);
    stage.append(sheet);
  }

  function renderReadingPaper(stage, detail) {
    const e = detail.entry;
    const km = KIND_META[e.kind] || { label: e.kind, en: e.kind, group: 'academic', tone: 'def' };
    const meta = e.metadata || {};

    // Top slim reading bar
    const topbar = el('div', '', 'kb-paper-bar');
    const leftGroup = el('div', '', 'kb-paper-bar-left');

    // Clean ShirOS sidebar icon toggle (replaces clunky header button)
    const railToggle = el('button', '', 'memory-icon-button kb-rail-icon-btn');
    railToggle.type = 'button';
    railToggle.title = String(ui('展开/收起导航'));
    railToggle.setAttribute('aria-label', String(ui('展开/收起导航')));
    railToggle.setAttribute('aria-expanded', String(navOpen));
    railToggle.append(sidebarIconSvg());
    railToggle.onclick = () => {
      if (root.clientWidth <= 680) {
        mobileReading = false;
        inspectorOpen = false;
      } else {
        navOpen = !navOpen;
      }
      renderShell();
    };
    leftGroup.append(railToggle);

    if (detail.project) {
      const pChip = el('button', detail.project.name, 'kb-loc-chip');
      pChip.type = 'button';
      pChip.onclick = () => openProjectEntries(detail.project.id).catch(err => notify(err.message));
      leftGroup.append(pChip);
    }
    if (e.lean_status && e.lean_status !== 'none') {
      const tone = e.lean_status === 'verified' ? 'ok' : e.lean_status === 'sorry' ? 'warn' : e.lean_status === 'pending' ? 'muted' : 'err';
      leftGroup.append(el('span', `Lean · ${LEAN_LABELS[e.lean_status] || e.lean_status}`, `kb-status-tag kb-tone-${tone}`));
    }

    const actions = el('div', '', 'kb-paper-actions');
    const editBtn = btn(ui('编辑'), () => startInlineEditor(e), 'kb-ghost-btn');
    const graphBtn = btn(ui('局部图谱'), () => openReadingGraph(e), 'kb-ghost-btn');
    const inspLabel = ui('详情');
    const inspBtn = btn(inspLabel, () => {
      inspectorOpen = !inspectorOpen;
      renderShell();
    }, 'secondary-button');
    inspBtn.setAttribute('aria-pressed', String(inspectorOpen));

    const moreBtn = el('button', '···', 'secondary-button kb-more-btn');
    moreBtn.type = 'button';
    moreBtn.title = String(ui('更多操作'));
    moreBtn.onclick = ev => {
      ev.stopPropagation();
      openMenu(moreBtn, [
        {
          label: ui('在 Lean 工作台打开'),
          sub: '编辑源码、检查公理并写回条目',
          action: () => openEntryInLean(detail),
        },
        '---',
        {
          label: ui('导出 .md'),
          sub: '含 YAML Frontmatter 与关联索引',
          action: async () => {
            const res = await api('kb/export-markdown', { id: e.id });
            downloadText(res.filename, res.markdown);
          },
        },
        {
          label: ui('存到文件库'),
          sub: '投影为版本化 Markdown 档案',
          action: async () => {
            const res = await api('kb/export-to-file', { id: e.id, request_id: crypto.randomUUID() });
            notify(`${ui('已保存到文件库')}：${res.filename}`, 'success');
            await loadEntryDetail(e.id);
          },
        },
        {
          label: ui('提炼到记忆'),
          sub: '经隐私闸门与审阅流写入 Memory',
          action: async () => {
            const res = await api('kb/promote-to-memory', { id: e.id, request_id: crypto.randomUUID() });
            notify(`${ui('已提交记忆候选')} (${res.status})`, 'success');
            await loadEntryDetail(e.id);
          },
        },
        '---',
        { label: ui('修订历史'), sub: `当前 v${e.revision} · 支持行级 Diff 与恢复`, action: () => openRevisionsDialog(e) },
        {
          label: ui('删除'),
          danger: true,
          action: async () => {
            if (!confirm(`删除「${cleanPlainTitle(e.title)}」？不可变修订历史仍会保留。`)) return;
            await api('kb/entry-delete', { id: e.id, revision: e.revision, request_id: crypto.randomUUID() });
            clearSelection();
            await loadAll();
          },
        },
      ]);
    };
    moreBtn.setAttribute('aria-label', ui('更多操作'));
    actions.append(graphBtn, inspBtn, editBtn, moreBtn);
    topbar.append(leftGroup, actions);

    // Scrollable Editorial Reading Paper
    const scroll = el('div', '', 'kb-paper-scroll');
    scroll.tabIndex = 0;
    const paper = el('article', '', 'kb-reading-paper');

    const head = el('header', '', 'kb-article-header');
    const identity = el('div', '', 'kb-reader-id');
    identity.append(el('span', km.label));
    if (e.code) identity.append(el('span', e.code));
    head.append(identity);
    const articleTitle = mathEl('h1', e.title, 'kb-article-title');
    articleTitle.tabIndex = -1;
    head.append(articleTitle);
    if (e.english_name) head.append(el('p', e.english_name, 'kb-article-subtitle'));
    if ((e.tags || []).length) {
      const tlist = el('div', '', 'kb-article-tags');
      for (const tg of e.tags) {
        const tb = el('button', `#${tg}`, 'kb-tag-inline');
        tb.type = 'button';
        tb.onclick = () => {
          clearSelection();
          filters.tag = tg;
          loadEntries();
        };
        tlist.append(tb);
      }
      head.append(tlist);
    }
    paper.append(head);

    // Structured Domain Metadata Strip (Math / Paper / Work)
    if (km.group === 'literature' && (meta.authors || meta.year || meta.venue || meta.arxiv_id || meta.doi)) {
      const bib = el('div', '', 'kb-bib-strip');
      const info = el('div', '', 'kb-bib-lines');
      if (meta.authors) info.append(el('div', `作者：${meta.authors}`));
      const pub = [meta.venue, meta.year].filter(Boolean).join(' · ');
      if (pub) info.append(el('div', `出处：${pub}`));
      const extRow = el('div', '', 'kb-bib-links');
      if (meta.arxiv_id) {
        const a = document.createElement('a');
        a.href = `https://arxiv.org/abs/${encodeURIComponent(meta.arxiv_id)}`;
        a.target = '_blank'; a.rel = 'noopener noreferrer';
        a.className = 'kb-ext-link';
        a.textContent = `arXiv:${meta.arxiv_id}`;
        extRow.append(a);
      }
      if (meta.doi) {
        const a = document.createElement('a');
        a.href = `https://doi.org/${encodeURIComponent(meta.doi)}`;
        a.target = '_blank'; a.rel = 'noopener noreferrer';
        a.className = 'kb-ext-link';
        a.textContent = `DOI:${meta.doi}`;
        extRow.append(a);
      }
      if (extRow.childElementCount) info.append(extRow);
      const copyBib = btn(ui('复制 BibTeX'), () => {
        navigator.clipboard?.writeText(R().buildBibtex(e)).then(() => notify(ui('已复制 BibTeX'), 'success'));
      }, 'secondary-button');
      bib.append(info, copyBib);
      paper.append(bib);
    } else if (km.group === 'work' && (meta.decision_status || meta.owner || meta.milestone)) {
      const wk = el('div', '', 'kb-meta-strip');
      if (meta.decision_status) wk.append(el('span', `决策状态：${meta.decision_status}`));
      if (meta.owner) wk.append(el('span', `负责人：${meta.owner}`));
      if (meta.milestone) wk.append(el('span', `里程碑：${meta.milestone}`));
      paper.append(wk);
    } else if (meta.axiom_system || meta.notation || meta.assumptions) {
      const mstrip = el('div', '', 'kb-math-meta');
      if (meta.axiom_system) {
        const row = el('div', '', 'kb-math-meta-row');
        row.append(el('span', '公理背景'), el('div', meta.axiom_system));
        mstrip.append(row);
      }
      if (meta.notation) {
        const r = el('div', '', 'kb-math-meta-row');
        r.append(el('span', '符号约定'), (() => { const s = el('div'); R()?.renderInline(meta.notation, s, { resolveWikiLink }); return s; })());
        mstrip.append(r);
      }
      if (meta.assumptions) {
        const r = el('div', '', 'kb-math-meta-row');
        r.append(el('span', '前提条件'), (() => { const s = el('div'); R()?.renderInline(meta.assumptions, s, { resolveWikiLink }); return s; })());
        mstrip.append(r);
      }
      paper.append(mstrip);
    }

    // Core Statement / Summary Callout (KaTeX rendered)
    if (e.summary) {
      const box = el('div', '', 'kb-statement-box');
      const cap = el('div', km.group === 'formal' ? `${km.label}陈述` : '核心摘要', 'kb-statement-cap');
      const body = el('div', '', 'kb-statement-body');
      R()?.renderInline(e.summary, body, { resolveWikiLink, onWikiLinkClick });
      box.append(cap, body);
      paper.append(box);
    }

    // Main Academic Markdown + KaTeX Body
    let outline = { headings: [], environments: [] };
    if (e.body) {
      const prose = el('div', '', 'kb-prose');
      outline = renderRichText(e.body, prose, { idPrefix: 'kb-doc' });
      lastReadingOutline = outline;

      // Compact quick-jump outline strip when article has multiple sections
      if (outline.headings.length >= 2) {
        const tocBar = el('details', '', 'kb-inline-toc');
        tocBar.setAttribute('aria-label', String(ui('本节大纲')));
        tocBar.append(el('summary', ui('本节大纲')));
        const tocList = el('div', '', 'kb-inline-toc-links');
        for (const h of outline.headings) {
          const b = mathEl('button', h.text, 'kb-inline-toc-btn');
          b.type = 'button';
          b.onclick = () => document.getElementById(h.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          tocList.append(b);
        }
        tocBar.append(tocList);
        restoreReadingSection(tocBar, e.id + ':outline');
        paper.append(tocBar);
      }
      paper.append(prose);
    } else {
      lastReadingOutline = { headings: [], environments: [] };
      const emptyBody = el('div', '', 'kb-empty-body');
      emptyBody.append(el('span', '尚未撰写正文内容。'), btn('开始撰写', () => startInlineEditor(e), 'kb-text-btn'));
      paper.append(emptyBody);
    }

    if (!e.lean_code && ['claim', 'theorem', 'lemma', 'proposition', 'corollary'].includes(e.kind)) {
      const section = el('section', '', 'kb-article-lean');
      const heading = el('div', '', 'kb-article-lean-head');
      heading.append(el('h3', 'Lean 4 形式化'), el('span', '待形式化'),
        btn('编写表述与证明', () => openEntryInLean(detail), 'secondary-button'));
      section.append(heading);
      paper.append(section);
    }

    // Embedded Lean 4 Block
    if (e.lean_code) {
      const leanSec = el('section', '', 'kb-article-lean');
      const lhead = el('div', '', 'kb-article-lean-head');
      lhead.append(el('h3', ui('Lean 4 形式化')));
      const lacts = el('div', '', 'kb-article-lean-acts');
      const activeWs = leanState.workspace || detail.project?.lean_workspace || 'standalone';
      const activeTc = activeWs === 'standalone' ? (leanState.toolchain || '') : '';
      const envBtn = el('button', `${activeWs === 'standalone' ? 'standalone' : activeWs} ▾`, 'secondary-button kb-tool-btn');
      envBtn.type = 'button';
      envBtn.title = String(ui('切换 Lean 环境'));
      envBtn.onclick = ev => { ev.stopPropagation(); openLeanEnvMenu(envBtn); };
      lacts.append(
        envBtn,
        btn(ui('运行 Lean 验证'), async () => {
          notify(ui('正在验证…'), 'info');
          const payload = { kb_entry_id: e.id, workspace: activeWs, save_record: true, check_axioms: true };
          if (activeTc) payload.toolchain = activeTc;
          const res = await api('lean/verify', payload);
          notify(`Lean 核验：${LEAN_LABELS[res.status] || res.status} (${res.duration_ms} ms)`, res.status === 'verified' ? 'success' : 'error');
          await loadAll();
        }, 'primary-button'),
        btn('工作台编辑', () => openEntryInLean(detail), 'secondary-button'),
        btn(ui('同步 .lean 文件'), async () => {
          const res = await api('kb/sync-lean-file', { id: e.id, direction: 'push', request_id: crypto.randomUUID() });
          notify(`${ui('已同步 .lean 文件')}：${res.filename} (v${res.file_revision})`, 'success');
          await loadEntryDetail(e.id);
        }, 'secondary-button'),
      );
      lhead.append(lacts);
      leanSec.append(lhead);

      const codeBox = el('div', '', 'kb-code-block');
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      R()?.highlightLeanCode(e.lean_code, code);
      pre.append(code);
      codeBox.append(pre);
      leanSec.append(codeBox);

      if (detail.lean_runs?.length) {
        const latest = detail.lean_runs[0];
        const bar = el('div', '', 'lean-status-banner');
        bar.dataset.status = latest.status;
        const axNames = Object.entries(latest.axioms || {}).map(([t, ax]) => `${t}: ${ax.length ? ax.join(', ') : '无公理'}`).join(' · ');
        bar.append(
          el('strong', `${LEAN_LABELS[latest.status] || latest.status} · ${latest.duration_ms} ms`),
          el('small', axNames || latest.toolchain || ''),
        );
        leanSec.append(bar);
      }
      paper.append(leanSec);
    }

    if (detail.lectures?.length) {
      const citations = el('details', '', 'kb-reader-neighbors');
      citations.append(el('summary', ui('引用本卡的讲义')));
      restoreReadingSection(citations, e.id + ':lectures');
      const list = el('div', '', 'kb-reader-neighbor-list');
      for (const lecture of detail.lectures) {
        for (const position of lecture.positions) {
          const link = btn('', () => openLecture(lecture.id, position), 'kb-reader-link');
          link.append(el('small', ui('第 {0} 处引用', position)), mathEl('span', lecture.title));
          list.append(link);
        }
      }
      citations.append(list);
      paper.append(citations);
    }
    const linked = renderReadingLinks(detail);
    if (linked) paper.append(linked);

    // Prev / Next Entry Pager (monograph reading flow)
    const visible = getVisibleEntries();
    const curIdx = visible.findIndex(item => item.id === e.id);
    if (curIdx >= 0 && visible.length > 1) {
      const prev = curIdx > 0 ? visible[curIdx - 1] : null;
      const next = curIdx < visible.length - 1 ? visible[curIdx + 1] : null;
      const pager = el('nav', '', 'kb-article-pager');
      if (prev) {
        const pb = el('button', '', 'kb-pager-btn is-prev');
        pb.type = 'button';
        const prevText = (prev.code ? prev.code + ' · ' : '') + prev.title;
        pb.title = cleanPlainTitle(prevText);
        pb.append(el('small', `← ${ui('上一条')}`), mathEl('strong', prevText));
        pb.onclick = () => openEntry(prev.id).catch(err => notify(err.message));
        pager.append(pb);
      } else {
        pager.append(el('span'));
      }
      if (next) {
        const nb = el('button', '', 'kb-pager-btn is-next');
        nb.type = 'button';
        const nextText = (next.code ? next.code + ' · ' : '') + next.title;
        nb.title = cleanPlainTitle(nextText);
        nb.append(el('small', `${ui('下一条')} →`), mathEl('strong', nextText));
        nb.onclick = () => openEntry(next.id).catch(err => notify(err.message));
        pager.append(nb);
      }
      paper.append(pager);
    }

    scroll.append(paper);
    stage.replaceChildren(topbar, scroll);
  }

  function openEntryInLean(detail) {
    if (window.ShirosKBLean?.allowReplace?.(leanState) === false) return false;
    const e = detail.entry;
    leanState.code = e.lean_code || `-- ${e.code ? e.code + ' · ' : ''}${cleanPlainTitle(e.title)}\n`;
    leanState.title = (e.english_name || cleanPlainTitle(e.title)).replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]+/g, '_').slice(0, 60) + '.lean';
    leanState.kb_entry_id = e.id;
    leanState.kb_entry_title = (e.code ? e.code + ' ' : '') + cleanPlainTitle(e.title);
    leanState.file_id = e.lean_file_id || null;
    leanState.file_revision = null;
    leanState.workspace = detail.project?.lean_workspace || 'standalone';
    leanState.lastResult = null;
    leanState.infoTab = 'diag';
    window.ShirosKBLean?.markOpened?.(leanState, e.revision);
    switchTab('lean');
  }

  // --- Right Collapsible Inspector ---
  function renderInspector(pane, detail) {
    const e = detail.entry;
    const closure = detail.closure || { upstream: [], downstream: [], readiness: { total_upstream: 0 } };
    const readiness = closure.readiness || {};

    const head = el('div', '', 'kb-insp-head');
    head.append(el('strong', ui('检视器')), btn('×', () => { inspectorOpen = false; renderShell(); }, 'kb-icon-btn'));

    const body = el('div', '', 'kb-insp-body');

    // 0. Section & Theorem Outline
    const hasOutline = (lastReadingOutline.headings?.length || 0) + (lastReadingOutline.environments?.length || 0) > 0;
    if (hasOutline) {
      const outSec = el('section', '', 'kb-insp-sec');
      const outHead = el('div', '', 'kb-insp-sec-head');
      outHead.append(el('h3', ui('本节大纲')));
      outSec.append(outHead);
      const outList = el('div', '', 'kb-insp-outline');
      for (const h of lastReadingOutline.headings || []) {
        const b = mathEl('button', h.text, 'kb-outline-item');
        b.type = 'button';
        b.dataset.level = String(h.level);
        b.onclick = () => document.getElementById(h.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        outList.append(b);
      }
      for (const env of (lastReadingOutline.environments || []).slice(0, 14)) {
        const b = el('button', '', 'kb-outline-item kb-outline-env');
        b.type = 'button';
        b.append(el('span', env.label, `kb-outline-badge kb-env-badge-${env.tone}`), mathEl('span', env.title));
        b.onclick = () => document.getElementById(env.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        outList.append(b);
      }
      outSec.append(outList);
      body.append(outSec);
    }

    // 1. Transitive Proof Readiness & Relations
    const relSec = el('section', '', 'kb-insp-sec');
    const relHead = el('div', '', 'kb-insp-sec-head');
    relHead.append(el('h3', ui('依赖与证明完备度')), btn('＋', () => openRelationDialog(e), 'kb-icon-btn'));
    relSec.append(relHead);

    if (readiness.total_upstream > 0) {
      const pct = Math.round((readiness.verified / readiness.total_upstream) * 100);
      const meter = el('div', '', 'kb-readiness-box');
      const label = el('div', '', 'kb-readiness-top');
      label.append(
        el('span', `上游 Lean 证毕 ${readiness.verified}/${readiness.total_upstream}`),
        el('strong', `${pct}%`),
      );
      const track = el('div', '', 'kb-progress-track');
      const fill = el('div', '', 'kb-progress-fill');
      fill.style.width = `${pct}%`;
      if (readiness.fully_verified) fill.dataset.complete = 'true';
      track.append(fill);
      meter.append(label, track);
      if (readiness.sorry > 0 || readiness.failed > 0) {
        meter.append(el('small', `含 sorry: ${readiness.sorry} · 失败: ${readiness.failed}`, 'kb-muted-note'));
      }
      relSec.append(meter);
    }

    const allRels = [
      ...(detail.outgoing_relations || []).map(r => ({ ...r, dir: 'out' })),
      ...(detail.incoming_relations || []).map(r => ({ ...r, dir: 'in' })),
    ];
    if (!allRels.length) {
      relSec.append(el('p', '暂无显式关系。点击 ＋ 建立依赖、证明或反例关系。', 'kb-muted-note'));
    } else {
      for (const rel of allRels) {
        const row = el('div', '', 'kb-insp-row');
        const info = el('div', '', 'kb-insp-row-main');
        const dirText = rel.dir === 'out'
          ? `${REL_LABELS[rel.relation_type] || rel.relation_type} →`
          : `← ${REL_LABELS[rel.relation_type] || rel.relation_type}`;
        info.append(el('small', dirText, 'kb-rel-tag'));
        const linkLine = el('div', '', 'kb-insp-link-line');
        if (rel.other_lean_status && rel.other_lean_status !== 'none') {
          linkLine.append(el('i', '', `kb-dot kb-dot-${rel.other_lean_status}`));
        }
        const jump = mathEl('button', (rel.other_code ? rel.other_code + ' ' : '') + rel.other_title, 'kb-link-btn');
        jump.type = 'button';
        jump.onclick = () => openEntry(rel.other_id).catch(err => notify(err.message));
        linkLine.append(jump);
        info.append(linkLine);
        const rm = btn('×', async () => {
          await api('kb/relation-delete', { id: rel.id, request_id: crypto.randomUUID() });
          await loadEntryDetail(e.id);
        }, 'kb-icon-btn');
        row.append(info, rm);
        relSec.append(row);
      }
    }

    if (closure.downstream?.length) {
      const dn = el('div', '', 'kb-sub-group');
      dn.append(el('small', `被下游引用（${closure.downstream.length} 条）`, 'kb-sub-label'));
      for (const item of closure.downstream.slice(0, 6)) {
        const b = mathEl('button', (item.code ? item.code + ' ' : '') + item.title, 'kb-link-btn kb-sub-link');
        b.type = 'button';
        b.onclick = () => openEntry(item.id).catch(err => notify(err.message));
        dn.append(b);
      }
      relSec.append(dn);
    }

    if (detail.backlinks?.length) {
      const bl = el('div', '', 'kb-sub-group');
      bl.append(el('small', `${ui('反向引用')} [[…]] (${detail.backlinks.length})`, 'kb-sub-label'));
      for (const item of detail.backlinks) {
        const b = mathEl('button', (item.code ? item.code + ' ' : '') + item.title, 'kb-link-btn kb-sub-link');
        b.type = 'button';
        b.onclick = () => openEntry(item.id).catch(err => notify(err.message));
        bl.append(b);
      }
      relSec.append(bl);
    }
    body.append(relSec);

    // 2. Cross-module Links
    const linkSec = el('section', '', 'kb-insp-sec');
    const linkHead = el('div', '', 'kb-insp-sec-head');
    linkHead.append(el('h3', ui('跨模块关联')), btn('＋', () => openLinkDialog(e), 'kb-icon-btn'));
    linkSec.append(linkHead);
    if (!detail.links?.length) {
      linkSec.append(el('p', '可关联文件库 PDF / .lean、记忆、艺术、音乐或 arXiv 链接。', 'kb-muted-note'));
    } else {
      for (const lk of detail.links) {
        const row = el('div', '', 'kb-insp-row');
        const info = el('div', '', 'kb-insp-row-main');
        info.append(el('small', `${lk.target_kind} · ${lk.role}`, 'kb-rel-tag'));
        if (lk.target_kind === 'url') {
          const a = document.createElement('a');
          a.href = lk.target_locator; a.target = '_blank'; a.rel = 'noopener noreferrer';
          a.className = 'kb-link-btn';
          a.textContent = lk.label || lk.target_locator;
          info.append(a);
        } else if (lk.target_kind === 'memory' && lk.target_id) {
          const b = el('button', lk.label || lk.target_locator, 'kb-link-btn');
          b.type = 'button';
          b.onclick = () => document.dispatchEvent(new CustomEvent('shiros-open-memory', { detail: { id: lk.target_id } }));
          info.append(b);
        } else if (lk.target_kind === 'file' && lk.target_id && lk.resolved) {
          const b = el('button', `${lk.label || lk.resolved.filename} (v${lk.target_revision || lk.resolved.revision})`, 'kb-link-btn');
          b.type = 'button';
          b.onclick = async () => {
            if (b.getAttribute('aria-busy') === 'true') return;
            b.setAttribute('aria-busy', 'true');
            try {
              await window.ShirosWorkspaceAssets.load('filePreview');
              if (!b.isConnected || !b.getClientRects().length || document.querySelector('.shell').inert) return;
              await window.ShirosFilePreview.open({
                id: lk.target_id, filename: lk.resolved.filename, size: lk.resolved.size, revision: lk.resolved.revision,
              }, (p, d, s) => window.ShirosMotion.request('/ui-api/' + p, {
                method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shiros-Token': sessionStorage.getItem('shiros-token') || '' },
                body: JSON.stringify(d), signal: s,
              }), {returnFocus: b});
            } catch (_) {
              notify(ui('文件预览加载失败，请再次打开。'));
            } finally {
              b.removeAttribute('aria-busy');
            }
          };
          info.append(b);
        } else {
          info.append(el('span', lk.label || lk.target_locator));
        }
        const rm = btn('×', async () => {
          await api('kb/link-delete', { id: lk.id, request_id: crypto.randomUUID() });
          await loadEntryDetail(e.id);
        }, 'kb-icon-btn');
        row.append(info, rm);
        linkSec.append(row);
      }
    }
    body.append(linkSec);

    // 3. Lean Quick Section
    const leanSec = el('section', '', 'kb-insp-sec');
    const leanHead = el('div', '', 'kb-insp-sec-head');
    leanHead.append(el('h3', 'Lean 4 形式验证'));
    leanSec.append(leanHead);
    const leanBtns = el('div', '', 'kb-insp-actions');
    leanBtns.append(btn('打开 Lean 工作台', () => openEntryInLean(detail), 'secondary-button'));
    if (e.lean_code || e.lean_file_id) {
      leanBtns.append(btn('快速核验', async () => {
        notify(ui('正在验证…'), 'info');
        const res = await api('lean/verify', { kb_entry_id: e.id, save_record: true, check_axioms: true });
        notify(`Lean：${LEAN_LABELS[res.status] || res.status} (${res.duration_ms} ms)`, res.status === 'verified' ? 'success' : 'error');
        await loadAll();
      }, 'primary-button'));
    }
    leanSec.append(leanBtns);
    if (detail.lean_file) {
      leanSec.append(el('small', `绑定文件：${detail.lean_file.filename} (v${detail.lean_file.revision})`, 'kb-muted-note'));
    }
    body.append(leanSec);

    // 4. Provenance & Revision
    const revSec = el('section', '', 'kb-insp-sec');
    const revHead = el('div', '', 'kb-insp-sec-head');
    revHead.append(el('h3', '定位与版本'), btn('查看 Diff', () => openRevisionsDialog(e), 'kb-text-btn'));
    const locBtn = el('button', detail.locator, 'kb-locator-btn');
    locBtn.type = 'button';
    locBtn.title = String(ui('复制定位符'));
    locBtn.onclick = () => {
      navigator.clipboard?.writeText(detail.locator).then(() => notify(ui('已复制定位符'), 'success'));
    };
    revSec.append(
      revHead,
      locBtn,
      el('small', `更新于 ${new Date(e.updated_at).toLocaleString()}`, 'kb-muted-note'),
    );
    body.append(revSec);

    pane.replaceChildren(head, body);
  }

  // --- Manage projects Reader Tab (Editorial Monograph Catalog + Lazy Monograph) ---
  function renderProjectsTab(container) {
    if (monographState) {
      renderMonographReader(container, monographState);
      return;
    }
    if (!overview) {
      container.replaceChildren(el('p', ui('正在读取项目…'), 'kb-quiet-empty'));
      return;
    }
    const projects = overview.projects || [];
    const children = libraryTree(projects);
    const byId = new Map(projects.map(project => [project.id, project]));
    const scroll = el('section', '', 'kb-projects-scroll kbl-projects');
    const inner = el('div', '', 'kbl-projects-inner');

    const header = el('header', '', 'kbl-projects-header');
    const titleWrap = el('div');
    titleWrap.append(el('h1', ui('项目管理')), el('p', ui('按项目整理卡片，或按编号连读')));
    header.append(titleWrap, btn(ui('＋ 新建项目'), () => openProjectDialog(), 'secondary-button'));

    const searchBar = el('div', '', 'kbl-projects-bar');
    const search = el('label', '', 'kbl-search');
    const input = document.createElement('input');
    input.type = 'search';
    input.value = libraryProjectQuery;
    I.attribute(input, 'placeholder', ui('搜索项目名称'));
    I.attribute(input, 'aria-label', ui('搜索项目名称'));
    search.append(input);
    searchBar.append(search);

    const groupsHost = el('div', '', 'kbl-mono-groups');

    function buildNestedSublist(parentId, matches, directMatches, visited) {
      const subKids = (children.get(parentId) || []).filter(p => !visited.has(p.id) && (!matches || matches.has(p.id)));
      if (!subKids.length) return null;
      const list = el('div', '', 'kbl-mono-sublist');
      for (const sub of subKids) {
        visited.add(sub.id);
        const itemWrap = el('div', '', 'kbl-mono-subbranch');
        const row = el('div', '', 'kbl-mono-subrow' + (directMatches?.has(sub.id) ? ' is-match' : ''));
        const link = el('button', '', 'kbl-mono-sublink');
        link.type = 'button';
        link.append(el('span', sub.name), el('small', String(projectStats(sub).entries)));
        link.onclick = () => openMonograph(sub.id);
        const acts = el('div', '', 'kbl-mono-subacts');
        acts.append(
          btn(ui('条目列表'), () => openProjectEntries(sub.id), 'kbl-text'),
          libraryMoreButton(sub),
        );
        row.append(link, acts);
        itemWrap.append(row);
        const deeper = buildNestedSublist(sub.id, matches, directMatches, visited);
        if (deeper) itemWrap.append(deeper);
        list.append(itemWrap);
      }
      return list;
    }

    function buildMonoCard(project, matches, directMatches, visited) {
      visited.add(project.id);
      const card = el('article', '', 'kbl-mono-card');
      const head = el('div', '', 'kbl-mono-card-head');
      const titleBtn = btn(project.name, () => openMonograph(project.id), 'kbl-mono-card-title');
      const stats = projectStats(project);
      let seed = 0;
      for (const ch of String(project.id)) seed = (seed * 31 + ch.codePointAt(0)) >>> 0;
      const plate = seed % 6 + 1;
      head.dataset.plate = plate;
      head.append(catalogPrint(plate), titleBtn, el('span', I.message('{0} 条目', stats.entries), 'kbl-mono-card-sub'));
      card.append(head);
      const nested = buildNestedSublist(project.id, matches, directMatches, visited);
      if (nested) card.append(nested);
      const foot = el('div', '', 'kbl-mono-card-foot');
      const readBtn = btn(ui('项目连读') + ' →', () => openMonograph(project.id), 'kbl-mono-read-btn');
      const rightActs = el('div', '', 'kbl-proj-actions');
      rightActs.append(btn(ui('条目列表'), () => openProjectEntries(project.id), 'kbl-text'), libraryMoreButton(project));
      foot.append(readBtn, rightActs);
      card.append(foot);
      return card;
    }

    function drawProjects() {
      const query = libraryProjectQuery.trim().toLocaleLowerCase();
      let matches = null;
      let directMatches = null;
      if (query) {
        matches = new Set();
        directMatches = new Set();
        const addDescendants = id => {
          for (const child of children.get(id) || []) {
            if (!matches.has(child.id)) {
              matches.add(child.id);
              addDescendants(child.id);
            }
          }
        };
        for (const project of projects) {
          if (![project.name, project.english_name].some(v => v && v.toLocaleLowerCase().includes(query))) continue;
          directMatches.add(project.id);
          let ancestor = project;
          while (ancestor && !matches.has(ancestor.id)) {
            matches.add(ancestor.id);
            ancestor = byId.get(ancestor.parent_id);
          }
          addDescendants(project.id);
        }
      }
      groupsHost.replaceChildren();
      const visited = new Set();
      const roots = (children.get('') || []).filter(p => !matches || matches.has(p.id));
      const standalone = [];
      for (const rootProj of roots) {
        const kids = (children.get(rootProj.id) || []).filter(p => !matches || matches.has(p.id));
        if (kids.length) {
          visited.add(rootProj.id);
          const group = el('section', '', 'kbl-mono-group');
          const ghead = el('div', '', 'kbl-mono-group-head');
          const gtitle = el('div', '', 'kbl-mono-group-title');
          gtitle.append(el('h2', rootProj.name), el('span', I.message('{0} 条目', projectStats(rootProj).entries)));
          const gacts = el('div', '', 'kbl-proj-actions');
          gacts.append(
            btn(ui('项目连读'), () => openMonograph(rootProj.id), 'kbl-text'),
            btn(ui('条目列表'), () => openProjectEntries(rootProj.id), 'kbl-text'),
            libraryMoreButton(rootProj),
          );
          ghead.append(gtitle, gacts);
          const cards = el('div', '', 'kbl-mono-cards');
          for (const kid of kids) cards.append(buildMonoCard(kid, matches, directMatches, visited));
          group.append(ghead, cards);
          groupsHost.append(group);
        } else {
          standalone.push(rootProj);
        }
      }
      if (standalone.length) {
        const group = el('section', '', 'kbl-mono-group');
        if (groupsHost.childElementCount) {
          const ghead = el('div', '', 'kbl-mono-group-head');
          const gtitle = el('div', '', 'kbl-mono-group-title');
          gtitle.append(el('h2', ui('专题与独立项目')));
          ghead.append(gtitle);
          group.append(ghead);
        }
        const cards = el('div', '', 'kbl-mono-cards');
        for (const p of standalone) cards.append(buildMonoCard(p, matches, directMatches, visited));
        group.append(cards);
        groupsHost.append(group);
      }
      if (!groupsHost.childElementCount) {
        groupsHost.append(el('p', query ? ui('未找到匹配的项目') : ui('暂无项目'), 'kb-quiet-empty'));
      }
    }

    const searchProjects = () => {
      libraryProjectQuery = input.value;
      drawProjects();
    };
    input.oninput = event => { if (!event.isComposing) searchProjects(); };
    input.oncompositionend = searchProjects;
    drawProjects();
    inner.append(header, searchBar, groupsHost);
    scroll.append(inner);
    container.replaceChildren(scroll);
  }



  function renderMonographReader(container, data) {
    disposeMonograph?.();
    disposeMonograph = null;
    const sections = [];
    for (const source of data.sections || []) {
      const entries = source.entries || [];
      if (!entries.length) continue;
      const catalogs = new Map(entries.filter(entry => entry.metadata?.card_catalog).map(entry => [entry.id, entry]));
      const chapters = new Map();
      for (const entry of entries) {
        const chapter = catalogs.get(entry.id) || catalogs.get(entry.metadata?.chapter_id);
        const id = chapter?.id || source.project.id;
        if (!chapters.has(id)) chapters.set(id, {
          id, name: chapter ? [chapter.code, cleanPlainTitle(chapter.title)].filter(Boolean).join(' · ') : source.project.name,
          entries: [],
        });
        chapters.get(id).entries.push(entry);
      }
      sections.push(...chapters.values());
    }
    let section = sections.find(item => item.entries.some(entry => entry.id === data.activeReadingId))
      || sections.find(item => item.id === data.activeChapterId)
      || sections[0];
    let current = section?.entries.find(entry => entry.id === data.activeReadingId) || section?.entries[0];
    const shell = el('div', '', 'kb-mono-shell kb-reader-volume');
    const bar = el('div', '', 'kb-mono-bar');
    const tools = el('div', '', 'kb-mono-bar-right');
    const tocToggle = btn(ui('目录'), () => {
      shell.classList.toggle('toc-shown');
      tocToggle.setAttribute('aria-expanded', String(shell.classList.contains('toc-shown')));
      if (shell.classList.contains('toc-shown')) search.focus();
      else book.querySelector('h1')?.focus({ preventScroll: true });
    }, 'secondary-button kb-volume-toc-toggle');
    tocToggle.setAttribute('aria-controls', 'kb-volume-toc');
    tocToggle.setAttribute('aria-expanded', 'false');
    const exportBtn = btn(ui('导出'), () => openMenu(exportBtn, [
      { label: ui('导出 .md'), action: async () => {
        const res = await api('kb/export-markdown', { project_id: data.project.id });
        downloadText(res.filename, res.markdown);
      } },
      { label: ui('存到文件库'), action: async () => {
        const res = await api('kb/export-to-file', { project_id: data.project.id, request_id: crypto.randomUUID() });
        notify(`${ui('已保存到文件库')} · ${res.filename}`, 'success');
      } },
    ]), 'kb-ghost-btn');
    const home = btn('← ' + ui('项目管理'), () => { monographState = null; renderShell(); }, 'kb-ghost-btn');
    tools.append(tocToggle, exportBtn);
    bar.append(home, el('strong', data.project.name, 'kb-mono-bar-title'), tools);

    const layout = el('div', '', 'kb-mono-layout');
    const toc = el('nav', '', 'kb-mono-toc');
    toc.id = 'kb-volume-toc';
    toc.setAttribute('aria-label', ui('项目目录'));
    const search = document.createElement('input');
    search.type = 'search';
    search.value = '';
    I.attribute(search, 'placeholder', ui('在本章查找'));
    I.attribute(search, 'aria-label', ui('在本章查找'));
    const tocHead = el('div', '', 'kb-volume-toc-head');
    const chapterSelect = el('select', '', 'kb-volume-chapter-select');
    for (const item of sections) chapterSelect.append(new Option(item.name, item.id));
    chapterSelect.setAttribute('aria-label', String(ui('章节')));
    chapterSelect.onchange = () => {
      const nextSection = sections.find(item => item.id === chapterSelect.value);
      if (nextSection) select(nextSection, nextSection.entries[0], false);
    };
    tocHead.append(el('h2', ui('项目目录')), chapterSelect, search);
    const chapterPicker = enhanceSelect(chapterSelect, {
      minWidth: 196,
      triggerClass: 'kb-picker-trigger kb-picker-full',
    });
    if (sections.length < 2) {
      chapterSelect.hidden = true;
      if (chapterPicker) chapterPicker.element.hidden = true;
    }
    const rows = el('div', '', 'kb-volume-toc-rows');
    const pager = el('div', '', 'kb-reader-list-pager');
    toc.append(tocHead, rows, pager);
    const bookScroll = el('div', '', 'kb-paper-scroll kb-mono-scroll');
    bookScroll.tabIndex = 0;
    const book = el('article', '', 'kb-reading-paper kb-mono-book');
    bookScroll.append(book);
    layout.append(toc, bookScroll);
    shell.append(bar, layout);
    container.replaceChildren(shell);
    if (!current) {
      data.activeChapterId = null;
      data.activeReadingId = null;
      book.append(el('h1', data.project.name, 'kb-article-title'), el('p', ui('该项目下尚未添加条目。')));
      toc.hidden = true;
      tocToggle.hidden = true;
      return;
    }

    let pageIdx = Math.floor(section.entries.indexOf(current) / readerPageSize);
    function select(nextSection, item, focusPaper = true) {
      section = nextSection;
      current = item;
      data.activeChapterId = section.id;
      data.activeReadingId = current.id;
      search.value = '';
      pageIdx = Math.floor(section.entries.indexOf(current) / readerPageSize);
      if (focusPaper) {
        shell.classList.remove('toc-shown');
        tocToggle.setAttribute('aria-expanded', 'false');
      }
      drawContents();
      drawPaper();
      bookScroll.scrollTop = 0;
      if (focusPaper) book.querySelector('h1')?.focus({ preventScroll: true });
      syncBreadcrumbs();
      recordReadingPosition();
    }

    function drawContents() {
      chapterSelect.value = section.id;
      chapterPicker?.sync();
      const term = search.value.trim().toLowerCase();
      const matches = term ? section.entries.filter(item =>
        [item.code, item.title, item.english_name].some(value => String(value || '').toLowerCase().includes(term))) : section.entries;
      const start = pageIdx * readerPageSize;
      const range = matches.slice(start, start + readerPageSize);
      rows.replaceChildren();
      for (const item of range) {
        const link = el('button', '', 'kb-toc-item' + (item.id === current.id ? ' is-active' : ''));
        link.type = 'button';
        link.title = cleanPlainTitle(item.title);
        if (item.id === current.id) link.setAttribute('aria-current', 'page');
        if (item.code) link.append(el('small', item.code, 'kb-toc-code'));
        link.append(mathEl('span', item.title, 'kb-toc-title'));
        link.onclick = () => select(section, item);
        rows.append(link);
      }
      if (!range.length) rows.append(el('p', ui('没有匹配的条目'), 'kb-quiet-empty'));
      const pageTo = delta => {
        pageIdx += delta;
        drawContents();
        rows.scrollTop = 0;
        (pager.querySelector(delta > 0 ? 'button:last-child:not(:disabled)' : 'button:first-child:not(:disabled)')
          || pager.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
      };
      const previous = btn('‹', () => pageTo(-1), 'kb-icon-btn');
      const next = btn('›', () => pageTo(1), 'kb-icon-btn');
      previous.setAttribute('aria-label', ui('上一页'));
      next.setAttribute('aria-label', ui('下一页'));
      previous.disabled = !pageIdx;
      next.disabled = start + readerPageSize >= matches.length;
      pager.hidden = matches.length <= readerPageSize;
      pager.replaceChildren(previous, el('span', (start + 1) + '–' + Math.min(start + readerPageSize, matches.length) + ' / ' + matches.length), next);
      if (!term) requestAnimationFrame(() => {
        if (!rows.isConnected || !rows.clientHeight) return;
        const row = rows.querySelector('.is-active');
        if (!row) return;
        const rowBounds = row.getBoundingClientRect(), bounds = rows.getBoundingClientRect();
        if (rowBounds.top < bounds.top || rowBounds.bottom > bounds.bottom) rows.scrollTop += rowBounds.top - bounds.top - rows.clientHeight / 2 + row.clientHeight / 2;
      });
    }
    search.oninput = () => { pageIdx = 0; drawContents(); };
    search.onkeydown = event => { if (event.key === 'Enter' && !event.isComposing) rows.querySelector('button')?.click(); };

    function neighbor(delta) {
      const offset = section.entries.indexOf(current) + delta;
      if (offset >= 0 && offset < section.entries.length) return [section, section.entries[offset]];
      const adjacent = sections[sections.indexOf(section) + delta];
      if (adjacent) return [adjacent, delta < 0 ? adjacent.entries.at(-1) : adjacent.entries[0]];
      return null;
    }

    function drawPaper() {
      book.replaceChildren();
      const head = el('header', '', 'kb-article-header');
      const line = el('div', '', 'kb-reader-id');
      line.append(el('span', KIND_META[current.kind]?.label || current.kind));
      if (current.code) line.append(el('span', current.code));
      const title = mathEl('h1', current.title, 'kb-article-title');
      title.tabIndex = -1;
      head.append(line, title);
      if (current.english_name) head.append(el('p', current.english_name, 'kb-article-subtitle'));
      const actions = el('div', '', 'kb-volume-reading-actions');
      actions.append(btn(ui('打开卡片'), () => openEntry(current.id).catch(err => notify(err.message)), 'kb-text-btn'),
        btn(ui('局部图谱'), () => openReadingGraph(current), 'kb-text-btn'));
      head.append(actions);
      book.append(head);
      if (current.summary) {
        const summary = el('div', '', 'kb-statement-box');
        R()?.renderInline(current.summary, summary, { resolveWikiLink, onWikiLinkClick });
        book.append(summary);
      }
      if (current.body) {
        const prose = el('div', '', 'kb-prose');
        renderRichText(current.body, prose, { idPrefix: 'mono-' + current.id });
        book.append(prose);
      }
      if (current.lean_code) {
        const lean = el('details', '', 'kb-mono-lean');
        const pre = document.createElement('pre'), code = document.createElement('code');
        R()?.highlightLeanCode(current.lean_code, code);
        pre.append(code);
        lean.append(el('summary', 'Lean 4 · ' + (LEAN_LABELS[current.lean_status] || current.lean_status)), pre);
        book.append(lean);
      }
      const nextBar = el('nav', '', 'kb-article-pager');
      for (const delta of [-1, 1]) {
        const target = neighbor(delta);
        if (!target) { nextBar.append(el('span')); continue; }
        const label = delta < 0 ? '← ' + ui('上一条') : ui('下一条') + ' →';
        const jump = btn('', () => select(...target), 'kb-pager-btn ' + (delta < 0 ? 'is-prev' : 'is-next'));
        jump.append(el('small', label), mathEl('strong', target[1].title));
        nextBar.append(jump);
      }
      book.append(nextBar);
    }
    data.activeChapterId = section.id;
    data.activeReadingId = current.id;
    drawContents();
    drawPaper();
  }

  // --- Knowledge graph ---
  function renderGraphTab(container) {
    const state = graphState;
    const graph = window.ShirosKnowledgeGraph.mount(container, {
      state, api, openLecture, projects: overview?.projects, kindLabels: KIND_META, relLabels: REL_LABELS,
      switchGraph(context, route) {
        graphState = { ...graphDefaults, context, route, lectureId: state.lectureId,
          occurrence: state.occurrence, id: state.id, showArrows: true };
        renderShell();
      },
      openEntry: id => openEntry(id).catch(error => notify(error.message)),
      addRelation: overview?.can_write === false ? null : entry => openRelationDialog(entry),
      renderTitle(title, element) {
        if (R()?.renderMathText) R().renderMathText(title, element);
        else element.textContent = title;
      },
      cleanTitle(title) {
        if (!title.includes('\\')) return cleanPlainTitle(title);
        const label = mathEl('span', title);
        for (const formula of label.querySelectorAll('.katex')) {
          const visible = formula.querySelector('.katex-html');
          if (visible) formula.replaceWith(visible.textContent);
        }
        return label.textContent;
      },
      sync(entry) {
        graphDetail = entry ? { entry } : null;
        syncBreadcrumbs();
      },
    });
    disposeGraph = graph.dispose;
    return graph.ready;
  }


  // Availability of prior runs is independent of loading an editor or its templates.
  async function loadEditorTab(kind, container, retry) {
    const [status, runs] = await Promise.allSettled([
      api(kind + '/status', {}), api(kind + '/runs', { limit: 25 }),
    ]);
    if (activeTab !== kind || !container.isConnected || root.classList.contains('hidden')) return;
    if (status.status === 'rejected') {
      const fallback = el('div', ui('工作台暂时不可用。'), 'kb-quiet-empty');
      fallback.setAttribute('role', 'alert');
      fallback.append(btn(ui('重试'), () => retry(container)));
      container.replaceChildren(fallback);
      return;
    }
    if (runs.status === 'rejected') notify(ui('运行记录暂时不可用，仍可编辑。'));
    return [status.value, runs.status === 'fulfilled' ? runs.value : {items: []}];
  }

  // --- Lean 4 Workbench Tab ---
  async function renderLeanTab(container) {
    if (!leanInfo?.templates) {
      container.replaceChildren(el('div', ui('正在准备 Lean 4 工作台…'), 'kb-quiet-empty'));
    }
    const loaded = await loadEditorTab('lean', container, renderLeanTab);
    if (!loaded) return;
    const [statusRes, runsRes] = loaded;
    if (activeTab !== 'lean' || root.classList.contains('hidden')) return;
    leanInfo = statusRes;
    leanState.runs = runsRes.items || [];
    updateHeaderLeanIndicator();
    window.ShirosKBLean?.render(container, {
      api, notify, dialog, field, fillOptions, el, btn,
      leanInfo, leanState, leanLabels: LEAN_LABELS,
      getEntries: getGlobalIndex,
      onWorkspaceChanged: () => { persistEnvPrefs(); updateHeaderLeanIndicator(); },
      onRefreshLean: async () => {
        leanInfo = await api('lean/status', { refresh: true });
        updateHeaderLeanIndicator();
        renderLeanTab(container);
      },
      onEntryUpdated: async entryId => {
        if (selectedEntryId === entryId) selectedDetail = await api('kb/entry-detail', { id: entryId });
      },
    });
  }

  // --- Python Research Lab Tab ---
  async function renderPythonTab(container) {
    if (!pyInfo?.templates) {
      container.replaceChildren(el('div', ui('正在准备 Python 实验台…'), 'kb-quiet-empty'));
    }
    const loaded = await loadEditorTab('python', container, renderPythonTab);
    if (!loaded) return;
    const [statusRes, runsRes] = loaded;
    if (activeTab !== 'python' || root.classList.contains('hidden')) return;
    pyInfo = statusRes;
    if (!pyState.env && pyInfo?.default_env) pyState.env = pyInfo.default_env;
    pyState.runs = runsRes.items || [];
    updateHeaderLeanIndicator();
    window.ShirosKBPython?.render(container, {
      api, notify, dialog, field, fillOptions, el, btn,
      pyInfo, pyState,
      onEnvChanged: () => { persistEnvPrefs(); updateHeaderLeanIndicator(); },
      onRefreshInfo: async () => {
        pyInfo = await api('python/status', { refresh: true });
        updateHeaderLeanIndicator();
        renderPythonTab(container);
      },
    });
  }

  const readingPositions = new Map();

  // --- Shell ---
  function renderShell({ resetReading = false } = {}) {
    const selectors = ['.kbl-main', '.kb-catalog-scroll', '.kb-entry-list', '.kb-paper-scroll', '.kb-projects-scroll', '.kb-inspector'];
    for (const selector of selectors) {
      const pane = root.querySelector(selector);
      if (pane?.clientHeight) paneScroll.set(selector, pane.scrollTop);
    }
    const previousPaper = root.querySelector('.kb-paper-scroll');
    if (root.dataset.readingId && previousPaper) {
      readingPositions.delete(root.dataset.readingId);
      readingPositions.set(root.dataset.readingId, previousPaper.scrollTop);
      if (readingPositions.size > 80) readingPositions.delete(readingPositions.keys().next().value);
    }
    const readingId = activeTab === 'entries' && !editorMode ? selectedDetail?.entry.id || '' : '';
    if (resetReading || root.dataset.readingId !== readingId) {
      paneScroll.set('.kb-paper-scroll', readingPositions.get(readingId) || 0);
    }
    root.dataset.readingId = readingId;
    const focused = document.activeElement;
    const searchSelection = focused?.id === 'kb-search-input'
      ? [focused.selectionStart, focused.selectionEnd] : null;
    const focusedTab = focused?.dataset.kbTab;
    const focusedEntry = focused?.dataset.entryId;
    const focusedProject = focused?.matches('.kbl-domain-pill,.kbl-sub-chip,.kbl-scope-back');
    const shelfOpen = root.querySelector('.kbl-shelf-toggle')?.getAttribute('aria-expanded') === 'true';
    closePopup();
    clearPickers();
    disposeGraph?.();
    disposeGraph = null;
    disposeShirLean?.();
    disposeShirLean = null;
    disposeMonograph?.();
    disposeMonograph = null;
    lectureView?.dispose();
    lectureView = null;
    root.replaceChildren();

    const frame = el('div', '', 'kb-shell-frame');
    const rail = el('header', '', 'kb-shell-rail');
    const navTabs = el('nav', '', 'kb-nav-tabs');
    I.attribute(navTabs, 'aria-label', ui('学术导航'));
    const toolActive = ['shirlean', 'lean', 'python'].includes(activeTab);
    const icons = {
      entries: 'M4 5h16M4 12h16M4 19h10',
      lectures: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
      projects: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5v-13ZM8 7h8M8 11h6',
      graph: 'M7 8l10 6M7 9v6m3 2 6-2 M4 5h5v5H4z M4.5 15h5v5h-5z M16 12h5v5h-5z',
      shirlean: 'M4 9Q11 0 20 9m-5 0h5V4M4 15q7 9 16 0m-5 0h5v5M4 12h12m-3-3 3 3-3 3',
      lean: 'M9 12l2 2 4-4m6 2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
      python: 'm8 6-6 6 6 6m8-12 6 6-6 6m-3-14-2 16',
      create: 'M12 5v14M5 12h14',
    };
    const makeNavTab = (key, label, fullLabel, current) => {
      const b = el('button');
      b.type = 'button';
      b.dataset.kbTab = key;
      b.id = 'kb-tab-' + key;
      I.attribute(b, 'aria-label', ui(fullLabel));
      I.attribute(b, 'title', ui(fullLabel));
      if (current) b.setAttribute('aria-current', 'page');
      const icon = svgEl('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
      icon.append(svgEl('path', { d: icons[key] }));
      b.append(icon, el('span', ui(label)));
      navTabs.append(b);
      return b;
    };
    for (const [key, short] of [['entries', '知识池'], ['lectures', '讲义'], ['projects', '项目'], ['graph', '知识图谱'], ['shirlean', 'ShirLean'], ['lean', 'Lean 4'], ['python', 'Python']]) {
      const tab = makeNavTab(key, short, kbTabs[key] || short, key === activeTab);
      tab.onclick = () => {
        if (key === 'entries') return openProjectEntries(null);
        if (key === 'lectures') return openLecture();
        if (key === 'projects' && key === activeTab && monographState) {
          monographState = null; renderShell(); return;
        }
        if (key === 'graph') {
          if (editorMode && !leaveEditor()) return;
          graphState = { ...graphDefaults, mode: 'global' }; graphDetail = null;
          if (key === activeTab) { renderShell(); return; }
        }
        switchTab(key);
      };
    }

    navTabs.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const tabs = [...navTabs.querySelectorAll('button')];
      const i = tabs.indexOf(event.target);
      if (i < 0) return;
      const next = {ArrowRight:i+1, ArrowLeft:i-1, Home:0, End:tabs.length-1}[event.key];
      if (!Number.isInteger(next)) return;
      event.preventDefault();
      tabs[(next + tabs.length) % tabs.length].focus();
    });
    const navActions = el('div', '', 'kb-nav-actions');
    const statusIndicator = document.createElement('button');
    statusIndicator.type = 'button';
    statusIndicator.className = 'kb-lean-status-dot kb-env-switcher';
    statusIndicator.dataset.ok = String(Boolean(leanInfo?.available));
    statusIndicator.setAttribute('aria-haspopup', 'menu');
    statusIndicator.setAttribute('aria-label', String(ui('切换 Lean 环境')));
    statusIndicator.append(el('i'), el('span', 'Lean 4', 'kb-env-pill-label'), el('span', '▾', 'kb-env-caret'));
    statusIndicator.onclick = ev => { ev.stopPropagation(); openLeanEnvMenu(statusIndicator); };
    if (activeTab === 'lean') navActions.append(statusIndicator);

    const pyIndicator = document.createElement('button');
    pyIndicator.type = 'button';
    pyIndicator.className = 'kb-lean-status-dot kb-py-status-dot kb-env-switcher';
    pyIndicator.dataset.ok = String(Boolean(pyInfo?.available));
    pyIndicator.setAttribute('aria-haspopup', 'menu');
    pyIndicator.setAttribute('aria-label', String(ui('切换 Python 环境')));
    pyIndicator.append(el('i'), el('span', 'Python', 'kb-env-pill-label'), el('span', '▾', 'kb-env-caret'));
    pyIndicator.onclick = ev => { ev.stopPropagation(); openPythonEnvMenu(pyIndicator); };
    if (activeTab === 'python') navActions.append(pyIndicator);

    const newBtn = el('button', '', 'kb-shell-create');
    newBtn.type = 'button';
    newBtn.id = 'kb-tab-create';
    newBtn.dataset.kbTab = 'create';
    newBtn.setAttribute('aria-haspopup', 'menu');
    I.attribute(newBtn, 'aria-label', ui('＋ 新建条目'));
    I.attribute(newBtn, 'title', ui('＋ 新建条目'));
    const createIcon = svgEl('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
    createIcon.append(svgEl('path', { d: icons.create }));
    newBtn.append(createIcon, el('span', ui('新建')));
    newBtn.onclick = ev => {
      ev.stopPropagation();
      openMenu(newBtn, [
        ...['definition', 'axiom', 'claim', 'proposition', 'theorem', 'lemma', 'corollary', 'proof'].map(kind => ({
          label: KIND_META[kind].label, action: () => startInlineEditor(null, formalCard(kind)),
        })),
        { label: '全局约定', action: () => startInlineEditor(null, { ...ENTRY_STARTERS.blank, kind: 'convention' }) },
        { label: '文献 / 精读笔记', sub: '含作者、arXiv / DOI 与 BibTeX', action: () => startInlineEditor(null, ENTRY_STARTERS.paper) },
        { label: '工作方案 / 决策', sub: '含架构说明、决策状态与任务清单', action: () => startInlineEditor(null, ENTRY_STARTERS.design_doc) },
        '---',
        { label: '空白条目', action: () => startInlineEditor(null, ENTRY_STARTERS.blank) },
        { label: ui('＋ 新建项目'), action: () => openProjectDialog() },
      ]);
    };
    if (activeTab !== 'lectures') navActions.append(newBtn);
    rail.append(navTabs, navActions);

    const panel = el('div', '', 'kb-panel');
    panel.id = 'kb-active-panel';
    panel.setAttribute('role', 'region');
    I.attribute(panel, 'aria-label', ui(kbTabs[activeTab]));
    const content = el('div', '', 'kb-shell-content' + (toolActive ? ' is-tool' : ''));
    content.append(panel);
    frame.append(rail, content);
    root.append(frame);
    updateHeaderLeanIndicator();
    if (activeTab !== 'projects') syncBreadcrumbs();

    let panelReady;
    if (activeTab === 'entries') renderEntriesTab(panel);
    else {
      wasShowingAcadHero = false;
      if (activeTab === 'lectures') panelReady = renderLectures(panel);
      else if (activeTab === 'projects') renderProjectsTab(panel);
      else if (activeTab === 'graph') panelReady = renderGraphTab(panel).catch(e => notify(e.message));
      else if (activeTab === 'shirlean') {
        panelReady = import('./shirlean/studio.mjs').then(({ mount }) => {
          if (panel.isConnected && activeTab === 'shirlean' && !root.classList.contains('hidden')) {
            disposeShirLean = mount(panel);
          }
        }).catch(e => {
          if (panel.isConnected) panel.replaceChildren(el('div', ui('无法载入 ShirLean'), 'kb-quiet-empty'));
          notify(e.message);
        });
      }
      else if (activeTab === 'lean') renderLeanTab(panel).catch(e => notify(e.message));
      else if (activeTab === 'python') renderPythonTab(panel).catch(e => notify(e.message));
    }
    if (activeTab === 'projects') syncBreadcrumbs();

    for (const selector of selectors) {
      const pane = root.querySelector(selector);
      if (pane) pane.scrollTop = paneScroll.get(selector) || 0;
    }
    if (shelfOpen) root.querySelector('.kbl-shelf-toggle')?.setAttribute('aria-expanded', 'true');
    if (searchSelection) {
      const search = root.querySelector('#kb-search-input');
      search?.focus({ preventScroll: true });
      search?.setSelectionRange(...searchSelection);
    } else if (focusedTab) {
      root.querySelector(`#kb-tab-${activeTab}`)?.focus({ preventScroll: true });
    } else if (focusedProject) {
      const current = root.querySelector('.kbl-shelf [aria-current="page"]');
      (current?.getClientRects().length ? current : root.querySelector('.kbl-shelf-toggle'))?.focus({ preventScroll: true });
    } else if (focusedEntry) {
      const row = [...root.querySelectorAll('[data-entry-id]')].find(n => n.dataset.entryId === focusedEntry);
      if (row?.getClientRects().length) row.focus({ preventScroll: true });
    }
    const activeButton = navTabs.querySelector('[aria-current="page"]');
    if (activeButton && navTabs.scrollWidth > navTabs.clientWidth) {
      activeButton.scrollIntoView({block:'nearest', inline:'nearest'});
    }
    recordReadingPosition();
    return panelReady;
  }

  function leaveEditor() {
    if (lectureView && !lectureView.canLeave()) return false;
    if (editorMode?.saving) return false;
    if (editorMode?.dirty && !confirm(String(ui('有未保存的修改，确定放弃编辑？')))) return false;
    if (editorMode) editorMode.closed = true;
    editorMode = null;
    return true;
  }

  function switchTab(tab) {
    if (tab === activeTab || !leaveEditor()) return;
    detailRequest?.abort();
    monographRequest?.abort();
    listRequest?.abort();
    clearTimeout(searchTimer);
    activeTab = tab;
    if (tab !== 'projects') monographState = null;
    renderShell();
    if (tab === 'projects' && !overview) loadAll({ invalidate: false });
  }

  async function openEntry(id, { focusPaper = false } = {}) {
    if (!leaveEditor()) return;
    mobileReading = true;
    activeTab = 'entries';
    monographState = null;
    monographRequest?.abort();
    await Promise.all([
      loadEntryDetail(id), loadEntries({ reader: true, render: false }),
      overview ? null : refreshMetadata(workspaceRequest.signal),
    ]);
    if ((focusPaper || root.clientWidth <= 680) && selectedEntryId === id) {
      const target = root.querySelector('.kb-article-title') || root.querySelector('.kb-paper-scroll');
      if (target) {
        if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
        target.focus({ preventScroll: true });
      }
    }
  }

  async function loadEntryDetail(id) {
    detailRequest?.abort();
    const request = detailRequest = new AbortController();
    try {
      const detail = await api('kb/entry-detail', { id }, request.signal);
      if (request.signal.aborted) return;
      const changed = selectedDetail?.entry.id !== id;
      selectedEntryId = id;
      selectedDetail = detail;
      if (activeTab === 'entries') {
        if (!editorMode) {
          if (overview && !overview.shortcuts?.some(item => item.id === id)) {
            overview.shortcuts = [...(overview.shortcuts || []).filter(item => item.kind === 'convention'), detail.entry];
          }
          try { sessionStorage.setItem(lastReadKey, id); } catch { /* storage unavailable */ }
        }
        renderShell({ resetReading: changed });
      }
    } catch (error) {
      if (!request.signal.aborted) throw error;
    }
  }

  function listPayload() {
    return {
      project_id: filters.project_id,
      include_subprojects: true,
      lean_status: filters.lean_status || null,
      tag: filters.tag,
      axiom_system: filters.axiom_system,
      query: filters.query.trim(),
      sort: filters.sort,
      limit: 60,
    };
  }

  function currentListKey(reader) {
    return JSON.stringify([reader, filters]);
  }

  async function getGlobalIndex(signal = workspaceRequest.signal) {
    if (allEntriesIndex.length) return allEntriesIndex;
    let result;
    try { result = await api('kb/entry-index', { sort: 'code' }, signal); }
    catch (error) { if (signal.aborted) return null; throw error; }
    if (signal?.aborted || root.classList.contains('hidden')) return null;
    allEntriesIndex = result.items;
    return allEntriesIndex;
  }

  async function loadEntries({ listOnly = false, render = true, append = false, reader = Boolean(selectedEntryId || editorMode) } = {}) {
    clearTimeout(searchTimer);
    const key = currentListKey(reader);
    if (append && entriesKey !== key) append = false;
    if (entriesLoaded && entriesKey === key && !append) return;
    listRequest?.abort();
    const request = listRequest = new AbortController();
    try {
      const payload = listPayload();
      const global = !payload.project_id && !payload.lean_status && !payload.tag && !payload.axiom_system && !payload.query && payload.sort === 'code';
      let result;
      if (reader) {
        const [index, scoped] = await Promise.all([
          getGlobalIndex(request.signal),
          global ? null : api('kb/entry-index', payload, request.signal),
        ]);
        result = scoped || { items: index };
      } else {
        result = await api('kb/catalog-page', {
          ...payload, offset: append ? entries.length : 0,
          catalog_group: filters.group, rank_matches: !filters.explicit_search_sort,
        }, request.signal);
      }
      if (request.signal.aborted || key !== currentListKey(reader) || !result.items) return;
      entries = append ? entries.concat(result.items) : result.items;
      entriesKey = key;
      entriesLoaded = true;
      if (!reader) catalogTotal = result.total;
      if ((!render && !selectedDetail) || activeTab !== 'entries' || root.classList.contains('hidden')) return;
      if (listOnly) {
        const list = root.querySelector('.kb-entry-list');
        const grid = root.querySelector('.kb-catalog-grid');
        if (list) {
          renderEntryList(list);
          list.scrollTop = 0;
          syncBreadcrumbs();
          return;
        }
        if (grid) {
          const activeProj = filters.project_id ? (overview?.projects || []).find(p => p.id === filters.project_id) : null;
          renderCatalogCards(grid, activeProj);
          if (!append && !filters.query) window.ShirosWorkspaceMotion?.reveal(grid);
          syncBreadcrumbs();
          return;
        }
      }
      renderShell();
      if (!reader && !append && !filters.query) window.ShirosWorkspaceMotion?.reveal(root.querySelector('.kbl-list'));
    } catch (error) {
      if (!request.signal.aborted) notify(error.message);
    }
  }

  function clearSelection() {
    detailRequest?.abort();
    selectedEntryId = null;
    selectedDetail = null;
    mobileReading = false;
    inspectorOpen = false;
  }

  async function openProjectEntries(id) {
    if (!leaveEditor()) return;
    const moveShelf = filters.project_id !== id && window.ShirosWorkspaceMotion?.project(root);
    wasShowingAcadHero = false;
    activeTab = 'entries';
    monographState = null;
    monographRequest?.abort();
    clearSelection();
    filters = { ...defaultFilters, project_id: id };
    entries = [];
    entriesLoaded = false;
    renderShell({ resetReading: true });
    if (moveShelf) moveShelf();
    // Keep the current catalog, focus and in-flight selection animation.
    // Only the result count and rows need replacing when this request resolves.
    if (overview) await loadEntries({ listOnly: true });
    else await loadAll({ invalidate: false });
  }

  async function openMonograph(id, selection = {}) {
    monographRequest?.abort();
    const request = monographRequest = new AbortController();
    try {
      const detail = await api('kb/project-monograph', { id }, request.signal);
      if (request.signal.aborted || activeTab !== 'projects' || root.classList.contains('hidden')) return;
      monographState = { ...detail, activeChapterId: selection.chapterId || null, activeReadingId: selection.readingId || null };
      renderShell({ resetReading: true });
    } catch (error) {
      if (!request.signal.aborted) throw error;
    }
  }

  async function loadAll({ invalidate = true } = {}) {
    overviewRequest?.abort();
    const request = overviewRequest = new AbortController();
    if (invalidate) {
      entriesLoaded = false;
      allEntriesIndex = [];
    }
    const id = selectedEntryId;
    await Promise.all([
      activeTab === 'entries' ? loadEntries({ render: !(id && !selectedDetail) }) : null,
      activeTab === 'entries' && id ? loadEntryDetail(id) : null,
      refreshMetadata(request.signal),
    ]);
  }

  async function refreshMetadata(signal) {
    try {
      let id;
      try { id = sessionStorage.getItem(lastReadKey); } catch { /* storage unavailable */ }
      const resume = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id || '') ? id : null;
      const summary = await api('kb/catalog-metadata', { id: resume }, signal);
      if (signal.aborted) return;
      overview = summary;
      if (activeTab === 'projects' && !monographState) renderShell();
      if (activeTab === 'entries' && !editorMode && document.activeElement?.id !== 'kb-search-input') renderShell();
      else if (activeTab === 'entries' && !editorMode) root.querySelector('.kbl-library')?.dispatchEvent(new Event('kb-library-metadata'));
    } catch (error) {
      if (!signal.aborted) notify(error.message);
    }
  }

  // Keyboard shortcuts while KB view is active
  document.addEventListener('keydown', ev => {
    if (root.classList.contains('hidden')) return;
    if (ev.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName)) return;
    if (ev.key === '/' && activeTab === 'entries') {
      ev.preventDefault();
      document.getElementById('kb-search-input')?.focus();
    } else if (ev.key === 'e' && activeTab === 'entries' && selectedDetail && !editorMode) {
      ev.preventDefault();
      startInlineEditor(selectedDetail.entry);
    } else if (ev.key === 'n' && activeTab === 'entries' && !editorMode) {
      ev.preventDefault();
      startInlineEditor(null, ENTRY_STARTERS.blank);
    } else if (ev.key === 'Escape' && activePopup) {
      closePopup();
    }
  });

  async function openWorkspace(target = {}) {
    if ((lectureView || (editorMode && target.draft !== editorMode)) && !leaveEditor()) return false;
    if (target.tab === 'lectures') lectureState = { id: target.lectureId, position: target.position };
    wasShowingAcadHero = false;
    workspaceRequest.abort();
    const session = workspaceRequest = new AbortController();
    if (target.root || target.graph) {
      graphState = { ...graphDefaults, ...target.graph };
      graphDetail = null;
    }
    const nextFilters = target.root || target.filters ? { ...defaultFilters, ...target.filters } : filters;
    const reuseEntries = entriesLoaded && JSON.stringify(nextFilters) === JSON.stringify(filters);
    if (target.root || target.filters) {
      clearSelection();
      monographRequest?.abort();
      monographState = null;
      filters = nextFilters;
      editorMode = target.draft && !target.draft.closed ? target.draft : null;
      if (!reuseEntries) { entries = []; entriesLoaded = false; }
    }
    activeTab = Object.hasOwn(kbTabs, target.tab) ? target.tab : target.root ? 'entries' : activeTab;
    if (target.entryId) {
      selectedEntryId = target.entryId;
      mobileReading = true;
    }
    if (activeTab === 'graph' && !overview) {
      await refreshMetadata(session.signal);
      if (session.signal.aborted || activeTab !== 'graph') return;
    }
    if (!target.entryId && !target.monographId) await renderShell();
    if (target.monographId) await openMonograph(target.monographId, target);
    if (session.signal.aborted || root.classList.contains('hidden')) return;
    if (!overview && ['entries', 'projects'].includes(activeTab)) await loadAll({ invalidate: false });
    else if (activeTab === 'entries') await Promise.all([
      loadEntries({ render: !target.entryId }),
      target.entryId ? loadEntryDetail(target.entryId) : null,
    ]);
  }

  document.addEventListener('shiros-kb-open', event => {
    const pending = openWorkspace(event.detail || {}).catch(e => notify(e.message));
    event.waitUntil?.(pending);
  });

  document.addEventListener('shiros-kb-close', () => {
    workspaceRequest.abort();
    wasShowingAcadHero = false;
    clearTimeout(searchTimer);
    listRequest?.abort();
    detailRequest?.abort();
    overviewRequest?.abort();
    monographRequest?.abort();
    disposeGraph?.();
    disposeGraph = null;
    disposeShirLean?.();
    disposeShirLean = null;
    disposeMonograph?.();
    disposeMonograph = null;
    lectureView?.dispose();
    lectureView = null;
    clearPickers();
    window.ShirosKBPython?.revokeBlobs?.();
    closePopup();
  });

  document.addEventListener('shiros-locale-changed', () => {
    if (root.classList.contains('hidden') || editorMode || lectureView?.editing) return;
    renderShell();
  });

  window.ShirosKB = {
    canLeave: leaveEditor,
    openLeanFile(fileInfo, content) {
      if (window.ShirosKBLean?.allowReplace?.(leanState) === false) return false;
      if (fileInfo.truncated) {
        notify('源码不完整，请从 Lean 工作台的文件库入口载入完整文件。');
        return false;
      }
      leanState.code = content || '';
      leanState.title = fileInfo.filename || 'Proof.lean';
      leanState.file_id = fileInfo.id;
      leanState.file_revision = fileInfo.revision;
      leanState.kb_entry_id = null;
      leanState.kb_entry_title = '';
      leanState.lastResult = null;
      leanState.infoTab = 'diag';
      window.ShirosKBLean?.markOpened?.(leanState);
      if (fileInfo.draft) leanState.dirty = true;
      activeTab = 'lean';
      window.ShirosNavigation?.showView('kb', { tab: 'lean' });
    },
    openPythonFile(fileInfo, content) {
      if (window.ShirosKBPython?.allowReplace?.(pyState) === false) return false;
      pyState.code = content || '';
      pyState.title = fileInfo.filename || 'experiment.py';
      pyState.file_id = fileInfo.id;
      pyState.file_revision = fileInfo.revision;
      pyState.lastResult = null;
      pyState.infoTab = 'output';
      window.ShirosKBPython?.markOpened?.(pyState);
      if (fileInfo.draft) pyState.savedCode = '';
      activeTab = 'python';
      window.ShirosNavigation?.showView('kb', { tab: 'python' });
    },
  };
})();
