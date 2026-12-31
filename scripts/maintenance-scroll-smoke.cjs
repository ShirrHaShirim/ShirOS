// Read-only live browser regression; extra long content exists only in the test DOM.
const { chromium } = require(process.env.SHIROS_PLAYWRIGHT || 'playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.join(root, '.local/maintenance-scroll-20261030');
const session = JSON.parse(fs.readFileSync(path.join(root, '.local/browser-session/session.json')));
const pause = page => page.waitForTimeout(250);
async function metrics(locator) {
  return locator.evaluate(n => ({ height: n.clientHeight, content: n.scrollHeight,
    top: n.scrollTop, bottom: n.getBoundingClientRect().bottom }));
}
async function wheel(page, locator) {
  const box = await locator.boundingBox();
  await page.mouse.move(box.x + box.width - 20, Math.min(box.y + 120, page.viewportSize().height - 50));
  await page.mouse.wheel(0, 700);
  await pause(page);
}
(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const results = [], errors = [], writes = [];
  try {
    for (const size of [{width:1440,height:800},{width:1000,height:600},{width:390,height:700}]) {
      const page = await browser.newPage({ viewport: {width:1440,height:800} });
      page.on('pageerror', e => errors.push(e.message));
      page.on('request', r => {
        if (/\/ui-api\/knowledge\//.test(r.url()) &&
            !/\/(domains|jobs|versions|detail|evidence)$/.test(r.url())) writes.push(r.url().split('/').pop());
      });
      await page.goto(`http://127.0.0.1:${session.port}/#token=${session.token}`);
      await page.locator('[data-view=knowledge]').click();
      await page.waitForFunction(() => document.querySelector('#knowledge-view').getAttribute('aria-busy') === 'false');
      await page.setViewportSize(size);
      if (size.width <= 600) {
        if (await page.locator('.sidebar.open').count()) await page.locator('#mobile-nav-toggle').click();
        await pause(page);
      }
      const narrow = size.width <= 600;
      const scroller = page.locator(narrow ? '.knowledge-workspace' : '#knowledge-layers');
      const before = await metrics(scroller);
      assert(before.content > before.height, 'Fixture must overflow');
      assert(before.bottom <= size.height + 1, 'Scroller must fit the viewport');
      await wheel(page, scroller);
      assert((await metrics(scroller)).top > 0, 'Wheel must move the actual scroller');
      await scroller.focus();
      await page.keyboard.press('End');
      await pause(page);
      const end = await metrics(scroller);
      assert(end.top >= end.content - end.height - 2, 'Keyboard must reach the bottom');
      if (narrow) {
        const bottom = await page.locator('.knowledge-sidebar-note').boundingBox();
        assert(bottom.y + bottom.height <= size.height + 1, 'Bottom controls must be reachable');
        await scroller.evaluate(n => { n.scrollTop = 500; });
      }
      // Open a visible summary, read long content, and verify return position.
      const cardIndex = await page.locator('#knowledge-layers .knowledge-card').evaluateAll(cards =>
        cards.findIndex(n => { const r = n.getBoundingClientRect(); return r.top >= 220 && r.bottom < innerHeight - 5; }));
      assert(cardIndex >= 0, `A summary card must be reachable at ${size.width}`);
      const saved = (await metrics(scroller)).top;
      await page.locator('#knowledge-layers .knowledge-card').nth(cardIndex).click();
      await page.locator('.knowledge-detail-scroll').waitFor();
      await page.locator('.knowledge-detail-scroll').evaluate(n => {
        const p = document.createElement('p'); p.textContent = 'Scroll regression fixture. '.repeat(1500); n.append(p);
      });
      const reader = page.locator('.knowledge-detail-scroll');
      await wheel(page, reader);
      assert((await metrics(reader)).top > 0, 'Reader must scroll');
      assert((await metrics(reader)).bottom <= size.height + 1, 'Reader must fit the viewport');
      await page.locator('.knowledge-detail-heading button').first().click();
      await page.locator('#knowledge-detail').waitFor({state:'hidden'});
      assert(Math.abs((await metrics(scroller)).top - saved) <= 2, 'Back must restore overview scroll');
      await page.screenshot({path:path.join(output, `summary-${size.width}.png`)});
      // Exercise the task tab with enough DOM-only cards to overflow every layout.
      await page.locator('.knowledge-workspace').evaluate(n => { n.scrollTop = 0; });
      await page.locator('#knowledge-tab-jobs').click();
      await page.locator('#knowledge-jobs').evaluate(n => {
        n.replaceChildren();
        for (let i = 0; i < 30; i++) {
          const card = document.createElement('article'); card.className = 'knowledge-card';
          for (let line = 0; line < 4; line++) { const p = document.createElement('p'); p.textContent = `Synthetic task ${i + 1} line ${line + 1}`; card.append(p); }
          n.append(card);
        }
      });
      const jobs = page.locator(narrow ? '.knowledge-workspace' : '#knowledge-jobs');
      await wheel(page, jobs);
      assert((await metrics(jobs)).top > 0, 'Task list must scroll');
      await jobs.focus(); await page.keyboard.press('End'); await pause(page);
      const jobEnd = await metrics(jobs);
      assert(jobEnd.top >= jobEnd.content - jobEnd.height - 2, 'Task bottom must be reachable');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      if (!narrow) {
        await page.locator('.knowledge-domain-settings summary').click();
        const sidebar = page.locator('.knowledge-sidebar');
        assert((await metrics(sidebar)).bottom <= size.height + 1, 'Settings must fit the viewport');
        await sidebar.focus(); await page.keyboard.press('End'); await pause(page);
        const sideEnd = await metrics(sidebar);
        assert(sideEnd.top >= sideEnd.content - sideEnd.height - 2, 'Expanded settings bottom must be reachable');
      }
      await page.screenshot({path:path.join(output, `verified-${size.width}.png`)});
      results.push({size, summary:before, summaryEnd:end.top, returnRestored:true, reader:true, jobs:jobEnd});
      await page.close();
    }
    assert.deepEqual(errors, []); assert.deepEqual(writes, []);
    const result = {results, errors, knowledgeWrites:writes, syntheticTaskCards:'DOM only'};
    fs.writeFileSync(path.join(output, 'verification.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } finally { await browser.close(); }
})().catch(e => { console.error(e.stack); process.exitCode = 1; });
