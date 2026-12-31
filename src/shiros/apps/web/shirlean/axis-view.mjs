// The tree renderer omits only the consecutive lifts that make a pure leaf.
// No label from the query is used as HTML or an SVG instruction.
const svgNS='http://www.w3.org/2000/svg';
function draw(tag,attrs,label){
  const n=document.createElementNS(svgNS,tag);
  Object.entries(attrs).forEach(([k,v])=>n.setAttribute(k,String(v)));
  if(label!==undefined)n.textContent=label;
  return n;
}
function level(t){
  let count=0;
  while(Array.isArray(t)&&t[0]==='I'){count++;t=t[1]}
  return t==='z'?count:-1;
}
const piece=t=>t==='z'?'z':t[0]==='I'?'lift':'c';
export function asCode(t){
  const d=level(t);
  if(d>=0)return d?'e('+d+')':'z';
  return piece(t)==='lift'?'lift('+asCode(t[1])+')':'c('+t[0]+', '+asCode(t[1])+', '+asCode(t[2])+')';
}

export function diagram(t,label,active=null){
  const verts=[],edges=[];
  let leaves=0,maxLevel=0;
  function place(term,path,tier){
    maxLevel=Math.max(maxLevel,tier);
    const d=level(term),isLeaf=d>=0,unary=!isLeaf&&term[0]==='I';
    const item={path,tier,kind:isLeaf?'end':unary?'lift':term[0]%2?'odd':'even',
      text:isLeaf?(d?'E'+d:'z'):unary?'I':String(term[0])};
    if(isLeaf){
      item.x=26+leaves++*49;item.n=leaves;
    }else{
      const a=place(term[1],path+(unary?'i':'l'),tier+1);
      const b=unary?a:place(term[2],path+'r',tier+1);
      item.x=(a.x+b.x)/2;edges.push([item,a]);if(a!==b)edges.push([item,b]);
    }
    item.y=23+tier*48;
    verts.push(item);return item;
  }
  place(t,'',0);
  const width=Math.max(1,leaves)*49+3, height=maxLevel*48+62;
  const svg=draw('svg',{viewBox:'0 0 '+width+' '+height,role:'img','aria-label':label+'，共 '+leaves+' 叶',
    height,width,'preserveAspectRatio':'xMidYMid meet'});
  if(width>245){svg.style.width='min(100%, '+width+'px)';svg.style.minWidth=Math.round(width*.76)+'px';svg.style.height='auto'}
  svg.append(draw('title',{},label+'　'+asCode(t)));
  const marks=(v)=>Array.isArray(active)?active.includes(v.path):active!==null&&v.path.startsWith(active);
  for(const [a,b] of edges){
    const y=(a.y+b.y)/2;
    svg.append(draw('path',{d:'M '+a.x+' '+a.y+' C '+a.x+' '+y+' '+b.x+' '+y+' '+b.x+' '+b.y,
      'class':marks(a)?'ax-edge ax-strong':'ax-edge'}));
  }
  for(const v of verts){
    const g=draw('g',{transform:'translate('+v.x+' '+v.y+')','class':'ax-node ax-'+v.kind+(marks(v)?' ax-marked':'')});
    if(Array.isArray(active)&&marks(v))g.append(draw('circle',{r:19,'class':'ax-ring'}));
    if(v.kind==='end'){
      g.append(draw('rect',{x:-18,y:-12,width:36,height:24,rx:6}));
      g.append(draw('text',{class:'ax-idx',x:0,y:28},v.n));
    }else g.append(draw('circle',{r:14}));
    g.append(draw('text',{x:0,y:4.4},v.text));svg.append(g);
  }
  return svg;
}
