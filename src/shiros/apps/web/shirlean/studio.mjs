import {isAxisGoal,WIRE as AXIS_CERT} from './single-axis-goal.mjs';
import {axisGoalDrafts} from './single-axis-view.mjs';
import {isTwistSource} from './twist-source.mjs';
import {twistDrafts} from './twist-view.mjs';
import {isZeroRecoverySource} from './zero-recovery-source.mjs';
import {recoveryDrafts} from './zero-recovery-view.mjs';
import {isJudgmentSource,JUDGMENTS} from './judgment-source.mjs';
import {judgmentTools} from './judgment-tools.mjs';
import {judgmentDrafts} from './judgment-drafts.mjs';
import {renderRunText} from './proof-lines-runs-view.mjs';
import {lineProofDrafts} from './proof-lines-drafts.mjs';
import {renderLineText} from './proof-lines-display.mjs';
import {isFaceProgramSource} from './face-spectrum-source.mjs';
import {profileSource} from './face-spectrum-profile-view.mjs';
import {faceComparisonDrafts,delayExample,fiveRows,terminalExample} from './face-comparison-drafts.mjs';
import {faceSpectrumDrafts} from './face-spectrum-drafts.mjs';
import {addressLabel} from './face-spectrum-report.mjs';
import {isSpectrumTableSource} from './spectrum-table-source.mjs';
import {spectrumTableDrafts} from './spectrum-table-drafts.mjs';
import {isWordLevelSource} from './word-level-source.mjs';
import {wordLevelDrafts} from './word-level-drafts.mjs';
import {allAxesDrafts} from './all-axes-drafts.mjs';
import {isAllAxesSource} from './all-axes-source.mjs';
import {lazyCommonCandidateDrafts} from './lazy-common-drafts.mjs';
import {commonCandidateDrafts,gradedCommonCandidateDrafts} from './common-candidate-drafts.mjs';
import {finiteExpDrafts} from './finite-exp-drafts.mjs';
import {orbitPresentationDrafts} from './orbit-presentation-drafts.mjs';
import {orbitInputDrafts} from './orbit-input-drafts.mjs';
import {orbitDrafts} from './orbit-drafts.mjs';
import {substitutionDraft,exponentDraft} from './finite-axis-drafts.mjs';
import { FORMAT, LIMITS } from './core.mjs';
import { examples } from './examples.mjs';
import { el, button, inspect } from './inspection.mjs';
import { editor } from './editor.mjs';
import { formatSource } from './printing.mjs';

const ROOT = 'shiros.shirlean.v1.';
const DRAFT = ROOT + 'draft.';
const safeName = name => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g,' ').trim().slice(0,80) || '未命名';
const normalize = s => s.replace(/^\uFEFF/u,'').replace(/\r\n?/g,'\n');

function download(name,text) {
  const url = URL.createObjectURL(new Blob([text],{type:'application/octet-stream'}));
  const link = document.createElement('a');
  link.href = url; link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),5000);
}

function readDrafts() {
  const docs = new Map(examples.map(e => [e.id,{...e,original:e.source}]));
  try {
    const keys = Object.keys(localStorage).filter(key => key.startsWith(DRAFT)).sort();
    for (const key of keys) {
      try {
        const {title,source} = JSON.parse(localStorage.getItem(key));
        if (typeof source !== 'string' || source.length > LIMITS.source || typeof title !== 'string') continue;
        const id = key.slice(DRAFT.length), example = docs.get(id);
        if (example) example.source = normalize(source);
        else if (id.startsWith('local-')) docs.set(id,{id,title:safeName(title),source:normalize(source)});
      } catch { /* Ignore an incomplete draft, keep the other documents. */ }
    }
  } catch { /* Session-only editing remains available. */ }
  return docs;
}

// The replayed report supplies both the line locations and the evidence.
// Never derive a judgment from the uploaded certificate in the view.
function recordEvidence(container, report, jump) {
  const {record, stats, rows} = report;
  const panel = el('details','disclosure');
  panel.classList.add('sl-record');
  const summary = el('summary');
  summary.append(el('span','','输入证据'),el('small','',
    stats.conditions+' 条呈示条件 · '+record.levels.length+' 个比较符号 · '+stats.steps+' 行主推导'));
  panel.append(summary);
  panel.open = true;
  const view = el('div','basis');
  if (record.levels.length)
    view.append(el('span','','最高级号 '+record.maxLevel+' · 目标级号 '+record.target));
  for (const r of rows) {
    if (r.kind === 'recordHeader' || r.judgment === 'eliminate') continue;
    const item = el('div','basis-item'), text = el('div');
    text.append(el('code','',r.raw));
    if (r.kind === 'recordSymbol' || r.kind === 'recordLine')
      text.append(el('span','scope',r.note));
    item.append(button('L'+r.line,() => jump(r.line,r.column),'link','定位到第 '+r.line+' 行'),text);
    view.append(item);
  }
  if (!view.childElementCount) view.append(el('span','','空呈示，比较指标表为空。'));
  panel.append(view);
  container.append(panel);
}

export function mount(panel) {
  const docs = readDrafts();
  const studio = el('section','studio'), toolbar = el('header','bar');
  const heading = el('div','wordmark'), picker = el('select','picker');
  const newDoc = button('新稿',() => create('未命名',''),'btn','新建独立稿件');
  const menu = el('details','file'), actions = el('div','actions');
  const run = button('检查',() => worker ? stop(true) : verify(),'run','检查整个呈示  Ctrl + Enter');
  const derive = button('逐行推导',()=>verify(undefined,true),'link','按基本规则核验并列出各步判断');
  derive.id='shirlean-derive-lines';
  const compactRun=button('压缩推导',()=>verify(undefined,true,true),'link','连续弱化合并存储，保留每个基本判断');
  compactRun.id='shirlean-compact-lines';
  const replay = button('回放',() => verify(report?.certificate,report?.judgment==='proof-lines',report?.compact===true),'btn','从空表逐步复核当前证书');
  const picked = el('input');
  picked.type = 'file'; picked.accept = '.shir,.json,.txt'; picked.hidden = true;
  const split = el('div','split'), left = el('section','left'), right = el('section','right');
  const leftHeading = el('header','paper-head'), title = el('input','title');
  title.type = 'text'; title.maxLength = 80; title.setAttribute('aria-label','稿件名称');
  const saved = el('span','saved'), hint = el('div','hint');
  const status = el('header','status'), output = el('div','inspector');
  status.setAttribute('role','status'); status.setAttribute('aria-live','polite');
  const notice = el('div','notice'); notice.setAttribute('role','alert'); notice.hidden = true;
  const edit = editor(changed,() => verify(),saveText);
  let worker = null, timer, report, current, expectMatching = false, disposed = false;
  let revision = 0, initial = examples[0].id;
  try { initial = localStorage.getItem(ROOT+'active') || initial; } catch {}
  picker.setAttribute('aria-label','书例与本机稿件');
  picker.id = 'shirlean-doc';
  run.id = 'shirlean-check';
  replay.id = 'shirlean-replay';
  studio.id = 'shirlean-studio';
  heading.append(el('strong','','ShirLean'),el('span','','箭胞演算'));
  const menuAction = (text,fn) => {
    const item = button(text,() => {menu.open = false;fn();},'action');
    item.setAttribute('role','menuitem');
    return item;
  };
  const translate = menuAction('转换到另一种演算',()=>verify(undefined,false,false,true));
  translate.id='shirlean-translate';
  const liftZero=menuAction('嵌入零阶扩充演算',()=>verify(undefined,false,false,'zero'));
  liftZero.id='shirlean-to-zero';
  const exportCert = menuAction('导出证书 .json',() => {
    if (report?.certificate) {
      const tag=report.judgment==='axis-construction'?'.axis':report.judgment==='twist'?'.twist':report.judgment==='zero-recovery'?'.recovery':report.judgment==='face-delay'?'.delay':report.judgment==='face-comparison'?'.comparison':'';
      download(safeName(current.title)+tag+'.shir.json',JSON.stringify(report.certificate));
    }
  });
  const exportLines=menuAction('导出逐行记录 .txt',()=>{
    if (!report?.ok || report.judgment!=='proof-lines') return;
    try {
      const text=report.compact?renderRunText(report.certificate):renderLineText(report.certificate);
      download(safeName(current.title)+(report.compact?'.compact.txt':'.lines.txt'),text);
    }
    catch(e){ tell(e?.status==='exhausted'?'记录超过文本显示容量。可导出完整 JSON 证书。':'生成文本时出错。'); }
  });
  const revert = menuAction('还原当前书例',() => {
    if (current.original === undefined || current.source === current.original) return;
    if (!window.confirm('用最初的书例替换本机修改？')) return;
    current.source = current.original; save(); open(current.id);
  });
  const remove = menuAction('删除本机稿件',() => {
    if (current.original !== undefined || !window.confirm('从本机删除「' + current.title + '」？')) return;
    try { localStorage.removeItem(DRAFT + current.id); } catch {}
    docs.delete(current.id);
    open(examples[0].id);
  });
  actions.append(menuAction('打开源码或证书…',() => pick(false)),menuAction('用文件核对当前稿…',() => pick(true)),
    menuAction('导出源码 .shir',saveText),exportCert,exportLines,translate,liftZero,menuAction('另存为代码稿',() => {
      try { create(current.title + ' - 代码',formatSource(edit.input.value)); }
      catch (e) {
        if(e.line)edit.error(e);
        tell((e.line?'第 '+e.line+' 行'+(e.column?' · 第 '+e.column+' 列':'')+'  ':'')+e.message);
      }
    }),
    menuAction('新建代换判定稿',() => create('代换与复合轴号',substitutionDraft)),
    menuAction('新建指数判定稿',() => create('指数与连通分支',exponentDraft)),
    ...lazyCommonCandidateDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    ...gradedCommonCandidateDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    ...commonCandidateDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    ...finiteExpDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    ...lineProofDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source,undefined,true))),
    ...judgmentDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    ...axisGoalDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    ...twistDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    ...recoveryDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    ...faceComparisonDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    ...faceSpectrumDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    ...spectrumTableDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    ...wordLevelDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    ...allAxesDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    ...orbitPresentationDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    ...orbitInputDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    ...orbitDrafts.map(d=>menuAction('新建'+d.title,()=>create(d.title,d.source))),
    revert,remove);
  actions.setAttribute('role','menu');
  const summary = el('summary','','文件');
  summary.setAttribute('aria-haspopup','menu');
  menu.append(summary,actions);
  let math = null;
  const mathButton = button('加乘',async () => {
    if (disposed) return;
    if (math) { math.open(); return; }
    mathButton.disabled = true;
    try {
      const {mathPanel} = await import('./math-panel.mjs');
      if (!disposed) {
        math = mathPanel(studio,create);
        math.open();
      }
    } catch (error) {
      if (!disposed) tell('未能打开加乘试算。' + error.message);
    } finally { mathButton.disabled = false; }
  },'btn','ShirMath · 两棵表达式的逐步比较');
  mathButton.id='shirlean-math';
  mathButton.setAttribute('aria-haspopup','dialog');
  let book,loading;
  const bookButton=button('书例',()=>showBook(),'btn','查找原稿与专项核验');
  bookButton.id='shirlean-book';bookButton.setAttribute('aria-haspopup','dialog');
  async function showBook(query=''){
    if(disposed)return;
    bookButton.disabled=true;
    try{
      if(!book){
        loading??=import('./book-panel.mjs');
        const {bookPanel}=await loading;
        if(disposed)return;
        book??=bookPanel(studio,create);
      }
      book.open(query);
    }catch(error){loading=null;if(!disposed)tell('未能打开书例。'+error.message)}
    finally{bookButton.disabled=false}
  }
  toolbar.append(heading,picker,newDoc,bookButton,mathButton,menu,picked,el('span','space'),replay,run);
  leftHeading.append(title,derive,compactRun,saved);
  left.append(leftHeading,edit.panel,hint);
  right.append(status,output);
  split.append(left,right);
  studio.append(toolbar,notice,split);
  panel.replaceChildren(studio);

  function refreshPicker() {
    const groups = [document.createElement('optgroup'),document.createElement('optgroup')];
    groups[0].label = '本机稿件'; groups[1].label = '书中示例';
    for (const doc of docs.values()) {
      const text = (doc.ref ? doc.ref + '  ' : '') + doc.title +
        (doc.original !== undefined && doc.original !== doc.source ? ' · 已改' : '');
      groups[doc.ref ? 1 : 0].append(new Option(text,doc.id));
    }
    picker.replaceChildren(...groups.filter(g => g.children.length));
    picker.value = current.id;
    revert.hidden = current.original === undefined;
    revert.disabled = current.original === current.source;
    remove.hidden = !revert.hidden;
  }
  function save() {
    try {
      localStorage.setItem(DRAFT + current.id,JSON.stringify({title:current.title,source:current.source}));
      saved.textContent = '已存本机';
    } catch {
      saved.textContent = '仅在本页';
      tell('本机存储不可用，请用“文件”导出源码。');
    }
  }
  function tell(text = '') { notice.hidden = !text; notice.textContent = text; }
  function saveText() { download(safeName(current.title)+'.shir',edit.input.value); }
  function update(state, label, summary = '') {
    status.dataset.state = state;
    delete status.dataset.judgment;
    delete status.dataset.record;
    delete status.dataset.axis;
    delete status.dataset.orbit;
    delete status.dataset.presentation;
    delete status.dataset.commonInput;
    delete status.dataset.lineProof;
    delete status.dataset.compact;
    delete status.dataset.spectrumTable;
    delete status.dataset.delayOutcome;
    delete status.dataset.axisGoal;
    delete status.dataset.twist;
    delete status.dataset.zeroRecovery;
    delete status.dataset.faceComparison;
    delete status.dataset.faceSpectrum;
    delete status.dataset.judgmentList;
    delete status.dataset.minimum;
    delete status.dataset.positive;
    delete status.dataset.wordLevel;
    delete status.dataset.allAxes;
    delete status.dataset.finiteExp;
    delete status.dataset.common;
    delete status.dataset.commonMode;
    status.replaceChildren(el('strong','',label),el('small','',summary));
    replay.disabled = exportCert.disabled = !report?.certificate || !!worker;
    const list=isJudgmentSource(edit.input.value);
    translate.hidden=!list;
    translate.textContent=report?.calculus==='zero'?'消去零阶复合':'转换到另一种演算';
    translate.title=translate.textContent;
    liftZero.hidden=!list||report?.calculus!=='basic';
    translate.disabled=!!worker||report?.judgment!=='judgments'||report.status!=='proved';
    liftZero.disabled=translate.disabled;
    derive.disabled=compactRun.disabled=!!worker||list||isAxisGoal(edit.input.value)||isTwistSource(edit.input.value)||isZeroRecoverySource(edit.input.value)||isFaceProgramSource(edit.input.value);
    exportLines.disabled=!report?.ok || report.judgment!=='proof-lines' || !!worker;
    run.textContent = worker ? '停止' : '检查';
    run.title = worker ? '停止本次检查' : '检查整个呈示  Ctrl + Enter';
  }
  function stop(cancelled = false) {
    clearTimeout(timer); worker?.terminate(); worker = null;
    if (cancelled) { report = null; update('idle','已停止'); inspect(output,null,edit.jump); }
  }
  function changed(source) {
    stop(); revision++; tell();
    current.source = source; save();
    revert.disabled = current.original === current.source;
    const selected = picker.selectedOptions[0];
    if (current.ref && selected) selected.textContent = current.ref + '  ' + current.title +
      (current.original !== source ? ' · 已改' : '');
    const wasCurrent = Boolean(report) || status.dataset.state !== 'idle';
    report = null;
    update('idle','待检查','Ctrl + Enter');
    if (wasCurrent) inspect(output,null,edit.jump);
  }
  function create(name,source,certificate,lines=false) {
    const id = 'local-' + Date.now() + '-' + (crypto.randomUUID?.() ||
      Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16)).join('-'));
    const used = new Set(Array.from(docs.values(),d => d.title));
    const base = safeName(name);
    let title = base;
    for (let n = 2; used.has(title); n++) title = base.slice(0,72) + ' ' + n;
    const doc = {id,source,title};
    docs.set(id,doc);
    open(id,certificate,lines);
    save();
    edit.input.focus({preventScroll:true});
  }
  function open(id,certificate,lines=false) {
    stop(); revision++; report = null; tell();
    current = docs.get(id) || docs.get(examples[0].id);
    try { localStorage.setItem(ROOT+'active',current.id); } catch {}
    title.value = current.title;
    title.readOnly = current.ref !== undefined;
    title.title = title.readOnly ? '书例名称' : '可在此修改本机稿件名称';
    saved.textContent = current.ref && current.original === current.source ? '书例' : '本机稿件';
    edit.load(current.source);
    refreshPicker();
    hint.replaceChildren(el('strong','',current.ref ? current.ref : '.shir'),
      el('span','',current.hint || '本机草稿随输入保存。Ctrl + S 导出源码，Ctrl + Enter 检查。'));
    if (current.source.trim() || certificate || lines) verify(certificate,lines);
    else { update('idle','新稿','Ctrl + Enter'); inspect(output,null,edit.jump,2); }
  }
  function followFace(path) {
    const info=report.faceSpectrum,lines=edit.input.value.split('\n')
    const next='read '+addressLabel(path)
    let start
    if(info.read){
      const {line,last}=info.read
      start=line
      for(let i=line-1;i<last;i++){
        const s=lines[i],indent=s.match(/^\s*/u)[0],tail=s.match(/(?:#|--|\/\/).*$/su)
        lines[i]=indent+(i===line-1?next:'')+(tail?(i===line-1?' ':'')+tail[0]:'')
      }
    }else{
      start=info.root.last+1
      lines.splice(start-1,0,next)
    }
    const value=lines.join('\n')
    if(value.length>LIMITS.source||lines.length>LIMITS.lines){
      tell('写入地址后将超过源码容量，已保留原稿。');return
    }
    edit.load(value);changed(value);edit.jump(start,1);verify()
  }
  function follow(row,path) {
    if(report?.ok&&report.certificate.source===edit.input.value&&report.rows.includes(row)){
      if(report.judgment==='axis-construction'&&path?.expandGoal){
        verify(report.certificate,false,false,false,{mode:'expand-goal'});return
      }
      if(report.judgment==='face-comparison'&&path?.delay){
        verify(undefined,false,false,false,{mode:'obstruction',options:path.delay});return
      }
      if(report.judgment==='face-delay'&&path?.finite){verify();return}
    }
    if(report?.ok&&report.certificate.source===delayExample&&edit.input.value===delayExample&&
        report.rows.includes(row)&&['face-comparison','face-delay'].includes(report.judgment)){
      if(path?.obstruction){verify(fiveRows());return}
      if(path?.terminal){
        const {h,i,side}=path.terminal
        if(!Number.isSafeInteger(h)||h<2||h>1000){tell('检验高度取 2 至 1000 的整数。');return}
        const s=terminalExample(h,i,side)
        if(s.length>LIMITS.source||s.split('\n').length>LIMITS.lines){
          tell('示例超过单篇原稿容量。请减小高度。');return
        }
        create((side==='left'?'九值表':'十四值表')+' - 高度 '+h+' - 末层右轴 '+(i+1),s)
        return
      }
    }
    if(report?.ok&&report.judgment==='face-comparison'&&report.answer==='no'&&
        report.certificate.source===edit.input.value&&report.rows.includes(row)&&
        ['left','right'].includes(path?.separation)){
      verify(report.certificate,false,false,false,{mode:'separate',side:path.separation})
      return
    }
    if(report?.ok&&report.judgment==='face-spectrum'&&report.certificate.source===edit.input.value){
      if(report.profile&&path?.profile){
        try{
          const next=profileSource(edit.input.value,...path.profile);
          create('根项测试谱 ('+path.profile.join(', ')+')',next);
        }catch(e){tell(e.message||'测试谱源码未生成。');}
        return;
      }
      followFace(path);return;
    }
    if(!report?.ok || report.certificate.source!==edit.input.value || !row.co?.address)return;
    const lines=edit.input.value.split('\n'),line=lines[row.line-1];
    const end=line.search(/\/\/|--|#/u);
    const before=(end<0?line:line.slice(0,end)).trimEnd();
    const next=before.replace(/\s+at\s+\[.*\]$/u,'')+' at ['+path.join(', ')+']';
    const text=next+line.slice(before.length);
    if(edit.input.value.length+text.length-line.length>LIMITS.source){
      tell('写入地址后超过源码长度上限。');return;
    }
    lines[row.line-1]=text;
    const updated=lines.join('\n');
    edit.load(updated);changed(updated);
    edit.jump(row.line,Math.max(1,next.length));verify();
  }
  function verify(certificate,lines=false,compact=false,convert=false,task) {
    stop(); tell();
    const source = edit.input.value, mode = task?.mode || (convert?'translate':certificate!=null ? 'replay' : 'check');
    const compactGoal=mode==='expand-goal'?report:null;
    const comparison=mode==='separate'||mode==='obstruction'?report:null;
    report = null;
    const fail = message => {
      stop(); update('failed','未完成');
      tell(message); inspect(output,null,edit.jump);
    };
    try { worker = new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'}); }
    catch { fail('无法启动本地检查器。请重新打开工作台。'); return; }
    const job = worker;
    update('busy',mode==='obstruction'?'查找无界证书…':mode==='separate'?'核验分离谱…':mode==='minimum'?'查找中…':convert||mode==='positive'?'转换中…':mode === 'replay' ? '回放中…' : '检查中…');
    output.replaceChildren();
    timer = setTimeout(() => { if (worker === job) fail('本次运行已超时，请缩小呈示后再试。'); },20000);
    job.onerror = () => { if (worker === job) fail('检查器加载或运行失败。'); };
    job.onmessage = ({data}) => {
      if (worker !== job || disposed || source !== edit.input.value) return;
      stop();
      if(compactGoal){
        if(data.ok){
          create(current.title+' - 判断列',data.expanded,data.record)
          return
        }
        const detail=data.issue?.message||'未能生成普通判断列。'
        data=compactGoal
        data.expansionIssue=detail
      }
      if(comparison&&mode==='obstruction'&&!data.ok){
        tell(data.issue?.message||'层数问题未完成判定。')
        const outcome=data.status
        data=comparison
        data.delaySearchStatus=outcome
        data.delaySearchError=outcome==='undetermined'?'在指定范围内未找到反证，预读层数是否有统一上界仍未判定。':outcome==='exhausted'?'查找层数反证时超出计算资源限制。':'未能完成层数检验。'
      }
      if(comparison&&mode==='separate'){
        if(data.ok&&data.status==='separated'){
          const part=data[task.side]
          create(current.title+(task.side==='left'?' - 左表见证':' - 右表删除记录'),part.source,part.certificate)
          return
        }
        tell(data.issue?.message||'未能生成分离谱原稿。')
        data=comparison
      }
      if(convert&&data.ok&&data.judgment==='judgment-translation'){
        const title=data.to==='zero'?'零阶扩充演算':data.to==='basic'?'基本演算':'直接引用演算';
        create(current.title+' - '+title,data.target,data.certificate.to);
        return;
      }
      if(convert&&!data.ok){fail(data.issue?.message||'未能完成转换。');return;}
      report = data;
      edit.error(report.issue);
      if(report.ok && report.judgment==='judgments'){
        const label=report.failed?'判断列未构成推导':'判断列构成推导';
        const scope=report.calculus==='zero'?'零阶扩充演算':report.calculus==='basic'?'基本演算':'直接引用演算';
        const count=report.failed?'首个失败判断 '+report.failed+'（L'+report.rows[report.failed-1].line+'）':report.stats.steps+' 个判断';
        const a=report.analysis;
        const replayNote=mode==='replay'?' · 证书已回放':'';
        if(a?.judgment==='judgment-minimum'){
          const caption=({minimum:'已证最短',partial:'已核验上下界',excluded:'已排除界内推导'})[a.status];
          const range=a.status==='minimum'?a.length:(a.excludedThrough+1)+'–'+a.length;
          update('ok',caption,scope+' · '+range+' 个判断'+replayNote);
          status.dataset.minimum=a.status;
        }else if(a?.judgment==='judgment-translation'){
          update('ok','正轴改写已核验','第 '+a.axis+' 轴 · '+a.before+' → '+a.after+' 个判断'+replayNote);
          status.dataset.positive=String(a.axis);
        }else update('ok',label,scope+' · '+count+replayNote);
        status.dataset.judgmentList=report.calculus;
        status.dataset.judgment=report.status;
      } else if(report.ok && report.judgment==='proof-lines') {
        const label=report.compact?(mode==='replay'?'压缩证书已回放':'压缩核验通过'):
          (mode==='replay'?'逐行证书已回放':'逐行核验通过');
        update('ok',label,report.claim);
        if(report.compact)status.dataset.compact='true';
        status.dataset.lineProof=report.status;
        status.dataset.judgment=report.status;
      } else if(report.ok && report.judgment==='axis-construction') {
        const v=report.construction
        update('ok','正轴推导已核验',v.rows+' 个判断 · '+v.blocks+' 段'+(mode==='replay'?' · 证书已回放':''))
        status.dataset.axisGoal=String(v.axis)
        status.dataset.judgment=report.status
      } else if(report.ok && report.judgment==='twist') {
        update('ok',report.claim,report.summary+(mode==='replay'?' · 证书已回放':''));
        status.dataset.twist=report.answer;
        status.dataset.judgment=report.status;
      } else if(report.ok && report.judgment==='zero-recovery') {
        const yes=report.answer==='yes',r=report.recovery;
        update('ok',yes?'已恢复原式':'没有共同原式',(yes?r.zeros.length+' 处零阶复合':'冲突位置 '+r.address)+(mode==='replay'?' · 证书已回放':''));
        status.dataset.zeroRecovery=report.answer;
        status.dataset.judgment=report.status;
      } else if(report.ok && report.judgment==='face-delay') {
        update('ok','预读层数无统一上界',report.stats.nodes+' 行 · 根行的秩为 '+report.faceComparison.rank+(mode==='replay'?' · 证书已回放':''));
        status.dataset.faceComparison='unbounded'
        status.dataset.judgment=report.status
      } else if(report.ok && report.judgment==='face-comparison') {
        const yes=report.answer==='yes',info=report.faceComparison;
        update('ok',yes?'已证明包含':'已证伪包含',(yes?'逐个有限深度':'分离深度 '+info.height)+(mode==='replay'?' · 证书已回放':''));
        status.dataset.faceComparison=report.answer;
        if(report.delaySearchStatus)status.dataset.delayOutcome=report.delaySearchStatus;
        status.dataset.judgment=report.status;
      } else if(report.ok && report.profile) {
        update('ok','分类已核验',report.claim+(mode==='replay'?' · 证书已回放':''));
        status.dataset.faceSpectrum='profile';
        status.dataset.judgment=report.status;
      } else if(report.ok && report.judgment==='face-spectrum') {
        const count=report.stats.nodes+(report.answer==='yes'?' 个见证节点':' 条删除记录');
        const address=report.stats.heads?' · '+report.stats.heads+' 个头部':'';
        update('ok',report.answer==='yes'?'已证明':'呈示不足以推出',count+address+(mode==='replay'?' · 证书已回放':''));
        status.dataset.faceSpectrum=report.answer;
        status.dataset.judgment=report.status;
      } else if(report.ok && report.judgment==='spectrum-table') {
        update('ok',mode==='replay'?'证书已回放':report.answer==='yes'?'有解':'无解',report.claim);
        status.dataset.spectrumTable=report.answer;
        status.dataset.judgment=report.status;
      } else if(report.ok && report.judgment==='word-level') {
        update('ok',mode==='replay'?'证书已回放':report.wordLevel.label,mode==='replay'?report.summary:report.claim);
        status.dataset.wordLevel=report.wordLevel.kind;
        status.dataset.judgment=report.status;
      } else if(report.ok && report.judgment==='all-axes') {
        update('ok',mode==='replay'?'证书已回放':report.allAxes.label,report.claim);
        status.dataset.allAxes=report.allAxes.kind;
        status.dataset.judgment=report.status;
      } else if(report.ok && report.judgment==='finite-exp') {
        update('ok',mode==='replay'?'证书已回放':report.finiteExp.label,report.claim);
        status.dataset.finiteExp=report.finiteExp.kind;
        status.dataset.judgment=report.status;
      } else if (report.ok && report.judgment==='common-candidate') {
        update('ok',mode==='replay'?'证书已回放':'构造已核验',report.claim);
        if(report.commonCandidate.lazy)status.dataset.commonInput='lazy';
        status.dataset.common=report.commonCandidate.operation;
        status.dataset.commonMode=report.commonCandidate.graded?'graded':'bottomless';
        status.dataset.judgment=report.status;
      } else if (report.ok && report.judgment==='orbit-presentation') {
        update('ok',mode==='replay'?'证书已回放':report.presentation.label,report.claim);
        status.dataset.presentation=report.presentation.mode;
        status.dataset.judgment=report.status;
      } else if (report.ok && (report.judgment==='orbit'||report.judgment==='orbit-input')) {
        update('ok',mode==='replay'?'证书已回放':report.orbit.label,report.claim);
        status.dataset.orbit=report.orbit.mode;
        status.dataset.judgment=report.status;
      } else if (report.ok) {
        const {goals,steps,conditions,separated} = report.stats;
        const {classified,excluded,witnesses,fills}=report.stats;
        const goal=report.judgment==='coinduct'?report.basis.at(-1):null;
        const conditional=goal && (goal.conditions.length>0 || goal.localLaws>0);
        const label=({proved:conditional?'有条件证明':'已证明',insufficient:'呈示不足以推出',refuted:report.judgment==='finite-axis'?'存在性已证伪':'已证伪'})[report.status];
        const text = mode==='replay'?'证书已回放':label|| (classified?'分类完成':goals?'检查通过':'呈示合法');
        const summary=[conditions+' 条条件',steps+' 步',classified?classified+' 类':null,
          fills?fills+' 组填写':null,witnesses?witnesses+' 次构箭':null,excluded?excluded+' 次排除':null,
          separated&&!classified?separated+' 次分离':null].filter(Boolean).join(' · ');
        const message=label?(mode==='replay'?label+' · ':'')+report.claim:summary;
        update('ok',text,message);
        if(conditional)status.lastElementChild.style.whiteSpace='normal';
        if(report.judgment==='eliminate')status.dataset.record=report.record.mode;
        if(report.judgment==='finite-axis')status.dataset.axis=report.finiteAxis.mode;
        if(report.status)status.dataset.judgment=report.status;
      } else {
        const {code, line,column,message} = report.issue;
        const axisLabel=['axis-construction','twist','zero-recovery','face-delay','face-comparison','face-spectrum','spectrum-table','word-level','all-axes','finite-exp','finite-axis','orbit','orbit-input','orbit-presentation','common-candidate'].includes(report.judgment) &&
          ({limit:'计算超限',unknown:'未完成',undetermined:'尚未判定',unsupported:'规则不支持',insufficient:'输入见证不足'})[code];
        const lineLabel=report.judgment==='proof-lines'&&
          ({exhausted:'逐行核验超限',unproved:'未得所求推导',unsupported:'逐行规则不适用',error:'未完成核验',
            invalid:code==='certificate'?'逐行证书未通过':'原稿未通过'})[report.status];
        const text = lineLabel || axisLabel || (report.issue.graded&&code==='unformed'?'项未形成':null) || ({unsupported:'规则无法表达',unknown:'尚未完成判定',unformed:'复合未形成', distinct:'同余不成立', equal:'已可推出同余',
          syntax:'语法错误', proof:'证明步骤有误', tree:'逆树未闭合', certificate:'证书未通过', limit:'达到上限',
          family:'通式有误',scan:'参数读取有误',filling:'未能列出填写',presentation:'呈示有误'})[code] || '检查未通过';
        update('failed',text,line ? '第 ' + line + ' 行 · 第 ' + column + ' 列' : '');
        if (report.judgment==='proof-lines') status.dataset.lineProof=report.status;
        if (!report.rows?.length) tell(message);
      }
      let tools;
      if(report.ok&&report.judgment==='judgments'&&report.status==='proved'){
        const verified=report,cert=verified.certificate;
        const original=cert.upper||cert.from||cert;
        const live=()=>!disposed&&report===verified&&source===edit.input.value;
        tools=judgmentTools(el,button,verified,
          task=>{if(live())verify(task.mode==='positive'?original:undefined,false,false,false,task)},
          (label,text,record)=>{if(live())create(current.title+' - '+label,text,record)},
          ()=>{if(live())exportCert.click()},edit.jump)
      }
      inspect(output,report,edit.jump,report.ok&&report.judgment==='proof-lines'&&!report.stats.goals?1:0,follow,tools);
      if (report.ok && report.judgment === 'eliminate') recordEvidence(output,report,edit.jump);
    };
    job.postMessage({source,mode,certificate,...task,...(convert==='zero'?{destination:'zero'}:{}),...(lines?{options:compact?{lines:true,compact:true}:{lines:true}}:{})});
  }
  function pick(matching) {
    expectMatching = matching;
    picked.accept = matching ? '.json' : '.shir,.txt,.json';
    picked.value = '';
    picked.click();
  }
  picked.onchange = async () => {
    const file = picked.files[0], before = ++revision, bind = expectMatching;
    if (!file) return;
    const needsSource=isAxisGoal(edit.input.value)||isTwistSource(edit.input.value)||isZeroRecoverySource(edit.input.value)||isFaceProgramSource(edit.input.value)||isJudgmentSource(edit.input.value)||isSpectrumTableSource(edit.input.value)||isAllAxesSource(edit.input.value)||isWordLevelSource(edit.input.value);
    const boundLines=bind&&report?.judgment==='proof-lines',boundCompact=boundLines&&report.compact===true;
    const boundAxes=bind&&needsSource;
    const axesFile=bind||/\.json$/i.test(file.name);
    if (axesFile) {
      stop(); report=null;
      update('idle','等待读取证书');
      inspect(output,null,edit.jump);
    }
    if (file.size > LIMITS.fileBytes) {
      if (axesFile) update('failed','计算超限');
      tell('文件超过 8 MiB。'); return;
    }
    try {
      const plainSource=!bind&&!/\.json$/i.test(file.name);
      const data = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
      if (disposed || revision !== before) return;
      // Send the original JSON text to the verifier before duplicate keys or
      // inexact integer lexemes can be silently changed by a generic decoder.
      if (boundLines) { verify(data,true,boundCompact); return; }
      if (boundAxes) { verify(data); return; }
      const cert = bind || /\.json$/i.test(file.name) ? JSON.parse(data.replace(/^\uFEFF/u,'')) : null;
      if (cert?.format===AXIS_CERT||isAxisGoal(cert?.source)) {
        update('idle','等待核对当前稿');
        tell('请先打开单名表的正轴目标原稿，再用“用文件核对当前稿”读取推导证书。');
        return;
      }
      if (cert?.format===JUDGMENTS || /^shirlean\.judgments\.(?:minimum|positive)\//.test(cert?.format)||isJudgmentSource(cert?.source)) {
        update('idle','等待核对当前稿');
        tell('请先打开独立的判断列原稿，再用“用文件核对当前稿”读取证书。');
        return;
      }
      if (cert?.format==='shirlean.lines/3'||cert?.format==='shirlean.lines/4') {
        if (bind) { verify(data,true,cert.format==='shirlean.lines/4'); return; }
        update('idle','等待核对当前稿');
        tell('请先打开独立的 .shir 原稿，再用“用文件核对当前稿”读取逐行证书。');
        return;
      }
      if ((bind || /\.json$/i.test(file.name)) && (cert?.format !== FORMAT || typeof cert?.source !== 'string'))
        throw new Error();
      if (isTwistSource(cert?.source) || (Array.isArray(cert?.answers)&&cert.answers.some(a=>a?.kind==='twist'))) {
        if (axesFile) update('idle','等待核对当前稿');
        tell('twist 证书需要独立原稿。请先打开 .shir 原稿，再用“用文件核对当前稿”。');
        return;
      }
      if (isZeroRecoverySource(cert?.source) || (Array.isArray(cert?.answers)&&cert.answers.some(a=>a?.kind==='zero-recovery'))) {
        if (axesFile) update('idle','等待核对当前稿');
        tell('恢复原式的证书需要独立原稿。请先打开 .shir 原稿，再用“用文件核对当前稿”。');
        return;
      }
      if (cert?.format==='shirlean.face-delay-obstruction/1' || isFaceProgramSource(cert?.source) || (Array.isArray(cert?.answers)&&cert.answers.some(a=>(a?.kind==='face-spectrum'||a?.kind==='face-profile'||a?.kind==='face-comparison'||a?.kind==='face-delay-obstruction')))) {
        if (axesFile) update('idle','等待核对当前稿');
        tell('分支逆谱和两表比较的证书须与独立原稿核对。请先打开 .shir 原稿，再用“用文件核对当前稿”。');
        return;
      }
      if (isSpectrumTableSource(cert?.source) || (Array.isArray(cert?.answers)&&cert.answers.some(a=>a?.kind==='spectrum-table'))) {
        if (axesFile) update('idle','等待核对当前稿');
        tell('后续轴号表证书须和独立原稿核对。请先打开 .shir 原稿，再用“用文件核对当前稿”。');
        return;
      }
      if (isWordLevelSource(cert?.source)) {
        if (axesFile) update('idle','等待核对当前稿');
        tell('词呈示证书须和独立原稿核对。请先打开 .shir 原稿，再用“用文件核对当前稿”。');
        return;
      }
      if (isAllAxesSource(cert?.source)) {
        if (axesFile) update('idle','等待核对当前稿');
        tell('指定项证书须和独立原稿核对。请先打开 .shir 原稿，再用“用文件核对当前稿”。');
        return;
      }
      if (bind) { verify(cert); return; }
      const source = normalize(cert ? cert.source : data);
      if (plainSource && source.startsWith('\uFEFF')) {
        tell('原稿至多含一个开头的字节次序标记。'); return;
      }
      if (source.length > LIMITS.source) { if(axesFile) update('failed','计算超限'); tell('源码超过 ' + LIMITS.source + ' 个字符。'); return; }
      if (cert && cert.source !== source) {
        update('failed','证书未通过');
        // A textarea normalizes CRLF. Never rewrite the signed input silently.
        tell('此证书的换行与编辑器不一致，请用命令行按原文回放。'); return;
      }
      create(file.name.replace(/(?:\.shir)?\.(?:json|txt)$|\.shir$/i,''),source,cert);
    } catch {
      if (disposed || revision!==before) return;
      if (axesFile) update('failed','证书未通过');
      tell('请打开 UTF-8 格式的 .shir 原稿或完整的 ShirLean JSON 证书。');
    }
  };
  title.onchange = () => {
    if (title.readOnly) return;
    current.title = title.value = safeName(title.value);
    save(); refreshPicker();
  };
  picker.onchange = () => open(picker.value);
  const dismiss = event => { if (!menu.contains(event.target)) menu.open = false; };
  document.addEventListener('pointerdown',dismiss);
  studio.onkeydown = event => {
    if (event.key === 'Escape' && menu.open) { menu.open = false; summary.focus(); }
  };
  open(initial);
  const localBook = document.body.hasAttribute('data-shirbook');
  const readHash = () => {
    try{ showBook(decodeURIComponent(location.hash.slice(1))) }
    catch { showBook() }
  };
  if(localBook){
    window.addEventListener('hashchange',readHash);
    if(location.hash||!localStorageActive())readHash();
  }
  function localStorageActive(){
    try{return Boolean(localStorage.getItem(ROOT+'opened'))}catch{return false}
  }
  if(localBook)try{localStorage.setItem(ROOT+'opened','1')}catch{}
  return () => { disposed = true;book?.dispose();math?.dispose();stop();window.removeEventListener('hashchange',readHash);document.removeEventListener('pointerdown',dismiss); };
}
