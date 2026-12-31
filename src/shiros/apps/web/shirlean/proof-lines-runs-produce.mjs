// The legacy producer and native replay remain unchanged. Native acceptance
// alone never licenses returning a line certificate.
import {check} from './ground-check.mjs'
import {elaborate,replay} from './elaborate.mjs'
import {budget,bytes,fail,read} from './proof-lines-data.mjs'
import {project} from './proof-lines-source.mjs'
import {expand} from './proof-lines-runs-expand.mjs'
import {replayRuns} from './proof-lines-runs-replay.mjs'

function run(source,options,existing,translate){
  let stage='source'
  try{
    const tick=budget(options)
    const plan=project(source,tick)
    stage=translate?'native-replay':'native-check'
    const old=translate?replay(source,read(existing,tick)):check(source)
    if(!old.ok){
      const {issue}=old
      const status=issue.code==='limit'?'exhausted':
        !translate&&['unformed','distinct','equal'].includes(issue.code)?'unproved':'invalid'
      return {ok:false,status,issue:{stage,...issue}}
    }
    stage='expand'
    const certificate=expand(source,plan,old.certificate,elaborate,tick)
    bytes(JSON.stringify(certificate))
    stage='replay'
    const checked=replayRuns(source,certificate,options)
    if(!checked.ok)return {ok:false,status:checked.status==='exhausted'?'exhausted':'error',
      issue:{...checked.issue,stage:'replay'}}
    return {ok:true,status:'derived',summary:checked.summary,certificate,native:old.certificate}
  }catch(e){return fail(e,stage)}
}

export function deriveRuns(source,options){return run(source,options,null,false)}
export function translateRuns(source,native,options){return run(source,options,native,true)}

