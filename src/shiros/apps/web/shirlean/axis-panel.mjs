// ShirMath · inspect positive-axis composites before and after taking classes.
import {axisTable,sameMultiple} from './AxisTable.mjs';
import {tubeReport,tubeSource,plainCost} from './axis-tubes.mjs';
import {axisSource} from './axis-source.mjs';
import {axisLaws} from './axis-laws.mjs';
import {axisStep,axisDiamond,replayAxes} from './axis-rules.mjs';
import {axisSamples,parseAxes} from './axis-code.mjs';
import {asCode,diagram} from './axis-view.mjs';
import {spectrumReport,spectrumHeights,spectrumSource,graphSource,graphReport,branchPeriod,branchGraph} from './axis-spectrum.mjs';
import {planPasting,verifyPasting,pastingSource} from './axis-pasting.mjs';
import {alignFace,replayFace} from './axis-alignment.mjs';
import {bracketPanel} from './domain-panel.mjs';

const make=(tag,kind='',text)=>{
  const e=document.createElement(tag);if(kind)e.className='ax-'+kind;
  if(text!==undefined)e.textContent=text;
  return e;
};
const box=(cls,...xs)=>{const e=make('div',cls);e.append(...xs);return e};
const note=s=>make('p','note',s);
const code=s=>make('code','code',s);
function button(label,click,kind='btn'){
  const b=make('button',kind,label);b.type='button';b.addEventListener('click',click);return b;
}
function save(name,value){
  const text=typeof value==='string'?value:JSON.stringify(value,null,2)+'\n';
  const a=document.createElement('a');
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
  a.href=url;a.download=name;
  try{a.click()}finally{setTimeout(()=>URL.revokeObjectURL(url),5000)}
}
function field(label,ctrl){
  ctrl.setAttribute('aria-label',label);
  const e=make('label','field');e.append(make('span','label',label),ctrl);return e;
}
function mark(list,i){
  [...list.children].forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
}
const par=a=>a?'('+a.join(', ')+')':'未形成';
const support=a=>a.length?'{'+a.join(', ')+'}':'空集';
const good=v=>v==null?'未形成':v?'相同':'不同';
const sign=v=>v==null?'na':v?'yes':'no';
const showCuts=x=>x?x.length?x.join('，'):'无':'未形成';
const hr=h=>make('h3','subtitle',h);
const levelName=r=>r?r+' 重面':'原层';
function treeCard(label,t,line,active=null){
  const top=box('caption',make('strong','name',label),code(line));
  const frame=box('frame',diagram(t,label,active));frame.tabIndex=0;
  return box('tree',top,frame);
}
function grid(head,rows){
  const table=make('table','data');
  for(const [idx,row] of [head,...rows].entries()){
    const tr=table.insertRow();
    row.forEach(value=>{
      const c=make(idx?'td':'th');
      if(value instanceof Node)c.append(value);else c.textContent=value;
      tr.append(c);
    });
  }
  return box('scroll',table);
}
function explain(d){
  const e=d.equal;
  if(e.N===null)return '先修正没有接上的两支';
  if(e.M===null)return '移根后才有这次接合';
  if(e.raw===null)return '要先改写共同的面';
  if(e.raw)return '两份原项逐字相同';
  if(e.M)return '不移动根也能相互改写';
  if(e.N)return '叶数相同，经过的轴不同';
  return '两树在移根以后仍然不同';
}
function showRows(dst,d){
  const a=d.left,b=d.right, options=make('select','pick');
  for(let r=0;r<=Math.max(a.height||0,b.height||0);r++)options.add(new Option(levelName(r),String(r)));
  options.setAttribute('aria-label','查看第几重面');
  const layer=box('layer');
  const frame=box('block',box('bar',hr('叶子经过的轴'),options),layer);
  function read(){
    const r=Number(options.value), x=a.rows?.[r],y=b.rows?.[r];
    const labels=new Map(),counts=rows=>new Map((rows||[]).map(({axes,count})=>{
      const k=axes.join('_');labels.set(k,support(axes));return [k,count];
    }));
    const left=counts(x),right=counts(y);
    const rows=[];
    for(const [k,title] of labels){
      const m=x?left.get(k)||0:'—',n=y?right.get(k)||0:'—';
      const flag=make('span','change',m==='—'||n==='—'?'—':m===n?'相同':'相差 '+Math.abs(m-n));
      flag.dataset.diff=String(m!==n);
      rows.push([title,m,n,flag]);
    }
    layer.replaceChildren();
    if(rows.length)layer.append(grid(['经过的轴集','P 的叶数','Q 的叶数','对比'],rows));
    if(!x||!y)layer.append(note('横线表示这一层不存在，或该树在 M 中未形成。'));
    else layer.append(note('沿根到叶的路，每个轴号只记一次。判断 M 中相等要查原层和全部重面。'));
  }
  options.addEventListener('change',read);read();
  dst.append(frame,box('block',hr('整树代入的内切口'),
    grid(['判据','P','Q'],[['原项',showCuts(a.cuts),showCuts(b.cuts)],['M 中',showCuts(a.mCuts),showCuts(b.mCuts)],['N 中',showCuts(a.nCuts),showCuts(b.nCuts)]]),
    note('原项中看哪些切口被复合占用。M 还要查较高各轴的叶数比例。N 中每个更早的读数都能被第 j 项整除，就可以在 j 处切开。两端的切口略去。')));
}
function products(dst,result,jump){
  const {data:d,problem:x,common}=result;
  dst.append(box('block',hr('整树代入与同高相乘'),grid(['运算','高度','从原层读到末层'],[
    ['P 代入 Q 的每个 z',d.star.reverse?.height??'—',par(d.star.reverse?.p)],
    ['Q 代入 P 的每个 z',d.star.forward?.height??'—',par(d.star.forward?.p)],
    ['用 Q 替换 P 的同高叶',d.diamond?.height??'—',d.diamond?par(d.diamond.p):'需同高且都形成']]),
    note('第一种代入增加高度，第二种先把提升推至末端，再把每个同高叶整体换掉。两式都列 N 中的叶数。')));
  if(common){
    const b=box('block',hr('同乘 R · '+(common.error?'未定义':common.same?'在 M 中相等':'在 M 中仍不同')));
    if(common.error)b.append(note(common.error));
    else{
      const r=common.info;
      b.append(code('R = '+asCode(x.multiplier)),note('每层叶数 '+par(r.p)+'。'+
        (r.universal?'它能合并所有同叶数行的项。':'它不能合并所有同叶数行的项。')+
        (r.cancellable?'对所有项都能消去这个乘数。':'这个乘数并非总能消去。')));
      b.append(grid(['检验','具体依据'],[['通用乘数',r.universalWitness.message],['能否消去',r.cancellationWitness.message]]));
      if(r.cancellationWitness?.hit)b.append(note('每条路至少经过其中一轴的轴集为 '+support(r.cancellationWitness.hit)+'。可在结果文件中查看两棵证人树。'));
      b.append(button('看同乘后的逐步改写',jump));
    }
    dst.append(b);
  }else dst.append(note('在输入中另写 R = …，可以检查同乘它能否让两树相等。'));
}

function transitions(d){
  const list=box('levels');
  for(const [k,name,detail] of [['raw','原项','只按书写'],['M','M · 方格','换支、结合、提升和方格'],['N','N · 移根','再允许条件移根']]){
    const a=make('strong','value',good(d.equal[k]));
    const e=box('unit',box('bar',make('span','label',name),a),make('span','small',detail));
    e.dataset.kind=sign(d.equal[k]);list.append(e);
  }
  return list;
}
function errors(d){
  const wrap=box('issues');
  for(const [n,x] of [['P',d.left],['Q',d.right]]){
    const grouped=new Map();
    for(const [key,nm] of [['raw','原项'],['M','M'],['N','N']]){
      const e=x.errors[key];
      if(!e)continue;
      const address=e.path.replace('$.left','P').replace('$.right','Q');
      const tip=address+'　'+e.message+(typeof e.left==='number'&&typeof e.right==='number'?'两边分别为 '+e.left+' 和 '+e.right+'。':'');
      if(!grouped.has(tip))grouped.set(tip,[]);grouped.get(tip).push(nm);
    }
    for(const [tip,modes] of grouped)wrap.append(note(modes.join('、')+'　'+tip));
  }
  return wrap;
}

function rewriteSteps(result,trees){
  const section=box('route');
  if(!result.steps.length){
    section.append(note('两项已各在选定的形状上，无须改写。'));
    return section;
  }
  const counter=make('select','pick'), line=note(''), images=box('views'), diff=box('change-rule');
  const prev=button('上一步',()=>view(Number(counter.value)-1));
  const next=button('下一步',()=>view(Number(counter.value)+1));
  counter.setAttribute('aria-label','选择一个局部改写');
  const located=s=>s?'根下 '+[...s].map(r=>({i:'升',l:'左',r:'右'}[r])).join(' · '):'最外根';
  result.steps.forEach((s,n)=>counter.add(new Option((n+1)+' / '+result.steps.length+'　'+s.side+' · '+s.title,String(n))));
  function view(index){
    const s=result.steps[index];if(!s)return;
    counter.value=String(index);prev.disabled=index===0;next.disabled=index===result.steps.length-1;
    let t=s.side==='P'?trees.left:trees.right;
    for(let k=0;k<index;k++){
      const old=result.steps[k];
      if(old.side===s.side)t=axisStep(t,[old.path,old.rule],result.mode).tree;
    }
    const u=axisStep(t,[s.path,s.rule],result.mode);
    images.replaceChildren(treeCard('改前',t,s.side,s.path),treeCard('改后',u.tree,s.side,s.path));
    images.querySelectorAll('.ax-frame').forEach(frame=>{
      const chosen=frame.querySelector('.ax-marked');
      if(!chosen)return;
      requestAnimationFrame(()=>{
        if(!frame.isConnected)return;
        const a=frame.getBoundingClientRect(),b=chosen.getBoundingClientRect();
        if(a.width&&a.height){
          if(frame.scrollWidth>frame.clientWidth+2)frame.scrollLeft+=b.x-a.x-a.width/2+16;
          if(frame.scrollHeight>frame.clientHeight+2)frame.scrollTop+=b.y-a.y-25;
        }
      });
    });
    line.textContent=located(s.path)+'　'+(s.line?'本步依据第 '+s.line+' 行。':'这步只对调同形的叶位或两支，无须新添条件。');
    diff.replaceChildren(code(asCode(u.before)),make('span','sep','→'),code(asCode(u.after)));
  }
  counter.addEventListener('change',()=>view(Number(counter.value)));
  section.append(box('stepbar',prev,counter,next),images,diff,line);
  view(0);
  if(result.mapping){
    const how=make('details','tiny');
    how.append(make('summary','','查看叶位的去处'),note('P 的第 1 叶起，依次落在 Q 的这些位置。'),code(result.mapping.join(' · ')));
    section.append(how);
  }
  return section;
}
function downloadable(d){
  return {format:'shirmath/axis-table/1',input:d.problem,table:d.data,common:d.common||null};
}
function summary(input){
  const {left:a,right:b,multiplier:r}=input;
  const data=axisTable(a,b);
  let common=null;
  if(r!==undefined){
    try{common={same:sameMultiple(a,b,r),info:axisTable(r,r).left}}
    catch(err){common={error:err.message}}
  }
  return {data,problem:input,common};
}
function verifyJSON(obj,current){
  const x=downloadable(current);
  if(JSON.stringify(obj)!==JSON.stringify(x))throw Error('上传文件和对当前输入逐项重算的结果不同。');
}

export function axisPanel(root,{openDraft,workerFactory}={}){
  root.classList.add('ax-desk');
  const title=make('h3','big'), sampleList=box('examples'), tip=note('');
  const side=make('section','side'), main=make('section','work'), input=make('textarea','editor');
  const state=make('p','state'), run=button('计算两棵树',compute,'primary');
  const help=make('details','help'), action=box('actions'), file=make('input');
  const titleRow=box('bar',make('strong','name','多轴树'),make('span','ref','SM26–30 · 43–49 · 72'));
  const buttons=box('tabs'), content=box('results');
  let brackets=null, current=null, worker=null, proofIndex='N', currentDraft=null;
  main.setAttribute('aria-label','判等与改写');
  file.type='file';file.accept='.json,application/json';file.hidden=true;
  input.spellcheck=false;input.rows=7;input.autocapitalize='off';input.autocomplete='off';
  input.setAttribute('aria-keyshortcuts','Control+Enter Meta+Enter');
  state.setAttribute('role','status');state.setAttribute('aria-atomic','true');
  function status(s,kind='ok'){state.textContent=s;state.dataset.kind=kind}
  function stop(){if(worker){worker.terminate();worker=null}}
  function clear(){
    stop();current=null;currentDraft=null;
    action.hidden=true;main.replaceChildren();
    main.append(note('输入已改。重新计算后，这里会列出原树、叶数和接合条件。'));
  }
  function example(j){
    const [,source,caption]=axisSamples[j];
    input.value=source;tip.textContent=caption;input.setCustomValidity('');
    mark(sampleList,j);compute();
  }
  function compute(){
    clear();
    try{
      const obj=parseAxes(input.value);
      current=summary(obj);
      const {data,common}=current;
      action.hidden=false;
      proofIndex=data.equal.N===null?'raw':data.equal.M===null||data.equal.M!==data.equal.N?'N':'M';
      title.textContent=explain(data);
      const views=box('views',treeCard('P',obj.left,par(data.left.p)),treeCard('Q',obj.right,par(data.right.p)));
      const labels=note('圆内为轴号，I 表示提升。E 后的数是提升的层数，叶下的小号数字标出叶位。较大的图可以滚动。');
      const alert=errors(data);
      main.replaceChildren(box('bar',title,make('span','ref','P　/　Q')),transitions(data),views,labels);
      if(alert.childElementCount)main.append(alert);
      if(common&&!common.error&&data.equal.M===false){
        main.append(box('finding',make('strong','','同乘 R 后'+(common.same?'相等':'仍不同')),
          button(common.same?'怎样相等':'查乘数',()=>selectTab(common.same?2:1,'MR'),'link')));
      }
      main.append(buttons,content);
      status(data.equal.N===null?'有接合未形成，见下方的逐项说明。':'已分别检查三种接合条件。',data.equal.N===null?'warn':'ok');
      input.removeAttribute('aria-invalid');selectTab(0);main.scrollTop=0;
    }catch(err){
      status(err.message,'error');input.setAttribute('aria-invalid','true');
    }
  }
  function domains(){
    stop();currentDraft=null;revision++;
    brackets=bracketPanel(root,{
      make,box,note,hr,code,button,save,field,mark,grid,treeCard,picker,stop,
      submit:(dst,source)=>nativeProof(dst,{source}),submitRoute:nativeProof,
      leave(){
        brackets=null;root.replaceChildren(side,main);selectTab(0);
        buttons.lastElementChild?.focus();
      }
    });
    root.scrollTop=0;
  }
  function selectTab(i,mode){
    if(i===7){domains();return}
    if(!current)return;
    stop();currentDraft=null;mark(buttons,i);content.replaceChildren();
    if(i===0)showRows(content,current.data);
    if(i===1)products(content,current,()=>selectTab(2,'MR'));
    if(i===2)proof(mode||proofIndex);
    if(i===3)recover(content,current.data);
    if(i===4)tubes();
    if(i===5)pasting();
    if(i===6)spectra();
    if(i!==0)requestAnimationFrame(()=>{
      if(!root.isConnected||root.hidden)return;
      const mobile=getComputedStyle(root).display!=='grid';
      const view=mobile?root:main;
      if(view.scrollHeight>view.clientHeight+2){
        const delta=buttons.getBoundingClientRect().top-view.getBoundingClientRect().top;
        if(delta>view.clientHeight*.30)view.scrollTop+=delta-12;
      }
    });
  }
  function picker(options,value){
    const field=make('select','pick');
    for(const [key,title] of options)field.add(new Option(title,key));
    field.value=String(value);
    return field;
  }

  function tell(dst,text,kind='none'){
    const p=make('p','verified',text);
    p.setAttribute('role','status');p.dataset.kind=kind;dst.append(p);
  }

  function nativeProof(dst,doc,extra={}){
    const {source,kind,count}=doc;
    const docs=box('docs'),verified=make('p','verified');
    const raw=make('details','source');
    raw.append(make('summary','','展开 ShirLean 原稿'),make('pre','text',source));
    verified.setAttribute('role','status');currentDraft=source;
    docs.append(button('原稿 .shir',()=>save('Axes.shir',source)));
    if(openDraft)docs.prepend(button('复制为新稿',()=>{if(currentDraft===source)openDraft(source)},'primary'));
    dst.append(verified,docs,raw);
    launch(source,verified,docs,{extension:kind,expected:count,...extra});
  }

  function inspectPairs(dst,steps,show,last=false){
    if(!steps.length)return;
    const choice=picker(steps.map((s,i)=>[i,(i+1)+'　'+s]),last?steps.length-1:0);
    choice.setAttribute('aria-label','查看哪一步原树比较');
    const area=box('block'),prev=button('上一份',()=>go(+choice.value-1)),next=button('下一份',()=>go(+choice.value+1));
    function go(i){
      choice.value=String(i);prev.disabled=i<=0;next.disabled=i>=steps.length-1;
      area.replaceChildren();show(i,area);
    }
    choice.addEventListener('change',()=>go(+choice.value));
    dst.append(box('stepbar',prev,choice,next),area);go(+choice.value);
  }

  function pasting(incoming=null){
    const {problem:x,data}=current;
    const key=x.multiplier&&!current.common?.error;
    const same=data.left.height===data.right.height;
    const target=picker([['M','只用方格等四种比较'],['N','再准许移根'],...(key?[['MR','两端先同乘 R']]:[]),
      ['faceM','让 P 的重面等于 Q · M'],['faceN','让 P 的重面等于 Q · N']],
      incoming?.choice||(!same?'faceM':data.equal.M===false&&data.equal.N?'N':'M'));
    const levels=picker([[0,'只写比较筒'],[1,'再写一层逆'],[2,'再写两层逆'],[3,'再写三层逆']],incoming?.rungs??1);
    const detail=field('末份比较',levels),out=box('block');
    const modeControl=field('原树上允许的步骤',target);
    content.replaceChildren(note('按原表逐次检查。两支可以一起改换，改换前后必须分别接得上。这里只在已经平行的两端之间添箭。'),
      box('tube-select',modeControl,detail),out);
    function run(dataFile=null){
      stop();currentDraft=null;out.replaceChildren();
      const choice=target.value,align=choice.startsWith('face');
      const mode=choice==='N'||choice==='faceN'?'N':'M';
      const rungs=+levels.value;
      detail.hidden=align;
      try{
        if(align){
          const k=data.left.height-data.right.height;
          if(!Number.isSafeInteger(k)||k<0)throw Error('P 应当至少与 Q 同高。');
          const {steps,tree}=dataFile?{steps:dataFile.steps,tree:replayFace(x.left,k,x.right,mode,dataFile.steps)}:alignFace(x.left,k,x.right,mode);
          const checked=replayFace(x.left,k,x.right,mode,steps);
          if(JSON.stringify(checked)!==JSON.stringify(tree))throw Error('重面搬移的复算结果不符。');
          const file={format:'shirmath/face-file/1',problem:x,choice,steps};
          const after=treeCard('搬后的 P',tree,k===0?'等于 Q':'第 '+k+' 重面等于 Q');
          out.append(hr(k===0?'两棵同高的平树':'把 P 搬到指定的第 '+k+' 重面'),after,code('P2 = '+asCode(tree)),
            note('每次只换一处。已从头复核 '+steps.length+' 步，每一棵中间树都能在原表里形成，结尾的目标面逐字相同。'),
            box('docs',button('搬移记录',()=>save('Face.json',file))));
          if(k===0)out.append(note('同高时取零重面，也就是要把整棵 P 改成 Q。选「指定重面」可试不同高度。'));
          inspectPairs(out,steps.map(s=>s[1]+' · '+(s[0]||'根')), (j,part)=>{
            let a=x.left;
            for(let i=0;i<j;i++)a=axisStep(a,steps[i],mode).tree;
            const move=axisStep(a,steps[j],mode);
            part.append(note('第 '+(j+1)+' 步　'+move.title),box('views',treeCard('改写前',a,'',steps[j][0]),treeCard('改写后',move.tree,'',steps[j][0])));
          });
          return;
        }
        const {left,right}=proveRoots(choice);
        const proof=dataFile?verifyPasting(left,right,mode,dataFile.path):planPasting(left,right,mode);
        const {rows,initial,certificate}=proof;
        const result={format:'shirmath/raw-file/1',choice,problem:x,path:certificate,rungs};
        out.append(box('bar',hr(rows.length+' 份比较 · 各写各的需 '+initial+' 个名字'),make('span','ref',mode==='N'?'SM48　Δ+':'SM48　Δ')),
          note('每份比较都从原树重新核对。下表只引用较早的行。若两边不能直接相接，先将各自的改动分别做好，再同时交给共同的根。'),
          box('docs',button('原树比较记录',()=>save('Comparisons.json',result))));
        inspectPairs(out,rows.map(row=>row.title+' · 第 '+row.order+' 阶筒'),(i,part)=>{
          const r=rows[i],ref=r.refs.map(t=>t+1);
          const where=ref.length?(r.op[0]==='pair'?'沿第 '+r.op[1]+' 轴接合，':'')+(ref.length===2&&ref[0]===ref[1]?'两支同引第 '+ref[0]+' 份。':'引用第 '+ref.join('、')+' 份。'):'直接核对这两棵树。';
          part.append(note('第 '+(i+1)+' 份　'+where+' 首次相合在第 '+r.rho+' 重面。'),
            box('views',treeCard('起树',r.left,'',null),treeCard('终树',r.right,'',null)),code(asCode(r.left)+'\n'+asCode(r.right)));
        },true);
        const doc=pastingSource(left,right,mode,certificate,{rungs,compact:true});
        out.append(note('共用相同的重面后，'+doc.tubes.length+' 只筒给出全部比较，恰用 '+doc.written+' 个名字。'+(rungs?'计入末份比较的逆，共添 '+doc.count+' 个名字。':'')+'每个名字给两条边界条件。内核检查逐处的平行与筒，添名的依据另由原树记录核对。'));
        nativeProof(out,doc);
      }catch(e){
        tell(out,(e.code==='limit'?'达到当前工具限额。':'')+e.message,e.code==='class'?'none':'error');
        if(e.code==='class'&&!align&&key&&choice==='M')out.append(button('先同乘 R 再试',()=>{target.value='MR';run()}));
        if(dataFile)throw e;
      }
    }
    target.addEventListener('change',()=>run());levels.addEventListener('change',()=>run());
    run(incoming);
  }

  function spectra(){
    const kind=picker([['layers','每层同轴 · 只给前段'],['period','一条分支 · 无限重复']],'layers');
    const base=picker([['z','独立名 z'],['loop','闭回路 I(sz)']],'z');
    const ext=picker([['M','Γ_M'],['N','Γ_N']],'M');
    const height=make('input','data-entry'),word=make('input','data-entry');
    height.type='number';height.min='0';height.max='1000000';height.step='1';
    word.autocomplete='off';word.spellcheck=false;word.maxLength=8192;
    const depth=picker(Array.from({length:16},(_,i)=>[i+1,'前 '+(i+1)+' 步']),'3');
    const how=picker([['tree','列全各处头部'],['path','只追一条地址']],'tree');
    const span=field('原稿截到哪里',depth),out=box('block');
    const presets=box('choices');
    const samples=[
      ['五层 · 2,4','layers',5,'z','2, 4',2],
      ['三层 · 2,4','layers',3,'loop','2, 4',2],
      ['一三二往复','period',1,'loop','1, 3, 2',3],
      ['一二三分支','period',1,'loop','1, 2, 3',3],
      ['二三往复','period',2,'loop','2, 3',2],
      ['二轴分支','period',1,'loop','2',3]
    ];
    function use([,k,h,b,w,n],idx){
      kind.value=k;height.value=h;base.value=b;word.value=w;depth.value=n;how.value='tree';
      mark(presets,idx);run();
    }
    samples.forEach((r,i)=>presets.append(button(r[0],()=>use(r,i),'example')));
    const inputs=box('spectrum',field('怎样选轴',kind),field('零层起点',base),field('根层数',height),field('依次取的轴',word));
    const controls=box('spectrum',field('所用扩表',ext),field('原稿的范围',how),span,button('检查轴列',()=>run(),'primary'));
    content.replaceChildren(box('bar',hr('从同一个起点逐层添回路'),make('span','ref','SM43 · SM45')),
      note('这一题独立于上面的 P 与 Q。每升一层就添一支从前一项回到自身的新箭。给一段轴号，或让一条分支按这段轴号往复。'),
      presets,inputs,controls,out);
    function run(){
      stop();currentDraft=null;
      const period=kind.value==='period',closed=base.value==='loop',h=+height.value;
      span.hidden=!period;
      out.replaceChildren();
      try{
        if(!height.value.trim()||!Number.isSafeInteger(h)||h<0||h>1000000)throw Error('请写零到一百万之间的整数层数。');
        const line=word.value.trim();
        if(!/^\d+(?:(?:\s*[,，、]\s*|\s+)\d+)*$/.test(line))throw Error('轴号请用空格或逗号分开，至少给一个正整数。');
        const axes=line.split(/[\s,，、]+/).map(Number),trail=how.value==='tree'?null:[];
        let doc,question;
        if(!period){
          const r=spectrumReport(h,axes,{closed}),allowed=spectrumHeights(axes);
          out.append(hr(r.extend?'可以接着走，余下全取第一轴':r.exists?'前段能完成，下一层不能再统一选轴':'这段轴列在途中停止'));
          const max=r.lines.length,limit=r.blocked??max;
          const selected=r.lines.slice(0,Math.min(limit,50));
          if(limit>50&&limit<=max)selected.push(r.lines[limit-1]);
          out.append(grid(['步','轴','要查的层','本步'],selected.map(z=>[z.i,z.k,z.L===z.U?String(z.L):z.L+' 至 '+z.U,
            z.head?'没有头部':z.later?'只能放末步':'通过'])));
          if(limit>50)out.append(note('只列前五十步和检查所到的最后一步。'));
          if(r.reason)tell(out,r.reason);
          const intervals=[];
          if(allowed.isolated!=null)intervals.push('第 '+allowed.isolated+' 层');
          if(allowed.from!=null)intervals.push('不低于 '+allowed.from+' 的各层');
          out.append(note('若可另选起点，能在前段后接一条统一尾列的根层数为'+(intervals.join('及')||'空集')+'。这两张扩表中，统一的无限轴列最终都取第一轴。'));
          if(!r.exists)return;
          if(trail)while(trail.length+1<axes.length)trail.push(0);
          question={height:h,closed,word:axes,trail};
          doc=spectrumSource(h,axes,{closed,kind:ext.value,trail});
        }else{
          const test=branchPeriod(axes);
          let scope;
          if(test.possible)scope=test.max===null?'从第 '+test.min+' 层起':test.max===test.min?'只有第 '+test.min+' 层':'第 '+test.min+' 至 '+test.max+' 层';
          out.append(hr(test.possible?'允许另选根时，'+scope:'找不到始终按这个周期行走的分支'));
          if(test.pairs.length){
            const pairs=test.pairs.slice(0,30);
            if(test.bad&&!pairs.includes(test.bad))pairs.push(test.bad);
            out.append(grid(['轴的过渡','中间的一','下一个轴可取','稳定后的深度'],
              pairs.map(v=>[v.K+' → '+v.L,v.a,(2+v.a)+' 至 '+(v.K+v.a+1),v.ok?'深度 '+v.j:'不满足'])));
            if(pairs.length<test.pairs.length)out.append(note('过渡很多，只列前段和不通过的一处。'));
          }
          if(!test.possible){
            const {K,L,a}=test.bad;
            tell(out,'从 '+K+' 走到 '+L+'，中间有 '+a+' 个一。下一轴必须在 '+(a+2)+' 至 '+(K+a+1)+' 之间。');
            out.append(note('这个障碍取决于本题的添名条件。基本演算中另有一二三往复的完整模型，见 SM11.27。'));
            return;
          }
          if(!closed&&(test.pairs.length||h===0)){tell(out,'该层数还须检查实际起点。请用闭回路 I(sz)，独立名 z 的两面不同。');return}
          if(h<test.min||test.max!==null&&h>test.max){tell(out,'给定的根层数不在允许范围中。');return}
          const result=branchGraph(axes,h),graph=result.graph,a=graphReport(h,graph,{closed});
          if(!a.ok)throw Error(a.reason);
          const info=make('details','tiny');
          info.append(make('summary','','看各位置怎样继续'),note('每一行先列左侧，再列右侧。每侧从顶位置开始，再列第一重负、正位置，然后是第二重负、正位置，依此类推。行号从零起。'),
            grid(['行','本轴','下一行'],graph.slice(0,50).map((r,i)=>[i,r.k,code(r.next.join(', '))])));
          if(graph.length>50)info.append(note('仅显示前五十行。完整资料可导出。'));
          out.append(note('给定根可用。有限表有 '+graph.length+' 行，展开 '+a.states+' 种行号和层数的组合后检查完毕。其余分支按表另选轴。'),info,
            box('docs',button('导出逐处轴表',()=>save('Branch.json',{height:h,closed,word:axes,rows:graph}))));
          const n=+depth.value;
          if(trail){
            let idx=0;
            while(trail.length+1<n){
              trail.push(result.trail[idx]);
              idx=idx+1===result.trail.length?(result.back??0):idx+1;
            }
          }
          question={height:h,closed,graph,depth:n,trail};
          doc=graphSource(h,graph,n,{closed,kind:ext.value,trail});
        }
        out.append(note('原稿只列有限前段，'+(doc.all?'覆盖各个地址':'每步只追一个后继位置')+'。共 '+doc.heads.length+' 个头部、'+doc.count+' 个新名。无限延长另用逐层或有限表判据。'));
        nativeProof(out,doc,{question});
      }catch(e){
        tell(out,(e.code==='limit'?'原稿或计算超限。':'')+e.message,'error');
      }
    }
    for(const ctrl of [kind,base,ext,how,depth])ctrl.addEventListener('change',()=>{mark(presets,-1);run()});
    for(const ctrl of [height,word]){
      ctrl.addEventListener('input',()=>{stop();currentDraft=null;mark(presets,-1);out.replaceChildren(note('已改动条件，按回车或点「检查轴列」重算。'))});
      ctrl.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();run()}});
    }
    use(samples[0],0);
  }

  function proveRoots(k){
    const {left,right,multiplier}=current.problem;
    if(k!=='MR')return {left,right};
    return {left:axisDiamond(left,multiplier),right:axisDiamond(right,multiplier)};
  }
  function launch(source,indicator,area,extra={}){
    function msg(text,kind='ok'){indicator.textContent=text;indicator.dataset.kind=kind}
    msg('正在用 ShirLean 检查原稿并独立回放。','waiting');
    stop();
    let job;
    try{
      job=workerFactory?workerFactory():new Worker(new URL('./axis-worker.mjs',import.meta.url),{type:'module'});
      worker=job;
      job.onmessage=({data:d})=>{
        if(worker!==job)return;
        stop();
        if(!d.ok){
          const e=d.issue||{};
          msg((e.code==='limit'?'内核超限，未完成回放。':'原稿未通过。')+(e.line?'第 '+e.line+' 行　':'')+e.message,'error');
          return;
        }
        msg('ShirLean 检查与回放通过 · '+d.judgments+' 个判断 · '+d.stats.conditions+' 条条件'+
          (d.extension?(d.extension.highest!=null?' · 添名读数已核对':' · 已核对添名次序'):'')+
          (d.coverage?' · '+d.coverage.heads+' 个地址已核对':''));
        area.append(button('内核证书',()=>save('Axes.shir.json',d.certificate)));
      };
      job.onerror=()=>{if(worker===job){stop();msg('检查器未启动。可导出原稿在 ShirLean 中重试。','error')}};
      job.postMessage({source,...extra});
    }catch(err){stop();msg('检查器未启动。'+err.message,'error')}
  }
  function proof(k,incoming=null){
    proofIndex=k;stop();currentDraft=null;
    const select=make('select','pick');
    select.setAttribute('aria-label','证明采用的条件');
    for(const [id,name] of [['raw','原项 · 不添条件'],['M','M · 不许移根'],['N','N · 允许移根'],['MR','M · 先同乘 R']]){
      const o=new Option(name,id);
      if(id==='MR'&&(!current.common||current.common.error))o.disabled=true;
      select.add(o);
    }
    select.value=k;select.addEventListener('change',()=>proof(select.value));
    content.replaceChildren(box('bar',hr('按条件生成原稿'),select));
    try{
      const x=proveRoots(k), mode=k==='MR'?'M':k, docs=box('docs');
      let source,path;
      if(mode==='raw'){
        source=axisSource(x.left,x.right);
        content.append(note('只核原树、逐次取面和代入。同高乘法只为已经推平的同高两树生成。'));
      }else{
        path=incoming?{certificate:incoming,...replayAxes(x.left,x.right,incoming)}:axisLaws(x.left,x.right,mode);
        if(path.mode!==mode)throw Error('所载的路径与所选条件不同。');
        source=path.source;
        const words=path.equal?'到达同一棵树':'到达不同代表';
        content.append(box('finding',make('strong','',path.steps.length+' 步 · '+words),
          make('span','small',path.assumptions+' 个局部等式实例')));
        if(k==='MR')content.append(note('这里的 P 和 Q 已分别乘上 R。逐步检查两份展开树，乘法的含义见 SM27.4。'));
        content.append(rewriteSteps(path,x));
        docs.append(button('改写记录',()=>save('Axes.steps.json',{format:'shirmath/axes-file/1',problem:current.problem,choice:k,path:path.certificate})));
      }
      currentDraft=source;
      const verified=make('p','verified');
      verified.setAttribute('role','status');
      const raw=make('details','source'),pre=make('pre','text',source);
      raw.append(make('summary','','展开 ShirLean 原稿'),pre);
      docs.prepend(button('原稿 .shir',()=>save('Axes.shir',source)));
      if(openDraft)docs.prepend(button('复制为新稿',()=>{if(currentDraft===source)openDraft(source)},'primary'));
      content.append(verified,docs,raw,note('原稿逐行列明实际采用的条件。分离只证明这些条件下可分开。全表判等另由 SM27.11 与 SM28.6 保证。'));
      launch(source,verified,docs);
    }catch(err){
      const warning=make('p','verified',err.message);
      warning.dataset.kind='error';content.append(warning);
    }
  }
function tubes(){
    const pair=make('select','pick'),n=make('select','pick'),how=make('select','pick'),r=make('select','pick');
    pair.add(new Option('原来的 P、Q','pair'));
    if(current.common&&!current.common.error)pair.add(new Option('两端同乘 R','MR'));
    for(let j=1;j<=12;j++)n.add(new Option('第 '+j+' 阶',String(j)));
    for(const [id,label] of [['raw','原表 · 普通筒'],['free','只添名 · 普通筒'],['M','M 扩表 · 带逆'],['N','N 扩表 · 带逆']])how.add(new Option(label,id));
    for(let i=0;i<=3;i++)r.add(new Option(i?'前 '+i+' 层':'只写筒',String(i)));
    r.value='1';
    const options=box('tube-select',field('筒的两端',pair),field('比较阶数',n));
    const detail=box('block'),out=box('block'),prefix=field('逆写到哪里',r);
    const select=box('tube-select',field('填写方式',how),prefix);
    let x=null,a=null;
    content.replaceChildren(options,detail,select,out);
    function refresh(){
      stop();currentDraft=null;
      detail.replaceChildren();out.replaceChildren();select.hidden=true;
      try{
        x=proveRoots(pair.value);
        a=tubeReport(x.left,x.right);
        n.disabled=false;
        n.value=String(Math.min(12,a.rho+1));
        how.value=a.raw.includes(+n.value)?'raw':'free';
        rerun();
      }catch(e){
        n.disabled=true;x=null;a=null;
        detail.append(note(e.message));
      }
    }
    function rerun(){
      stop();currentDraft=null;
      if(!x||!a)return;
      const order=+n.value,kind=how.value,cost=plainCost(a,order);
      const yes=k=>order===a.spill||a[k].includes(order);
      const named=kind==='M'||kind==='N';
      const why=k=>order<a.rho?'实际边界不同':order===a.spill?'最深处落在零层':order>a.spill?
        '最深处已在零层以下':yes(k)?'同类，边界相合':'两项在 '+k+' 中不同类';
      const first=a.rho===0?'两树逐字相同':'首次相合在第 '+a.rho+' 重面';
      const least=cost==null?'不能添出':cost===0?'已有':'最少添 '+cost+' 个名';
      const explain=cost==null?'边界尚未相合':cost===0?'可直接用原项修正':
        order===a.rho?'每个深度添一支':'最深两支可用原来的提升';
      detail.replaceChildren(box('bar',hr(first),make('span','ref','高度 '+a.height)),
        grid(['检查范围','本阶结论','依据'],[
          ['原表的普通筒',cost===0?'有':'无',a.raw.length>1?'可取 '+a.raw[0]+' 至 '+a.raw.at(-1)+' 阶':'只可取 '+a.raw[0]+' 阶'],
          ['只在平行项间添箭',least,explain],
          ...['M','N'].map(k=>[k+' 扩表 · 每处带逆',yes(k)?'有':'无',why(k)])
        ]),note('在第 '+(a.spill-1)+' 阶以内，带逆的筒还须检查是否同类。第 '+a.spill+
          ' 阶对本层的任意两棵原树都能给出，再往上两种扩表里连普通筒也没有。'));
      select.hidden=false;prefix.hidden=!named;
      out.replaceChildren();
      try{
        const draft=tubeSource(x.left,x.right,{kind,order,rungs:named?+r.value:0});
        const {source,slots,initial,count}=draft;
        const docs=box('docs'),verified=make('p','verified');
        const raw=make('details','source');
        raw.append(make('summary','','展开 ShirLean 原稿'),make('pre','text',source));
        verified.setAttribute('role','status');currentDraft=source;
        docs.append(button('原稿 .shir',()=>save('Axes.shir',source)));
        if(openDraft)docs.prepend(button('复制为新稿',()=>{if(currentDraft===source)openDraft(source)},'primary'));
        const record=make('details','tiny');
        record.append(make('summary','','查看每个位置用的项'),grid(['位置','源面','靶面'],
          [['顶胞',code(slots[0]),'—'],...Array.from({length:order-1},(_,i)=>
            ['深度 '+(i+1),code(slots[2*i+1]),code(slots[2*i+2])])]));
        out.append(box('finding',make('strong','',slots.length+' 个位置 · '+count+' 个新名'),
          make('span','small',named?'筒用 '+initial+' 个，逆用 '+(count-initial)+' 个':'顶胞 '+slots[0])),
          verified,docs,record,raw);
        if(named)out.append(note('先验平行，再按 SM43.12 逐行核对添箭的读数。箭的两面各占一条条件。原稿只检验所选层数。完整逆树由正文的逐址构造给出。'));
        else out.append(note(cost?'这里按 SM43.8、SM43.33 只给普通筒。添箭前先验证平行，原有两项间不加等式。':
          '原表的普通筒只用已有项。它不要求逆，也不推断两棵树同类。'));
        launch(source,verified,docs,{extension:kind,expected:count});
      }catch(e){
        const warning=make('p','verified',e.message);
        warning.dataset.kind=['faces','absent','class'].includes(e.code)?'none':'error';
        out.append(warning);
      }
    }
    pair.addEventListener('change',refresh);
    for(const input of [n,how,r])input.addEventListener('change',rerun);
    refresh();
  }

  function recover(dst,d){
    const h=d.left.height;
    if(h==null||h<1||!d.left.N){dst.append(note('请先给出正高度且在 N 中形成的 P。'));return}
    const each=Array.from({length:h},(_,i)=>{
      const row=Array.from({length:h+1},(_,j)=>j<=i?2:1);
      const u=i+1, y=d.left.p;
      return ['B'+u,par(row),u===h?'末轴':y[0]===1?'两段均可':y[u]===1?'可作左段':y[0]===y[u]?'可作右段':'两段都有根'];
    });
    dst.append(box('block',hr('只用加乘辨认轴号'),note('在 P 所在的第 '+h+' 层，解出下式并排除零和一。'),
      code('x³ + 2x = 3x²'),grid(['轴标','标记的叶数行','P 在该轴处'],each),
      note('前段只许用不超过切口的轴，后段只许用更高的轴。全是提升的树可同时属于两段。'),
      note('在任一张表中，若给定两项 x 和 y 是轴标，用以下等式判断 x 是否在 y 之前或等于 y。'),
      code('x y² + 2y = 2xy + y²'),
      note('这个表按 SM30.21 的结论列出全部解。在 M 中也成立，即使同一叶数行一般仍有多种树。')));
  }

  let revision=0;
  const load=button('读入记录',()=>file.click()), dump=button('保存读数',()=>{if(current)save('Axes.report.json',downloadable(current))});
  file.addEventListener('change',async()=>{
    const item=file.files?.[0];file.value='';
    if(!item)return;
    const stamp=++revision;
    try{
      if(item.size>1024*1024)throw Error('请读入 1 MB 以内的读数或路径记录。');
      const raw=await item.text();if(stamp!==revision)return;
      const data=JSON.parse(raw);
      if(data.format==='shirmath/axis-table/1'){
        if(!current)throw Error('请先计算要核对的输入。');
        verifyJSON(data,current);
        status('读数已按当前的树重算，结果逐项相同。');return;
      }
      if(data.format==='shirmath/raw-file/1'||data.format==='shirmath/face-file/1'){
        if(!current||JSON.stringify(current.problem)!==JSON.stringify(data.problem))throw Error('这份记录与当前输入不同。');
        const isFace=data.format==='shirmath/face-file/1';
        if(isFace?!['faceM','faceN'].includes(data.choice):!['M','N','MR'].includes(data.choice)||
          !Number.isInteger(data.rungs)||data.rungs<0||data.rungs>3||
          data.choice==='MR'&&(!current.problem.multiplier||current.common?.error))throw Error('未指定相应的比较方式。');
        if(isFace){
          const {left,right}=current.problem;
          replayFace(left,current.data.left.height-current.data.right.height,right,data.choice.slice(-1),data.steps);
        }else{
          const {left,right}=proveRoots(data.choice);
          verifyPasting(left,right,data.choice==='N'?'N':'M',data.path);
        }
        mark(buttons,5);pasting(data);status('原树记录已按当前输入复核。');return;
      }
      if(data.format!=='shirmath/axes-file/1'||!['M','N','MR'].includes(data.choice))throw Error('请选择与当前输入相符的读数、改写或原树比较记录。');
      if(!current||JSON.stringify(current.problem)!==JSON.stringify(data.problem))
        throw Error('这份记录属于别的输入，请先选回原题。');
      const base=proveRoots(data.choice),mode=data.choice==='MR'?'M':data.choice;
      if(data.path?.mode!==mode)throw Error('记录的条件不一致。');
      replayAxes(base.left,base.right,data.path);
      mark(buttons,2);proof(data.choice,data.path);
      status('逐步回放通过。内核检查见原稿上方。');
    }catch(err){status('读取失败。'+err.message,'error')}
  });
  const titles=['逐层读数','两种乘法','改写证明','找回轴号','比较筒','原树接合','轴列','试括号'];
  titles.forEach((name,i)=>buttons.append(button(name,()=>selectTab(i),'tab')));
  buttons.setAttribute('aria-label','比较方式');buttons.setAttribute('role','group');
  axisSamples.forEach(([name],i)=>sampleList.append(button(name,()=>{revision++;example(i)},'example')));
  help.append(make('summary','','怎样写一棵树'),note('每行给一个名字，至少写 P 与 Q。可另给同高乘数 R。名字从前面取，不能重复定义。'),
    code('z              零层独叶\ne(2)           提升两次\nlift(P)        抬高 P 一层\nc(2, P, Q)     沿第二轴接合\ncopies(1, 3, P)  接三份 P\nrow(4, 2, 1)   按叶数造梳'),
    note('也可直接粘贴含 left、right 的 JSON。每棵输入至多 64 叶、12 层、255 个节点。较大的改写可能超出生成或内核回放限额。'));
  input.addEventListener('input',()=>{
    revision++;mark(sampleList,-1);tip.textContent='可在两行之间用先前定义的名字。';
    clear();status('尚未计算这次修改。','waiting');
  });
  input.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.isComposing){
      e.preventDefault();e.stopPropagation();
      if(!e.repeat)compute();
    }
  });
  action.append(dump);action.hidden=true;
  side.append(titleRow,sampleList,field('把原树写成代码',input),
    box('bar',run,make('span','small','Ctrl + Enter')),state,tip,help,box('tools',action,load,file));
  root.replaceChildren(side,main);example(0);
  if(root.hasAttribute('data-axes')&&location.hash==='#brackets')domains();
  return {compute,stop,dispose(){revision++;brackets?.dispose();stop();current=null;root.replaceChildren()}};
}
