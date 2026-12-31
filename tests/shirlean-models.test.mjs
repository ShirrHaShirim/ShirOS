import assert from 'node:assert/strict';
import test from 'node:test';
import { check, replay } from '../src/shiros/apps/web/shirlean/index.mjs';

// Give every point a name. The operation equations make evaluation of a
// defined term down to its name provable. Distinct values witness separation
// because the partial structure embeds into a model by 1.1.266–267.
function exercise({ faces, lifts, products, generators = Object.keys(faces) }, goals) {
  const names = Object.keys(faces);
  const lines = [
    'cell ' + names.join(' '),
    ...generators.flatMap(x => [
      `assume s(${x}) = ${faces[x][0]}`,
      `assume t(${x}) = ${faces[x][1]}`,
    ]),
    ...lifts.map(([x, z]) => `assume I(${x}) = ${z}`),
    ...products.map(([k, y, x, z]) => `assume ${y} @${k} ${x} = ${z}`),
    ...goals,
  ];
  const source = lines.join('\n');
  const separated = goals.filter(line => line.startsWith('separate ')).length;
  function verify(result) {
    if (!result.ok) assert.fail(`${result.mode} line ${result.issue.line}: ${result.issue.message}\n${source}`);
    assert.equal(result.stats.goals, goals.length);
    assert.equal(result.stats.separated, separated);
  }
  const solved = check(source);
  verify(solved);
  const cert = solved.certificate;
  verify(replay(source, cert));

  // Replay again with the original assignment in place of every separation
  // witness. This construction knows nothing about the solver's class IDs.
  const id = name => names.indexOf(name);
  const model = {
    names: names.map(id),
    faces: names.map(x => faces[x].map(id)),
    lifts: lifts.map(row => row.map(id)),
    products: products.map(([k, y, x, z]) => [k, id(y), id(x), id(z)]),
  };
  assert.equal(cert.answers.filter(answer => answer.model).length, separated);
  function replayWith(assignment) {
    const answers = cert.answers.map(answer => answer.model ? { model: assignment } : answer);
    return replay(source, { ...cert, answers });
  }
  verify(replayWith(model));
  return { id, model, replayWith };
}

test('128 two-point partial structures agree with direct table evaluation', () => {
  const names = ['o', 'a'];
  const faces = { o: ['o', 'o'], a: ['o', 'o'] };
  // Rows are y, columns are x. Fix o @k o = o on both axes, and vary
  // the other three entries of each table and the single defined lift.
  const table = bits => [[0, bits & 1], [(bits >> 1) & 1, (bits >> 2) & 1]];
  for (let i = 0; i < 128; i++) {
    const lift = i & 1;
    const first = table(i >> 1), second = table(i >> 4);
    const lifts = [['o', names[lift]]];
    const products = [first, second].flatMap((matrix, axis) =>
      matrix.flatMap((row, y) => row.map((z, x) => [axis + 1, names[y], names[x], names[z]])));
    const terms = [
      ['I(s(a))', lift],
      ['a @1 (a @2 I(o))', first[1][second[1][lift]]],
      ['(I(o) @1 a) @2 a', second[first[lift][1]][1]],
      ['(a @1 a) @1 o', first[first[1][1]][0]],
      ['a @1 (a @1 o)', first[1][first[1][0]]],
      ['I(t(a @2 a)) @2 (o @1 a)', second[lift][first[0][1]]],
    ];
    const goals = terms.flatMap(([term, z]) => [
      `prove ${term} = ${names[z]}`,
      `separate ${term} != ${names[1 - z]}`,
    ]);
    exercise({ faces, lifts, products }, goals);
  }
});

test('nonconstant globular faces descend through three axes without identifying parallel cells', () => {
  const initial = {
    o: ['o', 'o'], A: ['o', 'o'], B: ['o', 'o'], C: ['o', 'o'],
    f: ['A', 'B'], g: ['A', 'B'], u: ['B', 'C'], v: ['B', 'C'],
    x: ['f', 'g'], y: ['u', 'v'],
  };
  // These additional boundaries are supplied only to the independent model.
  // The presentation has to recover them from the operation equations.
  const faces = {
    ...initial,
    h: ['A', 'C'], j: ['A', 'C'], z: ['h', 'j'],
    F: ['f', 'f'], U: ['u', 'u'], H: ['h', 'h'], w: ['h', 'h'],
    X: ['x', 'x'], Y: ['y', 'y'], Z: ['z', 'z'], r: ['z', 'z'],
  };
  const lifts = [['f', 'F'], ['u', 'U'], ['h', 'H'], ['x', 'X'], ['y', 'Y'], ['z', 'Z']];
  const products = [
    [1, 'u', 'f', 'h'], [1, 'v', 'g', 'j'],
    [2, 'y', 'x', 'z'], [2, 'U', 'F', 'w'],
    [3, 'Y', 'X', 'r'],
  ];
  const { id, model, replayWith } = exercise({ faces, lifts, products, generators: Object.keys(initial) }, [
    'prove s(z) = u @1 f',
    'prove t(z) = v @1 g',
    'prove s(s(z)) = A',
    'prove t(t(z)) = C',
    'separate s(z) != t(z)',
    'prove s(w) = h',
    'prove t(w) = h',
    'separate I(u) @2 I(f) != I(u @1 f)',
    'prove s(r) = y @2 x',
    'prove t(r) = y @2 x',
    'prove s(s(r)) = h',
    'prove t(t(r)) = j',
    'separate I(y) @3 I(x) != I(y @2 x)',
  ]);

  // Still globular, and still separating the two faces, but the lower-axis
  // products now give the wrong orientation for the boundary of z.
  const reversed = structuredClone(model);
  reversed.faces[id('z')].reverse();
  assert.equal(replayWith(reversed).issue?.code, 'certificate');

  // This assignment satisfies all assumptions and separates the first pair.
  // It identifies w with H, so it cannot witness the second separation.
  const collapsed = structuredClone(model);
  collapsed.names[id('w')] = id('H');
  collapsed.products.find(row => row[3] === id('w'))[3] = id('H');
  const rejected = replayWith(collapsed);
  assert.equal(rejected.issue?.code, 'certificate');
  assert.equal(rejected.stats.separated, 1);
});
