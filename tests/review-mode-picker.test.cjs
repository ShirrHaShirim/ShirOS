const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {create,enhance}=require('../src/shiros/apps/web/review-mode-picker.js');

class Events {
  constructor(){this.listeners=new Map();}
  addEventListener(type,listener){if(!this.listeners.has(type))this.listeners.set(type,new Set());this.listeners.get(type).add(listener);}
  removeEventListener(type,listener){this.listeners.get(type)?.delete(listener);}
  fire(type,values={}){
    const event={type,target:this,preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.stopped=true;},...values};
    const results=[...(this.listeners.get(type)||[])].map(listener=>listener(event));
    return {event,done:Promise.all(results)};
  }
}
class Element extends Events {
  constructor(tag,doc){super();this.tagName=tag.toUpperCase();this.ownerDocument=doc;this.children=[];this.attributes={};this.dataset={};this.style={};this.rect={left:180,right:425,top:120,bottom:162,width:245,height:42};this.scrollHeight=152;this.hidden=false;}
  setAttribute(name,value){this.attributes[name]=String(value);}
  getAttribute(name){return this.attributes[name]??null;}
  removeAttribute(name){delete this.attributes[name];}
  append(...nodes){for(const node of nodes){node.remove();node.parentElement=this;this.children.push(node);}}
  insertBefore(node,other){node.remove();node.parentElement=this;this.children.splice(this.children.indexOf(other),0,node);}
  remove(){if(this.parentElement){const siblings=this.parentElement.children;siblings.splice(siblings.indexOf(this),1);this.parentElement=null;}}
  get isConnected(){return this===this.ownerDocument.body||Boolean(this.parentElement?.isConnected);}
  contains(node){return node===this||this.children.some(child=>child.contains(node));}
  closest(tag){let node=this;while(node){if(node.tagName===tag.toUpperCase())return node;node=node.parentElement;}return null;}
  focus(){if(!this.disabled)this.ownerDocument.activeElement=this;}
  getBoundingClientRect(){return this.rect;}
  scrollIntoView(options){this.lastScroll=options;}
  matches(selector){return selector===':popover-open'&&Boolean(this.popoverOpen);}
  showPopover(){this.popoverOpen=true;this.fire('toggle',{newState:'open'});}
  hidePopover(){this.popoverOpen=false;this.fire('toggle',{newState:'closed'});}
}
function environment(native=true){
  const doc=new Events();doc.createElement=tag=>{const el=new Element(tag,doc);if(!native)el.showPopover=undefined;return el;};
  doc.body=doc.createElement('body');doc.activeElement=doc.body;doc.querySelector=()=>null;
  const win=new Events();win.innerWidth=800;win.innerHeight=640;
  const dialog=doc.createElement('dialog');doc.body.append(dialog);dialog.open=true;
  return {document:doc,window:win,dialog};
}
const options=[{value:'off',label:'关闭'},{value:'manual',label:'规则审核，需审交给我'},{value:'local_ai',label:'本地 Gemma 自动审核'}];
function fixture(config={},native=true){
  const env=environment(native),changes=[];
  const picker=create({library:'art',label:'艺术库内容审核',options,value:'manual',onChange:value=>changes.push(value),...config},env);
  env.dialog.append(picker.element);
  const popup=()=>env.dialog.children.find(node=>node.getAttribute('role')==='listbox');
  return {...env,picker,changes,popup};
}
function key(f,key){return f.picker.element.fire('keydown',{key}).event;}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('the three existing values form a labelled combobox and selected listbox',()=>{
  const f=fixture(),trigger=f.picker.element;
  assert.equal(trigger.getAttribute('role'),'combobox');assert.equal(trigger.getAttribute('aria-expanded'),'false');
  assert.equal(trigger.children[0].textContent,options[1].label);
  trigger.fire('click');const popup=f.popup();
  assert.equal(popup.parentElement,f.dialog);assert.equal(popup.getAttribute('role'),'listbox');
  assert.equal(trigger.getAttribute('aria-controls'),popup.id);assert.equal(trigger.getAttribute('aria-expanded'),'true');
  assert.deepEqual(popup.children.map(row=>row.dataset.value),['off','manual','local_ai']);
  assert.equal(popup.children[1].getAttribute('aria-selected'),'true');
  assert.equal(trigger.getAttribute('aria-activedescendant'),popup.children[1].id);
  assert.deepEqual(f.changes,[]);
});

test('arrows move without saving, Enter chooses once and Escape restores focus without changing value',()=>{
  const f=fixture();f.picker.element.focus();key(f,'ArrowDown');key(f,'ArrowDown');
  assert.equal(f.picker.value,'manual');assert.deepEqual(f.changes,[]);
  key(f,'Enter');assert.equal(f.picker.value,'local_ai');assert.deepEqual(f.changes,['local_ai']);
  assert.equal(f.document.activeElement,f.picker.element);assert.equal(f.picker.element.getAttribute('aria-expanded'),'false');
  key(f,'ArrowUp');key(f,'Home');const escape=key(f,'Escape');
  assert.ok(escape.defaultPrevented&&escape.stopped);assert.equal(f.picker.value,'local_ai');
  assert.equal(f.document.activeElement,f.picker.element);assert.equal(f.picker.element.getAttribute('aria-activedescendant'),null);
  assert.deepEqual(f.changes,['local_ai']);
});

test('Home/End, Space, Tab, outside click and the selected option preserve select semantics',()=>{
  const f=fixture();key(f,' ');key(f,'End');key(f,'Home');key(f,'Enter');
  assert.deepEqual(f.changes,['off']);key(f,'Enter');key(f,'Enter');assert.deepEqual(f.changes,['off']);
  key(f,'ArrowDown');key(f,'Tab');assert.equal(f.picker.element.getAttribute('aria-expanded'),'false');
  key(f,'ArrowDown');const outside=f.document.createElement('input');f.dialog.append(outside);outside.focus();
  f.document.fire('pointerdown',{target:outside});assert.equal(f.picker.element.getAttribute('aria-expanded'),'false');
  assert.equal(f.document.activeElement,outside);
});

test('native light dismissal before click cannot reopen the same menu or leave it permanently hidden',()=>{
  const f=fixture();f.picker.element.fire('click');const popup=f.popup();
  f.picker.element.fire('pointerdown');popup.hidePopover();f.picker.element.fire('click');
  assert.equal(f.picker.element.getAttribute('aria-expanded'),'false');
  f.picker.element.fire('pointerdown');f.picker.element.fire('click');
  assert.equal(f.picker.element.getAttribute('aria-expanded'),'true');assert.equal(popup.hidden,false);
  assert.ok(popup.popoverOpen);
});

test('a narrow viewport opens above the trigger and clamps to viewport edges',()=>{
  const f=fixture();f.window.innerWidth=320;
  f.picker.element.rect={left:180,right:308,top:580,bottom:622,width:128,height:42};
  f.picker.element.fire('click');const popup=f.popup();
  assert.equal(popup.dataset.placement,'above');
  assert.ok(parseFloat(popup.style.left)>=12);
  assert.ok(parseFloat(popup.style.left)+parseFloat(popup.style.width)<=308);
  assert.ok(parseFloat(popup.style.top)>=12);assert.ok(parseFloat(popup.style.top)<580);
  f.window.innerWidth=240;f.window.fire('resize');
  assert.ok(parseFloat(popup.style.left)+parseFloat(popup.style.width)<=228);
});

test('scrolling the trigger away, closing its dialog and fallback dismissal remove observers',()=>{
  for(const native of [true,false]){
    const f=fixture({},native);f.picker.element.fire('click');const popup=f.popup();
    assert.equal(f.document.listeners.get('pointerdown').size,1);
    f.picker.element.rect={left:100,right:250,top:-100,bottom:-58,width:150,height:42};f.window.fire('scroll');
    assert.equal(f.picker.element.getAttribute('aria-expanded'),'false');
    assert.equal(f.document.listeners.get('pointerdown').size,0);
    f.picker.element.rect.top=100;f.picker.element.rect.bottom=142;key(f,'ArrowDown');
    f.dialog.fire('close');assert.equal(popup.parentElement,null);
    assert.equal(f.document.listeners.get('pointerdown').size,0);assert.equal(f.window.listeners.get('resize').size,0);
  }
});

test('disabled controls cannot open or change; failed asynchronous persistence rolls back',async()=>{
  const f=fixture({disabled:true});f.picker.element.fire('click');key(f,'ArrowDown');assert.equal(f.popup(),undefined);
  f.picker.setDisabled(false);f.picker.setValue('off');f.picker.element.fire('click');
  f.popup().children[2].fire('click');assert.equal(f.picker.value,'local_ai');
  const failed=fixture({onChange:async()=>{throw new Error('test failure');}});
  failed.picker.element.fire('click');failed.popup().children[2].fire('click');await tick();
  assert.equal(failed.picker.value,'manual');assert.equal(failed.picker.element.getAttribute('aria-expanded'),'false');
});

test('enhancing a select follows native options, selection, disabled state and accessible name', () => {
  const env = environment(), doc = env.document;
  doc.defaultView = env.window;
  env.window.Event = Event;
  const select = doc.createElement('select');
  env.dialog.append(select);
  select.after = node => env.dialog.append(node);
  select.matches = selector => selector === ':disabled' && !!select.disabled;
  select.dispatchEvent = event => select.fire(event.type, {bubbles:event.bubbles});
  const specs = [['x','hidden'], ['x','first'], ['y','blocked'], ['x','second']];
  select.options = specs.map(([value,label], index) =>
    ({index,value,label,hidden:index === 0,disabled:index === 2,closest:() => null}));
  select.selectedIndex = 0;
  Object.defineProperty(select, 'selectedOptions', {get: () => [select.options[select.selectedIndex]]});
  select.setAttribute('aria-label', 'Scope');
  const changes = [];
  select.addEventListener('change', event => changes.push([select.selectedIndex, event.bubbles]));
  const picker = enhance(select, {align:'start', minWidth:300, triggerClass:'filter', menuClass:'choices'});
  const trigger = picker.element;
  assert.ok(select.hidden);
  assert.equal(trigger.children[0].textContent,'hidden');
  assert.equal(trigger.className,'review-mode-picker filter');
  trigger.fire('click');
  const popup = env.dialog.children.find(node => node.getAttribute('role') === 'listbox');
  assert.equal(popup.className,'review-mode-menu choices');
  assert.equal(parseFloat(popup.style.left),trigger.rect.left);
  assert.equal(popup.children.length,3);
  assert.equal(popup.children[1].getAttribute('aria-disabled'),'true');
  popup.children[1].fire('click');
  trigger.fire('keydown',{key:'ArrowDown'});
  trigger.fire('keydown',{key:'Enter'});
  assert.deepEqual(changes,[[3,true]]);
  assert.equal(trigger.children[0].textContent,'second');
  select.options[1].hidden = true;
  select.options[3].label = 'Translated';
  select.setAttribute('aria-label','Filter');
  picker.sync();
  assert.equal(trigger.children[0].textContent,'Translated');
  assert.equal(trigger.getAttribute('aria-label'),'Filter');
  trigger.fire('click');
  assert.equal(popup.children.length,2);
  select.disabled = true;
  picker.sync();
  assert.ok(trigger.disabled);
  assert.equal(trigger.getAttribute('aria-expanded'),'false');
  assert.equal(changes.length,1);
  select.disabled = false;
  picker.sync();
  trigger.fire('click');
  env.dialog.fire('close');
  trigger.fire('click');
  assert.equal(trigger.getAttribute('aria-expanded'),'true');
  assert.ok(popup.isConnected);
  picker.close();
  picker.destroy();
  assert.equal(select.hidden,false);
  assert.equal(trigger.isConnected,false);
  assert.equal(popup.isConnected,false);
});

async function settingsFixture(canAdmin=true){
  const env=environment(),controllers=[],calls=[];
  let fail=false;
  const state={can_admin:canAdmin,model:'gemma3:4b-it-q4_K_M',libraries:{art:{mode:'off',revision:5},memory:{mode:'manual',revision:2}}};
  env.window.ShirosI18n={language:'zh'};
  env.window.ShirosReviewModePicker={create:config=>{const control=create(config,env);controllers.push(control);return control;}};
  const fetch=async(url,request)=>{
    const payload=JSON.parse(request.body);calls.push({url,payload,headers:request.headers});
    if(url.endsWith('/set-mode')){
      if(fail)return {ok:false,json:async()=>({error:'test.failed'})};
      assert.equal(payload.revision,state.libraries[payload.library].revision);
      state.libraries[payload.library]={mode:payload.mode,revision:payload.revision+1};
    }
    return {ok:true,json:async()=>JSON.parse(JSON.stringify(state))};
  };
  vm.runInNewContext(fs.readFileSync('src/shiros/apps/web/content-review.js','utf8'),{
    document:env.document,window:env.window,fetch,sessionStorage:{getItem:()=> 'synthetic-ui-token'},Promise,
  });
  await env.document.fire('shiros-content-review-settings',{detail:{container:env.dialog}}).done;
  return {...env,controllers,calls,state,setFail:()=>{fail=true;}};
}

test('the real settings handler sends the same library/mode/revision contract and leaves the other library alone',async()=>{
  const f=await settingsFixture();assert.equal(f.controllers.length,2);
  const art=f.controllers[0];art.element.fire('click');
  const popup=f.dialog.children.find(node=>node.getAttribute('role')==='listbox');popup.children[2].fire('click');await tick();
  assert.equal(art.value,'local_ai');assert.equal(f.controllers[1].value,'manual');
  const write=f.calls.find(call=>call.url.endsWith('/set-mode'));
  assert.deepEqual(JSON.parse(JSON.stringify(write.payload)),{library:'art',mode:'local_ai',revision:5});
  assert.equal(write.headers['X-Shiros-Token'],'synthetic-ui-token');
  assert.equal(f.state.libraries.memory.revision,2);
});

test('the real settings handler restores server state after failure and keeps non-admin controls disabled',async()=>{
  const f=await settingsFixture();f.setFail();const art=f.controllers[0];art.element.fire('click');
  f.dialog.children.find(node=>node.getAttribute('role')==='listbox').children[1].fire('click');await tick();
  assert.equal(art.value,'off');assert.equal(art.element.disabled,false);
  const viewer=await settingsFixture(false);assert.ok(viewer.controllers.every(control=>control.element.disabled));
  viewer.controllers[0].element.fire('click');assert.equal(viewer.dialog.children.filter(node=>node.getAttribute('role')==='listbox').length,0);
  assert.equal(viewer.calls.length,1);
});
