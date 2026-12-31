// Real UI timings plus deliberately delayed read responses; no mutations.
const {chromium}=require(process.env.SHIROS_PLAYWRIGHT || 'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.local/maintenance-scroll-20261030');
const session=JSON.parse(fs.readFileSync(path.join(root,'.local/browser-session/session.json')));
const url=`http://127.0.0.1:${session.port}/#token=${session.token}`;
const loaded=p=>p.waitForFunction(()=>document.querySelector('#knowledge-layers .knowledge-card') && document.querySelector('#knowledge-view').getAttribute('aria-busy')==='false');
const click=locator=>locator.evaluate(n=>{const t=performance.now();n.click();return performance.now()-t;});
(async()=>{
 const b=await chromium.launch({channel:'msedge',headless:true});const errors=[],long=[],requests=[];
 try{
  const p=await b.newPage({viewport:{width:1440,height:800}});
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(r.url().includes('/ui-api/knowledge/'))requests.push(r.url().split('/').pop());});
  await p.goto(url);
  await p.evaluate(()=>{window.__maintenanceLong=[];new PerformanceObserver(l=>window.__maintenanceLong.push(...l.getEntries().map(e=>e.duration))).observe({type:'longtask'});});
  const t=Date.now(),enter=await click(p.locator('[data-view=knowledge]'));await loaded(p);const initial=Date.now()-t;
  const details=[];
  for(let i=0;i<await p.locator('#knowledge-layers .knowledge-card').count();i++){
   const open=await click(p.locator('#knowledge-layers .knowledge-card').nth(i));
   await p.locator('.knowledge-detail-scroll').waitFor();
   const revisions=await p.locator('.knowledge-revision-cards .knowledge-open-card').count();
   if(revisions){await click(p.locator('.knowledge-revision-cards .knowledge-open-card').first());await p.locator('.knowledge-detail-scroll').waitFor();await click(p.locator('.knowledge-detail-heading button').first());}
   const back=await click(p.locator('.knowledge-detail-heading button').first());
   await p.locator('#knowledge-detail').waitFor({state:'hidden'});details.push({open,back,revisions});
  }
  const before=requests.length,transitions=[];
  for(let i=0;i<5;i++){
   const close=await click(p.locator('[data-view=memory]'));
   const open=await click(p.locator('[data-view=knowledge]'));transitions.push({open,close});
  }
  assert.equal(requests.length,before,'Warm reentry must reuse current data');
  // Returning while an initial read is pending must abort it and start a fresh read.
  const delayed=await b.newPage();let first=true,release,entered;
  const pending=new Promise(r=>entered=r),gate=new Promise(r=>release=r),aborted=[];
  delayed.on('pageerror',e=>errors.push(e.message));
  delayed.on('requestfailed',r=>{if(r.url().includes('/knowledge/'))aborted.push(r.url().split('/').pop());});
  await delayed.route('**/ui-api/knowledge/domains',async route=>{
   if(!first)return route.continue();first=false;entered();await gate;
   try{await route.fulfill({json:{items:[],layers:[],art_types:[]}});}catch{}
  });
  await delayed.goto(url);await click(delayed.locator('[data-view=knowledge]'));await pending;
  const pendingClose=await click(delayed.locator('[data-view=memory]'));
  await click(delayed.locator('[data-view=knowledge]'));release();await loaded(delayed);
  assert(aborted.includes('domains'),'Leaving must abort the old overview read');
  assert.equal(await delayed.locator('#knowledge-message').textContent(),'');
  // A pending task detail must remain immediately escapable.
  const fakeJob='71000000-0000-4000-8000-000000000001';let releaseEvidence,enteredEvidence;
  const evidencePending=new Promise(r=>enteredEvidence=r),evidenceGate=new Promise(r=>releaseEvidence=r);
  await delayed.route('**/ui-api/knowledge/jobs',r=>r.fulfill({json:{items:[{id:fakeJob,head_id:null,state:'cancelled',reason:'manual'}],total:1}}));
  await delayed.route('**/ui-api/knowledge/evidence',async r=>{enteredEvidence();await evidenceGate;try{await r.fulfill({json:{state:'cancelled',items:[],total:0}});}catch{}});
  await delayed.locator('#knowledge-refresh').click();await loaded(delayed);
  await delayed.locator('#knowledge-tab-jobs').click();
  await click(delayed.locator('.knowledge-job-open').first());await evidencePending;
  const pendingDetailBack=await click(delayed.locator('.knowledge-detail-heading button').first());
  await delayed.locator('#knowledge-detail').waitFor({state:'hidden'});releaseEvidence();
  await delayed.waitForTimeout(100);
  assert(aborted.includes('evidence'),'Returning must abort the pending task read');
  // A revision not in the current page must also be cancellable.
  let releaseVersion,enteredVersion;
  const versionPending=new Promise(r=>enteredVersion=r),versionGate=new Promise(r=>releaseVersion=r);
  await delayed.route('**/ui-api/knowledge/layers',async r=>{
   const response=await r.fetch(),data=await response.json();
   data.items[0].revision=999;data.items[0].versions=[];
   await r.fulfill({response,json:data});
  });
  await delayed.route('**/ui-api/knowledge/versions',async r=>{enteredVersion();await versionGate;try{await r.fulfill({json:{items:[]}});}catch{}});
  await delayed.locator('#knowledge-refresh').click();await loaded(delayed);
  await delayed.locator('#knowledge-tab-synthesis').click();
  await click(delayed.locator('#knowledge-layers .knowledge-card').first());await versionPending;
  const pendingRevisionBack=await click(delayed.locator('.knowledge-detail-heading button').first());
  await delayed.locator('#knowledge-detail').waitFor({state:'hidden'});releaseVersion();await delayed.waitForTimeout(100);
  assert(aborted.includes('versions'),'Returning must abort the pending revision read');
  long.push(...await p.evaluate(()=>window.__maintenanceLong));assert.deepEqual(errors,[]);
  const result={initialLoadMs:initial,enterHandlerMs:enter,details,transitions,pendingCloseMs:pendingClose,pendingDetailBackMs:pendingDetailBack,pendingRevisionBackMs:pendingRevisionBack,abortedReads:aborted,longTasksMs:long,errors};
  fs.writeFileSync(path.join(out,'ui-performance.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
 }finally{await b.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
