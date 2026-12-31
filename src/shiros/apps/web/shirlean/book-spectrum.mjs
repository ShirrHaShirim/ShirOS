import {el,button} from './inspection.mjs';
import {gateRanges,gateSpectrum,periodicRead,provePeriodCost,verifyPeriodCost,
  proveControlledSpectrum,verifyControlledSpectrum} from './marked-spectrum.mjs';
import {proveSpectrum,verifySpectrum} from './spectrum-proof.mjs';
import {proveBranchSpectrum,verifyBranchSpectrum} from './branch-spectrum.mjs';

const seeds=[
  ['三步往复',[],[1,2,3]],['一直用第一轴',[],[1]],['跨周期相邻',[],[1,2,1]],
  ['前段结束后只用 1',[1,2,3],[1]],['两步往复',[],[1,2]]
];
const templates=[
  ['两路共用 b','(a 或 b) 且 (b 或 c)',[['input','a'],['input','b'],['input','c'],['or',0,1],['or',1,2],['and',3,4]]],
  ['三对互保','(a 或 b) 且 (b 或 c) 且 (a 或 c)',[['input','a'],['input','b'],['input','c'],['or',0,1],['or',1,2],['or',0,2],['and',3,4],['and',5,6]]],
  ['无穷延续','根 = a 或 (b 且 根)',[['input','a'],['input','b'],['and',1,3],['or',0,2]]],
  ['相互独立的两对','(a 或 b) 且 (c 或 d)',[['input','a'],['input','b'],['input','c'],['input','d'],['or',0,1],['or',2,3],['and',4,5]]]
];
const note=text=>el('p','bk-note',text);
const title=text=>el('h3','bk-heading',text);
const setText=xs=>'{'+xs.join(', ')+'}';
const listText=xs=>xs.map(setText).join('　')||'无';
function field(text,input){
  const x=el('label','bk-field',text);x.append(input);return x;
}
function input(s) {
  const v=s.trim();
  if(!v)return [];
  const ns=v.split(/[\s,，、]+/);
  if(ns.length>96||ns.some(n=>!/^[1-9]\d?$/.test(n)||Number(n)>64))
    throw Error('请用空格或逗号分开 1 至 64 的轴号，每段最多 96 项。');
  return ns.map(Number);
}
function evidence(host) {
  const more=el('details','bk-more'), src=el('textarea','bk-json'), data=el('textarea','bk-json'), actions=el('div','bk-actions');
  const report=note('');report.setAttribute('role','status');src.spellcheck=data.spellcheck=false;
  function verify(){
    const res=verifySpectrum(src.value,data.value);
    report.textContent=res.ok?'逐态复验通过。根取 A '+(res.summary.A?'可完整实现':'在第 '+res.summary.depths[res.summary.root][0]+' 层失败')+
      '，根取 B '+(res.summary.B?'可完整实现':'在第 '+res.summary.depths[res.summary.root][1]+' 层失败')+'，N 总可实现。'
      :'记录未通过。'+res.error;
  }
  function make(){
    const v=proveSpectrum(src.value);
    if(!v.ok){report.textContent=v.error;return}
    data.value=JSON.stringify(v.certificate);verify();
  }
  actions.append(button('计算所填谱',make,'btn'),button('重验证书',verify,'btn'),
    button('试改根的判断',()=>{
      try{
        const c=JSON.parse(data.value),q=c.spec.root;
        c.depths[q][0]=c.depths[q][0]===null?1:null;
        data.value=JSON.stringify(c);
      }catch{}
      verify();
    },'btn'));
  more.append(el('summary','','逐态证书与自填逆谱'),
    note('行号从 0 开始。每一侧按顶、第一源面、第一靶面、第二源面、第二靶面等列出后继行号。长 2k−1 对应第 k 轴。可只写 left 或 right。在这里编辑只改下方核对，不改上方例子。'),
    field('逆谱',src),field('深度与选择证书',data),actions,report);
  src.oninput=data.oninput=()=>{report.textContent='已修改，等待核对。'};
  host.append(more);
  return spec=>{src.value=spec?JSON.stringify(spec):'';data.value='';report.textContent='';if(spec)make()};
}
function cycle(root,view,write){
  const lead=el('input'),loop=el('input'),fields=el('div','bk-fields'), picks=el('div','bk-actions'), live=el('div','bk-output');
  lead.placeholder='可以留空';lead.maxLength=loop.maxLength=390;
  fields.append(field('只读一次的前段',lead),field('不断重复的周期段',loop));
  live.setAttribute('aria-live','polite');
  function show(){
    live.replaceChildren();
    try {
      const a=input(lead.value),b=input(loop.value),r=periodicRead(a,b);
      const path=el('div','sp-trace'), n=r.levels.length;
      for(const z of r.levels){
        const tile=button(String(z.axis),()=>{
          const row=z.index<a.length?a:b;
          const position=z.index<a.length?z.index:z.index-a.length;
          row[position]=z.axis===1?2:1;
          lead.value=a.join(', ');loop.value=b.join(', ');show();
        },'sp-step','第 '+(z.index+1)+' 位。切换第一轴和高轴');
        tile.dataset.loop=String(z.index>=a.length);
        tile.dataset.low=String(z.axis===1);
        if(r.failure&&(z.index===r.failure-2||z.index===(r.failure===n+1?a.length:r.failure-1)))tile.dataset.clash='true';
        path.append(tile);
      }
      path.append(el('span','sp-loop','↶ 第 '+(a.length+1)+' 位'));
      const report=r.failure?'第 '+(r.failure-1)+'、'+r.failure+' 位连用第一轴':'没有相邻的两个 1';
      live.append(title(report),path);
      const cycleCount=r.levels.slice(a.length).reduce((x,z)=>x*BigInt(z.slots),1n);
      const slots=r.levels.slice(a.length).map(x=>x.slots);
      const rule=cycleCount===1n?'':(slots.length<=6?slots.join(' × ')+' = ':'')+String(cycleCount);
      live.append(note((r.failure?'x* 的第 '+r.failure+' 层截断第一次失败。':'x* 可以一直按这条轴列求逆。')+'按 SM11.24，与它各重面相同的 z₂ 可把全部位置标为 N，容许全部轴列。'),
        el('div','sp-count','一个周期展开的后续位置　'+rule),
        note('每轮的两个收缩筒共给 2(2k−1) 个位置。即使两处填了同一支箭，也分别计位置。这个数只计算树形。'));
      write(r.spec);
    }catch(e){live.append(note(e.message));write(null)}
  }
  function use(a,b){lead.value=a.join(', ');loop.value=b.join(', ');show()}
  for(const [name,a,b] of seeds)picks.append(button(name,()=>use(a,b),'btn'));
  lead.oninput=loop.oninput=show;
  view.append(picks,fields,note('数字指定每轮沿第几轴求逆。点下方的轴号可以换成 1 或 2，周期末尾也要回接开头。'),live);
  use([],seeds[0][2]);
}
function gates(view,write){
  const pick=el('select','bk-filter'), label=el('div','bk-equation'), bar=el('div','bk-actions'), toggles=el('div','bk-actions'), out=el('div','bk-output');
  templates.forEach(([text],i)=>pick.append(new Option(text,String(i))));
  pick.setAttribute('aria-label','换轴例子');
  bar.append(pick,label);
  function init(){
    const [,caption,nodes]=templates[Number(pick.value)], root=nodes.length-1, r=gateRanges(nodes,root);
    toggles.replaceChildren();label.textContent=caption;
    const btns=new Map(), selected=new Set();
    function draw(){
      const point=r.cases.find(t=>t.high.length===selected.size&&t.high.every(x=>selected.has(x)));
      for(const [x,btn] of btns){
        btn.setAttribute('aria-pressed',String(selected.has(x)));
        btn.textContent=x+'　'+(selected.has(x)?'第 2 轴':'第 1 轴');
      }
      out.replaceChildren(title(setText(point.high)+(point.yes?' 可延续':' 在第 '+point.first+' 层失败')),
        el('div','sp-count','极小换轴组　'+listText(r.minimal)),
        el('div','sp-count','极小阻断组　'+listText(r.blocking)),
        note('极小按包含关系判定。将一个阻断组中的名字都固定在第一轴，其余名字即使全部换轴也无法实现。已用子集族运算和逐份逆谱核验对照 '+r.cases.length+' 种选择。'));
      write(gateSpectrum(nodes,root,selected));
    }
    for(const x of r.names){
      const b=button(x,()=>{if(selected.has(x))selected.delete(x);else selected.add(x);draw()},'btn');
      btns.set(x,b);toggles.append(b);
    }
    draw();
  }
  pick.onchange=init;view.append(bar,note('每个名字控制对应输入行的两侧。启用后，两侧的顶位置后继保持不变，各增加第一源面和第一靶面。'),toggles,out);init();
  controlEditor(view);
}
export function spectrumPage(host,openCopy,viewSample){
  const root=el('div','bk-page'),tabs=el('div','bk-actions'),body=el('div','sp-view');
  const tag=el('span','bk-tag'),intro=note(''),proof=el('div');
  root.append(tag,title('周期轴列与逐位置选轴'),tabs,intro,body,proof);
  const write=evidence(proof);
  const modes=[
    ['周期轴列','SM11.19　/　SM97.18','在 SM11 的标记模型中，x* 的根标为 A，z₂ 的根标为 N。周期轴列要求同一层所有位置使用同一个轴号。',()=>cycle(root,body,write)],
    ['极小换轴组','SM97.9–17','在 SM11 的标记模型中，以 x* 为根。指定名字后，逆谱中的各个位置可以使用不同的轴号。',()=>gates(body,write)],
    ['周期代价','SM97.19','以 SM11 的 x* 为根。初始周期各位都用第一轴，选中的位置改用第二轴。每轮重复同一改法，费用只计一个周期。',()=>costPage(body)],
    ['两支分叉','SM98.18–21','在 SM98.18 的分叉模型中，根胞 x 只允许第一轴，左、右顶位置分别从给定状态出发。每个地址分别读取要求。',()=>branchPage(body)]
  ];
  const mode=i=>{
    buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
    body.replaceChildren();
    proof.hidden=i>=2;
    tag.textContent=modes[i][1];
    intro.textContent=modes[i][2];
    modes[i][3]();
  };
  const buttons=modes.map(([name],i)=>button(name,()=>mode(i),'btn'));
  tabs.append(...buttons);
  const links=el('div','bk-actions');
  links.append(button('看三层提取原稿',()=>viewSample('Extract123'),'link'),button('对照取面三周期',()=>viewSample('OrbitReturn'),'link'));
  root.append(links);
  host.append(root);mode(0);
}

function proofEditor(label,description,run) {
  const box=el('details','bk-more'), data=el('textarea','bk-json');
  const actions=el('div','bk-actions'), report=note('');
  report.setAttribute('role','status');
  data.spellcheck=false;
  data.maxLength=1048576;
  data.oninput=()=>{report.textContent='证书已修改，等待复验。'};
  actions.append(button('复验'+label,run,'btn'));
  box.append(el('summary','','查看与复验'+label),note(description),field(label,data),actions,report);
  return {box,data,report};
}

function costPage(host) {
  const input=el('input'), picks=el('div','bk-actions'), result=el('div','bk-output');
  const proof=proofEditor('代价证书','两张表依次固定首位不改、改动。每行的两项是末位不改、改动的最低代价，null 表示不可能。最后检查周期接缝和整组改法。',()=>show(false));
  input.maxLength=11000;
  input.spellcheck=false;
  result.setAttribute('aria-live','polite');
  function show(make) {
    result.replaceChildren();
    proof.report.textContent='';
    if(make) proof.data.value='';
    try {
      const text=input.value.trim();
      if(!text || /(^|[,，、])\s*([,，、]|$)/u.test(text)) throw Error('每个周期位置都要填写代价。');
      const costs=text.split(/[\s,，、]+/u);
      if(make) {
        const p=provePeriodCost(costs);
        if(!p.ok) throw Error(p.error);
        proof.data.value=JSON.stringify(p.certificate);
      }
      const checked=verifyPeriodCost(costs,proof.data.value);
      if(!checked.ok) throw Error(checked.error);
      const {word,total,changed,leastCount}=checked.summary;
      const r=periodicRead([],word);
      if(!r.answers.A) throw Error('所给周期没有通过逐态复验。');
      const path=el('div','sp-plan');
      for (const [i,k] of word.entries()) {
        const item=el('span','sp-price');
        item.dataset.changed=String(k===2);
        item.append(el('span','','第 '+(i+1)+' 位'),el('strong','','轴 '+k),el('span','',costs[i]));
        path.append(item);
      }
      result.append(title('最低总代价　'+total),
        note('一种最优改法选中第 '+changed.join('、')+' 位，共 '+changed.length+' 处。只求改动次数最少时，需要改动 '+leastCount+' 处。'),
        path,note('底行是每个位置的改动代价。已核对每个前缀的最低代价、周期接缝及所得周期的逐态证书。'));
      proof.report.textContent='代价证书复验通过。';
    } catch(e) {
      result.append(note(e.message));
      if(!make) proof.report.textContent='复验未通过。'+e.message;
    }
  }
  for(const [name,example] of [['五位周期','5, 1, 4, 3, 2'],['单点周期','1'],
    ['负代价','-3, -2, -1'],['并列最优','0, 0, 0']]) {
    picks.append(button(name,()=>{input.value=example;show(true);}));
  }
  input.value='5, 1, 4, 3, 2';
  input.oninput=()=>show(true);
  host.append(picks,field('逐位改动代价',input),note('用空格或逗号分开。最多 256 位，每项为不超过 40 位的十进制整数，可以为负。'),result,proof.box);
  show(true);
}

function branchExamples() {
  const same=(left,right)=>({left,right,mode:'same'});
  const fork=(axis)=>{
    const a=[1,1,1], b=Array(2*axis-1).fill(2);
    const table=[[[null],[0],[null]],[[null],[null],[1]]].map(t=>t.slice(0,axis));
    return {root:0,start:[0,1],table,rows:[same([1],[2]),same(a,a),same(b,b)]};
  };
  return [
    ['左二右三','状态 0 只接受第二轴，状态 1 只接受第三轴。两支都能沿各自的轴一直延续。',fork(3)],
    ['两支都用第二轴','右支在状态 1 读到第二轴，所有选择都失败。',fork(2)],
    ['共用选择冲突','第 1 行的左侧只有选择 0 可行，右侧只有选择 1 可行。把第 1 行改为分选可消除冲突。',
      {root:0,start:[0,0],table:[[[0,null],[null,0]]],rows:[{left:[1]},same([2],[2,2,2]),{left:[2]}]}],
    ['第四位回到第三位','沿指定路径，源靶不同的深度集合依次为 {1}、{1,2,3}、{1,3,4}、{1,3}。第 4 行共用第一轴与第三轴的候选会失败。截到最大轴号 3 会丢掉第四位。',
      {root:0,start:[0,0],table:[[[0],[0],[0]]],rows:[
        {left:[1]},{left:[2,5,5,5,5]},{left:[3]},{right:[5,5,5,4,5]},same([5],[5,5,5,5,5]),{left:[5]}
      ]}]
  ];
}

function branchPage(host) {
  const picks=el('div','bk-actions'), annotation=note(''), modes=el('div','bk-actions');
  const result=el('div','bk-output'), src=el('textarea','bk-json'), actions=el('div','bk-actions');
  const proof=proofEditor('分叉证书','ranks 按行号和状态号列出从该处起首次失败的深度，null 表示能一直填写状态。rounds 分轮记录一元自动机新增的边。复验会检查每条边的依据和最终闭包。',()=>show(false));
  const explanation=el('details','bk-more');
  explanation.append(el('summary','','填写格式与计算范围'),
    note('root 是根行号。rows 中每行至少给出 left、right 之一。两侧都有时，mode 用 same 表示共用候选，用 sep 表示分选。后继按顶、第一源面、第一靶面、第二源面、第二靶面等排列，长 2k−1 表示第 k 轴。'),
    note('start 依次给出左、右初态。table 按状态、轴、选择排列，填下一状态号或 null。轴从 1 排到图中最大轴号，其他编号从 0 开始。每个轴的选择数相同。'),
    note('最多 24 行，轴号至多 8，状态和选择各至多 16。只核验给定有限图在 SM98.18 模型中的实现判据，不检查一般箭胞模型。超出计算上限会停止并提示。'));
  result.setAttribute('role','status');
  src.maxLength=1048576;
  src.spellcheck=false;
  function show(make) {
    modes.replaceChildren();result.replaceChildren();proof.report.textContent='';
    if(make) proof.data.value='';
    try {
      if(make) {
        const p=proveBranchSpectrum(src.value);
        if(!p.ok) throw Error(p.error);
        proof.data.value=JSON.stringify(p.certificate);
      }
      const checked=verifyBranchSpectrum(src.value,proof.data.value);
      if(!checked.ok) throw Error(checked.error);
      const s=checked.summary, data=JSON.parse(src.value);
      const axisLabel=(row)=>['left','right'].filter(name=>row[name]).map(name=>
        (name==='left'?'左':'右')+(row[name].length+1)/2).join('、');
      for(const [i,row] of data.rows.entries()) if(row.mode) {
        const shared=row.mode==='same';
        modes.append(button('第 '+i+' 行 · '+axisLabel(row)+' · 改为'+(shared?'分选':'共用'),()=>{
          row.mode=shared?'sep':'same';
          annotation.textContent='';
          src.value=JSON.stringify(data);
          show(true);
        }));
      }
      const checks=el('div','sp-checks');
      for(const [name,ok] of [['根轴',s.rootOK],['共用边界',s.maskOK],['状态填写',s.stateOK]]) {
        const item=el('span','sp-check',name+'　'+(ok===null?'未用':ok?'通过':'失败'));
        item.dataset.ok=String(ok);
        checks.append(item);
      }
      result.append(title(s.yes?'这份逆谱有完整实现':'这份逆谱没有完整实现'),checks);
      if(!s.rootOK) result.append(note('根行的每个指定侧都必须使用第一轴。'));
      for(const {side,row,state,depth} of s.denied)
        result.append(note('根的'+(side==='left'?'左':'右')+'顶位置进入第 '+row+' 行，初态为 '+state+'。从该处算起，第 '+depth+' 层首次无法完成状态填写。'));
      if(s.conflict) {
        const {row,side,slot,to,bit}=s.conflict;
        const where=slot ? '深度 '+Math.ceil(slot/2)+' 的'+(slot%2?'源面':'靶面') : '顶位置';
        result.append(note('从第 '+row+' 行'+(side==='left'?'左':'右')+'侧的'+where+'进入第 '+to+' 行时写入的第 '+bit+' 位为 1。沿后续位置追踪，这一位会使共用候选的反向边界冲突。'));
      }
      result.append(note('可达行数 '+s.reachable+'。一元自动机经 '+s.rounds+' 轮添加 '+s.added+' 条边，已复验逐状态深度和添边记录。'));
      proof.report.textContent='分叉证书复验通过。';
    } catch(e) {
      result.append(note('未完成判定。'+e.message));
      if(!make) proof.report.textContent='复验未通过。'+e.message;
    }
  }
  const examples=branchExamples();
  function select([,text,problem]) {
    annotation.textContent=text;
    src.value=JSON.stringify(problem);
    show(true);
  }
  for(const example of examples) picks.append(button(example[0],()=>select(example)));
  src.oninput=()=>{
    modes.replaceChildren();annotation.textContent='';
    result.replaceChildren(note('输入已修改。请重新计算，或用已有证书复验。'));
    proof.report.textContent='输入已修改，等待复验。';
  };
  actions.append(button('计算分叉逆谱',()=>show(true)),button('核对已有证书',()=>show(false)));
  host.append(picks,annotation,result,modes,field('分叉逆谱与状态表',src),actions,explanation,proof.box);
  select(examples[0]);
}

function controlEditor(host) {
  const box=el('details','bk-more'), src=el('textarea','bk-json');
  const actions=el('div','bk-actions'), result=el('div','bk-output');
  const proof=proofEditor('受控逆谱证书','按 names 中的名字依次对应从低到高的二进制位。proofs 从全不换到全换逐项记录失败深度、成功选择与失败侧。每份记录都对原表的相应取值复验。',()=>show(false));
  src.spellcheck=false;
  src.maxLength=1048576;
  result.setAttribute('role','status');
  function show(make) {
    result.replaceChildren();proof.report.textContent='';
    if(make) proof.data.value='';
    try {
      if(make) {
        const result=proveControlledSpectrum(src.value);
        if(!result.ok) throw Error(result.error);
        proof.data.value=JSON.stringify(result.certificate);
      }
      const checked=verifyControlledSpectrum(src.value,proof.data.value);
      if(!checked.ok) throw Error(checked.error);
      const {minimal,blocking,mark,root,cases}=checked.summary;
      result.append(title('第 '+root+' 行 · 根标为 '+mark),
        el('div','sp-count','极小换轴组　'+listText(minimal)),
        el('div','sp-count','极小阻断组　'+listText(blocking)),
        note('共复验 '+cases.length+' 种选择，其中 '+cases.filter(x=>x.yes).length+' 种可行。{} 表示空组，“无”表示没有这样的组。'));
      proof.report.textContent='受控逆谱证书复验通过。';
    } catch(e) {
      result.append(note('未完成判定。'+e.message));
      if(!make) proof.report.textContent='复验未通过。'+e.message;
    }
  }
  function sample(mark) {
    const left={name:'a',top:2,source:2,target:1};
    src.value=JSON.stringify({root:0,mark,names:['a','b'],rows:[
      {left,right:{...left,name:'b',top:1},mode:'same'},{right:[1]},{left:[2,2,2]}
    ]});
    show(true);
  }
  src.oninput=()=>{
    result.replaceChildren(note('受控表已修改，等待重新计算或复验。'));
    proof.report.textContent='输入已修改，等待复验。';
  };
  const marks=el('div','bk-actions');
  for(const mark of ['A','B','N']) marks.append(button('例表 · 根标为 '+mark,()=>sample(mark)));
  actions.append(button('计算受控逆谱',()=>show(true)),button('核对受控表证书',()=>show(false)));
  box.append(el('summary','','自填受控逆谱与逐份复验'),
    note('这里可为每一侧单独指定控制名。例表中，第 1 行在 A、B 下都失败，第 2 行均可延续。切换根标记可比较三种结果。'),
    marks,field('受控表',src),actions,result,
    note('root 和后继行号从 0 开始。mark 取 A、B 或 N。names 列出控制名。rows 的每行至少有 left、right 之一。双侧的 mode 用 same 表示共用候选，sep 表示分选。'),
    note('固定侧用数组依次给出顶、第一源面、第一靶面等全部后继。受控侧用 name 指定名字，top 是保留的顶位置，启用后增加 source 和 target 两个后继。最多 32 行、6 个名字，固定侧至多第 8 轴。此表与上方示例分开计算。'),proof.box);
  host.append(box);
  sample('A');
}
