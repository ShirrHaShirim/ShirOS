// SM43.12–15. Evaluate each declaration in the SM43 model from parsed
// ShirLean source. The caller must separately check and replay the source.
// Unlike axisTable this uses neither bitwise Number arithmetic nor raw terms.
// Every class has its OWN lower face, which can differ from the lower
// value's class. In particular, one must check both types of gluing.
export function auditExtension(statements,kind){
  let line=0,cost=0,previous=null,highest=0;
  function insist(ok,message,code='extension'){
    if(!ok)throw Object.assign(new Error('第 '+line+' 行　'+message),{code,line});
  }
  insist(['raw','free','M','N'].includes(kind),'扩表方式没有指定。');
  const restricted=kind==='M'||kind==='N';
  const env=new Map(),names=[],classes=new Map(),values=new Map(),low=new Map();
  function budget(count=1){
    cost+=count;
    insist(cost<=400000,'读数核对超过限额。','limit');
  }
  // Intern one class at a time. N forgets axes at every height, but
  // it keeps all lower classes. null is the absent readout, not zero.
  function row(below,pairs){
    budget(pairs.length);
    const a=new Map();
    for(let [mask,n] of pairs){
      if(kind==='N')mask=0n;
      a.set(mask,n+(a.get(mask)||0n));
    }
    const entries=[...a].sort(([x],[y])=>x<y?-1:x>y?1:0);
    const key=(below?.id||0)+'|'+entries.map(([x,n])=>x+'='+n).join(';');
    if(!classes.has(key))classes.set(key,{id:classes.size+1,below,entries});
    return classes.get(key);
  }
  const base=row(null,[[0n,1n]]);
  function liftClass(a){
    return a&&row(a,a.entries.map(([s,n])=>[s<<1n,n]));
  }
  function productClass(a,b,k){
    budget();
    if(!a||!b)return null;
    const lower=k===1?(a.below===b.below?a.below:null):productClass(a.below,b.below,k-1);
    if(!lower)return null;
    const bit=1n<<BigInt(k-1);
    return row(lower,[...a.entries,...b.entries].map(([s,n])=>[s|bit,n]));
  }
  function floor(h){
    if(!low.has(h))low.set(h,{h,id:h,mark:null,pi:h===0?base:null});
    return low.get(h);
  }
  function value(below,mark,pi){
    budget();
    const k=below.id+'|'+mark+'|'+(pi?.id||0);
    if(!values.has(k))values.set(k,{h:below.h+1,id:values.size+1,below,mark,pi});
    return values.get(k);
  }
  function up(a){
    return a.h<0?floor(a.h+1):value(a,0,liftClass(a.pi));
  }
  function down(a,n=1){
    while(n-->0)a=a.h>0?a.below:floor(a.h-1);
    return a;
  }
  function join(a,b,k){
    budget();
    insist(a.h===b.h&&down(a,k)===down(b,k),'复合两支的指定重面在赋值中不合。');
    if(k===0)return a;
    if(a.h<=0)return floor(a.h);
    if(k>a.h){
      let x=floor(0);
      for(let i=0;i<a.h;i++)x=up(x);
      return x;
    }
    const face=k===1?a.below:join(a.below,b.below,k-1);
    if(k===1&&a.mark==='J'&&b.mark==='J')return up(face);
    const m=Number(k===1||a.mark===1||b.mark===1);
    const p=a.pi&&b.pi?productClass(a.pi,b.pi,k):a.pi||b.pi;
    return value(face,m,p);
  }
  function term(x){
    budget();
    if(x.kind==='name'){
      insist(env.has(x.name),'引用了尚未声明的名字。');
      return env.get(x.name);
    }
    if(x.kind==='M')return join(term(x.y),term(x.x),x.k);
    insist(['s','t','I'].includes(x.kind),'只处理单名原树和逐次添箭。');
    let y=term(x.arg);
    if(x.kind!=='I')return down(y,x.count);
    for(let j=0;j<x.count;j++)y=up(y);
    return y;
  }
  const representation=x=>JSON.stringify(x,(k,v)=>k==='at'?undefined:v);
  function bind(name,v){
    insist(!env.has(name),'出现重名。');
    env.set(name,v);
  }
  for(const st of statements){
    line=st.line;
    if(st.kind==='cell'){
      insist(!previous&&st.names.length===1&&st.names[0]==='z','只许一开始声明 z。');
      bind('z',floor(0));
    }else if(st.kind==='let'){
      if(restricted)bind(st.name,term(st.a));
    }else if(st.kind==='arrow'){
      insist(kind!=='raw','原表中不允许添箭。');
      const g=previous?.goal;
      insist(previous?.kind==='prove'&&g.op==='parallel'&&g.k===1&&
        representation(st.s)===representation(g.a)&&representation(st.t)===representation(g.b),
        '添箭之前应在旧表中先证明这两个端点平行。','guard');
      const record={line,name:st.name};
      if(restricted){
        const a=term(st.s),b=term(st.t);
        insist(a.h>=0,'这个扩表不在非正层添名。');
        insist(a===b,'两端虽平行，在所选扩表中的读数却不同。','value');
        bind(st.name,value(a,'J',null));
        record.height=a.h+1;
        highest=Math.max(highest,record.height);
      }
      names.push(record);
    }else{
      insist(['cylinder','prove','separate'].includes(st.kind),'生成的比较稿不能引进独立等式或其他条件。');
    }
    previous=st;
  }
  insist(env.has('z'),'缺少原名 z。');
  return {kind,count:names.length,highest:restricted?highest:null,names};
}
