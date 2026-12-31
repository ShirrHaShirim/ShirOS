// Display only data already checked by the worker. A proof graph is read
// one row at a time, never unfolded to a potentially exponential term tree.
import {axisExpression} from './finite-axis-report.mjs';

export function finiteAxisView(body,report,{el,button,grid,group}) {
  const {bounds,components,finiteAxis}=report;
  const {evidence:data,refs,mode}=finiteAxis;
  const exp=mode.startsWith('exponent-');
  function table(title,head,n,read,open=true,intro='') {
    if(!n)return;
    const section=group(title,n+' 行'), size=20;
    section.classList.add('sl-axis-evidence');
    const page=el('div','axis-page');
    const nav=el('div','axis-nav');
    let start=0;
    const previous=button('上一页',()=>draw(start-size),'link',title+' · 上一页');
    const next=button('下一页',()=>draw(start+size),'link',title+' · 下一页');
    const info=el('span','scope');
    function draw(i) {
      start=i;
      const end=Math.min(start+size,n);
      page.replaceChildren(grid(head,Array.from({length:end-start},(_,j)=>read(start+j))));
      previous.disabled=!start;
      next.disabled=end===n;
      info.textContent=(start+1)+'–'+end+' / '+n;
    }
    draw(0);
    section.open=open;
    if(intro)section.append(el('p','aside',intro));
    if(n>size) {
      nav.append(previous,info,next);
      section.append(nav);
    }
    section.append(page);
    body.append(section);
  }
  if(data.rows?.length) {
    const names=components[data.component??0];
    const target=exp?refs.Y+' 第 '+(data.component+1)+' 支':refs.Y;
    table('名字像',[target+' 的名字',refs.X+' 中的表达式'],names.length,i=>[names[i],'#'+data.roots[i]]);
    table('表达式的构造',['编号','名字或运算'],data.rows.length,i=>['#'+i,axisExpression(data.rows[i])]);
  }
  if(exp) {
    const outcome=i=>data.exclusions?'无代换':i===data.component?'有代换':'证书未使用该支';
    table('目标的连通分支',['分支','名字','代换判定'],components.length,
      i=>[i+1,components[i].join(', '),outcome(i)]);
    if(data.exclusions)table('各分支的排除证据',['分支','检验结果'],data.exclusions.length,
      i=>[i+1,data.exclusions[i].label],false);
  }
  if(bounds.heights.length) {
    const title=exp?'各分支的代表高度界':'代表高度界';
    const intro='名字的高度为零。一次运算所得表达式的高度等于各输入高度的最大值加一。若有代换，可选取一组名字像，使其高度都不超过所列上界。';
    const label={F7:finiteAxis.limit===0?'无复合':'至多使用第一轴',U7:'一元目标',empty:'空表'};
    table(title,exp?['分支','判据','高度上界']:['判据','高度上界'],bounds.heights.length,i=>{
      const h=bounds.heights[i];
      return [...(exp?[i+1]:[]),label[h.kind],h.height];
    },false,intro);
  }
}
