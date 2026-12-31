import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCommonCandidateSource as parse,formatCommonCandidateSource as format,
  isCommonCandidateSource as detect} from '../src/shiros/apps/web/shirlean/common-candidate-source.mjs';
import {prepareLazyProgram,materializeLazyProgram,commonGroundProgram} from '../src/shiros/apps/web/shirlean/common-candidate-input.mjs';
import {check as ground} from '../src/shiros/apps/web/shirlean/ground-check.mjs';
import {replay as checkGround} from '../src/shiros/apps/web/shirlean/elaborate.mjs';
import {replayGradedGround} from '../src/shiros/apps/web/shirlean/common-graded-ground.mjs';
import {createCommonSession} from '../src/shiros/apps/web/shirlean/common-weak.mjs';
import {budget} from '../src/shiros/apps/web/shirlean/record-native.mjs';
import {proveCoRules} from '../src/shiros/apps/web/shirlean/corule-build.mjs';
import {verifyCoRules,readCoRule} from '../src/shiros/apps/web/shirlean/corule.mjs';

const plain=`commonCandidate lazy common(x, y, z, Left, Right) cut 2

let x, y, z, l, r = cells()
assume identity(x) == x
assume compose(x, x) == x
assume y == x
assume z == x
assume l == x
assume r == x

witness Left {
    spectrum Both {
        p = same(L(1, [p]), R(1, [p]))
    }
    corule Spin(v, w) at p {
        require v == w
        require identity(v) == v
        require compose(v, v) == v
        main v
        L w {
            identity(v) => Spin(identity(v), identity(w))
        }
        R w {
            identity(w) => Spin(identity(w), identity(v))
        }
    }
    coinduct(l, Both, Spin(l, y))
}

witness Right {
    spectrum Both {
        p = same(L(1, [p]), R(1, [p]))
    }
    corule Spin(v, w) at p {
        require v == w
        require identity(v) == v
        require compose(v, v) == v
        main v
        L w {
            identity(v) => Spin(identity(v), identity(w))
        }
        R w {
            identity(w) => Spin(identity(w), identity(v))
        }
    }
    coinduct(r, Both, Spin(r, z))
}
`;
const guards=`commonCandidate lazy common(x, y, z, Left, Right) heads [RL, LR]

let x, y, z, l, r = cells()
assume identity(x) == x
assume compose(x, x) == x
assume y == x
assume z == x
assume l == x
assume r == x

producer F(v) {
    left = G(compose(compose(left(v), flip(left(v))), left(v)))
    right = F(right(v))
}

producer G(w) {
    left = F(left(w))
    right = G(flip(flip(right(w))))
}

witness Left = F {
    spectrum Both {
        p = same(L(1, [p]), R(1, [p]))
    }
    corule Spin(v, w) at p {
        require v == w
        require identity(v) == v
        require compose(v, v) == v
        main v
        L w {
            identity(v) => Spin(identity(v), identity(w))
        }
        R w {
            identity(w) => Spin(identity(w), identity(v))
        }
    }
    coinduct(l, Both, Spin(l, y))
}

witness Right = F {
    spectrum Both {
        p = same(L(1, [p]), R(1, [p]))
    }
    corule Spin(v, w) at p {
        require v == w
        require identity(v) == v
        require compose(v, v) == v
        main v
        L w {
            identity(v) => Spin(identity(v), identity(w))
        }
        R w {
            identity(w) => Spin(identity(w), identity(v))
        }
    }
    coinduct(r, Both, Spin(r, z))
}
`;
const graded=`commonCandidate graded lazy compare(x, x, x, Base, Other) heads [root]

let A = cell(0)
let x = identity(A)

witness Base = node(x, x, omegaH(x, x, x), omegaJ(x, x, x))
witness Other = node(x, x, omegaH(x, x, x), omegaJ(x, x, x))
`;
function err(src,code='syntax',line) {
  assert.throws(()=>parse(src),e=>e.code===code&&(line===undefined||line===e.line));
}
function materialize(src) {
  const doc=parse(src),program=prepareLazyProgram(doc);
  const built=ground(program.source);
  assert.ok(built.ok,built.issue?.message);
  const session=createCommonSession(budget({}),doc.graded===true);
  if(doc.graded)replayGradedGround(program.source,built.certificate,program.dims,session.spend);
  else assert.ok(checkGround(program.source,built.certificate).ok);
  const ids=materializeLazyProgram(program,session);
  session.seal();
  return {doc,program,session,ids};
}

test('lazy is a distinct complete-input mode, old trees keep their interpretation',()=>{
  const old=plain.slice(0,plain.indexOf('witness')).replace('lazy ','')+
    'tree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n';
  assert.ok(detect(old)&&detect(plain)&&detect(graded));
  assert.equal(parse(old).lazy,undefined);
  assert.equal(format(old),old);
  assert.throws(()=>prepareLazyProgram(parse(old)),{code:'presentation'});
  assert.throws(()=>commonGroundProgram(parse(plain)),{code:'presentation'});
  err(old.replace('commonCandidate ','commonCandidate lazy '));
  err(plain.replace('lazy ',''));
  err(graded.replace('graded lazy','lazy graded'));
  err(plain.slice(0,plain.indexOf('witness Right')),'insufficient');
  err(plain.replace('witness Left','witness Right'),'syntax',11);
  err(plain+'let extra = cell()\n');
  assert.equal(parse(graded).graded,true);
  assert.equal(parse(plain).graded,undefined);
});
test('shared ground prefix is replayed once; two local rule scopes remain separate',()=>{
  const {doc:p,program:g,ids,session}=materialize(plain);
  assert.equal(p.lazy,true);
  assert.deepEqual(p.producers,[]);
  assert.deepEqual([...ids.keys()],['x','y','z','l','r']);
  assert.equal(session.dim(ids.get('x')),null);
  assert.equal(g.source.split('\n').length,g.locations.length);
  assert.equal(g.locations.at(-1).line,1);
  const [a,b]=p.trees.map(t=>t.atom);
  assert.equal(a.q.source,p.ground.map(row=>row.text).join('\n'));
  assert.equal(a.q.source,b.q.source);
  assert.ok(!a.q.source.includes('prove'));
  assert.deepEqual(a.q.entry,{rule:'Spin',args:['l','y']});
  assert.deepEqual(b.q.entry,{rule:'Spin',args:['r','z']});
  assert.deepEqual(a.ruleLines,[15]);
  assert.deepEqual(a.callLines,[[21,24]]);
  assert.equal(a.line,27);
  for(const t of [a,b]){
    const c=proveCoRules(t.q);
    assert.ok(c.ok,c.issue?.message);
    assert.ok(verifyCoRules(t.q,JSON.parse(JSON.stringify(c.certificate))).ok);
    assert.ok(!verifyCoRules(t===a?b.q:a.q,c.certificate).ok);
  }
});
test('address substitution retains the actual main and both ordered parameters',()=>{
  const {q}=parse(plain).trees[0].atom;
  const c=proveCoRules(q).certificate;
  const read=(...sides)=>readCoRule(q,c,sides.map(side=>({side,slot:0}))).head;
  assert.deepEqual(read().params,['l','y']);
  assert.deepEqual(read(0).params,['identity(l)','identity(y)']);
  const child=read(0,1);
  assert.deepEqual(child.params,['identity(identity(y))','identity(identity(l))']);
  assert.equal(child.main,child.params[0]);
  for(const s of child.sides)assert.equal(s.candidate,child.params[1]);
  const src=plain.replace('coinduct(l, Both','coinduct(x, Both');
  const q2=parse(src).trees[0].atom.q;
  const exact=readCoRule(q2,proveCoRules(q2).certificate,[]).head;
  assert.equal(exact.main,'x');
  assert.equal(exact.params[0],'l');
});
test('cut zero still requires a complete rule with both successors and verified assumptions',()=>{
  const zero=plain.replace('cut 2','cut 0');
  const bad=zero.replace('Spin(identity(w), identity(v))','Spin(identity(w))');
  err(bad,'syntax',24);
  err(zero.replace('Spin(v, w)','Spin(v, v)'),'syntax',15);
  err(zero.replace('Spin(l, y)','Other(l, y)'),'syntax',27);
  err(zero.replace('=> Spin','=> Unknown'),'syntax',21);
  const q=parse(zero).trees[0].atom.q;
  q.rules[0].sides[1].slots[0].call.args.pop();
  assert.ok(!proveCoRules(q).ok);
  assert.ok(!proveCoRules(parse(zero.replace('require compose(v, v) == v','require v == v')).trees[0].atom.q).ok);
  err(zero.replace('            identity(w) => Spin(identity(w), identity(v))\n',''));
  err(zero.replace('corule Spin','law New(v) = v == v\n    corule Spin'),'syntax',15);
  err(zero.replace('main v','use New(v)\n        main v'));
  err(zero.replace('same(L','separate(L'));
  err(zero.replace('L(1, [p])','L(2, [p, p, p])'));
  err(zero.replace('coinduct(l, Both, Spin(l, y))','coinduct(l, Both, Spin(l, y)) at []'));
  err(zero.replace('spectrum Both','let hidden = cell()\n    spectrum Both'));
  err(zero.replace('lazy common','graded lazy common').replace('cells()','cells(0)'));
});
test('the two guarded recursive definitions bind only the requested side',()=>{
  const p=parse(guards);
  assert.deepEqual(p.producers.map(r=>r.name),['F','G']);
  assert.equal(p.producers[0].left.name,'G');
  assert.equal(p.producers[0].left.expr.y.x.kind,'flip');
  assert.deepEqual(p.producers[0].left.expr.x,{kind:'left',param:'v'});
  assert.equal(p.trees[0].producer,'F');
  assert.equal(p.trees[1].producer,'F');
  for(const next of ['F(v)','F(left(v))','F(right(z))','F(right(v), right(v))',
    'flip(right(v))','F(G(right(v)))','(right(v))','U(right(v))','F(right(v));']) {
    err(guards.replace('F(right(v))',next),'syntax',13);
  }
  err(guards.replace('producer G(w)','producer F(w)'));
  err(guards.replaceAll('witness Left = F','witness Left').replaceAll('witness Right = F','witness Right'));
  err(guards.replace('F(right(v))','F('+'flip('.repeat(300)+'right(v)'+')'.repeat(300)+')'),'limit',13);
});
test('graded primitives and a grafted head share the exact declaration map',()=>{
  const {doc:p,ids,session,program:g}=materialize(graded);
  const a=p.trees[0].atom;
  assert.equal(a.kind,'node');
  assert.equal(a.main,'x');
  assert.equal(a.candidate,'x');
  assert.deepEqual(a.left,{kind:'omegaH',args:['x','x','x']});
  assert.equal(a.right.kind,'omegaJ');
  assert.deepEqual([...g.dims],[['A',0]]);
  assert.equal(session.dim(ids.get('x')),1);
  const short=graded.replace(/node\(.*\)/gu,'identity(A)');
  assert.deepEqual(parse(short).trees[0].atom,{kind:'identity',args:['A']});
  for(const wrong of ['identity()','identity(A, A)','identity(identity(A))','omegaK(x, x)',
    'omegaJ(x, x, x, x)','identity(A); check x','node(x, x, leaf(A), identity(A))'])
    err(short.replace('identity(A)\nwitness Other',wrong+'\nwitness Other'));
  const bad=graded.replace('identity(A)','source(A)');
  assert.throws(()=>prepareLazyProgram(parse(bad)),{code:'unformed',line:4});
});
test('comments, locations, branch order, repeat queries, limits and empty requests',()=>{
  for(const src of [plain,guards,graded]) {
    assert.equal(format(src),src);
    assert.equal(format(src.replaceAll('\n','\r\n')),src);
  }
  const src=guards.replace('producer F(v) {',' producer F ( v ) { # start').replace('    corule Spin','    // before\n    corule Spin');
  const clean=format(src);
  assert.equal(format(clean),clean);
  assert.match(clean,/producer F\(v\) \{  # start/u);
  const p=parse(src);
  const line=p.trees[0].atom.ruleLines[0];
  assert.match(src.split('\n')[line-1],/corule Spin/);
  assert.deepEqual(parse(plain.replace('cut 2','heads [LR, root, LR]')).addresses,['LR','','LR']);
  assert.equal(parse(plain.replace('cut 2','mains [root]')).depth,0);
  err(plain.replace('cut 2','heads []'));
  err(plain.replace('cut 2','mains [root, L]'));
  err(plain.replace('cut 2','heads ['+'L'.repeat(129)+']'),'limit');
  err(plain.replace('cut 2','cut 9'),'limit');
});
