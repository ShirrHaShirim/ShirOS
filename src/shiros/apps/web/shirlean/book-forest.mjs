import {el,button} from './inspection.mjs';
import {buildForestProof,verifyForestProof,proveForestRoutes,verifyForestRoutes,forestShirSource} from './forest-proof.mjs';
import {check,replay} from './index.mjs';

// All controls describe an actual graph or a route, not a cached count.
const presets=[
  ['三角形上的两条路','ABC',['AB','BC','AC'],[1,2],3],
  ['平行的两条边','AB',['AB','AB'],1,2],
  ['一个环与往返','A',['AA'],1,[1,-1]],
  ['三边树上的两种括号','ABCD',['AB','BC','CD'],[[1,2],3],[1,[2,3]]],
  ['两个分支','ABCD',['AB','CD','AB'],3,1]
];
const packed=x=>JSON.stringify(x);
const field=(label,ctrl)=>{
  const f=el('label','bk-field',label);
  f.append(ctrl);return f;
};
function routes(g,t){
  if(typeof t==='number')return t<0?'逆'+g.edges[-t-1].id:g.edges[t-1].id;
  if(t.length===1)return '停在 '+g.vertices[t[0]];
  return '('+routes(g,t[0])+' · '+routes(g,t[1])+')';
}
export function forestPage(host,openCopy){
  const root=el('div','bk-page'), bar=el('div','bk-actions'), pick=el('select','bk-filter');
  const L=el('input'),R=el('input'),graph=el('div','bk-graph'),result=el('div','bk-output');
  const data=el('textarea','bk-json'), notice=el('p','bk-note'), advanced=el('details','bk-more');
  const msg=el('p','bk-note');
  const read=button('重验这份记录',verify,'btn'), emit=button('在新稿中核对',send,'run');
  for(const [i,[name]] of presets.entries())pick.append(new Option(name,String(i)));
  pick.setAttribute('aria-label','路线例子');
  data.setAttribute('aria-label','路线与逐步比较证书');data.spellcheck=false;
  L.maxLength=R.maxLength=600;
  msg.setAttribute('role','status');
  function spec(){
    const [,v,edges]=presets[Number(pick.value)];
    return {vertices:[...v],edges:edges.map(([from,to],i)=>({id:'e'+(i+1),from,to}))};
  }
  function draw(){
    const g=spec(), [,v,,l,r]=presets[Number(pick.value)];
    graph.replaceChildren(el('span','bk-tag','顶点 '+[...v].join('、')));
    for(const e of g.edges)graph.append(el('code','bk-chip',e.id+'   '+e.from+' → '+e.to));
    L.value=packed(l);R.value=packed(r);
    build();
  }
  function invalidate(){
    result.replaceChildren();emit.disabled=true;
    msg.textContent='输入已改。可重新生成或用现有记录核对。';
  }
  function build(){
    try {
      const g=spec(), c=buildForestProof(g);
      const p=proveForestRoutes(g,c,JSON.parse(L.value),JSON.parse(R.value));
      data.value=packed([c,p]); verify();
    } catch(e){invalidate();msg.textContent='未能造出比较。'+e.message}
  }
  function verify(){
    try {
      if(data.value.length>500000)throw Error('请缩短记录。');
      const g=spec(), l=JSON.parse(L.value), r=JSON.parse(R.value);
      const pair=JSON.parse(data.value);
      if(!Array.isArray(pair)||pair.length!==2)throw Error('需要森林表和两条路的比较记录。');
      const [c,p]=pair, v=verifyForestProof(g,c);
      if(!v.ok)throw Error(v.error);
      const w=verifyForestRoutes(g,c,l,r,p);
      if(!w.ok)throw Error(w.error);
      const head=el('h3','bk-heading','共同代表　'+routes(g,w.representative));
      const path=el('div','bk-equation',routes(g,l)+'　与　'+routes(g,r));
      result.replaceChildren(head,path,
        el('p','bk-note','额外比较最少 '+v.rank+' 对 = '+v.edges+' 条边 − '+v.vertices+' 个顶点 + '+v.components+' 个分支。'),
        el('p','bk-note','这份森林表另用 '+v.structuralPairs+' 对结构比较，核对了 '+v.products+' 个乘积、'+v.leaves+' 枚叶。此处只对额外比较求最少。'));
      msg.textContent='两条路有相同的起讫，已逐步核对 '+w.calls+' 次调用。';
      emit.disabled=false; return [g,c,p];
    } catch(e) {
      invalidate();msg.textContent='记录没有通过。'+e.message;
    }
  }
  function send(){
    const checked=verify();if(!checked)return;
    try {
      const s=forestShirSource(...checked), r=check(s);
      if(!r.ok||!replay(s,r.certificate).ok)throw Error(r.issue?.message||'回放失败');
      openCopy(pick.selectedOptions[0].textContent,s);
    } catch(e){msg.textContent='比较可查，整份展开暂不能打开。'+e.message}
  }
  notice.textContent='边号从 1 开始，负号沿反向走。[p,q] 先走 p 后走 q，[0] 停在第一个顶点。只有起点与终点都相同才可比较。';
  const tools=el('div','bk-actions');tools.append(read,button('故意删去一项',()=>{
    try{const r=JSON.parse(data.value);r[0].products.pop();data.value=packed(r);verify()}catch{verify()}
  },'btn'));
  advanced.append(el('summary','','查看或改动比较记录'),data,tools);
  bar.append(pick,button('生成比较',build,'btn'),emit);
  const fields=el('div','bk-fields');fields.append(field('第一条路',L),field('第二条路',R));
  root.append(el('span','bk-tag','SM78　/　SM88'),el('h3','bk-heading','两条带括号的路如何比较'),
    el('p','bk-note','先在每个分支选一棵树。余下的边各要一对独立比较，才能把任意两条同端的路接到同一代表。'),
    bar,graph,fields,notice,result,msg,advanced,
    el('p','bk-note','改动路线后可重新生成。打开的新稿会把所用比较写成带边界的名字，再核路线和端点。最少数的下界见正文。'));
  pick.onchange=draw; L.oninput=R.oninput=data.oninput=invalidate;
  host.append(root);draw();
}
