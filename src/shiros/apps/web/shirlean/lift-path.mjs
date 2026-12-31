// Generate the instructed head before following any outgoing position.
import {run,need,bound,addressData} from './lazy-axis-data.mjs';
import {abstractState,keyOf} from './marked-height-data.mjs';
import {LIFT_RULE,LIFT_PATH,checkSelection,verifyLiftPath,verifyLiftRule} from './lift-path-verify.mjs';
export {verifyLiftPath,verifyLiftRule};

export function proveLiftRule(question,options={}) {
  return verifyLiftRule(question,{format:LIFT_RULE,question,base:[1,'Ia'],sides:['L','R'],
    candidate:'main',next:[1,1,'subtract-depth']},options);
}
function pool(marked,budget) {
  const terms=marked?[['a'],['z']]:[['a'],['I',0,1]];
  const ids=new Map(terms.map((t,i)=>[t.join('/'),i]));
  function enter(t) {
    budget.spend();
    const key=t.join('/');
    if(ids.has(key))return ids.get(key);
    budget.size(terms.length+1);
    const id=terms.push(t)-1;
    ids.set(key,id);return id;
  }
  return {terms,S:(i,n)=>n?enter(['s',i,n]):i,I:(i,n)=>n?enter(['I',i,n]):i,M:(y,k,x)=>enter(['M',y,k,x])};
}
function head(ops,main,h,side,budget) {
  const {dir,r,next}=side,k=h+1-r,{S,I,M}=ops;
  budget.axis(k);
  const u=M(main,k,main),v=I(0,h),cells=Array(2*k-1);
  for(let j=k-2;j>=0;j--) {
    let U=S(u,j),V=S(v,j);
    for(let i=k-j-1;i>=2;i--) {
      U=M(I(cells[2*(j+i)],i-1),i,U);
      V=M(V,i,I(cells[2*(j+i)-1],i-1));
    }
    cells[2*j+1]=U;cells[2*j+2]=V;
  }
  cells[0]=I(k===1?v:M(cells[2],1,cells[1]),1);
  const slots=cells.map((cell,p)=>{
    const j=(p+1)>>1, height=h+1-j;
    const code=p===0 ? (k>1?1:0): (p===2*k-2?5:p===2*k-3?4:p%2?2:3);
    return {cell,h:height,L:code===5 || code===0?r+1:r,state:next[code]};
  });
  return {dir,candidate:main,k,u,v,slots};
}
export function readLiftPath(question,proof,address,options={}) {
  const checked=checkSelection(question,proof,options);
  if(!checked.ok)return checked;
  const data=run(options,[checked.certificate,address],(budget,rule,path)=>{
    need(checked.status==='proved','当前证书没有选定的见证');
    addressData(path,budget);
    const q=rule.question,ops=pool(Boolean(q.marks),budget),heads=[];
    const rows=new Map((rule.entries??[]).map(e=>[keyOf(e.state),e.row]));
    let h=q.h??1,L=q.L??1,state=0,main=1;
    for(let n=0;n<=path.length;n++) {
      const row=q.marks?q.states[state][rows.get(keyOf(abstractState(q,state,h,L)))]:
        {same:true,sides:rule.sides.map(dir=>({dir,r:1,next:[0,0,0,0,0,0]}))};
      const sides=row.sides.map(s=>head(ops,main,h,s,budget));
      heads.push({h,L,state,main,same:row.same,sides});
      if(n===path.length)break;
      const edge=path[n],slot=sides.find(s=>s.dir===edge.dir)?.slots[edge.slot];
      need(slot,'地址指向了未给出的侧或位置');
      ({h,L,state,cell:main}=slot);
    }
    return {attempt:{format:LIFT_PATH,rule,address:path,terms:ops.terms,heads}};
  });
  if(!data.attempt)return data;
  return verifyLiftPath(question,proof,address,data.attempt,options);
}

// Print exactly these terms as old-language aliases. This is a separate
// small-instance cross-check. No assumptions beyond the original source.
export function liftPathSource(question,proof,address,instance,options={}) {
  const result=verifyLiftPath(question,proof,address,instance,options);
  if(!result.ok)return result;
  return run(options,[result.certificate],(budget,c)=>{
    const q=c.rule.question,lines=[q.source.trimEnd()];
    const name=i=>i===0?'a':q.marks && i===1?'z':'lh'+i;
    const op=(f,x,n)=>n?f+'('+x+', '+n+')':x;
    const S=(x,n)=>op('source',x,n),T=(x,n)=>op('target',x,n),I=(x,n)=>op('identity',x,n);
    const small=()=>bound(lines.length<=1000,'原版核验器限一千行，可用结构重放检查');
    for(const [i,[f,a,k,b]] of c.terms.entries()) {
      if(f==='a' || f==='z')continue;
      const rhs=f==='M'?'compose('+name(a)+', '+name(b)+', axis='+k+')':op(f==='I'?'identity':'source',name(a),k);
      lines.push('let '+name(i)+' = '+rhs);
      small();
    }
    for(const a of c.heads)for(const s of a.sides) {
      const {k,slots}=s,z=name(a.main);
      bound(k<=12,'原版核验器的整筒阶数上限为 12，可用结构重放检查');
      lines.push('prove '+S(z,k)+' == '+T(z,k),'prove '+I(S(z,k),k)+' == '+name(s.v),
        'cylinder('+name(s.u)+', '+name(s.v)+', ['+slots.map(x=>name(x.cell)).join(', ')+'], axis='+k+')');
      for(const {cell,h,L} of slots) {
        const x=name(cell);
        for(let j=1;j<=h-L;j++)lines.push('prove '+S(x,j)+' == '+T(x,j));
        lines.push('prove '+S(x,h-L)+' == '+I('a',L));
        budget.spend(h-L+1);small();
      }
    }
    const source=lines.join('\n')+'\n';
    bound(source.length<=65536,'原版核验器源码长度超限');
    return {...result,source};
  });
}
