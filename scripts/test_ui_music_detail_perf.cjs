/* Read-only live click acceptance; never seed taxonomy or mutate the music library. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const session = JSON.parse(fs.readFileSync('.local/browser-session/session.json', 'utf8'));
const output = path.resolve('.local/performance-20261019');
const allowed = new Set(['list', 'detail', 'stats', 'taxonomy', 'image-read', 'listening',
  'profile-sections', 'browse-context', 'relation-context', 'relation-options', 'catalog-tree',
  'catalog-categories']);

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const errors = [], blocked = [], results = [];
  let page;
  try {
    page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
    page.setDefaultTimeout(20000);
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('shiros-locale', 'zh');
      localStorage.setItem('shiros-music-browsing', 'page');
    });
    await page.route('**/ui-api/music/**', route => {
      const action = new URL(route.request().url()).pathname.split('/').pop();
      if (allowed.has(action)) return route.continue();
      if (action === 'taxonomy-seed') return route.fulfill({ json: { seeded: 0 } });
      blocked.push(action);
      return route.fulfill({ status: 403, json: { error: 'test.read_only' } });
    });
    await page.goto(`http://127.0.0.1:${session.port}/#token=${session.token}`);
    await page.locator('[data-view=music]').click();
    for (const kind of ['recording', 'release', 'person']) {
      await page.locator('[data-library=' + (kind === 'person' ? 'people' : 'recording') + ']').click();
      const loaded = page.waitForResponse(response => {
        if (!response.url().endsWith('/ui-api/music/list')) return false;
        return response.request().postDataJSON().kind === kind;
      });
      await page.evaluate(value => {
        const select = document.querySelector('#music-kind');
        select.value = value;
        select.dispatchEvent(new Event('change'));
      }, kind);
      const response = await loaded;
      const first = (await response.json()).items[0];
      assert(first, 'library must contain a card');
      const card = page.locator(`#music-grid .music-card[data-music-id="${first.id}"]`);
      await card.waitFor();
      console.log(JSON.stringify({ step: 'click', kind, id: first.id }));
      const start = Date.now();
      await card.click();
      await page.waitForFunction(value => {
        if (value === 'release') {
          const release = document.querySelector('.music-release-page');
          return release && !release.hidden && !!release.querySelector('h2');
        }
        const header = document.querySelector('.music-profile-page');
        return header && !header.hidden && !header.hasAttribute('aria-busy') &&
          !!header.querySelector('.music-profile-more,.music-details-link');
      }, kind);
      results.push({ kind, click_to_content_ms: Date.now() - start });
      assert(await page.locator((kind === 'release' ? '.music-release-page' : '.music-profile-page') + ' h2').first().innerText());
    }
    await page.screenshot({ path: path.join(output, 'ui-after.png') });
    assert.deepEqual(errors, []);
    assert.deepEqual(blocked, []);
    fs.writeFileSync(path.join(output, 'ui-after.json'), JSON.stringify({ results, errors, blocked }, null, 2));
    console.log(JSON.stringify({ results, errors, blocked }));
  } catch (error) {
    if (page) {
      await page.screenshot({ path: path.join(output, 'ui-failure.png') });
      console.log(JSON.stringify({ errors, blocked, results, header: await page.locator('.music-profile-page').evaluate(node => ({ hidden: node.hidden, busy: node.getAttribute('aria-busy'), text: node.innerText.slice(0, 300) })) }));
    }
    throw error;
  } finally { await browser.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
