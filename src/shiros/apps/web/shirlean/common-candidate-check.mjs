// Generate a proposal, then verify it from the original source in a new session.
import {FORMAT} from './core.mjs';
import {budget} from './record-native.mjs';
import {buildLazyAdmissions} from './lazy-admission-build.mjs';
import {eliminate} from './record-index.mjs';
import {createCommonSession} from './common-weak.mjs';
import {parseCommonCandidateSource} from './common-candidate-source.mjs';
import {buildCommonCandidateInput} from './common-candidate-build.mjs';
import {generateCommon} from './common-produce.mjs';
import {commonCandidateFormat,commonCandidateFailure,replayCommonCandidateSource} from './common-candidate-program.mjs';

export function checkCommonCandidateSource(source) {
  let p;
  try {
    p=parseCommonCandidateSource(source);
    const session=createCommonSession(budget({}),p.graded===true);
    const {request,inputCertificate}=buildCommonCandidateInput(p,session);
    session.seal();
    const output=generateCommon(session,request);
    const bindings=p.lazy===true?request.lazy.bindings():null;
    const seeds=p.lazy===true&&p.graded===true?buildLazyAdmissions(session):eliminate(session.seeds());
    if(!seeds.ok)return commonCandidateFailure(source,p,seeds.issue,'check');
    const proof={format:commonCandidateFormat(p),inputCertificate,output,...(p.lazy===true?{bindings}:{}),seedCertificate:seeds.certificate};
    const answer={kind:'common-candidate',source,proof};
    return replayCommonCandidateSource(source,{format:FORMAT,source,answers:[answer]},'check');
  } catch(error) {
    return commonCandidateFailure(source,p,error,'check');
  }
}
