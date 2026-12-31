const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const window={};
vm.runInNewContext(fs.readFileSync('src/shiros/apps/web/literature-import.js','utf8'),{window,TextDecoder,Uint8Array});
const importer=window.ShirosLiteratureImport;
const file=(data,name='book.txt')=>({name,size:data.length,arrayBuffer:async()=>Uint8Array.from(data).buffer});

test('UTF-8 book larger than the old cap retains its last character',async()=>{
  const body='章节正文 🌙\n\n'.repeat(40000)+'THE END';
  const result=await importer.readFile(file(Buffer.from(body)));
  assert.equal(result.body,body);assert.equal(result.chars,[...body].length);
  assert.equal(result.encoding,'utf-8');
});
test('UTF-16 BOM, GBK fallback and explicit encoding preserve text',async()=>{
  const utf16=Buffer.concat([Buffer.from([255,254]),Buffer.from('原文 🌙\r\n终','utf16le')]);
  assert.equal((await importer.readFile(file(utf16))).body,'原文 🌙\n终');
  const gbk=Buffer.from([0xd6,0xd0,0xce,0xc4]);
  assert.equal((await importer.readFile(file(gbk))).body,'中文');
  assert.equal((await importer.readFile(file(gbk),'gb18030')).body,'中文');
  await assert.rejects(importer.readFile(file(gbk),'utf-8'),{code:'literature.file_encoding'});
});
test('wrong format, oversized, empty and binary files are rejected',async()=>{
  await assert.rejects(importer.readFile(file(Buffer.from('x'),'book.epub')),{code:'literature.file_type'});
  await assert.rejects(importer.readFile({name:'book.txt',size:importer.maxBytes+1,arrayBuffer:()=>{throw Error('Must not read');}}),{code:'literature.file_too_large'});
  await assert.rejects(importer.readFile(file(Buffer.from('  \r\n'))),{code:'literature.empty_file'});
  await assert.rejects(importer.readFile(file(Buffer.from([65,0,66]))),{code:'literature.file_encoding'});
});
test('text over the character limit is rejected rather than clipped',async()=>{
  await assert.rejects(importer.readFile(file(Buffer.from('x'.repeat(importer.maxChars+1)))),{code:'literature.text_too_large'});
});
