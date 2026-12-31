// SM89.23–25. These are finite, paired prefixes on simple graphs.
// The proof checker follows both walks at every incidence, including the last batch.
// It never infers an infinite inverse from a successful finite check.
export const INVERSE_TOWER_FORMAT = 'shirlean/inverse-tower/1';
export const INVERSE_TOWER_LIMITS = Object.freeze({
  vertices: 48, edges: 96, depth: 9, label: 64, names: 4096,
  sourceNames: 32, sourceDepth: 3, sourceDegree: 4
});
const LIMIT = INVERSE_TOWER_LIMITS;
const SCOPE = 'finite-prefix';

class InvalidTower extends Error {}
function requireTower(ok, message) {
  if (!ok) throw new InvalidTower(message);
}
function guarded(run) {
  try {
    return run();
  } catch (err) {
    try {
      if (err instanceof InvalidTower) return {ok:false, error:err.message};
    } catch {}
    return {ok:false, error:'无法读取这份逆树记录。'};
  }
}

// Read only the bounded fields required at the current position. In particular,
// neither a custom iterator nor a getter nor toJSON is part of the input grammar.
function field(x, key, where) {
  const d = Object.getOwnPropertyDescriptor(x, key);
  requireTower(d?.enumerable && Object.hasOwn(d, 'value'), where+' 有字段缺失或含间接取值。');
  return d.value;
}
function fields(obj, keys, where) {
  requireTower(obj && typeof obj === 'object' && !Array.isArray(obj), where+' 须为普通记录。');
  const proto = Object.getPrototypeOf(obj);
  requireTower((proto === null || proto === Object.prototype) && Reflect.ownKeys(obj).length === keys.length,
    where+' 的字段不符。');
  return keys.map(k => field(obj,k,where));
}
function list(x, max, where, exact = true) {
  requireTower(Array.isArray(x), where+' 须为数组。');
  const n = Object.getOwnPropertyDescriptor(x,'length')?.value;
  requireTower(Number.isSafeInteger(n) && n >= 0 && n <= max && (!exact || n === max),
    where+(exact ? ' 须有 '+max+' 项。' : ' 保留的项数不能超过 '+max+'。'));
  requireTower(Reflect.ownKeys(x).length === n+1, where+' 不能含空位或额外字段。');
  return Array.from({length:n}, (_,i) => field(x,i,where));
}
function input(spec) {
  const [vs,es,depth,mode] = fields(spec,['vertices','edges','depth','mode'],'题目');
  requireTower(Number.isInteger(depth) && depth >= 1 && depth <= LIMIT.depth,
    '轮数 depth 应为 1 到 '+LIMIT.depth+' 的整数。');
  requireTower(['direct','shared','all','early'].includes(mode),'未知的添名方式。');
  const vertices = list(vs,LIMIT.vertices,'顶点列',false);
  const ids = new Map();
  for (const label of vertices) {
    requireTower(typeof label === 'string' && label.length > 0 && label.length <= LIMIT.label &&
      label.trim() === label && !/[\p{Cc}\p{Cs}\p{Cf}\u2028\u2029]/u.test(label),
      '顶点名应为没有首尾空白、控制字符的非空文字，至多 '+LIMIT.label+' 个码元。');
    requireTower(!ids.has(label),'顶点不得重名。');
    ids.set(label,ids.size);
  }
  const seen = new Set(), used = new Set();
  const edges = list(es,LIMIT.edges,'去回对',false).map((edge,i) => {
    const at = '第 '+(i+1)+' 对';
    const [x,y] = list(edge,2,at);
    requireTower(ids.has(x) && ids.has(y),at+' 的端点没有声明。');
    const a = ids.get(x), b = ids.get(y);
    requireTower(a !== b,at+' 是自环。此处限不同端点。');
    const key = Math.min(a,b)*LIMIT.vertices+Math.max(a,b);
    requireTower(!seen.has(key),at+' 与已有的去回对重复。');
    seen.add(key);
    used.add(x);
    used.add(y);
    return [x,y];
  });
  requireTower(edges.length > 0 && used.size === vertices.length,'至少需要一对去回箭，且不含孤点。');
  return {vertices,edges,depth,mode};
}

function plan({vertices,edges,depth,mode}) {
  let v = vertices.length, e = edges.length, total = 0;
  // Direct costing is 2l at a vertex of degree l, a circuit costs l+1.
  // If each auxiliary arrow needs a candidate, a circuit has l−1 extra pairs.
  const counts = {
    direct:(2 ** (depth+2)-4)*e,
    shared:depth*v + (2 ** (depth+2)-4-2*depth)*e,
    all:v + (2 ** (depth+2)-6)*e
  };
  const rounds = [];
  for (let round=1;round<=depth;round++) {
    const direct = mode === 'direct' || (mode === 'all' && round < depth);
    const policy = direct ? 'direct' : 'circle';
    const names = direct ? 4*e : v+2*e;
    const auxiliary = direct || mode === 'shared' ? 0 : 2*e-v;
    total += names;
    requireTower(total <= LIMIT.names,'本次要列出的有向名超过 '+LIMIT.names+' 个，请减少边数或轮数。');
    rounds.push({round,policy,vertices:v,edges:e,contractions:2*e,names,cumulative:total,auxiliary});
    v += 2*e;
    e = 2*e + auxiliary;
  }
  requireTower(mode === 'early' ? total >= counts.all : total === counts[mode],
    '分批计数与合计式不符。');
  return {vertices:vertices.length,edges:edges.length,depth,mode,total,frontier:e,counts,rounds};
}

function initialGraph(spec) {
  const ids = new Map(spec.vertices.map((name,i) => [name,'p'+(i+1)]));
  return {points:[...ids.values()], pairs:spec.edges.map(([x,y]) => ({from:ids.get(x),to:ids.get(y)}))};
}
function pairNames(round,index) {
  return ['f'+round+'_'+(index+1),'g'+round+'_'+(index+1)];
}
function nextGraph(groups,pairs) {
  const points = [];
  for (const group of groups) {
    points.push(group.lift);
    for (const item of group.returns) points.push(item.loop);
  }
  return {points,pairs};
}

function produce(spec,summary) {
  const rounds = [];
  let graph = initialGraph(spec);
  for (const row of summary.rounds) {
    const r = row.round, names = [], pairs = [];
    let loopCount = 0;
    const byPoint = new Map(graph.points.map((base,i) =>
      [base,{base,lift:'i'+r+'_'+(i+1),returns:[]}]));
    for (const [j,edge] of graph.pairs.entries()) {
      const [f,g] = pairNames(r-1,j);
      byPoint.get(edge.from).returns.push({seam:edge.to,first:f,second:g});
      byPoint.get(edge.to).returns.push({seam:edge.from,first:g,second:f});
    }
    function add(from,to) {
      const id = 'h'+r+'_'+(names.length+1);
      names.push({id,from,to});
      return id;
    }
    const groups = [...byPoint.values()];
    for (const group of groups) {
      const {lift,returns} = group;
      const ring = [lift];
      for (const item of returns) {
        item.loop = 'k'+r+'_'+(++loopCount);
        ring.push(item.loop);
      }
      if (row.policy === 'direct') {
        for (const {loop} of returns) {
          pairs.push({kind:'contraction',from:loop,to:lift,
            forward:[add(loop,lift)],backward:[add(lift,loop)]});
        }
      } else {
        const steps = ring.map((point,i) => add(point,ring[(i+1)%ring.length]));
        for (let i=1;i<ring.length;i++) {
          pairs.push({kind:'contraction',from:ring[i],to:lift,
            forward:steps.slice(i),backward:steps.slice(0,i)});
        }
        if (spec.mode !== 'shared') {
          for (let i=1;i+1<ring.length;i++) {
            pairs.push({kind:'auxiliary',from:ring[i],to:ring[i+1],
              forward:[steps[i]],backward:steps.slice(i+1).concat(steps.slice(0,i))});
          }
        }
      }
    }
    rounds.push({round:r,policy:row.policy,groups,names,pairs});
    graph = nextGraph(groups,pairs);
  }
  return {format:INVERSE_TOWER_FORMAT,scope:SCOPE,input:spec,rounds,total:summary.total,frontier:summary.frontier};
}

// The checker accepts the canonical record order. It reconstructs the obligations
// from the preceding verified pairs, not from claimed incidences in the new batch.
function checkRound(raw,graph,row,mode) {
  const r = row.round, where = '第 '+r+' 轮';
  const [round,policy,rawGroups,rawNames,rawPairs] =
    fields(raw,['round','policy','groups','names','pairs'],where);
  requireTower(round === r && policy === row.policy,where+' 的轮号或许可不符。');
  requireTower(graph.points.length === row.vertices && graph.pairs.length === row.edges,
    where+' 的输入点数或去回对数不符。');
  const groupRows = list(rawGroups,row.vertices,where+'的端点表');
  const nameRows = list(rawNames,row.names,where+'的有向名表');
  const pairRows = list(rawPairs,row.contractions+row.auxiliary,where+'的去回表');
  const incident = new Map(graph.points.map(p => [p,[]]));
  for (let j=0;j<graph.pairs.length;j++) {
    const {from,to} = graph.pairs[j];
    requireTower(from !== to && incident.has(from) && incident.has(to),where+' 的前一轮含非法端点。');
    incident.get(from).push(j);
    incident.get(to).push(j);
  }
  const groups = [], names = [], pairs = [], arrows = new Map();
  let addressed = 0;
  function readName(source,target) {
    const index = names.length;
    const at = where+'第 '+(index+1)+' 个有向名';
    const [id,from,to] = fields(nameRows[index],['id','from','to'],at);
    requireTower(id === 'h'+r+'_'+(index+1) && from === source && to === target,
      at+' 的名字、源或靶与该点许可的箭不合。');
    names.push({id,from,to});
    arrows.set(id,{from,to});
  }
  // A path is read in travel order. Verify each actual junction instead of
  // comparing the supplied list with a second run of the certificate writer.
  function walk(rawSteps,start,end,length,at) {
    const steps = list(rawSteps,length,at);
    let current = start;
    for (const step of steps) {
      const arrow = arrows.get(step);
      requireTower(arrow && arrow.from === current,at+' 引用了未知的名字或在途中断开。');
      current = arrow.to;
    }
    requireTower(current === end,at+' 未到规定终点。');
    return steps;
  }
  function readPair(kind,source,target,len,backLen) {
    const j = pairs.length;
    const at = where+'第 '+(j+1)+' 对';
    const [type,from,to,left,right] =
      fields(pairRows[j],['kind','from','to','forward','backward'],at);
    requireTower(type === kind && from === source && to === target,at+' 的任务或两面不符。');
    const forward = walk(left,from,to,len,at+'的去程');
    const backward = walk(right,to,from,backLen,at+'的回程');
    pairs.push({kind,from,to,forward,backward});
  }
  for (let i=0;i<graph.points.length;i++) {
    const point = graph.points[i], at = where+'端点 '+point;
    const [base,lift,items] = fields(groupRows[i],['base','lift','returns'],at);
    requireTower(base === point && lift === 'i'+r+'_'+(i+1),at+' 的提升或原端点有误。');
    const indexes = incident.get(point);
    const returns = [], slots = list(items,indexes.length,at+'的往返');
    const neighbors = new Set();
    for (const [k,j] of indexes.entries()) {
      const prev = graph.pairs[j], reverse = point === prev.to;
      const [loop,seam,first,second] = fields(slots[k],['loop','seam','first','second'],at+'的往返');
      const [f,g] = pairNames(r-1,j);
      requireTower(loop === 'k'+r+'_'+(++addressed) && seam === (reverse ? prev.from : prev.to) &&
        first === (reverse ? g : f) && second === (reverse ? f : g),
        at+' 的接缝、往返顺序或候选与上一轮不合。');
      requireTower(!neighbors.has(seam),at+' 出现重复接缝。');
      neighbors.add(seam);
      returns.push({loop,seam,first,second});
    }
    groups.push({base,lift,returns});
    if (policy === 'direct') {
      for (const {loop} of returns) {
        readName(loop,lift);
        readName(lift,loop);
        readPair('contraction',loop,lift,1,1);
      }
    } else {
      let previous = lift;
      for (const {loop} of returns) {
        readName(previous,loop);
        previous = loop;
      }
      readName(previous,lift);
      const l = returns.length;
      for (let k=0;k<l;k++) readPair('contraction',returns[k].loop,lift,l-k,k+1);
      if (mode !== 'shared') {
        for (let k=1;k<l;k++) readPair('auxiliary',returns[k-1].loop,returns[k].loop,1,l);
      }
    }
  }
  requireTower(addressed === row.contractions && names.length === nameRows.length && pairs.length === pairRows.length,
    where+' 没有恰好办完所列的各项。');
  return {round,policy,groups,names,pairs};
}

function validate(spec,certificate) {
  const given = input(spec);
  const summary = plan(given);
  const [format,scope,copy,rs,total,frontier] =
    fields(certificate,['format','scope','input','rounds','total','frontier'],'证书');
  requireTower(format === INVERSE_TOWER_FORMAT && scope === SCOPE,'只接受指定版本的有限前缀证书。');
  const original = input(copy);
  requireTower(original.depth === given.depth && original.mode === given.mode &&
    given.vertices.length === original.vertices.length && given.edges.length === original.edges.length &&
    given.vertices.every((v,i) => v === original.vertices[i]) &&
    given.edges.every(([x,y],i) => x === original.edges[i][0] && y === original.edges[i][1]),
    '证书所用的原图、次序、轮数或许可与题目不符。');
  const rows = list(rs,given.depth,'轮次表');
  const rounds = [];
  let graph = initialGraph(given), spent = 0;
  for (let i=0;i<rows.length;i++) {
    const checked = checkRound(rows[i],graph,summary.rounds[i],given.mode);
    spent += checked.names.length;
    requireTower(spent === summary.rounds[i].cumulative,'累计名数与逐项检查结果不同。');
    rounds.push(checked);
    graph = nextGraph(checked.groups,checked.pairs);
  }
  requireTower(total === spent && total === summary.total &&
    frontier === graph.pairs.length && frontier === summary.frontier,'总数或待续的去回对数有误。');
  return {spec:given,summary,rounds};
}

export function inverseTowerExample() {
  return {vertices:['P','Q','R'],edges:[['P','Q'],['P','R']],depth:2,mode:'all'};
}
export function buildInverseTower(spec) {
  return guarded(() => {
    const given = input(spec), summary = plan(given);
    return {ok:true,summary,certificate:produce(given,summary)};
  });
}
export function verifyInverseTower(spec,certificate) {
  return guarded(() => ({ok:true,summary:validate(spec,certificate).summary}));
}

// Indexed aliases keep labels out of the executable program. Every nontrivial
// declaration is preceded by an actual parallelism check in the earlier table.
function shirSource({spec,summary,rounds}) {
  requireTower(summary.total <= LIMIT.sourceNames && spec.depth <= LIMIT.sourceDepth &&
    rounds.every(row => row.groups.every(group => group.returns.length <= LIMIT.sourceDegree)),
    '导出原稿仅限 '+LIMIT.sourceDepth+' 轮、'+LIMIT.sourceNames+' 个后添名且每处至多 '+
    LIMIT.sourceDegree+' 道往返。可继续按有限证书复验本例。');
  const lines = [
    '// SM89.23–25。只核有限前缀，末轮仍有 '+summary.frontier+' 对待续。',
    '// p1、p2 等依原顶点次序编号。f 与 g 依每轮去回表的次序编号。',
    'let o = cell()'
  ];
  function declare(id,x,y) {
    lines.push('prove parallel('+x+', '+y+')','let '+id+' = arrow('+x+', '+y+')');
  }
  const graph = initialGraph(spec);
  for (const p of graph.points) lines.push('let '+p+' = arrow(o, o)');
  for (const [i,{from,to}] of graph.pairs.entries()) {
    const [f,g] = pairNames(0,i);
    declare(f,from,to);
    declare(g,to,from);
    lines.push('prove reverse('+f+', '+g+')');
  }
  // The newest step is the first argument of C_1, with no implicit reassociation.
  const term = steps => steps.reduce((prior,step) => 'compose('+step+', '+prior+')');
  for (const {round,groups,names,pairs} of rounds) {
    lines.push('','// 第 '+round+' 轮，共 '+names.length+' 个有向名。');
    for (const {base,lift,returns} of groups) {
      lines.push('let '+lift+' = identity('+base+')');
      for (const {loop,first,second} of returns) {
        lines.push('let '+loop+' = compose('+second+', '+first+')',
          'prove boundary('+loop+', '+base+', '+base+')');
      }
    }
    for (const {id,from,to} of names) declare(id,from,to);
    for (const [j,p] of pairs.entries()) {
      const [f,g] = pairNames(round,j);
      if (p.kind === 'auxiliary') lines.push('// 另列一支辅助箭与它的回程。');
      lines.push('let '+f+' = '+term(p.forward),'let '+g+' = '+term(p.backward),
        'prove boundary('+f+', '+p.from+', '+p.to+')',
        'prove boundary('+g+', '+p.to+', '+p.from+')',
        'prove reverse('+f+', '+g+')');
    }
  }
  return lines.join('\n')+'\n';
}
export function inverseTowerSource(spec,certificate) {
  return guarded(() => ({ok:true,source:shirSource(validate(spec,certificate))}));
}

// Plain text for reading outside the editor. Use textContent in the browser.
export function inverseTowerText(spec,certificate) {
  return guarded(() => {
    const {spec:given,summary,rounds} = validate(spec,certificate);
    const modes = {
      direct:'往返与提升逐对直接相接',
      shared:'每点绕圈，允许中间的辅助名免配逆',
      all:'辅助名也配逆，前几轮直添，末轮绕圈',
      early:'辅助名也配逆，每轮都绕圈'
    };
    const lines = ['SM89 有限逆树前缀，共 '+given.depth+' 轮。'+modes[given.mode]+'。',
      '顶点依次为 '+given.vertices.map((x,i) => 'p'+(i+1)+' = '+JSON.stringify(x)).join('，')+'。',
      '下列去回箭按行进顺序书写，多步时从左边两步起逐次接合。'];
    for (const [j,{from,to}] of initialGraph(given).pairs.entries()) {
      const [f,g] = pairNames(0,j);
      lines.push(f+' 从 '+from+' 到 '+to+'，候选 '+g+' 从 '+to+' 到 '+from+'。');
    }
    for (const row of rounds) {
      lines.push('','第 '+row.round+' 轮'+(row.policy === 'direct' ? '逐对直添' : '按点绕圈')+
        '，共 '+row.names.length+' 名。');
      for (const {base,lift,returns} of row.groups) {
        lines.push(lift+' = I('+base+')');
        for (const {loop,seam,first,second} of returns)
          lines.push(loop+' = C₁('+second+', '+first+')，从 '+base+' 经 '+seam+' 回来。');
      }
      for (const {id,from,to} of row.names) lines.push('给 '+id+' 从 '+from+' 到 '+to+'。');
      for (const [j,p] of row.pairs.entries()) {
        const [f,g] = pairNames(row.round,j);
        lines.push((p.kind === 'contraction' ? '收缩' : '辅助')+' '+p.from+' → '+p.to+
          ' 用 '+f+' = '+p.forward.join('、')+'，回程用 '+g+' = '+p.backward.join('、')+'。');
      }
    }
    lines.push('','合计 '+summary.total+' 个后添有向名。末轮 '+summary.frontier+
      ' 对仍待继续，所列前缀没有给出无限见证。');
    return {ok:true,text:lines.join('\n')};
  });
}
