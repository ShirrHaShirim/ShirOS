import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {check,extendModel,formatSource,replay,FORMAT,LIMITS} from '../src/shiros/apps/web/shirlean/index.mjs';
import {extendPair} from '../src/shiros/apps/web/shirlean/extension.mjs';
import {elaborate} from '../src/shiros/apps/web/shirlean/elaborate.mjs';
import {examples} from '../src/shiros/apps/web/shirlean/examples.mjs';

const ex = id => examples.find(e => e.id === id).source;
function accept(source) {
  const r = check(source);
  assert.equal(r.ok,true,JSON.stringify(r.issue));
  const again = replay(source,JSON.parse(JSON.stringify(r.certificate)));
  assert.equal(again.ok,true,JSON.stringify(again.issue));
  assert.deepEqual(again.stats,r.stats);
  assert.deepEqual(again.basis,r.basis);
  assert.deepEqual(again.rows,r.rows);
  return r;
}
function reject(source,code) {
  const r = check(source);
  assert.equal(r.ok,false,source);
  assert.equal(r.issue.code,code,JSON.stringify(r.issue));
  assert.equal(r.certificate,undefined);
  return r.issue;
}

test('all workbench examples use code, preserve syntax after formatting and replay', () => {
  const ids = new Set();
  for (const e of examples) {
    assert(!ids.has(e.id)); ids.add(e.id);
    assert.doesNotMatch(e.source,/[∘∥≡≢⇒→↓₀-₉⁰¹²³]/u);
    if (e.expectedIssue) {
      reject(e.source,e.expectedIssue);
      reject(formatSource(e.source),e.expectedIssue);
      continue;
    }
    const a = accept(e.source);
    const b = accept(formatSource(e.source));
    assert.deepEqual(a.certificate.answers,b.certificate.answers,e.id);
  }
});

test('1.1.1/5/23: a fresh name is not a closed constant, declarations are ordered', () => {
  reject('check x','presentation');
  reject('let x = arrow(x, x)','presentation');
  reject('let x, x = cells()','presentation');
  reject('let x = cell()\nlet x = identity(x)','presentation');
  reject('let x = cell()\nlet y = z\nlet z = x','presentation');
  const bad = reject('cell x y\nassume y @ x = x\nassume s(y) = t(x)','unformed');
  assert.equal(bad.line,2); assert.equal(bad.column,10);
  assert.match(bad.message,/source\(y\) == target\(x\)/);
  accept('cell x y\nassume s(y) = t(x)\nassume y @ x = x\nprove y @ x = x');
  const just = accept('let x = cell()\nlet y = identity(x)');
  assert.equal(just.stats.goals,0);
  assert.equal(just.stats.conditions,0);
});

test('1.1.7–12: declaring an arrow can add parallelism but not equality', () => {
  const s = 'let a, b = cells()\n';
  reject(s+'prove parallel(a,b)','distinct');
  const r = accept(s+'separate(source(a),source(b))\nlet f = arrow(a,b)\n' +
    'prove parallel(a,b)\nseparate(a,b)\nprove boundary(f,a,b)');
  assert.equal(r.stats.conditions,2);
  assert.equal(r.rows.find(q => q.kind === 'arrow').givens.length,2);
  assert.equal(r.stats.separated,2);
  reject(s+'prove boundary(a,b,b)','distinct');
  accept(s+'prove source(source(a)) == source(target(a)) by sourceGlobular(a)\n'+
    'prove target(target(b)) == target(source(b)) by targetGlobular(b)');
});

test('1.1.13–19: positive axes, all shallow levels through 10 and beyond the main face', () => {
  for (const k of [1,2,3,4,5,6,7,8,9,10,22,48,128]) {
    const lines = ['let a, b = cells()',`assume source(b, ${k}) == target(a, ${k})`,
      `let c = compose(b, a, axis=${k})`];
    for (const dir of ['source','target']) {
      const outer = dir === 'source' ? 'a' : 'b';
      lines.push(`prove ${dir}(c, ${k}) == ${dir}(${outer}, ${k})`);
      if (k < 128) lines.push(`prove ${dir}(c, ${k+1}) == ${dir}(${outer}, ${k+1})`);
      for (let j=1; j<k; j++) {
        if (k > 10 && j !== 1 && j !== k-1 && j !== Math.floor(k/2)) continue;
        lines.push(`prove ${dir}(c, ${j}) == compose(${dir}(b, ${j}), ${dir}(a, ${j}), axis=${k-j})`);
      }
    }
    accept(lines.join('\n'));
  }
});

test('zero axis, zero iteration, wrong axis and literal parenthesization', () => {
  accept('cell a b\nassume a = b\nprove compose(a,b,axis=0) == b\nprove I^0(s^0(t^0(a))) = a');
  reject('cell a b\ncheck compose(a,b,axis=0)','unformed');
  reject(ex('axis').replace('axis=2','axis=1'),'unformed');
  reject('cell a b c\ncheck c @ b @ a','syntax');
  reject('cell a\ncheck compose(a,a,axis=-1)','syntax');
  reject('cell a\ncheck compose(a,a,axis=1.5)','syntax');
  accept('cell a\nassume s(a) = a\nassume t(a) = a\nseparate a @ a != a @2 a');
});

test('1.1.21–24: changing bases and checked substitution without hidden parameters', () => {
  accept(ex('frame'));
  reject(ex('frame').replace('dim=2','dim=1'),'distinct');
  const local = 'theorem pair(a,b) {\n  assume a == b\n  show a == a\n}\nlet x, y = cells()\n';
  reject(local + 'apply pair(a=x, b=y)','distinct');
  reject(local + 'apply pair(a=x, b=x, b=x)','presentation');
  reject(local + 'apply pair(a=x)','presentation');
  reject(local + 'apply pair(a=x,b=x,c=x)','presentation');
  accept(local + 'apply pair(b=x,a=x)\nseparate(x,y)');
  reject('cell x y\nassume x = y\ntheorem noLeak(x,y) {\n show x == y\n}','distinct');
  reject(local + 'theorem leak(x) {\n apply leak(x=x)\n show x == x\n}','presentation');
  reject('theorem missing(x) {\n prove x == x\n}','presentation');
  reject('theorem late(x) {\n show x == x\n assume x == x\n}','presentation');
  reject('theorem wrong(x) {\n show x == x\nend','syntax');
  accept('theorem p(x) {\n    show frame(identity(x), x, x, dim=0)\n}\ncell z\napply p(x=z)');
});

test('proof programs are checked as supplied even if automatic search could solve the goal', () => {
  const manual = ex('proof');
  assert.match(reject(manual.replace('symm(q)','q'),'proof').message,/trans/);
  reject(manual.replace('symm(q)','symm(unknown)'),'proof');
  reject(manual.replace('trans(p, symm(q))','refl(x)'),'proof');
  reject(manual.replace('trans(p, symm(q))','trust(x)'),'syntax');
  reject(ex('horizontal').replace('trans(face, both)','trans(both, face)'),'proof');
  reject('cell a b\nprove a == a by given(a,a)','proof');
  reject('cell x\nhave h = h','proof');
  reject('cell x\nhave x = refl(x)','presentation');
  reject('cell x\nhave h = refl(x)\ncheck h','presentation');
  accept('cell a b\nassume a = b\nhave h = given(a,b)\n' +
    'prove source(a) == source(b) by mapSource(h)\nprove target(a) == target(b) by mapTarget(h)\n' +
    'prove identity(a) == identity(b) by mapIdentity(h)\nprove b == a by auto(b,a)');
  const r = accept('theorem p(x) {\n show source(identity(x)) == x by sourceIdentity(x)\n}');
  assert.deepEqual(r.certificate.answers,[]);  // Source contains the complete proof term.
  const bad = r.certificate.source.replace('by sourceIdentity','by targetIdentity');
  assert(!replay(bad,{...r.certificate,source:bad}).ok);
});

test('1.1.45, 62–64: face slots, shared deep cells, mixed branches and back edges', () => {
  reject(ex('tube').replace('[alpha, r, q]','[alpha, q, r]'),'distinct');
  reject(ex('third').replace('[h, r, q, a, b]','[h, r, q, b, a]'),'distinct');
  const branch = ex('branch');
  reject(branch.replace('[a, b, c]','[a, b, root]'),'distinct');
  reject(branch.replace('[a, b, c]','[a, b, missing]'),'tree');
  reject(branch.replace('[a, b, c]','[a, b]'),'syntax');
  reject(branch.replace('[a, b, c]','[a, b, b]'),'tree');
  reject(branch.replace('tree root','standard root'),'tree');
  reject(ex('axes').replace('tree v','standard v(axis=2)'),'tree');
  reject(ex('axes').replace('standard r(axis=2)','standard r'),'tree');
  reject(ex('regular').replace('right=[w]','right=[leaf]'),'tree');
  reject(ex('regular').replace(', right=[w]',''),'syntax');
  reject(ex('regular').replace('same=p','same=p, same=p'),'syntax');
  const result = accept(ex('axes'));
  assert.deepEqual(result.rows.filter(r=>r.tree).map(r => r.tree.edges),[8,6]);
});

test('1.1.270–271: high to low, failed converse, no strict units or associativity', () => {
  accept(ex('descent'));
  reject(ex('descent').split('\n').filter(x=>!x.startsWith('assume ')).join('\n'),'distinct');
  const c = accept(ex('parallel'));
  assert.equal(c.stats.separated,2);
  reject(ex('parallel').replace('separate(U, V)','prove U == V'),'distinct');
  assert.equal(accept(ex('brackets')).stats.separated,2);
});

test('source binding and every instruction and obligation are checked, in order', () => {
  const t = ex('axis'), r = accept(t);
  const invalid = edit => {
    const copy = structuredClone(r.certificate); edit(copy);
    assert.equal(replay(t,copy).ok,false);
  };
  invalid(c => c.answers.shift());
  invalid(c => c.answers.push(c.answers[0]));
  invalid(c => c.answers[0].proof[0] = ['trans',1,0]);
  invalid(c => c.answers.at(-1).proof.at(-1)[0] = 'trust');
  invalid(c => c.answers[0].proof[0] = ['hyp',-1]);
  invalid(c => c.answers[0].proof.at(-1)[1] = '0');
  invalid(c => c.answers[0].extra = 'irrelevant');
  invalid(c => c.format = 'other');
  invalid(c => c.source += '\n');
  assert(!replay(t+' ',r.certificate).ok);
  assert(!replay(t,{}).ok);
});

test('the standard library is checked in isolation, bound to its original text and replayed', () => {
  const text = ex('import'), r = accept(text);
  assert.equal(r.stats.imported,18);
  assert.equal(r.rows[0].signatures.length,18);
  assert.equal(r.stats.conditions,4);
  assert.equal(r.certificate.library.source,ex('library'));
  assert.equal(r.certificate.library.source.includes('import ArrowCells'),false);
  const different = structuredClone(r.certificate);
  different.library.source += '\n';
  assert(!replay(text,different).ok);
  const fewer = structuredClone(r.certificate);
  fewer.library.answers.pop();
  assert(!replay(text,fewer).ok);
  const absent = structuredClone(r.certificate);
  delete absent.library;
  assert(!replay(text,absent).ok);
  const program = accept('cell x');
  assert(!replay('cell x',{...program.certificate,library:r.certificate.library}).ok);
  reject('import Unknown','presentation');
  reject('cell x\nimport ArrowCells','presentation');
  reject('import ArrowCells\nimport ArrowCells','presentation');
  reject('import ArrowCells\nlet x, y = cells()\napply liftInjective(x=x, y=y)','distinct');
  reject('import ArrowCells\ncheck f','presentation');
  accept('import ArrowCells\nlet x, y = cells()\nseparate(x,y)');
});

test('definitions expand in a fresh scope and never introduce conditions at a use site', () => {
  const s = ex('def');
  const r = accept(s);
  assert.equal(r.stats.conditions,6);
  assert.equal(r.stats.separated,1);
  const flipped = reject(s.replace('horizontal(u, v)','horizontal(v, u)'),'distinct');
  assert.equal(flipped.line,19);
  assert.match(flipped.message,/horizontal.*2.*source\(u\).*target\(v\)/);
  reject(s.replace('assume source(g) == target(f)',''),'unformed');
  reject(s.replace('horizontal(u, v)','horizontal(u)'),'presentation');
  reject(s.replace('horizontal(g=v, f=u)','horizontal(f=u, f=v)'),'presentation');
  reject(s.replace('horizontal(g=v, f=u)','horizontal(f=u, y=v)'),'presentation');
  reject('def bad(x) {\n return bad(x)\n}','presentation');
  reject('let a = cell()\ndef constant(x) {\n return a\n}','presentation');
  reject('def bad(x) {\n let y = cell()\n return x\n}','presentation');
  reject('def bad(x) {\n let y = arrow(x,x)\n return y\n}','presentation');
  reject('def bad(x) {\n return x\n assume x == x\n}','presentation');
  reject('def bad(x) {\n let a = x\n}','presentation');
  reject('def identity(x) {\n return x\n}','syntax');
  reject('def bad(x) {\n return x\n}\ntheorem bad(x) {\n show x == x\n}','presentation');
  reject('return cell()','presentation');
  const head = 'def pick(x,y) {\n assume x == y\n return compose(x,y,axis=0)\n}\n';
  reject(head+'let a,b=cells()\ncheck pick(a,b)','distinct');
  const nested = head+'def again(x) {\n return pick(x,x)\n}\nlet y=cell()\n' +
    'prove again(again(y)) == y by refl(y)\nprove pick(x=again(x=y),y=y) == y';
  assert.deepEqual(accept(formatSource(nested)).stats,accept(nested).stats);
});

test('named theorem calls transport only proved equalities under an admissible substitution', () => {
  const begin = 'import ArrowCells\nlet a, b = cells()\n';
  const ok = accept(begin + 'assume identity(a) == identity(b)\n' +
    'have proof = liftInjective(y=b, x=a)\n' +
    'prove b == a by symm(proof)\n' +
    'prove source(identity(b)) == a by trans(liftSource(x=b), symm(proof))');
  assert.equal(ok.stats.conditions,1);
  assert.equal(ok.rows.at(-1).checks.at(-1).steps[0].reason,'liftSource');
  reject(begin+'have p = liftInjective(x=a,y=b)','distinct');
  reject(begin+'have p = liftComparison(f=a,g=b)','proof');
  reject(begin+'have p = liftSource(y=b)','presentation');
  reject(begin+'have p = liftSource(x=a,x=b)','presentation');
  reject(begin+'prove a == a by liftSource(x=b)','proof');
  reject('theorem bad(x) {\n show x == x by bad(x=x)\n}','proof');
  const local = 'theorem echo(x) {\n show x == x by refl(x)\n}\nlet a = cell()\n';
  accept(local + 'prove a == a by echo(x=a)');
  reject(local + 'prove a == a by echo()','presentation');
});

test('basis is reconstructed from checked input and keeps local assumptions separate', () => {
  const proof = accept(ex('proof'));
  const [theorem,outer] = proof.basis;
  assert.equal(theorem.header,'theorem equalFaces(x)');
  assert.equal(theorem.conditions.length,0);
  assert(theorem.refs.some(r => r.id === '1.1.17'));
  assert.deepEqual(outer.conditions.map(c=>c.text),['source(f) == A','target(f) == B']);
  assert.deepEqual(outer.calls.map(c=>c.name),['equalFaces']);
  assert(!replay(ex('proof'),{...proof.certificate,basis:[]}).ok);
  const [def,boundary,program] = accept(ex('def')).basis;
  assert.equal(def.kind,'def');
  assert.equal(boundary.calls[0].name,'horizontal');
  assert(program.refs.some(r=>r.id==='1.1.267'));
  const uses = accept(ex('import')).basis.filter(s=>s.builtin);
  assert.equal(uses.length,4);
  assert(uses.some(s => s.name==='firstSource' && s.conditions.length === 1));
  const tree = accept(ex('regular')+'\nassume p == o').basis;
  assert.equal(tree[0].conditions.length,tree[1].conditions.length-1);
  assert(!tree[0].conditions.some(c=>c.text==='p == o'));
});

test('a failed guard keeps the concrete countermodel on a continuation line', () => {
  const r = check('let x, y = cells()\nlet term = identity(\n    compose(y, x)\n)');
  assert.equal(r.issue.code,'unformed');
  assert.equal(r.issue.line,3);
  assert.equal(r.issue.column,5);
  assert.equal(r.rows.length,2);
  assert.equal(r.rows[1].line,3);
  assert.equal(r.rows[1].state,'failed');
  assert(r.rows[1].checks.at(-1).model.faces.length);
});

test('a three-cell partial structure separates the 1.1.271 needle; deleting its lower axis fails', () => {
  const s = 'cell A B C\nf : A -> B\ng : B -> C\nseparate I(g) @2 I(f) != I(g @ f)';
  const c = accept(s).certificate;
  const model = {faces:[[0,0],[0,0],[0,0]],names:[0,0,0,0,0],lifts:[[0,1]],
    products:[[1,0,0,0],[2,1,1,2]]};
  c.answers[c.answers.length-1] = {model};
  assert(replay(s,c).ok);
  for (const edit of [m=>m.products.shift(),m=>m.faces[2]=[1,1],m=>m.products[1][3]=1,
    m=>m.lifts[0][1]=2,m=>m.names.pop(),m=>m.faces[0]=Array(2),m=>m.lifts.push([0,0])]) {
    const bad = structuredClone(c);
    edit(bad.answers.at(-1).model);
    assert(!replay(s,bad).ok);
  }
});

test('1.1.267: a fresh cell is added once, only for an admissible pair, preserving old numbers', () => {
  const data = {faces:[[0,0],[0,0],[0,1],[1,0]],lifts:[[0,0]],products:[[1,0,0,0]],names:[2,3]};
  const before = structuredClone(data);
  const m = extendModel(data);
  assert.equal(m.identity(0),0);
  assert.equal(m.compose(0,0),0);
  assert.equal(m.compose(2,2),null);
  assert.equal(m.compose(2,2,0),2);
  assert.equal(m.compose(2,3,0),null);
  assert.equal(m.size,4);
  assert.equal(m.compose(3,2),4);
  assert.equal(m.compose(3,2),4);
  assert.equal(m.identity(3),5);
  assert.equal(m.identity(3),5);
  assert.equal(m.source(4),0);
  assert.equal(m.target(4),0);
  const z = m.compose(3,2,2);
  assert.equal(m.source(z),m.compose(1,0));
  assert.equal(m.target(z),m.compose(0,1));
  const snap = m.snapshot();
  assert.deepEqual(data,before);
  assert.deepEqual(snap.faces.slice(0,4),before.faces);
  const fresh = extendModel(snap);
  assert.equal(fresh.compose(3,2,2),z);
  snap.faces[0].reverse();
  snap.faces[0][1] = 2;
  assert.equal(fresh.target(0),0);
  assert.throws(()=>extendModel(snap),/球状/);
  assert.throws(()=>m.identity(-1));
  assert.throws(()=>m.compose(2,2,129));
});

test('1.1.267: all separated examples admit further operations and the tower reads its input back', () => {
  let count = 0;
  for (const e of examples.filter(x=>!x.expectedIssue)) {
    const r = check(e.source);
    for (const c of r.rows.flatMap(s=>s.checks).filter(c=>c.model)) {
      count++;
      const original = JSON.stringify(c.model);
      for (const k of [1,2,3,5,12,128]) {
        const {results} = extendPair(c.model,c.left,c.right,k);
        assert.notEqual(results[0][2],results[1][2]);
        assert.deepEqual(results.map(x=>x[3]),[c.left,c.right]);
      }
      assert.equal(JSON.stringify(c.model),original);
    }
  }
  assert(count >= 10);
  const tower = accept(ex('tower'));
  assert.equal(tower.stats.separated,2);
  assert.equal(tower.basis.find(s=>s.name==='towerInjective').conditions.length,1);
  reject(ex('tower').replace('mapSource(mapSource(h))','mapSource(h)'),'proof');
});

test('replay cannot mutate checked faces via getters; search cannot rewrite the target', () => {
  const source = 'cell x\nseparate s(I(x)) != x', faces=[[0,0],[0,0]], names=[0];
  Object.defineProperty(names,'0',{get(){faces[1]=[1,1]; return 0;}});
  const c = {format:FORMAT,source,answers:[{model:{faces,names,lifts:[[0,1]],products:[]}}]};
  assert(!replay(source,c).ok);
  const cycle = {}; cycle.x = cycle;
  assert(!replay(source,cycle).ok);
  const r = elaborate('cell x y\nprove x = y', f => {
    assert.throws(() => {f.right=f.left;},TypeError);
    assert.throws(() => {f.D[f.right]=f.D[f.left];},TypeError);
    return {proof:[['refl',f.left]]};
  });
  assert(!r.ok);
});

test('legacy notation converts to code with identical proof records, with no reassociation', () => {
  const old = "箭胞 A B C\nf : A → B\ng : B → C\n记 h := I(g) ∘₂ I(f)\n证明 h ∥ I(g ∘ f)\n分离 h ≢ I(g ∘ f)";
  const modern = formatSource(old);
  assert.match(modern,/compose\(identity\(g\), identity\(f\), axis=2\)/);
  assert.doesNotMatch(modern,/[≡∥→∘≢]/u);
  assert.deepEqual(accept(old).certificate.answers,accept(modern).certificate.answers);
  assert.equal(formatSource(modern),modern);
  accept('let f = cell();\nprove parallel(\n  f, // left\n  f,\n  axis=1\n)');
  reject('let x = cell()\nprove source(x) == source(x) garbage','syntax');
});

test('limits are a separate result and do not produce a separation certificate', () => {
  reject('cell a\ncheck compose(a, a, axis='+(LIMITS.axis+1)+')','limit');
  reject('cell a\ncheck source(a,9999999999999999999999)','limit');
  reject('cell a\ncheck '+ '('.repeat(400)+'a'+')'.repeat(400),'limit');
  reject('cell a\ncheck ' + 'I('.repeat(400)+'a'+')'.repeat(400),'limit');
  reject('x'.repeat(LIMITS.source+1),'limit');
  reject('cell a\ncheck ((a)','syntax');
  reject('cell a\ncheck import("x")','syntax');
  reject('cell a\nprove a = b // sorry','presentation');
  assert(accept('cell __proto__ constructor\nseparate __proto__ != constructor').ok);
});

test('FirstSteps proves matching faces and the optional bridge does not collapse the pair', () => {
  const file = new URL('../examples/shirlean/FirstSteps.shir',import.meta.url);
  const original = readFileSync(file,'utf8').replace(/\r\n?/g,'\n');
  assert.equal(accept(original).stats.separated,1);
  const withBridge = original.replace('// let bridge','let bridge').replace('// separate(u, v)','separate(u, v)');
  assert.equal(accept(withBridge).stats.separated,2);
  reject(withBridge.replace('// prove u == v','prove u == v'),'distinct');
  reject(original.replace('trans(p, symm(q))','trans(p, q)'),'proof');
});

test('every ShirLean block in the user guide is an independent, replayable program', () => {
  const manual = readFileSync(new URL('../docs/shirlean.md',import.meta.url),'utf8').replace(/\r\n?/g,'\n');
  const programs = [...manual.matchAll(/^```shir\n([\s\S]*?)^```/gm)];
  assert(programs.length >= 7);
  for (const [,source] of programs) {
    const r = accept(source);
    assert(r.stats.goals > 0);
    assert.deepEqual(accept(formatSource(source)).certificate.answers,r.certificate.answers);
  }
});

test('CLI checks and replays a UTF-8 file from a path containing spaces without a server', () => {
  const cli=fileURLToPath(new URL('../scripts/shirlean.mjs',import.meta.url));
  const dir=mkdtempSync(join(tmpdir(),'ShirLean '));
  const call=(...args) => spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8'});
  try {
    const source='原稿 1.shir', cert='proof.json';
    assert.equal(call('example','horizontal','--out',source).status,0);
    assert.equal(call('check',source,'--out',cert).status,0);
    assert.match(call('audit',source).stdout,/theorem horizontalSource/);
    assert.equal(JSON.parse(call('audit',source,'--json').stdout)[0].conditions.length,1);
    assert.equal(call('replay',cert,'--source',source).status,0);
    assert.equal(call('replay',cert).status,0);
    assert.equal(call('check',source,'--out',cert).status,2);
    const r=call('check',source,'--json');
    assert.equal(JSON.parse(r.stdout).ok,true);
    writeFileSync(join(dir,source),readFileSync(join(dir,source),'utf8')+'// changed');
    assert.equal(call('replay',cert,'--source',source).status,1);
    assert.equal(call('format',source,'--out','new.shir').status,0);
  } finally {
    for (const name of ['原稿 1.shir','proof.json','new.shir']) rmSync(join(dir,name),{force:true});
    rmdirSync(dir);
  }
});
