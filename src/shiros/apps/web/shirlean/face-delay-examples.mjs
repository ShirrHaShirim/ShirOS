// Y.35jx and Y.35jze. Pure constructors, safe to import in the browser.
export function sharpPair(reverse=false) {
 const unit=(split)=>{
  const names=[],s=[],t=[],J=[],M=[['e','e','e']]
  const add=(v,a='e',b='e',j=null)=>{ names.push(v); s.push(a); t.push(b); J.push(j) }
  add('e','e','e','e');add('x');add('z');add('w','z')
  for(const i of (split?[0,1]:[''])) {
   const [v,a,b,c,u]=['v','a','b','c','u'].map(v=>v+i)
   add(v,'e','e',u);add(a,v);add(b,'e',v);add(c,'e',v);add(u,v,v)
   M.push([v,'x',v],[a,b,v],[c,a,u])
   if(i!==1)M.push([a,c,'z'])
   M.push([v,v,'e'])
   if(i!==0) M.push(['e',v,'e'])
  }
  return {table:{names,s,t,J,M},term:'x',e:'e',d:'e'}
 }
 return {format:'shirlean.face-comparison/1',left:unit(reverse),right:unit(!reverse)}
}

export function decisive(h,i,unit) {
  if(!Number.isSafeInteger(h)||h<2||h>1000||i!==0&&i!==1) throw Error('参数不合')
  // Two tables contain 9+14 originals. The two tail starts are r+23+1.
  const t1=['tail',0],t2=['tail',1]
  const rows=[{left:[1]}]
  for(let u=1;u<h-1;u++) rows.push({right:[u+1]})
  rows.push({left:[t1],right:i===0?[t1]:[t2,t1,t1],mode:'same'})
  const tails=[{start:25,step:1,sides:'left'}]
  if(i===1) tails.push({start:26,step:1,sides:'left'})
  return {...unit.table,term:'x',rows,tails,root:0}
}

// Five rows from Y.35jzg. All unstated columns of the Y.35jp table are empty.
export function fiveRows() {
  const C=x=>['C',x], T=(r,a)=>['T',r,a]
  const X=C('x'),A=C('a'),v=C('v'),b=C('b'),c=C('c')
  const U=T(1,'u'),E=T(1,'e'),a0=C('a0'),a1=C('a1')
  const D0=[E,C('w'),a0],D1=[E,C('w'),a1],D=[...D0,a1]
  const both=x=>[x,x]
  const leaf=(input,refs=[null,null])=>({input,refs})
  const right=(...refs)=>[leaf(A,refs),{input:A,head:{right:[0]},picks:[b]}]
  function terminal(i) {
    const right=i?[1,2,3]:[1]
    const leaves=i?[leaf(T(2,'e')),leaf(E),leaf(C('e'))]:[leaf(E)]
    return [leaf(U),...leaves,{input:A,head:{left:[0],right,mode:'same'},picks:[c]}]
  }
  const again=k=>({head:{right:[[A,k]]},picks:[b]})
  return {
    format:'shirlean.face-delay-obstruction/1',question:sharpPair(),width:2,root:4,rows:[
      {rank:1,input:A,deny:both(D0),stop:terminal(1),step:again(0)},
      {rank:1,input:A,deny:both(D1),stop:terminal(0),step:again(1)},
      {rank:2,input:A,deny:[D0,D1],stop:right(0,1),step:again(2)},
      {rank:3,input:A,deny:both(D),stop:right(2,2),step:again(3)},
      {rank:3,input:X,deny:both([X]),
        stop:[leaf(A,[2,2]),{input:X,head:{left:[0]},picks:[v]}],
        step:{head:{left:[[A,3]]},picks:[v]}}
    ]}
}

