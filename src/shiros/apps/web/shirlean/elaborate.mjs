// Ordered presentations and their proof obligations. No imports from search.
import { Budget, FORMAT, Issue, LIMITS, Pool, fragment, limit } from './core.mjs';
import { record, requireEvidence, verify } from './kernel.mjs';
import { scan } from './scan.mjs';
import { fill } from './fill.mjs';
import { arrowDecision } from './arrow-kernel.mjs';
import { parse } from './syntax.mjs';
import { statement } from './printing.mjs';
import { call, conclusion, equation } from './notation.mjs';
import { derive } from './proof.mjs';
import { Ruler } from './ruler.mjs';
import { programs, select, caseText } from './varying.mjs';
import { arrowCellsSource } from './library.mjs';
import { basis } from './basis.mjs';
import { addState, closeTree, cylinder } from './tree.mjs';

// Read a host-provided object just once. During verification even a getter
// on the original object cannot change an already checked row.
function snapshot(input) {
  let data;
  try { data = JSON.stringify(input); }
  catch { throw new Issue('certificate','证书必须是有限的 JSON 数据'); }
  requireEvidence(typeof data === 'string','缺少证书数据');
  if (data.length > LIMITS.fileBytes || new TextEncoder().encode(data).length > LIMITS.fileBytes)
    limit('证书过大');
  return JSON.parse(data);
}

function expect(condition, message, at) {
  if (!condition) throw new Issue('presentation', message, at);
}

class Context {
  names = new Map();
  aliases = new Map();
  facts = new Map();
  equations = [];
  products = new Set();
  constructor(run) {
    this.run = run;
    this.pool = new Pool(run.budget);
  }
  mark(n) {
    if (!this.row.refs.includes(n)) this.row.refs.push(n);
  }
  fresh(name) {
    expect(!this.names.has(name) && !this.aliases.has(name) && !this.facts.has(name),
      '名字「' + name + '」已经用过');
  }
  declare(name) {
    this.fresh(name);
    this.mark(3);
    const x = this.pool.name(name);
    this.names.set(name,x);
    return x;
  }
  assume(a,b) {
    this.mark(23);
    this.equations.push({a,b,line:this.row.line});
    this.row.givens.push(equation(a.text,b.text));
    this.run.stats.conditions++;
  }
  decide(a,b,label,expected = true,at) {
    const {stats,answers,supply} = this.run;
    if (answers.length >= LIMITS.judgments) limit('待检查的等式过多',at);
    const f = fragment(this,a,b);
    const supplied = supply(f,answers.length);
    const evidence = this.run.replaying ? supplied : snapshot(supplied);
    const result = verify(f,evidence);
    const accepted = expected === null || result.equal === expected;
    const detail = {label, a:a.text, b:b.text, expected, accepted,
      terms:f.D.length, base:f.base, ...result};
    this.row.checks.push(detail);
    answers.push(evidence);
    stats.terms = Math.max(stats.terms, f.D.length);
    if (result.equal) { stats.equal++; stats.steps += result.steps.length; }
    else stats.separated++;
    if (!accepted) {
      const message = result.equal ? '两项已有同余推导' : '两项在当前呈示下不同余';
      throw new Issue(result.equal ? 'equal' : 'distinct',label + '未通过，' + message +
        '。' + a.text + (result.equal ? ' == ' : ' != ') + b.text,at);
    }
    return result.equal;
  }
  equal(a,b,label,at) { return this.decide(a,b,label,true,at); }
  type(x,a,b,label = '源靶') {
    this.equal(this.pool.unary('s',x),a,label + ' · 源');
    this.equal(this.pool.unary('t',x),b,label + ' · 靶');
  }
  compose(y,k,x,label = '复合',at) {
    this.mark(k ? 13 : 16);
    const key = y.id + ':' + k + ':' + x.id;
    if (!this.products.has(key)) {
      const s = this.pool.unary('s',y,k), t = this.pool.unary('t',x,k);
      try {
        this.equal(s,t,label + ' · 第 ' + k + ' 轴接合',at);
      } catch (e) {
        if (e.code === 'distinct') {
          e.code = 'unformed';
          e.message = '第 ' + k + ' 轴复合尚未形成。缺少 ' + equation(s.text,t.text);
        }
        throw e;
      }
      this.products.add(key);
    }
    // Zero-axis composition is an abbreviation after a proof, not a new node.
    return k === 0 ? x : this.pool.product(y,k,x);
  }
  term(a) {
    if (a.kind === 'length')throw new Issue('family','正整数只能给通式的间隔参数',a.at);
    if (a.kind === 'call') {
      const def = this.run.definitions.get(a.name);
      expect(def,'找不到已完成的箭胞定义「' + a.name + '」',a.at);
      const params = def.start.params;
      expect(a.named || a.args.length === params.length,
        a.name + ' 需要 ' + params.length + ' 个参数，实际为 ' + a.args.length + ' 个',a.at);
      const args = a.named ? a.args : a.args.map((x,i) => [params[i],x]);
      // A definition expands to an existing term in the caller's scope.
      // It cannot add a primitive name, operation or assumption to that scope.
      return this.substitute(def,{args,at:a.at})(def.value);
    }
    if (a.kind === 'name') {
      const t = this.names.get(a.name) || this.aliases.get(a.name);
      expect(t,'尚未声明「' + a.name + '」',a.at);
      return t;
    }
    if (a.kind === 'M') return this.compose(this.term(a.y),a.k,this.term(a.x),'复合',a.at);
    this.mark(a.kind === 'I' ? 17 : 6);
    if (a.count !== 1) this.mark(a.kind === 'I' ? 18 : 10);
    return this.pool.unary(a.kind,this.term(a.arg),a.count);
  }
  // The concrete judgment is saved in its original context for 1.1.24.
  lookup(a,b,stmt) {
    const ctx=this,run=this.run,{stats}=run,row=this.row;
    const f=Object.freeze({...fragment(ctx,a,b),query:'arrow'});
    if(run.answers.length>=LIMITS.judgments)limit('判断过多',stmt);
    const r=run.supply(f,run.answers.length);
    const evidence=run.replaying?r:snapshot(r);
    // Interior equality obligations follow this entry in replay order.
    run.answers.push(evidence);
    const {term,...info}=arrowDecision(f,ctx,evidence,!!stmt.name);
    row.arrowProof={from:a.text,to:b.text,...info};
    ctx.mark(7);
    if(info.found) {
      ctx.mark(13);ctx.mark(14);ctx.mark(15);ctx.mark(17);
      row.state='proved';
      row.note=(stmt.name?stmt.name+' = ':'已有箭项　')+
        (info.witness||('共用子项的 '+info.program.length+' 行构造'));
      expect(stmt.kind!=='noArrow','旧表中已有所问的箭。请查看构造',stmt);
      if (stmt.name)ctx.aliases.set(stmt.name,term);
    } else {
      ctx.mark(266);ctx.mark(267);
      row.state='excluded';
      row.note='旧表中无此箭　'+a.text+' → '+b.text;
      expect(!stmt.name,'旧呈示中没有可供取名的箭。请查看闭合表',stmt);
    }
    stats.terms=Math.max(stats.terms,f.D.length);
    const key=info.found?'witnesses':'excluded';
    stats[key]=(stats[key]||0)+1;
    return info.found;
  }
  goal(g, resolve = t => this.term(t), proof = null) {
    const op = g.op, a = resolve(g.a), b = g.b && resolve(g.b), c = g.c && resolve(g.c);
    const k = resolve.stretch && (op==='reverse'||op==='parallel')
      ? resolve.stretch(g.a,g.k) : g.k ?? 1;
    const face = (x,dir,n = k) => this.pool.unary(dir,x,n);
    if (op === 'hasArrow') {
      expect(this.lookup(a,b,{kind:'hasArrow'}),'旧呈示中没有所要求的箭');
    } else if (op === 'type') {
      this.mark(7);
      this.type(a,b,c);
    } else if (op === 'frame') {
      this.mark(21);
      this.equal(face(a,'s',k+1),b,'底界 · ' + (k+1) + ' 重源');
      this.equal(face(a,'t',k+1),c,'底界 · ' + (k+1) + ' 重靶');
      this.equal(face(b,'s',1),face(c,'s',1),'底界平行 · 同源');
      this.equal(face(b,'t',1),face(c,'t',1),'底界平行 · 同靶');
    } else if (op === 'reverse') {
      this.mark(8);
      this.equal(face(a,'s'),face(b,'t'),'反向 · 源对靶');
      this.equal(face(a,'t'),face(b,'s'),'反向 · 靶对源');
    } else if (op === 'parallel') {
      this.mark(8);
      this.equal(face(a,'s'),face(b,'s'),'平行 · 同源');
      this.equal(face(a,'t'),face(b,'t'),'平行 · 同靶');
    } else if (op === 'equal') {
      if (proof) derive(this,proof,{a,b});
      else this.equal(a,b,'同余');
    }
    this.row.note = conclusion(op,a.text,b?.text,c?.text,k);
    this.row.state = 'proved';
    return {op,k,a,b,c};
  }
  substitute(thm, stmt) {
    const env = new Map();
    const at = stmt.at || stmt;
    this.mark(24);
    if(thm.classified)throw new Issue('family','classify 给出分情况的判定，不能当作已证定理代入',at);
    if(thm.variants){
      const expanded=select(thm.variants,stmt.args,at);
      stmt={...stmt,args:expanded.args};
      thm=expanded.thm;
      (this.row.cases??=[]).push({name:thm.start.name,...expanded.meta});
    }
    this.row.calls.push({name:thm.start.name,kind:thm.start.kind,line:thm.start.line,builtin:!!thm.builtin});
    const label = thm.start.kind === 'def' ? '定义' : '定理';
    const spec=thm.ruler?.specialize(stmt.args,at);
    for (const [name,expr] of spec?.terms ?? stmt.args) {
      const variable = thm.scope.names.get(name);
      expect(variable,label + '中没有参数「' + name + '」',at);
      expect(!env.has(variable),'重复代入「' + name + '」',at);
      env.set(variable,this.term(expr));
    }
    for (const [name,x] of thm.scope.names) expect(env.has(x),'尚未代入参数「' + name + '」',at);
    const subst = x => {
      if (!env.has(x)) env.set(x,x.op === 'M'
        ? this.compose(subst(x.a),spec ? spec.length(x,x.k) : x.k,subst(x.b),'代换',at)
        : this.pool.unary(x.op,subst(x.a),spec ? spec.length(x.op==='I'?x:x.a) : 1));
      return env.get(x);
    };
    if(spec)subst.stretch=spec.length;
    subst.goal=thm.goal;
    for (const {a,b,line} of thm.scope.equations)
      this.equal(subst(a),subst(b),thm.start.name + ' · ' + (thm.builtin ? '库' : '原') + '第 ' + line + ' 行',at);
    return subst;
  }
}

function resultRow(stmt, section) {
  return {line:stmt.line, last:stmt.last ?? stmt.line, column:stmt.column, raw:stmt.raw, kind:stmt.kind,
    scope:section || '', state:'checked', note:'', checks:[], givens:[], calls:[], refs:[]};
}

export function elaborate(source, supply) {
  return execute(source, supply, null);
}

function execute(source, supply, certificate, exports = null) {
  const stats = {conditions:0, goals:0, equal:0, separated:0, steps:0, terms:0, trees:0};
  const read = (_,i) => {
    requireEvidence(i < certificate.answers.length,'证书遗漏了一个判断');
    return certificate.answers[i];
  };
  const theorems = exports || new Map();
  const run = {supply:certificate ? read : supply, stats, theorems, definitions:new Map(), budget:new Budget(), answers:[],
    replaying:certificate !== null};
  const global = new Context(run), rows = [];
  let library, imported;
  let ctx = global, section = null, tree = null, last = null;
  try {
    for (const raw of programs(parse(source),run.budget)) {
      last = raw;
      const stmt=section?.ruler ? section.ruler.read(raw) : raw;
      const row = resultRow(stmt,section?.start.name || tree?.start.name);
      if(raw.branch||section?.start.branch) row.branch=raw.branch||section.start.branch;
      if (section?.ruler) {
        row.family=section.start.name;
        if (stmt.kind !== 'end') row.statement = statement(raw.original||raw);
      }
      if (section?.start.kind === 'theorem' || section?.ruler) {
        row.inTheorem = true;
        row.conditionCount = ctx.equations.length;
        row.scopeStart = section.start.line;
      }
      rows.push(row);
      ctx.row = row;
      if (exports && !section && stmt.kind !== 'theorem')
        throw new Issue('presentation','基础库在顶层只能声明定理');
      if (section?.goal && stmt.kind !== 'end') throw new Issue('presentation','结论之后应以 } 结束定理');
      if (section?.start.kind === 'def') {
        expect(!section.value || stmt.kind === 'end','return 之后应以 } 结束定义');
        expect(['let','assume','return','end'].includes(stmt.kind),
          '定义内只允许 assume、给已有项取别名的 let 及 return。请把新名字放在参数表中');
      }
      if (section?.start.kind==='scan' && stmt.kind!=='end') {
        expect(!section.query,'每个 scan 只接受一项判断',stmt);
        section.query=stmt;
        for(const ref of [262,264,268])ctx.mark(ref);
        const result=scan(ctx,section.start,stmt);
        row.scan=result;
        row.note='共 '+result.branches.length+' 个非空分区 · '+result.states+' 个读位状态';
        row.state='proved';
        stats.goals++; stats.scans=(stats.scans||0)+1;
        continue;
      }
      switch (stmt.kind) {
        case 'scan':
          expect(!section&&!tree,'只能在呈示顶层用 scan',stmt);
          section={start:stmt,row}; row.state='open';
          row.note='同时读取正整数 '+stmt.params.join('、');
          break;
        case 'solve':
          expect(!section&&!tree,'只在呈示顶层求填写',stmt);
          section={start:stmt,row,requirements:[]};
          row.state='open';
          row.note='待填 '+stmt.params.join('、');
          break;
        case 'require':
          expect(section?.start.kind==='solve','require 须写在 solve 内',stmt);
          section.requirements.push(stmt);
          row.state='open';row.note='填写要求，未加入旧呈示';
          break;
        case 'import': {
          expect(!exports && rows.length === 1 && stmt.name === 'ArrowCells',
            '仅允许在稿首写一次 import ArrowCells');
          expect(arrowCellsSource,'未能读取随工作台安装的 ArrowCells.shir');
          if (certificate) {
            const lib = certificate.library;
            requireEvidence(record(lib,['format','source','answers']) &&
              lib.format === FORMAT && lib.source === arrowCellsSource && Array.isArray(lib.answers),
              '基础库原文或证书与本机版本不符');
          }
          // The library is a program with its own global scope and replay
          // cursor. Only successfully closed theorem declarations cross over.
          const checked = execute(arrowCellsSource,supply,certificate?.library || null,theorems);
          if (!checked.ok)
            throw new Issue(checked.issue.code,'基础库第 ' + checked.issue.line + ' 行 ' +
              checked.issue.message,stmt);
          library = checked.certificate;
          imported = checked.basis;
          stats.imported = theorems.size;
          row.state = 'library';
          row.note = '已验算 ArrowCells 的 ' + theorems.size + ' 条定理，共 ' + checked.stats.steps + ' 步';
          row.signatures = Array.from(theorems,([name,t]) => {
            const {op,a,b,c,k} = t.goal;
            return {head:call(name,...t.scope.names.keys()),
              assumptions:t.scope.equations.map(h => equation(h.a.text,h.b.text)),
              goal:conclusion(op,a.text,b?.text,c?.text,k)};
          });
          break;
        }
        case 'cell':
          for (const name of stmt.names) ctx.declare(name);
          row.state = 'declared';
          row.note = '引入 ' + stmt.names.join('、');
          break;
        case 'bridge':
        case 'arrow': {
          ctx.mark(7);
          // arrow can impose parallelism (1.1.23). bridge must prove it first.
          const a = ctx.term(stmt.s), b = ctx.term(stmt.t);
          if (stmt.kind === 'bridge') {
            // Both obligations are checked in the OLD presentation.
            ctx.equal(ctx.pool.unary('s',a),ctx.pool.unary('s',b),'添名前 · 同源',stmt);
            ctx.equal(ctx.pool.unary('t',a),ctx.pool.unary('t',b),'添名前 · 同靶',stmt);
            ctx.mark(8);
          }
          const x = ctx.declare(stmt.name);
          if (stmt.kind === 'bridge') {
            row.freshComparison=true;
            stats.bridges=(stats.bridges||0)+1;
          }
          ctx.assume(ctx.pool.unary('s',x),a);
          ctx.assume(ctx.pool.unary('t',x),b);
          row.state = 'given';
          row.note = row.freshComparison
            ? '已在先前呈示中证明平行。另给新名 '+stmt.name+' 和两条边界条件'
            : '新增两条边界条件，同时使 ' + call('parallel',a.text,b.text) + ' 成立';
          break;
        }
        case 'assume': {
          const a = ctx.term(stmt.a), b = ctx.term(stmt.b);
          ctx.assume(a,b);
          row.state = 'given';
          row.note = '加入当前呈示';
          break;
        }
        case 'let': {
          ctx.fresh(stmt.name);
          const value = ctx.term(stmt.a);
          ctx.aliases.set(stmt.name,value);
          row.note = '展开为 ' + value.text;
          row.state = 'alias';
          break;
        }
        case 'check':
          ctx.goal({op:'formed',a:stmt.a});
          stats.goals++;
          break;
        case 'have': {
          ctx.fresh(stmt.name);
          const {a,b} = derive(ctx,stmt.proof);
          ctx.facts.set(stmt.name,{a,b,line:stmt.line});
          row.state = 'proved';
          row.note = stmt.name + '  ' + equation(a.text,b.text);
          break;
        }
        case 'prove':
          ctx.goal(stmt.goal,undefined,stmt.proof);
          stats.goals++;
          break;
        case 'classifyArrow':
        case 'findArrow':
        case 'noArrow': {
          if(stmt.kind==='classifyArrow')expect(section?.ruler,'classifyArrow 只能放在通式末行',stmt);
          if(stmt.name)ctx.fresh(stmt.name);
          const found=ctx.lookup(ctx.term(stmt.a),ctx.term(stmt.b),stmt);
          if(stmt.kind==='classifyArrow'){
            section.classified=row.classification=found?'witness':'excluded';
            row.note=found?'有一支现成的箭':'在此呈示中不存在这支箭';
            section.goal={op:'classified'};
            stats.classified=(stats.classified||0)+1;
          }
          stats.goals++;
          break;
        }
        case 'classify': {
          expect(section?.ruler,'classify 只能放在通式末行',stmt);
          let answer;
          try {
            const a=ctx.term(stmt.a), b=ctx.term(stmt.b);
            answer=ctx.decide(a,b,'分情况判等',null)?'equal':'separate';
          } catch(err) {
            // Only a verified negative seam counts as nonformation.
            const lastCheck=row.checks.at(-1);
            if(!(err instanceof Issue) || err.code!=='unformed'||lastCheck?.equal!==false||
                !lastCheck.model||lastCheck.accepted!==false)throw err;
            lastCheck.accepted=true;
            lastCheck.expected=null;
            answer='unformed';
          }
          row.note={equal:'同余',separate:'已形成且不同余',unformed:'接缝不成立，复合未形成'}[answer];
          row.state=answer==='equal'?'proved':answer==='separate'?'separated':'unformed';
          row.classification=answer;
          section.classified=answer;
          section.goal={op:'classified'};
          stats.classified=(stats.classified||0)+1;
          stats.goals++;
          break;
        }
        case 'compare':
        case 'separate': {
          const a = ctx.term(stmt.a), b = ctx.term(stmt.b);
          const eq = ctx.decide(a,b,'判等',stmt.kind === 'compare' ? null : false);
          row.state = eq ? 'proved' : 'separated';
          row.note = eq ? equation(a.text,b.text) : call('separate',a.text,b.text);
          stats.goals++;
          break;
        }
        case 'def':
        case 'family':
        case 'theorem':
          row.declaration = {name:stmt.name, header:stmt.kind + ' ' + call(stmt.name,...stmt.params)
            + (stmt.varying?' '+call('varying',...stmt.original.ruler):stmt.ruler?' '+call('along',...stmt.ruler):'')};
          expect(!section && !tree,'声明不能嵌套');
          expect((!theorems.has(stmt.name) || (stmt.family && theorems.get(stmt.name)?.variants===stmt.family)) &&
            !run.definitions.has(stmt.name),'定义或定理名已经用过');
          section = {start:stmt,scope:new Context(run),row,builtin:Boolean(exports)};
          if(stmt.kind==='family')section.ruler=new Ruler(stmt,run.budget);
          ctx = section.scope;
          ctx.row = row;
          for (const name of stmt.params) ctx.declare(name);
          row.state = 'open';
          row.note = '独立呈示';
          break;
        case 'return':
          expect(section?.start.kind === 'def','return 只能在定义内部使用');
          section.value = ctx.term(stmt.a);
          row.state = 'alias';
          row.note = '展开为 ' + section.value.text;
          break;
        case 'show':
          expect(section?.start.kind === 'theorem'||section?.ruler,'show 只能在定理内部使用，直接检查请用 prove');
          section.goal = ctx.goal(stmt.goal,undefined,stmt.proof);
          stats.goals++;
          break;
        case 'apply': {
          const thm = theorems.get(stmt.name);
          expect(thm,'尚无已完成的定理「' + stmt.name + '」');
          const subst=ctx.substitute(thm,stmt);
          ctx.goal(subst.goal,subst);
          stats.goals++;
          break;
        }
        case 'cylinder': {
          const u = ctx.term(stmt.a), v = ctx.term(stmt.b);
          const cells = stmt.cells.map(t => ctx.term(t));
          cylinder(ctx,stmt.k,u,v,cells);
          row.state = 'proved';
          row.note = stmt.k + ' 阶比较筒 · ' + cells.length + ' 个位置';
          stats.goals++;
          break;
        }
        case 'tree':
        case 'standard':
          row.declaration = {name:stmt.name, header:stmt.kind + ' ' + stmt.name +
            (stmt.k > 1 ? '(axis=' + stmt.k + ')' : '')};
          expect(!tree && !section,'逆树块须独立书写');
          tree = {start:stmt,states:new Map(),row};
          row.state = 'open';
          row.note = '等待核对所有后继';
          break;
        case 'state':
          expect(tree,'状态应写在逆树内部');
          addState(ctx,tree,stmt);
          row.state = 'open';
          break;
        case 'end':
          if(section?.start.kind==='scan'){
            expect(section.query,'scan 缺少 classify 或 classifyArrow',stmt);
            section.row.state=row.state='proved';
            row.note='覆盖全部正整数参数，未改变旧呈示';
            section=null;
            break;
          }
          if(section?.start.kind==='solve'){
            const result=fill(ctx,section.start,section.requirements);
            const size=result.solutions.length;
            row.filling=result;
            row.state='proved';
            row.note='共 '+size+' 份填写 · '+result.trials+' 种搭配 · 按旧同余去重';
            section.row.state='proved';
            section.row.note='已列完 '+result.names.join('、')+' 的全部填写';
            section=null;
            stats.goals++;stats.fills=(stats.fills||0)+1;
            break;
          }
          if (tree) {
            const witness = closeTree(ctx,tree);
            ctx.row = row;
            row.tree = witness;
            row.state = 'proved';
            row.note = witness.spectrum + ' · ' + witness.graph.length + ' 个状态 · ' + witness.edges + ' 条边';
            tree.row.state = 'proved';
            tree.row.note = witness.term + ' · ' + witness.spectrum;
            tree = null;
            stats.trees++; stats.goals++;
          } else {
            expect(section,'没有等待结束的声明或逆树');
            const {kind,name,params} = section.start;
            if (kind === 'def') {
              expect(section.value,'定义缺少 return');
              run.definitions.set(name,section);
              row.state = 'alias';
              section.row.state = 'declared';
              section.row.note = call(name,...params) + ' = ' + section.value.text;
            } else {
              expect(section.goal,'定理缺少 show 结论或 classify 判断');
              row.state = 'proved';
              section.row.state = 'proved';
              section.row.note = '定理已核对 · 参数 ' + [...ctx.names.keys()].join('、');
              // A primitive introduced inside a theorem is also required by
              // substitute(). Keep the written header and the callable one.
              if (kind === 'theorem' && ctx.names.size > params.length)
                section.row.declaration.signature = 'theorem ' + call(name,...ctx.names.keys());
              if(section.ruler) {
                const info=section.ruler.finish();
                section.row.ruler=info;
                section.row.note='已核对任意正间隔 '+info.axes.join('、')+'。下列逐步判断在每段取一格时验算。';
                stats.families=(stats.families||0)+1;
              }
              if(section.start.branch) {
                const family=section.start.family;
                family.sections.push(section);
                section.row.note=caseText(section.start.branch);
                if(section.start.branch.index===1)stats.sweeps=(stats.sweeps||0)+1;
                theorems.set(name,{variants:family,start:family.start,goal:section.goal,classified:section.classified});
              } else theorems.set(name,section);
            }
            row.note = name + ' · 条件 ' + ctx.equations.length + ' 条';
            section = null;
            ctx = global;
            ctx.row = row;
          }
          break;
        default: throw new Issue('syntax','未知指令');
      }
    }
    expect(rows.length,'请先写一行箭胞声明',{line:1,column:1});
    expect(!section && !tree,'块尚未结束，请补写 }',tree?.start || section?.start);
    if (certificate) requireEvidence(run.answers.length === certificate.answers.length,
      '证书末尾有多余的判断');
    const cert = {format:FORMAT,source,answers:run.answers};
    if (library) cert.library = library;
    else if (certificate) requireEvidence(!Object.hasOwn(certificate,'library'),'证书附带了未引用的基础库');
    if (new TextEncoder().encode(JSON.stringify(cert)).length > LIMITS.fileBytes) limit('证书过大');
    return {ok:true, mode:certificate ? 'replay' : 'check', rows, stats, basis:basis(rows,imported), certificate:cert};
  } catch (err) {
    if (!(err instanceof Issue)) throw err;
    const line = err.line || ctx.row?.line || last?.line || 1;
    const issue = {code:err.code,line,column:err.column || ctx.row?.column || 1,message:err.message};
    let row = rows.findLast(r => r.line <= line && line <= r.last);
    if (!row) {
      const raw = typeof source === 'string' ? source.split(/\r\n?|\n/u)[line-1] || '' : '';
      row = resultRow({line,raw,column:issue.column,kind:'error'});
      rows.push(row);
    }
    if(last?.branch || section?.start.branch) issue.message=caseText(last?.branch||section.start.branch)+'。'+issue.message;
    row.line = line;
    row.column = issue.column;
    row.state = 'failed';
    row.note = issue.message;
    return {ok:false, mode:certificate ? 'replay' : 'check', rows, stats, issue};
  }
}

// Verification is bound to the exact source that the reader sees. A certificate
// supplies only proof instructions or finite assignments, never a declaration,
// proof status, rendered statement, or pre-populated equality class.
export function replay(source, cert) {
  try { cert = snapshot(cert); }
  catch (e) {
    return {ok:false,mode:'replay',rows:[],issue:{code:e.code || 'certificate',line:1,column:1,
      message:e.message || '不能读取证书'}};
  }
  if (!(record(cert,['format','source','answers']) || record(cert,['format','source','answers','library'])) ||
      cert.format !== FORMAT ||
      !Array.isArray(cert.answers) || cert.answers.length > LIMITS.judgments ||
      typeof source !== 'string' || cert.source !== source) {
    return {ok:false,mode:'replay',rows:[], issue:{code:'certificate',line:1,column:1,
      message:'证书格式有误或与当前源码不同，请核对版本及原文。'}};
  }
  return execute(source,null,cert);
}
