import {cycleSumPane,cycleMatrixPane} from './cycle-graph-panel.mjs';
import {cycleView} from './cycle-view.mjs';
import {cycleAlgebraPane} from './cycle-algebra-panel.mjs';
import {cycleGridPane} from './cycle-grid-panel.mjs';
import {cyclePathPane} from './cycle-path-panel.mjs';
import {cycleKernelPane} from './cycle-kernel-panel.mjs';

export function cyclePanel(root,{openDraft,workerFactory}={}){
  const v=cycleView();
  const {el,range,button,note}=v;
  const st={
    algebra:{u:[1,0],v:[0,1],a:2,b:3,at:0,slots:['O','O','O']},
    grid:{p:3,q:3,g:2,labels:range(9),step:0},
    path:{vertices:[0,1,0,1,0,1,0,1],labels:range(7),target:[0,5,4,3,2,1,6],step:0},
    source:{g:2,m:3,k:2,start:0,direction:'forward'},proof:null
  };
  const nav=el('nav','cy-tabs');
  nav.setAttribute('aria-label','绕圈与换序');
  const side=el('div','cy-side'),work=el('div','cy-work');
  const body=el('div','cy-body',side,work);
  const shell=el('section','cy-desk',nav,body);
  const choices=[['algebra','逐叶代入'],['numbers','读出自然数'],['grid','行读与列读'],['path','两条路'],['sums','找出和'],['circles','圈与矩阵'],['source','逐层写筒']];
  let current='algebra',cleanup=()=>{},closed=false;
  const ctx={st,v,side,work,go,refresh,openDraft,
    stopOnLeave(f){cleanup=f},
    workerFactory:workerFactory||(()=>new Worker(new URL('./axis-worker.mjs',import.meta.url),{type:'module'}))};
  for(const [k,title] of choices) {
    const b=button(title,()=>go(k),'cy-tab');
    b.dataset.tab=k; nav.append(b);
  }
  function go(key){
    current=key;
    refresh(true);
  }
  function refresh(moving=false) {
    if(closed)return;
    const focused=body.contains(document.activeElement)?document.activeElement:null;
    const label=focused?.getAttribute('aria-label')||focused?.textContent;
    const scroll=body.scrollTop;
    cleanup();cleanup=()=>{};
    side.replaceChildren();work.replaceChildren();
    shell.dataset.pane=current;
    for(const b of nav.children)b.setAttribute('aria-pressed',String(b.dataset.tab===(current==='proof'?st.proof.type:current)));
    try{
      if(current==='algebra'||current==='numbers')cycleAlgebraPane(ctx,current==='numbers');
      else if(current==='grid')cycleGridPane(ctx);
      else if(current==='path')cyclePathPane(ctx);
      else if(current==='sums')cycleSumPane(ctx);
      else if(current==='circles')cycleMatrixPane(ctx);
      else cycleKernelPane(ctx,current==='proof');
    }catch(e){
      work.replaceChildren(note(e.code==='limit'?'这次展开超过程序上限':'未能完成核对',e.message,'cy-warn'));
    }
    if(moving){
      body.scrollTop=0;
      if(focused){
        const head=side.querySelector('h3');
        if(head){head.tabIndex=-1;head.focus({preventScroll:true})}
      }
    }else{
      if(label){
        const next=Array.from(body.querySelectorAll('select,button,textarea')).find(x=>(x.getAttribute('aria-label')||x.textContent)===label);
        if(next)next.focus({preventScroll:true});
        else (side.querySelector('select,button,textarea')||nav.children[0]).focus({preventScroll:true});
      }
      body.scrollTop=scroll;
    }
  }
  function compute(){
    if(closed)return;
    const target=body.querySelector('.cy-compute');
    if(target)target.click();
    else refresh();
  }
  function dispose(){
    closed=true;
    cleanup();root.replaceChildren();
  }
  function suspend(){
    if(current==='proof'||current==='source'){
      const b=body.querySelector('.cy-compute');
      if(b&&b.textContent==='停止检查')b.click();
    }
  }
  root.replaceChildren(shell);go('algebra');
  return {compute,dispose,suspend};
}
