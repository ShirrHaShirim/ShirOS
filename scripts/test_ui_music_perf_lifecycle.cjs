/* Music front-end performance and lifecycle checks. Reads hit the live catalogue; every mutation is stubbed in the browser. */
const fs = require('node:fs'), assert = require('node:assert/strict'), { chromium } = require('playwright');
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const session = JSON.parse(fs.readFileSync(process.env.SHIROS_UI_SESSION || '.local/browser-session/session.json'));
const payloadOf = (request) => { try { return JSON.parse(request.postData() || '{}'); } catch (error) { return {}; } };

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 520 } });
    const errors = [], music = [], writes = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
      if (!request.url().includes('/ui-api/music/')) return;
      music.push({ action: request.url().split('/').pop(), body: payloadOf(request) });
    });
    await page.addInitScript(() => {
      localStorage.setItem('shiros-locale', 'zh');
      window.__gridRebuilds = 0;
      const original = Element.prototype.replaceChildren;
      Element.prototype.replaceChildren = function (...args) {
        if (this.id === 'music-grid') window.__gridRebuilds++;
        return original.apply(this, args);
      };
    });
    // Artwork is stubbed so the run stays off the image store; the count still proves the gate.
    await page.route('**/ui-api/music/image-read', (route) => route.fulfill({ contentType: 'image/png', body: Buffer.from(PNG, 'base64') }));
    await page.route('**/ui-api/music/taxonomy-seed',route=>route.fulfill({json:{seeded:0}}));
    for (const action of ['archive', 'unarchive', 'merge-preview', 'merge-commit', 'delete']) {
      await page.route('**/ui-api/music/' + action, (route) => {
        writes.push({ action, body: payloadOf(route.request()) });
        if (action === 'merge-preview') {
          return route.fulfill({ json: { token: 'fixture-token', blocking: false, preview: { kind: 'group', target: { id:payloadOf(route.request()).id,title: '目标档案' }, sources: [{ id:payloadOf(route.request()).object_ids[0],revision:7,title: '来源档案', kind: 'group' }], transfer: { relations_out: 4, reviews: 2, tracks: 0 }, conflicts: [], blocking: false, token: 'fixture-token' } } });
        }
        if (action === 'merge-commit') return route.fulfill({ json: { merged: 1, duplicate: false } });
        if (action === 'archive') return route.fulfill({ json: { archived: 1, protected: { reviews: 1 } } });
        if (action === 'unarchive') return route.fulfill({ json: { restored: 1 } });
        return route.fulfill({ json: { deleted: 1 } });
      });
    }
    await page.goto('http://127.0.0.1:' + session.port + '/#token=' + session.token);
    await page.locator('[data-view=music]').click();
    await page.locator('#music-grid .music-card').first().waitFor();
    await page.waitForTimeout(2000);

    // 1. Viewport-gated artwork: a short viewport must not read every rendered cover.
    const cards = await page.locator('#music-grid .music-card').count();
    const reads = music.filter((row) => row.action === 'image-read').length;
    assert(cards >= 20, 'expected a full first page, saw ' + cards);
    assert(reads > 0 && reads < cards, 'artwork should load only for rows near the viewport, read ' + reads + ' of ' + cards);

    // 2. Hover sweep: pointer intent stays cheap, no detail prefetch storm.
    const sweepStart = music.length;
    const box = await page.locator('#music-grid').boundingBox();
    for (let i = 0; i < 12; i++) {
      await page.mouse.move(box.x + 40 + (i % 4) * 160, box.y + 60 + Math.floor(i / 4) * 150);
      await page.waitForTimeout(140);
    }
    await page.waitForTimeout(2000);
    const sweep = music.slice(sweepStart);
    assert.equal(sweep.filter((row) => row.action === 'detail').length, 0, 'hover must not prefetch full detail');
    assert.equal(sweep.filter((row) => row.body.recording_id).length, sweep.length, 'hover prefetch should stay a single list read per card');
    assert(sweep.length <= 6, 'hover prefetch must stay inside its per-page budget, saw ' + sweep.length);

    // 3. Opening a recording issues one read per distinct need and no duplicates.
    const cardId = await page.locator('#music-grid .music-card').first().getAttribute('data-music-id');
    const openStart = music.length;
    await page.locator('#music-grid .music-card').first().click();
    await page.locator('.music-recording-hero h2').waitFor();
    await page.waitForTimeout(2500);
    const opened = music.slice(openStart).filter((row) => row.action !== 'image-read');
    const keys = opened.map((row) => row.action + ':' + JSON.stringify(row.body));
    assert.equal(new Set(keys).size, keys.length, 'duplicate reads on open: ' + JSON.stringify(keys));
    assert.equal(music.filter((row) => row.action === 'detail' && row.body.id === cardId).length, 1, 'the opened recording needs exactly one detail read');
    assert.equal(music.filter((row) => row.action === 'list' && row.body.recording_id === cardId).length, 1, 'the release list is read once, whether prefetched or clicked');

    // 4. Going back restores the cached page without re-reading the list.
    const backStart = music.length;
    await page.locator('.music-browse-heading button').first().click();
    await page.locator('#music-grid .music-card').first().waitFor();
    await page.waitForTimeout(1200);
    assert.equal(music.slice(backStart).filter((row) => row.action === 'list').length, 0, 'cached pages must restore without a list read');

    // 5. Progressive paging appends instead of rebuilding the grid.
    await page.evaluate(() => localStorage.setItem('shiros-music-browsing', 'scroll'));
    await page.reload();
    await page.locator('[data-view=music]').click();
    await page.locator('#music-grid .music-card').first().waitFor();
    await page.waitForTimeout(1500);
    await page.evaluate(() => { window.__gridRebuilds = 0; });
    const pageStart = music.length;
    for (let i = 0; i < 4; i++) { await page.evaluate(() => { document.querySelector('#music-grid').scrollTop += 900; }); await page.waitForTimeout(400); }
    await page.waitForTimeout(2500);
    const grows = music.slice(pageStart).filter((row) => row.action === 'list');
    assert(grows.length >= 1, 'continuous browsing should page in more results');
    assert(grows.every((row) => (row.body.offset || 0) > 0), 'later pages must request an offset, saw ' + JSON.stringify(grows.map((row) => row.body.offset)));
    assert.equal(new Set(grows.map((row) => JSON.stringify(row.body))).size, grows.length, 'paging must not repeat one list request');
    assert.equal(await page.evaluate(() => window.__gridRebuilds), 0, 'appending must not rebuild the grid');
    assert((await page.locator('#music-grid .music-card').count()) > 24, 'continuous browsing should extend the list');
    await page.evaluate(() => localStorage.setItem('shiros-music-browsing', 'page'));
    await page.reload();
    await page.locator('[data-view=music]').click();
    await page.locator('#music-grid .music-card').first().waitFor();

    // 6. Ensembles show the largest class; role tags stay derived.
    const group = await page.evaluate(async () => {
      const token = sessionStorage.getItem('shiros-token');
      const call = async (action, body) => (await fetch('/ui-api/music/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shiros-Token': token }, body: JSON.stringify(body) })).json();
      const row = (await call('list', { kind: 'group', limit: 1 })).items[0];
      const item = (await call('detail', { id: row.id })).item;
      const identities=(await call('taxonomy',{})).items;
      const groupClass=identities.find(node=>node.namespace==='identity'&&node.name==='乐团'&&!node.derived_only);
      if(!groupClass)throw Error('Expected manual group identity preset');
      item.identities = [...(item.identities || []).filter(node=>node.id!==groupClass.id), {...groupClass,derived:false}];
      return item;
    });
    await page.route('**/ui-api/music/detail', (route) => {
      const body = payloadOf(route.request());
      return body.id === group.id ? route.fulfill({ json: { item: group } }) : route.continue();
    });
    await page.locator('[data-library=people]').click();
    await page.locator('#music-grid .music-card').first().waitFor();
    await page.evaluate(() => { const select = document.querySelector('#music-kind'); select.value = 'group'; select.dispatchEvent(new Event('change')); });
    await page.locator('#music-search').fill(group.title);
    await page.locator('.music-card[data-music-id="' + group.id + '"]').first().waitFor();
    await page.locator('.music-card[data-music-id="' + group.id + '"]').first().click();
    await page.locator('.music-profile-hero').waitFor();
    await page.waitForTimeout(1000);
    const classTag = page.locator('.music-profile-hero .music-profile-roles span').first();
    await classTag.waitFor();
    assert.match(await classTag.innerText(), /乐团/);
    // Archiving or deleting the page you are standing on returns to the library, so
    // the helper re-opens the ensemble profile whenever the panel is not on screen.
    const openGroupPanel = async () => {
      if (await page.locator('.music-profile-more').count() === 0) {
        await page.locator('[data-library=people]').click();
        await page.locator('#music-grid .music-card').first().waitFor();
        await page.evaluate(() => { const select = document.querySelector('#music-kind'); select.value = 'group'; select.dispatchEvent(new Event('change')); });
        await page.locator('#music-search').fill(group.title);
        await page.locator('.music-card[data-music-id="' + group.id + '"]').first().waitFor();
        await page.locator('.music-card[data-music-id="' + group.id + '"]').first().click();
        await page.locator('.music-profile-more').waitFor();
      }
      await page.locator('.music-profile-more').first().click();
      await page.locator('#music-detail .music-lifecycle').waitFor();
      await page.waitForTimeout(400);
    };
    await openGroupPanel();
    assert((await page.locator('#music-detail .music-identity-badges span').count()) > 0, 'the detail panel keeps the shared identity badge for the manual class');
    // Performance roles stay derived: the manual identity picker never offers them.
    await page.locator('#music-detail').getByRole('button', { name: '编辑资料' }).click();
    const editor = page.locator('.music-entry-dialog');
    await editor.waitFor();
    const assignable = await editor.locator('.taxonomy-picker .taxonomy-choice span').allTextContents();
    assert(assignable.length > 0, 'the identity picker should still list manual identities');
    for (const derived of ['指挥', '吉他', '主音吉他', '小提琴', '钢琴']) {
      assert(!assignable.includes(derived), 'derived role ' + derived + ' must not be assignable by hand');
    }
    await editor.getByRole('button', { name: '取消' }).click();
    await page.waitForTimeout(500);
    const lifecycle = page.locator('#music-detail .music-lifecycle');
    await lifecycle.waitFor();
    assert.equal(await lifecycle.locator('.music-lifecycle-actions button').count(), 3, 'lifecycle offers merge, archive and delete');

    // 7. Lifecycle: archive needs a reason, merge needs a fresh preview token, delete needs the exact word.
    const archiveStart = writes.length;
    await lifecycle.locator('.music-lifecycle-actions button').nth(1).click();
    let dialog = page.locator('.music-dialog').last();
    await dialog.waitFor();
    await dialog.getByRole('button', { name: '确认归档' }).click();
    await page.waitForTimeout(400);
    assert.equal(writes.length, archiveStart, 'archive must not run without a reason');
    assert(await dialog.isVisible(), 'the archive dialog stays open while the reason is missing');
    await dialog.locator('input').first().fill('测试归档原因');
    await dialog.getByRole('button', { name: '确认归档' }).click();
    await page.waitForTimeout(900);
    const archived = writes.find((row) => row.action === 'archive');
    assert(archived, 'archive request missing');
    assert.deepEqual(archived.body.object_ids, [group.id]);
    assert.equal(archived.body.reason, '测试归档原因');
    assert.equal(archived.body.confirm,true);
    await page.locator('.music-archive-recovery').getByRole('button',{name:'恢复归档',exact:true}).click();
    dialog=page.locator('.music-dialog').last();
    await dialog.getByLabel('恢复原因',{exact:true}).fill('测试恢复原因');
    await dialog.getByRole('button',{name:'确认恢复',exact:true}).click();
    await page.waitForFunction(()=>!document.querySelector('.music-archive-recovery'));
    assert.deepEqual(writes.find(row=>row.action==='unarchive').body,{object_ids:[group.id],reason:'测试恢复原因',confirm:true});

    await openGroupPanel();
    await page.locator('#music-detail .music-lifecycle-actions button').first().click();
    dialog = page.locator('.music-dialog').last();
    await dialog.waitFor();
    await dialog.locator('.music-merge-choice').first().waitFor();
    await dialog.locator('.music-merge-choice').first().click();
    await dialog.locator('input[type=text]').first().fill('测试合并原因');
    await dialog.getByRole('button', { name: '确认合并' }).click();
    await page.waitForTimeout(500);
    assert(!writes.some((row) => row.action === 'merge-commit'), 'merge must not commit before a preview');
    assert.match(await dialog.innerText(), /请先预览合并结果/);
    await dialog.getByRole('button', { name: '预览合并' }).click();
    await dialog.locator('.music-merge-preview').waitFor();
    await dialog.locator('.music-merge-preview .music-merge-verdict').waitFor();
    const preview = writes.find((row) => row.action === 'merge-preview');
    assert(preview, 'merge preview request missing');
    assert.deepEqual(preview.body.object_ids, [group.id], 'the browsed record is the one absorbed');
    assert.ok(preview.body.id && preview.body.id !== group.id, 'preview names the surviving target');
    assert.equal(preview.body.confirm, undefined, 'a preview never carries confirmation');
    await dialog.getByRole('button', { name: '确认合并' }).click();
    await page.waitForTimeout(900);
    const merged = writes.find((row) => row.action === 'merge-commit');
    assert(merged, 'merge commit request missing');
    assert.equal(merged.body.id, preview.body.id, 'merge keeps the previewed target');
    assert.deepEqual(merged.body.object_ids, [group.id]);
    assert.equal(merged.body.token, 'fixture-token', 'merge replays the previewed plan token');
    assert.equal(merged.body.confirm, true, 'merge confirms explicitly');
    assert.deepEqual(merged.body.source_revisions,{[group.id]:7},'commit uses previewed source revisions');
    assert.equal(merged.body.reason, '测试合并原因');

    await openGroupPanel();
    await page.locator('#music-detail .music-lifecycle-actions button').nth(2).click();
    dialog = page.locator('.music-dialog').last();
    await dialog.waitFor();
    const confirmation = dialog.locator('input').last();
    await dialog.locator('input').first().fill('测试删除原因');
    await confirmation.fill('保留');
    await dialog.getByRole('button', { name: '确认删除' }).click();
    await page.waitForTimeout(400);
    assert(!writes.some((row) => row.action === 'delete'), 'delete must wait for the confirmation word');
    assert.match(await dialog.innerText(), /请输入“删除”以确认/);
    await confirmation.fill('删除');
    await dialog.getByRole('button', { name: '确认删除' }).click();
    await page.waitForTimeout(900);
    const deleted = writes.find((row) => row.action === 'delete');
    assert(deleted, 'delete request missing');
    assert.deepEqual(deleted.body.object_ids, [group.id], 'delete names the record it removes');
    assert.equal(deleted.body.confirm, true, 'delete confirms explicitly');
    assert.equal(deleted.body.reason, '测试删除原因');

    assert.deepEqual(errors, []);
    const result = {
      cardsOnFirstPage: cards,
      artworkReadsForFirstPage: reads,
      hoverSweepReads: sweep.length,
      hoverSweepDetails: 0,
      duplicatesOnOpen: 0,
      cachedBackListReads: 0,
      pagingAppends: grows.length,
      gridRebuildsWhilePaging: 0,
      largestClassTag: '乐团',
      lifecycle: ['archive', 'unarchive', 'merge-preview', 'merge-commit', 'delete'],
      stubbedWrites: writes.map((row) => row.action),
      errors,
    };
    fs.writeFileSync('.local/music-ui-perf-result.json', JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(String(error.stack || error.message)); process.exitCode = 1; });

