// Independent replay for SM120.33. No construction or search imports.
// Rebuild each row by enumerating actual positions with h=b+D. By SM120.35
// this has exactly the same successor triples as any represented height.
import { run, fields, equal, uint, list, need, bound, addressData } from './lazy-axis-data.mjs';
import { MARKED_HEIGHT_FORMAT, MAX_TRIPLES, inspectQuestion, keyOf, abstractState } from './marked-height-data.mjs';

function position(side,h,slot) {
  const k=h-side.r+1, j=Math.ceil(slot/2);
  need(uint(slot)<2*k-1,'后继位置不在该侧的比较筒内');
  const target=slot!==0 && slot%2===0;
  let code;
  if (!slot) code=k===1 ? 0 : 1;
  else code=(j===k-1 ? 4:2)+Number(target);
  const height=h+1-j;
  const floor=(k===1 || (j===k-1 && target)) ? height : side.r;
  return [side.next[code],height,floor];
}

function replay(q,c,budget) {
  const root=inspectQuestion(q,budget);
  fields(c,['format','question','kind','entries']);
  need(c.format===MARKED_HEIGHT_FORMAT && equal(c.question,q),'版本或输入绑定不符');
  const positive=c.kind==='selection';
  need(positive || c.kind==='deletion','证书类别不合法');
  list(c.entries);
  bound(c.entries.length<=MAX_TRIPLES,'证书包含过多三元组');
  const index=new Map();
  for (const e of c.entries) {
    budget.spend();
    fields(e,positive ? ['state','row'] : ['state','round','blocks']);
    const [p,b,D]=list(e.state,3);
    need(uint(p)<q.states.length && uint(D)<=2 && (b===0 ? D===0 : q.marks.includes(uint(b,1))),
      '证书三元组不合法');
    const key=keyOf(e.state);
    need(!index.has(key),'同一三元组出现多次');
    const rows=q.states[p];
    if(positive) need(uint(e.row)<rows.length,'缺少选定的行');
    else {
      need(uint(e.round,1)<=c.entries.length,'删除次序无效');
      list(e.blocks,rows.length);
    }
    index.set(key,e);
  }
  const start=keyOf(root), used=new Set([start]);
  function target(side,h,slot) {
    budget.spend(q.marks.length);
    return keyOf(abstractState(q,...position(side,h,slot)));
  }
  for (const key of used) {
    const entry=index.get(key);
    need(entry,'指定的三元组没有记录');
    const [p,A,D]=entry.state, H=A+D, rows=q.states[p];
    if (positive) {
      for (const side of rows[entry.row].sides) {
        need(side.r<=A,'选定的行超过可用的基准层');
        const k=H-side.r+1;
        for(let slot=0;slot<2*k-1;slot++) {
          budget.spend();
          const child=target(side,H,slot);
          need(index.has(child),'后继没有选行记录');
          used.add(child);
        }
      }
    } else {
      let maxRound=0;
      for(let i=0;i<rows.length;i++) {
        budget.spend();
        const row=rows[i], block=entry.blocks[i];
        if (row.sides.some(s=>s.r>A)) {
          list(block,0);
          continue;
        }
        const [which,slot]=list(block,2);
        need(uint(which)<row.sides.length,'排除所指的侧不存在');
        const child=target(row.sides[which],H,slot);
        const proof=index.get(child);
        need(proof && proof.round<entry.round,'该后继没有严格更早的删除记录');
        maxRound=Math.max(maxRound,proof.round);
        used.add(child);
      }
      need(entry.round===maxRound+1,'记录的排除深度与所用后继不符');
    }
  }
  need(used.size===index.size,'证书含有未使用的记录');
  const result=positive ? {ok:true,status:'proved',certificate:c} :
    {ok:true,status:'insufficient',certificate:c,depth:index.get(start).round};
  return {result,index};
}

export function verifyMarkedHeight(question,certificate,options={}) {
  return run(options,[question,certificate],(budget,q,c)=>replay(q,c,budget).result);
}

// Read the axis requirements of the selected spectrum. The proof is for
// the entire schedule. This accessor does not claim to return arrow terms.
export function readMarkedHeight(question,certificate,address,options={}) {
  return run(options,[question,certificate,address],(budget,q,c,path)=>{
    const {result,index}=replay(q,c,budget);
    need(result.status==='proved','删除证书没有选中的逆谱');
    addressData(path,budget);
    let p=0,h=q.h,L=q.L;
    for (let i=0;;i++) {
      budget.spend();
      const entry=index.get(keyOf(abstractState(q,p,h,L)));
      need(entry,'读取超出了已核验的三元组');
      const row=q.states[p][entry.row];
      const sides=row.sides.map(s=>{
        const k=h-s.r+1;
        budget.axis(k);
        return {dir:s.dir,r:s.r,k};
      });
      if (i===path.length)
        return {...result,address:path,requirements:{state:p,row:entry.row,h,L,same:row.same,sides}};
      const edge=path[i], side=row.sides.find(s=>s.dir===edge.dir);
      need(side,'所问地址在这一层没有指定的侧');
      [p,h,L]=position(side,h,edge.slot);
    }
  });
}
