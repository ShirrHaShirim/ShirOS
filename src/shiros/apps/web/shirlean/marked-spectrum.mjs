// SM97. States are rows of an inverse spectrum, with both sides and every
// cylinder position. A bit may change axis 1 to 2 but must keep its top.
// Bits in a periodic word and state references are not arrow-cell names.
import {proveSpectrum, verifySpectrum, SPECTRUM_FORMAT, SPECTRUM_LIMITS as cap} from './spectrum-proof.mjs';
import {fields, sameData, spectrumData} from './spectrum-data.mjs';

function need(b,msg){if(!b)throw Error(msg)}
const pair=v=>({left:v,right:v.slice()});
function expanded(k,to) {
  need(Number.isSafeInteger(k)&&k>=1&&k<=cap.axis,'轴号须在 1 至 '+cap.axis+' 之间。');
  return pair(Array(2*k-1).fill(to));
}
export function periodicSpectrum(lead,loop) {
  need(Array.isArray(lead)&&Array.isArray(loop)&&loop.length>0,'周期段至少要有一项。');
  need(lead.length+loop.length<=cap.states,'前段与周期太长。');
  const list=[...lead,...loop];
  return {root:0,states:list.map((k,i)=>expanded(k,i+1===list.length?lead.length:i+1))};
}
export function periodicRead(lead,loop) {
  const spec=periodicSpectrum(lead,loop);
  const answers=analyze(spec);
  const sequence=[...lead,...loop], j=sequence.findIndex((k,i)=>k===1&&sequence[spec.states[i].left[0]]===1);
  const failure=j<0?null:j+2;
  need(failure===answers.depths[0][0],'相邻判据与逐状态证书不合。');
  // Kinds of addresses, counted with multiplicity even for equal entries.
  let width=1n;
  const levels=sequence.map((k,i)=>{
    const slots=2*(2*k-1);
    const row={axis:k,index:i,next:spec.states[i].left[0],slots,enter:String(width),exit:String(width*=BigInt(slots))};
    return row;
  });
  return {spec,answers,levels,failure};
}
function analyze(spec){
  const proof=proveSpectrum(spec);
  need(proof.ok,proof.error);
  const result=verifySpectrum(spec,proof.certificate);
  need(result.ok,result.error);
  return result.summary;
}

// Gates have the same truth value when entered in A or in B.
// Child slots of a second-axis side are top, first source, first target.
export function gateSpectrum(nodes,root,active=[]) {
  need(Array.isArray(nodes)&&nodes.length+2<=cap.states&&nodes.length,'联立表行数不合。');
  need(Array.isArray(active)||active instanceof Set,'启用的名字须用数组或集合给出。');
  const on=new Set(active), keys=new Set();
  const states=[pair([0]),pair([1,1,1])];
  const dst=i=>{
    need(Number.isSafeInteger(i)&&!Object.is(i,-0)&&i>=0&&i<nodes.length,'行号不在表内。');
    return i+2;
  };
  for(const row of nodes) {
    need(Array.isArray(row),'每一行须为数组。');
    const [op,x,y]=row;
    if(op==='input'){
      need(row.length===2&&typeof x==='string'&&/^[a-zA-Z][a-zA-Z0-9_]{0,30}$/.test(x),'输入名有误。');
      keys.add(x);
      states.push(pair(on.has(x)?[0,1,0]:[0]));
    }else if(op==='and'&&row.length===3){
      states.push({left:[0,dst(x),0],right:[0,dst(y),0]});
    }else if(op==='or'&&row.length===3){
      states.push(pair([dst(y),dst(x),0]));
    }else if(op==='always'&&row.length===1)states.push(pair([1,1,1]));
    else if(op==='never'&&row.length===1)states.push(pair([0]));
    else throw Error('行首须为 input、and、or、always 或 never。');
  }
  for(const x of on)need(keys.has(x),'有未声明的输入名。');
  return {root:dst(root),states};
}

function leastMasks(arr) {
  const xs=Array.from(new Set(arr)).sort((a,b)=>a-b), out=[];
  for(const x of xs)if(!out.some(y=>(y&x)===y))out.push(x);
  return out;
}
function same(x,y){return x.length===y.length&&x.every((n,i)=>n===y[i])}
export function gateRanges(nodes,root) {
  gateSpectrum(nodes,root,[]);
  const names=[...new Set(nodes.filter(x=>x[0]==='input').map(x=>x[1]))];
  need(names.length<=8&&nodes.length<=64,'逐份复验最多取八个名字、六十四行。');
  const bit=x=>1<<names.indexOf(x);
  const decode=m=>names.filter(x=>m&bit(x));
  let rows=nodes.map(()=>[0]), rounds=0;
  for(;;) {
    // Start at true and iterate downwards. A positive cycle may support
    // itself forever. Starting at false would solve a different problem.
    const next=nodes.map(([op,x,y])=>{
      if(op==='input')return [bit(x)];
      if(op==='always')return [0];
      if(op==='never')return [];
      if(op==='or')return leastMasks([...rows[x],...rows[y]]);
      return leastMasks(rows[x].flatMap(a=>rows[y].map(b=>a|b)));
    });
    rounds++;
    if(next.every((v,i)=>same(v,rows[i])))break;
    need(rounds<=nodes.length,'联立条件的迭代次数与行数不合。');
    rows=next;
  }
  const minimal=rows[root], all=(1<<names.length)-1;
  const cases=[], fail=[];
  for(let bits=0;bits<=all;bits++){
    const high=decode(bits), spec=gateSpectrum(nodes,root,high);
    const s=analyze(spec), predicted=minimal.some(a=>(a&bits)===a);
    need(s.A===s.B&&s.A===predicted,'逐谱核验与极小集读数不符。');
    cases.push({high,yes:s.A,first:s.depths[spec.root][0]});
    if(!s.A)fail.push(all^bits);
  }
  return {names,cases,minimal:minimal.map(decode),blocking:leastMasks(fail).map(decode),rounds};
}

// SM97.19. The two initial bits are solved separately. null is +infinity.
// This executable fragment accepts signed integers with at most 40 digits.
export const PERIOD_COST_FORMAT='shirlean/period-cost/1';
function readCosts(input) {
  const xs=spectrumData(input);
  need(Array.isArray(xs)&&xs.length>0&&xs.length<=cap.states,
    '周期长度须在 1 至 '+cap.states+' 之间。');
  return xs.map(x=>{
    need((typeof x==='number'||typeof x==='string') && /^(?:0|-?[1-9]\d{0,39})$/.test(String(x)),
      '每项代价须为不超过 40 位的十进制整数。');
    return String(x);
  });
}
function cheaper(pair) {
  const [a,b]=pair;
  return a===null || (b!==null && b<a) ? 1 : 0;
}
export function provePeriodCost(input) {
  try {
    const costs=readCosts(input), weights=costs.map(BigInt);
    const tables=[[[0n,null]],[[null,weights[0]]]];
    let best=null, word=null;
    for (const [first,rows] of tables.entries()) {
      for (const c of weights.slice(1)) {
        const prev=rows.at(-1);
        rows.push([prev[1],c+prev[cheaper(prev)]]);
      }
      const end=rows.at(-1);
      let last=first ? cheaper(end) : 1;
      if (end[last]===null || (best!==null && best<=end[last])) continue;
      best=end[last];
      word=Array(costs.length);
      for(let i=word.length-1;i>=0;i--) {
        word[i]=1+last;
        if (i) last=last ? cheaper(rows[i-1]) : 1;
      }
    }
    const levels=tables.map(rows=>rows.map(pair=>pair.map(x=>x===null?null:String(x))));
    const certificate={format:PERIOD_COST_FORMAT,costs,levels,word,total:String(best)};
    const result=verifyPeriodCost(costs,certificate);
    return result.ok ? {...result,certificate} : result;
  } catch (e) { return {ok:false,error:e.message}; }
}

// Check every prefix by enumerating its possible predecessor bits. The word
// need not equal the solver's tie-breaking choice. Any genuine optimum works.
export function verifyPeriodCost(input,proof) {
  try {
    const costs=readCosts(input), n=costs.length, c=spectrumData(proof);
    fields(c,['format','costs','levels','word','total'],'代价证书');
    need(c.format===PERIOD_COST_FORMAT && sameData(costs,c.costs),'代价证书与输入不符。');
    need(Array.isArray(c.levels)&&c.levels.length===2,'须分别给出两种首位的代价表。');
    let low=null;
    for (const [first,rows] of c.levels.entries()) {
      need(Array.isArray(rows)&&rows.length===n,'代价表行数不符。');
      for (const [i,row] of rows.entries()) {
        need(Array.isArray(row)&&row.length===2,'每行须有两个末位状态。');
        for (const bit of [0,1]) {
          let min=null;
          for (const prev of [0,1]) {
            if (!i && (bit!==first || prev!==0)) continue;
            if (i && (!prev&&!bit || rows[i-1][prev]===null)) continue;
            const cost=(i?BigInt(rows[i-1][prev]):0n)+(bit?BigInt(costs[i]):0n);
            if (min===null || cost<min) min=cost;
          }
          need(row[bit]===(min===null?null:String(min)),
            '首位取 '+(first+1)+' 时，第 '+(i+1)+' 行的最低代价有误。');
          if (i===n-1 && (first||bit) && min!==null && (low===null||min<low)) low=min;
        }
      }
    }
    need(Array.isArray(c.word)&&c.word.length===n&&c.word.every(k=>k===1||k===2),
      '结果须逐位给出第一轴或第二轴。');
    const changed=[];
    let sum=0n;
    for (const [i,k] of c.word.entries()) {
      need(k+c.word[(i+1)%n]>=3,'周期中有相邻的两个第一轴。');
      if (k===2) { changed.push(i+1); sum+=BigInt(costs[i]); }
    }
    need(sum===low && String(sum)===c.total,'所给改法或总代价未达到最低值。');
    return {ok:true,summary:{word:c.word,total:c.total,changed,leastCount:Math.ceil(n/2)}};
  } catch (e) { return {ok:false,error:e.message}; }
}

// SM97.9–14. Fixed sides list every slot. A controlled side has one name,
// one unchanged top and the two additional face destinations. The mode
// belongs to the external problem even though SM11.24 gives the same
// truth values in both modes. Unused names are permitted.
export const CONTROL_FORMAT='shirlean/controlled-spectrum/1';
function controlTable(input) {
  const problem=spectrumData(input);
  fields(problem,['root','mark','names','rows'],'受控逆谱');
  const {root,mark,names,rows}=problem;
  need(Array.isArray(rows)&&rows.length>0&&rows.length<=32,'受控逆谱须有 1 至 32 行。');
  const valid=u=>Number.isSafeInteger(u)&&u>=0&&u<rows.length;
  need(valid(root)&&['A','B','N'].includes(mark),'请给出有效根行号及 A、B 或 N 标记。');
  need(Array.isArray(names)&&names.length<=6&&new Set(names).size===names.length&&
    names.every(x=>typeof x==='string'&&/^[a-zA-Z][a-zA-Z0-9_]{0,30}$/.test(x)),
    'names 至多有 6 个互异名字，每个以英文字母开头，后接字母、数字或下划线，总长至多 31。');
  const sides=rows.map((row,i)=>{
    const keys=['left','right'].filter(k=>row&&Object.hasOwn(row,k));
    const where='第 '+i+' 行';
    need(keys.length,where+' 至少要有一侧。');
    fields(row,keys.length===2?[...keys,'mode']:keys,where);
    if(keys.length===2) need(['same','sep'].includes(row.mode),where+' 两侧须给出 same 或 sep。');
    return keys.map(key=>{
      const x=row[key];
      if(Array.isArray(x)) {
        need(x.length%2===1&&x.length<=15&&x.every(valid),where+' 的 '+key+' 须给出 1 至 8 轴的全部有效后继。');
        return {key,slots:x,top:x[0],source:x[1],bit:0};
      }
      fields(x,['name','top','source','target'],where+' 的 '+key);
      need(names.includes(x.name)&&[x.top,x.source,x.target].every(valid),where+' 的 '+key+' 有未声明的名字或无效行号。');
      return {key,slots:[x.top,x.source,x.target],top:x.top,source:x.source,bit:1<<names.indexOf(x.name)};
    });
  });
  function fix(bits) {
    return {root,states:sides.map(branches=>Object.fromEntries(branches.map(({key,slots,bit})=>
      [key,bit&&!(bits&bit)?[slots[0]]:slots])))};
  }
  const decode=bits=>names.filter((_,i)=>bits&(1<<i));
  return {problem,sides,fix,decode,all:(1<<names.length)-1};
}
function antichainRoot({problem:{mark,root},sides}) {
  if(mark==='N') return [0];
  const join=(x,y)=>leastMasks([...x,...y]);
  const meet=(x,y)=>leastMasks(x.flatMap(a=>y.map(b=>a|b)));
  let rows=sides.map(()=>[[0],[0]]);
  for(let depth=1;depth<=sides.length+1;depth++) {
    rows=sides.map(branches=>{
      let A=[0], B=[0];
      for(const {top,source,bit} of branches) {
        const v=rows[top][1];
        if(source===undefined) {
          A=meet(A,v);
          B=[];
        } else {
          const u=rows[source][0];
          // A fixed high side has bit=0, so [bit] then represents true.
          A=meet(A,join(v,meet([bit],u)));
          B=meet(B,meet([bit],join(u,v)));
        }
      }
      return [A,B];
    });
  }
  return rows[root][mark==='A'?0:1];
}
export function proveControlledSpectrum(input) {
  try {
    const data=controlTable(input), proofs=[];
    for(let bits=0;bits<=data.all;bits++) {
      const p=proveSpectrum(data.fix(bits));
      need(p.ok,p.error);
      const {depths,choices,failures}=p.certificate;
      proofs.push({depths,choices,failures});
    }
    const certificate={format:CONTROL_FORMAT,problem:data.problem,proofs};
    const result=verifyControlledSpectrum(data.problem,certificate);
    need(result.ok,result.error);
    need(sameData(result.summary.minimal,antichainRoot(data).map(data.decode)),
      '子集族递推与逐份证书不一致。');
    return {...result,certificate};
  } catch(e) { return {ok:false,error:e.message}; }
}
// Derive both families exclusively from the externally bound case proofs.
// A forbidden mask H blocks iff enabling its complement fails.
export function verifyControlledSpectrum(input,proof) {
  try {
    const {problem,all,fix,decode}=controlTable(input), {mark,root,names}=problem;
    const c=spectrumData(proof);
    fields(c,['format','problem','proofs'],'受控逆谱证书');
    need(c.format===CONTROL_FORMAT&&sameData(problem,c.problem),'证书与受控逆谱不符。');
    need(Array.isArray(c.proofs)&&c.proofs.length===all+1,'须覆盖每个换轴组且不追加其他记录。');
    const cases=[], good=[], fail=[];
    for(const [bits,p] of c.proofs.entries()) {
      fields(p,['depths','choices','failures'],'第 '+bits+' 份记录');
      const spec=fix(bits);
      const v=verifySpectrum(spec,{format:SPECTRUM_FORMAT,spec,...p});
      need(v.ok,'第 '+bits+' 份记录未通过。'+(v.error||''));
      const yes=v.summary[mark];
      const first=mark==='N'?null:v.summary.depths[root][mark==='A'?0:1];
      cases.push({high:decode(bits),yes,first});
      if(yes) good.push(bits);
      else fail.push(all^bits);
    }
    return {ok:true,summary:{root,mark,names,cases,minimal:leastMasks(good).map(decode),
      blocking:leastMasks(fail).map(decode)}};
  } catch(e) { return {ok:false,error:e.message}; }
}
