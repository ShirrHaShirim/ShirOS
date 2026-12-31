// SM62.11–12, SM63.6. A row has one definition, used first with the
// original arrows and then with the OTHER filling in the same order.
// Only replayCircles checks the incidence counts and offset equations.
import {replayCircles} from './circle-matrices.mjs';

export const CIRCLE_SOURCE_LIMITS = Object.freeze({word:96,letters:384,recordNodes:160000});

function cirFail(code,message) {
  throw Object.assign(new (code==='limit'?RangeError:Error)(message),{code});
}

// Read a finite value once. In particular, do not read an accessor again
// after verification or turn an invalid number into JSON null.
function cirChecked(input) {
  let nodes=0;
  function read(x,d) {
    if(++nodes>CIRCLE_SOURCE_LIMITS.recordNodes) cirFail('limit','圈数记录超过本例的读取限额。');
    if(x===null||typeof x==='boolean'||typeof x==='string'||Number.isSafeInteger(x)) return x;
    if(!x||typeof x!=='object'||d>24) cirFail('record','需要有限的圈数记录。');
    if(Array.isArray(x)) {
      if(x.length>CIRCLE_SOURCE_LIMITS.recordNodes) cirFail('limit','圈数记录的数组过长。');
      const a=[];
      for(let i=0;i<x.length;i++) {
        if(!Object.hasOwn(x,i)) cirFail('record','圈数记录不能缺格。');
        a.push(read(x[i],d+1));
      }
      if(Object.keys(x).length!==a.length) cirFail('record','圈数记录的数组多出字段。');
      return a;
    }
    return Object.fromEntries(Object.keys(x).map(k=>[k,read(x[k],d+1)]));
  }
  try {
    const r=read(input,0);
    replayCircles(r);
    return r;
  } catch(error) {
    if(error?.code==='limit'||error?.code==='record') throw error;
    cirFail('record','整份圈数记录未能重算。'+(error?.message||''));
  }
}

// A nonempty left comb in travel order. Keeping the existing argument
// trees intact is essential: a flat list does not fix the same brackets.
function cirTerm(word,args) {
  let term=args[word[0]];
  for(let i=1;i<word.length;i++) term='compose('+args[word[i]]+', '+term+')';
  return term;
}

export function circleSource(record,options={}) {
  if(!options||typeof options!=='object'||Array.isArray(options)) cirFail('input','请用对象给出原稿选项。');
  const {separate=true}=options;
  if(typeof separate!=='boolean') cirFail('input','separate 须为布尔值。');
  const {graph:g,proof,calculation:k}=cirChecked(record);
  const x=k?k.x.words:proof.left.words,y=k?k.y.words:proof.trials[1].joined.words;
  const xy=x.map(w=>w.flatMap(e=>y[e])),yx=y.map(w=>w.flatMap(e=>x[e]));
  const encoded=JSON.stringify;
  if(encoded(xy)!==encoded(k?k.xy.words:proof.trials[1].lhs.words)||
     (k&&encoded(yx)!==encoded(k.yx.words))) cirFail('record','逐字代入的先后次序不合。');
  const groups={x,y,xy,yx};
  if(k?.offset) {
    groups.zxy=k.forward.solution.words;
    groups.zyx=k.reverse.solution.words;
  }
  let letters=0;
  for(const words of Object.values(groups)) for(const w of words) {
    if(w.length>CIRCLE_SOURCE_LIMITS.word) cirFail('limit','本例每个展开行至多 96 支箭。');
    letters+=w.length;
  }
  if(letters>CIRCLE_SOURCE_LIMITS.letters) cirFail('limit','各行展开后合计超过本例的 384 支箭限额。');

  const lines=[],plan=[],definitions=[],rows=[];
  const original=g.edges.map((_,i)=>'f'+i),params=g.edges.map((_,i)=>'u'+i);
  const names=tag=>g.edges.map((_,i)=>tag+i);
  let tokens=0,localConditions=0;
  function emit(line) {
    if(!line.startsWith('#')) tokens+=line.match(/\w+|[^\s\w]/g).length;
    if(lines.length>=999||tokens>12000) cirFail('limit','本份原稿超过 ShirLean 的行数或符号限额。');
    return lines.push(line);
  }
  function arrow(name,a,b) {
    emit('prove parallel('+a+', '+b+')');
    const line=emit('let '+name+' = arrow('+a+', '+b+')');
    plan.push({name,a,b,line});
  }
  function proveRow(name,i) {
    const [a,b]=g.edges[i];
    emit('prove formed('+name+')');
    emit('prove boundary('+name+', a'+a+', a'+b+')');
  }
  function define(tag,i,w) {
    const name='put'+tag.toUpperCase()+i;
    const line=emit('def '+name+'('+params.join(', ')+') {');
    const seams=new Set();
    for(let j=1;j<w.length;j++) {
      const e='source('+params[w[j]]+') == target('+params[w[j-1]]+')';
      if(seams.has(e)) continue;
      seams.add(e);
      emit('    assume '+e);
    }
    localConditions+=seams.size;
    emit('    return '+cirTerm(w,params));
    emit('}');
    definitions.push({name,tag,index:i,line,seams:[...seams]});
  }
  const expanded={};
  function section(tag,outer,args,terms) {
    expanded[tag]=[];
    for(const [i,w] of groups[outer].entries()) {
      const name=tag+i,fn='put'+outer.toUpperCase()+i;
      const term=cirTerm(w,terms);
      expanded[tag].push(term);
      const line=emit('let '+name+' = '+fn+'('+args.join(', ')+')');
      proveRow(name,i);
      emit('prove '+name+' == '+term);
      rows.push({tag,index:i,name,line,word:groups[tag][i],term,definition:fn});
    }
  }
  function solution(tag) {
    for(const [i,w] of groups[tag].entries()) {
      const name=tag+i,term=cirTerm(w,original);
      const line=emit('let '+name+' = '+term);
      proveRow(name,i);
      rows.push({tag,index:i,name,line,word:w,term,definition:null});
    }
  }
  emit('# SM62.11–12  原图与两份逐箭填写。字母按行进次序列出，后走的一支写在 compose 左边。');
  emit('# 输入数 '+g.m+'，取名置换 '+encoded(g.T)+'。');
  if(k) {
    emit('# 输入 P = '+encoded(k.P)+'，Q = '+encoded(k.Q)+'。');
    emit(k.offset?'# SM63.6  实际填写 x 与 y 分别表示 W+P 和 W+Q，W 为全一矩阵。':
      '# 实际填写 x 与 y 的圈数矩阵分别为 P 与 Q。');
  } else {
    emit('# SM64  分圈失败。取第二次分配试验的左因子 x 和相接结果 y，另算反向代入。');
  }
  emit('let b = cell()');
  for(const v of new Set(g.edges.flat())) arrow('a'+v,'b','b');
  for(const [i,[a,b]] of g.edges.entries()) {
    arrow(original[i],'a'+a,'a'+b);
    proveRow(original[i],i);
  }
  emit('# 每个定义只列本行相邻字母的接缝。调用定义时须重新核验这些条件。');
  for(const tag of ['x','y']) for(const [i,w] of groups[tag].entries()) define(tag,i,w);
  emit('# 第一次调用，分别在原箭上写出 x 与 y。');
  section('x','x',original,original);
  section('y','y',original,original);
  emit('# 第二次调用。xy 把 y 的各行换入 x，yx 把 x 的各行换入 y。保留内外两层括号。');
  section('xy','x',names('y'),expanded.y);
  section('yx','y',names('x'),expanded.x);

  emit(k?'# 以下判断只比较原表中带括号的项。按圈计数取商后是否相同，须另用 SM62.11 的读数。':
    '# 以下判断只比较原表中带括号的项。此处不具备 SM62.11 的逐圈读取条件。');
  let separation=null;
  const sameRows=[];
  for(let i=0;i<g.q;i++) {
    if(expanded.xy[i]===expanded.yx[i]) {
      sameRows.push(i);
      emit('prove xy'+i+' == yx'+i);
    }
  }
  if(separate) {
    for(const [a,b] of [['xy','yx'],['x','y']]) {
      const priority=i=>encoded(groups[a][i])!==encoded(groups[b][i]);
      let i=expanded[a].findIndex((s,j)=>s!==expanded[b][j]&&priority(j));
      if(i<0) i=expanded[a].findIndex((s,j)=>s!==expanded[b][j]);
      if(i<0) continue;
      if(a==='x') emit('# 两种代入逐行相同。以下只分开两份输入填写。');
      const left=a+i,right=b+i;
      const line=emit('separate('+left+', '+right+')');
      separation={index:i,left,right,line,kind:a==='xy'?'products':'inputs',differentWords:priority(i)};
      break;
    }
  }

  if(k) {
    emit('# 下列矩阵为圈数记录的独立复算值。ShirLean 核对的是各行的形成、两端和原项判断。');
    emit('# 实际代入的圈数为 xy = '+encoded(k.xy.matrix)+'，yx = '+encoded(k.yx.matrix)+'。');
    if(k.offset) {
      emit('# SM63.6  另列正表方程的两份解 zxy 与 zyx，在此核对每行的形成和两端。');
      solution('zxy'); solution('zyx');
      emit('# 解的圈数分别为 '+encoded(k.forward.solution.matrix)+' 与 '+encoded(k.reverse.solution.matrix)+'。');
      emit('# 两解的圈数各减去 W 后，PQ = '+encoded(k.pq)+'，QP = '+encoded(k.qp)+'。');
    }
  } else emit('# 这一分圈下，SM62 的最小分配商只有一个类。原项分离不改变此结论。');
  const source=lines.join('\n')+'\n';
  if(source.length>65536) cirFail('limit','原稿长度超过 ShirLean 限额。');
  const count=plan.length;
  return {source,count,plan,definitions,rows,separation,sameRows,letters,localConditions,
    conditions:2*count+localConditions,offset:k?.offset??false,mode:k?(k.offset?'offset':'direct'):'trial'};
}

// The record and the exact script are both checked. Kernel certificates
// are separate and must be checked by ShirLean's replay(source, proof).
export function replayCircleSource(record,source,options={}) {
  const doc=circleSource(record,options);
  if(doc.source!==source) cirFail('certificate','原稿与给定记录重算出的逐行定义、调用或判断不符。');
  return doc;
}

