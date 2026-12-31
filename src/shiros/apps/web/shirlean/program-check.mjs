// Untrusted proof producers. Even a fresh result goes through the same
// source-bound verification as a saved certificate before it can be reported.
import {FORMAT,Issue} from './core.mjs';
import {check} from './ground-check.mjs';
import {parseCoSource} from './co-syntax.mjs';
import {coFailure,expectResult,inputOf,replayCoSource} from './co-program.mjs';
import {searchTree} from './tree-search.mjs';
import {proveCoRules} from './corule-build.mjs';
import {readCoRule} from './corule.mjs';
import {transformTree,readTree,readPrefixes,decideReading} from './tree-transform.mjs';
import {makeAxisHead,proveLazyAxis,readLazyAxis,findLazyObstruction} from './lazy-axis.mjs';
import {searchMarkedHeight} from './marked-height.mjs';
import {proveLiftRule,readLiftPath} from './lift-path.mjs';

function candidate(p,base) {
  const {q,path,kind,rule}=p;
  const input=inputOf(p,base.certificate);
  switch(kind) {
    case 'searchTree':return searchTree(q);
    case 'coinduct':return proveCoRules(q);
    case 'readTree':return readTree(input,path);
    case 'readPrefixes':return readPrefixes(input,p.paths);
    case 'extract123':case 'transformTree':return transformTree(input,rule);
    case 'decideReading':return decideReading(input,rule);
    case 'axisHead':return makeAxisHead(q);
    case 'forceAxes':{
      const positive=proveLazyAxis(q);
      if(positive.ok || positive.status!=='unknown')return positive;
      const negative=findLazyObstruction(q);
      if(negative.ok || negative.status==='limit')return negative;
      return positive;
    }
    case 'chooseHeights':return searchMarkedHeight(q);
    case 'liftSquare':return proveLiftRule(q);
    default:throw new Issue('unsupported','不支持的共归纳判断');
  }
}
export function checkCoSource(source) {
  let p;
  try {
    p=parseCoSource(source);
    const base=expectResult(check(p.prefix),p,true);
    const answer=expectResult(candidate(p,base),p);
    const a={kind:p.kind,proof:answer.certificate};
    if(p.explicit && !p.treeName) {
      if(answer.status!=='proved')throw new Issue('unsupported','当前结论没有可读的见证。去掉末尾地址可单独核验强制性。');
      if(p.kind==='coinduct')a.reading=expectResult(readCoRule(p.q,a.proof,p.path),p).head;
      else if(p.kind==='forceAxes')a.reading=expectResult(readLazyAxis(p.q,a.proof,p.path),p).certificate;
      else a.reading=expectResult(readLiftPath(p.q,a.proof,p.path),p).certificate;
    }
    const result=replayCoSource(source,{format:FORMAT,source,answers:[base.certificate,a]},'check');
    if(result.ok || result.status==='limit')return result;
    throw new Issue('unknown','没有得到可独立重放的记录。'+result.issue.message,result.issue);
  } catch(e) {return coFailure(source,p,e,'check');}
}
