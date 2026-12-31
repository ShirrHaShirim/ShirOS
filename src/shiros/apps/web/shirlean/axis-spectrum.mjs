// SM43.30a—d. Start at w0=z or I(sz). Each w(i+1) is a fresh arrow
// from wi to itself. The formulas here apply only to those towers.
// The word before the tail is finite. No truncation is called a proof
// of the tail. The optional generator writes out every address requested.
function fail(code,message){
  throw Object.assign(new (code==='limit'?RangeError:TypeError)(message),{code});
}
function validate(height,axes,closed){
  if(!Number.isSafeInteger(height)||height<0||height>1000000)
    fail('height','高度须是零至一百万之间的整数。');
  if(typeof closed!=='boolean'||!Array.isArray(axes)||!axes.length||axes.length>1000)
    fail('word','请指定起点和一至一千个轴号。');
  const copy=Array.from(axes);
  if(!copy.every(k=>Number.isSafeInteger(k)&&k>=1&&k<=1000000))
    fail('word','轴号须是一至一百万之间的整数。');
  return copy;
}

export function spectrumReport(height,axes,{closed=false}={}){
  const word=validate(height,axes,closed);
  const lines=[];
  let S=0,prior=null;
  for(const [index,k] of word.entries()){
    const i=index+1,e=k-i,U=height-e,L=U-S;
    let head=null,later=null;
    if(k===1){
      if(i===1&&!height&&!closed)head='独立名字的源和靶不同，不能在零层取第一轴反向候选。';
    }else if(L<0)head='至少一个位置要越过零层继续取面，连这一层的头部都没有。';
    else if(L===0&&!closed)head='有位置要在零层反向，两端仍为原名 z 的两个不同的面。';
    else if(U>0&&prior!==null&&e<=prior)head='取顶位置后遇到已被接合或提升占去的面。轴号减去步数须严格超过各个前值。';
    if(!head&&k>1&&L<2&&U>0)
      later='这一层可以填写，但有位置须在第一层取带逆的比较。其底面仍可读出类，无法再给全部位置下一层统一的头部。';
    lines.push({i,k,S,e,L,U,prior,head,later});
    prior=prior===null?e:Math.max(e,prior);
    S+=k-1;
  }
  const first=lines.find(t=>t.head||t.later);
  const extend=!first;
  const exists=extend||(!first.head&&first.i===word.length);
  const blocked=extend?null:first.i+Number(!first.head);
  return {height,closed,word,lines,exists,extend,blocked,reason:first?.head||first?.later||null};
}

// The least upper height test when the tower may start at I(sz).
// A single high axis may use b=0. Its height is isolated, not a lower
// bound valid for every greater height.
export function spectrumHeights(axes){
  const word=validate(0,axes,true);
  let first=0,S=0,prior=null,tail=0,valid=true;
  for(let i=1;i<=word.length;i++){
    const k=word[i-1],e=k-i;
    if(k>1){
      first++;
      if(prior!==null&&e<=prior)valid=false;
      tail=e+S;
    }
    prior=prior===null?e:Math.max(e,prior);
    S+=k-1;
  }
  if(!first)return {isolated:null,from:0};
  return {isolated:first===1&&tail>=0?tail:null,from:valid?tail+2:null};
}

export function spectrumSource(height,axes,options={}){
  return writeSource(height,axes,options);
}
export function graphSource(height,graph,depth,options={}){
  if(!Number.isSafeInteger(depth)||depth<1||depth>40)fail('limit','请指定一至四十层头部。');
  const info=graphReport(height,graph,{closed:options.closed??false});
  if(!info.ok)fail('absent',info.reason);
  return writeSource(height,Array(depth).fill(1),options,info);
}
function writeSource(height,axes,{closed=false,kind='M',trail=null}={},graph=null){
  if(kind!=='N'&&kind!=='M')fail('mode','请选择 M 或 N 扩表。');
  const report=graph||spectrumReport(height,axes,{closed}),word=graph?axes:report.word;
  if(!graph&&!report.exists)fail('absent',report.reason);
  if(height>40||word.length>40||word.some(k=>k>12))
    fail('limit','生成原稿只支持至高四十层、至多四十步和十二轴。');
  const all=trail===null;
  if(!all&&(!Array.isArray(trail)||trail.length!==word.length-1))fail('path','每次进入下一层，要指定一个实际位置。');
  if(!all&&!graph)for(let i=0;i<trail.length;i++){
    if(!Number.isSafeInteger(trail[i])||trail[i]<0||trail[i]>=4*word[i]-2)
      fail('path','指定的位置不在相应的两只筒中。');
  }
  const lines=['// SM43.30　在 Γ_'+kind+' 按声明次序填写。根的层数为 '+height+'。',
    (graph?'// SM45　按有限表逐处读出轴号，共 '+word.length+' 步。':'// 轴号依次为 '+word.join(', ')+'。')+(all?'各层列全所有位置。':'只沿选定的地址向下，但每个头部仍交齐两只筒。'),
    '// 每个 arrow 先核平行，另以所选扩表的读数复验。原稿只含指定的有限前段。',
    'let z = cell()'];
  const put=(name,rhs)=>{lines.push('let '+name+' = '+rhs);return name};
  const op=(f,x,j=1)=>j?f+'('+x+(j===1?'':', '+j)+')':x;
  const s=(x,j)=>op('source',x,j),t=(x,j)=>op('target',x,j),I=(x,j)=>op('identity',x,j);
  const comp=(a,b,k=1)=>'compose('+a+', '+b+(k===1?'':', axis='+k)+')';
  let count=0,uid=0;
  function arrow(u,v,key){
    lines.push('prove parallel('+u+', '+v+')');
    count++;
    return put(key||'a'+count,'arrow('+u+', '+v+')');
  }
  function short(x){return put('u'+(++uid),x)}
  let main=closed?put('w0',I(s('z'))):'z';
  for(let j=1;j<=height;j++)main=arrow(main,main,'w'+j);
  const root=main,heads=[];
  function fill(x,h,path,depth,row=0){
    const k=graph?graph.rows[row].k:word[depth],b=h-k+1;
    if(k>12)fail('limit','内核只接收至第十二轴的头部。');
    if(heads.length>=100||lines.length>=950)fail('limit','前段的分支太多。可改选一个地址，或缩短所列前段。');
    const label=path||'根';
    lines.push('','// '+label+'　主胞 '+x+'，所在层 '+h+'，本步沿第 '+k+' 轴。');
    let y;
    if(b===0){
      lines.push('prove '+s(x,k)+' == '+t(x,k));
      y=x;
    }else{
      const f=arrow(t(x,k),s(x,k));
      y=k===1?f:short(I(f,k-1));
    }
    lines.push('prove reverse('+x+', '+y+', axis='+k+')');
    const next=[],node={path,depth,h,k,b,x,y,next,row:graph?row:null};
    heads.push(node);
    for(const side of ['L','R']){
      const a=short(side==='L'?comp(y,x,k):comp(x,y,k));
      const z=short(I(side==='L'?s(x,k):t(x,k),k));
      let p=a,q=z;
      const slot=Array(2*k-1);
      for(let j=k-1;j>0;j--){
        const m=arrow(s(p,j),s(q,j));
        let u=arrow(t(p,j),t(q,j));
        if(b===1&&k>1&&j===k-1){
          // This is the last uniform level or a branching gate. The + position
          // cannot be given a first-axis successor.
          lines.push('// 本正位置按 SM43.27a 改用提升与比较的复合，不能紧接第一轴。');
          u=short(comp(I(t(q,j)),u));
        }
        slot[2*j-1]=m;slot[2*j]=u;
        p=short(comp(I(u,j-1),p,j));
        q=short(comp(q,I(m,j-1),j));
      }
      slot[0]=arrow(p,q);
      lines.push('cylinder('+a+', '+z+', ['+slot.join(', ')+'], axis='+k+')');
      for(let i=0;i<slot.length;i++){
        const j=Math.ceil(i/2);
        const key=side+j+(i?i%2?'−':'+':'');
        next.push({x:slot[i],h:h-j+1,slot:key,path:path?path+'/'+key:key});
      }
    }
    if(depth+1<word.length){
      if(!all&&(!Number.isInteger(trail[depth])||trail[depth]<0||trail[depth]>=next.length))
        fail('path','指定的位置不在相应的两只筒中。');
      for(let j=0;j<next.length;j++)if(all||j===trail[depth]){
        const child=next[j];
        fill(child.x,child.h,child.path,depth+1,graph?graph.rows[row].next[j]:0);
      }
    }
  }
  fill(root,height,'',0);
  const source=lines.join('\n')+'\n';
  if(source.length>65536||lines.length>=1000||source.replace(/^\/\/.*$/gm,'').match(/\w+|==|\S/g).length>12000)
    fail('limit','前段超出单份原稿尺寸。请缩小参数或只列一条地址。');
  return {source,kind,report,heads,root,count,all};
}

// SM45.7. In a tower of loops the only readable exceptional layer is
// b=1. In height zero the negative slot test is always false (SM46.9).
// Slots on each side are [top, 1-, 1+, ..., k-1-, k-1+].
function graphInput(graph){
  if(!Array.isArray(graph)||!graph.length||graph.length>2048)fail('limit','轴表需要一至 2048 行。');
  let edges=0;
  return graph.map(row=>{
    const k=row?.k, next=row?.next;
    if(!Number.isSafeInteger(k)||k<1||k>128||!Array.isArray(next)||next.length!==4*k-2)
      fail('graph','每行须给出 1 至 128 的轴号 k 和完整的 4k−2 个后继 next。');
    const ids=Array.from(next);
    if(ids.some(i=>!Number.isSafeInteger(i)||i<0||i>=graph.length))fail('graph','后继必须是从零起算的行号。');
    if((edges+=ids.length)>60000)fail('limit','轴表超过六万个位置。');
    return {k,next:ids};
  });
}
function slotDepth(idx,k){return Math.ceil((idx%(2*k-1))/2)}
function slotName(idx,k){
  const j=slotDepth(idx,k),left=idx<2*k-1;
  return (left?'L':'R')+j+(j?(idx%(2*k-1))%2?'−':'+':'');
}
export function graphReport(height,graph,{closed=false}={}){
  validate(height,[1],closed);
  const rows=graphInput(graph);
  const K=Math.max(...rows.map(x=>x.k)),cap=height+K;
  const states=[],seen=new Set();
  let edges=0;
  function add(q,H,B,parent,slot){
    H=Math.min(H,cap);
    const key=q+','+H+','+B;
    if(seen.has(key))return;
    if(states.length>=50000)fail('limit','轴表展开超过五万个状态，尚未判定。');
    seen.add(key);states.push({q,H,B,parent,slot});
  }
  add(0,height,height+1,-1,null);
  for(let i=0;i<states.length;i++){
    const {q,H,B}=states[i],{k,next}=rows[q],b=H-k+1;
    let reason;
    if(b<0)reason='轴号越过允许的最后一层。';
    else if(b===0&&!closed)reason='须在零层反向，但根的两个底面逐字不同。';
    else if(k>1&&b>0&&b>=B)reason='所查正层已经被先前的接合或提升占用。';
    else if(k>1&&b===1){
      if(!closed)reason='最深处丢失一支标准逆，且两个底面不同。';
      else if([2*k-2,4*k-3].some(t=>rows[next[t]].k!==3))
        reason='两侧最深正位置都必须指定第三轴。零层端点不允许把例外改到负位置。';
    }
    if(reason){
      const path=[];
      for(let t=i;t>0;t=states[t].parent)path.push(states[t].slot);
      return {height,closed,rows,ok:false,states:states.length,examined:i+1,reason,path:path.reverse(),q,H,B,k,b,cap};
    }
    if((edges+=next.length)>1000000)fail('limit','逐位置检查超过一百万次，尚未判定。');
    for(let s=0;s<next.length;s++)add(next[s],H+1-slotDepth(s,k),Math.min(B,b),i,slotName(s,k));
  }
  return {height,closed,rows,ok:true,states:states.length,examined:states.length,reason:null,path:null,cap};
}

// SM45.10–16. A cycle on a chosen branch, not one common axis per level.
// max=null means that no finite upper height is imposed if possible=true.
export function branchPeriod(axes){
  const word=validate(0,axes,true);
  const pos=word.flatMap((k,i)=>k>1?[i]:[]);
  if(!pos.length)return {word,possible:true,min:0,max:null,pairs:[],bad:null};
  const pairs=pos.map((i,j)=>{
    const m=pos[(j+1)%pos.length], K=word[i], L=word[m];
    const a=m+(m>i?0:word.length)-i-1;
    const ok=L>=2+a&&L<=K+a+1;
    return {index:i,K,L,a,ok,j:ok?K+a+1-L:null,c:L-a-2};
  });
  const bad=pairs.find(z=>!z.ok);
  if(bad)return {word,pairs,possible:false,min:null,max:null,bad};
  const min=word[pos[0]]-pos[0]-1;
  let sum=0,max=null;
  for(const u of pairs){
    if(!u.c){max=min+sum;break}
    sum+=u.c;
  }
  return {word,pairs,possible:true,min,max,bad:null};
}

// Compile a successful period to a finite table. Keep all positions of
// the chosen depth unless SM45.5 requires both positive slots to branch off.
export function branchGraph(axes,height){
  const period=branchPeriod(axes),{word,pairs,possible,min,max}=period;
  if(!possible)fail('absent','某对相邻的非一轴违反间隔条件。');
  if(height===undefined)height=min;
  validate(height,[1],true);
  if(height<min||max!==null&&height>max)fail('absent','根的层数不在这个周期允许的范围内。');
  if(!pairs.length)return {period,graph:[{k:1,next:[0,0]}],height,trail:[0]};
  if(word.some(k=>k>128))fail('limit','造具体选轴表时，轴号上限为 128。');
  const data=new Map(pairs.map(t=>[t.index,t]));
  const seen=new Map(),plan=[];
  let H=height,i=0,back,edges=0;
  for(;;){
    const key=i+','+H;
    if(seen.has(key)){back=seen.get(key);break}
    const k=word[i],b=H-k+1;
    seen.set(key,plan.length);
    if(plan.length>=2046||(edges+=4*k-2)>59988)fail('limit','所需行数过多，可只查周期判据。');
    let j=0;
    if(k>1){
      const z=data.get(i);
      j=z.j+Math.min(z.c,b);
    }
    if(j<0||j>=k||b<0)fail('graph','层数递推有误。');
    plan.push({k,j,exception:k>1&&b===1});
    H=H+1-j;i=(i+1)%word.length;
  }
  const end=plan.length;
  const graph=plan.map(({k,j,exception},idx)=>{
    const next=Array.from({length:4*k-2},(_,s)=>{
      if(exception&&(s===2*k-2||s===4*k-3))return end+1;
      if(slotDepth(s,k)===j)return idx+1<end?idx+1:back;
      return end;
    });
    return {k,next};
  });
  graph.push({k:1,next:[end,end]});
  if(plan.some(u=>u.exception))graph.push({k:3,next:Array(10).fill(end)});
  const checked=graphReport(height,graph,{closed:true});
  if(!checked.ok)fail('graph','构造出的轴表未通过逐位置检查。');
  return {height,period,graph,trail:plan.map(t=>t.j?2*t.j-1:0),back};
}
