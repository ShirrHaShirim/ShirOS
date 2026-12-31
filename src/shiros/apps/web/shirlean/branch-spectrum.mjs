// SM98.18–21. The problem describes the distinguished root x of the
// branching model. This is independent of the SM11 three-mark model.
import {fields, requireData as need, sameData, spectrumData} from './spectrum-data.mjs';

export const BRANCH_FORMAT='shirlean/branch-spectrum/1';
export const BRANCH_LIMITS=Object.freeze({rows:24,axis:8,states:16,choices:16,work:5000000});
const cap=BRANCH_LIMITS;
const index=(i,n)=>Number.isSafeInteger(i)&&i>=0&&i<n;
const list=(a,n)=>Array.isArray(a)&&a.length===n;
const sides=['left','right'];

function read(input) {
  const problem=spectrumData(input);
  fields(problem,['root','rows','start','table'],'分叉逆谱');
  const {root,rows,start,table}=problem;
  need(Array.isArray(rows)&&rows.length>0&&rows.length<=cap.rows&&index(root,rows.length),
    '须指定 1 至 '+cap.rows+' 行及从 0 起算的根行号。');
  let K=1;
  const rules=rows.map((row,u)=>{
    const where='第 '+u+' 行';
    const names=sides.filter(key=>row && Object.hasOwn(row,key));
    need(names.length,where+' 须指定 left 或 right。');
    fields(row,names.length===2 ? [...names,'mode'] : names,where);
    if (names.length===2) need(row.mode==='same'||row.mode==='sep',where+' 的 mode 须为 same 或 sep。');
    const branches=names.map(name=>{
      const slots=row[name];
      need(Array.isArray(slots)&&slots.length%2===1&&slots.length<=2*cap.axis-1,
        where+' 的 '+name+' 须有 2k−1 个后继，轴号从 1 到 '+cap.axis+'。');
      need(slots.every(v=>index(v,rows.length)),where+' 的 '+name+' 含有越界的后继行号。');
      const k=(slots.length+1)/2;
      K=Math.max(K,k);
      return {name,k,slots};
    });
    const same=row.mode==='same';
    const test=same && branches[0].k!==branches[1].k ? Math.max(branches[0].k,branches[1].k) : null;
    return {branches,same,test};
  });
  need(Array.isArray(table)&&table.length>0&&table.length<=cap.states,
    '状态表须有 1 至 '+cap.states+' 个状态。');
  const Q=table.length, J=table[0]?.[0]?.length;
  need(list(start,2)&&start.every(q=>index(q,Q)),'start 须给出左、右两支的有效初态。');
  need(Number.isSafeInteger(J)&&J>0&&J<=cap.choices,'每个轴须有 1 至 '+cap.choices+' 个选择。');
  for (const [q,axes] of table.entries()) {
    need(list(axes,K),'状态 '+q+' 须按顺序给出第一轴到第 '+K+' 轴的转移。');
    for (const [i,choices] of axes.entries())
      need(list(choices,J)&&choices.every(t=>t===null||index(t,Q)),
        '状态 '+q+' 的第 '+(i+1)+' 轴须有 '+J+' 项，每项为有效状态号或 null。');
  }
  // A new occurrence of the root row below a top is an ordinary row.
  const reachable=new Set([root]), edges=[];
  for(const u of reachable) {
    for (const {name,k,slots} of rules[u].branches) for (const [slot,v] of slots.entries()) {
      reachable.add(v);
      edges.push({u,v,k,r:k-Math.ceil(slot/2),name,slot});
    }
  }
  let left=cap.work;
  function charge(n=1) {
    left-=n;
    if (left<0) throw new RangeError('本次计算超过工作量上限，尚未判定。');
  }
  return {problem,rules,Q,J,K,edges,reachable,charge};
}

// Infinite survival is the greatest fixed point. A removed pair records the
// first failed finite truncation, counted from that pair and excluding x.
function eliminate({problem:{table},rules,Q,J,charge}) {
  const ranks=rules.map(()=>Array(Q).fill(null));
  for (let depth=1;;depth++) {
    const remove=[];
    for (const [u,{same,branches}] of rules.entries()) for (let q=0;q<Q;q++) {
      if (ranks[u][q]!==null) continue;
      const allowed=({k,slots},j)=>{
        charge();
        const t=table[q][k-1][j];
        return t!==null && ranks[slots[0]][t]===null;
      };
      let ok=false;
      if (same) {
        for (let j=0;j<J&&!ok;j++) ok=branches.every(side=>allowed(side,j));
      } else {
        ok=branches.every(side=>table[q][side.k-1].some((_,j)=>allowed(side,j)));
      }
      if (!ok) remove.push([u,q]);
    }
    if (!remove.length) return ranks;
    for (const [u,q] of remove) ranks[u][q]=depth;
  }
}

// Independently check the local lifespan equations. A legal move costs one
// plus the worst successor. For shared choices take max_j min_side, for
// separate choices min_side max_j. Immediate failure has successor rank 0.
function checkRanks({problem:{table},rules,Q,J},ranks) {
  const N=rules.length;
  need(list(ranks,N) && ranks.every(a=>list(a,Q) && a.every(x=>
    x===null || (Number.isSafeInteger(x)&&x>=1&&x<=N*Q))),'逐状态失败深度表的大小或数值有误。');
  for(const [u,{same,branches}] of rules.entries()) for (let q=0;q<Q;q++) {
    const moves=branches.map(({k,slots})=>table[q][k-1].map(t=>
      t===null ? 0 : ranks[slots[0]][t]??Infinity));
    let best=0;
    if (same) {
      for(let j=0;j<J;j++) best=Math.max(best,Math.min(moves[0][j],moves[1][j]));
    } else best=Math.min(...moves.map(row=>Math.max(...row)));
    need((ranks[u][q]??Infinity)===1+best,'第 '+u+' 行状态 '+q+' 的失败深度有误。');
  }
}

// Backwards, a tested bit t after the substitution 1^r 0 tail(k) is
// 1 when t<=r, 0 at r+1, and the old bit t+k-r-1 otherwise. Recognize
// the last case with a unary automaton of required bit indices. The only
// accepting vertex has NO loop: the length must agree exactly.
function machine({rules,reachable,K}) {
  const width=K+1, end=rules.length*width;
  const go=Array.from({length:end+1},()=>new Set());
  for (const u of reachable) {
    const start=u*width;
    for (let i=0;i<K;i++) go[start+i].add(start+i+1);
    if (rules[u].test!==null) go[start+rules[u].test-1].add(end);
  }
  return {width,end,go};
}

function derive({edges,K,charge},{width,end,go}) {
  // All entries in this pass are justified solely by older edges.
  const cache=new Map(), extra=new Map();
  let conflict=null;
  function from(v) {
    if (cache.has(v)) return cache.get(v);
    const path=[new Set([v*width])];
    for (let d=1;d<=K+2;d++) {
      const next=new Set();
      for(const t of path.at(-1)) {
        charge(go[t].size+1);
        for (const c of go[t]) next.add(c);
      }
      path.push(next);
    }
    cache.set(v,path);
    return path;
  }
  for(const {u,v,k,r,name,slot} of edges) {
    const path=from(v), src=u*width+k;
    if (!conflict) for(let t=1;t<=r;t++) if (path[t].has(end)) {
      conflict={row:u,side:name,slot,to:v,bit:t};
      break;
    }
    // Replace the first r+2 symbols at v by k+1 symbols at u.
    const targets=path[r+2];
    charge(targets.size+1);
    for(const c of targets) if (!go[src].has(c)) extra.set(src*(end+1)+c,[src,c]);
  }
  return {extra,conflict};
}
function saturate(data) {
  const graph=machine(data), rounds=[];
  for (;;) {
    const {extra,conflict}=derive(data,graph);
    if (!extra.size) return {rounds,conflict};
    const next=[...extra.values()];
    rounds.push(next);
    for (const [src,c] of next) graph.go[src].add(c);
  }
}

// Replay proof layers in the supplied order. Derivability prevents spurious
// conflicts. Closure forbids missing ones. No solver or iteration count is
// trusted. Multiple valid orderings of independent edges are accepted.
function replayRounds(data,rounds) {
  need(Array.isArray(rounds),'缺少一元自动机的添边记录。');
  const graph=machine(data), {go,end}=graph;
  for (const [i,layer] of rounds.entries()) {
    need(Array.isArray(layer)&&layer.length>0,'添边记录不允许空轮。');
    const {extra}=derive(data,graph);
    for (const pair of layer) {
      need(list(pair,2)&&index(pair[0],end)&&index(pair[1],end+1)&&extra.delete(pair[0]*(end+1)+pair[1]),
        '第 '+(i+1)+' 轮添加了重复或没有依据的边。');
      go[pair[0]].add(pair[1]);
    }
  }
  const {extra,conflict}=derive(data,graph);
  need(!extra.size,'添边没有达到闭包，可能漏掉共用冲突。');
  return conflict;
}
function summarize({problem:{root,start},rules,reachable},ranks,rounds,conflict) {
  const {branches}=rules[root], rootOK=branches.every(b=>b.k===1);
  const denied=[];
  if (rootOK) for(const {name,slots} of branches) {
    const state=start[sides.indexOf(name)], row=slots[0], depth=ranks[row][state];
    if (depth!==null) denied.push({side:name,row,state,depth});
  }
  const stateOK=rootOK ? !denied.length : null, maskOK=conflict===null;
  return {yes:rootOK&&stateOK&&maskOK,rootOK,stateOK,maskOK,denied,conflict,
    reachable:reachable.size,rounds:rounds.length,added:rounds.reduce((s,a)=>s+a.length,0)};
}

export function proveBranchSpectrum(input) {
  try {
    const data=read(input), ranks=eliminate(data), {rounds,conflict}=saturate(data);
    const summary=summarize(data,ranks,rounds,conflict);
    return {ok:true,summary,certificate:{format:BRANCH_FORMAT,problem:data.problem,ranks,rounds,yes:summary.yes}};
  } catch (e) { return {ok:false,error:e.message}; }
}
export function verifyBranchSpectrum(input,proof) {
  try {
    const data=read(input), c=spectrumData(proof);
    fields(c,['format','problem','ranks','rounds','yes'],'分叉证书');
    need(c.format===BRANCH_FORMAT&&sameData(c.problem,data.problem),'分叉证书与给定逆谱或状态表不符。');
    checkRanks(data,c.ranks);
    const conflict=replayRounds(data,c.rounds);
    const summary=summarize(data,c.ranks,c.rounds,conflict);
    need(c.yes===summary.yes,'证书结论与逐项复验不符。');
    return {ok:true,summary};
  } catch(e) { return {ok:false,error:e.message}; }
}
