import {pathPasting,replayPath} from './path-pasting.mjs';
import {cycleTrace} from './cycle-grid-panel.mjs';

export function cyclePathPane(ctx){
  const {st,v,side,work,go,refresh}=ctx;
  const {row,kicker,h,para,minor,button,field,rule,table,note,panel,save,detail,range}=v;
  const s=st.path;
  const data=[['vertices','沿途端点'],['labels','各支箭的名字'],['target','目标顺序，填原位号']];
  const fields=data.map(([key,label])=>field(label,s[key].join(' ')));
  const parse=t=>{
    const parts=t.trim().split(/[\s，,]+/);
    if(!parts.every(x=>/^(?:0|[1-9]\d{0,14})$/.test(x)))throw Error('请用空格分开非负整数，每个编号至多 15 位。');
    return parts.map(Number);
  };
  function compute(){
    try{
      const [vertices,labels,target]=fields.map(({t})=>parse(t.value));
      pathPasting(vertices,labels,target);
      Object.assign(s,{vertices,labels,target,step:0});
      refresh();
    }catch(e){work.replaceChildren(note('请核对输入',e.message,'cy-warn'))}
  }
  function preset(labels,target,vertices=range(labels.length+1).map(i=>i%2)){
    Object.assign(s,{vertices,labels,target,step:0});
    refresh();
  }
  for(const {t} of fields){
    t.maxLength=4400;
    t.addEventListener('input',()=>{
      s.step=0;
      work.replaceChildren(note('输入已修改','选择「核对两条路」重新计算。'));
    });
  }
  side.append(kicker('SM56.8–11'),h('走过不同的接点'),
    minor('先写 n + 1 个端点，再给出 n 个名字。第 i 支箭从第 i 处走向下一处。最后填写原格号 0 至 n − 1 的一个排列。'),
    ...fields.map(({label})=>label),button('核对两条路',compute,'cy-primary cy-compute'),
    rule(),kicker('对照'),
    button('从两端各走一步',()=>preset(range(7),[0,5,4,3,2,1,6])),
    button('同名内格能调两处',()=>preset([0,1,2,3,4,1,6],[0,3,2,1,4,5,6])),
    button('端格重名却不能调',()=>preset([0,1,0,3,4],[0,3,2,1,4])),
    button('闭环长短不一',()=>preset(range(8),[0,3,4,5,1,2,6,7],[0,1,2,1,3,4,1,5,6])));
  const {vertices,labels,target}=s, r=pathPasting(vertices,labels,target);
  if(!r.formed){
    work.append(note('路径不能形成',r.firstBad.message,'cy-warn'));
    return;
  }
  work.append(panel('先查每个接点的进与出','01　实际端点',
    para('原路　'+vertices.map(t=>'a'+t).join(' → ')),
    para('目标　'+r.targetVertices.map(t=>'a'+t).join(' → ')),
    detail('逐支查看端点和名字',
      table(['原位','名字','源','靶'],labels.map((f,i)=>[i,'f'+f,'a'+vertices[i],'a'+vertices[i+1]])))));
  if(r.rows.length){
    const sign=x=>x===1?'偶':x===-1?'奇':'—';
    const rows=r.rows.map(x=>['a'+x.vertex,x.incoming.join(' '),x.sourceNext.join(' '),x.targetNext.join(' '),sign(x.sign),sign(x.adjustedSign)]);
    work.append(panel('一次方格只轮换一处的三种接续','02　相对排列',
      table(['接点','进入原位','原来随后','目标随后','相对','调整后'],rows),
      minor('每列按进入原位一一对应。首末固定，同名内箭若互换标记，会同时改变它两端的相对符号。'),
      ...r.components.map(x=>para('分量　'+x.vertices.map(t=>'a'+t).join('、')+'　'+(x.sign>0?'总差为偶':'总差为奇')))));
  }
  if(!r.reachable){
    work.append(note('没有方格路径',r.reason.message,'cy-warn'));
    return;
  }
  replayPath(vertices,labels,target,r.steps);
  const adjustment=r.flips.length?'先把目标中同名内箭的标记 '+r.flips.map(([x,y])=>x+' 与 '+y).join('、')+' 互换。':'无需调整同名标记。';
  work.append(note('存在方格路径',adjustment+'从原路走 '+r.forwardCount+' 步，从目标倒走 '+r.backwardCount+' 步，相遇于同一条路。'),
    cycleTrace(ctx,r,s,r.steps,()=>{
      st.proof={type:'path',r,axis:1};
      go('proof');
    }),row(button('保存两路记录',()=>save('PathPasting.json',r))));
}
