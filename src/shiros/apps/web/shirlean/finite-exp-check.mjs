// A proposal can be published as a result only after independent replay.
// The same configured work ceiling applies separately to search and verification.
import {searchFiniteExp} from './finite-exp-search.mjs'
import {replayFiniteExp} from './finite-exp-replay.mjs'
export function checkFiniteExp(question,options={}) {
  const r=searchFiniteExp(question,options)
  return r.ok?replayFiniteExp(question,r.certificate,options):r
}
