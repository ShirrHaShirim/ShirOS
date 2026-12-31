import {buildLazyCommonInput} from './lazy-common-build.mjs';
import {check} from './ground-check.mjs';
import {commonGroundProgram,commonGroundSuccess,replayCommonCandidateInput} from './common-candidate-input.mjs';

export function buildCommonCandidateInput(parsed,session) {
  if(parsed.lazy===true)return buildLazyCommonInput(parsed,session);
  const program=commonGroundProgram(parsed);
  const result=check(program.source);
  commonGroundSuccess(program,result);
  const inputCertificate=result.certificate;
  const request=replayCommonCandidateInput(program.doc,session,inputCertificate);
  return {request,inputCertificate};
}
