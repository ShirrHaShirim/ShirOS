// The manuscript and these searchable copies are built from the same .shir
// sources. Never load code into an existing draft or import assumptions here.
import {catalog} from './book-index.mjs';
import {el,button} from './inspection.mjs';
import {digitsPage} from './book-digits.mjs';
import {prefixPage} from './book-prefix.mjs';
import {towerPage,routePage} from './book-routes.mjs';
import {forestPage} from './book-forest.mjs';
import {spectrumPage} from './book-spectrum.mjs';

const levels={rule:'带条件的推演',separate:'分离与反例',classification:'按参数分类',instance:'具体核验'};
const sections=[
  ['library','书例'],['spectrum','周期轴列',spectrumPage],['forest','两条路',forestPage],
  ['permutation','置换反例',routePage],['tower','逆树',towerPage],['digits','六状态',digitsPage],['prefix','低位续读',prefixPage]
];
const searchable=catalog.map(v=>[v.id,v.title,v.scope,v.topic,...v.targets,...v.syntax,v.source].join(' ').toLowerCase());
const opt=(items,label)=>{
  const s=el('select','bk-filter');
  s.setAttribute('aria-label',label);
  s.append(new Option(label,''));
  for(const [k,v] of items)s.append(new Option(v,k));
  return s;
};

function library(host,openCopy,query){
  const root=el('div','bk-lib'), tools=el('div','bk-tools'), search=el('input','bk-search');
  search.type='search';search.placeholder='按条号、词或指令查找';search.autocomplete='off';
  search.setAttribute('aria-label','搜索书例');
  const sub=opt([...new Set(catalog.map(v=>v.topic))].map(x=>[x,x]),'全部专题');
  const level=opt(Object.entries(levels),'全部类型');
  const count=el('span','bk-count'); count.setAttribute('aria-live','polite');
  const items=el('div','bk-items'), preview=el('article','bk-preview'), split=el('div','bk-split');
  const pane=el('div','bk-preview-top'), source=el('pre','bk-code'), footer=el('div','bk-actions');
  const label=el('span','bk-count');
  const copy=button('在新稿中打开',()=>{if(current)openCopy(current.title,current.source)},'run','另开一份可编辑的源码，保留现有稿件');
  copy.id='shirlean-book-copy'; footer.append(label,copy);
  items.setAttribute('aria-label','书例目录');
  preview.append(pane,source,footer);split.append(items,preview);
  root.append(tools,split);host.append(root);
  let current,selected;
  function show(v,b){
    current=v; selected?.setAttribute('aria-pressed','false'); selected=b;
    b.setAttribute('aria-pressed','true');
    const s=v.stats;
    pane.replaceChildren(el('div','bk-tag',levels[v.level]+'　/　'+v.targets.join('、')),
      el('h3','bk-heading',v.title),el('p','bk-note',v.scope));
    label.textContent=s.goals+' 项判断 · '+s.conditions+' 道条件';
    source.textContent=v.source;
    source.scrollTop=0; source.scrollLeft=0; pane.scrollTop=0;
    copy.disabled=false;
  }
  function reload(){
    const text=search.value.trim().toLowerCase(), terms=text.split(/\s+/).filter(Boolean);
    let first=null, active=null;
    const list=document.createDocumentFragment();
    for(const [i,v] of catalog.entries()){
      if(sub.value&&v.topic!==sub.value||level.value&&v.level!==level.value)continue;
      if(!terms.every(k=>/^sm\d+(\.\d+)?$/.test(k)
        ?v.targets.some(z=>z.toLowerCase()===k||z.toLowerCase().startsWith(k+'.'))
        :searchable[i].includes(k)))continue;
      const b=button('',()=>show(v,b),'bk-row',v.file);
      b.dataset.id=v.id;
      b.append(el('span','bk-ref',v.targets[0]),el('span','bk-name',v.title));
      b.setAttribute('aria-pressed','false');list.append(b);
      if(!first)first=[v,b];
      if(v.id.toLowerCase()===text||v===current)active=[v,b];
    }
    const n=list.childElementCount;
    count.textContent=n+' / '+catalog.length+' 份';
    items.replaceChildren(list); items.scrollTop=0;
    if(first){
      show(...(active||first));
      if(active)items.scrollTop=Math.max(0,active[1].offsetTop-items.offsetTop);
    } else {
      pane.replaceChildren(el('p','bk-note','没有匹配的源码。可清空筛选，或从上方的专项核验中查找。'));
      copy.disabled=true;current=null;source.textContent='';label.textContent='';
    }
  }
  const clear=button('清空',()=>{sub.value=level.value=search.value='';current=null;reload(); search.focus()},'link');
  tools.append(search,sub,level,clear,count);
  search.value=query??'';
  search.oninput=sub.onchange=level.onchange=reload;
  reload();
}

export function bookPanel(studio,create){
  const dialog=el('dialog','bk'), top=el('header','bk-top'), title=el('h2','bk-title','ShirMath');
  const close=button('关闭',()=>dialog.close(),'btn');
  close.setAttribute('aria-label','关闭书例');
  dialog.setAttribute('aria-label','ShirMath 书例和专项核验');
  const nav=el('nav','bk-nav'), body=el('div','bk-body');
  const entries=new Map();
  const openCopy=(name,s)=>{ dialog.close();create(name,s); };
  const toSample=name=>select('library',name);
  function select(k,q){
    const page=sections.find(x=>x[0]===k);
    if(!page)return;
    for(const [id,b] of entries)b.setAttribute('aria-pressed',id===k?'true':'false');
    body.replaceChildren();body.scrollTop=0;body.dataset.page=k;
    if(k==='library')library(body,openCopy,q);
    else page[2](body,openCopy,toSample);
  }
  for(const [id,text] of sections){
    const b=button(text,()=>select(id),'bk-navbtn');
    b.dataset.page=id; entries.set(id,b);nav.append(b);
  }
  top.append(title,el('span','bk-sub','书例与专项核验'),close);
  dialog.append(top,nav,body);
  studio.append(dialog);
  return {
    open(value=''){
      if(!dialog.open)dialog.showModal();
      if(entries.has(value))select(value);
      else if(value||!body.childElementCount)select('library',value);
    },
    dispose(){if(dialog.open)dialog.close();dialog.remove()}
  };
}
