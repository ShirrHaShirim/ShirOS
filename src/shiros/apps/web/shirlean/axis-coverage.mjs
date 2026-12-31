// The kernel checks each individual cylinder. Given the original question,
// separately check that the generated finite tree actually visits each
// required address, with the designated main cell, side and shared reverse.
// This recognizes the explicit, named grammar used by axis-spectrum.mjs.
export function auditSpectrum(statements,question){
  function check(ok,why){
    if(!ok)throw Object.assign(new Error('地址核对未通过。'+why),{code:'coverage'});
  }
  const {height:h,closed=false,word,graph,depth=word?.length,trail=null}=question||{};
  check(Number.isInteger(h)&&h>=0&&h<=40&&typeof closed==='boolean','根层数或两面不合。');
  check(Number.isInteger(depth)&&depth>=1&&depth<=40,'前段长度不合。');
  check((Array.isArray(word)&&graph==null&&depth===word.length)||
    (Array.isArray(graph)&&graph.length>0&&word==null),'须给一份逐层要求或一张轴表。');
  check(trail===null||Array.isArray(trail)&&trail.length===depth-1,'指定的路长不合。');
  const defs=new Map(),events=[];
  const named=(x,n)=>x?.kind==='name'&&x.name===n;
  function name(x){check(x?.kind==='name','需要显式名字。');return x.name}
  const unary=(x,f,n)=>x?.kind===f&&x.count===n;
  let base=false,count=0;
  for(const stmt of statements){
    if(stmt.kind==='cell'){
      check(!base&&stmt.names.length===1&&stmt.names[0]==='z','起点只能是独立名字 z。');
      base=true;continue;
    }
    if(stmt.kind==='let'||stmt.kind==='arrow'){
      check(!defs.has(stmt.name)&&stmt.name!=='z','重名。');
      defs.set(stmt.name,stmt);
      if(stmt.kind==='arrow')count++;
    }else if(stmt.kind==='cylinder'||stmt.kind==='prove'&&stmt.goal.op==='reverse'){
      events.push(stmt);
    }else check(stmt.kind==='prove'&&['equal','parallel'].includes(stmt.goal.op),'混入其他声明。');
  }
  check(base,'缺起点。');
  let root='z';
  if(closed){
    const u=defs.get('w0')?.a;
    check(unary(u,'I',1)&&unary(u.arg,'s',1)&&named(u.arg.arg,'z'),'闭起点应为 I(sz)。');
    root='w0';
  }
  for(let i=1;i<=h;i++){
    const u=defs.get('w'+i);
    check(u?.kind==='arrow'&&named(u.s,root)&&named(u.t,root),'第 '+i+' 层回路不对。');
    root=u.name;
  }
  let cursor=0,heads=0;
  const layers=Array(depth).fill(0),axes=[];
  function visit(row,x,i){
    const k=graph?graph[row]?.k:word[i];
    check(Number.isSafeInteger(k)&&k>=1&&k<=12,'第 '+(i+1)+' 步的轴号无效。');
    const back=events[cursor++]?.goal;
    check(back?.op==='reverse'&&back.k===k&&named(back.a,x),'第 '+(i+1)+' 步的主胞或反向轴不符。');
    const y=name(back.b);
    heads++;layers[i]++;axes.push(k);
    const next=[];
    for(const left of [true,false]){
      const z=events[cursor++];
      check(z?.kind==='cylinder'&&z.k===k&&z.cells.length===2*k-1,'缺收缩筒或位置数不合。');
      const a=defs.get(name(z.a))?.a,b=defs.get(name(z.b))?.a;
      check(a?.kind==='M'&&a.k===k&&named(a.y,left?y:x)&&named(a.x,left?x:y),'两侧未使用给定主胞和同一候选。');
      check(unary(b,'I',k)&&unary(b.arg,left?'s':'t',k)&&named(b.arg.arg,x),'提升端取面有误。');
      for(const c of z.cells)next.push(name(c));
    }
    if(i+1===depth)return;
    if(graph)check(graph[row].next.length===next.length,'下一行数量不符。');
    if(trail!==null)check(Number.isInteger(trail[i])&&trail[i]>=0&&trail[i]<next.length,'所选位置超出范围。');
    for(let j=0;j<next.length;j++)if(trail===null||trail[i]===j)visit(graph?graph[row].next[j]:null,next[j],i+1);
  }
  visit(0,root,0);
  check(cursor===events.length,'留下未被引用的头部或筒。');
  return {root,count,heads,layers,axes,full:trail===null};
}
