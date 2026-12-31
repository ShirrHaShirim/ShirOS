/* Run the actual music module and CSS with an in-memory API. No database or service is used. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require(process.env.SHIROS_PLAYWRIGHT || 'playwright');

const root = path.resolve(__dirname, '../src/shiros/apps/web');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const uid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const taxonomy = [
  { id: uid(900), namespace: 'identity', name: '团体', parent_id: null, derived_only: false },
  { id: uid(901), namespace: 'identity', name: '乐团', parent_id: uid(900), derived_only: false },
  { id: uid(902), namespace: 'identity', name: '乐队', parent_id: uid(900), derived_only: false },
  { id: uid(903), namespace: 'identity', name: '音乐家', parent_id: null, derived_only: false },
  { id: uid(904), namespace: 'identity', name: '吉他', parent_id: uid(903), derived_only: true },
  { id: uid(905), namespace: 'identity', name: '指挥', parent_id: uid(903), derived_only: true },
  { id: uid(906), namespace: 'identity', name: '机构', parent_id: null, derived_only: false },
  { id: uid(907), namespace: 'identity', name: '厂牌', parent_id: uid(906), derived_only: false },
  { id: uid(908), namespace: 'identity', name: '合唱团', parent_id: uid(900), derived_only: false },
].map(node => ({ ...node, revision: 1, music_class: '' }));
const detail = (id, kind, title, extras = {}) => ({
  id, kind, title, revision: 1, image_id: null, music_classes: [], identities: [],
  tags: [], genres: [], aliases: [], roles: [], relations: [], contributors: [],
  child_works: [], tracks: [], sources: [], reviews: [], memberships: [], history: [],
  releases: [], recording_ids: [], child_recording_count: 0, parent_recording_count: 0,
  ...extras,
});
const recordings = Array.from({ length: 130 }, (_, n) => detail(uid(n + 1), 'recording', 'Recording ' + String(n).padStart(3, '0'), { image_id: uid(1000 + n) }));
recordings[0].location = null;
recordings[0].relations = [{ object_id: uid(500), role: 'work', title: 'Fixture work', source_text: null, performance_role: null }];
const groups = Array.from({ length: 3 }, (_, n) => detail(uid(400 + n), 'group', 'Group ' + n, {
  identities: [{ ...taxonomy[0], derived: true }, { ...taxonomy[n % 2 + 1], derived: false }],
}));
const works = [detail(uid(500), 'work', 'Fixture work')];
const all = new Map([...recordings, ...groups, ...works].map(item => [item.id, item]));
const keepScripts = new Set(['i18n.js', 'i18n-en.js', 'theme.js', 'feedback.js', 'tag-manager.js', 'ui-motion.js', 'music-banners.js', 'music-search.js', 'music.js']);
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<script\b[^>]*src="\/assets\/([^"/]+)"[^>]*><\/script>/g,
  (tag, file) => keepScripts.has(file) ? tag : '');
const server = http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  if (pathname === '/') { response.setHeader('Content-Type', 'text/html; charset=utf-8'); response.end(html); return; }
  if (!pathname.startsWith('/assets/')) { response.writeHead(404); response.end(); return; }
  const file = path.resolve(root, pathname.slice('/assets/'.length));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { response.writeHead(404); response.end(); return; }
  response.setHeader('Content-Type', ({ '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' })[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(response);
});

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ channel: process.env.SHIROS_BROWSER_CHANNEL || 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 600 }, reducedMotion: 'reduce' });
    const calls = [], saves = [], errors = [], archiveWrites=[];
    let theme='white';
    const output=path.resolve('.local/art-ui-first-20261019');fs.mkdirSync(output,{recursive:true});
    let imageActive = 0, imageMax = 0, failNextPage = false, slowSeen = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('shiros-theme', 'ivory');
      localStorage.setItem('shiros-locale', 'zh');
      window.__gridRebuilds = 0;
      const replace = Element.prototype.replaceChildren;
      Element.prototype.replaceChildren = function (...nodes) {
        if (this.id === 'music-grid') window.__gridRebuilds++;
        return replace.apply(this, nodes);
      };
    });
    await page.route('**/ui-api/preferences/theme',route=>{const body=route.request().postDataJSON();if(body.theme)theme=body.theme;return route.fulfill({json:{theme,saved:true}});});
    await page.route('**/ui-api/music/**', async route => {
      const action = route.request().url().split('/').pop();
      const body = route.request().postDataJSON();
      calls.push({ action, body });
      const json = value => route.fulfill({ json: value }).catch(() => {});
      if (action === 'taxonomy-seed') return json({ seeded: 0 });
      if (action === 'taxonomy') return json({ items: taxonomy });
      if (action === 'relation-context') return json({ classes: [], identity_catalogue: { groups: {}, parts: {} } });
      if (action === 'profile-sections') return json({ items: [{ section: 'recording', total: 130 }] });
      if (action === 'relation-options') return json({ items: [], total: 0 });
      if (action === 'image-read') {
        imageActive++; imageMax = Math.max(imageMax, imageActive);
        await new Promise(resolve => setTimeout(resolve, 80));
        try { await route.fulfill({ contentType: 'image/png', body: PNG }); } catch (_) {} finally { imageActive--; }
        return;
      }
      if (action === 'detail') return json({ item: all.get(body.id) });
      if (action === 'list') {
        if (body.query === 'slow') { slowSeen = true; await new Promise(resolve => setTimeout(resolve, 700)); return json({ items: [detail(uid(700), 'work', 'Stale result')], total: 1 }); }
        if (body.query === 'fast') return json({ items: [detail(uid(701), 'work', 'Fresh result')], total: 1 });
        if (body.offset && failNextPage) { failNextPage = false; return route.fulfill({ status: 503, json: { error: 'music.operation_failed' } }); }
        let rows = body.kind === 'group' || body.kinds?.includes('group') ? groups : body.kind === 'work' ? works : body.kind === 'release' ? [] : recordings;
        if (body.query) rows = rows.filter(row => row.title.toLowerCase().includes(body.query.toLowerCase()));
        return json({ items: rows.slice(body.offset || 0, (body.offset || 0) + (body.limit || 24)), total: rows.length });
      }
      if (action === 'save') {
        saves.push(body);
        const saved = detail(body.id || uid(800), body.object.kind, body.object.title, { ...all.get(body.id), ...body.object, revision: (body.revision || 0) + 1,
          identities: body.object.identity_ids.map(id => ({ ...taxonomy.find(node => node.id === id), derived: false })) });
        all.set(saved.id, saved); return json({ item: saved });
      }
      if(action==='archive'||action==='unarchive'){
        archiveWrites.push({action,body});const item=all.get(body.object_ids[0]);assert(item);
        item.archived=action==='archive';item.revision++;
        return json(action==='archive'?{archived:1,protected:{history:1}}:{restored:1,items:[item]});
      }
      errors.push('Unexpected fixture action ' + action); return route.fulfill({ status: 400, json: { error: 'fixture.unexpected_action' } });
    });
    const openMusic = async () => page.evaluate(() => {
      document.querySelector('#music-view').classList.remove('hidden');
      for (const view of document.querySelectorAll('.view')) if (view.id !== 'music-view') view.classList.add('hidden');
      document.dispatchEvent(new Event('shiros-music-open'));
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await openMusic();
    await page.waitForFunction(() => document.querySelectorAll('#music-grid .music-card').length === 24);
    await page.waitForTimeout(500);
    const firstImages = calls.filter(row => row.action === 'image-read').length;
    assert(firstImages > 0 && firstImages < 24, 'short viewport should gate offscreen image reads: ' + firstImages);
    assert(imageMax <= 6, 'image concurrency must stay bounded: ' + imageMax);
    const original = await page.locator('#music-grid .music-card').first().evaluate(node => { window.__firstCard = node; return node.dataset.musicId; });
    assert.equal(await page.locator('#music-layout,#music-browsing-cycle,#music-browsing-mode').count(),0,'layout and continuous-mode switches are removed');
    await page.locator('#music-sort-open').click();
    await page.locator('#music-sort-menu [data-sort=rating_desc]').waitFor();
    await page.keyboard.press('Escape');
    const beforeCollapse=calls.length;
    await page.locator('#music-classifications-toggle').click();
    assert(await page.locator('#music-classifications').isHidden());
    await page.locator('#music-classifications-toggle').click();
    assert(await page.locator('#music-classifications').isVisible());
    assert.equal(calls.slice(beforeCollapse).filter(row=>row.action==='list').length,0,'collapsing classifications must retain the current results');
    const hoverStart = calls.length;
    for (let n = 0; n < 8; n++) { await page.locator('#music-grid .music-card').nth(n).dispatchEvent('pointerenter'); await page.waitForTimeout(40); await page.locator('#music-grid .music-card').nth(n).dispatchEvent('pointerleave'); }
    await page.waitForTimeout(220);
    assert.equal(calls.slice(hoverStart).filter(row => ['list', 'detail'].includes(row.action)).length, 0, 'short pointer sweep must not prefetch');
    await page.locator('#music-grid .music-card').first().click();
    await page.waitForFunction(() => document.querySelector('.music-recording-hero') && !document.querySelector('.music-profile-page').hasAttribute('aria-busy'));
    await page.waitForTimeout(200);
    const beforeBack = calls.length;
    await page.locator('.music-browse-heading button').first().click();
    assert.equal(await page.locator('#music-grid .music-card').first().getAttribute('data-music-id'), original);
    assert.equal(calls.slice(beforeBack).filter(row => row.action === 'list').length, 0, 'cached back must not fetch');
    await page.evaluate(() => { window.__gridRebuilds = 0; document.querySelector('.music-browser-scroll').scrollTop = 1e6; });
    await page.waitForFunction(() => document.querySelectorAll('#music-grid .music-card').length >= 48);
    assert.equal(await page.evaluate(() => window.__gridRebuilds), 0, 'paging must append existing DOM');
    const paging = calls.filter(row => row.action === 'list' && row.body.offset > 0);
    assert.equal(new Set(paging.map(row => JSON.stringify(row.body))).size, paging.length, 'paging requests must be unique');
    failNextPage = true;
    await page.evaluate(() => { document.querySelector('.music-browser-scroll').scrollTop = 1e6; });
    await page.waitForTimeout(900);
    const failureCalls = calls.filter(row => row.action === 'list' && row.body.offset > 0).length;
    await page.waitForTimeout(600);
    assert.equal(calls.filter(row => row.action === 'list' && row.body.offset > 0).length, failureCalls, 'failed paging must not retry forever');
    await page.locator('[data-library=work]').click();
    await page.locator('#music-sort-open').click();
    assert.equal(await page.locator('#music-sort-menu [data-sort=rating_desc]').count(),0,'works cannot be sorted by rating');
    await page.keyboard.press('Escape');
    await page.locator('#music-search').fill('slow');
    await page.waitForFunction(() => document.querySelector('#music-search').value === 'slow');
    await new Promise(async resolve => { for (let n = 0; n < 30 && !slowSeen; n++) await page.waitForTimeout(40); resolve(); });
    assert(slowSeen, 'slow search should start');
    await page.locator('#music-search').fill('fast');
    await page.waitForFunction(() => document.querySelector('#music-grid .music-card strong')?.textContent === 'Fresh result');
    await page.waitForTimeout(800);
    assert.equal(await page.locator('#music-grid .music-card strong').first().innerText(), 'Fresh result', 'stale responses must not replace current results');
    await page.locator('[data-library=people]').click();
    await page.locator('#music-sort-open').click();
    assert.equal(await page.locator('#music-sort-menu [data-sort=rating_desc]').count(),0,'people cannot be sorted by rating');
    await page.locator('#music-sort-menu [data-sort=title_asc]').click();
    await page.waitForFunction(()=>document.querySelector('#music-sort').value==='title_asc'&&!document.querySelector('#music-sort-menu'));
    await page.waitForFunction(()=>document.querySelector('#music-grid').classList.contains('music-portrait-grid'));
    await page.locator('#music-grid .music-card').first().click();
    const groupBadge = page.locator('.music-profile-hero .music-profile-roles span');
    await groupBadge.waitFor();
    assert.equal(await groupBadge.innerText(), '乐团');
    assert.equal(await page.locator('.music-class-tag').count(), 0, 'group classes must reuse the shared identity badge instead of a dedicated style');
    assert.equal(await groupBadge.getAttribute('data-identity-kind'), 'group', 'the badge still carries its taxonomy root kind');
    assert.equal(await groupBadge.getAttribute('data-identity-derived'), null, 'a manual group class is not marked derived');
    const profileHero = await page.locator('.music-profile-hero').evaluate(node => { window.__profileHero = node; return true; });
    assert(profileHero);
    const heroBefore=await page.locator('.music-profile-hero').boundingBox();
    await page.evaluate(() => { document.querySelector('.music-browser-scroll').scrollTop = 1e6; });
    await page.waitForFunction(() => document.querySelectorAll('#music-grid .music-card').length >= 48);
    assert(await page.evaluate(() => window.__profileHero === document.querySelector('.music-profile-hero')), 'paging must retain the profile header');
    const heroAfter=await page.locator('.music-profile-hero').boundingBox();
    assert(heroAfter.y<heroBefore.y-50,'profile hero must scroll with the results');
    await page.evaluate(()=>{document.querySelector('.music-browser-scroll').scrollTop=0;});
    await page.locator('.music-profile-more').click();
    await page.locator('#music-detail .music-identity-badges span').first().waitFor();
    assert.equal(await page.locator('#music-detail .music-identity-badges span[data-identity-kind=group]').first().innerText(), '乐团', 'the detail panel shows the same shared badge');
    await page.locator('#music-detail').getByRole('button', { name: '编辑资料', exact: true }).click();
    const editor = page.locator('.music-entry-dialog');
    await editor.getByLabel('乐队', { exact: true }).check();
    await editor.getByLabel('乐团', { exact: true }).uncheck();
    assert.equal(await editor.getByLabel('合唱团', { exact: true }).count(),1,'new manual presets appear dynamically');
    assert.equal(await editor.locator('input[aria-label=吉他],input[aria-label=指挥],input[aria-label=厂牌]').count(), 0, 'derived roles and unrelated kind classes stay out of manual choices');
    await editor.getByRole('button', { name: '保存档案', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.music-entry-dialog'));
    assert.deepEqual(saves[0].object.identity_ids, [uid(902)], 'group class saves through identity_ids');
    assert.deepEqual(saves[0].object.roles, [], 'manual classes must not populate role text');
    assert.equal(await page.locator('.music-profile-hero .music-profile-roles span').innerText(), '乐队', 'saved classification refreshes the profile cache');
    await page.locator('#music-detail .music-lifecycle summary').click();
    await page.locator('#music-detail .music-lifecycle-actions button').nth(1).click();
    let modal=page.locator('dialog[open]').last();
    await modal.getByRole('button',{name:'确认归档',exact:true}).click();
    assert.equal(archiveWrites.length,0,'archive reason is required');
    await modal.getByLabel('归档原因',{exact:true}).fill('Fixture archive');
    await modal.getByRole('button',{name:'确认归档',exact:true}).click();
    await page.locator('.music-archive-recovery').waitFor();
    assert.equal(archiveWrites[0].action,'archive');
    assert.equal(archiveWrites[0].body.confirm,true);
    assert.ok(archiveWrites[0].body.source_revisions[groups[0].id]);
    await page.locator('.music-archive-recovery').getByRole('button',{name:'恢复归档',exact:true}).click();
    modal=page.locator('dialog[open]').last();
    await modal.getByRole('button',{name:'确认恢复',exact:true}).click();
    assert.equal(archiveWrites.length,1,'restore reason is required');
    await modal.getByLabel('恢复原因',{exact:true}).fill('Fixture restore');
    await modal.getByRole('button',{name:'确认恢复',exact:true}).click();
    await page.waitForFunction(()=>!document.querySelector('.music-archive-recovery'));
    assert.equal(archiveWrites[1].action,'unarchive');
    assert.deepEqual(archiveWrites[1].body,{object_ids:[groups[0].id],reason:'Fixture restore',confirm:true});
    // Exercise the shipped theme renderer, preference request and computed CSS together.
    await page.evaluate(()=>{const dialog=document.createElement('dialog');dialog.id='fixture-theme';dialog.className='theme-dialog';const status=document.createElement('p');dialog.append(status);document.body.append(dialog);document.dispatchEvent(new CustomEvent('shiros-theme-render',{detail:{container:dialog,status}}));dialog.showModal();});
    assert.equal(await page.locator('#fixture-theme [data-palette]').count(),3);
    await page.locator('[data-palette=neumorphic]').click();
    await page.waitForFunction(()=>document.documentElement.dataset.theme==='neumorphic');
    assert.equal(await page.locator('body').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(240, 241, 243)');
    await page.locator('[data-palette=graphite]').click();
    assert.equal(await page.locator('html').evaluate(node=>getComputedStyle(node).getPropertyValue('--accent').trim()),'#eee','dark accent is white, not gold');
    await page.locator('[data-palette=neumorphic]').click();
    await page.waitForFunction(()=>document.querySelector('#fixture-theme>p').textContent==='主题已保存');
    await page.evaluate(()=>document.querySelector('#fixture-theme').close());
    await page.setViewportSize({width:1500,height:950});
    await page.screenshot({path:path.join(output,'neumorphic-profile.png')});
    if(await page.locator('#music-detail .music-detail-heading button').isVisible())await page.locator('#music-detail .music-detail-heading button').click();
    await page.locator('[data-library=recording]').click();
    await page.locator('#music-grid .music-card').first().click();
    await page.locator('.music-recording-hero').waitFor();
    await page.locator('.music-profile-more').click();
    await page.locator('#music-detail').getByRole('button', { name: '\u7f16\u8f91\u8d44\u6599', exact: true }).click();
    let recordingEditor = page.locator('.music-entry-dialog');
    await recordingEditor.getByRole('button', { name: '\u4fdd\u5b58\u6863\u6848', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.music-entry-dialog'));
    assert.equal(Object.hasOwn(saves.at(-1).object, 'location'), false, 'untouched null location is omitted');
    assert.equal(Object.hasOwn(saves.at(-1).object, 'relations'), false, 'untouched recording relations are omitted');
    await page.locator('#music-detail').getByRole('button', { name: '\u7f16\u8f91\u8d44\u6599', exact: true }).click();
    recordingEditor = page.locator('.music-entry-dialog');
    const recordingLocation = recordingEditor.getByLabel('\u5f55\u5236\u5730\u70b9', { exact: true });
    await recordingLocation.fill('Temporary hall');
    await recordingLocation.fill('');
    await recordingEditor.getByRole('button', { name: '\u4fdd\u5b58\u6863\u6848', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.music-entry-dialog'));
    assert.equal(saves.at(-1).object.location, '', 'an explicit clear is submitted');
    if(await page.locator('#music-detail .music-detail-heading button').isVisible())await page.locator('#music-detail .music-detail-heading button').click();
    await page.locator('.music-browse-heading button').first().click();
    await page.screenshot({path:path.join(output,'neumorphic-library.png')});
    await page.setViewportSize({ width: 390, height: 900 });
    await page.waitForTimeout(150);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), 'mobile viewport must not overflow');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ mode: 'isolated browser fixture', databaseWrites: 0, firstPageCards: 24, firstImageReads: firstImages, maxParallelImages: imageMax,
      classificationCollapseFetches: 0, hoverSweepFetches: 0, cachedBackFetches: 0, appendRebuilds: 0, failedPageRetryLoop: false,
      staleSearchDiscarded: true, profileHeaderScrolls: true, compactSort:true, threeThemes:true, groupClass: '乐队', identityIdsSaved: true, choirSelectable:true, archiveRestoreWire:true, mobileWidth: 390, errors }));
  } finally { await browser.close(); }
})().catch(error => { console.error(error.stack); process.exitCode = 1; }).finally(() => server.close());
