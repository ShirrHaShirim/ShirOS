(() => {
  'use strict';
  const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
  const zh=()=>window.ShirosI18n?.language!=='en';
  const label=(cn,en)=>zh()?cn:en;
  const reasonLabels={privacy_omitted:['原文因隐私未收录，需核对','Original omitted for privacy; review required'],phone:['电话号码','Phone number'],email:['电子邮箱','Email address'],
    private_identifier:['私人身份标识','Private identifier'],owner_context:['本人或家庭隐私上下文','Owner or family context'],
    owner_private_field:['个人隐私字段','Owner-private field'],private_url_component:['网址含私人信息字段','Private information in URL'],
    uncertain_owner_context:['无法确认归属的个人信息','Uncertain ownership of personal information'],
    uncertain_text_encoding:['文本编码异常，需人工确认','Uncertain text encoding'],
    policy_instruction:['内容包含试图指挥审核的指令','Candidate contains reviewer instructions'],
    reviewer_unavailable_or_invalid:['本地 AI 不可用或结果无效','Local AI unavailable or invalid output'],
    reviewer_busy:['本地 AI 忙，请人工确认','Local AI busy'],uncertain_or_contradictory:['AI 结果不确定或矛盾','Uncertain or contradictory AI result']};
  const reasonText=reason=>`${reason.field}: ${reasonLabels[reason.rule]?label(...reasonLabels[reason.rule]):reason.rule}`;
  async function api(action,payload={}) {
    const token=sessionStorage.getItem('shiros-token');
    const response=await fetch(`/ui-api/content-review/${action}`,{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':token||''},body:JSON.stringify(payload)});
    const data=await response.json();if(!response.ok)throw new Error(data.error||'request.failed');return data;
  }
  document.addEventListener('shiros-content-review-settings',async event=>{
    const section=el('section','','desktop-settings-section content-review-settings');
    section.append(el('h3',label('内容隐私审核','Content privacy review')),
      el('p',label('保护个人姓名、联系方式、住址与家庭情况。关闭会跳过该库的内容隐私审核；凭据泄漏保护与访问权限始终生效。','Protect personal identity, contact, home and family information. Off skips content privacy review for that library; credential and access protections remain active.'),'desktop-settings-help'));
    const status=el('p','','desktop-settings-status');status.setAttribute('role','status');section.append(status);event.detail.container.append(section);
    try {
      let state=await api('settings');
      for(const library of ['art','memory']) {
        const row=el('div','','desktop-settings-row'),copy=el('strong',library==='art'?label('艺术库内容审核','ART LIBRARY CONTENT REVIEW'):label('一般记忆库内容审核','MEMORY LIBRARY CONTENT REVIEW'));
        const options=[['off','关闭','Off'],['manual','规则审核，需审交给我','Rules with manual review'],['local_ai','本地 Gemma 自动审核','Local Gemma auto review']]
          .map(([value,cn,en])=>({value,label:label(cn,en)}));
        const picker=window.ShirosReviewModePicker.create({library,label:copy.textContent,options,
          minWidth:245,align:'start',
          value:state.libraries[library].mode,disabled:!state.can_admin,onChange:async mode=>{
            picker.setDisabled(true);const previous=state.libraries[library];
            try{state=await api('set-mode',{library,mode,revision:previous.revision});picker.setValue(state.libraries[library].mode);status.textContent=label('已保存。已有待审项保持待审。','Saved. Existing pending items remain pending.');}
            catch(error){picker.setValue(previous.mode);status.textContent=label('保存失败，请重新打开设置。','Could not save. Reopen settings.');}
            finally{picker.setDisabled(!state.can_admin);}
          }});
        row.append(copy,picker.element);section.insertBefore(row,status);
      }
      section.append(el('p',label('Gemma 每项使用独立请求；无法判断、服务不可用或超时均进入待审，不自动删除或脱敏。','Gemma receives a fresh request for each item. Uncertainty, service failures and timeouts go to review without automatic deletion or redaction.'),'desktop-settings-note'));
    } catch(error){status.textContent=label('内容审核设置暂不可用。','Content review settings unavailable.');}
  });
  async function render(panel,item,onDone) {
    panel.replaceChildren();
    try {
      const data=await api('inspect',{id:item.id}),candidate=data.candidate;
      panel.append(el('h2',candidate.title),el('p',`${label('艺术库','Art library')} · ${candidate.domain} · ${candidate.action}`),
        el('p',`${label('对象','Object')}: ${candidate.object_id||label('新建','New')} · ${label('候选','Candidate')}: ${candidate.id}`));
      const reasons=el('ul');for(const reason of candidate.reasons)reasons.append(el('li',reasonText(reason)));panel.append(el('h3',label('触发原因','Reasons')),reasons);
      panel.append(el('p',`${candidate.reviewer.reviewer} · ${candidate.reviewer.model||'rules'} · ${candidate.reviewer.policy}`));
      for(const [key,cn,en] of [['before_state','已批准的原状态','Approved before state'],['delta','拟议字段变化','Proposed field delta']]){
        const details=el('details');details.open=true;details.append(el('summary',label(cn,en)),el('pre',JSON.stringify(candidate[key],null,2),'content-review-delta'));panel.append(details);
      }
      const actions=el('div','','review-commands'),status=el('p');status.setAttribute('role','status');
      for(const [action,cn,en] of [['reject','拒绝变更','Reject change'],['approve','批准此变更','Approve this change']]){
        const button=el('button',label(cn,en),action==='approve'?'primary-button':'secondary-button');button.type='button';button.onclick=async()=>{
          actions.querySelectorAll('button').forEach(n=>n.disabled=true);
          try{await api(action,{id:candidate.id,revision:candidate.revision});panel.replaceChildren();await onDone();}
          catch(error){status.textContent=error.message.includes('revision_conflict')?label('对象已变化，请重新检查并提交。','Object changed. Review and resubmit.'):label('操作失败，请刷新后重试。','Action failed. Refresh and retry.');actions.querySelectorAll('button').forEach(n=>n.disabled=false);}
        };actions.append(button);
      }
      panel.append(actions,status);
    } catch(error){panel.append(el('p',label('无法读取此待审项。','Could not read this candidate.')));}
  }
  function checkPending(data) {
    if (!data.review_required) return;
    const message=label('变更已送到待审页，尚未写入。','Change sent to Review; it has not been applied.');
    window.ShirosFeedback?.show(message,document.querySelector('dialog[open]')||document.body,'info');
    const host=document.querySelector('dialog[open]')||document.body;
    if(!host.querySelector('.content-review-open')){
      const open=el('button',label('打开待审页','Open Review'),'secondary-button content-review-open');open.type='button';
      open.onclick=()=>{document.querySelectorAll('dialog[open]').forEach(d=>d.close());open.remove();document.dispatchEvent(new CustomEvent('shiros-navigate',{detail:{view:'review'}}));};host.append(open);
    }
    throw Object.assign(new Error(message),{code:'content_review.pending',candidateId:data.candidate_id});
  }
  window.ShirosContentReview={render,checkPending,reasonText};
})();
