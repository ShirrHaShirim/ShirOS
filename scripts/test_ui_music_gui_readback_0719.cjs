/* Final read-only GUI + real-API acceptance for the updated 8001 music workbench (v0.7.19).
   Production reads hit the live service; the lifecycle UI (merge / archive / delete) runs on
   route-synthesized responses so the production database records zero writes. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.SHIROS_PLAYWRIGHT || 'playwright');

const OUT = path.resolve(__dirname, '../.local/music-repair-0719');
const session = JSON.parse(fs.readFileSync('.local/browser-session/session.json', 'utf8'));
assert.equal(session.port, 8001, 'targets the updated 8001 workbench');
assert(!session.isolated_test, 'production read-only pass only');
const base = 'http://127.0.0.1:' + session.port;
const headers = { 'Content-Type': 'application/json', 'X-Shiros-Token': session.token };

const READS = new Set(['browse-context', 'catalog-candidates', 'catalog-tree', 'catalog-categories', 'list', 'relation-options', 'profile-sections', 'relation-context', 'detail', 'merge-preview', 'export', 'stats', 'listening', 'taxonomy', 'image-read', 'review-export', 'review-import-preview']);
const OLD = [
  ['person', '59cc26b2-336e-4c18-8107-582d4e409b44', 'a76376af-6fd0-455c-80cb-afe632b16b5c'],
  ['group', '6faff56b-cf89-4d13-a067-9683c1530b65', '3f25cdb2-e3d6-401b-ba56-a42ff7501513'],
  ['work', '7c277fda-da8d-4e36-beff-07ef248094c3', 'c9e427f1-74c7-4f07-8de4-73af690872d1'],
  ['organization', '05e70f20-2f9c-4591-9cad-c402e224ad73', '5b834c59-e094-4b25-921a-245a469af9f3'],
  ['recording', 'a37064b6-076e-4472-a002-719b531b9354', 'c10df058-71ce-42a5-a9b0-7d66f17025a7']
];
const CLASSES = {
  '乐团': { id: 'b500e7b3-8cbc-5e17-8a51-6123a36b0c46', count: 36 },
  '乐队': { id: '3e6f602f-3683-5881-b491-98c267f6decb', count: 9 },
  '合唱团': { id: '4b55d3e5-c68b-5ff3-a5ca-f2a12b47b0ce', count: 6 }
};
const AJA = { album: '59da7812-d86b-4c28-b137-919be2ab6e7b', song: 'c2462f0b-0ce9-4726-9e60-7edb3d23d60f' };

const timings = [], passed = [], pageErrors = [], intercepted = [], blocked = [], synthetic = [], uiReads = [];

async function call(action, body = {}) {
  assert(READS.has(action), 'read-only guard refused ' + action);
  const started = Date.now();
  const response = await fetch(base + '/ui-api/music/' + action, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await response.json();
  timings.push({ action, ms: Date.now() - started, status: response.status });
  assert(response.ok, action + ' -> ' + response.status + ' ' + JSON.stringify(data).slice(0, 200));
  return data;
}
const readRoute = async route => {
  const action = new URL(route.request().url()).pathname.split('/').pop();
  if (READS.has(action)) return route.continue();
  if (action === 'taxonomy-seed') { intercepted.push(action); return route.fulfill({ json: { seeded: 0 } }); }
  blocked.push(action);
  return route.fulfill({ status: 403, json: { error: 'test.read_only' } });
};
const navigate = async (page, item, library) => {
  await page.locator('#music-all-tags').click();
  await page.locator('[data-library=' + library + ']').click();
  await page.evaluate(kind => { const select = document.querySelector('#music-kind'); select.value = kind; select.dispatchEvent(new Event('change')); }, item.kind);
  await page.locator('#music-search').fill(item.title);
  const card = page.locator('.music-card[data-music-id="' + item.id + '"]');
  await card.waitFor(); await card.click();
  await page.waitForFunction(() => !document.querySelector('.music-profile-page').hasAttribute('aria-busy') && !!document.querySelector('.music-profile-more,.music-details-link'));
  const hero = await page.locator('.music-profile-page h2').first().innerText();
  await page.locator('.music-profile-more,.music-details-link').first().click();
  await page.locator('#music-detail .music-lifecycle').waitFor();
  return hero;
};

(async () => {
  const browser = await chromium.launch({ channel: process.env.SHIROS_BROWSER_CHANNEL || 'msedge', headless: true });
  try {
    const health = await (await fetch(base + '/workbench-health')).json();
    assert.equal(health.version, '0.7.19');
    assert.equal(health.service, 'ShirOS Workbench');
    passed.push('live_8001_health_v0.7.19');

    for (const [kind, oldId, target] of OLD) {
      const item = (await call('detail', { id: oldId })).item;
      assert.equal(item.id, target, kind + ' redirect target');
      assert(item.lifecycle_redirect, kind + ' redirect notice');
      assert.equal(item.lifecycle_redirect.action, 'merged');
      const list = await call('list', { kind, query: item.title, limit: 50 });
      assert(!list.items.some(row => row.id === oldId), kind + ' old id stays out of lists');
      assert(list.items.some(row => row.id === target), kind + ' target is listed');
    }
    passed.push('five_old_ids_redirect_to_survivors');

    const taxonomy = (await call('taxonomy')).items;
    for (const name of Object.keys(CLASSES)) {
      const node = taxonomy.find(n => n.namespace === 'identity' && n.name === name);
      assert(node && !node.derived_only, 'manual preset ' + name);
    }
    let classTotal = 0;
    for (const [name, meta] of Object.entries(CLASSES)) {
      const rows = await call('list', { kind: 'group', identity_id: meta.id, limit: 100 });
      assert.equal(rows.total, meta.count, name + ' membership');
      assert.equal(rows.items.length, meta.count, name + ' rows');
      for (const row of rows.items) assert.equal(row.kind, 'group', name + ' only groups');
      classTotal += rows.total;
    }
    assert.equal(classTotal, 51);
    assert.equal((await call('list', { kind: 'group', limit: 1 })).total, 51);
    passed.push('classification_36_orchestra_9_band_6_choir');

    const album = (await call('detail', { id: AJA.album })).item;
    const song = (await call('detail', { id: AJA.song })).item;
    assert.equal(album.kind, 'work'); assert.equal(song.kind, 'work');
    assert.equal(album.title, 'Aja'); assert.equal(song.title, 'Aja');
    assert.notEqual(album.id, song.id);
    assert(!album.lifecycle_redirect && !song.lifecycle_redirect);
    assert(album.child_works.length === 7, 'album keeps its seven child works');
    assert.equal(song.child_works.length, 0, 'song is not an album container');
    const ajaSearch = (await call('list', { kind: 'work', query: 'Aja', limit: 50 })).items;
    assert(ajaSearch.some(row => row.id === album.id) && ajaSearch.some(row => row.id === song.id));
    passed.push('aja_album_and_song_stay_independent');

    const scalar = ['title', 'revision', 'kind', 'archived', 'image_id', 'image_frame', 'release_year', 'rating'];
    let parity = 0, ratedRows = 0, scaleDefaults = 0;
    for (const kind of ['recording', 'release', 'work', 'group', 'person', 'organization']) {
      for (const row of (await call('list', { kind, limit: 12 })).items) {
        const item = (await call('detail', { id: row.id })).item;
        for (const key of scalar) assert.deepEqual(item[key] ?? null, row[key] ?? null, kind + ' ' + key + ' parity');
        if (item.rating != null || row.rating != null) { ratedRows++; assert.equal(row.rating_scale, item.rating_scale, kind + ' rated scale parity'); }
        else if (item.rating_scale != null && row.rating_scale == null) scaleDefaults++;
        parity++;
      }
    }
    const rated = (await call('list', { kind: 'release', view: 'all', rating_min: 1, rating_max: 7, limit: 6 })).items;
    for (const row of rated) {
      const item = (await call('detail', { id: row.id })).item;
      assert.equal(row.rating, item.rating, 'rated row rating parity');
      assert.equal(row.rating_scale, item.rating_scale, 'rated row scale parity');
      ratedRows++;
    }
    assert(ratedRows > 0, 'at least one rated record must be covered');
    const preview = await call('merge-preview', { id: song.id, object_ids: [album.id], renumber_tracks: false });
    assert(preview.token || preview.preview, 'merge preview returns a read-only plan');
    passed.push('list_detail_field_parity_' + parity + '_records');

    const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(20000);
    page.on('pageerror', error => pageErrors.push('read: ' + error.message));
    await page.addInitScript(() => { localStorage.setItem('shiros-locale', 'zh'); localStorage.setItem('shiros-music-browsing', 'page'); });
    await page.route('**/ui-api/music/**', readRoute);
    await page.goto(base + '/#token=' + session.token);
    await page.locator('[data-view=music]').click();
    await page.locator('#music-grid .music-card').first().waitFor();
    passed.push('music_view_boots_without_mutation');
    const versionLabel = (await page.locator('.sidebar-bottom .principal').innerText()).trim();
    assert.equal(versionLabel, 'v' + health.version, 'sidebar version label matches the live service version');
    passed.push('ui_version_label_matches_service');

    await page.locator('[data-library=people]').click();
    await page.evaluate(() => { const select = document.querySelector('#music-kind'); select.value = 'group'; select.dispatchEvent(new Event('change')); });
    await page.locator('#music-grid .music-card').first().waitFor();
    for (let depth = 0; depth < 6; depth++) {
      const collapsed = page.locator('#music-identity-tree button.music-tree-toggle[aria-expanded="false"]:not([disabled])');
      const count = await collapsed.count();
      let opened = 0;
      for (let index = 0; index < count; index++) {
        const toggle = collapsed.nth(index);
        if (await toggle.isVisible()) { await toggle.click(); opened++; }
      }
      if (!opened) break;
    }
    for (const name of Object.keys(CLASSES)) assert.equal(await page.locator('#music-identity-tree button[aria-label="' + name + '"]').count(), 1, name + ' tree node');
    for (const [name, meta] of Object.entries(CLASSES)) {
      await page.locator('#music-identity-tree button[aria-label="' + name + '"]').click();
      await page.waitForFunction(expected => { const node = document.querySelector('#music-page'); if (!node) return false; const match = node.textContent.trim().match(/\/\s*(\d+)\s*$/); return match && Number(match[1]) === expected; }, meta.count);
      assert.equal(await page.locator('#music-grid .music-card').count(), Math.min(24, meta.count), name + ' cards on screen');
    }
    await page.screenshot({ path: path.join(OUT, 'ui-final-classification-choir.png') });
    for (const name of Object.keys(CLASSES)) await page.locator('#music-identity-tree button[aria-label="' + name + '"]').click();
    passed.push('identity_tree_filters_36_9_6_in_ui');

    const group = (await call('list', { kind: 'group', sort: 'title_asc', limit: 1 })).items[0];
    const groupHero = await navigate(page, group, 'people');
    assert.equal(groupHero, group.title, 'group profile title matches list');
    assert((await page.locator('#music-detail').innerText()).includes(group.title), 'detail panel shows the same record');
    const tags = await page.locator('#music-detail .music-identity-badges span').allTextContents();
    assert(tags.some(t => t.trim() in CLASSES), 'profile shows its manual group class');
    await page.screenshot({ path: path.join(OUT, 'ui-final-detail.png') });

    await page.locator('#music-detail').evaluate(node => { node.scrollTop = node.scrollHeight; node.scrollTop = 0; });
    await page.locator('#music-detail .music-detail-heading button').first().click();
    await page.locator('[data-library=recording]').click();
    await page.locator('#music-grid .music-card').first().waitFor();
    await page.locator('#music-layout').click();
    await page.locator('#music-layout').click();
    await page.locator('#music-browsing-cycle').click();
    for (let i = 0; i < 12; i++) { await page.evaluate(() => { document.querySelector('#music-grid').scrollTop += 700; }); await page.waitForTimeout(180); }
    const loaded = await page.locator('#music-grid .music-card').count();
    assert(loaded > 24, 'progressive scroll appends more cards');
    await page.locator('#music-grid .music-card').first().click();
    await page.waitForFunction(() => !document.querySelector('.music-profile-page').hasAttribute('aria-busy'));
    await page.locator('.music-profile-more,.music-details-link').first().click();
    await page.locator('#music-detail .music-lifecycle').waitFor();
    await page.locator('#music-detail').evaluate(node => { node.scrollTop = node.scrollHeight; });
    await page.setViewportSize({ width: 390, height: 900 });
    await page.waitForTimeout(250);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), 'narrow viewport has no horizontal overflow');
    await page.screenshot({ path: path.join(OUT, 'ui-final-narrow.png') });
    await page.setViewportSize({ width: 1500, height: 950 });
    passed.push('click_and_scroll_no_js_errors');

    const synth = await browser.newPage({ viewport: { width: 1500, height: 950 }, reducedMotion: 'reduce' });
    synth.setDefaultTimeout(20000);
    synth.on('pageerror', error => pageErrors.push('synth: ' + error.message));
    await synth.addInitScript(() => { localStorage.setItem('shiros-locale', 'zh'); localStorage.setItem('shiros-music-browsing', 'page'); });
    await synth.route('**/ui-api/music/**', async route => {
      const action = new URL(route.request().url()).pathname.split('/').pop();
      if (READS.has(action)) { uiReads.push(action); return route.continue(); }
      if (action === 'taxonomy-seed') { intercepted.push(action); return route.fulfill({ json: { seeded: 0 } }); }
      const body = route.request().postDataJSON();
      synthetic.push(action);
      if (action === 'merge-preview') return route.fulfill({ json: { token: 'synthetic-merge-token', blocking: false, preview: { target: { id: body.id, title: 'Synthetic target' }, sources: [{ id: body.object_ids[0], title: 'Synthetic source', kind: 'group', revision: 1 }], conflicts: [], transfer: {} } } });
      if (action === 'merge-commit') return route.fulfill({ json: { item: { id: body.id }, duplicate: false } });
      if (action === 'archive') return route.fulfill({ json: { archived: 1, protected: { history: 0 } } });
      if (action === 'unarchive') return route.fulfill({ json: { restored: 1, items: [] } });
      if (action === 'delete') return route.fulfill({ json: { deleted: 1, history_retained: true } });
      synthetic.pop(); blocked.push(action);
      return route.fulfill({ status: 403, json: { error: 'test.read_only' } });
    });
    await synth.goto(base + '/#token=' + session.token);
    await synth.locator('[data-view=music]').click();
    await synth.locator('#music-grid .music-card').first().waitFor();
    const groups = (await call('list', { kind: 'group', sort: 'title_asc', limit: 3 })).items;
    const people = (await call('list', { kind: 'person', sort: 'title_asc', limit: 1 })).items;

    await navigate(synth, groups[1], 'people');
    await synth.locator('#music-detail .music-lifecycle-actions button').nth(1).click();
    let dialog = synth.locator('dialog[open]').last();
    await dialog.getByLabel('归档原因', { exact: true }).fill('UI acceptance archive');
    await dialog.getByRole('button', { name: '确认归档', exact: true }).click();
    await synth.locator('.music-archive-recovery').waitFor();
    await synth.locator('.music-archive-recovery').getByRole('button', { name: '恢复归档', exact: true }).click();
    dialog = synth.locator('dialog[open]').last();
    await dialog.getByLabel('恢复原因', { exact: true }).fill('UI acceptance restore');
    await dialog.getByRole('button', { name: '确认恢复', exact: true }).click();
    await synth.waitForFunction(() => !document.querySelector('.music-archive-recovery'));

    await navigate(synth, groups[2], 'people');
    await synth.locator('#music-detail .music-lifecycle-actions button').first().click();
    dialog = synth.locator('dialog[open]').last();
    await dialog.getByLabel('查找目标档案', { exact: true }).fill(groups[0].title);
    await dialog.locator('.music-merge-choice').first().click();
    await dialog.getByLabel('合并原因', { exact: true }).fill('UI acceptance merge');
    await dialog.getByRole('button', { name: '预览合并', exact: true }).click();
    await dialog.locator('.music-merge-verdict').waitFor();
    await synth.screenshot({ path: path.join(OUT, 'ui-final-merge-dialog.png') });
    await dialog.getByRole('button', { name: '确认合并', exact: true }).click();
    await synth.waitForFunction(() => !document.querySelector('dialog[open]'));

    await navigate(synth, people[0], 'people');
    await synth.locator('#music-detail .music-lifecycle-actions button').nth(2).click();
    dialog = synth.locator('dialog[open]').last();
    await dialog.getByLabel('删除原因', { exact: true }).fill('UI acceptance delete');
    await dialog.locator('input').last().fill('删除');
    await dialog.getByRole('button', { name: '确认删除', exact: true }).click();
    await synth.waitForFunction(() => !document.querySelector('dialog[open]'));

    for (const action of ['archive', 'unarchive', 'merge-commit', 'delete']) assert(synthetic.includes(action), 'synthesized ' + action);
    assert(!synthetic.includes('merge-preview'), 'merge preview stays a real read');
    assert(uiReads.includes('merge-preview'), 'live merge preview served the UI');
    for (const [kind, item] of [['group', groups[1]], ['group', groups[2]], ['person', people[0]]]) {
      const fresh = (await call('detail', { id: item.id })).item;
      assert.equal(fresh.id, item.id, kind + ' id survives the synthesized flow');
      assert(!fresh.lifecycle_redirect, kind + ' was never really merged');
      assert(!fresh.archived, kind + ' was never really archived');
      const listed = await call('list', { kind, query: item.title, limit: 50 });
      assert(listed.items.some(row => row.id === item.id), kind + ' still listed in production');
    }
    passed.push('lifecycle_ui_synthesized_zero_production_writes');

    assert.deepEqual(pageErrors, []);
    assert.deepEqual(blocked, []);
    const result = {
      mode: 'production-read-only-gui',
      port: session.port,
      version: health.version,
      checkedAt: new Date().toISOString(),
      database: 'production (read only)',
      passed,
      observations: ['list/detail scalar parity verified on ' + parity + ' records across six kinds plus ' + ratedRows + ' rated rows', 'unrated rows omit rating_scale in list responses while detail reports the configured scale (' + scaleDefaults + ' of ' + parity + '); rated rows agree on rating and scale, so no UI difference'],
      productionWrites: 0,
      blockedMutationAttempts: blocked,
      interceptedReadOnlyReducer: [...new Set(intercepted)],
      synthesizedLifecycleActions: [...new Set(synthetic)],
      liveUiReads: [...new Set(uiReads)].sort(),
      pageErrors,
      timings
    };
    fs.writeFileSync(path.join(OUT, 'ui-final-result.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ ...result, timings: undefined }));
  } finally { await browser.close(); }
})().catch(error => { console.error(String(error.stack || error).replace(/(token=)[A-Za-z0-9_-]+/g, '$1[redacted]')); process.exitCode = 1; });
