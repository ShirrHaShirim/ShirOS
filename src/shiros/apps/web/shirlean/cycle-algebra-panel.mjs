import {cycleArithmetic,cycleNumbers,replayCycleArithmetic} from './cycle-arithmetic.mjs';
import {cycleQuotients} from './cycle-quotient.mjs';

export function cycleAlgebraPane(ctx,numbers){
  const {v,st,side,work,go,refresh}=ctx, s=st.algebra;
  const {el,box,row,kicker,h,para,minor,rule,code,fmt,range,nums,button,select,note,
    formula,panel,detail,save,table,diagram,pathLine}=v;
  const g=s.u.length;
  function reset(u,w){
    s.u=u;s.v=w;s.at=0;s.slots=Array(u.length+1).fill('O');
    refresh();
  }
  const change=(a,k)=>x=>{s[a][k]=Number(x);refresh()};
  const setG=select('周长 g',nums(2,8),g,x=>{
    const changeSize=u=>range(+x).map(i=>u[i]??0);
    reset(changeSize(s.u),changeSize(s.v));
  });
  if(numbers){
    const c=cycleNumbers(g,s.a,s.b);
    side.append(kicker('SM54.9–15'),h('同一份填写的两种读法'),
      para('先让各处多走相同的周数。改动周长，观察哪一列的积也跟着改变。'),
      row(setG,select('周数 a',nums(0,9),s.a,x=>{s.a=+x;refresh()}),
        select('周数 b',nums(0,9),s.b,x=>{s.b=+x;refresh()})),
      diagram(c.u,0),minor('图中每支箭只算一步。从起点先走 '+c.a+' 周，再走一步。'),
      row(button('试零与三',()=>{s.a=0;s.b=3;refresh()}),
        button('试二与三',()=>{s.a=2;s.b=3;refresh()})),
      button('把这两列放进逐叶代入',()=>{
        s.u=c.u;s.v=c.v;s.slots=Array(g+1).fill('O');s.at=0;go('algebra');
      },'cy-primary'));
    const zero=c.a===0||c.b===0;
    work.append(panel('解出通常的和与积','01　各处多走几周',
      para('只走一步的 O 记作零。每个起点各多走一周的 S(O, …, O) 记作一。'),
      formula('u　'+fmt(c.u),'v　'+fmt(c.v),''),
      formula('逐格求和',fmt(c.sum),c.a+' + '+c.b+' = '+c.sum[0]),
      formula('逐叶代入 u * v',fmt(c.uv),'a + b + g a b'),
      formula('求解得到 w',fmt(c.w),c.a+' × '+c.b+' = '+c.c),
      detail('展开求解时用的两条等式',
        para('记 B(x) = S(x, O, …, O)。要找和，把 u、v 填在首尾，其余填 O。所得结果应当等于 B(u + v)。'),
        formula('B(u + v)',fmt(c.sum.map(x=>x+1)),''),
        para('再把未知的常列 w 连放 '+g+' 次，末位填 u + v。要求这一次的 S 与 B(u * v) 相等。'),
        formula('左边',fmt(c.lhs),''),formula('右边',fmt(c.rhs),''),
        para('各处去掉相同的 1 + a + b，得到 '+g+' 份未知周数，合计 '+(g*c.c)+' 周。'))),
      panel('保留代入乘法，合并读数相同的填写','02　每个名字共出现几次',
        para('记 D 为任一名字在整份填写中出现的次数。它比各起点多走的周数之和大一。'),
        formula('D(u) 与 D(v)',c.hu+' 与 '+c.hv,'D(O) = 1'),
        formula('读数之和',c.hu+' + '+c.hv+' = '+c.hsum[0],'用两轮相接求和'),
        formula('D(u * v)',c.hu+' × '+c.hv+' = '+c.huv,'逐叶代入'),
        minor('H(u) 是把 u 连放 g 次、末位填 O 的相接。H(u) 的每一格都等于 D(u)。将两组各 g 份 u、v 和末位的 O 依次接起，各格即为两个读数之和。')),
      note('只走一步，仍有实际的箭',zero?'在第一种读法中，零使新积为零。在第二种读法中，它的每个名字恰出现一次，换入后另一份填写保持原样。':'在常列里 O 是零，乘法由方程解出。按 D 取类后 O 是一，逐叶代入直接成为乘法。'));
    return;
  }
  const a=cycleArithmetic(s.u,s.v,s.slots);
  const cols=range(g),i=s.at, sw=a.words;
  const fieldRow=(tag,key)=>el('div','cy-vec',el('span','cy-vec-name',tag),
    ...cols.map(j=>el('label','cy-vec-cell',el('span','','a'+j),
      select(tag+' 从 a'+j+' 多走的周数',nums(0,9),s[key][j],change(key,j),true))));
  const slots=el('div','cy-vec cy-slots',...range(g+1).map(j=>el('label','cy-vec-cell',
    el('span','','第 '+(j+1)+' 位'),select('第 '+(j+1)+' 位填写',['O','F','G'],s.slots[j],x=>{s.slots[j]=x;refresh()},true))));
  side.append(kicker('SM54.1–8'),h('从每个起点走到下一处'),
    row(setG,select('查看起点',cols.map(j=>[j,'a'+j]),i,x=>{s.at=+x;refresh()})),
    diagram(s.u,i),minor('图中显示 F 的第 '+(i+1)+' 支。每一格填多走的整周数，零也要走一步。'),
    fieldRow('F','u'),fieldRow('G','v'),
    row(button('两处往返',()=>reset([1,0],[0,1])),
      button('各处一样',()=>reset([1,1,1],[0,2,0])),
      button('互换 F、G',()=>{[s.u,s.v]=[s.v,s.u];refresh()})),
    rule(),row(button('比较两种读法',()=>go('numbers'),'cy-primary'),
      button('保存逐字记录',()=>save('WholeCycle.json',replayCycleArithmetic(a)))));
  const groups=(x,y)=>sw[x][i].map(j=>sw[y][j].length);
  const run=(word)=>{
    const n=word.length;
    return button('查看 '+n+' 步的括号',()=>{
      Object.assign(st.source,{g,m:n,start:i,k:1,direction:'forward'});go('source');
    });
  };
  const name='a'+i+' 到 a'+((i+1)%g);
  const compact=word=>word.length<=16?[run(word)]:[minor('这支超过 16 步，逐字记录中保留全字。')];
  work.append(panel('把 G 换进 F 的每片叶','01　'+name,
    para('每个 f 都换成 G 从同一处出发的字。相邻的换入段用深浅两色区分。'),
    pathLine('F',sw.f[i]),pathLine('G',sw.h[i]),
    pathLine('F * G',sw.fg[i],groups('f','h')),pathLine('G * F',sw.gf[i],groups('h','f')),
    formula('F * G',fmt(a.turns.fg),'D = '+a.values.fg),
    formula('G * F',fmt(a.turns.gf),'D = '+a.values.fg),
    row(...compact(sw.fg[i]),minor(a.commute?'两种次序给出同一列。':'两种次序给出不同的列。'))),
    panel(g+' 个起点，最少用 '+(g+1)+' 份相接','02　从相接读分配',
      para('每份都在起点的下一处收尾。依次放入 '+(g+1)+' 份，才又停在起点的下一处。O 表示各处只走一步。'),
      slots,pathLine('S',sw.s[i],s.slots.map((t,j)=>t==='O'?1:sw[t==='G'?'h':'f'][(i+j)%g].length)),
      formula('相接 S',fmt(a.turns.s),'D = '+a.values.s),
      formula('F * S',fmt(a.left.after),'先相接'),
      formula('各段先左乘 F',fmt(a.left.before),'再相接'),
      note(a.left.uniform?'这次左分配成立':'左分配在这里失败',
        a.left.uniform?'各起点的 F 走过同样多的周。改变某一格再试。':'F 的各格不全相同。更换相接的各份也无法补上差别。',a.left.uniform?'':'cy-warn'),
      detail('右乘 F 为什么能分配',
        para('每片叶的出发点都已固定。先分段换入，再相接，沿途每一步都与接完再换相同。'),
        formula('先接后换',fmt(a.right.after)),formula('先换后接',fmt(a.right.before)))),
    panel('要加哪条要求，才能认同 F 与 G','03　SM54.14 · SM57',
      para('对同一对输入分别只加一条要求，取满足要求的最小同余。最后一行还允许消去相接的一个位置。')));
  const q=cycleQuotients(a.u,a.v);
  for(const [key,label] of [['L','左分配'],['C','乘法交换'],['P','相接任意换序'],['D','左分配并可消去']]){
    const d=q[key];
    work.lastElementChild.append(detail(label+'　'+(d.same?'认同':'仍有区别'),para(d.why)));
  }
  work.lastElementChild.append(formula('D(F) 与 D(G)',a.D.join(' 与 ')),minor('换一对填写后，展开各行可看判据。'));
}
