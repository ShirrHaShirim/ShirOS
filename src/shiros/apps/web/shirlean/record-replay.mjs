import {replayLocal,gradeTable,checkLocalSource} from './record-grades.mjs';
import {copyJSON,budget,safety,need,located} from './record-native.mjs';
import {sameJSON,shape} from './corule-compile.mjs';
import {limit} from './core.mjs';
import {transform} from './record-transform.mjs';

export const FORMAT=Object.freeze({graded:'shirlean-record/graded/3',bottomless:'shirlean-record/bottomless/3'});
export const emptyProof=mode=>({format:FORMAT[mode]+'/empty',source:'',answers:[]});
export const problemCopy=p=>copyJSON(p,262144);
export function replayElimination(problem,certificate,options={}) {
  return safety(()=>{
    const spend=budget(options), p=problemCopy(problem), c=copyJSON(certificate);
    const fields=['format','problem','admissions','records','comparisons','trace'];
    const graded=p?.mode==='graded';
    need(graded || p?.mode==='bottomless','无法识别演算类别');
    if(graded)fields.push('grading');
    shape(c,fields.concat(p?.target?['sourceCheck','relative']:['ground']),'消去证书');
    need(c.format===FORMAT[p.mode] && sameJSON(p,c.problem),'证书与有限推导不符','certificate');
    const plan=transform(p,spend);
    need(Array.isArray(c.admissions) && c.admissions.length===plan.indices.length,
      '符号准入证书数目不符','certificate');
    // A changed premise may also change every later record number. Locate the
    // earliest differing instruction before reporting derived table mismatches.
    plan.indices.forEach((spec,i)=>{
      const a=c.admissions[i];
      located('admit',i,null,()=>checkLocalSource(spec.source,a?.weak,spec.origins));
      located('strict',i,null,()=>checkLocalSource(spec.strict,a?.strict,spec.strictOrigins));
    });
    if(p.target)checkLocalSource(plan.sourceCheck,c.sourceCheck,plan.sourceCheckOrigins);
    checkLocalSource(plan.source,p.target?c.relative?.script:c.ground,plan.origins);
    if(graded)need(sameJSON(plan.grading,c.grading),'层号元数据与重算结果不符','certificate');
    for(const field of ['records','comparisons','trace'])
      need(sameJSON(plan[field],c[field]),'记录、比较证据或行号不符','certificate');
    function play(source,proof,label,declared,origins) {
      if(source==='') {
        need(p.names.length===0 && p.goal[0]==='ok' && p.assumptions.length===0 &&
          sameJSON(proof,emptyProof(p.mode)),'空表证明不符','certificate');
        return;
      }
      shape(proof,['format','source','answers'],'基本演算证书');
      need(Array.isArray(proof.answers),'缺少基本同余推导','certificate');
      const result=replayLocal(source,proof,declared,spend,label,origins);
      spend(1+result.stats.goals);
    }
    plan.indices.forEach((spec,i)=>{
      const a=c.admissions[i];
      shape(a,['level','weak','strict','records','comparisons','trace'],'指标准入证书');
      for(const key of ['level','records','comparisons','trace'])
        need(sameJSON(spec[key],a[key]),'指标 '+i+' 的级号或低级推导记录不符','certificate');
      const ds=spec.grades.inputs;
      const context=graded?gradeTable(ds.map((_,j)=>'p'+j),ds):null;
      located('admit',i,null,()=>play(spec.source,a.weak,'指标 '+i+' 的低级形成和平行性',context,spec.origins));
      located('strict',i,null,()=>play(spec.strict,a.strict,'指标 '+i+' 的严格投影',context,spec.strictOrigins));
    });
    const context=graded?gradeTable(p.names,p.dims):null;
    if(p.target) {
      shape(c.relative,['target','actions','script'],'相对消去');
      need(c.relative.target===p.target && sameJSON(c.relative.actions,plan.actions),
        '目标级号、代入或旧比较的相容性记录不符','certificate');
      play(plan.sourceCheck,c.sourceCheck,'原推导核验',context,plan.sourceCheckOrigins);
      if(graded)for(const action of plan.actions)if(action[0]==='name') {
        const id=action[3], name=plan.records[id][1];
        need(!context.has(name),'旧比较使用了重复的辅助名字');
        context.set(name,plan.grading.records[id]);
      }
      play(plan.source,c.relative.script,'旧项代入程序',context,plan.origins);
    } else play(plan.source,c.ground,'基本演算回放',context,plan.origins);
    return {ok:true,status:'proved',goal:p.goal,certificate:c};
  });
}

export const SHIFT_FORMAT='shirlean-record/graded-shift/3';
export function shiftedProblem(problem,delta) {
  const p=problemCopy(problem);
  need(p.mode==='graded','层号平移只适用于分层呈示');
  need(Number.isSafeInteger(delta) && !Object.is(delta,-0),'平移量须为安全整数');
  function move(d) {
    const shifted=d+delta;
    if(!Number.isSafeInteger(shifted))limit('平移后的层号超出安全整数范围');
    need(shifted>=0,'平移后出现负层号');
    return shifted;
  }
  p.dims=p.dims.map(move);
  for(const s of p.symbols)s.dims=s.dims.map(move);
  return p;
}
export function replayShift(problem,delta,certificate,options={}) {
  return safety(()=>{
    const c=copyJSON(certificate);
    shape(c,['format','delta','source','target'],'层号平移证书');
    need(c.format===SHIFT_FORMAT && c.delta===delta,'平移量或证书格式不符','certificate');
    const before=replayElimination(problem,c.source,options);
    if(!before.ok)return before;
    const target=shiftedProblem(before.certificate.problem,delta);
    const after=replayElimination(target,c.target,options);
    if(!after.ok)return after;
    const shifted=(a,b)=>{
      need(a.length===b.length && a.every((d,i)=>d+delta===b[i]),'证明中的层号平移不相容');
    };
    function tables(x,y) {
      for(const f of ['records','comparisons','rows'])shifted(x[f],y[f]);
    }
    const x=c.source.grading,y=c.target.grading;
    tables(x,y);shifted(x.names,y.names);
    need(x.goal===null?y.goal===null:x.goal+delta===y.goal,'目标层号平移不符');
    x.symbols.forEach((s,i)=>{
      const t=y.symbols[i];
      shifted(s.inputs,t.inputs);
      shifted([s.endpoint,s.output],[t.endpoint,t.output]);
      tables(s,t);
    });
    return {ok:true,status:'proved',problem:target,goal:target.goal,certificate:c};
  });
}
