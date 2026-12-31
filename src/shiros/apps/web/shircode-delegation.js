(() => {
  "use strict";
  const make=(tag,text,cls)=>{
    const e=document.createElement(tag);
    if(text)e.textContent=text;
    if(cls)e.className=cls;
    return e;
  };
  function show(host,event,send) {
    const {team:{reason,tasks},panel}=event;
    const top=make("div",null,"sc-team-head"),head=make("strong","申请子智能体");
    const count=make("input");count.type="number";count.min="1";count.max=String(tasks.length);count.value=count.max;
    count.setAttribute("aria-label","子智能体数量");
    top.append(head,make("span","数量"),count);
    const options=make("div",null,"sc-team-list"),actions=make("div",null,"sc-team-actions");
    const tip=make("small","使用当前模型和本轮资料，按配置的并发数执行。外接 API 会产生额外用量。");
    const start=make("button","启动"),skip=make("button","独立完成");
    skip.type=start.type="button";
    actions.append(skip,start);
    const checks=tasks.map((task,i)=>{
      const row=make("label"),check=make("input");
      row.dataset.index=i;check.type="checkbox";check.checked=true;
      row.append(check,make("span",task),make("small"));options.append(row);
      check.onchange=sync;
      return check;
    });
    let sending=false,settled=false;
    function sync(){
      const n=checks.filter(c=>c.checked).length;
      count.value=n;start.textContent="启动 "+n+" 个";start.disabled=n===0;
    }
    count.oninput=()=>{
      if(!count.validity.valid||!count.value)return;
      let diff=Number(count.value)-checks.filter(c=>c.checked).length;
      for(const c of diff<0?[...checks].reverse():checks){
        if(diff>0&&!c.checked){c.checked=true;diff--}
        if(diff<0&&c.checked){c.checked=false;diff++}
      }
      sync();
    };
    count.onchange=sync;
    async function decide(approved){
      if(sending||settled)return;
      sending=true;host.inert=true;
      const values=Object.fromEntries(checks.map((c,i)=>[String(i),c.checked]));
      try{
        if(!await send(approved?{kind:"answer",panel,values}:{kind:"skip",panel}))return;
        settled=true;
        if(!approved){host.replaceChildren(make("small","已跳过分工，由主模型继续。"));return}
        head.textContent="子智能体 · "+checks.filter(c=>c.checked).length;
        top.replaceChildren(head);
        for(const c of checks){
          const row=c.parentNode;
          if(!c.checked){row.remove();continue}
          c.remove();
          if(!row.dataset.state)row.lastElementChild.textContent="等待中";
        }
        tip.remove();actions.remove();
      }finally{sending=false;host.inert=false}
    }
    start.onclick=()=>decide(true);skip.onclick=()=>decide(false);
    host.replaceChildren(top,make("div",reason,"sc-team-reason"),options,tip,actions);
    sync();
  }
  function update(host,worker){
    const row=Array.from(host.querySelectorAll("[data-index]")).find(el=>el.dataset.index===String(worker.id));
    if(!row)return;
    row.dataset.state=worker.state;
    row.lastElementChild.textContent=({running:"进行中",done:"已完成",failed:"由主模型核对"})[worker.state]||"等待中";
  }
  window.ShirosDelegation={show,update};
})();
