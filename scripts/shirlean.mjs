#!/usr/bin/env node
// Same browser kernel, no server, compiler or project database required.
import {existsSync,closeSync, openSync, readFileSync, readSync, statSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {LIMITS} from '../src/shiros/apps/web/shirlean/core.mjs';

import {isAxisGoal,WIRE as AXIS_CERT} from '../src/shiros/apps/web/shirlean/single-axis-goal.mjs';
import {isTwistSource} from '../src/shiros/apps/web/shirlean/twist-source.mjs';
import {isZeroRecoverySource} from '../src/shiros/apps/web/shirlean/zero-recovery-source.mjs';
import {isFaceProgramSource} from '../src/shiros/apps/web/shirlean/face-spectrum-source.mjs';
import {isJudgmentSource,JUDGMENTS} from '../src/shiros/apps/web/shirlean/judgment-source.mjs';

const help = [
  'ShirLean · 箭胞演算',
  '  --reduction --forest 允许各个端点的名字出现次数不同，按约化位置核验指定步数。',
  '  node scripts/shirlean.mjs check REQUEST.json --reduction [--work N] [--out PROOF.json] [--json]',
  '  node scripts/shirlean.mjs replay PROOF.json --reduction --source REQUEST.json [--work N] [--json]',
  '  node scripts/shirlean.mjs check FILE.shir [--out PROOF.json] [--json]',
  '  node scripts/shirlean.mjs audit FILE.shir [--json]',
  '  node scripts/shirlean.mjs translate FILE.shir [--to basic|direct|zero] [--axis K] [--out OTHER.shir] [--proof PAIR.json] [--work N] [--json]',
  '  node scripts/shirlean.mjs construct GOAL.shir [--at J] [--out STEPS.json] [--work N] [--json]',
  '  node scripts/shirlean.mjs expand STEPS.json --source GOAL.shir [--out FULL.shir] [--proof FULL.json] [--work N] [--json]',
  '  node scripts/shirlean.mjs minimum FILE.shir [--bound B] [--max-states N] [--out CANDIDATE.shir] [--proof MIN.json] [--work N] [--json]',
  '  node scripts/shirlean.mjs replay MIN.json --source FILE.shir [--work N] [--json]',
  'translate --axis K 用第 K 轴的复合表示零阶复合。缺省的零阶转换只把每一处零阶复合换成它的右输入。',
  '  node scripts/shirlean.mjs replay PAIR.json --source FILE.shir --target OTHER.shir [--work N] [--json]',
  'judgments basic、judgments direct 或 judgments zero 逐项检验给定判断列。回放证书须用 --source 指定原稿。',
  '  node scripts/shirlean.mjs replay PROOF.json [--source FILE.shir] [--json]',
  '  node scripts/shirlean.mjs examples',
  '  node scripts/shirlean.mjs format FILE.shir [--out CODE.shir]',
  '  node scripts/shirlean.mjs example ID [--out FILE.shir]',
  'check 和 audit 可加 --lines，逐行核对声明、形成和同余。check --lines --out FILE.json 导出逐行证书。',
  'replay FILE.json --lines --source FILE.shir 从空表重放。--work N 取 1 至 100000000。',
  '--lines --compact 逐步核验连续弱化。check 与 replay 可加 --step N 读取第 N 个展开判断和前提。',
  '  node scripts/shirlean.mjs obstruction PAIR.shir [--max-axis K] [--width H] [--work N] [--out PROOF.json] [--json]',
  '  node scripts/shirlean.mjs separate PROOF.json --source PAIR.shir --out PREFIX [--work N] [--json]',
  'twist 判断正向配对、共同后继配对、正负记录的扭转等价或距离。回放须给出 --source。',
  'twist map nuLe、nuEq、distanceLe、distanceEq 判断逐项映射对最少未配数或距离的作用。',
  'recoverZero 从两个基本表达式恢复原式和每处使用的两个边界词。回放须给出 --source。',
  'faceComparison 比较两张表逐个有限深度强制的逆谱。separate 导出反例的左右原稿和证书。',
  'faceSpectrum 判断完整分支逆谱，read 展开指定地址。回放须给出 --source。--work N 指定各阶段预算。',
  'spectrumTable 的 replay 必须给出 --source。检查、审计和回放可用 --work N 指定各阶段预算。',
  'wordLevel 的 replay 必须用 --source 指定独立原稿。',
  'allAxes 的 replay 必须用 --source 给出独立原稿。原稿首行确定判断方式。',
  '逆谱和逐地址判断沿用 check 与 replay。--json 的 status 指明所证结论，ok 表示核验成功。',
  '文件名 - 表示从标准输入读取。--out 新建文件。'
].join('\n');

function text(path,keepBOM=false) {
  if (path !== '-' && statSync(path).size > LIMITS.fileBytes) throw new Error('文件超过 8 MiB。');
  const bytes = readFileSync(path === '-' ? 0 : path);
  if (bytes.length > LIMITS.fileBytes) throw new Error('文件超过 8 MiB。');
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:keepBOM}).decode(bytes);
}

let isSpectrumTableSource;
function source(path) {
  const s=text(path).replace(/\r\n?/g,'\n');
  if (s.startsWith('\uFEFF') && (isAxisGoal(s.slice(1))||isTwistSource(s)||isZeroRecoverySource(s)||isSpectrumTableSource(s)||isFaceProgramSource(s)||isJudgmentSource(s))) throw new Error('原稿至多含一个开头的字节次序标记。');
  return s;
}
function tableProof(path) {
  const fd=path==='-'?0:openSync(path,'r');
  try {
    let length=0;
    const parts=[];
    while (length<=LIMITS.fileBytes) {
      const part=Buffer.allocUnsafe(Math.min(65536,LIMITS.fileBytes+1-length));
      const n=readSync(fd,part,0,part.length,null);
      if (!n) break;
      length+=n; parts.push(part.subarray(0,n));
    }
    return Buffer.concat(parts,length);
  } finally { if (path!=='-') closeSync(fd); }
}
function save(path, data) {
  writeFileSync(resolve(path),data,{encoding:'utf8',flag:'wx'});
}

async function lineCommand({command,file,original,options,json,out,compact,step}) {
  const playing=command==='replay';
  if (playing&&!original) throw new Error('逐行证书需要 --source 给出独立原稿。');
  if (original==='-'&&file==='-') throw new Error('原稿与证书不能同时从标准输入读取。');
  if (options?.work===0) throw new Error('逐行核验的 work 须为 1 至 100000000 的整数。');
  const limits={lines:true,...options,...(compact?{compact:true}:{}),...(step?{step}:{})};
  const {lineFailure,replayLineProof}=await import('../src/shiros/apps/web/shirlean/proof-lines-program.mjs');
  const read=(path,proof=false)=>{
    const bytes=tableProof(path);
    if (bytes.length>LIMITS.fileBytes) return {status:'exhausted',message:'文件超过 8 MiB。'};
    let value;
    try { value=new TextDecoder('utf-8',{fatal:true,ignoreBOM:proof}).decode(bytes); }
    catch { return {status:'invalid',message:'文件须为 UTF-8 文本。'}; }
    if (!proof&&value.startsWith('\uFEFF')) return {status:'invalid',message:'原稿至多含一个开头的字节次序标记。'};
    return {value:proof?value:value.replace(/\r\n?/g,'\n')};
  };
  const given=read(playing?original:file);
  const problem=(e,stage)=>lineFailure(given.value,{status:e.status,issue:{stage,message:e.message}},playing?'replay':'check');
  let report;
  if (given.status) report=problem(given,'source');
  else if (playing) {
    const data=read(file,true);
    const verify=compact?(await import('../src/shiros/apps/web/shirlean/proof-lines-runs-program.mjs')).replayRunProof:replayLineProof;
    report=data.status?problem(data,'certificate'):verify(given.value,data.value,limits);
  } else {
    const checkLineProof=compact?(await import('../src/shiros/apps/web/shirlean/proof-lines-runs-check.mjs')).checkRunProof:
      (await import('../src/shiros/apps/web/shirlean/proof-lines-check.mjs')).checkLineProof;
    report=checkLineProof(given.value,limits);
    if (out&&report.ok) save(out,JSON.stringify(report.certificate));
  }
  if (!report.ok) {
    process.exitCode=['exhausted','error','unsupported'].includes(report.status)?2:1;
    if (json) console.log(JSON.stringify(report));
    else {
      const e=report.issue;
      console.error((e.stage==='source'&&playing?original:file)+':'+e.line+':'+e.column+' ['+report.status+'] '+e.message);
    }
  } else if (command==='audit') {
    const {describeBasis}=await import('../src/shiros/apps/web/shirlean/basis.mjs');
    console.log(json?JSON.stringify(report.basis):describeBasis(report.basis));
  } else if (report.step) {
    if (json) {
      const {ok,mode,status,judgment,compact,lineProof,step}=report;
      console.log(JSON.stringify({ok,mode,status,judgment,compact,lineProof,step}));
    } else {
      const {describeRunStep}=await import('../src/shiros/apps/web/shirlean/proof-lines-runs-view.mjs');
      console.log(describeRunStep(report.step));
    }
  } else if (json) console.log(JSON.stringify(report));
  else {
    const renderLineText=compact?(await import('../src/shiros/apps/web/shirlean/proof-lines-runs-view.mjs')).renderRunText:
      (await import('../src/shiros/apps/web/shirlean/proof-lines-display.mjs')).renderLineText;
    console.log((playing?'逐行证书已回放':'逐行核验通过')+' · '+report.claim);
    try { process.stdout.write(renderLineText(report.certificate)); }
    catch (e) {
      if (e?.status!=='exhausted') throw e;
      console.error('显示超限。可用 --json 输出核验结果和证书。');
      process.exitCode=2;
    }
  }
}


async function reductionCommand({command,file,original,out,options,json,forest}) {
  const playing=command==='replay'
  if(playing && !original)throw new Error('取面约化证书需要 --source 给出独立原稿。')
  if(playing && original==='-' && file==='-')throw new Error('证书和原稿不能同时从标准输入读取。')
  function read(path) {
    const raw=tableProof(path)
    if(raw.length>LIMITS.fileBytes)throw {status:'exhausted',message:'取面约化资料超过 8 MiB。'}
    try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw)}
    catch{throw {status:'invalid',message:'取面约化资料须用 UTF-8 编码。'}}
  }
  let report
  try {
    const source=read(playing?original:file)
    if(forest && playing) {
      const {replayForest}=await import('../src/shiros/apps/web/shirlean/forest-check.mjs')
      report=replayForest(source,read(file),options)
    } else if(forest) {
      const {checkForest}=await import('../src/shiros/apps/web/shirlean/forest-search.mjs')
      report=checkForest(source,options)
    } else if(playing) {
      const {replayReduction}=await import('../src/shiros/apps/web/shirlean/reduction-check.mjs')
      report=replayReduction(source,read(file),options)
    } else {
      const {checkReduction}=await import('../src/shiros/apps/web/shirlean/reduction-search.mjs')
      report=checkReduction(source,options)
    }
  } catch (e) {
    if(!e?.status)throw e
    report={ok:false,status:e.status,issue:{message:e.message}}
  }
  if(out && report.ok)save(out,JSON.stringify(report.certificate)+'\n')
  if(json)console.log(JSON.stringify(report))
  else if(!report.ok)console.error('['+report.status+'] '+report.issue.message+
    (report.detail ? ' '+JSON.stringify(report.detail):''))
  else if(report.status==='proved')console.log('已证明存在 '+report.steps+
    ' 步完整约化列，末项中名字出现 '+report.stats.leaves+' 次。')
  else if(report.forest)console.log('不存在恰好 '+report.steps+' 步的完整约化列。已核验 '+
    report.forest.rows+' 行和 '+report.forest.edges+' 个后继位置。')
  else {
    const why={below:'步数小于下界',above:'步数大于上界',gap:'步数与下界之差不是给定公差的倍数'}
    console.log('不存在恰好 '+report.steps+' 步的完整约化列。'+why[report.bounds.reason]+
      '。最少 '+report.bounds.lower+' 步，最多 '+report.bounds.upper+' 步。')
  }
  if(!report.ok)process.exitCode=report.status==='invalid'?1:2
}

function limitNumber(value,label,positive=false) {
  if (!/^(?:0|[1-9][0-9]{0,15})$/.test(value??'')||!Number.isSafeInteger(Number(value))||positive&&value==='0')
    throw new Error(label+(positive?' 需要正整数。':' 需要非负整数。'))
  return Number(value)
}
async function minimum({file,json,options,out,proof}){
  if(out&&proof&&resolve(out).toLowerCase()===resolve(proof).toLowerCase())throw new Error('候选稿和证书必须使用不同的文件。')
  if([out,proof].some(f=>f&&existsSync(f)))throw new Error('目标文件已存在，请另取文件名。')
  const {searchJudgmentMinimum}=await import('../src/shiros/apps/web/shirlean/judgment-minimum-check.mjs')
  const result=searchJudgmentMinimum(source(file),options)
  if(result.ok){
    if(out)save(out,result.candidate)
    if(proof)save(proof,JSON.stringify(result.certificate)+'\n')
  }
  if(json)console.log(JSON.stringify(result))
  else if(result.ok){
    console.log(result.summary)
    if(result.resource==='exhausted')console.error('已达计算上限。'+result.issue.message)
    if(!out)process.stdout.write(result.candidate+(result.candidate.endsWith('\n')?'':'\n'))
  }else console.error('['+result.status+'] '+result.issue.message)
  if(!result.ok)process.exitCode=['invalid','notDerivation'].includes(result.status)?1:2
  else if(result.status==='partial')process.exitCode=2
}

async function correspondence({command,file,original,target,proof,out,json,options,destination,axis}){
  const playing=command==='replay'
  if(playing&&!original)throw new Error('转换证书需要 --source 和 --target。')
  if([file,original,target].filter(x=>x==='-').length>1)throw new Error('至多一个文件从标准输入读取。')
  if(out&&proof&&resolve(out).toLowerCase()===resolve(proof).toLowerCase())throw new Error('转换稿和证书必须使用不同的文件。')
  if([out,proof].some(f=>f&&existsSync(f)))throw new Error('目标文件已存在，请另取文件名。')
  let r
  if(playing){
    const {verifyTranslation}=await import('../src/shiros/apps/web/shirlean/judgment-correspondence.mjs')
    r=verifyTranslation(source(original),source(target),text(file,true),options)
  }else{
    const {translateJudgments}=await import('../src/shiros/apps/web/shirlean/judgment-translate.mjs')
    r=translateJudgments(source(file),options,destination,axis)
    if(r.ok&&r.status==='proved'){
      if(out)save(out,r.target)
      if(proof)save(proof,JSON.stringify(r.certificate)+'\n')
    }
  }
  if(json)console.log(JSON.stringify(r))
  else if(!r.ok)console.error('['+r.status+'] '+r.issue.message)
  else if(r.failed)console.error(r.summary)
  else if(!playing&&!out)process.stdout.write(r.target)
  else console.log('转换核验通过 · '+r.from+' → '+r.to+(r.axis?'（第 '+r.axis+' 轴）':'')+' · '+r.before+' 个判断，补入 '+r.added+' 个判断。')
  if(!r.ok||r.failed)process.exitCode=r.failed||r.status==='invalid'?1:2
}

async function axisProgram({command,file,original,options,out,proof,at,json}){
  if(command==='expand'&&!original)throw new Error('展开推导需要 --source 给出独立目标。')
  if(file==='-'&&original==='-')throw new Error('原稿与证书不能同时从标准输入读取。')
  if(options?.work===0)throw new Error('work 应为 1 至 100000000 的整数。')
  if(out&&proof&&resolve(out).toLowerCase()===resolve(proof).toLowerCase())throw new Error('原稿和证书必须使用不同的文件。')
  if([out,proof].some(f=>f&&existsSync(f)))throw new Error('目标文件已存在，请另取文件名。')
  let r
  if(command==='construct'){
    const {checkAxisGoal}=await import('../src/shiros/apps/web/shirlean/single-axis-check.mjs')
    r=checkAxisGoal(source(file),options,at)
    if(r.ok&&out)save(out,JSON.stringify(r.certificate)+'\n')
  }else{
    const {materializeAxisConstruction}=await import('../src/shiros/apps/web/shirlean/single-axis-replay-v2.mjs')
    const v=materializeAxisConstruction(source(original),text(file,true),options)
    r=v.ok?{ok:true,status:'proved',judgment:'axis-expansion',expanded:v.expanded,record:v.record,
      summary:v.ordinaryReplay+'，共 '+v.positive.rows+' 个判断。'}:v
    if(r.ok){
      if(out)save(out,r.expanded)
      if(proof)save(proof,JSON.stringify(r.record)+'\n')
    }
  }
  if(json)console.log(JSON.stringify(r))
  else if(!r.ok)console.error('['+r.status+'] '+r.issue.message)
  else if(command==='expand'&&!out)process.stdout.write(r.expanded)
  else console.log(r.summary)
  if(!r.ok)process.exitCode=r.status==='invalid'?1:2
}

async function main([command, ...args]) {
  if (!command || command === '--help' || command === '-h') { console.log(help); return; }
  if (command === 'examples' && !args.length) {
    const {examples} = await import('../src/shiros/apps/web/shirlean/examples.mjs');
    for (const e of examples)
      console.log([e.id,e.ref,e.title,e.expectedIssue ? '预期 ' + e.expectedIssue : ''].join('\t').trim());
    const {catalog}=await import('../src/shiros/apps/web/shirlean/book-index.mjs');
    for (const e of catalog) console.log([e.id,e.targets.join(', '),e.title].join('\t'));
    return;
  }
  const file = args.shift();
  if (!file || !['check','audit','replay','example','format','translate','minimum','separate','obstruction','construct','expand'].includes(command)) throw new Error(help);
  let out,original,target,proof,options,destination,axis,at,requested,maxStates,maxAxis,width,json = false,lines = false,compact = false,reduction = false,forest = false,step;
  while (args.length) {
    const option = args.shift();
    if (option === '--out' && !out && args[0] && ['check','example','format','translate','minimum','separate','obstruction','construct','expand'].includes(command)) out = args.shift();
    else if (option === '--source' && !original && args[0] && ['replay','separate','expand'].includes(command)) original = args.shift();
    else if(option==='--at'&&at===undefined&&command==='construct')at=limitNumber(args.shift(),'--at')
    else if(option==='--axis'&&axis===undefined&&command==='translate')axis=limitNumber(args.shift(),'--axis',true)
    else if(option==='--max-axis'&&maxAxis===undefined&&command==='obstruction')maxAxis=limitNumber(args.shift(),'--max-axis',true)
    else if(option==='--width'&&width===undefined&&command==='obstruction')width=limitNumber(args.shift(),'--width',true)
    else if(option==='--bound'&&requested===undefined&&command==='minimum')requested=limitNumber(args.shift(),'--bound')
    else if(option==='--max-states'&&maxStates===undefined&&command==='minimum')maxStates=limitNumber(args.shift(),'--max-states')
    else if(option==='--to'&&destination===undefined&&args[0]&&command==='translate'){
      destination=args.shift()
      if(!['basic','direct','zero'].includes(destination))throw new Error('--to 需要 basic、direct 或 zero。')
    }
    else if (option==='--proof' && !proof && args[0] && ['translate','minimum','expand'].includes(command)) proof=args.shift();
    else if (option==='--target' && !target && args[0] && command==='replay') target=args.shift();
    else if (option==='--work' && !options && ['check','audit','replay','translate','minimum','separate','obstruction','construct','expand'].includes(command)) {
      const value=args.shift();
      if (!/^(?:0|[1-9][0-9]{0,8})$/.test(value??'') || Number(value)>100000000)
        throw new Error(command==='minimum'||command==='translate'?'work 应为 1 至 100000000 的整数。':'work 应为 0 至 100000000 的整数。');
      options={work:Number(value)};
    }
    else if (option==='--forest' && !forest && ['check','replay'].includes(command)) forest=true;
    else if (option==='--reduction' && !reduction && ['check','replay'].includes(command)) reduction=true;
    else if (option==='--compact' && !compact && ['check','audit','replay'].includes(command)) compact=true;
    else if (option==='--step' && step===undefined && ['check','replay'].includes(command)) {
      const value=args.shift();
      if (!/^[1-9][0-9]{0,15}$/.test(value??'') || !Number.isSafeInteger(Number(value))) throw new Error('判断号应为正整数。');
      step=Number(value);
    }
    else if (option==='--lines' && !lines && ['check','audit','replay'].includes(command)) lines = true;
    else if (option === '--json' && !json && ['check','audit','replay','translate','minimum','separate','obstruction','construct','expand'].includes(command)) json = true;
    else throw new Error(help);
  }
  if(command==='minimum'){
    const opts={...options}
    if(requested!==undefined)opts.bound=requested
    if(maxStates!==undefined)opts.maxStates=maxStates
    return minimum({file,json,options:opts,out,proof})
  }
  if (command==='translate'||target) {
    if(forest||reduction||lines||compact||step!==undefined)throw new Error('判断列转换须单独运行。');
    return correspondence({command,file,original,target,proof,out,json,options,destination,axis});
  }
  if (forest&&!reduction) throw new Error('森林核验需要 --reduction --forest。');
  if (reduction) {
    if (lines||compact||step!==undefined) throw new Error('取面约化与逐行核验需要分别运行。');
    return reductionCommand({command,file,original,out,options,json,forest});
  }
  if (compact&&!lines || step!==undefined&&!compact) throw new Error('压缩记录需要 --lines --compact。');
  if (lines) return lineCommand({command,file,original,options,json,out,compact,step});
  ({isSpectrumTableSource} = await import('../src/shiros/apps/web/shirlean/spectrum-table-source.mjs'));
  if(command==='construct'||command==='expand')return axisProgram({command,file,original,options,out,proof,at,json})
  if(command==='obstruction'){
    const {searchFaceDelaySource}=await import('../src/shiros/apps/web/shirlean/face-delay-check.mjs')
    const limits={...options}
    if(maxAxis!==undefined)limits.maxAxis=maxAxis
    if(width!==undefined)limits.width=width
    const answer=searchFaceDelaySource(source(file),limits)
    if(answer.ok&&out)save(out,JSON.stringify(answer.certificate))
    if(json)console.log(JSON.stringify(answer))
    else if(answer.ok)console.log(answer.summary+'\n'+answer.faceComparison.rule)
    else console.error('['+answer.status+'] '+answer.issue.message)
    if(!answer.ok)process.exitCode=answer.status==='invalid'?1:2
    return
  }
  if (command==='separate') {
    if(!original||(!out&&!json))throw new Error('separate 需要 --source 指定两表原稿，并用 --out 指定文件名前缀或用 --json 输出。')
    if(original==='-'&&file==='-')throw new Error('原稿与证书不能同时从标准输入读取。')
    const {separateFaceComparison}=await import('../src/shiros/apps/web/shirlean/face-comparison-export.mjs')
    const pair=separateFaceComparison(source(original),tableProof(file),options)
    if(!pair.ok){
      process.exitCode=pair.status==='invalid'?1:2
      if(json)console.log(JSON.stringify(pair))
      else console.error('['+pair.status+'] '+pair.issue.message)
      return
    }
    if(out){
      const files=['left','right'].flatMap(side=>[
        [out+'-'+side+'.shir',pair[side].source],
        [out+'-'+side+'.json',JSON.stringify(pair[side].certificate)+'\n']
      ])
      for(const [path] of files)if(existsSync(path))throw new Error('文件已存在。'+path)
      for(const [path,data] of files)save(path,data)
    }
    if(json)console.log(JSON.stringify(pair))
    else console.log('已导出深度 '+pair.height+' 的分离谱。左右两份原稿和证书已分别重放。')
    return
  }
  if (command === 'format') {
    const {formatSource} = await import('../src/shiros/apps/web/shirlean/printing.mjs');
    const code = formatSource(source(file));
    if (out) save(out,code);
    else process.stdout.write(code);
    return;
  }
  if (command === 'example') {
    const {examples} = await import('../src/shiros/apps/web/shirlean/examples.mjs');
    const example = examples.find(item => item.id === file);
    const e=example || (await import('../src/shiros/apps/web/shirlean/book-index.mjs')).catalog.find(x=>x.id===file);
    if (!e) throw new Error('没有该书例。请运行 examples 查看编号。');
    const code=example ? e.source+'\n' : e.source;
    if (out) save(out,code);
    else process.stdout.write(code);
    return;
  }
  let report;
  if (command === 'replay') {
    const {replay} = await import('../src/shiros/apps/web/shirlean/replay.mjs');
    const {isWordLevelSource} = await import('../src/shiros/apps/web/shirlean/word-level-source.mjs');
    const {isAllAxesSource} = await import('../src/shiros/apps/web/shirlean/all-axes-source.mjs');
    if (original==='-' && file==='-') throw new Error('原稿与证书不能同时从标准输入读取。');
    const given = original ? source(original) : undefined;
    if (options && !isAxisGoal(given)&&!isTwistSource(given)&&!isZeroRecoverySource(given)&&!isSpectrumTableSource(given)&&!isFaceProgramSource(given)&&!isJudgmentSource(given)) throw new Error('--work 仅用于 axis-goal、twist、recoverZero、spectrumTable、faceSpectrum、faceComparison 或 judgments。');
    if (isAxisGoal(given)||isJudgmentSource(given)) {
      report = replay(given,text(file,true),options);
      if (report.issue?.code==='translation') throw new Error('转换证书需要 --source FILE.shir 和 --target OTHER.shir。');
    }
    else if (isTwistSource(given)||isZeroRecoverySource(given)||isSpectrumTableSource(given)||isFaceProgramSource(given)) report = replay(given,tableProof(file),options);
    else if (isWordLevelSource(given)||isAllAxesSource(given)) report = replay(given,text(file,true));
    else {
      const cert = JSON.parse(text(file));
      if (cert?.format===AXIS_CERT||isAxisGoal(cert?.source))throw new Error('正轴推导需要 --source 给出独立目标。');
      if (cert?.format===JUDGMENTS || /^shirlean\.judgments\.minimum\/[12]$/.test(cert?.format) || isJudgmentSource(cert?.source))
        throw new Error('判断列证书需要 --source FILE.shir。');
      if (['shirlean.judgments.translation/1','shirlean.judgments.positive/1'].includes(cert?.format))
        throw new Error('转换证书需要 --source FILE.shir 和 --target OTHER.shir。');
      if (cert?.format==='shirlean.lines/4') throw new Error('连续弱化记录需要 --lines --compact 和 --source FILE.shir。');
      if (cert?.format==='shirlean.lines/3') throw new Error('逐行证书回放需要 --lines 和 --source FILE.shir。');
      if (isTwistSource(cert?.source) || (Array.isArray(cert?.answers)&&cert.answers.some(a=>a?.kind==='twist')))
        throw new Error('twist 证书需要 --source 给出独立原稿。');
      if (isZeroRecoverySource(cert?.source) || (Array.isArray(cert?.answers)&&cert.answers.some(a=>a?.kind==='zero-recovery')))
        throw new Error('恢复原式的证书需要 --source 给出独立原稿。');
      if (cert?.format==='shirlean.face-delay-obstruction/1' || isFaceProgramSource(cert?.source) || (Array.isArray(cert?.answers)&&cert.answers.some(a=>(a?.kind==='face-spectrum'||a?.kind==='face-profile'||a?.kind==='face-comparison'||a?.kind==='face-delay-obstruction'))))
        throw new Error('分支逆谱和两表比较的证书需要 --source 给出独立原稿。');
      if (isSpectrumTableSource(cert?.source) || (Array.isArray(cert?.answers)&&cert.answers.some(a=>a?.kind==='spectrum-table')))
        throw new Error('后续轴号表证书需要 --source 给出同一份独立原稿。');
      if (!original && isWordLevelSource(cert?.source))
        throw new Error('词呈示证书需要 --source 给出独立原稿。');
      if (!original && isAllAxesSource(cert?.source))
        throw new Error('指定项证书需要 --source 给出独立原稿。');
      report = replay(original ? given : cert?.source,cert);
    }
  } else {
    const {check} = await import('../src/shiros/apps/web/shirlean/index.mjs');
    const given=source(file);
    if (options && !isAxisGoal(given)&&!isTwistSource(given)&&!isZeroRecoverySource(given)&&!isSpectrumTableSource(given)&&!isFaceProgramSource(given)&&!isJudgmentSource(given)) throw new Error('--work 仅用于 axis-goal、twist、recoverZero、spectrumTable、faceSpectrum、faceComparison 或 judgments。');
    report = check(given,options);
    if (report.ok && out) save(out,JSON.stringify(report.certificate)+'\n');
  }
  if (command === 'audit' && report.ok) {
    const {describeBasis} = await import('../src/shiros/apps/web/shirlean/basis.mjs');
    console.log(json ? JSON.stringify(report.basis) : describeBasis(report.basis));
  }
  else if (json) console.log(JSON.stringify(report));
  else if (report.ok) {
    if(report.judgment==='judgment-minimum'){
      console.log('证书已回放 · '+report.summary)
      return
    }
    const {goals,conditions,steps,separated} = report.stats;
    if (report.judgment==='judgments') {
      console.log((command==='replay'?'证书已回放':'判断列已核验')+' · '+report.summary);
      for (const entry of report.basis[0].derivation) console.log(entry);
      return;
    }
    if (report.judgment==='axis-construction') {
      console.log((command==='replay'?'证书已回放':'推导已核验')+' · '+report.summary);
      return;
    }
    if (report.judgment==='twist') {
      console.log((command==='replay'?'证书已回放 · ':'')+report.claim);
      console.log(report.summary);
      const m=report.twist.map;
      if(m?.before){
        console.log('映射前的正列  '+JSON.stringify(m.L)+'  '+JSON.stringify(m.R));
        console.log('映射后的正列  '+JSON.stringify(m.M)+'  '+JSON.stringify(m.N));
      }
      console.log(report.twist.scope+report.twist.rule);
      return;
    }
    if (report.judgment==='zero-recovery') {
      const r=report.recovery;
      console.log((command==='replay'?'证书已回放':'已核验')+' · '+r.title);
      console.log(r.scope);
      console.log(report.summary);
      if(report.answer==='yes'){
        for(const z of r.zeros)console.log('位置 '+z.address+'  '+z.first+' / '+z.second);
      }else{
        console.log('第一表示  '+r.clash.first);
        console.log('第二表示  '+r.clash.second);
      }
      return;
    }
    if (report.judgment==='face-comparison'||report.judgment==='face-delay') {
      console.log((command==='replay'?'证书已回放':'已核验')+' · '+report.faceComparison.title)
      console.log(report.faceComparison.scope)
      console.log(report.summary)
      console.log(report.faceComparison.rule)
      if(report.answer==='no')console.log('separate 可导出两份使用同一逆谱的原稿和相应的证书。')
      return
    }
    if (report.judgment==='face-spectrum') {
      console.log((command==='replay'?'证书已回放':'已核验')+' · '+report.faceSpectrum.title);
      console.log(report.summary);
      console.log(report.faceSpectrum.rule);
      if(report.profile){
        console.log('左 / 右   0  1  2');
        report.profile.table.forEach((row,i)=>console.log('   '+i+'      '+row.join('  ')));
        for(const {i,j,answer,nodes} of report.profile.tests)
          console.log('  ('+i+', '+j+') · '+(answer==='yes'?'已证明':'呈示不足以推出')+' · '+nodes+' 个证书节点');
        return;
      }
      const path=report.certificate.answers[0].expansion;
      if(path)for(const [i,h] of path.heads.entries()){
        const axes=report.faceSpectrum.axes[i].map(([s,k])=>s+' '+k).join(', ');
        console.log('  '+i+' · '+axes+' · 主项 #'+h.main+' · 候选 #'+h.picks.join(', #')+' · '+h.cells.length+' 个位置');
      }
      return;
    }
    if (report.judgment==='spectrum-table') {
      console.log((command==='replay'?'证书已回放':'已核验')+' · '+report.spectrumTable.title);
      console.log(report.summary);
      if (report.spectrumTable.witness?.kind!=='projection')
        for (const step of report.spectrumTable.steps) console.log(step);
      return;
    }
    if (report.judgment==='word-level')
      console.log((command==='replay'?'证书已回放':'检查通过')+' · '+report.stats.branches+' 列 · '+report.stats.pairs+' 对词');
    else console.log((command === 'replay' ? '证书已回放' : goals ? '检查通过' : '呈示合法') +
      ' · ' + goals + ' 个判断 · ' + conditions + ' 条条件 · ' + steps + ' 步 · ' + separated + ' 次分离');
    if(report.judgment)console.log(report.summary);
    for (const row of report.rows) {
      if(row.co){
        console.log('L'+row.line+'  '+row.note);
        for(const [k,v] of row.co.items)console.log('  '+k+'  '+v);
        if(row.co.block)console.log(row.co.block.source);
        if(row.co.head)console.log(JSON.stringify(row.co.head));
        continue;
      }
      if (!['check','prove','show','compare','separate','apply','cylinder'].includes(row.kind) && !row.tree) continue;
      const scope = row.inTheorem ? row.scope + ' [' + row.conditionCount + ' 条条件]  ' : '';
      console.log('L' + row.line + '  ' + scope + row.note);
    }
  } else {
    const e = report.issue;
    console.error(file + ':' + e.line + ':' + e.column + ' [' + e.code + '] ' + e.message);
  }
  if (!report.ok) process.exitCode = ['exhausted','error','limit','unknown','unsupported'].includes(report.status || report.issue.code) ? 2 : 1;
}

try { await main(process.argv.slice(2)); }
catch (e) {
  console.error(e.code === 'EEXIST' ? '目标文件已存在，请另取文件名。' : e.message);
  process.exitCode = 2;
}
