// Producer. Local equality proofs are untrusted until independent replay.
import {check} from './ground-check.mjs';
import {LIMITS,limit} from './core.mjs';
import {CORULE_FORMAT,compile,budget,safety} from './corule-compile.mjs';
import {proofFailure,verifyCoRules} from './corule.mjs';

export function proveCoRules(question,options={}) {
  return safety(()=>{
    const spend=budget(options);
    const {q,pieces}=compile(question,spend);
    const proofs=[];
    let steps=0,size=0;
    for(const {source,label} of pieces){
      spend(source.length+1);
      const result=check(source);
      if(!result.ok)proofFailure(label,result.issue);
      spend(result.stats.steps+result.stats.goals);
      steps+=result.stats.steps;
      size+=JSON.stringify(result.certificate).length;
      if(steps>LIMITS.instructions||size>LIMITS.fileBytes)limit('共归纳局部证明总量超限');
      proofs.push(result.certificate);
    }
    return verifyCoRules(q,{format:CORULE_FORMAT,question:q,proofs},options);
  });
}

