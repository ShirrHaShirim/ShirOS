// The two pages use the same finite checkers as direct imports. No saved state,
// network, global keyboard bindings or editor changes on mount.
import {
  buildInverseTower, verifyInverseTower, inverseTowerExample, inverseTowerSource,
  INVERSE_TOWER_LIMITS
} from './inverse-tower.mjs';
import {verifyRouteModel, routeCounterexample} from './route-model.mjs';
import {check, replay} from './index.mjs';

const prefix = key => key ? 'sl-br-'+key : '';
function element(tag,key,...children) {
  const node = document.createElement(tag);
  if (key) node.className = prefix(key);
  node.append(...children);
  return node;
}
const block = (key,...items) => element('div',key,...items);
const row = (...items) => block('row',...items);
const text = value => element('p','note',value);
const strong = value => element('strong','strong',value);
const code = value => element('span','code',value);
const heading = value => element('h4','heading',value);
const clone = data => JSON.parse(JSON.stringify(data));
const words = value => value.trim() ? value.trim().split(/\s+/u) : [];
function button(caption,action,key='button') {
  const b = element('button',key,caption);
  b.type='button';
  b.addEventListener('click',action);
  return b;
}
function label(control,name) {
  control.setAttribute('aria-label',name);
  return control;
}
function field(title,control) {
  return element('label','field',element('span','label',title),control);
}
function input(title,key='input',multiline=false) {
  const node=label(element(multiline?'textarea':'input',key),title);
  node.spellcheck=false;
  node.autocomplete='off';
  node.setAttribute('autocapitalize','off');
  if(!multiline) node.type='text';
  return node;
}
function select(title,options) {
  const node=label(element('select','select'),title);
  for (const [value,name] of options) {
    const opt=element('option','',name);
    opt.value=String(value);
    node.append(opt);
  }
  return node;
}
function status() {
  const node=block('status');
  node.setAttribute('role','status');
  node.setAttribute('aria-live','polite');
  node.setAttribute('aria-atomic','true');
  return node;
}
function say(node,tone,title,note='') {
  node.dataset.tone=tone;
  node.replaceChildren(strong(title));
  if(note) node.append(element('span','detail',note));
}
function page(host,reference,title,intro) {
  const body=block('page');
  body.append(block('head',element('span','ref',reference),element('h3','title',title)),text(intro));
  host.replaceChildren(body);
  return body;
}

// A separate scratch copy. Parsed records must pass their own verifier. No text
// in this editor is ever used as program text or passed to openCopy.
function notebook(title,help,verify,damage) {
  const node=element('details','book',element('summary','summary',title));
  const editor=input(title+'的 JSON','json',true);
  const result=status();
  let saved=null;
  const restore=() => {
    if(!saved) return;
    editor.value=JSON.stringify(saved,null,2);
    say(result,'plain','已取上方记录','可以编辑副本，再单独复验。');
  };
  const test=()=>{
    try {
      const parsed=JSON.parse(editor.value);
      const outcome=verify(parsed);
      say(result,outcome.ok?'ok':'bad',outcome.ok?'记录通过复验':'记录未通过',outcome.ok?outcome.note:outcome.error);
    } catch {
      say(result,'bad','无法读取 JSON','请检查括号、双引号和逗号。');
    }
  };
  const bad=button('试一处错改',()=>{
    if(!saved) return;
    const sample=clone(saved);
    damage(sample);
    editor.value=JSON.stringify(sample,null,2);
    test();
  });
  const reset=button('重取原记录',restore);
  const run=button('复验这份记录',test,'primary');
  editor.addEventListener('input',()=>say(result,'plain','已改动，待复验'));
  node.addEventListener('toggle',()=>{if(node.open&&!editor.value&&saved) restore()});
  node.append(block('stack',text(help),editor,row(run,bad,reset),result));
  return {
    node,
    bind(data) {
      saved=data;
      reset.disabled=bad.disabled=!saved;
      editor.value='';
      if(node.open&&saved) restore();
      if(!saved) say(result,'plain','上方尚无可用的记录。');
    }
  };
}

let serial=0;
function svg(tag,attrs,content) {
  const n=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,val] of Object.entries(attrs)) n.setAttribute(key,String(val));
  if(content!==undefined) n.textContent=content;
  return n;
}
function diagram(width,height,desc) {
  const root=svg('svg',{class:prefix('drawing'),viewBox:'0 0 '+width+' '+height,role:'img','aria-label':desc});
  const defs=svg('defs',{});
  const key='sl-br-tip-'+(++serial)+'-';
  for(const tone of ['left','right','muted']) {
    const marker=svg('marker',{id:key+tone,viewBox:'0 0 9 9',refX:8.5,refY:4.5,
      markerWidth:7.5,markerHeight:7.5,markerUnits:'userSpaceOnUse',orient:'auto'});
    marker.append(svg('path',{d:'M0 0 L9 4.5 L0 9Z',class:prefix('tip'),'data-tone':tone}));
    defs.append(marker);
  }
  root.append(defs);
  const path=(d,tone,dashed=false)=>{
    root.append(svg('path',{d,class:prefix('wire'),'data-tone':tone,'data-dash':dashed,
      'marker-end':'url(#'+key+tone+')'}));
  };
  const labelAt=(x,y,value,key='svgtext',tone='plain')=>{
    root.append(svg('text',{x,y,class:prefix(key),'data-tone':tone},value));
  };
  const dot=(x,y,value,tone='plain')=>{
    root.append(svg('circle',{cx:x,cy:y,r:12.5,class:prefix('dot'),'data-tone':tone}));
    labelAt(x,y+4.7,value,'number',tone);
  };
  return {root,path,labelAt,dot};
}

const modeNames = {
  direct:'逐对直添',
  shared:'绕圈，辅助名免配逆',
  all:'全配逆，末轮绕圈',
  early:'全配逆，每轮绕圈'
};
const towerExamples=[
  ['两边共用 P',inverseTowerExample().edges],
  ['单独一对',[['P','Q']]],
  ['三点成环',[['P','Q'],['Q','R'],['R','P']]],
  ['三边共用 P',[['P','Q'],['P','R'],['P','S']]]
];
function edgeList(value) {
  const edges=value.split(/\r?\n/u).map(words).filter(xs=>xs.length);
  if(edges.length>INVERSE_TOWER_LIMITS.edges) throw Error('最多可列 '+INVERSE_TOWER_LIMITS.edges+' 对。');
  for(const [i,edge] of edges.entries())
    if(edge.length!==2) throw Error('第 '+(i+1)+' 对请只填两个端点名，用空格分开。');
  return {vertices:[...new Set(edges.flat())],edges};
}
function pointName(spec,base) {
  return base.startsWith('p') ? spec.vertices[Number(base.slice(1))-1] : base;
}
function towerDiagram(group,names,chosen,policy) {
  const l=group.returns.length;
  // For larger degrees, lists of actual directed steps are more legible than
  // crowded circles. The same verification and point selection still apply.
  if(l>5) return text('此点有 '+l+' 种往返。下方按实际行进次序列出每步与两端。');
  const width=360, height=l<=2?184:242;
  const d=diagram(width,height,'提升与 '+l+' 种往返之间的有向名。实线为去程，虚线为回程。');
  const nodes=[group.lift,...group.returns.map(t=>t.loop)];
  const coords=new Map();
  nodes.forEach((id,j)=>{
    let xy;
    if(l===1) xy=[j===0?274:86,92];
    else if(l===2) xy=[[180,34],[60,145],[300,145]][j];
    else {
      const angle=-Math.PI/2-2*Math.PI*j/nodes.length;
      xy=[180+134*Math.cos(angle),121+94*Math.sin(angle)];
    }
    coords.set(id,xy);
  });
  const tag=[];
  const kind = name => chosen.forward.includes(name.id)?'left':chosen.backward.includes(name.id)?'right':'muted';
  const ordered=[...names].sort((a,b)=>Number(kind(a)!=='muted')-Number(kind(b)!=='muted'));
  for (const name of ordered) {
    const tone=kind(name);
    const [x,y]=coords.get(name.from), [u,v]=coords.get(name.to);
    const len=Math.hypot(u-x,v-y), dx=(u-x)/len,dy=(v-y)/len;
    const curve=(policy==='direct'||l===1)?(l>2?23:38):0;
    const cx=(x+u)/2-dy*curve,cy=(y+v)/2+dx*curve;
    const distance=Math.hypot(cx-x,cy-y);
    const segment=(sx,sy,dist)=>[sx+(cx-sx)*dist/distance,sy+(cy-sy)*dist/distance].join(' ');
    d.path('M'+segment(x,y,23)+' Q'+cx+' '+cy+' '+segment(u,v,25),tone,tone==='right');
    const offset=curve?(curve/2+(l>2?2:6)):0;
    if(l<=2 || (tone!=='muted' && l<=4))
      tag.push([(x+u)/2-dy*offset,(y+v)/2+dx*offset+4,name.id,'edgetext',tone]);
  }
  for(const line of tag) d.labelAt(...line);
  for(const [i,name] of nodes.entries()) {
    const [x,y]=coords.get(name), selected=chosen.from===name||chosen.to===name;
    d.root.append(svg('rect',{x:x-22,y:y-15,width:44,height:30,rx:12,class:prefix('vertex'),'data-on':selected}));
    d.labelAt(x,y+5,i?'K'+i:'I','vertextext');
  }
  return d.root;
}

function inspectTower(spec,summary,record,initialRound) {
  const stage=block('stack');
  const choose=select('检查的轮次',summary.rounds.map(r=>[r.round,'第 '+r.round+' 轮 · '+r.names+' 名']));
  const point=select('检查的端点',[]), pair=select('去回的两端',[]);
  const drawing=block('canvas'), guide=block('stack'), line=block('subline');
  const caption=block('key');
  const controls=block('filters',field('轮次',choose),field('端点',point),field('去回的两端',pair));
  let group, local, choices, current;
  const shortName=id=>id===group.lift?'I':'K'+(1+group.returns.findIndex(r=>r.loop===id));
  function walk(steps,tone,title) {
    const bits=block('trace');
    bits.dataset.tone=tone;
    bits.append(element('span','label',title));
    for (const id of steps) {
      const edge=local.find(e=>e.id===id);
      bits.append(code(shortName(edge.from)+' —'+id+'→ '+shortName(edge.to)));
    }
    return bits;
  }
  function jump(number,target) {
    const batch=record.rounds[number-1];
    const gi=batch.groups.findIndex(g=>g.returns.some(v=>v.loop===target.from));
    choose.value=String(number);
    renderRound(gi,target);
    pair.focus({preventScroll:true});
    if(controls.getBoundingClientRect().top<0) controls.scrollIntoView({block:'nearest'});
  }
  function renderPair() {
    const selected=choices[Number(pair.value)];
    drawing.replaceChildren(towerDiagram(group,local,selected,current.policy));
    const i=group.returns.findIndex(item=>item.loop===selected.from);
    const r=current.round;
    const k=current.pairs.indexOf(selected)+1;
    const clause=(item,j)=>{
      const number=Number(item.first.split('_')[1]);
      const title=row(code('K'+(j+1)+' = C₁('+item.second+', '+item.first+')'));
      if(r>1) title.append(button('看上轮第 '+number+' 对',()=>{
        jump(r-1,record.rounds[r-2].pairs[number-1]);
      },'follow'));
      return block('entry',title,text('先走 '+item.first+' 到 '+pointName(spec,item.seam)+'，经 '+item.second+' 回来。'));
    };
    const start=clause(group.returns[i],i);
    const end=selected.kind==='contraction'?
      block('entry',code('I = I('+pointName(spec,group.base)+')'),text('这是当前端点的提升。')):
      clause(group.returns[i+1],i+1);
    guide.replaceChildren(start,end,
      walk(selected.forward,'left','去程'),walk(selected.backward,'right','回程'));
    const refs=['f'+r+'_'+k,'g'+r+'_'+k];
    if(r<summary.depth) {
      const next=record.rounds[r], controls=row();
      for(const [index,id] of [selected.from,selected.to].entries()) {
        const point=next.groups.find(g=>g.base===id);
        const loop=point.returns.find(item=>item.first===refs[index]).loop;
        const target=next.pairs.find(p=>p.from===loop&&p.kind==='contraction');
        controls.append(button('续查 '+shortName(id)+' 端',()=>jump(r+1,target),'follow'));
      }
      guide.append(text('本轮第 '+k+' 对。下轮以 '+refs.join('、')+' 记这两程。'),controls);
    } else guide.append(text('本轮第 '+k+' 对已列入待续表。两端的下一次收缩都在本次范围之外。'));
    caption.textContent='本点 '+group.returns.length+' 种往返，添 '+local.length+' 个有向名。'+
      (group.returns.length<=5?'图中实线为去程，虚线为回程。':'');
  }
  function renderPoint(target) {
    group=current.groups[Number(point.value)];
    const ids=new Set([group.lift,...group.returns.map(item=>item.loop)]);
    local=current.names.filter(edge=>ids.has(edge.from));
    choices=current.pairs.filter(p=>ids.has(p.from));
    pair.replaceChildren();
    for (const [i,p] of choices.entries()) {
      const opt=element('option','',(p.kind==='contraction'?'收缩 ':'辅助 ')+shortName(p.from)+' ⇄ '+shortName(p.to));
      opt.value=String(i);
      pair.append(opt);
      if(p===target) opt.selected=true;
    }
    renderPair();
  }
  function renderRound(gi=0,target) {
    const r=Number(choose.value)-1;
    current=record.rounds[r];
    const info=summary.rounds[r];
    const count=info.policy==='direct'?
      '每种往返添去回两名，'+info.contractions+' × 2 = '+info.names+' 名。':
      '各点将提升与往返绕成一圈，'+info.vertices+' + '+info.contractions+' = '+info.names+' 名。';
    line.textContent='本轮 '+info.vertices+' 点、'+info.edges+' 对，两端共 '+info.contractions+' 种往返。'+count+
      (info.auxiliary?'另有 '+info.auxiliary+' 对辅助箭待续。':'')+'累计 '+info.cumulative+' 名。';
    point.replaceChildren();
    for(const [i,g] of current.groups.entries()) {
      const opt=element('option','',pointName(spec,g.base)+' · '+g.returns.length+' 种往返');
      opt.value=String(i);
      point.append(opt);
      if(i===gi) opt.selected=true;
    }
    renderPoint(target);
  }
  choose.addEventListener('change',()=>renderRound());
  point.addEventListener('change',()=>renderPoint());
  pair.addEventListener('change',renderPair);
  stage.append(heading('沿一处收缩走去，再走回'),controls,line,
    block('walkgrid',block('stack',drawing,caption),guide));
  if(initialRound) choose.value=initialRound;
  renderRound();
  return stage;
}

export function towerPage(host,openCopy) {
  const root=page(host,'SM89.23–24 · SM89.25 补记','几个往返可以共用一支箭？',
    '每对端点已有去回箭，指定互为候选。每轮把各处往返接到相应的提升，再给一条回程。表中只数后来添的有向名。“全配逆”要求中途借用的辅助名也要续办。');
  const preset=select('比较图',towerExamples.map(([n],j)=>[j,n]).concat([['own','自填端点']]));
  const depth=select('收缩轮数',Array.from({length:INVERSE_TOWER_LIMITS.depth},(_,i)=>[i+1,(i+1)+' 轮']));
  depth.value='2';
  const raw=input('每行一对端点','edges',true);
  raw.rows=2;
  raw.value=towerExamples[0][1].map(edge=>edge.join(' ')).join('\n');
  const controls=block('topgrid',field('比较图',preset),field('核到第几轮',depth),field('每行一对，空格分隔',raw));
  const notice=status(), methods=block('methods'), output=block('stack');
  let mode=inverseTowerExample().mode, cache=new Map();
  let original=null;
  const book=notebook('改动逆树记录再复验',
    '按上方另存的原图、做法和轮数复验。可试着只改一处回程候选，查看哪一轮的接缝或次序先出错。',
    cert=>{
      if(!original) return {ok:false,error:'请先在上方取得有效原图。'};
      const r=verifyInverseTower(original,cert);
      return r.ok?{ok:true,note:'已按原图复算 '+r.summary.total+' 名。末轮仍有 '+r.summary.frontier+' 对待续。'}:r;
    },
    cert=>{
      const items=cert.rounds[0].groups[0].returns;
      items[0].second=items[1]?.second??items[0].first;
    });
  const scope=element('p','scope','只取无自环、无重边的有限简单图，端点是同层的不同新树，待计各层起初没有名字。'+
    '顶点按各行中首次出现的次序编号，两端沿用同一对候选。这里只核到选定的末轮。完整逆树的延伸与最小性见 SM89。');
  root.append(controls,methods,notice,output,book.node,scope);

  function render(keepRound=false) {
    const previous=keepRound?output.querySelector('select')?.value:null;
    original=null;
    for(const [id,{button:b}] of cache) b.setAttribute('aria-pressed',String(mode===id));
    output.replaceChildren();
    book.node.hidden=true;
    book.bind(null);
    const {result,spec}=cache.get(mode);
    if(!result.ok) {
      say(notice,'bad','这份输入未能核验',result.error);
      return;
    }
    const record=result.certificate;
    const audit=verifyInverseTower(spec,record);
    if(!audit.ok) {say(notice,'bad','本次记录未通过复验',audit.error);return}
    original=spec;
    const s=audit.summary;
    const early=cache.get('early').result;
    const delta=early.ok?early.summary.total-s.counts.all:null;
    let extra='';
    if(mode==='shared') extra='往返间的辅助名只用于接路，不另要求自身有逆。';
    else if(mode==='direct') extra='每种往返与提升直接相接，去、回各一名。';
    else if(delta===null) extra='每一枚新增的辅助名也要给候选和后续。';
    else if(!delta) extra='按这一轮数和原图，两种全配逆的做法合计相同。';
    else extra=mode==='all'?'辅助名也配逆，合计比每轮绕圈少 '+delta+' 名。':
      '首轮立即绕圈，合计比只在末轮绕圈多 '+delta+' 名。';
    say(notice,'ok','复验通过，共 '+s.total+' 名，末轮 '+s.frontier+' 对待续。',extra);
    const source=inverseTowerSource(spec,record);
    const action=block('tools');
    const actionNote=text('');
    if(source.ok&&typeof openCopy==='function') {
      const copy=button('核验并打开原稿',()=>{
        if(original!==spec||!root.contains(copy)) return;
        copy.disabled=true;
        try {
          const checked=check(source.source);
          const verified=checked.ok&&replay(source.source,clone(checked.certificate));
          if(!checked.ok||!verified.ok) {
            actionNote.textContent='原稿未通过内核复验。'+(checked.issue||verified.issue)?.message;
            return;
          }
          actionNote.textContent='原稿已经通过内核检查与证书回放。';
          openCopy('SM89 · '+s.depth+' 轮 · '+modeNames[mode],source.source);
        } catch {
          actionNote.textContent='未能打开核验原稿，请保留下方记录。';
        } finally {copy.disabled=false}
      },'primary');
      actionNote.textContent='按顶点次序写作 p1、p2 等。打开前再由 ShirLean 检查和回放。';
      action.append(copy,actionNote);
    } else if(!source.ok) action.append(text(source.error));
    output.append(inspectTower(spec,s,record,previous),action);
    book.node.hidden=false;
    book.bind(record);
  }
  function run() {
    raw.rows=Math.min(6,Math.max(2,raw.value.split('\n').length));
    let graph;
    cache=new Map();
    methods.replaceChildren();
    try {
      graph=edgeList(raw.value);
    } catch(err) {
      original=null;
      book.bind(null);book.node.hidden=true;
      output.replaceChildren();
      say(notice,'bad','请检查端点',err.message);
      return;
    }
    methods.append(block('columns',element('span','','选择做法'),element('span','','各轮名数'),element('span','','合计')));
    for(const [id,name] of Object.entries(modeNames)) {
      const spec={...graph,depth:Number(depth.value),mode:id};
      const result=buildInverseTower(spec);
      const b=button('',()=>{mode=id;render(true)},'method');
      const series=result.ok?result.summary.rounds.map(r=>r.names).join(' + '):'未计算';
      b.append(element('span','methodname',name),code(series),strong(result.ok?String(result.summary.total):'—'));
      methods.append(b);
      cache.set(id,{spec,result,button:b});
    }
    render();
  }
  preset.addEventListener('change',()=>{
    const picked=towerExamples[preset.value];
    if(!picked){raw.focus();return}
    raw.value=picked[1].map(edge=>edge.join(' ')).join('\n');
    run();
  });
  depth.addEventListener('change',run);
  raw.addEventListener('input',()=>{preset.value='own';run()});
  run();
}

function triangle() {
  const path=(...steps)=>({start:'甲',steps});
  return {
    degree:3,vertices:['甲','乙','丙'],
    edges:[
      {id:'e',from:'甲',to:'乙',image:[1,2,0]},
      {id:'f',from:'丙',to:'乙',image:[1,0,2]},
      {id:'g',from:'甲',to:'丙',image:[2,1,0]}
    ],
    relations:[
      {left:path('e','-f','f'),right:path('e')},
      {left:path('g','f','-e','g','f','-e','g','f','-e'),right:path()}
    ],
    left:path('e','-f'),right:path('g')
  };
}
function routeSpec(key) {
  if(key==='triangle') return triangle();
  const spec=routeCounterexample();
  if(key==='order') {
    spec.left.steps=['x','y'];
    spec.right.steps=['y','x'];
  }
  if(key==='equal') spec.left.steps=['x','x'];
  return spec;
}
function permutationChart(left,right,p) {
  const n=left.length;
  const d=diagram(360,47+38*n,'位置 '+p+' 经左路到 '+left[p]+'，经右路到 '+right[p]+'。');
  const y=i=>44+38*i;
  d.labelAt(40,15,'左路像','svglabel');
  d.labelAt(180,15,'起始位置','svglabel');
  d.labelAt(320,15,'右路像','svglabel');
  for(let i=0;i<n;i++) {
    if(i===p) continue;
    d.path('M166 '+y(i)+' C115 '+y(i)+' 108 '+y(left[i])+' 55 '+y(left[i]),'muted');
    d.path('M194 '+y(i)+' C245 '+y(i)+' 252 '+y(right[i])+' 305 '+y(right[i]),'muted');
  }
  d.path('M166 '+y(p)+' C115 '+y(p)+' 108 '+y(left[p])+' 55 '+y(left[p]),'left');
  d.path('M194 '+y(p)+' C245 '+y(p)+' 252 '+y(right[p])+' 305 '+y(right[p]),'right',true);
  for(let i=0;i<n;i++) {
    d.dot(40,y(i),i,i===left[p]?'left':'plain');
    d.dot(180,y(i),i,i===p?'chosen':'plain');
    d.dot(320,y(i),i,i===right[p]?'right':'plain');
  }
  return d.root;
}

// Only draw a trace after the verifier has validated the data. In particular
// -x is interpreted as the inverse permutation, not a reversal of the word.
function travel(spec,path,start) {
  const next=[start];
  for(const name of path.steps) {
    const minus=name[0]==='-';
    const edge=spec.edges.find(e=>e.id===(minus?name.slice(1):name));
    const p=next.at(-1);
    next.push(minus?edge.image.indexOf(p):edge.image[p]);
  }
  return next;
}
const pathName = p=>p.steps.length?p.steps.join(' '):'空路';
function traces(spec,images) {
  const view=block('stack'), pick=block('chips'), chart=block('canvas'), reading=block('stack');
  const points=[];
  let point=images.witness?.point??0;
  function describe(one,side,tone) {
    const values=travel(spec,one,point);
    const line=block('trace',element('span','label',side));
    line.dataset.tone=tone;
    if(!one.steps.length) line.append(code(point+' —空路→ '+point));
    for(let j=0;j<one.steps.length;j++) {
      if(j===8&&one.steps.length>12) {
        line.append(element('span','label','中间 '+(one.steps.length-10)+' 步已核，略去显示'));
        j=one.steps.length-2;
      }
      line.append(code(values[j]+' —'+one.steps[j]+'→ '+values[j+1]));
    }
    return line;
  }
  function draw() {
    points.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===point)));
    const x=images.leftImage[point], y=images.rightImage[point];
    chart.replaceChildren(permutationChart(images.leftImage,images.rightImage,point));
    reading.replaceChildren(describe(spec.left,'左路','left'),describe(spec.right,'右路','right'),
      text(x!==y?'位置 '+point+' 足以区分这两路。':images.witness?
        '这里同值，位置 '+images.witness.point+' 仍能区分这两路。':'每个位置的像都相同。'));
  }
  pick.append(element('span','label','从哪里出发'));
  for(let i=0;i<spec.degree;i++) {
    const b=button(String(i),()=>{point=i;draw()},'chip');
    label(b,'从位置 '+i+' 出发');
    pick.append(b);points.push(b);
  }
  view.append(heading('沿两条路查看同一个位置'),pick,chart,reading);
  draw();
  return view;
}

export function routePage(host,openCopy) {
  // There is no .shir exporter for permutation certificates.
  const root=page(host,'SM78.13 · SM78.19','一份置换能把两条路分开吗？',
    '每支边在一列位置上作置换，反步取逆置换。先检查所有给定关系，再找一个经两路到达不同位置的起点。');
  const sample=select('选取路径例子',[
    ['rings','两环 · x 与空路'],['order','两环 · x y 与 y x'],
    ['equal','同值 · x x 与空路'],['triangle','三点图 · 经过反步']
  ]);
  const a=input('左路步列'),b=input('右路步列');
  for(const x of [a,b]) x.placeholder='留空就是空路';
  const verb=block('routeform',field('选择例子',sample),field('左路',a),field('右路',b));
  const help=text(''), notice=status(), graph=block('stack'), values=block('stack'), laws=block('stack');
  const book=notebook('用另一份图和置换独立复验',
    '副本中可改顶点、边、置换、关系及两路。每条路径都写起点 start 和依次行进的 steps。副本只在所有关系成立且目标分离时通过复验。改动不会替换上方例子。',
    data=>{
      const v=verifyRouteModel(data);
      return v.ok?{ok:true,note:v.relations+' 条给定关系全部满足。位置 '+v.witness.point+
        ' 的两路像为 '+v.witness.left+' 和 '+v.witness.right+'。'}:v;
    },
    spec=>{spec.edges[0].image[1]=spec.edges[0].image[0]});
  let example, edits=[], labels=[];
  const start=button('恢复这份例子',()=>loadExample());
  const broken=button('故意改错置换',()=>{
    edits[0].value=example.degree===5?'0 3 1 2 4':'0 0 2';
    update();
  });
  const panel=block('stack',heading('每条边把各位置送到哪里'),values,row(start,broken),laws);
  const stage=block('stage',graph,panel);
  const scope=element('p','scope',
    '用 SM78.13 的逐格乘法解释置换。复合按行进次序算，反步撤销原步，空路保持每个位置。'+
    '若全部给定关系都成立，两个不同的置换就排除了两路之间的比较。同值只能说明这份赋值未将它们分开。');
  root.append(verb,help,notice,stage,book.node,scope);
  function resetLabels() {
    for(const tag of labels) {
      tag.textContent='待核对';
      tag.dataset.tone='plain';
    }
  }
  function update() {
    const spec=clone(example);
    graph.replaceChildren(heading('暂不画两路的像'),text('每条边的像必须恰好列出所有位置一次。两路要能逐步接合，且起讫相同。给定比较的两路还须在每个位置得到相同的像。'));
    stage.dataset.valid='false';
    for(const control of [...edits,a,b]) control.removeAttribute('aria-invalid');
    resetLabels();
    spec.left.steps=words(a.value);
    spec.right.steps=words(b.value);
    for (const [index,edit] of edits.entries()) {
      const entries=words(edit.value);
      if(!entries.every(t=>/^[0-9]+$/u.test(t)&&Number.isSafeInteger(Number(t)))) {
        say(notice,'bad','置换表中有不正确的值','边 '+spec.edges[index].id+' 的像请用空格分开的非负整数。');
        edit.setAttribute('aria-invalid','true');
        book.bind(null);
        return;
      }
      spec.edges[index].image=entries.map(Number);
    }
    book.bind(spec);
    const result=verifyRouteModel(spec);
    // This is the only negative outcome reached AFTER all relations and both
    // target paths were verified. The equal-image view displays no proof of equality.
    const same=!result.ok&&result.error==='目标两路的置换相同，这份赋值未能分离。';
    if(!result.ok&&!same) {
      say(notice,'bad','这份数据未通过核验',result.error);
      const edge=result.error.match(/^第 (\d+) 条边/u);
      if(edge) edits[Number(edge[1])-1]?.setAttribute('aria-invalid','true');
      const rel=result.error.match(/^第 (\d+) 条关系/u);
      if(rel&&labels[Number(rel[1])-1]) {
        const j=Number(rel[1])-1;
        for(let t=0;t<j;t++) {
          labels[t].textContent='成立';
          labels[t].dataset.tone='ok';
        }
        const pos=result.error.match(/在位置 (\d+) 不同/u);
        if(pos) {
          const relation=spec.relations[j], p=Number(pos[1]);
          const trace=way=>code(pathName(way)+' 把 '+p+' 送到 '+travel(spec,way,p).at(-1));
          graph.replaceChildren(heading('第 '+(j+1)+' 条关系为何不成立'),trace(relation.left),
            trace(relation.right),text('这两路已经给定比较，像应当相同。修正置换后再查目标。'));
        }
        labels[Number(rel[1])-1].textContent='不符';
        labels[Number(rel[1])-1].dataset.tone='bad';
      }
      if(result.error.includes('目标')) {
        for(const tag of labels) {tag.textContent='成立';tag.dataset.tone='ok'}
        graph.replaceChildren(heading('请先核对目标的起讫'),text('两路都须从 '+example.left.start+' 出发。沿正步从源到靶，沿反步从靶回到源。留空则停在起点。'));
      }
      if(result.error.includes('目标左路')) a.setAttribute('aria-invalid','true');
      if(result.error.includes('目标右路')) b.setAttribute('aria-invalid','true');
      return;
    }
    for(const tag of labels) {tag.textContent='成立';tag.dataset.tone='ok'}
    const images=same?{
      leftImage:Array.from({length:spec.degree},(_,i)=>travel(spec,spec.left,i).at(-1)),
      rightImage:Array.from({length:spec.degree},(_,i)=>travel(spec,spec.right,i).at(-1))
    }:result;
    if(same) {
      say(notice,'plain','两路在所有位置同值','已有关系都成立。这份置换没有分开目标，不能据此断言两路之间有比较。');
    } else {
      const w=result.witness;
      say(notice,'ok','位置 '+w.point+' 给出分离，左路到 '+w.left+'，右路到 '+w.right+'。',
        '已核过 '+result.degree+' 个位置和 '+result.relations+' 条关系。两路同从 '+result.start+' 到 '+result.end+'，在这些条件下没有比较。');
    }
    graph.replaceChildren(traces(spec,images));
    graph.hidden=false;
    stage.dataset.valid='true';
  }
  function loadExample() {
    example=routeSpec(sample.value);
    a.value=example.left.steps.join(' ');
    b.value=example.right.steps.join(' ');
    help.textContent='两路同从 '+example.left.start+' 出发。按行进次序用空格分步，负号表示反步，留空表示空路。';
    edits=[];labels=[];
    values.replaceChildren(text('按位置 '+Array.from({length:example.degree},(_,i)=>i).join('、')+' 的顺序填写像。'));
    for(const edge of example.edges) {
      const edit=input('边 '+edge.id+' 的置换');
      edit.value=edge.image.join(' ');
      edit.addEventListener('input',update);
      edits.push(edit);
      const f=element('label','perm',code(edge.id+'  '+edge.from+' → '+edge.to),edit);
      values.append(f);
    }
    laws.replaceChildren(heading('给定关系'),text('每行两路已给双向比较，像须相同。点一行可将它改作目标。'));
    for(const rel of example.relations) {
      const marker=element('span','lawmark','');
      labels.push(marker);
      const buttonRow=button('',()=>{
        a.value=rel.left.steps.join(' ');
        b.value=rel.right.steps.join(' ');
        update();
      },'law');
      buttonRow.append(code(pathName(rel.left)+' ⇄ '+pathName(rel.right)),marker);
      laws.append(buttonRow);
    }
    update();
  }
  sample.addEventListener('change',loadExample);
  a.addEventListener('input',update);
  b.addEventListener('input',update);
  loadExample();
}
