/* Isolated synthetic preview of the actual knowledge module. No database or proxy. */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../src/shiros/apps/web');
const uid = n => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
const artTypes = ['music', 'literature', 'film', 'painting', 'sculpture', 'photography', 'architecture', 'stage'];
const sections = ['long_term', 'current', 'changes', 'exceptions', 'unfinished'];
const timestamp = '2026-10-24T10:24:00Z';
const prose = (revision, long = false) => Object.fromEntries(sections.map((key, i) => [key,
  Array.from({ length: long ? 28 : 1 }, (_, n) => `合成验收 · 修订 ${revision} · ${key} · 段落 ${n + 1}。这是用于检查阅读与滚动的虚构艺术档案综述，包含清楚的来源边界与未完成事项。${i === 0 && n === 0 ? ' <script>fixture</script>' : ''}`).join('\n\n')
]));
function fixtures(scenario = 'many') {
  const domains = Array.from({ length: 18 }, (_, n) => ({ id: uid(n + 1), name: n === 0 ? '艺术与阅读' : n === 1 ? '旧音乐领域' : `合成领域 ${n + 1}`, music: n === 1, art_types: n === 0 ? ['literature', 'film'] : n === 1 ? ['music'] : [] }));
  const versions = Array.from({ length: 64 }, (_, n) => ({ revision: 64 - n, created_at: timestamp, body: prose(64 - n, n === 0) }));
  const layers = domains.map((d, n) => ({ id: uid(100 + n), layer: 'L1', domain_key: d.id, revision: n === 2 ? 0 : n === 0 ? 64 : 1, stale: n === 2 || n === 3, version_count: n === 2 ? 0 : n === 0 ? 64 : 1, versions: n === 2 ? [] : n === 0 ? versions.slice(0, 20) : [{ revision: 1, created_at: timestamp, body: n === 3 ? null : prose(1) }], pending: null }));
  const jobs = [
    { id: uid(300), head_id: uid(100), state: 'awaiting_review', base_revision: 64, reason: 'manual', created_at: timestamp, updated_at: timestamp, can_delete: true },
    { id: uid(301), head_id: uid(103), state: 'awaiting_review', base_revision: 1, reason: 'manual', created_at: timestamp, updated_at: timestamp, can_delete: true },
    { id: uid(302), head_id: uid(102), state: 'queued', base_revision: 0, reason: 'manual', created_at: timestamp, updated_at: timestamp, can_delete: true },
    { id: uid(303), head_id: uid(101), state: 'published', base_revision: 0, reason: 'manual', created_at: timestamp, updated_at: timestamp, can_delete: true },
  ];
  layers[0].pending = { ...jobs[0], stale: false, preview: '合成待审草稿：保留修订差异、来源与未完成事项。' };
  layers[3].pending = { ...jobs[1], stale: true, preview: '' };
  layers[2].pending = { ...jobs[2], stale: false, preview: '' };
  if (scenario === 'empty') return { domains: [], layers: [], jobs: [], versions: [], tags: domains };
  if (scenario === 'core-empty') return { domains, layers: [{ id: uid(999), layer: 'L0', domain_key: 'global', revision: 0, stale: true, versions: [], version_count: 0, pending: null }, layers[1]], jobs: [], versions: [], tags: domains };
  if (scenario === 'core-history') return { domains, layers: [{ id: uid(999), layer: 'L0', domain_key: 'global', revision: 2, stale: true, versions: [{revision:2,created_at:timestamp,body:null},{revision:1,created_at:timestamp,body:null}], version_count: 2, pending: null }], jobs: [], versions: [], tags: domains };
  if (scenario === 'published') { layers[0].pending = null; return { domains, layers: layers.slice(0, 1), jobs: [], versions, tags: domains }; }
  if (scenario === 'stale') return { domains, layers: layers.slice(3, 4), jobs: jobs.slice(1, 2), versions: layers[3].versions, tags: domains };
  if (scenario === 'legacy') return { domains: domains.map(({art_types, ...d}) => d), layers, jobs, versions, tags: domains };
  return { domains, layers, jobs, versions, tags: domains };
}
const sessions = new Map();
const keep = new Set(['i18n.js', 'i18n-en.js', 'i18n-static.js', 'theme.js', 'feedback.js', 'scrollbars.js', 'ui-motion.js', 'knowledge.js']);
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<script\b[^>]*src="\/assets\/([^"/]+)"[^>]*><\/script>/g, (tag, file) => keep.has(file) ? tag : '').replace('</head>', `<script>
  const originalFetch = window.fetch.bind(window);
  window.fetch = (input, options = {}) => { const headers = new Headers(options.headers); headers.set('X-Preview-Case', new URLSearchParams(location.search).get('case') || 'many'); return originalFetch(input, {...options, headers}); };
  document.addEventListener('DOMContentLoaded', () => {
    for (const view of document.querySelectorAll('.view')) view.classList.add('hidden');
    document.querySelector('#knowledge-view').classList.remove('hidden');
    document.querySelector('#view-title').textContent = '维护 · 合成验收';
    document.querySelectorAll('[data-view]').forEach(n => n.classList.toggle('active', n.dataset.view === 'knowledge'));
    document.title = 'ShirOS · 合成综述验收';
    document.dispatchEvent(new Event('shiros-knowledge-open'));
  });
</script></head>`);
function createPreview() {
  const requests = [];
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const json = (value, status = 200) => { response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(value)); };
    if (request.method === 'GET' && url.pathname === '/') { response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); response.end(html); return; }
    if (url.pathname.startsWith('/assets/')) {
      const file = path.resolve(root, url.pathname.slice('/assets/'.length));
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { response.writeHead(404); response.end(); return; }
      response.setHeader('Content-Type', ({ '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' })[path.extname(file)] || 'application/octet-stream');
      fs.createReadStream(file).pipe(response); return;
    }
    let raw = ''; for await (const chunk of request) raw += chunk;
    let body; try { body = JSON.parse(raw || '{}'); } catch { return json({ error: 'preview.invalid_json' }, 400); }
    const scenario = request.headers['x-preview-case'] || 'many';
    if (!sessions.has(scenario)) sessions.set(scenario, fixtures(scenario));
    const data = sessions.get(scenario), action = url.pathname.split('/').pop();
    requests.push({ scenario, path: url.pathname, body });
    if (url.pathname === '/preview/requests') return json(requests);
    if (url.pathname === '/ui-api/preferences/theme') return json({ theme: 'white', saved: true });
    if (url.pathname === '/ui-api/tags') return json({ items: data.tags });
    if (!url.pathname.startsWith('/ui-api/knowledge/')) return json({ error: 'preview.no_proxy' }, 404);
    if (action === 'domains') return json({ items: data.domains, layers: data.layers, ...(scenario === 'legacy' ? {} : { art_types: artTypes }) });
    if (action === 'jobs') return json({ items: data.jobs.slice(body.offset || 0, (body.offset || 0) + (body.limit || 20)), total: data.jobs.length, capabilities: { delete_jobs: true } });
    if (action === 'versions') return json({ items: data.versions.slice(body.offset || 0, (body.offset || 0) + (body.limit || 20)), total: data.versions.length, stale: false, revision: 64 });
    if (action === 'evidence') {
      const job = data.jobs.find(x => x.id === body.id); if (!job) return json({ error: 'knowledge.job_not_found' }, 400);
      if (job.id === uid(301)) return json({ ...job, layer: 'L1', stale: true, draft: null });
      const allEvidence = Array.from({ length: 48 }, (_, n) => ({ id: uid(500 + n), title: `合成依据 ${n + 1}`, text: prose(1).long_term, owner: 'art' }));
      return json({ ...job, layer: 'L1', can_publish: true, stale: false, draft: job.state === 'queued' ? null : prose(65, true), items: allEvidence.slice(body.offset || 0, (body.offset || 0) + 20), total: allEvidence.length, progress: { cursor: 'synthetic' }, dependencies: [] });
    }
    if (action === 'domain-enable') {
      const current = data.domains.find(d => d.id === body.domain_id);
      if (current) { current.art_types = body.art_types || (body.music ? ['music'] : []); current.music = current.art_types.includes('music'); }
      return json({ enabled: true });
    }
    // QA can inspect review controls, but cannot publish even the fixture accidentally.
    return json({ error: 'preview.mutation_disabled' }, 409);
  });
  return { server, requests };
}
module.exports = { createPreview, fixtures, uid };
if (require.main === module) {
  const { server } = createPreview();
  server.listen(Number(process.env.SHIROS_SUMMARY_PREVIEW_PORT || 0), '127.0.0.1', () => {
    console.log(`Synthetic summary preview: http://127.0.0.1:${server.address().port}`);
  });
}
