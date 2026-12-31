// Exercise real maintenance UI with intercepted mutation responses and virtual time.
const {chromium} = require(process.env.SHIROS_PLAYWRIGHT || 'playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname,'..'), output = path.join(root,'.local/maintenance-scroll-20261030');
const session = JSON.parse(fs.readFileSync(path.join(root,'.local/browser-session/session.json')));
(async () => {
  const browser = await chromium.launch({channel:'msedge',headless:true});
    const checks = [], errors = []; let intercepted = 0, mode = 'success', release, requested;
  try {
    const page = await browser.newPage({viewport:{width:1440,height:800}});
    page.on('pageerror',e => errors.push(e.message));
    await page.clock.install();
    await page.route('**/ui-api/knowledge/enqueue',async route => {
      intercepted++; const current = mode;
      if (current.startsWith('late')) await new Promise(resolve => {release=resolve; requested();});
      await route.fulfill(current.includes('error')
        ? {status:503,json:{error:'Synthetic notification failure'}} : {json:{state:'unchanged'}});
    });
    await page.goto(`http://127.0.0.1:${session.port}/#token=${session.token}`);
    await page.locator('[data-view=knowledge]').click();
    const settled = () => page.waitForFunction(() => document.querySelector('#knowledge-view').getAttribute('aria-busy') !== 'true');
    await settled();
    const notice = page.locator('#knowledge-message');
    async function trigger(next='success') {
      await settled();
      mode=next; const response=page.waitForResponse(r => r.url().endsWith('/knowledge/enqueue'));
      await page.locator('#knowledge-enqueue').click(); await response;
      await page.waitForFunction(() => document.querySelector('#knowledge-message .knowledge-message-copy'));
    }
    await trigger();
    assert(await notice.isVisible()); assert.equal(await notice.locator('button').count(),1);
    await page.clock.fastForward(6000); assert.equal(await notice.isVisible(),false);
    checks.push('success expires after 5 seconds');
    await trigger('error');
    assert(await notice.evaluate(n => n.classList.contains('is-error')));
    await page.clock.fastForward(6000); assert(await notice.isVisible());
    await page.clock.fastForward(5000); assert.equal(await notice.isVisible(),false);
    checks.push('failure expires after 10 seconds');
    await trigger(); await page.clock.fastForward(4000); await trigger('error');
    await page.clock.fastForward(2000); assert(await notice.isVisible());
    assert((await notice.innerText()).includes('Synthetic notification failure'));
    await page.clock.fastForward(9000); assert.equal(await notice.isVisible(),false);
    checks.push('new notification replaces content and resets timer');
    await trigger(); await notice.getByRole('button',{name:'关闭提示'}).click();
    assert.equal(await notice.isVisible(),false);
    await page.evaluate(() => window.ShirosI18n.setLocale('en'));
    assert.equal(await notice.isVisible(),false);
    await trigger(); await notice.getByRole('button',{name:'Dismiss notification'}).click();
    assert.equal(await notice.isVisible(),false);
    await page.evaluate(() => window.ShirosI18n.setLocale('zh'));
    checks.push('manual close and locale changes do not resurrect dismissed text');
    await trigger(); await page.locator('[data-view=memory]').click();
    assert.equal(await notice.textContent(),'');
    await page.locator('[data-view=knowledge]').click(); await settled();
    assert.equal(await notice.isVisible(),false);
    checks.push('leaving and returning clears notification');
    for (const lateMode of ['late-success','late-error']) {
      mode=lateMode; const pending = new Promise(resolve => {requested=resolve;});
      const response=page.waitForResponse(r => r.url().endsWith('/knowledge/enqueue'));
      await page.locator('#knowledge-enqueue').click(); await pending;
      await page.locator('[data-view=memory]').click();
      await page.locator('[data-view=knowledge]').click();
      release(); await response; await settled(); await page.waitForTimeout(100);
      assert.equal(await notice.isVisible(),false); checks.push(`${lateMode} cannot restore old notification`);
    }
    await page.setViewportSize({width:390,height:700}); await page.waitForTimeout(250);
    await trigger();
    const close=await notice.locator('button').boundingBox();
    assert(close.x>=0 && close.x+close.width<=390);
    await notice.locator('button').click(); assert.equal(await notice.isVisible(),false);
    checks.push('narrow viewport close remains reachable');
    assert.deepEqual(errors,[]);
    fs.mkdirSync(output,{recursive:true});
    const result={checks,interceptedMutationRequests:intercepted,errors};
    fs.writeFileSync(path.join(output,'message-verification.json'),JSON.stringify(result,null,2));
    console.log(JSON.stringify(result,null,2));
  } finally {await browser.close();}
})().catch(e => {console.error(e.stack);process.exitCode=1;});
