/* Real read-only regression for the repaired Takacs formation credit. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.SHIROS_PLAYWRIGHT||'playwright');
const out=path.resolve('.local/music-repair-0719');
const session=JSON.parse(fs.readFileSync('.local/browser-session/session.json','utf8'));
const id='079e1cef-419e-4fba-b08a-4b9787d1272b';
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 const errors=[];
 try {
  const page=await browser.newPage({viewport:{width:1500,height:950},reducedMotion:'reduce'});
  page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{localStorage.setItem('shiros-locale','zh');localStorage.setItem('shiros-music-browsing','page');});
  const reads=new Set(['list','detail','taxonomy','image-read','profile-sections','relation-context','browse-context','relation-options']);
  await page.route('**/ui-api/music/**',route=>{
   const action=new URL(route.request().url()).pathname.split('/').pop();
   if(reads.has(action))return route.continue();
   if(action==='taxonomy-seed')return route.fulfill({json:{seeded:0}});
   return route.fulfill({status:403,json:{error:'test.read_only'}});
  });
  await page.goto(`http://127.0.0.1:${session.port}/#token=${session.token}`);
  await page.locator('[data-view=music]').click();
  await page.locator('#music-grid .music-card').first().waitFor();
  await page.locator('[data-library=people]').click();
  await page.evaluate(()=>{const s=document.querySelector('#music-kind');s.value='group';s.dispatchEvent(new Event('change'));});
  await page.locator('#music-search').fill('Takács');
  await page.locator(`.music-card[data-music-id="${id}"]`).click();
  const hero=page.locator('.music-profile-roles span').filter({hasText:'弦乐四重奏'});
  await hero.waitFor();assert.equal(await hero.count(),1);
  await page.locator('.music-profile-more,.music-details-link').first().click();
  const badge=page.locator('#music-detail .music-identity-badges span').filter({hasText:'弦乐四重奏'});
  await badge.waitFor();assert.equal(await badge.count(),1);
  assert.equal(await badge.getAttribute('data-identity-derived'),'true');
  await page.screenshot({path:path.join(out,'takacs-identity-ui.png')});
  assert.deepEqual(errors,[]);
  const result={id,heroBadge:'弦乐四重奏',detailBadge:'弦乐四重奏',derived:true,productionWrites:0,errors};
  fs.writeFileSync(path.join(out,'takacs-ui-readback.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));
 }finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
