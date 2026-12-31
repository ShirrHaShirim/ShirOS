// The two panes share the same chrome and proof worker as the closed-tree reader.
import {routePanel,checkRouteFile} from './route-panel.mjs';
import {auditDomains} from './domain-audit.mjs';
import {domainSamples} from './domain-code.mjs';
import {readDomains,domainWitness,domainRecord,verifyDomains} from './axis-domains.mjs';

export function bracketPanel(root,kit){
  const {make,box,note,hr,code,button,save,field,mark,grid,treeCard,picker,stop,submit,leave}=kit;
  const side=make('section','side'),main=make('section','work'),controls=box('choices');
  const source=make('textarea','editor'),feedback=make('p','state'),caption=note('');
  side.classList.add('ax-brackets');main.classList.add('ax-bracket-work');
  const openFile=make('input');openFile.type='file';openFile.accept='.json,application/json';openFile.hidden=true;
  const help=make('details','help');
  let report=null,key='base',separate=true,revision=0;
  const result=box('results');
  function status(s,k='ok'){feedback.textContent=s;feedback.dataset.kind=k}
  function clear(){
    stop();revision++;report=null;result.replaceChildren();main.replaceChildren();
    main.append(note('输入已改。按「检查读法」重新计算，或按 Ctrl + Enter。'));
  }
  const labelOf=(j)=>report.labels[j];
  const names=js=>js.length>7?js.length+' 种':js.map(labelOf).join('、')||'无';
  const plan=k=>Number.isInteger(k)?report.rows[k]:report[k];
  function summary(){
    const {rows,base,both,equal,kind,groups,maximal}=report;
    if(!base.ok)return ['已知条件互相冲突','先检查 need 和 same 指定的前提。'];
    const good=rows.filter(r=>r.ok),a=rows[0],b=rows[1];
    if(kind==='word'){
      const n=rows.length;
      const status=!good.length?'没有一种括号可用':n+' 种括号，'+good.length+' 种有解';
      const all=base.forces;
      return [status,all.length?names(all)+' 对每份输入都能形成。':
        '没有通用括号。选「只用已知条件」取分离解，它会让全部括号同时失败。',
        '按可用输入合并成 '+groups.length+' 类。删去空域和被覆盖的域，保留 '+names(maximal)+'。'];
    }
    if(!good.length)return [kind==='one'?'A 无法形成':'两边都无解','以下给出消去时最先遇到的矛盾。'];
    if(kind==='one')return [base.forces.length?'A 总能形成':'A 只接得住部分输入',
      a.dimension?'想看失败的填写时，改选「只用已知条件」。':'满足 A 的填写只有一份。'];
    if(!a.ok||!b.ok)return [a.ok?'只有 A 有解':'只有 B 有解','可以换一份读法查看具体矛盾。'];
    const ab=a.forces.includes(1),ba=b.forces.includes(0);
    return [ab&&ba?'两边总是一起形成':ab?'A 能接，B 就能接':ba?'B 能接，A 就能接':'两边各有独自能接的输入',
      !both.ok?'没有一份输入能让两边同时形成。':both.equal?'在共同输入上，结果逐字相同。':
      !equal.ok?'两边能同时形成，结果从不逐字相同。':'在共同输入上，有时相同，有时不同。'];
  }
  function reason(r){
    return box('domain-fail',make('strong','name','第 '+r.height+' 层　'+r.message),code(r.left+'   =   '+r.right));
  }
  function show(loaded=null,received=null){
    stop();revision++;result.replaceChildren();
    const current=plan(key);
    let data;
    try{
      data=loaded||domainWitness(source.value,key,separate);
      const audit=auditDomains({format:'shirmath/domains/1',source:source.value,key,separate,report,witness:data});
      const count=audit.witness.ok?'及 '+audit.witness.seams+' 道实填接缝':'及无解判定';
      const tag=make('p','small','独立合并 '+audit.cells+' 个指针格，已核对 '+audit.checks+' 组条件'+count+'。');
      tag.dataset.audit='ok';result.append(tag);
    }catch(e){
      if(e.code==='limit'&&data)result.append(note('第二种算法未完成复核。'+e.message));
      else{result.append(note((e.code==='limit'?'':'复核未通过。')+e.message));return}
    }
    if(!current.ok){
      result.append(reason(current.reason),note('这是对所有填法的消去结论。可选另一项看一份具体填写。'));
      result.append(button('存读法记录',storeRecord));return;
    }
    const eq=make('details','help');
    eq.append(make('summary','','消去表　'+current.bindings.length+' 格已解，'+current.dimension+' 格可选'));
    eq.append(note('x0[h] 是 x0 降到第 h 层的原树。已解行可依次换入。可选格只能用有指定一重面的树。'));
    if(current.bindings.length)eq.append(grid(['位置','换入'],current.bindings.map(row=>row.map(code))));
    if(current.free.length)eq.append(code('可选　'+current.free.join('，')));
    result.append(eq);
    const ok=data.rows.filter(x=>x.ok);
    const statement=!ok.length?'本次没有一份能接':ok.length===data.rows.length?'本次全部能接':
      '本次能接　'+names(data.rows.flatMap((t,i)=>t.ok?[i]:[]));
    const remark=separate?(data.marked?'这份输入同时分开所有未被强制的读法。':'最短的填写已经能作全部区分。'):
      '每个位置的叶数都尽量少。碰巧成立的接合还须另验。';
    result.append(box('finding',make('strong','name',statement),button('存读法记录',storeRecord,'link')),note(remark));
    if(data.vars.length){
      const inputs=box('domain-vars');
      for(const x of data.vars)inputs.append(box('var',make('strong','ref',x.name),code(x.value)));
      result.append(inputs);
    }
    const screen=box('block'),cards=box('block');
    function chooseView(route){
      stop();screen.replaceChildren();mark(cards,Number(route));
      if(route){
        try{routePanel(screen,kit,source.value,key,separate,data,received)}
        catch(e){screen.replaceChildren(note(e.message))}
      }else displayInput();
    }
    if(report.kind==='word'&&ok.length>1){
      cards.className='ax-choices';
      cards.append(button('逐缝检查',()=>chooseView(false),'example'),button('怎样改括号',()=>chooseView(true),'example'));
      result.append(cards);
    }
    result.append(screen);chooseView(!!received);
    function displayInput(){
    const photos=box('block');
    const pickRows=picker(data.rows.map((r,i)=>[i,r.label+'　'+(r.ok?'能接':'失配')]),0);
    function draw(){
      const offset=+pickRows.value,t=data.rows[offset];photos.replaceChildren();
      if(t.ok){
        photos.append(code(report.rows[offset].expr));
        if(t.tree&&t.tree.length&&t.code.length<176)photos.append(treeCard(t.label,t.tree,t.code));
        else photos.append(code(t.code));
        if(t.face)photos.append(note('取一次面'),code(t.face));
      }else{
        photos.append(code(report.rows[offset].expr));
        photos.append(note('从左到右先看子树。第 '+t.failed+' 处接合沿第 '+t.axis+' 轴，两支各取 '+t.axis+' 次面后不同。'));
        if(t.first&&t.second&&t.left.length+t.right.length<219)
          photos.append(box('views',treeCard('左支的面',t.first,t.left),treeCard('右支的面',t.second,t.right)));
        else photos.append(code(t.left+'   ≠   '+t.right));
      }
    }
    if(report.kind==='pair'&&ok.length===2)
      screen.append(note(ok[0].id===ok[1].id?'这份填写中，A 与 B 是同一棵原树。':'这份填写中，A 与 B 是不同的原树。'));
    let first=data.rows.findIndex(t=>!t.ok);
    if(report.kind==='word'&&Number.isInteger(key))first=key;
    pickRows.value=String(Math.max(0,first));pickRows.addEventListener('change',draw);
    screen.append(field('查看这份填写的接缝',pickRows),photos);draw();
    if(data.source){
      screen.append(note('下方原稿核对本次填写和接缝。关于全部输入的结论由上面的消去表和 SM72 证明。'));
      submit(screen,data.source);
    }else screen.append(note(data.omitted||'没有可展开的原稿。'));
    }
  }
  function storeRecord(){
    try{save('Brackets.json',domainRecord(source.value,key,separate))}
    catch(e){status(e.message,'error')}
  }
  function run(record=null,received=null){
    clear();source.removeAttribute('aria-invalid');
    try{
      report=record?.report||readDomains(source.value);
      const {base,kind,rows,both}=report;
      main.replaceChildren();
      const messages=summary();
      main.append(box('bar',make('h3','big',messages[0]),make('span','ref','SM72')));
      main.append(...messages.slice(1).map(note));
      const opts=[['base','只用已知条件'],...rows.map((r,i)=>[i,r.label])];
      if(kind==='pair')opts.push(['both','两边都形成'],['equal','两边逐字相等']);
      key=record?record.key:!base.ok?'base':kind==='word'?(base.forces[0]??'base'):0;
      separate=record?record.separate:true;
      const choice=picker(opts,key),kindSelect=picker([['split','分离解'],['small','最短解']],separate?'split':'small');
      const setKey=k=>{key=k;choice.value=String(k);show()};
      const choose=box('domain-controls',field('固定什么条件',choice),field('怎样填写',kindSelect));
      choice.addEventListener('change',()=>setKey(opts[choice.selectedIndex][0]));
      kindSelect.addEventListener('change',()=>{separate=kindSelect.value==='split';show()});
      if(rows.length>1&&base.ok){
        const items=rows.map((r,i)=>[button(labelOf(i),()=>setKey(i),'link'),r.ok?'有解':'空',
          r.ok?String(r.dimension):'—',r.ok?names(r.forces):'—']);
        const panel=make('details','help');
        panel.open=rows.length<=6;
        panel.append(make('summary','','每种读法能保证什么'),grid(['读法','形成域','可选格','一起形成'],items),
          note('点读法名切换条件。空指没有任何合法输入。可选格数为零且有解时，填写唯一。'));
        main.append(panel);
      }
      main.append(choose,result);
      status(record?'记录已重算，消去表与实填结果一致。':rows.length+' 种读法已查完。');
      show(record?.witness,received);main.scrollTop=0;
    }catch(e){
      source.setAttribute('aria-invalid','true');status(e.message,'error');main.replaceChildren(note('本次没有给出结论。'));
    }
  }
  function sample(i){
    const [,src,tip]=domainSamples[i];source.value=src;caption.textContent=tip;mark(controls,i);run();
  }
  function changed(){
    mark(controls,-1);caption.textContent='同一个名字始终填同一棵树。';clear();status('等待检查。','waiting');
  }
  openFile.addEventListener('change',async()=>{
    const f=openFile.files?.[0];openFile.value='';if(!f)return;
    const version=++revision;
    try{
      if(f.size>4000000)throw Error('读法记录超过 4 MB。');
      const raw=await f.text();if(version!==revision)return;
      const file=JSON.parse(raw),received=checkRouteFile(file);
      const obj=received?domainRecord(file.source,file.key,file.separate):verifyDomains(file);
      source.value=obj.source;mark(controls,-1);caption.textContent='正在显示重算后的读法。';run(obj,received);
    }catch(e){status('不能载入。'+e.message,'error')}
  });
  source.rows=6;source.spellcheck=false;source.autocapitalize='off';source.autocomplete='off';
  source.setAttribute('aria-keyshortcuts','Control+Enter Meta+Enter');
  source.addEventListener('input',changed);
  source.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.isComposing){
      e.preventDefault();e.stopPropagation();if(!e.repeat)run();
    }
  });
  feedback.setAttribute('role','status');feedback.setAttribute('aria-atomic','true');
  domainSamples.forEach(([name],i)=>controls.append(button(name,()=>sample(i),'example')));
  help.append(make('summary','','位置、轴号和括号怎么写'),note('默认各位置高二，填平树。x0 至 x99 最多用 32 个不同位置。可在第一次使用前声明个别高度。脚本按行读，不运行 JavaScript。'),
    code('height = 2\nx3 = input(1)\nE = e(2)\nA = c(1,x0,E)\nB = c(2,x0,x1)'),
    note('可在 A 与 B 之前写 need(P) 要求 P 形成，或写 same(P,Q) 要求两边都形成并逐字相等。可用 face(1,P) 取一次面。开头写 mode = raw 后，可用 lift(P) 提升整项。'),
    note('put(W,0) 把 W 再放到自身 x0 处，其余位置顺移。W 只用接合与从 x0 起的连续位置。使用 word 时省去 A、B。串中树、轴号交替，最多 7 项。'),
    code('word = chain(x0,1,x1,2,x2)'),
    note('读数上限为 12 层。计算或原稿展开超限会单列提示。图中省略的部分可在记录里按原题重算。'));
  side.append(box('bar',make('strong','name','试括号'),button('返回多轴树',()=>{revision++;stop();leave()},'link')),
    controls,field('把位置和读法写成代码',source),box('bar',button('检查读法',()=>run(),'primary'),make('span','small','Ctrl + Enter')),
    feedback,caption,help,button('载入读法或同转记录',()=>openFile.click()),openFile);
  main.setAttribute('aria-label','形成域与填写');
  root.replaceChildren(side,main);sample(3);
  return {dispose(){revision++;stop()}};
}
