/* Local appearance preference; no user-data transmission. */
(() => {
  const ui = window.ShirosI18n.message;
  'use strict';
  const themes=[['white',ui("浅色"),ui("白色 / 蓝色")],['graphite',ui("深色"),ui("黑色 / 白色")],['neumorphic',ui("新拟物"),ui("白色 / 黑色")]];
  const normalize=id=>themes.some(t=>t[0]===id)?id:'white';
  let active='white';try{active=normalize(localStorage.getItem('shiros-theme'));}catch(e){}
  const apply=id=>{active=normalize(id);document.documentElement.dataset.theme=active;try{localStorage.setItem('shiros-theme',active);}catch(e){}};
  document.documentElement.dataset.theme=active;
  let changed=0,writes=Promise.resolve();
  async function preference(value={}){
    const response=await fetch('/ui-api/preferences/theme',{method:'POST',headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token')||''},body:JSON.stringify(value)});
    if(!response.ok)throw new Error(ui("主题偏好未保存，请重试。"));
    return response.json();
  }

  document.addEventListener('DOMContentLoaded',()=>{
    const trigger=document.getElementById('desktop-settings-open');
    preference().then(saved=>{if(changed)return;if(saved.saved)apply(saved.theme);else if(active!=='white')writes=preference({theme:active});}).catch(()=>{window.ShirosI18n.attribute(trigger, 'title', ui("主题偏好读取失败，当前只使用本机缓存"));});
    function renderChoices(container, sub){
      const choices=document.createElement('div');choices.className='theme-choices';choices.setAttribute('role','radiogroup');window.ShirosI18n.attribute(choices, 'aria-label', ui("颜色主题"));container.append(choices);
      for(const [id,name,description] of themes){
        const button=document.createElement('button');button.type='button';button.dataset.palette=id;button.setAttribute('role','radio');button.setAttribute('aria-checked',String(active===id));
        const swatch=document.createElement('span');swatch.className='theme-swatch';const label=document.createElement('strong');window.ShirosI18n.text(label, name);const desc=document.createElement('small');window.ShirosI18n.text(desc, description);button.append(swatch,label,desc);
        button.addEventListener('click',()=>{changed++;apply(id);window.ShirosI18n.text(sub, ui("正在保存主题…"));writes=writes.catch(()=>{}).then(()=>preference({theme:id}));writes.then(()=>{if(active===id)window.ShirosI18n.text(sub, ui("主题已保存"));},error=>{window.ShirosI18n.text(sub, error.message);});for(const b of document.querySelectorAll('.theme-choices [data-palette]'))b.setAttribute('aria-checked',String(b.dataset.palette===id));});choices.append(button);
      }
    }
    document.addEventListener('shiros-theme-render',event=>renderChoices(event.detail.container,event.detail.status));

  });
})();
