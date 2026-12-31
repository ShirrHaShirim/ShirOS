/* Browser regression checks for the real files module, with a deterministic API. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require(process.env.SHIROS_PLAYWRIGHT || 'playwright');
const root = path.resolve(__dirname, '../src/shiros/apps/web');
const output = path.resolve('.local/files-workspace-20261104');
const keep = new Set(['i18n.js', 'i18n-en.js', 'feedback.js', 'ui-motion.js', 'workspace-assets.js', 'review-mode-picker.js', 'files.js']);
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<script\b[^>]*src="\/assets\/([^"/]+)"[^>]*><\/script>/g, (tag, file) => keep.has(file) ? tag : '');
const server = http.createServer((req, res) => {
  if (req.url === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); return; }
  const file = path.resolve(root, decodeURIComponent(req.url).replace(/^\/assets\//, ''));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
  res.setHeader('Content-Type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
(async () => {
  fs.mkdirSync(output, {recursive:true});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({channel:process.env.SHIROS_BROWSER_CHANNEL || 'msedge', headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1360,height:900}, reducedMotion:'reduce'});
    const errors = [], calls = [], folders = [{id:'folder-1',name:'项目资料',parent_id:null}];
    let seq = 1, failOnce = true;
    const files = [{id:'file-1',filename:'阅读笔记.md',size:2400,updated_at:'2026-11-04T12:00:00Z',folder_id:null}];
    page.on('pageerror', e => errors.push(e.message));
    const chain = id => { const f=folders.find(x=>x.id===id); return f ? [...chain(f.parent_id),{id:f.id,name:f.name}] : []; };
    await page.route('**/ui-api/**', async route => {
      const action=route.request().url().split('/').pop(), data=route.request().postDataJSON(); calls.push({action,data});
      let result={};
      if(action==='list') {
        const items=files.filter(x=>data.query ? x.filename.includes(data.query) : x.folder_id===(data.folder_id||null));
        result={items:items.slice(data.offset||0,(data.offset||0)+50).map(x=>({...x,folder_path:chain(x.folder_id)})),total:items.length,breadcrumb:chain(data.folder_id),folders:data.query?[]:folders.filter(x=>x.parent_id===(data.folder_id||null)).map(x=>({...x,file_count:files.filter(f=>f.folder_id===x.id).length,folder_count:folders.filter(f=>f.parent_id===x.id).length}))};
      } else if(action==='folder-create') {
        if(!data.name.trim()) { await route.fulfill({status:400,json:{error:'files.invalid_folder_name'}});return; }
        result={id:'folder-'+(++seq),name:data.name,parent_id:data.folder_id||null};folders.push(result);
      } else if(action==='folder-tree') result={folders:folders.map(x=>({...x,path:chain(x.id).map(p=>p.name).join(' / ')}))};
      else if(action==='upload') {
        if(data.filename==='retry.txt' && failOnce){failOnce=false;await route.fulfill({status:503,json:{error:'files.operation_failed'}});return;}
        result={id:'file-'+(++seq),filename:data.filename,size:Buffer.from(data.data,'base64').length,updated_at:'2026-11-04T13:00:00Z',folder_id:data.folder_id||null};files.push(result);
      } else if(action==='file-move') { files.find(x=>x.id===data.id).folder_id=data.target_folder_id;result={ok:true}; }
      else if(action==='delete') {files.splice(files.findIndex(x=>x.id===data.id),1);result={ok:true};}
      else if(action==='read') {await route.fulfill({body:'synthetic download',contentType:'application/octet-stream'});return;}
      await route.fulfill({json:result});
    });
    await page.goto('http://127.0.0.1:'+server.address().port+'/');
    assert.equal(await page.evaluate(() => typeof window.ShirosFileFilters), 'undefined');
    await page.route('**/assets/files.js', route => route.abort(), {times:1});
    await assert.rejects(page.evaluate(() => ShirosWorkspaceAssets.load('files')), /asset_unavailable/);
    await page.evaluate(() => Promise.all([ShirosWorkspaceAssets.load('files'), ShirosWorkspaceAssets.load('files')]));
    assert.equal(await page.locator('script[src="/assets/files.js"]').count(), 1);
    await page.evaluate(()=>{document.querySelectorAll('.view').forEach(x=>x.classList.add('hidden'));document.querySelector('#files-view').classList.remove('hidden');document.dispatchEvent(new Event('shiros-files-open'));});
    const fileRow = name => page.locator('#files-list .file-row').filter({has:page.locator('h3', {hasText:name})});
    await fileRow('阅读笔记.md').waitFor();
    assert.equal(await fileRow('阅读笔记.md').locator('button').count(),0);
    await fileRow('阅读笔记.md').click();assert.equal(await page.getByRole('menu').count(),0);
    await fileRow('阅读笔记.md').click({button:'right'});
    await page.getByRole('menuitem',{name:'下载 阅读笔记.md',exact:true}).waitFor();
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('menu').count(),0);
    assert(await fileRow('阅读笔记.md').evaluate(x=>x===document.activeElement));
    await page.locator('#files-new-folder').click();
    await page.locator('.file-text-input').fill('新文件夹');
    await page.getByRole('button',{name:'创建',exact:true}).click();
    await page.getByRole('button',{name:'新文件夹',exact:true}).waitFor();
    const batch=[{name:'first.txt',mimeType:'text/plain',buffer:Buffer.from('first')},{name:'retry.txt',mimeType:'text/plain',buffer:Buffer.from('retry')},{name:'last.txt',mimeType:'text/plain',buffer:Buffer.from('last')}];
    await page.locator('#files-upload').setInputFiles(batch);
    await page.getByRole('button',{name:'重试未完成项',exact:true}).waitFor();
    assert.match(await page.locator('.file-batch-summary').innerText(),/已导入 2 \/ 3/);
    await page.screenshot({path:path.join(output,'batch-results.png')});
    await page.getByRole('button',{name:'重试未完成项',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.file-batch-summary').textContent.includes('已导入 3 / 3'));
    assert.equal(files.filter(x=>x.filename==='first.txt').length,1);
    assert.equal(files.filter(x=>x.filename==='last.txt').length,1);
    await page.getByRole('button',{name:'完成',exact:true}).click();
    await fileRow('first.txt').dragTo(fileRow('项目资料'));
    await page.waitForFunction(()=>!Array.from(document.querySelectorAll('#files-list h3')).some(x=>x.textContent==='first.txt'));
    assert.equal(files.find(x=>x.filename==='first.txt').folder_id,'folder-1');
    // Native file drops on a folder import into that folder, without navigating.
    await fileRow('项目资料').evaluate(node=>{const dataTransfer=new DataTransfer();dataTransfer.items.add(new File(['dropped'],'dropped.txt',{type:'text/plain'}));node.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer}));});
    await page.getByRole('button',{name:'完成',exact:true}).waitFor();
    assert.equal(files.find(x=>x.filename==='dropped.txt').folder_id,'folder-1');
    await page.getByRole('button',{name:'完成',exact:true}).click();
    await page.getByRole('button',{name:'项目资料',exact:true}).click();
    await fileRow('first.txt').waitFor();
    // Moving to the root through the breadcrumb.
    await fileRow('first.txt').dragTo(page.locator('.files-crumb-button'));
    await page.waitForFunction(()=>!Array.from(document.querySelectorAll('#files-list h3')).some(x=>x.textContent==='first.txt'));
    assert.equal(files.find(x=>x.filename==='first.txt').folder_id,null);
    await page.locator('.files-crumb-button').click();
    await fileRow('阅读笔记.md').click({button:'right'});
    await page.getByRole('menuitem',{name:'移动 阅读笔记.md',exact:true}).click();
    await page.locator('.file-folder-select').selectOption('folder-1');
    await page.getByRole('button',{name:'移动',exact:true}).click();
    await page.waitForFunction(()=>!Array.from(document.querySelectorAll('#files-list h3')).some(x=>x.textContent==='阅读笔记.md'));
    await fileRow('first.txt').click({button:'right'});
    const download=page.waitForEvent('download');
    await page.getByRole('menuitem',{name:'下载 first.txt',exact:true}).click();
    assert.equal((await download).suggestedFilename(),'first.txt');
    await fileRow('last.txt').click({button:'right'});
    await page.getByRole('menuitem',{name:'删除 last.txt',exact:true}).click();
    await page.getByRole('button',{name:'取消',exact:true}).click();
    await fileRow('last.txt').waitFor();
    await fileRow('last.txt').click({button:'right'});
    await page.getByRole('menuitem',{name:'删除 last.txt',exact:true}).click();
    await page.getByRole('button',{name:'删除文件',exact:true}).click();
    await page.waitForFunction(()=>!Array.from(document.querySelectorAll('#files-list h3')).some(x=>x.textContent==='last.txt'));
    await page.screenshot({path:path.join(output,'list.png')});
    await page.locator('#files-view-grid').click();
    await fileRow('first.txt').click({button:'right'});
    await page.screenshot({path:path.join(output,'grid-menu.png')});
    const rect=await page.getByRole('menu').boundingBox();
    assert(rect.x>=0&&rect.y>=0&&rect.x+rect.width<=1360&&rect.y+rect.height<=900);
    await page.keyboard.press('Escape');
    await page.setViewportSize({width:600,height:800});
    await page.screenshot({path:path.join(output,'compact.png')});
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({passed:true,checks:'folder creation, quiet rows, context/keyboard menus, batch failure/retry, native drop, file/breadcrumb drag, move dialog, download, delete, grid, compact layout',apiCalls:calls.length,screenshots:output}));
  } finally { await browser.close(); server.close(); }
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
