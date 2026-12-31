/* Personal workspace: exact currency amounts and an auditable, scoped ledger. */
(() => {
  'use strict';
  const root=document.querySelector('#finance-view');if(!root)return;
  // Moving focus between archive filters must not automatically trigger another request.
  for (const bar of document.querySelectorAll('#personal-navigation, #people-filters, #report-filters, .journal-filters')) {
    bar.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const buttons = [...bar.querySelectorAll('button:not([disabled],[hidden])')];
      const at = buttons.indexOf(event.target);
      if (at < 0) return;
      const next = {ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: buttons.length - 1}[event.key];
      if (next === undefined) return;
      event.preventDefault();
      buttons[(next + buttons.length) % buttons.length].focus();
    });
  }
  // Apply navigation to the newly rendered days, including after a month change.
  const calendar = document.getElementById('personal-calendar');
  calendar?.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const days = [...calendar.querySelectorAll('button[data-day]:enabled')];
    const index = days.indexOf(event.target);
    if (index < 0) return;
    const next = {ArrowRight: index + 1, ArrowLeft: index - 1, ArrowUp: index - 7,
      ArrowDown: index + 7, Home: 0, End: days.length - 1}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    days[Math.min(days.length - 1, Math.max(0, next))].focus();
  });
  const localMonth=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');};
  let data=null,month=localMonth(),followMonth=true,account='',offset=0,sequence=0,controller,viewCleanup=()=>{};
  let expenseMode = false, expenseCategory = null, expenseApiAvailable = false;
  function picker(config) {
    const p = window.ShirosReviewModePicker.create({
      align: 'start',
      fitContent: true,
      minWidth: 180,
      maxWidth: 340,
      maxHeight: 280,
      menuClass: 'finance-menu',
      ...config,
    });
    p.element.classList.add('finance-select');
    return p;
  }
  function enhanceSelects(container){
    const disposers=[];
    for(const select of container.querySelectorAll('select')){
      let p;
      const rebuild=()=>{p?.destroy();p?.element.remove();p=picker({label:select.getAttribute('aria-label'),value:select.value,options:[...select.options].map(o=>({value:o.value,label:o.textContent})),onChange:value=>{select.value=value;select.dispatchEvent(new Event('change'));}});select.after(p.element);};
      select.hidden=true;rebuild();
      const sync=()=>p.setValue(select.value);select.addEventListener('change',sync);
      const observer=new MutationObserver(rebuild);observer.observe(select,{childList:true,subtree:true});
      const invalid=e=>{e.preventDefault();p.element.focus();};select.addEventListener('invalid',invalid);
      disposers.push(()=>{observer.disconnect();p.destroy();select.removeEventListener('change',sync);select.removeEventListener('invalid',invalid);});
    }
    const dispose=()=>disposers.forEach(run=>run());container.closest('dialog')?.addEventListener('close',dispose,{once:true});return dispose;
  }
  function monthControl(){
    const trigger=button(month?Number(month.slice(0,4))+'年'+Number(month.slice(5))+'月':'全部月份',open,'finance-month-trigger');trigger.setAttribute('aria-label','选择月份');trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-expanded','false');
    const menu=node('div',undefined,'finance-month-menu');menu.popover='auto';menu.setAttribute('role','dialog');menu.setAttribute('aria-label','选择年月');root.append(menu);
    menu.id = 'finance-month-menu';
    trigger.setAttribute('aria-controls', menu.id);
    let year=Number((month||localMonth()).slice(0,4));
    function choose(value){month=value;followMonth=value===localMonth();offset=0;menu.hidePopover();trigger.focus();load('.finance-month-trigger');}
    function paint(){menu.replaceChildren();const head=node('div',undefined,'finance-year-nav'),prev=button('‹',()=>{year=Math.max(1,year-1);paint();menu.querySelector('button').focus();},'finance-year-button'),next=button('›',()=>{year=Math.min(9999,year+1);paint();menu.querySelector('.finance-year-nav button:last-child').focus();},'finance-year-button');prev.setAttribute('aria-label','上一年');next.setAttribute('aria-label','下一年');head.append(prev,node('strong',year+'年'),next);menu.append(head);const grid=node('div',undefined,'finance-month-grid');for(let m=1;m<=12;m++){const value=String(year).padStart(4,'0')+'-'+String(m).padStart(2,'0'),b=button(m+'月',()=>choose(value),'finance-month-option');b.setAttribute('aria-pressed',String(value===month));grid.append(b);}menu.append(grid);const footer=node('footer');footer.append(button('全部月份',()=>choose(''),'finance-text-button'),button('本月',()=>choose(localMonth()),'finance-text-button'));menu.append(footer);}
    const place = () => {
      if (!menu.matches(':popover-open')) return;
      const anchor = trigger.getBoundingClientRect();
      const bounds = root.getBoundingClientRect();
      if (!anchor.width || anchor.bottom <= bounds.top || anchor.top >= bounds.bottom) {
        menu.hidePopover();
        return;
      }
      const margin = 12, gap = 8;
      const below = anchor.bottom + gap, above = anchor.top - gap - menu.offsetHeight;
      const maxTop = innerHeight - margin - menu.offsetHeight;
      const maxLeft = document.documentElement.clientWidth - margin - menu.offsetWidth;
      const top = below > maxTop && above >= margin ? above : below;
      menu.style.left = Math.max(margin, Math.min(anchor.left, maxLeft)) + 'px';
      menu.style.top = Math.max(margin, Math.min(top, maxTop)) + 'px';
    };
    let pointerWasOpen = false;
    trigger.addEventListener('pointerdown', () => { pointerWasOpen = menu.matches(':popover-open'); });
    trigger.addEventListener('keydown', () => { pointerWasOpen = false; });
    function open(){
      // A pointer press outside an auto-popover dismisses it before the click.
      const close = pointerWasOpen || menu.matches(':popover-open');
      pointerWasOpen = false;
      if(close){if(menu.matches(':popover-open'))menu.hidePopover();return;}
      year=Number((month||localMonth()).slice(0,4));
      paint();
      menu.showPopover();
      place();
      trigger.setAttribute('aria-expanded','true');
      (menu.querySelector('[aria-pressed=true]') || menu.querySelector('.finance-month-option')).focus();
    }
    const stopPositioning = () => {
      window.removeEventListener('resize', place);
      root.removeEventListener('scroll', place);
    };
    menu.addEventListener('toggle', () => {
      const opened = menu.matches(':popover-open');
      trigger.setAttribute('aria-expanded', String(opened));
      if (!opened) return stopPositioning();
      window.addEventListener('resize', place);
      root.addEventListener('scroll', place);
    });
    menu.addEventListener('focusout', event => {
      if (event.relatedTarget && !menu.contains(event.relatedTarget) && menu.matches(':popover-open')) {
        menu.hidePopover();
      }
    });
    menu.addEventListener('keydown',e=>{
      if(e.key==='Escape'){e.preventDefault();menu.hidePopover();trigger.focus();return;}
      const months=[...menu.querySelectorAll('.finance-month-option')];
      const at=months.indexOf(e.target);
      if(at<0)return;
      const target={ArrowRight:at+1,ArrowLeft:at-1,ArrowUp:at-4,ArrowDown:at+4,Home:0,End:11}[e.key];
      if(target===undefined)return;
      e.preventDefault();
      months[(target+12)%12].focus();
    });
    return {trigger, stopPositioning};
  }
  const messages={
    'finance.revision_conflict':'记录已经更新，请刷新后重试。',
    'finance.invalid_precision':'金额的小数位数与所选币种不符。',
    'finance.account_has_balance':'账户仍有余额，请先处理余额再停用。',
    'finance.account_currency_locked':'账户已有流水，币种和开账日期需保持原值。',
    'finance.transfer_currency_mismatch':'转账的两个账户需使用相同币种。',
    'finance.account_archived':'此账户已停用。',
    'finance.future_date':'请选择今天或之前的日期。',
    'finance.before_opening':'流水日期不能早于账户的开账日期。',
    'finance.invalid_transaction':'请填写账户、有效金额和收支类型。',
    'finance.invalid_account':'请填写账户名称和类型。',
    'permission.denied':'当前连接没有财务编辑权限。',
  };
  const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
  const button=(label,run,cls='secondary-button')=>{const b=node('button',label,cls);b.type='button';b.onclick=()=>Promise.resolve().then(run).catch(error=>showError(error));return b;};
  const money=(value,currency)=>{const raw=String(value??'0'),negative=raw.startsWith('-'),parts=raw.replace(/^[-+]/,'').split('.'),digits=data?.currencies.find(x=>x.code===currency)?.digits??2;return (negative?'−':'')+currency+' '+parts[0].replace(/\B(?=(\d{3})+(?!\d))/g,',')+(digits?'.'+(parts[1]||'').padEnd(digits,'0').slice(0,digits):'');};
  async function api(action,payload={},signal){
    const response=await window.ShirosMotion.request('/ui-api/finance/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify(payload),signal});
    const result=await response.json();if(!response.ok)throw new Error(result.error||'request.failed');return result;
  }
  const errorText=error=>messages[error.message]||'操作未完成，请检查内容后重试。';
  function showError(error){if(error.name==='AbortError')return;let status=root.querySelector('.finance-message');if(!status){status=node('p','','finance-message');status.setAttribute('role','alert');root.prepend(status);}status.textContent=errorText(error);}
  function labelField(form,title,type='text',value=''){
    const label=node('label',undefined,'finance-field'),caption=node('span',title),input=node(type==='select'?'select':type==='textarea'?'textarea':'input');
    if(input.tagName==='INPUT')input.type=type;input.value=value??'';input.setAttribute('aria-label',title);label.append(caption,input);form.append(label);return input;
  }
  function options(input,rows,selected){for(const [value,label]of rows){const o=node('option',label);o.value=value;input.append(o);}if(selected!==undefined)input.value=selected;}
  function dialog(title){
    const d=node('dialog',undefined,'finance-dialog'),form=node('form'),head=node('header',undefined,'finance-dialog-heading');
    const close = button('×', () => d.close(), 'finance-close');
    close.setAttribute('aria-label', '关闭');
    d.setAttribute('aria-label', title);
    head.append(node('h2', title), close);
    form.append(head);d.append(form);document.body.append(d);d.addEventListener('close',()=>d.remove());return {d,form};
  }
  function submit(d,form,label,run){
    const error=node('p','','finance-form-error');error.setAttribute('role','alert');const footer=node('footer',undefined,'finance-dialog-footer'),save=node('button',label,'primary-button');save.type='submit';footer.append(button('取消',()=>d.close()),save);form.append(error,footer);
    form.onsubmit=async event=>{event.preventDefault();save.disabled=true;error.textContent='';try{await run();d.close();await load();}catch(e){error.textContent=errorText(e);}finally{save.disabled=false;}};enhanceSelects(form);d.showModal();
  }
  function accountForm(item=null,preset=null){
    const {d,form}=dialog(item?'编辑账户':'添加账户'),templates=node('div',undefined,'finance-templates');
    let template=item?.provider||preset?.key||'other';
    form.append(templates);
    const grid=node('div',undefined,'finance-form-grid');form.append(grid);
    const name=labelField(grid,'账户名称','text',item?.name||preset?.name||'');name.required=true;name.maxLength=100;
    const kind=labelField(grid,'账户类型','select');options(kind,[['cash','现金'],['bank','银行账户'],['debit','储蓄卡'],['credit','信用卡'],['wallet','电子钱包'],['other','其他']],item?.kind||preset?.kind||'other');
    const currency=labelField(grid,'币种','select');options(currency,data.currencies.map(c=>[c.code,c.name+' · '+c.code]),item?.currency||'CNY');
    const opening=labelField(grid,'期初净余额','number',item?.opening_balance||'0');opening.required=true;
    const opened=labelField(grid,'开账日期','date',item?.opened_on||data.today);opened.required=true;opened.max=data.today;
    const help=node('p','信用卡欠款填负数；期初余额不计入当月收入。','finance-help');form.append(help);
    const precision=()=>opening.step=data.currencies.find(c=>c.code===currency.value)?.digits===0?'1':'0.01';currency.onchange=precision;precision();
    if(!item){for(const row of data.templates){const b=button(row.name,()=>{template=row.key;name.value=row.key==='other'?'':row.name;kind.value=row.kind;kind.dispatchEvent(new Event('change'));for(const x of templates.children)x.setAttribute('aria-pressed',String(x===b));},'finance-template');b.dataset.template=row.key;b.setAttribute('aria-pressed',String(template===row.key));templates.append(b);}}
    submit(d,form,item?'保存账户':'创建账户',()=>api('account-save',{request_id:crypto.randomUUID(),...(item?{id:item.id,revision:item.revision}:{}),name:name.value.trim(),kind:kind.value,provider:template,currency:currency.value,opening_balance:opening.value,opened_on:opened.value}));
  }
  function transactionForm(item=null){
    const available=data.accounts.filter(a=>!a.archived);if(!available.length){accountForm();return;}
    const {d,form}=dialog(item?'编辑流水':'记一笔'),grid=node('div',undefined,'finance-form-grid');form.append(grid);
    const kind=labelField(grid,'类型','select');options(kind,[['expense','支出'],['income','收入'],['transfer','账户转账']],item?.kind||'expense');
    const date=labelField(grid,'发生日期','date',item?.occurred_on||data.today);date.required=true;date.max=data.today;
    const from=labelField(grid,'账户','select');options(from,available.map(a=>[a.id,a.name+' · '+a.currency]),item?.account_id||account||available[0].id);from.required=true;
    const amount=labelField(grid,'金额','number',item?.amount||'');amount.required=true;
    const to=labelField(grid,'转入账户','select');to.parentElement.hidden=true;
    const category=labelField(grid,'分类','text',item?.category||'');category.maxLength=80;
    const categoryBox=node('div',undefined,'finance-category-control');category.after(categoryBox);categoryBox.append(category);let categoryPicker;
    const counterparty=labelField(form,'交易对象','text',item?.counterparty||'');counterparty.maxLength=200;counterparty.placeholder='收款人、商户或付款人';
    category.addEventListener('input', () => categoryPicker?.setValue(category.value));
    d.addEventListener('close',()=>categoryPicker?.destroy(),{once:true});
    const note=labelField(form,'备注','textarea',item?.note||'');note.rows=3;note.maxLength=4000;
    const update=()=>{const current=available.find(a=>a.id===from.value);const integer=data.currencies.find(c=>c.code===current?.currency)?.digits===0;amount.step=integer?'1':'0.01';amount.min=amount.step;amount.setAttribute('aria-label','金额');to.replaceChildren();options(to,[['','选择转入账户'],...available.filter(a=>a.id!==from.value&&a.currency===current?.currency).map(a=>[a.id,a.name])],item?.destination_account_id||'');to.parentElement.hidden=kind.value!=='transfer';to.required=kind.value==='transfer';categoryBox.parentElement.hidden=kind.value==='transfer';categoryPicker?.destroy();categoryPicker?.element.remove();const catChoices=(data.categories[kind.value]||[]).map(c=>String(c||'').trim()).filter(Boolean);categoryPicker=picker({label:'选择分类',anchorElement:categoryBox,minWidth:0,fitContent:false,value:category.value,options:catChoices.map(c=>({value:c,label:c})),onChange:value=>{category.value=value;}});categoryPicker.element.classList.add('finance-category-picker');categoryBox.append(categoryPicker.element);};
    kind.onchange=update;from.onchange=update;update();
    submit(d,form,item?'保存流水':'保存记录',()=>api('transaction-save',{request_id:crypto.randomUUID(),...(item?{id:item.id,revision:item.revision}:{}),kind:kind.value,occurred_on:date.value,account_id:from.value,amount:amount.value,category:kind.value==='transfer'?'账户转账':category.value.trim(),note:note.value.trim(),counterparty:counterparty.value.trim(),destination_account_id:kind.value==='transfer'?to.value:null}));
  }
  function deleteTransaction(item){
    const {d,form}=dialog('删除这笔流水？');form.append(node('p',item.occurred_on+' · '+item.account_name+' · '+money(item.amount,item.currency)));form.append(node('p','余额和月度统计会随之更新。','finance-help'));
    submit(d,form,'删除流水',()=>api('transaction-delete',{id:item.id,revision:item.revision,request_id:crypto.randomUUID()}));
  }
  async function allRows(scope, signal) {
    const rows = [];
    do {
      const page = await api('transactions', {...scope, offset: rows.length, limit: 100}, signal);
      rows.push(...page.items);
      if (!page.items.length || rows.length >= page.total) return rows;
    } while (true);
  }
  function expenseParams() {
    return {kind: 'expense', ...(expenseCategory === null ? {} : {expense_category: expenseCategory})};
  }
  async function exportRows(){
    const scope = {month, account_id: account || null};
    const category = expenseCategory, legacy = expenseMode && !expenseApiAvailable;
    const items = await allRows({...scope, ...(expenseMode && !legacy ? expenseParams() : {})});
    const rows = legacy ? items.filter(row => row.kind === 'expense' && (category === null || row.category === category)) : items;
    const quote=value=>'"'+String(value??'').replaceAll('"','""')+'"';
    const csv=[['日期','类型','账户','转入账户','币种','金额','分类','交易对象','备注','ID'],...rows.map(r=>[r.occurred_on,r.kind,r.account_name,r.destination_name,r.currency,r.amount,r.category,r.counterparty,r.note,r.id])].map(row=>row.map(quote).join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'})),a=node('a');a.href=url;a.download='ShirOS-流水-'+(month||'全部')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function syncFinanceBreadcrumbs() {
    if (root.classList.contains('hidden')) return;
    const isExpense = expenseMode;
    const cat = expenseCategory;
    const crumbs = [
      { label: '个人', onClick: () => window.ShirosNavigation?.showView('personal') },
      {
        label: '财务',
        onClick: isExpense
          ? () => {
              expenseMode = false;
              expenseCategory = null;
              offset = 0;
              load();
            }
          : null,
      },
    ];
    if (isExpense) {
      crumbs.push({
        label: '支出分类',
        onClick: cat !== null
          ? () => {
              expenseCategory = null;
              offset = 0;
              load();
            }
          : null,
      });
      if (cat !== null) {
        crumbs.push({ label: cat || '未分类', raw: Boolean(cat) });
      }
    }
    window.ShirosNavigation?.setCrumbs(crumbs, {
      key: `view:finance:${isExpense ? 'expense' : 'all'}:${JSON.stringify(cat)}`,
      restore: async () => {
        expenseMode = isExpense;
        expenseCategory = cat;
        offset = 0;
        await window.ShirosNavigation.showView('finance', { restore: true });
      },
    });
  }
  function render(){
    viewCleanup();root.replaceChildren();
    syncFinanceBreadcrumbs();
    const heading=node('h1','财务','art-sr-only');root.append(heading);
    const actions=node('div',undefined,'finance-heading-actions');actions.append(button('添加账户',()=>accountForm()),button('＋ 记一笔',()=>transactionForm(),'primary-button'));
    const toolbar=node('div',undefined,'finance-toolbar'),{trigger: period, stopPositioning}=monthControl(),filter=labelField(toolbar,'账户','select');options(filter,[['','全部账户'],...data.accounts.filter(a=>!a.archived).map(a=>[a.id,a.name+' · '+a.currency])],account);toolbar.prepend(period);filter.onchange=()=>{account=filter.value;offset=0;load();};toolbar.append(button('导出流水',exportRows),button('刷新',load),actions);root.append(toolbar);
    const balances=node('div',undefined,'finance-balance-grid');for(const [currency,value]of Object.entries(data.balances)){const tile=node('article',undefined,'finance-balance');tile.append(node('span','账户余额 · '+currency),node('strong',money(value,currency)));balances.append(tile);}root.append(balances);
    const workspace=node('div',undefined,'finance-workspace'),main=node('section',undefined,'finance-ledger'),aside=node('aside',undefined,'finance-accounts');workspace.append(main,aside);root.append(workspace);
    const ledgerHeading=node('div',undefined,'finance-section-heading');ledgerHeading.append(node('h2',expenseMode?'支出明细':'收支流水'),node('span',data.total+' 笔','finance-caption'));main.append(ledgerHeading);
    const browse = node('div', undefined, 'finance-browse');
    for (const [mode, label] of [[false, '全部流水'], [true, '支出分类']]) {
      const tab = button(label, () => {
        if (expenseMode === mode) return;
        expenseMode = mode; expenseCategory = null; offset = 0;
        return load('.finance-browse > button[aria-pressed=true]');
      });
      tab.setAttribute('aria-pressed', String(mode === expenseMode)); browse.append(tab);
    }
    if (expenseMode) {
      const counts = new Map();
      for (const group of data.expense_groups)
        counts.set(group.category, (counts.get(group.category) || 0) + Number(group.count));
      const select = labelField(browse, '支出类别', 'select');
      const choices = [...counts].map(([cat, count]) => ['category:' + cat, (cat || '未分类') + ' · ' + count]);
      if (expenseCategory !== null && !counts.has(expenseCategory))
        choices.push(['category:' + expenseCategory, (expenseCategory || '未分类') + ' · 0']);
      options(select, [['all', '全部支出'], ...choices], expenseCategory === null ? 'all' : 'category:' + expenseCategory);
      select.onchange = () => {
        expenseCategory = select.value === 'all' ? null : select.value.slice(9);
        offset = 0; load();
      };
    }
    main.append(browse);
    const totals=node('div',undefined,'finance-month-totals');for(const row of data.totals){totals.append(node('span',(row.kind==='income'?'收入 ':'支出 ')+money(row.amount,row.currency),row.kind==='income'?'finance-income':'finance-expense'));}main.append(totals);
    const list=node('div',undefined,'finance-ledger-list');main.append(list);
    for(const row of data.items){const entry=node('article',undefined,'finance-entry'),copy=node('div',undefined,'finance-entry-copy'),top=node('div',undefined,'finance-entry-title');top.append(node('strong',row.category||({income:'收入',expense:'支出',transfer:'账户转账'})[row.kind]),node('time',row.occurred_on));copy.append(top,node('p',row.account_name+(row.destination_name?' → '+row.destination_name:'')+(row.counterparty?' · 对象：'+row.counterparty:'')+(row.note?' · '+row.note:'')));const value=node('strong',(row.kind==='income'?'+':row.kind==='expense'?'−':'')+money(row.amount,row.currency),row.kind==='income'?'finance-income':row.kind==='expense'?'finance-expense':'');const tools=node('div',undefined,'finance-entry-actions');tools.append(button('编辑',()=>transactionForm(row),'finance-text-button'),button('删除',()=>deleteTransaction(row),'finance-text-button'));entry.append(copy,value,tools);list.append(entry);}
    if(!data.items.length){const empty=node('div',undefined,'finance-empty');empty.append(node('span','＋','finance-empty-symbol'),node('h3',expenseMode?'当前范围没有支出':'开始记录每一笔收支'),node('p',data.accounts.length?'当前范围内还没有流水。':'先添加一个账户，再记入收支。'),button(data.accounts.length?'记一笔':'添加第一个账户',()=>data.accounts.length?transactionForm():accountForm()));list.append(empty);}
    const pages=node('div',undefined,'finance-pagination'),previous=button('上一页',()=>{offset=Math.max(0,offset-50);return load();}),next=button('下一页',()=>{offset+=50;return load();});previous.disabled=offset===0;next.disabled=offset+data.items.length>=data.total;pages.append(previous,node('span',(data.total?offset+1:0)+'–'+(offset+data.items.length)+' / '+data.total),next);if(data.total>50)main.append(pages);
    const accountsHeading=node('div',undefined,'finance-section-heading');accountsHeading.append(node('h2','我的账户'),button('＋',()=>accountForm(),'finance-text-button'));aside.append(accountsHeading);
    for(const a of data.accounts.filter(a=>!a.archived)){const card=node('article',undefined,'finance-account'),head=node('div',undefined,'finance-account-heading'),icon=node('span',(a.provider==='visa'?'V':a.provider==='unionpay'?'银':a.provider==='alipay'?'支':a.provider==='wechat'?'微':a.name.slice(0,1)),'finance-account-icon');head.append(icon,node('strong',a.name),button('编辑',()=>accountForm(a),'finance-text-button'));card.append(head,node('p',a.currency,'finance-caption'),node('strong',money(a.balance,a.currency),'finance-account-balance'));aside.append(card);}
    if(!data.accounts.length){const quick=node('div',undefined,'finance-account-presets');for(const template of data.templates.filter(t=>['cash','unionpay','visa','alipay','wechat','other'].includes(t.key)))quick.append(button(template.name,()=>accountForm(null,template),'finance-account-preset'));aside.append(node('p','选择常用类型，快速添加账户。','finance-help'),quick);}
    const removeSelects = enhanceSelects(root);
    viewCleanup = () => { stopPositioning(); removeSelects(); };
    if(!data.can_write){
      actions.replaceChildren(node('span','只读','finance-caption'));
      for(const button of workspace.querySelectorAll('.finance-entry-actions, .finance-accounts .finance-text-button, .finance-empty button, .finance-account-presets'))button.remove();
      const help=aside.querySelector('.finance-help');
      if(help)help.textContent='暂无账户。';
      const message=list.querySelector('.finance-empty');
      if(message)message.replaceChildren(node('p','当前范围没有流水。'));
    }
  }
  // Workbenches opened before the category API was added can still browse all matching pages.
  async function legacyExpenses(result, scope, signal) {
    const items = result.total <= result.items.length && !scope.offset ? result.items : await allRows({
      month: scope.month, account_id: scope.account_id
    }, signal);
    const expenses = items.filter(row => row.kind === 'expense');
    const counts = new Map(), totals = new Map();
    for (const row of expenses) counts.set(row.category, (counts.get(row.category) || 0) + 1);
    const filtered = expenses.filter(row => expenseCategory === null || row.category === expenseCategory);
    for (const row of filtered) {
      const [whole, fraction = ''] = String(row.amount).split('.');
      const units = BigInt(whole + fraction.padEnd(4, '0'));
      totals.set(row.currency, (totals.get(row.currency) || 0n) + units);
    }
    return {...result, expense_groups: [...counts].map(([category,count]) => ({category,count})),
      totals: [...totals].map(([currency, units]) => ({kind:'expense', currency,
        amount: String(units / 10000n) + '.' + String(units % 10000n).padStart(4,'0')})),
      total:filtered.length, items:filtered.slice(scope.offset, scope.offset + scope.limit)};
  }
  async function load(restoreFocus){
    if(root.classList.contains('hidden'))return;
    if(followMonth)month=localMonth();
    controller?.abort();controller=new AbortController();const current=++sequence;root.setAttribute('aria-busy','true');
    try {
      const scope = {month, account_id: account || null, offset, limit: 50};
      const signal = controller.signal;
      const params = expenseMode && expenseApiAvailable ? expenseParams() : expenseMode ? {kind:'expense'} : {};
      let result = await api('overview', {...scope, ...params}, signal);
      if (current !== sequence) return;
      expenseApiAvailable = Array.isArray(result.expense_groups);
      if (expenseMode && !expenseApiAvailable) result = await legacyExpenses(result, scope, signal);
      if (current !== sequence) return;
      if (offset && offset >= result.total) { offset = Math.max(0, Math.floor((result.total - 1) / 50) * 50); return load(); }
      const stillHere = root.contains(document.activeElement) && !root.classList.contains('hidden');
      data = result; render();
      if(stillHere && restoreFocus)root.querySelector(restoreFocus)?.focus({preventScroll:true});
    }
    catch(error){showError(error);}finally{if(current===sequence)root.removeAttribute('aria-busy');}
  }
  document.addEventListener('shiros-finance-open', event => {
    syncFinanceBreadcrumbs();
    const pending = load();
    event.waitUntil?.(pending);
  });
  const checkMonth=()=>{if(followMonth&&month!==localMonth()&&!root.classList.contains('hidden'))load();};
  window.addEventListener('focus',checkMonth);setInterval(checkMonth,60000);
})();
