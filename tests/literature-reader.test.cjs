const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const window={};
vm.runInNewContext(fs.readFileSync('src/shiros/apps/web/literature-reader.js','utf8'),{window});
const {alignChapters,chunkParagraphs}=window.ShirosLiteratureReader;
const chapter=(id,title)=>({id,title,paragraphs:[title]});
test('different language chapter names align by ordinal when counts match',()=>{
 const left=[chapter('a','THE SISTERS'),chapter('b','THE DEAD')],right=[chapter('x','姐妹'),chapter('y','死者')];
 const rows=alignChapters(left,right);assert.equal(rows[0].translation,right[0]);assert.equal(rows[1].translation,right[1]);
});
test('an extra introduction does not offset matching chapters',()=>{
 const left=[chapter('a','Chapter One'),chapter('b','Chapter Two')],right=[chapter('p','Preface'),chapter('x','CHAPTER ONE'),chapter('y','Chapter Two')];
 const rows=alignChapters(left,right);assert.equal(rows[0].original,null);assert.equal(rows[0].translation,right[0]);assert.equal(rows[1].translation,right[1]);assert.equal(rows[2].translation,right[2]);
});
test('explicit mappings retain unmatched chapters and never reuse a translation',()=>{
 const left=[chapter('a','One'),chapter('b','Two')],right=[chapter('x','甲'),chapter('y','乙'),chapter('z','丙')];
 const rows=alignChapters(left,right,{a:'y',b:null});
 assert.equal(rows.find(r=>r.original===left[0]).translation,right[1]);assert.equal(rows.find(r=>r.original===left[1]).translation,null);
 assert.equal(new Set(rows.map(r=>r.translation).filter(Boolean)).size,3);
 const duplicate=alignChapters(left,right,{a:'x',b:'x'});assert.equal(duplicate.filter(r=>r.translation?.id==='x').length,1);
});
test('bounded chunks retain every original paragraph and index',()=>{
 const source=Array.from({length:1700},(_,i)=>i+' '+('完整正文 🌙 '.repeat(i%19+1)));
 const chunks=chunkParagraphs(source);assert.ok(chunks.length>=170);let index=0;
 for(const chunk of chunks){assert.ok(chunk.length<=10);for(const record of chunk){assert.equal(record.index,index);assert.equal(record.text,source[index++]);}}
 assert.equal(index,source.length);
});
