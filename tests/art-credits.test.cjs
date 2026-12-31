const {test}=require('node:test'),assert=require('node:assert/strict');
const {group}=require('../src/shiros/apps/web/art-credits.js');
test('one person has one card with all responsibilities without mutating source relations',()=>{
 const person={id:'p',title:'Same person'},credits=[{person_id:'p',person,role:'director'},{person_id:'p',person,role:'writer'}],before=JSON.stringify(credits),result=group(credits);
 assert.equal(result.length,1);assert.equal(result[0].person_id,'p');assert.deepEqual(result[0].roles.map(r=>r.role),['director','writer']);assert.equal(JSON.stringify(credits),before);
});
test('same names with distinct IDs never merge; different cast characters remain visible',()=>{
 const result=group([{person_id:'a',person:{title:'Same name'},role:'actor',character:'甲'},{person_id:'b',person:{title:'Same name'},role:'actor'},{person_id:'a',person:{title:'Same name'},role:'actor',character:'乙'},{person_id:'a',role:'actor',character:'甲'}]);
 assert.equal(result.length,2);assert.deepEqual(result[0].roles.map(r=>r.character),['甲','乙']);
});
test('missing identifiers do not collapse unrelated people',()=>{assert.equal(group([{person:{title:'A'},role:'creator'},{person:{title:'B'},role:'creator'}]).length,2);});
