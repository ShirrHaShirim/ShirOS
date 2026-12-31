// SM74. Slots and the position of every gap are kept even if several terms
// happen to be identical. A move rotates a nonempty antichain of nodes.
import {parseDomains} from './domain-code.mjs';
import {domainWitness} from './axis-domains.mjs';
import {verifyPasting,pastingSource} from './axis-pasting.mjs';
const text=JSON.stringify;
const same=(x,y)=>text(x)===text(y);
function must(ok,message,code='proof'){if(!ok)throw Object.assign(new Error(message),{code})}
function shapes(axes,i=0,j=axes.length){
  if(i===j)return [i];
  const out=[];
  for(let k=i;k<j;k++){
    const a=shapes(axes,i,k),b=shapes(axes,k+1,j);
    for(const p of a)for(const q of b)out.push([axes[k],p,q]);
  }
  return out;
}
function lean(x){
  if(typeof x==='number')return x;
  const [j,a,b]=x,L=lean(a),R=lean(b);
  const parts=t=>Array.isArray(t)&&t[0]===j?t.slice(1):[t];
  return [j,...parts(L),...parts(R)];
}
function choices(x,path=''){
  if(typeof x==='number')return [[x,[]]];
  const out=[],[k,a,b]=x;
  for(const [u,r] of choices(a,path+'l'))for(const [v,s] of choices(b,path+'r'))
    out.push([[k,u,v],r.concat(s)]);
  if(a[0]===k)out.push([[k,a[1],[k,a[2],b]],[[path,'assoc',k]]]);
  if(b[0]===k)out.push([[k,[k,a,b[1]],b[2]],[[path,'back',k]]]);
  return out;
}
function groups(nodes,edges,upto){
  const components=[],todo=new Set(nodes);
  for(const p of nodes)if(todo.delete(p)){
    const c=[p];components.push(c);
    for(let i=0;i<c.length;i++)for(const e of edges[c[i]])
      if(e.width<=upto&&todo.delete(e.to))c.push(e.to);
    c.sort((a,b)=>a-b);
  }
  return components;
}
function boundedRoutes(net,start,limit){
  // First bound the maximum simultaneous width. Among the remaining
  // routes minimize total changed places, then the number of rounds.
  const {edges,vertices}=net,queue=new Set(vertices);
  const cost=new Map([[start,{places:0,rounds:0}]]);
  while(queue.size){
    let i=-1,w;
    for(const j of queue){
      const a=cost.get(j);if(!a)continue;
      if(!w||a.places<w.places||(a.places===w.places&&a.rounds<w.rounds)){i=j;w=a}
    }
    if(i<0)break;
    queue.delete(i);
    for(const e of edges[i]){
      if(e.width>limit||!queue.has(e.to))continue;
      const places=w.places+e.width,rounds=w.rounds+1,last=cost.get(e.to);
      if(!last||places<last.places||(places===last.places&&rounds<last.rounds))
        cost.set(e.to,{places,rounds,prev:i,step:e});
    }
  }
  return cost;
}
function paths(net,a,b){
  if(a===b)return {connected:true,width:0,places:0,rounds:0,steps:[]};
  for(let q=1;q<=net.maxWidth;q++){
    const c=boundedRoutes(net,a,q),target=c.get(b);
    if(!target)continue;
    const steps=[];
    for(let j=b;j!==a;j=c.get(j).prev)steps.push(c.get(j).step);
    return {connected:true,width:q,places:target.places,rounds:target.rounds,steps:steps.reverse()};
  }
  return {connected:false};
}
function findPair(net){
  const {components,singles,vertices}=net;
  for(const c of components){
    const first=singles.find(g=>g.includes(c[0])),other=c.find(x=>!first.includes(x));
    if(other!==undefined)return [c[0],other];
  }
  let best=0,answer=vertices.slice(0,Math.min(vertices.length,2));
  for(const c of components){
    const start=c[0];
    const costs=boundedRoutes(net,start,net.maxWidth);
    for(const j of c)if(costs.get(j).places>best){
      best=costs.get(j).places;answer=[start,j];
    }
  }
  return answer;
}

export function bracketGraph(source,witness){
  const p=parseDomains(source);
  must(p.kind==='word'&&witness?.ok&&witness.rows?.length===p.reads.length,'请先给一串并取得一份填写。','input');
  const trees=shapes(p.axes),vertices=[],index=new Map(),edges=trees.map(()=>[]),skeleton=trees.map(t=>text(lean(t)));
  for(let i=0;i<trees.length;i++)if(witness.rows[i].ok){vertices.push(i);index.set(text(trees[i]),i)}
  let maxWidth=0,total=0;
  for(const i of vertices)for(const [target,turns] of choices(trees[i])){
    if(!turns.length)continue;
    const to=index.get(text(target));if(to===undefined)continue;
    const width=turns.length;
    edges[i].push({from:i,to,width,turns});maxWidth=Math.max(maxWidth,width);total++;
  }
  const singles=groups(vertices,edges,1),components=groups(vertices,edges,maxWidth);
  const graph={vertices,edges,components,singles,maxWidth,total:total/2};
  must(components.length===new Set(vertices.map(i=>skeleton[i])).size&&
    components.every(c=>c.every(i=>skeleton[i]===skeleton[c[0]])),'外骨架与实际改括号的连通分组不符。');
  graph.pair=findPair(graph);
  return graph;
}
function face(t){
  must(Array.isArray(t),'无法继续取面。');
  return t[0]==='I'?t[1]:t[0]===1?face(t[1]):[t[0]-1,face(t[1]),face(t[2])];
}
function firstCommon(l,r){
  let k=0;while(!same(l,r)){l=face(l);r=face(r);k++}return k;
}
function at(tree,path){for(const ch of path)tree=tree[ch==='l'?1:2];return tree}
function certify(path,rows,a,b){
  const nodes=[];
  const get=i=>{const t=rows[i].tree;must(t,'这个实填项太大，无法导出同步步的原稿。','limit');return t};
  function add(row){nodes.push(row);return nodes.length-1}
  let root=-1;
  for(const step of path.steps){
    const u=get(step.from),v=get(step.to);
    for(const [address,op,j] of step.turns)must(at(u,address)[0]===j,'转动位置与原树轴号不合。');
    function prove(left,right,here){
      const tags=step.turns.filter(([p])=>p.startsWith(here));
      if(!tags.length){must(same(left,right),'旁支失配。');return add(['same',left])}
      if(tags[0][0]===here){
        must(tags.length===1,'同一步中的位置互相包含。');return add([tags[0][1],left]);
      }
      must(left[0]===right[0]&&Number.isInteger(left[0]),'同步重接两边根号不同。');
      return add(['pair',left[0],prove(left[1],right[1],here+'l'),prove(left[2],right[2],here+'r')]);
    }
    const top=prove(u,v,'');
    root=root<0?top:add(['chain',root,top]);
  }
  if(root<0)add(['same',get(a)]);
  const input=[get(a),get(b)],doc={format:'shirmath/raw/1',mode:'M',input,nodes};
  verifyPasting(...input,'M',doc);return doc;
}

export function bracketRoute(graph,witness,from,to){
  must(graph.vertices.includes(from)&&graph.vertices.includes(to),'只能比较本次两份合法括号。','input');
  const route={from,to,...paths(graph,from,to)};
  if(!route.connected)return route;
  const lhs=witness.rows[from].tree,rhs=witness.rows[to].tree;
  if(lhs&&rhs)route.rho=firstCommon(lhs,rhs);
  else route.rho=route.steps.reduce((k,s)=>Math.max(k,...s.turns.map(t=>t[2])),0);
  try{route.certificate=certify(route,witness.rows,from,to)}
  catch(e){if(e.code!=='limit')throw e;route.omitted=e.message}
  return route;
}
export function bracketRecord(source,key,separate,from,to){
  const witness=domainWitness(source,key,separate);
  const graph=bracketGraph(source,witness),path=bracketRoute(graph,witness,from,to);
  return {format:'shirmath/brackets/1',source,key,separate,from,to,path};
}
export function verifyBrackets(record){
  must(record?.format==='shirmath/brackets/1'&&typeof record.separate==='boolean','请选择同转记录。','input');
  const {source,key,separate,from,to}=record;
  const fresh=bracketRecord(source,key,separate,from,to);
  must(text(record)===text(fresh),'逐个括号复算后，最少同步宽度或沿途转动与记录不符。','mismatch');
  return fresh;
}
export function bracketSource(record,rungs=0){
  const path=verifyBrackets(record).path,doc=path.certificate;
  must(path.connected,'两端外骨架不同，单凭改括号不能到达。','separate');
  must(doc,path.omitted||'没有完整的原树记录。','limit');
  return pastingSource(...doc.input,'M',doc,{rungs,compact:true});
}
