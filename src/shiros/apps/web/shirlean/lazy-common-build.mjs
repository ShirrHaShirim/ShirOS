// Proof generation only. Let the independent input verifier reconstruct Γ,
// the full guarded rule system and its two applications before any read.
import {check} from './ground-check.mjs';
import {proveCoRules} from './corule-build.mjs';
import {prepareLazyProgram,commonGroundSuccess} from './common-candidate-input.mjs';
import {replayLazyCommonInput,unwrapRule} from './lazy-common-input.mjs';

export function buildLazyCommonInput(parsed,session) {
  const p=prepareLazyProgram(parsed);
  const ground=check(p.source);
  commonGroundSuccess(p,ground);
  const rules=p.doc.trees.map(({atom})=>atom.kind==='corule'?
    unwrapRule(atom,proveCoRules(atom.q)).certificate:null);
  const inputCertificate={ground:ground.certificate,rules};
  const request=replayLazyCommonInput(p.doc,session,inputCertificate);
  return {request,inputCertificate};
}
