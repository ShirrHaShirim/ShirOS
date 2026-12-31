// Executable reading examples from 现代基础数理哲学, section 1.1 and ShirMath.
import { readings } from './math-readings.mjs';
import { arrowCellsSource } from './library.mjs';
export const examples = [
  { id:'proof', title:'用代码证明提升的两面相同', ref:'1.1.17',
    hint:'p 和 q 的右端都是 x。先用 symm 反转 q，再用 trans 接起来。删掉 symm 后，结论虽真，证明会报错。',
    source:`theorem equalFaces(x) {
    have p = sourceIdentity(x)
    have q = targetIdentity(x)
    let u = identity(x)
    show source(u) == target(u) by trans(p, symm(q))
}

let A, B = cells()
let f = arrow(A, B)
apply equalFaces(x=f)` },
  { id:'def', title:'定义可复用的箭胞构造', ref:'1.1.15 · 1.1.24',
    hint:'horizontal(f, g) 先提升再沿第二轴复合。把第 19 行的 u、v 互换，查看哪一项不满足第 2 行的条件。',
    source:`def horizontal(f, g) {
    assume source(g) == target(f)
    let x = identity(f)
    let y = identity(g)
    return compose(y, x, axis=2)
}

theorem horizontalBoundary(f, g) {
    assume source(g) == target(f)
    let h = compose(g, f)
    show boundary(horizontal(f, g), h, h)
}

let A, B, C = cells()
let u = arrow(A, B)
let v = arrow(B, C)

apply horizontalBoundary(f=u, g=v)
let w = horizontal(u, v)
prove w == horizontal(g=v, f=u) by refl(w)
separate(w, identity(compose(v, u)))` },
  { id:'import', title:'引用箭胞基础库', ref:'1.1.24',
    hint:'只导入逐条验算过的定理。查看“呈示与各行”的第 1 行，可以展开库中的定理清单。',
    source:`import ArrowCells

let A, B, C = cells()
let f = arrow(A, B)
let g = arrow(B, C)
apply firstSource(x=f, y=g)
apply liftComparison(f=f, g=g)

have p = liftSource(x=f)
have q = liftTarget(x=f)
let i = identity(f)
prove source(i) == target(i) by trans(p, symm(q))

let u = compose(identity(g), identity(f), axis=2)
let v = identity(compose(g, f))
separate(u, v)` },
  { id:'axis', title:'第二轴的源和靶', ref:'1.1.20',
    hint:'先执行 x，再执行 y。把 axis=2 改成 axis=1，观察哪两个面无法接合。',
    source:`let A, B, C = cells()
let f = arrow(A, B)
let g = arrow(A, B)
let u = arrow(B, C)
let v = arrow(B, C)

let x = arrow(f, g)
let y = arrow(u, v)
let w = compose(y, x, axis=2)

let left = compose(u, f)
let right = compose(v, g)
prove boundary(w, left, right)
prove source(w, 2) == A
prove target(w, 2) == C` },
  { id:'horizontal', title:'逐步证明横向复合的源', ref:'1.1.15–17',
    hint:'sourceCompose 展开第二轴复合的源，mapCompose 把两个已证等式带入第一轴，再用 trans 接合。',
    source:`theorem horizontalSource(f, g) {
    assume source(g) == target(f)
    let y = identity(g)
    let x = identity(f)
    let w = compose(y, x, axis=2)

    have face = sourceCompose(y, x, axis=2)
    have left = sourceIdentity(g)
    have right = sourceIdentity(f)
    have both = mapCompose(left, right)
    show source(w) == compose(g, f) by trans(face, both)
}` },
  { id:'parallel', title:'平行仍可不同余', ref:'1.1.271',
    hint:'即使添加比较箭 h，也可分开 U 与 V。试把最后一行改为 prove U == V。',
    source:`let A, B, C = cells()
let f = arrow(A, B)
let g = arrow(B, C)
let U = compose(identity(g), identity(f), axis=2)
let V = identity(compose(g, f))
prove parallel(U, V)
separate(U, V)
let h = arrow(U, V)
separate(U, V)` },
  { id:'descent', title:'从高阶等式取面', ref:'1.1.270',
    hint:'给出高阶等式后取源和靶，比较两种低轴复合。',
    source:`let A, B, C = cells()
let f = arrow(A, B)
let f2 = arrow(A, B)
let g = arrow(B, C)
let g2 = arrow(B, C)
let alpha = arrow(f, f2)
let beta = arrow(g, g2)
let h = arrow(A, C)
assume compose(beta, alpha, axis=2) == identity(h)
prove compose(g, f) == compose(g2, f2)` },
  { id:'subst', title:'定理与代换', ref:'1.1.24',
    hint:'独立声明浅层源定理，再将两个名字代为具体的恒等提升。',
    source:`theorem shallowSource(a, b) {
    assume source(b, 2) == target(a, 2)
    let c = compose(b, a, axis=2)
    show source(c) == compose(source(b), source(a))
}

let A, B, C = cells()
let f = arrow(A, B)
let g = arrow(B, C)
apply shallowSource(a=identity(f), b=identity(g))` },
  { id:'record-graded', title:'分层消去与保留的比较符号', ref:'1.1 · §2.1a',
    hint:'D 的级号为 1，Bridge 的级号为 2。结论 D(a) == D(a) 在第 2 层，只含第 1 级的比较符号。',
    source:`eliminate graded to 1
name a: 1

comparison D(x: 1) {
    endpoints x -> x
    strict basic
}

comparison Bridge(x: 1) {
    endpoints D(x) -> identity(x)
    strict basic
    admit {
        have A = name(x)
        have d = apply(D, [A], [], A, A)
        have i = identity(A)
        have ds = edge(s, d)
        have dt = edge(t, d)
        have us = unit(s, A)
        have ut = unit(t, A)
        have rs = sym(us)
        have rt = sym(ut)
        have sameSource = trans(ds, rs)
        have sameTarget = trans(dt, rt)
        return d, i, sameSource, sameTarget
    }
}

have A = name(a)
have d = apply(D, [A], [], A, A)
have i = identity(A)
have bridge = apply(Bridge, [A], [], d, i)
have edgeS = edge(s, bridge)
have rev = sym(edgeS)
have same = trans(rev, edgeS)
show D(a) == D(a)
` },
  { id:'record-condition', title:'用比较推导复合的形成', ref:'1.1 · §2.1a',
    hint:'assume 给出呈示条件，require 只约束 Across 的实参。主推导恢复接合条件后，结论只用基本运算。',
    source:`eliminate graded to 0
name a: 2, b: 2
assume s(b) == t(a)

comparison Across(x: 1, y: 1) {
    require x == y
    endpoints x -> y
    strict basic
}

have A = name(a)
have B = name(b)
have X = s(B)
have Y = t(A)
have equal = base(s(b), t(a))
have cross = apply(Across, [X, Y], [equal], X, Y)
have edgeS = edge(s, cross)
have rev = sym(edgeS)
have step = trans(edgeS, equal)
have restored = trans(rev, step)
have join = compose(B, A, restored)
show formed(compose(b, a))
` },
  { id:'record-strict', title:'无底演算中的消去与严格投影', ref:'1.1 · §2.1a',
    hint:'leftUnit 核验两个端点的严格投影。主推导给出左单位复合与 a 的源同余。',
    source:`eliminate bottomless to 0
name a
comparison Left(x) {
    endpoints compose(identity(t(x)), x) -> x
    strict {
        have left = leftUnit(x)
    }
}

have A = name(a)
have T = t(A)
have I = identity(T)
have join = unit(s, T)
have product = compose(I, A, join)
have comparison = apply(Left, [A], [], product, A)
have edgeS = edge(s, comparison)
have edgeT = edge(t, comparison)
have sourceCell = s(comparison)
have targetCell = t(comparison)
have SS = s(sourceCell)
have ST = s(targetCell)
have first = s(product)
have last = s(A)
have left = cong(SS, first, [edgeS])
have rev = sym(left)
have middle = glob(s, comparison)
have right = cong(ST, last, [edgeT])
have step = trans(rev, middle)
have result = trans(step, right)
show s(compose(identity(t(a)), a)) == s(a)
` },
  { id:'tube', title:'二阶比较筒', ref:'1.1.45',
    hint:'从顶胞到两面依次填入三个位置。交换 r、q 可以检验方向。',
    source:`let u, v = cells()
assume source(u, 2) == source(v, 2)
assume target(u, 2) == target(v, 2)

let r = arrow(source(u), source(v))
let q = arrow(target(u), target(v))
let alpha = arrow(compose(q, u), compose(v, r))

cylinder(u, v, [alpha, r, q], axis=2)` },
  { id:'regular', title:'循环见证与标准逆', ref:'1.1.34',
    hint:'状态 w 的两支都回到自身。所有地址沿同一张表展开。',
    source:`let o = cell()
assume source(o) == o
assume target(o) == o
let p = arrow(o, o)
assume identity(o) == o
assume compose(p, o) == o
assume compose(o, p) == o
separate(o, p)

standard w {
    w = node(o, same=p, left=[w], right=[w])
}` },
  { id:'branch', title:'异轴逆树', ref:'1.1.62–64',
    hint:'根只取右二轴。三个位置的主胞相等，后续要求可以不同。',
    source:`let o = cell()
assume source(o) == o
assume target(o) == o
assume identity(o) == o
assume compose(o, o) == o
let A = arrow(o, o)
let f = arrow(A, o)
let u = arrow(o, A)
assume compose(f, u) == o
assume compose(identity(f), identity(u), axis=2) == o

// 二轴反向不要求一轴反向
separate(source(identity(u)), target(identity(f)))
tree root {
    root = node(identity(f), right=side(identity(u), [a, b, c], axis=2))
    a = node(o, same=o, left=[a], right=[a])
    b = node(o, left=side(o, [b]))
    c = node(o, right=side(o, [c]))
}` },
  { id:'chinese', title:'中文名字与零轴', ref:'1.1.23',
    hint:'加入 h 后旧项的边界受到新约束。第零轴仅在两项已同余时可写。',
    source:`let 甲, 乙 = cells()
separate(source(甲), source(乙))
let h = arrow(甲, 乙)

prove parallel(甲, 乙)
prove target(source(h)) == target(target(h))
prove source(identity(h)) == h
prove compose(source(h), 甲, axis=0) == 甲
separate(甲, 乙)` },
  { id:'brackets', title:'括号与单位律', ref:'1.1.110',
    hint:'两个嵌套调用有不同的执行顺序。基本演算没有预设结合律和单位律。',
    source:`let A, B, C, D = cells()
let f = arrow(A, B)
let g = arrow(B, C)
let h = arrow(C, D)

let u = compose(h, compose(g, f))
let v = compose(compose(h, g), f)
prove parallel(u, v)
separate(u, v)
separate(compose(identity(B), f), f)` },
  { id:'tower', title:'从第二轴复合读回原胞', ref:'1.1.14 · 1.1.267',
    hint:'前两项是定理，后两项是分离。选择第一张分离表，在“继续扩张”里取第二轴，可对照 tower 的实际取值。',
    source:`import ArrowCells

def tower(x) {
    let u = identity(x, 2)
    return compose(u, u, axis=2)
}

theorem readTower(x) {
    let u = identity(x, 2)
    have deep = secondDeepSource(x=u, y=u)
    have lower = mapSource(sourceIdentity(identity(x)))
    have last = sourceIdentity(x)
    show source(tower(x), 2) == x by trans(deep, trans(lower, last))
}

theorem towerInjective(a, b) {
    assume tower(a) == tower(b)
    have h = given(tower(a), tower(b))
    have faces = mapSource(mapSource(h))
    have left = symm(readTower(x=a))
    have right = readTower(x=b)
    show a == b by trans(left, trans(faces, right))
}

let a, b = cells()
separate(a, b)
separate(tower(a), tower(b))` },
  { id:'guard', title:'待修正的接合条件', ref:'1.1.23',
    hint:'这份书例保留了一个错误。取消第 3 行的注释，再重新检查。', expectedIssue:'unformed',
    source:`// 先检查，再取消第 3 行的注释
let x, y = cells()
// assume source(y) == target(x)
assume compose(y, x) == x
prove compose(y, x) == x` },
  { id:'third', title:'三阶比较筒', ref:'1.1.45',
    hint:'两条面筒共用 a、b。五个位置逐层验算。',
    source:`let u, v = cells()
assume source(u, 3) == source(v, 3)
assume target(u, 3) == target(v, 3)
let a = arrow(source(u, 2), source(v, 2))
let b = arrow(target(u, 2), target(v, 2))
let r = arrow(compose(b, source(u)), compose(source(v), a))
let q = arrow(compose(b, target(u)), compose(target(v), a))
let h = arrow(compose(q, compose(identity(b), u, axis=2)), compose(compose(v, identity(a), axis=2), r))

cylinder(u, v, [h, r, q, a, b], axis=3)` },
  { id:'high', title:'高轴的浅层分配', ref:'1.1.14–15',
    hint:'逐次取面，复合轴会随深度降低。到主层时只余外侧边界。',
    source:`let a, b = cells()
assume source(b, 3) == target(a, 3)
let c = compose(b, a, axis=3)

prove source(c) == compose(source(b), source(a), axis=2)
prove target(c, 2) == compose(target(b, 2), target(a, 2))
prove source(c, 3) == source(a, 3)
prove target(c, 3) == target(b, 3)
prove source(target(source(c))) == source(c, 3)` },
  { id:'frame', title:'换底与相对维数', ref:'1.1.21–22',
    hint:'同一支 alpha 换到底界 (a, b)、(A, B)、(f, g) 后，分别是二胞、一胞、零胞。',
    source:`let a, b = cells()
let A = arrow(a, b)
let B = arrow(a, b)
let f = arrow(A, B)
let g = arrow(A, B)
let alpha = arrow(f, g)
let beta = arrow(g, f)

prove frame(alpha, a, b, dim=2)
prove frame(alpha, A, B, dim=1)
prove frame(alpha, f, g, dim=0)
prove frame(identity(alpha), a, b, dim=3)
prove reverse(alpha, beta)
prove parallel(alpha, beta, axis=2)` },
  { id:'axes', title:'首轴与后续轴', ref:'1.1.32 · 1.1.49',
    hint:'两张图的首轴都是 2，后续分别沿 1 和 2。把第二段 tree v 换成 standard v(axis=2) 后再检查。',
    source:`let o = cell()
assume source(o) == o
assume target(o) == o
assume identity(o) == o
assume compose(o, o) == o
assume compose(o, o, axis=2) == o

standard r(axis=2) {
    r = node(o, axis=2, same=o, left=[w, w, w], right=[w, w, w])
    w = node(o, same=o, left=[w], right=[w])
}

tree v {
    v = node(o, axis=2, same=o, left=[v, v, v], right=[v, v, v])
}` }
];
if (arrowCellsSource) examples.push({
  id:'library', title:'ArrowCells 基础库', ref:'1.1',
  hint:'这是基础库的可编辑副本。更改只保存在本机草稿，不影响其他脚本引用的版本。',
  source:arrowCellsSource
});
examples.push(...readings);
