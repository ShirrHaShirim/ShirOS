// SM72. The reader only recognizes calls in the list below. A and B are
// questions. A definition alone never requires its right hand side to form.
const fail=(message,code='syntax')=>{throw Object.assign(new Error(message),{code})};
const limit=(yes,message)=>{if(!yes)fail(message,'limit')};
const slot=/^x(?:0|[1-9]\d?)$/;
const reserved=new Set(['mode','height','z','flat','raw','c','e','face','lift','chain','put','input','need','same']);
const join=(j,a,b)=>[j,a,b];

export function domainCode(x){
  if(typeof x==='string')return x;
  if(x[0]==='e')return 'e('+x[1]+')';
  if(x[0]==='I')return 'lift('+domainCode(x[1])+')';
  if(x[0]==='f')return 'face('+x[1]+', '+domainCode(x[2])+')';
  return 'c('+x[0]+', '+domainCode(x[1])+', '+domainCode(x[2])+')';
}

export function parseDomains(source){
  if(typeof source!=='string'||!source.trim())fail('写下 A 与 B，或给出一串 word。');
  limit(source.length<=8192,'输入最多 8192 个字符。');
  const defs=new Map(),vars=new Map(),given=[],headers=new Set(),heights=new Map();
  let mode='flat',height=2,number=0,word=null,cost=0,started=false;
  function check(ok,s){if(!ok)fail('第 '+number+' 行　'+s)}
  function count(h=0){
    limit(++cost<=18000&&h<=80,'原式展开后过长或过深。先减少嵌入或位置数。');
  }
  function use(name){
    if(!vars.has(name)){
      limit(vars.size<32,'最多使用 32 个不同的位置。');vars.set(name,height);
    }
    return name;
  }
  function scope(x,h=0){
    count(h);
    if(typeof x==='string')return x==='z'?0:vars.get(x);
    if(heights.has(x))return heights.get(x);
    let d;
    if(x[0]==='e')d=x[1];
    else if(x[0]==='I'){
      check(mode==='raw','允许在整项外提升时，请先写 mode = raw。');d=1+scope(x[1],h+1);
    }else if(x[0]==='f'){
      d=scope(x[2],h+1)-x[1];check(d>=0,'取面次数不能超过这棵树的高度。');
    }else{
      d=scope(x[1],h+1);
      check(d===scope(x[2],h+1),'接合的两支须同高。');
      check(x[0]>0&&x[0]<=d,'第 '+x[0]+' 轴在高 '+d+' 处不可用。');
    }
    limit(d<=12,'最多读到第 12 层。');heights.set(x,d);return d;
  }
  function insert(w,at){
    const set=new Set();
    function scan(x,h=0){
      count(h);
      if(typeof x==='string'){
        check(slot.test(x),'put 的模板只允许位置和接合。');
        set.add(+x.slice(1));return;
      }
      check(Number.isInteger(x[0]),'put 的模板只允许位置和接合。');
      scan(x[1],h+1);scan(x[2],h+1);
    }
    scan(w);
    const n=set.size;
    check(n>=2&&Math.max(...set)===n-1&&at<n,'put 按 x0 起的连续位置编号，至少两个位置。');
    limit(2*n<=33,'自嵌后不能超过 32 个位置。');
    for(let j=0;j<2*n-1;j++)check(vars.get(use('x'+j))===vars.get('x0'),'put 使用的位置须同高。');
    function sub(x,inner,h=0){
      count(h);
      if(typeof x!=='string')return join(x[0],sub(x[1],inner,h+1),sub(x[2],inner,h+1));
      const j=+x.slice(1);
      if(inner)return 'x'+(at+j);
      return j===at?sub(w,true,h+1):'x'+(j<at?j:j+n-1);
    }
    return sub(w,false);
  }
  for(const raw of source.split(/\r?\n/)){
    number++;
    const s=raw.split('//')[0].trim().replace(/^let\s+/,'');
    if(!s)continue;
    const t=s.match(/[A-Za-z_][A-Za-z_0-9]*|[0-9]+|[^\s]/gu)||[];
    let at=0;
    const read=()=>t[at++];
    function take(y){check(read()===y,'这里应写 '+y+'。')}
    function int(){
      const tok=read();
      check(/^(0|[1-9]\d{0,2})$/.test(tok),'请使用不带前导零的非负小整数。');return +tok;
    }
    function expression(h=0){
      count(h);
      const op=read();
      check(op,'这里还缺一棵树。');
      if(op==='z')return 'z';
      if(slot.test(op))return use(op);
      if(defs.has(op))return defs.get(op);
      check(['c','e','lift','face','put'].includes(op),'未定义的名字 '+op+'。');
      take('(');let x;
      if(op==='e')x=['e',int()];
      if(op==='lift')x=['I',expression(h+1)];
      if(op==='c'||op==='face'){
        const k=int();take(',');const a=expression(h+1);
        if(op==='c'){take(',');x=join(k,a,expression(h+1))}
        else x=['f',k,a];
      }
      if(op==='put'){
        const w=expression(h+1);take(',');x=insert(w,int());
      }
      take(')');return x;
    }
    const label=read();
    if(label==='height'||label==='mode'){
      check(!started&&!headers.has(label),'高度和模式在开头各写一次。');headers.add(label);
      take('=');
      if(label==='height'){height=int();limit(height<=12,'最多读到第 12 层。')}
      else {mode=read();check(mode==='raw'||mode==='flat','模式取 flat 或 raw。')}
    }else if(label==='need'||label==='same'){
      started=true;take('(');const left=expression();scope(left);
      let right=null;
      if(label==='same'){take(',');right=expression();scope(right)}
      take(')');given.push({left,right});
    }else{
      started=true;
      check(/^[A-Za-z][A-Za-z0-9_]{0,30}$/.test(label)&&!reserved.has(label),'请给这行一个可用名字。');
      take('=');
      if(slot.test(label)){
        check(!vars.has(label),'同一位置只能在初次使用前声明一次。');
        take('input');take('(');const d=int();take(')');limit(d<=12,'最多读到第 12 层。');
        use(label);vars.set(label,d);
      }else if(label==='word'){
        check(!word,'一份输入只能有一串 word。');
        take('chain');take('(');word=[expression()];
        while(t[at]===','){take(',');word.push(int());take(',');word.push(expression())}
        take(')');check(word.length>1,'chain 至少要有两项。');
        limit(word.length<=13,'逐份列括号时最多用 7 项。');
      }else{
        check(!defs.has(label),'不能重复定义 '+label+'。');
        const x=expression();scope(x);defs.set(label,x);
      }
    }
    check(at===t.length,'每行只写一个定义或条件，请检查括号与逗号。');
  }
  check(word?!defs.has('A')&&!defs.has('B'):defs.has('A'),'请写 A（也可写 B），或只写一条 word。');
  function split(i,j){
    if(i===j)return [word[i]];
    const terms=[];
    for(let k=i+1;k<j;k+=2){
      const left=split(i,k-1),right=split(k+1,j);
      for(const a of left)for(const b of right)terms.push(join(word[k],a,b));
    }
    return terms;
  }
  const kind=word?'word':defs.has('B')?'pair':'one';
  const reads=word?split(0,word.length-1):kind==='pair'?[defs.get('A'),defs.get('B')]:[defs.get('A')];
  const labels=word?reads.map((_,i)=>'第 '+(i+1)+' 种'):['A','B'].slice(0,reads.length);
  // Count occurrences, not definitions, before displaying any unfolded text.
  function walk(x,h=0){
    count(h);if(typeof x==='string'||x[0]==='e')return;
    if(x[0]==='I')walk(x[1],h+1);
    else if(x[0]==='f')walk(x[2],h+1);
    else {walk(x[1],h+1);walk(x[2],h+1)}
  }
  for(const x of reads){scope(x);walk(x)}
  for(const {left,right} of given){walk(left);if(right)walk(right)}
  return {source,mode,height,vars:[...vars].sort(([x],[y])=>+x.slice(1)- +y.slice(1)),kind,labels,reads,given,axes:word?.filter((_,i)=>i%2)??null};
}

export const domainSamples=[
  ['无处落笔','height = 2\nA = c(1, x0, c(2, x0, x1))','两处 x0 必须填同一棵树。把第一处换成 x2 再试。'],
  ['换一位','height = 2\nW = c(2, c(2,x0,x3), c(1,x1,x2))\nA = put(W,0)\nB = put(W,1)','同一棵四位树先放在第 0 位，再移到第 1 位。看哪道缝最先失效。'],
  ['换到末位','height = 2\nW = c(2, c(2,x0,x3), c(1,x1,x2))\nA = put(W,0)\nB = put(W,3)','两边始终同时形成。选共同输入，看逐字相等是否也随之而来。'],
  ['三种括号','height = 2\nE = e(2)\nword = chain(E, 2, E, 1, E, 2, E)','四个 E 之间依次沿 2、1、2 轴接。五种括号中能用三种。'],
  ['一串留白','height = 2\nword = chain(x0, 1, x1, 2, x2)','先不填位置。检查有没有一种括号能接住所有输入，或用两种合起来补足。'],
  ['一份反例','height = 2\nA = c(2,x0,x1)\nB = c(1,x0,x1)','只填最短的树时两边都能接。改取一份分离解，便露出第一轴所需的条件。'],
  ['向下查','height = 2\nsame(x0, c(2,x1,x1))\nA = c(1,x0,x1)','高层解出 x0 以后，还要把它的一重面送到低层。'],
  ['整项提升','mode = raw\nheight = 1\nA = lift(c(1,x0,x1))\nB = c(2,lift(x0),lift(x1))','先接后升与先升后接有共同的面。全部输入都合法，却没有一对结果逐字相同。'],
  ['两处同转','height = 2\nE = e(2)\nword = chain(E,2,E,2,E,1,E,2,E,2,E)','左右各先沿第二轴接三份，中间用第一轴。单改任一边都会破坏这道接缝。'],
  ['五边形','height = 2\nE = e(2)\nword = chain(E, 2, E, 2, E, 2, E)','在一条轴上给四份叶加括号。两种方向绕过去，条数有多少差别？'],
];
