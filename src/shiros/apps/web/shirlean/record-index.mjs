import {budget,safety,checkResult,located,localRun,atOrigin} from './record-native.mjs';
import {Issue} from './core.mjs';
import {transform} from './record-transform.mjs';
import {FORMAT,emptyProof,problemCopy,replayElimination,SHIFT_FORMAT,shiftedProblem,replayShift} from './record-replay.mjs';
import {solve} from './search.mjs';

export {FORMAT,replayElimination,SHIFT_FORMAT,replayShift} from './record-replay.mjs';
export function eliminate(problem,options={}) {
  return safety(()=>{
    const spend=budget(options), p=problemCopy(problem);
    const {indices,source,records,comparisons,trace,sourceCheck,actions,grading,origins,sourceCheckOrigins}=transform(p,spend);
    const check=s=>localRun(s,solve,spend);
    const admissions=indices.map(({source,strict,level,records,comparisons,trace,origins,strictOrigins},i)=>({
      level,records,comparisons,trace,
      weak:located('admit',i,null,()=>checkResult(check(source),'指标 '+i+' 的低级形成和平行性',origins)),
      strict:located('strict',i,null,()=>checkResult(check(strict),'指标 '+i+' 的严格投影',strictOrigins))
    }));
    const c={format:FORMAT[p.mode],problem:p,admissions,records,comparisons,trace};
    if(grading)c.grading=grading;
    const run=s=>s?check(s):{ok:true,stats:{separated:0},certificate:emptyProof(p.mode)};
    if(p.target) {
      c.sourceCheck=checkResult(run(sourceCheck),'原推导',sourceCheckOrigins);
      const result=run(source);
      if(!result.ok && ['distinct','unformed'].includes(result.issue?.code))
        atOrigin(origins,result.issue.line,()=>{
          throw new Issue('unknown','相对消去的有限代入未取得所需的旧同余证明。'+result.issue.message);
        });
      c.relative={target:p.target,actions,script:checkResult(result,'相对消去的代入',origins)};
    } else c.ground=checkResult(run(source),'基本演算推导',origins);
    return replayElimination(p,c,options);
  });
}
export function shiftGrading(problem,certificate,delta,options={}) {
  return safety(()=>{
    const before=replayElimination(problem,certificate,options);
    if(!before.ok)return before;
    const p=before.certificate.problem;
    const after=eliminate(shiftedProblem(p,delta),options);
    if(!after.ok)return after;
    return replayShift(p,delta,{format:SHIFT_FORMAT,delta,source:before.certificate,
      target:after.certificate},options);
  });
}
