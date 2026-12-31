// DOM is rebuilt from verified results. Only the source text (never a saved
// verdict or witness label) is sent back when choosing another address.
const at=i=>i?('深 '+Math.ceil(i/2)+(i%2?' 源':' 靶')):'顶';
const side=d=>d==='L'?'左':'右';
function entry(head,id) {
  const term=x=>typeof x==='number'?'#'+x:String(x??'');
  const s=head.sides[id],axis='第 '+s.k+' 轴';
  return [(s.dir?side(s.dir)+'侧 · ':'')+axis,
    (head.same?'共用候选 ':'候选 ')+term(s.candidate),s.slots.length+' 个位置'];
}
function name(t) {
  if(t[0]==='I')return 'identity(#'+t[1]+', '+t[2]+')';
  if(t[0]==='s')return 'source(#'+t[1]+', '+t[2]+')';
  if(t[0]==='M')return 'compose(#'+t[1]+', #'+t[3]+', axis='+t[2]+')';
  return t[0];
}

export function coView(body,row,follow,{el,button,grid,group}) {
  const c=row.co,h=c.head,path=c.address;
  const nav=el('div','co-navigation');
  const put=(label,target)=> {
    const b=button(label,()=>follow(row,target),'link','把读取地址写入末行并重新核验');
    nav.append(b);
  };
  if(c.block) {
    const open=group(c.block.label,c.ref);
    open.open=true;open.append(el('pre','co-code',c.block.source));body.append(open);
  }
  if(c.items.length)body.append(grid(['核验内容','结果'],c.items));
  if(c.ranks) {
    const g=group('删除次序','0 表示未主张删除');
    g.append(el('p','aside','行是谱状态，列按部分模型的值从零开始。删除一项只能引用严格较早的正标号。'));
    const select=el('select','co-select');
    select.setAttribute('aria-label','查看状态的删除标号');
    c.ranks.forEach((x,i)=>select.append(new Option('状态 '+i,i)));
    const box=el('div','co-ranks');
    const change=()=>box.replaceChildren(el('code','co-code',c.ranks[Number(select.value)].join('  ')));
    select.onchange=change;change();g.append(select,box);body.append(g);
  }
  const can=Boolean(follow && path);
  if(can) {
    if(!h)put('读取根的头部',[]);
    else {
      nav.append(el('span','co-address',path.length?path.join(' → '):'根'));
      if(path.length){put('退一层',path.slice(0,-1));put('回到根',[]);}
    }
    body.append(nav);
    if(!h)body.append(el('p','aside','读取时会把地址写入末行并重新核验。'));
  }
  if(!h)return;
  const main=typeof h.main==='number'?'#'+h.main:h.main;
  const desc=[h.rule?h.rule+'('+h.params.join(', ')+')':null,
    h.h!==undefined?'层号 '+h.h:null,h.state!==undefined?'状态 '+h.state:null,main?'主胞 '+main:null];
  body.append(el('p','co-head',desc.filter(Boolean).join('　·　')));
  const choice=el('select','co-select');
  choice.setAttribute('aria-label','侧别和复合轴');
  h.sides.forEach((s,i)=>choice.append(new Option(entry(h,i).join('　'),i)));
  const box=el('div','co-branch');
  function changeSide() {
    const i=Number(choice.value),s=h.sides[i],rows=[];
    s.slots.forEach((slot,j)=>{
      const call=slot.call,following=call?(call.rule?call.rule+'('+call.args.join(', ')+')':call.state):
        slot.h!==undefined?'层 '+slot.h+' · 界 '+slot.L:slot.r!==undefined?'返回界 '+slot.r:'';
      rows.push([j+' · '+at(j),slot.term??'#'+slot.cell,following]);
    });
    const table=grid(['位置','协调胞','后继'],rows);
    if(can) {
      const named=c.namedAddress;
      for(const [j,tr] of [...table.tBodies[0].rows].entries()) {
        const next=named?s.dir+'('+j+')':'step('+i+', '+j+')';
        const link=button(rows[j][0],()=>follow(row,[...path,next]),'link','写入地址并读取 '+next);
        link.dataset.coStep=next;tr.cells[0].replaceChildren(link);
      }
    }
    box.replaceChildren(table);
  }
  choice.onchange=changeSide;changeSide();
  if(can)body.append(el('p','aside','点选位置会把新地址写入末行，重新核验并读取相应的下一层。'));
  body.append(choice,box);
  if(!c.terms)return;
  const terms=group('项表',c.terms.length+' 项');
  const index=el('input','co-term');
  index.type='number';index.min='0';index.max=String(c.terms.length-1);index.step='1';
  index.value=String(h.main??0);index.setAttribute('aria-label','项的编号');
  const read=el('div','co-term-entry');
  const show=()=>{
    const id=Number(index.value);
    if(!/^\d+$/.test(index.value) || !Number.isSafeInteger(id) || id<0 || id>=c.terms.length) {
      read.replaceChildren(el('p','aside','编号范围为 0 至 '+(c.terms.length-1)+'。'));return;
    }
    const line=el('code','co-code','#'+id+' = '+name(c.terms[id]));
    const links=el('div','co-navigation');
    for(const [,r] of line.textContent.split(' = ')[1].matchAll(/#(\d+)/gu)){
      const b=button('取 #'+r,()=>{index.value=r;show();},'link');links.append(b);
    }
    read.replaceChildren(line,links);
  };
  index.oninput=show;show();
  terms.append(index,read);body.append(terms);
}
