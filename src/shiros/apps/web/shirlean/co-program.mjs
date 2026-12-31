// Bind the full user text to a prefix derivation and one *specific* judgment.
// The dispatcher contains no solver. Every reported claim is recovered here.
import {FORMAT,Issue,LIMITS,limit} from './core.mjs';
import {replay} from './elaborate.mjs';
import {copyJSON,shape} from './corule-compile.mjs';
import {verifyCoRules,verifyCoReading,verifyCoProgramReading} from './corule.mjs';
import {parseCoSource} from './co-syntax.mjs';
import {verifyTree} from './tree-certificate.mjs';
import {verifyRead,verifyPrefixes,verifyTransform,verifyReadingDecision} from './tree-transform-kernel.mjs';
import {formats} from './lazy-axis-data.mjs';
import {verifyAxisHead,verifyLazyAxis,verifyLazyAddress,verifyLazyObstruction} from './lazy-axis-verify.mjs';
import {verifyLiftPath,verifyLiftRule} from './lift-path-verify.mjs';
import {verifyMarkedHeight} from './marked-height-verify.mjs';

const scope={
  searchTree:['SM112.5、SM112.15','有限呈示强制指定逆谱'],
  coinduct:['SM113.7','规则可从根逐层展开'],
  readTree:['SM113.10','输入见证在指定地址的完整头部'],
  readPrefixes:['SM113.10','输入见证的共同前缀和各头部'],
  extract123:['SM113.11–12','由实际三相位见证取得的标准图'],
  transformTree:['SM115.2','沿指定子树取得的标准图'],
  decideReading:['SM115.2','指定入口有逐段读法'],
  axisHead:['SM114、SM116','返回界和平方条件保证当前轴的头部'],
  forceAxes:['SM116','呈示强制整个时钟谱'],
  chooseHeights:['SM120.27、SM120.35','存在逐地址选行，使每份赋值都有所得逆谱的见证'],
  liftSquare:['SM120.29–30','Ia 的一次平方等式保证逐位置传递轴号']
};
export const verdict=Object.freeze({proved:'已证明',refuted:'已证伪',insufficient:'呈示不足以推出',
  unknown:'尚未完成判定',limit:'超出资源上限',unsupported:'当前规则无法表达',invalid:'输入或证据有误'});
const canRead=new Set(['coinduct','forceAxes','chooseHeights','liftSquare']);
export function expectResult(r,p,local=false) {
  if(r?.ok)return r;
  const issue=r?.issue??{};
  const code=['limit','unknown','unsupported'].includes(r?.status)?r.status:issue.code || 'certificate';
  const at=local && issue.line ? issue:{line:p.line,column:1};
  let msg=issue.message||'没有取得可核验的证书';
  if(!local && p.kind==='coinduct') {
    const i=p.q.rules.findIndex(rule=>msg.includes(rule.name));
    if(i>=0)at.line=p.ruleLines[i];
  }
  throw new Issue(code,msg,at);
}
export function inputOf(p,certificate) {
  return {source:p.prefix,certificate,treeName:p.treeName};
}
export function coFailure(source,p,e,mode) {
  const issue={code:e instanceof Issue?e.code:e instanceof RangeError?'limit':'unknown',
    line:e?.line||p?.line||1,column:e?.column||1,
    message:e instanceof Issue?e.message:e instanceof RangeError?'运行环境容量不足。':'没有完成核验。'};
  const status=['unknown','limit','unsupported'].includes(issue.code)?issue.code:'invalid';
  const raw=typeof source==='string'?source.split(/\r\n?|\n/u)[issue.line-1]||'':'';
  return {ok:false,mode,status,issue,rows:[{kind:'error',state:'failed',line:issue.line,column:issue.column,
    raw,note:issue.message,checks:[],givens:[]}]};
}
function certificateItem(p,a,base) {
  const {kind,q,path,rule}=p;
  const c=a.proof, input=inputOf(p,base.certificate);
  switch(kind) {
    case 'searchTree':return verifyTree(q,c);
    case 'coinduct':return verifyCoRules(q,c);
    case 'readTree':return verifyRead(input,path,c);
    case 'readPrefixes':return verifyPrefixes(input,p.paths,c);
    case 'extract123':case 'transformTree':return verifyTransform(input,rule,c);
    case 'decideReading':return verifyReadingDecision(input,rule,c);
    case 'axisHead':return verifyAxisHead(q,c);
    case 'forceAxes':return c?.format===formats.denied?verifyLazyObstruction(q,c):verifyLazyAxis(q,c);
    case 'chooseHeights':return verifyMarkedHeight(q,c);
    case 'liftSquare':return verifyLiftRule(q,c);
    default:throw new Issue('unsupported','不支持的共归纳判断');
  }
}
function read(p,a,mode) {
  if(p.kind==='coinduct') {
    const verify=mode==='replay'?verifyCoProgramReading:verifyCoReading;
    return verify(p.q,a.proof,p.path,a.reading);
  }
  if(p.kind==='forceAxes')return verifyLazyAddress(p.q,a.proof,p.path,a.reading);
  return verifyLiftPath(p.q,a.proof,p.path,a.reading);
}
function conclusion(p,b,r,context) {
  const [ref,claim]=scope[p.kind],status=b.status;
  let prefix='';
  if(p.kind==='coinduct') {
    // The verified presentation and universal laws are independent premises.
    const given=context.conditions.length,laws=p.q.laws.length;
    const parts=[];
    if(given)parts.push(given+' 条呈示条件');
    if(laws)parts.push(laws+' 条全称条件');
    if(parts.length)prefix='在所列 '+parts.join('和 ')+'下，';
  }
  const title=prefix+claim;
  const detail={kind:p.kind,status,title,ref,items:[]};
  if(status==='proved' && (canRead.has(p.kind) || p.kind==='readTree')) {
    detail.namedAddress=!['coinduct','readTree'].includes(p.kind);
    detail.address=p.path.map(s=>detail.namedAddress?s.dir+'('+s.slot+')':'step('+s.side+', '+s.slot+')');
  }
  const add=(label,value)=>detail.items.push([label,String(value)]);
  const present=(label,s)=>detail.block={label,source:s};
  let note;
  switch(p.kind){
    case 'searchTree':
      if(status==='proved') {
        note='从第零状态可达的见证图已闭合。每个独立位置都已核对。';
        add('见证状态',b.graph.length);add('位置数',b.edges);
        present('已核验的见证图',b.tree);
      } else {
        note='部分模型在扩张后排除完整见证。其他实现仍可有见证。';
        add('部分模型大小',b.modelSize);add('根值',b.root);add('根的删除标号',b.rank);
        detail.ranks=b.certificate.ranks;
      }
      break;
    case 'coinduct':
      note=prefix?prefix+'规则对每个合法的有限地址给出相容头部。':'逐条代入和全部递归前提均已通过。';
      for(const t of b.sections)add(t.label,t.goals+' 个判断，'+t.steps+' 步');
      detail.head=r?.head;
      break;
    case 'readTree':
      note='按实际侧次序和位置读取。相同主项不会合并不同地址的记录。';
      add('所经状态',b.states.join(' → '));detail.head=b.head;break;
    case 'readPrefixes':
      note='同一前缀复用同一完整头部。';add('前缀',b.prefixes.length);add('实际状态',b.heads.length);
      add('各地址所在行',b.hits.join('，'));detail.head=b.heads[b.prefixes[b.hits[0]].head];break;
    case 'decideReading':case 'transformTree':case 'extract123':
      if(status==='refuted') {
        note='该入口没有指定规则允许的读法。这不排除另有标准逆。';
        add('入口',b.conclusion.main);add('排除标号',b.stats.rootRank);add('核对至面次',b.stats.maxDepth);
      } else {
        note='输出图逐项来自输入子树。已复核取面、候选、后继调用和输出图的原始推导。';
        add('输出状态',b.stats.states);add('最长读取段',b.stats.readDepth);
        present('可再次检查的标准图',b.output.source);
      }
      break;
    case 'axisHead':
      note=status==='proved'?'已核对该层的两个端点、所有修正及后继参数。':'存在满足当前条件而没有所求头部的实现。';
      add('当前轴',p.q.k);add('已知返回界',p.q.r);
      if(status==='proved')detail.head={main:p.q.r?1:0,sides:[b.certificate.side]};
      break;
    case 'forceAxes':
      if(status==='refuted'){
        note='在指定有限地址出现障碍，所给呈示不能强制整个谱。';
        const c=b.certificate;
        add('障碍地址',c.steps.map(s=>s.dir+'('+s.slot+')').join(' → ')||'根');
        add('所需轴',c.terminal.k);add('返回深度下界',c.terminal.r);
      } else if(status==='insufficient')note='只给出提升等式，不能保证根的平方。';
      else {
        note='逐行检查了所有时钟值上的不等式和各位置的后继界。';
        add('时钟状态',p.q.rule.states.length);detail.head=r?.certificate.heads.at(-1);
      }
      break;
    case 'chooseHeights':
      note=status==='proved'?'选择已在全部可达状态上闭合，且与赋值无关。':'对所给行表，逐项排除了每种选择。结论只涉及此表。';
      add('所用状态',b.certificate.entries.length);if(b.depth)add('排除深度',b.depth);
      detail.head=r?.head;break;
    case 'liftSquare':
      note='以主胞本身作双侧候选。当前第 k 轴的深度 j 处改用第 k+1−j 轴。';
      detail.head=r?.head;break;
  }
  if(r && p.explicit)add('已读地址长度',p.path.length);
  if(r?.certificate?.terms)add('沿途项数',r.certificate.terms.length);
  if(detail.head && p.kind!=='coinduct' && p.kind!=='readTree' && p.kind!=='readPrefixes')
    detail.terms=r?.certificate?.terms??b.certificate.terms;
  return {detail,note,ref,title};
}
function report(p,certificate,base,b,r,mode) {
  const basis=base.basis;
  const context=basis.find(x=>p.treeName ? ['tree','standard'].includes(x.kind) && x.name===p.treeName : x.kind==='program');
  const {detail,note,ref,title}=conclusion(p,b,r,context);
  const rows=base.rows;
  const status=b.status;
  const extra=p.q?.laws??[];
  const raw=p.source.split(/\r\n?|\n/u);
  for(let i=p.first;i<p.line;i++) {
    const text=raw[i-1].trim();
    if(!text || /^(?:\/\/|#|--)/u.test(text))continue;
    const law=p.lawLines.indexOf(i);
    rows.push({kind:'coLine',line:i,column:1,raw:text,checks:[],givens:law>=0?[text]:[],
      state:law>=0?'given':'declared',note:law>=0?'本行是对所有参数的额外条件。':'本行属于逆谱、规则或代换的声明。'});
  }
  const summary=verdict[status]+' · '+title;
  rows.push({kind:'coGoal',line:p.line,column:1,state:status,co:detail,note,raw:p.raw,statement:summary,givens:[],checks:[]});
  basis.push({kind:'coGoal',header:title,line:p.line,conditions:context?.conditions.slice()??[],aliases:extra.map((law,i)=>({text:raw[p.lawLines[i]-1],line:p.lawLines[i]})),
    calls:[],refs:[{id:ref,title}],result:summary,resultLine:p.line,goals:1,steps:b.steps||0,localLaws:extra.length});
  return {ok:true,mode,status,claim:title,judgment:p.kind,summary,rows,certificate,basis,
    stats:{...base.stats,conditions:base.stats.conditions+extra.length,goals:base.stats.goals+1,
      steps:base.stats.steps+(b.steps||0)}};
}
export function replayCoSource(source,input,mode='replay') {
  let p;
  try {
    p=parseCoSource(source);
    const certificate=copyJSON(input);
    shape(certificate,['format','source','answers'],'总证书');
    if(certificate.source!==source || certificate.format!==FORMAT || !Array.isArray(certificate.answers) ||
      certificate.answers.length!==2)throw new Issue('certificate','总证书没有绑定原文或缺少判断');
    const [prefix,a]=certificate.answers;
    const base=expectResult(replay(p.prefix,prefix),p,true);
    shape(a,canRead.has(p.kind)&&p.explicit?['kind','proof','reading']:['kind','proof'],'本行证书');
    if(a.kind!==p.kind)throw new Issue('certificate','所证判断与末行指令不同');
    const b=expectResult(certificateItem(p,a,base),p);
    let r;
    if(p.explicit && canRead.has(p.kind)){
      if(b.status!=='proved')throw new Issue('certificate','没有可供展开的已证规则');
      r=expectResult(read(p,a,mode),p);
      // Re-export only the verified current head, even for an older reading.
      if(mode==='replay' && p.kind==='coinduct')a.reading=copyJSON(r.head);
    }
    return report(p,certificate,base,b,r,mode);
  } catch(e) {
    if(mode==='replay' && e instanceof Issue && !['unknown','limit','unsupported'].includes(e.code))
      e=new Issue('certificate',e.message,e);
    return coFailure(source,p,e,mode);
  }
}
