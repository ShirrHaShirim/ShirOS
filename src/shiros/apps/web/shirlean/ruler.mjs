// ShirMath SM84. A name's level is only a label on a printed expression.
// It neither sorts the input universe nor installs a new equality rule.
//
// A length is a word in 1 and independent positive parameters. Erasure replaces
// each letter by 1. Validate all lifted intervals, including composition guards
// and every hypothesis, before admitting the resulting theorem schema.
import {Issue, LIMITS, limit} from './core.mjs';

const bad = (message,at) => {throw new Issue('family',message,at)};
const units = n => Array.from({length:n},()=>1);
const vector = a => typeof a==='number' ? units(a) : a.parts;
const keyOf = entries => [...entries].sort().join('|');
const showLength = a => typeof a==='number' ? String(a) : a.parts.join('+');
const atLevel = (x,n) => ({name:x.name,offset:x.offset+n});
const unique = x => Array.from(new Set(x));

export class Ruler {
  constructor(start,budget) {
    this.start=start;
    this.budget=budget;
    this.steps=start.ruler;
    this.axisNames=unique(start.ruler.filter(a=>typeof a==='string'));
    this.roots=new Map();
    this.links=new Map();
    this.tests=[];
    this.terms=new Map();
    const {steps,axisNames}=this;
    if(!steps.length || !axisNames.length)bad('along 至少要有一个正整数参数',start);
    if(steps.length>LIMITS.axis)limit('标尺的段数超过 '+LIMITS.axis,start);
    for(const name of start.params) {
      if(axisNames.includes(name))bad('箭胞名和间隔名重复了「'+name+'」',start);
      this.roots.set(name,{name,offset:0});
      this.links.set(name,[]);
    }
    this.lengths=new Map();
  }
  // A link means that the levels at the two stated occurrences are equal.
  equate(a,b,at) {
    const d=a.offset-b.offset;
    this.links.get(a.name).push({name:b.name,d,at});
    this.links.get(b.name).push({name:a.name,d:-d,at});
  }
  // At the level of a, look down across the indicated interval.
  down(a,span,at) {
    const labels=vector(span);
    if(!labels.length)return 0;
    const key=keyOf(labels);
    if(!this.lengths.has(key)){
      const n=labels.length;
      const ends=new Set();
      for(let h=n;h<=this.steps.length;h++){
        this.budget.spend(n);
        if(keyOf(this.steps.slice(h-n,h))===key)ends.add(h);
      }
      if(!ends.size)bad('沿标尺找不到长度 '+showLength(span)+'。各段由低向高写出，数字一只配固定的一格',at);
      this.lengths.set(key,ends);
    }
    this.tests.push({a,width:labels.length,ends:this.lengths.get(key),at,what:showLength(span)});
    return labels.length;
  }
  term(expr) {
    if(!expr)bad('缺少箭胞项',this.start);
    if(expr.kind==='name'){
      const l=this.roots.get(expr.name);
      if(!l)bad('还没有箭胞「'+expr.name+'」',expr.at);
      return {level:l,value:expr};
    }
    if(expr.kind==='M'){
      const y=this.term(expr.y),x=this.term(expr.x);
      this.equate(y.level,x.level,expr.at);
      const k=this.down(y.level,expr.k,expr.at);
      return {level:y.level,value:{...expr,k,y:y.value,x:x.value}};
    }
    if(['I','s','t'].includes(expr.kind)){
      const t=this.term(expr.arg);
      const n=vector(expr.count).length;
      const l=atLevel(t.level,expr.kind==='I'?n:-n);
      this.down(expr.kind==='I'?l:t.level,expr.count,expr.at);
      return {level:l,value:{...expr,arg:t.value,count:n}};
    }
    bad('通式内请用参数、局部别名、取面、提升与复合，先展开其他定义',expr.at);
  }
  pair(a,b,at) {
    const x=this.term(a),y=this.term(b);
    this.equate(x.level,y.level,at);
    return {a:x.value,b:y.value};
  }
  read(s) {
    switch(s.kind){
      case 'end': return s;
      case 'let': {
        if(this.axisNames.includes(s.name))bad('局部名称不能与间隔名相同',s);
        const a=this.term(s.a);
        this.roots.set(s.name,a.level);
        return {...s,a:a.value};
      }
      case 'classifyArrow': case 'noArrow': case 'classify': case 'assume': case 'separate': case 'compare':return {...s,...this.pair(s.a,s.b,s)};
      case 'check':return {...s,a:this.term(s.a).value};
      case 'show': case 'prove': {
        if(s.proof)bad('通式逐项验算，不支持 by。可把中间等式分行写成 prove',s);
        const g=s.goal,a=this.term(g.a),goal={...g,a:a.value};
        if(g.op==='formed')return {...s,goal};
        if(!['equal','parallel','reverse','hasArrow'].includes(g.op))
          bad('通式中把边界判断分写成 source 与 target 的等式',s);
        const b=this.term(g.b); goal.b=b.value;
        this.equate(a.level,b.level,s);
        if(g.op==='parallel'||g.op==='reverse')goal.k=this.down(a.level,g.k??1,s);
        return {...s,goal};
      }
      default: bad('通式只接受 assume、已有项的 let、check、prove、compare、separate 与 show',s);
    }
  }

  // Equations determine relative levels on each connected part. Try its
  // possible translations independently. There is no product search.
  finish() {
    const positions=new Map(),groups=[],relative=new Map(),which=new Map();
    for(const name of this.start.params){
      if(relative.has(name))continue;
      const part={names:[name],tests:[]};
      relative.set(name,0);groups.push(part);
      for(let j=0;j<part.names.length;j++){
        const a=part.names[j];which.set(a,part);
        for(const edge of this.links.get(a)){
          this.budget.spend();
          const n=relative.get(a)+edge.d;
          if(relative.has(edge.name)){
            if(relative.get(edge.name)!==n)bad('同一名字被迫处在两个不同的层。这里只检查能同时标层的写法',edge.at);
          }else {relative.set(edge.name,n);part.names.push(edge.name)}
        }
      }
    }
    for(const t of this.tests)which.get(t.a.name).tests.push(t);
    for(const part of groups){
      const heights=part.names.map(n=>relative.get(n));
      const lo=-Math.min(...heights),hi=this.steps.length-Math.max(...heights);
      if(lo>hi)bad('需要的高度超过了 along 所列的范围',this.start);
      let last;
      let chosen=null;
      for(let v=lo;v<=hi;v++){
        let fits=true;
        for(const t of part.tests){
          this.budget.spend();
          if(!t.ends.has(v+relative.get(t.a.name)+t.a.offset)){last=t;fits=false;break}
        }
        if(fits){chosen=v;break}
      }
      if(chosen===null)bad('长度 '+last.what+' 不能与同一组输入的其余位置同时排在所给标尺上',last.at);
      for(const n of part.names)positions.set(n,relative.get(n)+chosen);
    }
    // Verify the chosen placement from scratch. Do not use the solver's
    // records of successful trials as premises.
    for(const n of this.start.params){
      const p=positions.get(n);
      if(!Number.isInteger(p)||p<0||p>this.steps.length)bad('箭胞的位置越出标尺',this.start);
      for(const e of this.links.get(n))if(positions.get(e.name)!==p+e.d)
        bad('同层条件没有满足',e.at);
    }
    for(const t of this.tests) {
      if(!t.ends.has(positions.get(t.a.name)+t.a.offset))bad('所取区间没有满足',t.at);
    }
    this.positions=positions;
    return {steps:this.steps,axes:this.axisNames,levels:this.start.params.map(n=>[n,positions.get(n)])};
  }

  height(x) {
    if(this.terms.has(x))return this.terms.get(x);
    let i;
    if(x.op==='name')i=this.positions.get(x.name);
    else if(x.op==='M'){
      i=this.height(x.a);
      if(i!==this.height(x.b))bad('代入时两支不在同层',this.start);
    }else i=this.height(x.a)+(x.op==='I'?1:-1);
    if(!Number.isInteger(i)||i<0||i>this.steps.length)bad('代入项超出标尺',this.start);
    this.terms.set(x,i);
    return i;
  }
  specialize(args,at) {
    const sizes=new Map(),terms=[];
    for(const [name,expr] of args){
      if(!this.axisNames.includes(name)){terms.push([name,expr]);continue}
      if(expr.kind!=='length'||!Number.isInteger(expr.value)||expr.value<1)
        bad('间隔「'+name+'」须给出正整数',expr.at||at);
      if(sizes.has(name))bad('同一个间隔「'+name+'」重复给值',at);
      sizes.set(name,expr.value);
    }
    for(const name of this.axisNames)
      if(!sizes.has(name))bad('缺少间隔「'+name+'」的正整数值',at);
    const marks=[0];
    for(const step of this.steps)marks.push(marks.at(-1)+(step===1?1:sizes.get(step)));
    // Enforce the documented cap once per source span. Pool.unary stores
    // a chain of single steps, so testing only the expanded nodes would
    // accidentally let identity(x,k+k) bypass this check.
    for (const {a,width} of this.tests) {
      this.budget.spend();
      const i=this.positions.get(a.name)+a.offset;
      const n=marks[i]-marks[i-width];
      if (!Number.isSafeInteger(n) || n<0) bad('代入的区间超出标尺',at);
      if (n>LIMITS.axis) limit('展开后的次数 '+n+' 超过单项上限 '+LIMITS.axis,at);
    }
    const length=(x,count=1)=>{
      const i=this.height(x),n=marks[i]-marks[i-count];
      if(!Number.isSafeInteger(n)||n<0)bad('代入的区间超出标尺',at);
      if(n>LIMITS.axis)limit('展开后的次数 '+n+' 超过单项上限 '+LIMITS.axis,at);
      return n;
    };
    return {terms,length,marks};
  }
}
