/* Production is strictly read-only. Mutating mode requires the independently verified restored-test session. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.SHIROS_PLAYWRIGHT || 'playwright');
const production = process.argv.includes('--production');
const sessionFile = production ? '.local/browser-session/session.json' : '.local/music-ui-isolated-session.json';
const session = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
if (!production) {
  assert.equal(session.database, 'shiros_restore_music0719_test');
  assert.equal(session.isolated_test, true);
  assert.notEqual(session.port, 8001);
}
const base = 'http://127.0.0.1:' + session.port;
const headers = { 'Content-Type': 'application/json', 'X-Shiros-Token': session.token };
const reads = new Set(['list', 'detail', 'relation-context', 'profile-sections', 'relation-options', 'taxonomy', 'image-read', 'stats', 'listening', 'browse-context', 'merge-preview', 'history-list']);
const owned = new Set(), timings = [], mutations = [], pageErrors = [], violations = [], wire = [];
const prefix = 'Synthetic UI ' + Date.now().toString(36);
function guard(action, body) {
  if (reads.has(action)) return;
  assert(!production, 'production write blocked: ' + action);
  if (action === 'taxonomy-seed') return;
  if (action === 'save' && !body.id) {
    assert(body.object.title.startsWith(prefix), 'fixture title guard');
    for (const r of body.object.relations || []) assert(owned.has(r.object_id), 'fixture relation guard');
    for (const track of body.object.tracks || []) for (const r of track.relations || []) assert(owned.has(r.object_id), 'fixture track guard');
    return;
  }
  for (const id of [body.id, ...(body.object_ids || [])].filter(Boolean)) assert(owned.has(id), 'fixture ownership guard');
  assert(body.id || body.object_ids?.length, 'mutation must name fixture');
  for (const r of body.object?.relations || []) assert(owned.has(r.object_id), 'fixture relation guard');
}
async function call(action, body = {}) {
  guard(action, body);
  const started = Date.now();
  const response = await fetch(base + '/ui-api/music/' + action, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await response.json();
  timings.push({ action, ms: Date.now() - started, status: response.status,
    ...(action === 'list' ? { query: !!body.query, limit: body.limit, offset: body.offset || 0 } : {}) });
  assert(response.ok, action + ' ' + response.status + ' ' + JSON.stringify(data));
  if (!reads.has(action)) mutations.push(action);
  return data;
}
async function create(kind, label, extra = {}) {
  const item = (await call('save', { object: { kind, title: prefix + ' ' + label, ...extra } })).item;
  owned.add(item.id); for (const track of item.tracks || []) owned.add(track.id);
  return item;
}
async function update(action, item, fields) {
  const current = (await call('detail', { id: item.id })).item;
  return (await call(action, { id: current.id, revision: current.revision, ...fields })).item;
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const passed = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(18000);
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('request', request => {
      if (request.url().includes('/ui-api/music/')) wire.push({ action: request.url().split('/').pop(), body: request.postDataJSON() });
    });
    await page.addInitScript(() => {
      localStorage.setItem('shiros-locale', 'zh'); localStorage.setItem('shiros-music-browsing', 'page');
      window.__longTasks = []; try { new PerformanceObserver(list => window.__longTasks.push(...list.getEntries().map(e => Math.round(e.duration)))).observe({ entryTypes: ['longtask'] }); } catch (_) {}
    });
    await page.route('**/ui-api/**', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.pathname === '/ui-api/preferences/theme') return route.fulfill({ json: { theme: 'white' } });
      if (!url.pathname.startsWith('/ui-api/music/')) {
        if (['session', 'library', 'memories', 'tags', 'candidates', 'pending', 'summary'].includes(url.pathname.split('/').pop())) return route.continue();
        violations.push('unexpected nonmusic API ' + url.pathname); return route.fulfill({ status: 403, json: { error: 'test.read_only' } });
      }
      const action = url.pathname.split('/').pop(), body = request.postDataJSON();
      if (action === 'taxonomy-seed') return route.fulfill({ json: { seeded: 0 } });
      try { guard(action, body); } catch (error) { violations.push(error.message); return route.fulfill({ status: 403, json: { error: 'test.scope_guard' } }); }
      return route.continue();
    });
    const navigate = async item => {
      const library = ['group', 'person', 'organization'].includes(item.kind) ? 'people' : item.kind === 'work' ? 'work' : 'recording';
      await page.locator('[data-library=' + library + ']').click();
      await page.evaluate(kind => { const select = document.querySelector('#music-kind'); select.value = kind; select.dispatchEvent(new Event('change')); }, item.kind);
      await page.locator('#music-search').fill(item.title);
      const card = page.locator('.music-card[data-music-id="' + item.id + '"]');
      await card.waitFor(); await card.click();
      await page.waitForFunction(() => !document.querySelector('.music-profile-page').hasAttribute('aria-busy') &&
        !!document.querySelector('.music-profile-more,.music-details-link'));
      await page.locator('.music-profile-more,.music-details-link').first().click();
      await page.locator('#music-detail .music-lifecycle').waitFor();
    };
    const beginMerge = async (source, target) => {
      await navigate(source);
      await page.locator('#music-detail .music-lifecycle-actions button').first().click();
      const dialog = page.locator('dialog[open]').last();
      await dialog.getByLabel('查找目标档案', { exact: true }).fill(target.title);
      await dialog.locator('.music-merge-choice').filter({ hasText: target.title }).first().click();
      await dialog.getByLabel('合并原因', { exact: true }).fill('Synthetic final UI acceptance');
      return dialog;
    };
    const preview = async dialog => {
      const response = page.waitForResponse(r => r.url().endsWith('/merge-preview'));
      await dialog.getByRole('button', { name: '预览合并', exact: true }).click();
      const data = await (await response).json(); await dialog.locator('.music-merge-verdict').waitFor(); return data;
    };
    const commit = async dialog => {
      const response = page.waitForResponse(r => r.url().endsWith('/merge-commit'));
      await dialog.getByRole('button', { name: '确认合并', exact: true }).click();
      const result = await response; return { status: result.status(), data: await result.json(), body: result.request().postDataJSON() };
    };
    const health = await (await fetch(base + '/workbench-health')).json();
    const expectedVersion=fs.readFileSync(path.resolve(__dirname,'../pyproject.toml'),'utf8').match(/^version\s*=\s*"([^"]+)"/m)[1];
    assert.equal(health.version, expectedVersion);
    let taxonomy = (await call('taxonomy')).items;
    if (!production && !taxonomy.some(node => node.name === '合唱团' && !node.derived_only)) { await call('taxonomy-seed'); taxonomy = (await call('taxonomy')).items; }
    for (const name of ['乐团', '乐队', '合唱团']) assert(taxonomy.some(node => node.namespace === 'identity' && node.name === name && !node.derived_only), 'manual preset ' + name);
    passed.push('three_manual_group_presets');

    await page.goto(base + '/#token=' + session.token);
    await page.locator('[data-view=music]').click();
    await page.locator('#music-grid .music-card').first().waitFor();
    if (production) {
      const sample = (await call('list', { kind: 'recording', root_recordings: true, limit: 24, offset: 0 })).items[0];
      const beforeLayout = wire.length;
      assert.equal(await page.locator('#music-layout,#music-browsing-cycle').count(),0);
      await page.locator('#music-classifications-toggle').click(); await page.waitForTimeout(150);
      assert.equal(wire.slice(beforeLayout).filter(row => row.action === 'list').length, 0);
      await page.locator('#music-classifications-toggle').click(); passed.push('classification_toggle_zero_list_requests');
      const card = page.locator('.music-card[data-music-id="' + sample.id + '"]');
      if (await card.count()) { await card.click(); await page.locator('.music-recording-hero').waitFor(); await page.waitForTimeout(500);
        const backStart = wire.length; await page.locator('.music-browse-heading button').first().click(); await page.waitForTimeout(200);
        assert.equal(wire.slice(backStart).filter(row => row.action === 'list' && row.body.root_recordings).length, 0); passed.push('cached_back_no_root_list_read'); }
      for (const view of ['featured', 'all']) {
        const rows = (await call('list', { kind: 'release', view, limit: 5 })).items;
        for (const row of rows) { const item = (await call('detail', { id: row.id })).item; assert.equal(row.rating,null); assert.equal(item.rating,null); assert.equal(row.legacy_rating,item.legacy_rating);
          assert.deepEqual(row.recording_ratings.map(r=>[r.id,r.rating,r.rating_scale]),item.recording_ratings.map(r=>[r.id,r.rating,r.rating_scale]));
          if (view === 'featured') assert(item.memberships.some(m => m.library === 'featured' && m.active)); }
      }
      passed.push('recording_scores_legacy_history_and_featured_consistency');
      const group = (await call('list', { kind: 'group', limit: 1 })).items[0];
      await navigate(group); await page.locator('#music-detail').getByRole('button', { name: '编辑资料', exact: true }).click();
      const editor = page.locator('.music-entry-dialog');
      for (const name of ['乐团', '乐队', '合唱团']) assert.equal(await editor.getByLabel(name, { exact: true }).count(), 1);
      assert.equal(await editor.locator('input[aria-label=吉他],input[aria-label=指挥],input[aria-label=厂牌]').count(), 0);
      await editor.getByRole('button', { name: '取消', exact: true }).click(); passed.push('group_editor_dynamic_classes_no_manual_roles');
      await page.locator('#music-detail .music-detail-heading button').click();
      await page.locator('[data-library=recording]').click();
      await page.evaluate(() => { const select = document.querySelector('#music-kind'); select.value = 'recording'; select.dispatchEvent(new Event('change')); });
      await page.locator('#music-search').fill(''); await page.waitForTimeout(650);
      const start = wire.length;
      for (let i = 0; i < 12; i++) { await page.evaluate(() => document.querySelector('.music-browser-scroll').scrollTop += 650); await page.waitForTimeout(200); }
      const pages = wire.slice(start).filter(row => row.action === 'list' && row.body.offset > 0);
      assert.equal(new Set(pages.map(row => JSON.stringify(row.body))).size, pages.length);
      assert((await page.locator('#music-grid .music-card').count()) > 24); passed.push('real_catalogue_progressive_scroll_no_duplicate_pages');
      await page.setViewportSize({ width: 390, height: 900 }); await page.waitForTimeout(200);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)); passed.push('mobile_no_horizontal_overflow');
      assert.equal(mutations.length, 0); assert.equal(wire.filter(row => !reads.has(row.action) && row.action !== 'taxonomy-seed').length, 0);
    } else {
      const work = await create('work', 'Work');
      const audio = await create('recording', 'Audio', { relations: [{ role: 'work', object_id: work.id }] });
      const releaseFields = position => ({ relations: [{ role: 'recording', object_id: audio.id }], tracks: [{ title: prefix + ' Track ' + position, disc: 1, position,
        relations: [{ role: 'recording', object_id: audio.id }, { role: 'work', object_id: work.id }] }] });
      let target = await create('release', 'Target', releaseFields(1));
      let source = await create('release', 'Source', releaseFields(2));
      source = await update('review', source, { rating: 6, rating_scale: 7, comment: 'Synthetic original UI review' });
      source = await update('membership', source, { library: 'featured', active: true, reason: 'Synthetic favourite' });
      source = await update('listen', source, { started_at: new Date().toISOString(), actual_seconds: 64, platform: 'synthetic-ui', source_event_id: prefix + source.id, event_kind: 'manual' });
      source = await update('source', source, { url: 'https://example.org/synthetic-ui', platform: 'synthetic-ui' });
      const image = fs.readFileSync(path.resolve(__dirname, '../src/shiros/apps/web/music-avatars/person.png')).toString('base64');
      target = await update('image-upload', target, { image_data: image, filename: prefix + '-target.png', image_credit: 'Synthetic target image' });
      source = await update('image-upload', source, { image_data: image, filename: prefix + '-source.png', image_credit: 'Synthetic source image' });
      let dialog = await beginMerge(source, target);
      const beforeConfirm = wire.filter(row => row.action === 'merge-commit').length;
      await dialog.getByRole('button', { name: '确认合并', exact: true }).click(); await page.waitForTimeout(150);
      assert.equal(wire.filter(row => row.action === 'merge-commit').length, beforeConfirm, 'preview is required');
      let plan = await preview(dialog);
      assert.equal(plan.blocking, false); assert(plan.preview.conflicts.some(c => c.code === 'music.merge_image_conflict' && !c.blocking));
      assert.equal(await dialog.locator('.music-merge-conflict.blocking').count(), 0); assert(!/移除其中一张/.test(await dialog.innerText()));
      let merged = await commit(dialog); assert.equal(merged.status, 200);
      assert.equal(merged.body.id, target.id); assert.deepEqual(merged.body.object_ids, [source.id]);
      assert.equal(merged.body.token, plan.token); assert.equal(merged.body.confirm, true);
      assert.deepEqual(merged.body.source_revisions, { [source.id]: plan.preview.sources[0].revision });
      await page.waitForFunction(() => !document.querySelector('dialog[open]'));
      const kept = (await call('detail', { id: target.id })).item;
      assert.equal(kept.rating, 6); assert(kept.reviews.some(r => r.comment === 'Synthetic original UI review'));
      assert(kept.memberships.some(m => m.library === 'featured' && m.active));
      assert(kept.listening.some(l => l.actual_seconds === 64)); assert(kept.sources.some(s => s.url === 'https://example.org/synthetic-ui'));
      assert.equal(kept.tracks.length, 2); assert.equal(kept.image_id, target.image_id);
      const old = (await call('detail', { id: source.id })).item; assert.equal(old.id, target.id); assert(old.lifecycle_redirect);
      assert((await call('merge-commit', merged.body)).duplicate); passed.push('real_ui_merge_token_revisions_history_images_tracks_redirect_idempotency');
      for (const view of ['featured', 'all']) { const rows = (await call('list', { kind: 'release', view, query: target.title, limit: 10 })).items; assert(rows.some(row => row.id === target.id && row.rating === kept.rating)); }
      passed.push('merged_rating_featured_list_detail_consistency');

      const blockedTarget = await create('group', 'Blocked target', { founded_on: '1900' });
      const blockedSource = await create('group', 'Blocked source', { founded_on: '2000' });
      dialog = await beginMerge(blockedSource, blockedTarget); plan = await preview(dialog); assert(plan.blocking);
      assert((await dialog.locator('.music-merge-conflict.blocking').count()) > 0);
      const blockedStart = wire.filter(row => row.action === 'merge-commit').length;
      await dialog.getByRole('button', { name: '确认合并', exact: true }).click(); await page.waitForTimeout(200);
      assert.equal(wire.filter(row => row.action === 'merge-commit').length, blockedStart);
      await dialog.getByRole('button', { name: '取消', exact: true }).click(); passed.push('blocking_identity_conflict_stops_ui_commit');

      const staleTarget = await create('group', 'Stale target'); const staleSource = await create('group', 'Stale source');
      dialog = await beginMerge(staleSource, staleTarget); await preview(dialog);
      await update('save', staleTarget, { object: { description: 'Synthetic concurrent edit' } });
      const stale = await commit(dialog); assert.equal(stale.status, 400); assert.equal(stale.data.error, 'music.merge_stale_preview');
      assert(await dialog.isVisible()); await preview(dialog); assert.equal((await commit(dialog)).status, 200);
      await page.waitForFunction(() => !document.querySelector('dialog[open]')); passed.push('stale_preview_rejected_and_repreview_commits');

      const choir = taxonomy.find(node => node.namespace === 'identity' && node.name === '合唱团' && !node.derived_only);
      let group = await create('group', 'Choir'); await navigate(group);
      await page.locator('#music-detail').getByRole('button', { name: '编辑资料', exact: true }).click();
      let editor = page.locator('.music-entry-dialog'); await editor.getByLabel('合唱团', { exact: true }).check();
      const saved = page.waitForResponse(r => r.url().endsWith('/save'));
      await editor.getByRole('button', { name: '保存档案', exact: true }).click(); assert.equal((await saved).status(), 200);
      await page.waitForFunction(() => !document.querySelector('.music-entry-dialog'));
      group = (await call('detail', { id: group.id })).item; assert(group.identities.some(i => i.id === choir.id && !i.derived));
      assert((await page.locator('#music-detail .music-identity-badges span').allTextContents()).some(text => text.includes('合唱团'))); passed.push('choir_dynamic_identity_save_roundtrip');
      await page.locator('#music-detail .music-lifecycle-actions button').nth(1).click(); dialog = page.locator('dialog[open]').last();
      await dialog.getByLabel('归档原因', { exact: true }).fill('Synthetic UI archive');
      const archived = page.waitForResponse(r => r.url().endsWith('/archive')); await dialog.getByRole('button', { name: '确认归档', exact: true }).click();
      assert.equal((await archived).status(), 200); await page.locator('.music-archive-recovery').waitFor();
      assert(!(await call('list', { kind: 'group', query: group.title })).items.some(i => i.id === group.id));
      await page.locator('.music-archive-recovery').getByRole('button', { name: '恢复归档', exact: true }).click(); dialog = page.locator('dialog[open]').last();
      await dialog.getByLabel('恢复原因', { exact: true }).fill('Synthetic UI restore');
      const restored = page.waitForResponse(r => r.url().endsWith('/unarchive')); await dialog.getByRole('button', { name: '确认恢复', exact: true }).click();
      assert.equal((await restored).status(), 200); await page.waitForFunction(() => !document.querySelector('.music-archive-recovery'));
      assert.equal((await call('detail', { id: group.id })).item.id, group.id); passed.push('real_ui_archive_unarchive_history_retained');
      const plain = await create('person', 'Delete'); await navigate(plain);
      await page.locator('#music-detail .music-lifecycle-actions button').nth(2).click(); dialog = page.locator('dialog[open]').last();
      assert.match(await dialog.innerText(), /删除标记/); assert(!/不可撤销|移除.*关联记录/.test(await dialog.innerText()));
      await dialog.getByLabel('删除原因', { exact: true }).fill('Synthetic UI delete');
      await dialog.locator('input').last().fill('删除'); const deleted = page.waitForResponse(r => r.url().endsWith('/delete'));
      await dialog.getByRole('button', { name: '确认删除', exact: true }).click(); const tombstone = await (await deleted).json();
      assert.equal(tombstone.deleted, 1); assert.equal(tombstone.history_retained, true);
      assert(!(await call('list', { kind: 'person', query: plain.title })).items.some(i => i.id === plain.id)); passed.push('real_ui_logical_delete_audit_tombstone');
    }
    assert.deepEqual(violations, []); assert.deepEqual(pageErrors, []);
    const result = { mode: production ? 'production-read-only' : 'restored-test-real-backend', port: session.port,
      database: production ? 'production (read only)' : session.database, passed, productionWrites: 0,
      fixtureIds: production ? 0 : owned.size, pageErrors, violations, timings,
      browser: await page.evaluate(() => ({ longTasks: window.__longTasks || [], cards: document.querySelectorAll('#music-grid .music-card').length })) };
    fs.writeFileSync(path.resolve(__dirname, '../.local/music-ui-final-' + (production ? 'production' : 'restore') + '.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ ...result, timings: undefined }));
  } finally { await browser.close(); }
})().catch(error => { console.error(String(error.stack || error).replace(/([#&]token=)[A-Za-z0-9_-]+/g, '$1[redacted]')); process.exitCode = 1; });
