// A finite partial structure for a metatheoretic separation. This file
// cannot emit hypotheses, formation judgments or equations for the kernel.
import {CAPS,natural,need,bound} from './proof-lines-data.mjs'

export function separation(plan,entry,action,tick){
  const at={line:action.line}
  const check=(v,s='分离表不合要求。')=>need(v,s,at)
  const tuple=(v,n)=>Array.isArray(v)&&v.length===n
  const [,left,right]=action.out
  check(tuple(entry,5)&&entry[0]===action.line&&entry[1]===action.c&&entry[2]===left&&entry[3]===right,
    '分离表与当前稿行、声明前缀或问题不符。')
  const model=entry[4]
  check(model&&typeof model==='object'&&!Array.isArray(model)&&Object.keys(model).length===4&&
    ['faces','names','products','lifts'].every(k=>Object.hasOwn(model,k)&&Array.isArray(model[k])))
  const {faces,names,products,lifts}=model,n=faces.length
  bound(n<=5001&&lifts.length+products.length<=100_000,'部分结构超过容量。')
  tick(n+names.length+products.length+lifts.length+1)
  const cell=x=>natural(x)&&x<n
  check(n>0&&faces.every(v=>tuple(v,2)&&v.every(cell))&&names.every(cell))
  for(const [s,t] of faces){
    check(faces[s][0]===faces[t][0]&&faces[s][1]===faces[t][1],'分离表违反球状方程。')
  }
  const I=new Map(),M=new Map(),key=(k,y,x)=>k+','+y+','+x
  for(const v of lifts){
    check(tuple(v,2)&&v.every(cell))
    const [x,z]=v
    check(!I.has(x)&&faces[z][0]===x&&faces[z][1]===x,'提升重复指定或取面不合。')
    I.set(x,z)
  }
  for(const v of products){
    check(tuple(v,4))
    const [k,y,x,z]=v
    check(natural(k)&&k>=1&&k<=CAPS.axis&&cell(y)&&cell(x)&&cell(z)&&!M.has(key(k,y,x)),
      '复合记录的号位、轴号或唯一性有误。')
    M.set(key(k,y,x),z)
  }
  // Verify every shallower layer as well as the main faces; do not
  // borrow the original finite table's identity or direction conventions.
  for(const [k,y,x,z] of products){
    tick(k)
    let sy=y,ty=y,sx=x,tx=x,sz=z,tz=z
    for(let j=1;j<=k;j++){
      sy=faces[sy][0];ty=faces[ty][1];sx=faces[sx][0];tx=faces[tx][1]
      sz=faces[sz][0];tz=faces[tz][1]
      if(j<k)check(M.get(key(k-j,sy,sx))===sz&&M.get(key(k-j,ty,tx))===tz,
        '浅层复合没有给定，或边界不合。')
    }
    check(sy===tx&&sz===sx&&tz===ty,'接合或主层边界不合。')
  }
  const path=[]
  let c=action.c
  while(plan.contexts[c][0]!=='empty'){
    tick();path.push(plan.contexts[c]);c=plan.contexts[c][1]
  }
  const values=new Map()
  function value(i){
    tick()
    if(values.has(i))return values.get(i)
    const [op,x,a,b]=plan.terms.rows[i]
    check(op!=='name','分离表使用了未赋值的名字。')
    const v=op==='M'?M.get(key(x,value(a),value(b))):
      op==='I'?I.get(value(x)):faces[value(x)][op==='s'?0:1]
    check(cell(v),'部分结构没有解释实际使用的项。')
    values.set(i,v)
    return v
  }
  let index=0
  while(path.length){
    const [op,,a,b]=path.pop()
    if(op==='name'){check(index<names.length);values.set(a,names[index++])}
    else check(value(a)===value(b),'分离表违反该前缀的原同余声明。')
  }
  check(index===names.length,'名字赋值数与该前缀不同。')
  check(value(left)!==value(right),'表中两端的值相等。')
}

