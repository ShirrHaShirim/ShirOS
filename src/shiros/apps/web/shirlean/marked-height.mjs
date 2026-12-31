// SM120.33, 35. A successful selection is uniform over all assignments
// of a,z satisfying the displayed assumptions. A deletion only rules out
// this finite table of choices. Neither result assumes a fixed axis bound.
import { run, bound } from './lazy-axis-data.mjs';
import { MARKED_HEIGHT_FORMAT, MAX_TRIPLES, keyOf, inspectQuestion } from './marked-height-data.mjs';
import { verifyMarkedHeight } from './marked-height-verify.mjs';
export { markedHeightSource } from './marked-height-data.mjs';
export { verifyMarkedHeight, readMarkedHeight } from './marked-height-verify.mjs';

function construct(q,budget) {
  const start=inspectQuestion(q,budget);
  const graph=new Map(), marks=new Set(q.marks);
  let rowCount=0,edgeCount=0;
  function add(state) {
    const id=keyOf(state);
    if (graph.has(id)) return graph.get(id);
    budget.spend();
    bound(graph.size<MAX_TRIPLES,'达到三元组数量上限');
    const node={state,rows:[],incoming:[],live:0,round:0};
    graph.set(id,node);
    return node;
  }
  const root=add(start);
  // Iteration visits newly inserted entries. Proof generation separately
  // prunes all nodes not required by the actual certificate.
  for (const node of graph.values()) {
    const [p,b,D]=node.state;
    for (const row of q.states[p]) {
      budget.spend();
      bound(++rowCount<=75000,'选行表展开过大');
      const choice={parent:node,edges:[],block:null};
      node.rows.push(choice);
      if (row.sides.some(s=>s.r>b)) {
        choice.block=[]; // Locally inapplicable, including the b=0 sentinel.
        continue;
      }
      node.live++;
      for (let i=0;i<row.sides.length;i++) {
        const {r,next}=row.sides[i];
        const gap=b-r+D;
        const up=marks.has(r+1) ? [r+1,0] : [r,1];
        // The proof points to a real slot in the representative h=b+D.
        function link(tag,slot,pair) {
          budget.spend();
          bound(++edgeCount<=240000,'后继引用过多');
          const child=add([next[tag],...pair]);
          const edge={child,choice,slot,side:i};
          choice.edges.push(edge);
          child.incoming.push(edge);
        }
        if(gap===0) link(0,0,up);
        else {
          link(1,0,[r,2]);
          if (gap>=2) {
            link(2,1,[r,2]);
            link(3,2,[r,2]);
          }
          link(4,2*gap-1,[r,1]);
          link(5,2*gap,up);
        }
      }
    }
  }
  // A choice is removed once, at its first failed edge. FIFO order ensures
  // that each node is marked at exactly the first missing finite depth.
  const queue=[];
  for (const node of graph.values()) {
    if (!node.live) { node.round=1; queue.push(node); }
  }
  for (const node of queue) {
    for (const edge of node.incoming) {
      budget.spend();
      const {choice}=edge;
      if (choice.block!==null) continue;
      choice.block=[edge.side,edge.slot];
      choice.reason=node;
      const parent=choice.parent;
      if (!--parent.live) {
        parent.round=node.round+1;
        queue.push(parent);
      }
    }
  }
  const entries=[],used=new Set([root]);
  for (const node of used) {
    budget.spend();
    if(root.round===0) {
      const row=node.rows.findIndex(choice=>choice.block===null);
      entries.push({state:node.state,row});
      for(const edge of node.rows[row].edges) used.add(edge.child);
    } else {
      const blocks=node.rows.map(choice=>{
        if (choice.reason) used.add(choice.reason);
        return choice.block;
      });
      entries.push({state:node.state,round:node.round,blocks});
    }
  }
  return {format:MARKED_HEIGHT_FORMAT,question:q,
    kind:root.round===0 ? 'selection':'deletion',entries};
}

export function searchMarkedHeight(question,options={}) {
  const candidate=run(options,[question],(budget,q)=>{
    // Reserve a separate replay budget. No search state is sent to replay.
    const maxWork=Math.ceil(budget.maxWork/2);
    budget.spend(maxWork);
    const certificate=construct(q,budget);
    return {certificate, replay:{maxWork,maxAxis:budget.maxAxis,maxDepth:budget.maxDepth}};
  });
  if (!candidate.certificate) return candidate;
  return verifyMarkedHeight(question,candidate.certificate,candidate.replay);
}
