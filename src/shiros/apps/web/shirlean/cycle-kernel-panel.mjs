import {circleSource,replayCircleSource} from './circle-source.mjs';
import {cycleSource,replayCycleSource} from './cycle-source.mjs';
import {squareSource,replaySquareSource} from './square-source.mjs';

function runPages(ctx,pages,j,title,rebuild){
  const {v,work,openDraft,stopOnLeave,workerFactory}=ctx;
  const {el,row,box,para,minor,button,save,detail}=v;
  const page=pages[j],source=page.source;
  const status=el('div','cy-status','已写出原稿。选择「检查并重放」以核对各条判断。');
  status.setAttribute('role','status');
  const files=row();
  const actions=row();
  const code=el('pre','cy-source',source);
  code.tabIndex=0;
  const name=title+(pages.length>1?'-'+(j+1):'');
  files.append(button('保存 .shir',()=>save(name+'.shir',source)));
  if(openDraft) files.append(button('复制为新稿',()=>openDraft(source)));
  const dump=button('保存证书',()=>{if(cert)save(name+'.shir.json',cert)});
  dump.hidden=true;files.append(dump);
  const all=button('核对全部原稿',()=>run(true));
  const control=button('检查并重放',()=>worker?cancel():run(false),'cy-primary cy-compute');
  actions.append(control);
  if(pages.length>1)actions.append(all);
  const info=box(status,actions,files);
  work.append(info,detail('展开原稿 · '+source.trimEnd().split('\n').length+' 行',code));
  let worker=null,cert=null,timer=null;
  function end(){
    clearTimeout(timer);
    if(worker)worker.terminate();
    worker=null;
    control.textContent='检查并重放';all.disabled=false;info.setAttribute('aria-busy','false');
  }
  function fail(t){
    end();cert=null;dump.hidden=true;
    status.dataset.type='error';status.textContent=t;
  }
  function cancel(){
    end();
    status.dataset.type='';status.textContent='已停止检查，当前输入和原稿保留。';
  }
  function run(every){
    if(worker)return;
    cert=null;
    dump.hidden=true;
    status.dataset.type='';
    try{
      rebuild();
      const list=every?pages:[page];
      let n=0,conditions=0,judgments=0;
      const w=workerFactory();
      worker=w;
      control.textContent='停止检查';all.disabled=true;info.setAttribute('aria-busy','true');
      function send(){
        status.textContent='ShirLean 正在检查并重放第 '+(every?n+1:j+1)+' 份原稿。';
        timer=setTimeout(()=>{if(w===worker)fail('此份核验超时，未作判定。可降低阶数。')},90000);
        w.postMessage({source:list[n].source});
      }
      w.onmessage=({data})=>{
        if(w!==worker)return;
        clearTimeout(timer);
        try{
          if(!data.ok)throw Error(data.issue?.message||'检查未通过。');
          if(!data.certificate||data.stats?.conditions!==(list[n].conditions??list[n].count*2))throw Error('条件数与逐行清点不符。');
          if(list[n]===page)cert=data.certificate;
          conditions+=data.stats.conditions;
          judgments+=data.judgments;
          if(++n<list.length){send();return}
          end();dump.hidden=false;
          status.dataset.type='ok';
          status.textContent=(every?'全部 '+n+' 份各自':'当前原稿')+'检查与重放通过。共 '+conditions+' 条条件，'+judgments+' 项判断。'+(every&&pages.length>1?' 保存证书只导出所选的这一份。':'');
        }catch(e){fail('未完成核验。'+e.message)}
      };
      w.onerror=e=>{if(w===worker)fail(e.message||'未能启动本地检查器。')};
      send();
    }catch(e){fail('未完成核验。'+e.message)}
  }
  stopOnLeave(end);
}

export function cycleKernelPane(ctx,grid) {
  const {v,st,side,work,go,refresh}=ctx;
  const {kicker,row,h,para,minor,select,button,nums,rule,note,table,panel,formula,detail}=v;
  if(grid&&st.proof?.type==='circles'){
    const p=st.proof;
    side.append(kicker('SM62.11 · SM63.6'),h('从两份代入写出代码'),
      para('给每支箭单独写一份换入规则。先拿原箭调用，再把另一份填写整行换进去。'),
      button('回到圈数矩阵',()=>go('circles')),rule(),
      minor('原稿取第一轴。检查器自行核对每个接点和两端。各圈的读数、最小同余及正表方程由书稿和独立程序核对。'));
    try{
      const doc=circleSource(p.record);
      const z=doc.separation;
      const which=doc.mode==='trial'?'第二次分配试验的两个乘数':doc.mode==='offset'?'平移表示中的两份正表':'同一张表上的两个乘数';
      work.append(panel(which,'先给每个点和每支箭命名',
        formula('箭的声明',doc.count+' 个新名',doc.count*2+' 条边界条件'),
        formula('定义内的接缝',doc.localConditions+' 条条件','合计 '+doc.conditions+' 条'),
        para(z?'另查第 '+z.line+' 行。分开 '+(z.kind==='products'?'两种先后的原项 ':'输入的原项 ')+z.left+' 与 '+z.right+'。':'两份代入和输入的原项都逐行相同。'),
        minor('分开带括号的两项以后，另作认同仍可能令它们相等。这里不会把原项分离当成取商后的分离。')));
      if(doc.mode==='trial')work.append(note('这里的最小分配商只有一个类','原项仍可分别形成。'));
      runPages(ctx,[doc],0,'Circle-'+doc.mode,()=>replayCircleSource(p.record,doc.source));
    }catch(e){work.append(note('这次没有生成原稿',e.message+' 请减少输入各格的次数。','cy-warn'))}
    return;
  }
  if(grid){
    const p=st.proof, back=p.type;
    side.append(kicker('SM53 · SM56'),h('把每次交换写成箭'),
      para('先在第一轴上写出具体结合和方格，再依次给出所需的高阶筒。'),
      select('所要的阶数',nums(1,4),p.axis,x=>{p.axis=+x;p.page=0;refresh()}),
      button(back==='grid'?'回到格表':'回到两条路',()=>go(back)),rule(),
      minor('只将本次使用的结合、方格和续筒箭列为条件。每支新箭先核对两面，再用新名字。'));
    const opts={axis:p.axis},doc=squareSource(p.r,opts);
    const j=p.page||0, leaf=doc.pages[j];
    if(doc.pages.length>1)side.append(select('查看原稿',nums(1,doc.pages.length),j+1,x=>{p.page=Number(x)-1;refresh()}));
    work.append(panel('原字与目标之间的实际复合','第 '+p.axis+' 阶',
      formula('方格交换',String(doc.squares),'另调括号 '+doc.associations+' 次'),
      formula('当前原稿',String(leaf.count)+' 个添名','每名两面'),
      para('起　'+[leaf.first].flat(Infinity).map(i=>'f'+p.r.labels[i]).join('  ')),
      para('止　'+[leaf.last].flat(Infinity).map(i=>'f'+p.r.labels[i]).join('  ')),
      minor('从两头分别给出筒。合式性与复合边界由检查器逐项判断。')));
    if(doc.pages.length>1)work.append(note('这里有 '+doc.pages.length+' 份相接的原稿','相邻两份按字母和括号衔接，各自重新声明所需的原名。逐份通过只核验分段的筒，尚未在同一份原稿中合成整筒。','cy-warn'));
    runPages(ctx,doc.pages,j,'Square-'+p.axis,()=>replaySquareSource(p.r,doc.pages.map(u=>u.source),opts));
    return;
  }
  const s=st.source;
  const set=k=>x=>{s[k]=Number(x);refresh()};
  side.append(kicker('SM53.11–14'),h('同一串的两种括号'),
    para('在圈上接一条非空有限路。每个位置的字母固定，只改括号。'),
    row(select('周长',nums(1,12),s.g,x=>{s.g=+x;s.start%=s.g;refresh()}),
      select('起点',nums(0,s.g-1),s.start,set('start')),
      select('步数',nums(1,16),s.m,set('m')),select('阶数',nums(1,6),s.k,set('k'))),
    select('比较方向',[['forward','左括号到右括号'],['reverse','右括号到左括号'],['equal','保持原来的括号']],s.direction,x=>{s.direction=x;refresh()}),
    row(button('三步二阶',()=>{Object.assign(s,{g:2,m:3,k:2,start:0,direction:'forward'});refresh()}),
      button('五步三阶',()=>{Object.assign(s,{g:3,m:5,k:3,start:1,direction:'forward'});refresh()})),
    rule(),minor('每一轴先核对沿途接缝。第一阶可按需要添局部结合箭。更高阶须用上一阶的筒把两面接好，再添顶箭。'),
    minor('展开过长时保留输入，并说明未判定的原因。'));
  const opts={start:s.start,left:s.direction==='reverse'?'right':'left',right:s.direction==='forward'?'right':'left'};
  const a=cycleSource(s.g,s.m,s.k,opts);
  function write(t){return typeof t==='number'?'f'+a.letters[t]:'('+write(t[0])+' '+write(t[1])+')'}
  const cls={vertex:'端点',letter:'字母',association:'局部结合',extension:'续筒'};
  work.append(panel('从 a'+s.start+' 走到 a'+a.end,'01　依行进次序写',
    formula('起',write(a.left)),formula('止',write(a.right)),
    para('共 '+a.rotations.length+' 次调括号。原稿中 compose(y, x) 表示先走 x 再走 y。'),
    detail('逐步查看改动',
      ...a.rotations.map((x,i)=>formula('第 '+(i+1)+' 步',write(x.after),'局部用 '+x.local)),
      ...(a.rotations.length?[]:[minor('两棵树已经相同，直接用提升。')]))),
    panel('先验两面，再取顶箭','02　逐层写筒',
      table(['阶','两端','筒位，从顶向下','原稿行'],a.levels.map(q=>[q.order,q.P+'、'+q.Q,q.slots.join(' '),q.line])),
      detail('核对 '+a.count+' 个有前提的名字',
        table(['新名','类别','源','靶','行'],a.plan.map(p=>[p.name,cls[p.role]||p.role,p.a,p.b,p.line]))),
      minor('原稿逐项检查这些声明下的复合与筒。改变许可，能作的比较也会改变。')));
  runPages(ctx,[a],0,'Cycle-'+s.g+'-'+s.m+'-'+s.k,()=>replayCycleSource(s.g,s.m,s.k,a.source,opts));
}
