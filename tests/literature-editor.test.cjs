const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Draft,parse,ranges,diff,pageSize}=require('../src/shiros/apps/web/literature-editor-model.js');
const section=(id,title,paragraphs)=>({id,title,paragraphs});
test('multi-million-character chapters expose bounded pages without losing a character',()=>{
 const body=('正文 🌙\n'.repeat(400000)),pages=ranges(body);
 assert.ok(pages.length>100);assert.equal(pages.map(p=>body.slice(p.start,p.end)).join(''),body);
 for(const p of pages){assert.ok(p.end-p.start<=pageSize);assert.ok(!/^[\udc00-\udfff]/.test(body.slice(p.start,p.end)));}
});
test('editing one chapter sends only that chapter and retains literal heading lines',()=>{
 const draft=new Draft([section('a','第一章',['一','二']),section('b','第二章',['后文'])]);
 draft.set(0,0,'一\n\n# 这是正文，不是新章节','第一章');
 const result=draft.prepare({text_id:'text'},false),payload=JSON.parse(result.payload);
 assert.equal(result.action,'text-chapters-save');assert.equal(payload.chapters.length,1);
 assert.equal(payload.chapters[0].section_id,'a');assert.equal(result.sections[0].paragraphs[1],'# 这是正文，不是新章节');
 assert.equal(draft.page(1).body,'后文');
});
test('drafts survive chapter and page switches; reverting produces no text patch',()=>{
 const source='长'.repeat(50000),draft=new Draft([section('a','长章',[source]),section('b','次章',['次'])]);
 draft.set(0,0,'改'+draft.page(0).body.slice(1),'长章');draft.set(1,0,'次改','次章');
 assert.ok(draft.page(0).body.startsWith('改'));assert.equal(draft.page(1).body,'次改');
 draft.set(0,0,'长'+draft.page(0).body.slice(1),'长章');
 assert.equal(JSON.parse(draft.prepare({},false).payload).chapters.length,1);
});
test('UTF-16 diffs never split surrogate pairs',()=>{
 for(const [before,after] of [['a😀b','a😁b'],['😀甲乙','😀新乙'],['甲😀','甲🌙'],['x','😀x'],['😀x','x']]){
  const edits=diff(before,after);let result=before;
  for(const edit of edits.reverse())result=result.slice(0,edit.start)+edit.body+result.slice(edit.end);
  assert.equal(result,after);for(const edit of edits){assert.ok(!/^[\udc00-\udfff]/.test(before.slice(edit.start)));assert.ok(!/^[\udc00-\udfff]/.test(before.slice(edit.end)));}
 }
});
test('file parsing matches paragraph and chapter conventions; export and replacement retain the ending',()=>{
 const source='# 一\r\n\r\n诗行一\r\n诗行二\r\n\r\n# 二\r\n\r\n终 🌙',draft=new Draft(parse(source));
 assert.equal(draft.page(0).body,'诗行一\n诗行二');assert.equal(draft.page(1).body,'终 🌙');
 const result=draft.prepare({},true);assert.equal(JSON.parse(result.payload).body,draft.export());assert.equal(result.sections[1].paragraphs[0],'终 🌙');
});
test('titles can change without a body patch and blank chapters cannot silently erase text',()=>{
 const draft=new Draft([section('stable','旧名',['正文'])]);draft.set(0,0,'正文','新名');
 assert.deepEqual(JSON.parse(draft.prepare({},false).payload).chapters,[{section_id:'stable',title:'新名',edits:[]}]);
 draft.set(0,0,'','新名');assert.throws(()=>draft.prepare({},false),error=>error.code==='literature.invalid_text');
});
test('the real worker boots without a window and initializes book-length input',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),replies=[];
 const context=vm.createContext({TextDecoder,Uint8Array,Blob,self:{postMessage:value=>replies.push(value)}});
 context.importScripts=(...paths)=>{for(const path of paths)vm.runInContext(fs.readFileSync('src/shiros/apps/web/'+path.split('/').at(-1),'utf8'),context);};
 vm.runInContext(fs.readFileSync('src/shiros/apps/web/literature-editor-worker.js','utf8'),context);
 await context.self.onmessage({data:{id:1,action:'init',sections:[section('a','长章',['文'.repeat(2700000)])]}});
 assert.equal(replies[0].error,undefined);assert.ok(replies[0].result[0].pages>100);
 await context.self.onmessage({data:{id:2,action:'page',section:0,page:0}});
 assert.equal(replies[1].result.body.length,20000);
});
