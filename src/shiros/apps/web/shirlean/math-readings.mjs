// Executable ShirMath readings. Each file uses only the original ShirLean grammar.
export const readings = [
  { id:'sm-IntervalFour', title:'从一支比较读出二和四', ref:'SM4.5–7',
    hint:'同一对端点间的三份比较可以分别判开。最后一行将两份 two 接到一起。数的是可以独立改动的位置。',
    source:`// SM4.5-7  从一张表读出四个角。
let a = cell()
let f = arrow(a, a)
let g = arrow(a, a)
let p = arrow(f, g)

let ff = compose(f, f)
let fg = compose(f, g)
let gf = compose(g, f)
let gg = compose(g, g)
let two = compose(p, p, axis=2)
prove boundary(two, ff, gg)
separate(fg, gf)

// 每次只改一处。沿方形的两条路保留两份见证。
let a1 = compose(p, identity(f), axis=2)
let a2 = compose(identity(g), p, axis=2)
let b1 = compose(identity(f), p, axis=2)
let b2 = compose(p, identity(g), axis=2)
prove boundary(a1, ff, gf)
prove boundary(a2, gf, gg)
prove boundary(b1, ff, fg)
prove boundary(b2, fg, gg)
let pathA = compose(a2, a1)
let pathB = compose(b2, b1)
prove parallel(pathA, pathB)
separate(pathA, pathB)
separate(pathA, two)
separate(pathB, two)

// 两处各填入整个比较。
let four = compose(two, two, axis=2)
prove boundary(four, compose(ff, ff), compose(gg, gg))
separate(four, two)` },
  { id:'sm-ShirOperations', title:'两个加号与整树代入', ref:'SM5.6–9',
    hint:'同一个起点通往两个和。每次放进外层复合，轴号须加一。把 along 上的 4 改为 3 再看两面。',
    source:`// 两个加号与整树代入。全程不设严格单位律、结合律或交换律。
// 假设只管根能否留在原来的两面。比较箭均逐支声明。
let a = cell()
let h = arrow(a, a)
let g = arrow(a, a)
let b = identity(h)
let B = identity(g)
let O = identity(b)
let L = identity(B)
assume compose(b, b) == b
assume compose(B, b, axis=2) == b
let x = arrow(b, b)
let y = arrow(b, b)

// 和一、和二能在同一张声明表内迭用。
let sum1 = compose(x, y)
let sum2 = compose(x, y, axis=2)
prove boundary(sum1, b, b)
prove boundary(sum2, b, b)
separate(sum1, sum2)

// 矩形的四个角放 x、O、O、y。先用第二轴拼两条单位比较。
let xO = compose(x, O)
let Oy = compose(O, y)
let xO2 = compose(x, O, axis=2)
let Oy2 = compose(O, y, axis=2)
let mx = arrow(xO, x)
let my = arrow(Oy, y)
let nx = arrow(xO2, x)
let ny = arrow(Oy2, y)
let before = compose(xO, Oy, axis=2)
let after = compose(xO2, Oy2)
let square = arrow(before, after)
let left = compose(mx, my, axis=3)
let right = compose(nx, ny, axis=2)
prove boundary(left, before, sum2)
prove boundary(square, before, after)
prove boundary(right, after, sum1)
let route = compose(right, square)
prove boundary(route, before, sum1)
separate(sum1, sum2)

// before 分别走到两个和。没有声明 left 的逆。
// 在第三轴引入一个固定作用。让整棵 sum1 进入它的活动叶。
let act = compose(L, sum1, axis=3)
let actX = compose(L, x, axis=3)
let actY = compose(L, y, axis=3)
let split = compose(actX, actY)
prove boundary(act, b, b)
prove boundary(split, b, b)
let LL = compose(L, L)
let collapse = arrow(LL, L)
let wide = compose(LL, sum1, axis=3)
let along = compose(collapse, identity(sum1), axis=4)
let across = arrow(wide, split)
prove boundary(along, wide, act)
prove boundary(across, wide, split)
separate(act, split)

// 每一处 x 各接收一整份 y，相同字形不会使两个位置合并。
let twice = compose(y, y, axis=2)
prove boundary(twice, b, b)
separate(twice, y)` },
  { id:'sm-OneSeam', title:'原来的接法能否找回', ref:'SM13.5–11',
    hint:'只约定第三轴的接缝。joint 和 padded 同有规定的两面，原树仍然不同。记录中的两格试验才能继续区分接法。',
    source:`// 选第三轴为公共接缝，只给形成这个复合所需的条件。
let x, y = cells()
assume target(x, 3) == source(y, 3)
let b = target(x, 3)
let joint = compose(y, x, axis=3)
let seam = identity(identity(identity(b)))
let a = source(x, 3)
let c = target(y, 3)

prove source(joint, 3) == a
prove target(joint, 3) == c
prove source(seam, 3) == b
prove target(seam, 3) == b
separate(a, b)
separate(b, c)
separate(a, c)
separate(joint, seam)

// 这里没有预先给第一轴或第二轴的接缝。
separate(target(x), source(y))
separate(target(x, 2), source(y, 2))
separate(target(y, 3), source(x, 3))

// 再向下取一重面。两源合、两靶合，源靶仍可分开。
prove source(x, 4) == source(y, 4)
prove target(x, 4) == target(y, 4)
separate(target(x, 4), source(y, 4))

// 仅看边界会漏掉一支不同的接法。
let unit = identity(identity(identity(a)))
let padded = compose(y, compose(x, unit, axis=3), axis=3)
prove source(padded, 3) == a
prove target(padded, 3) == c
separate(joint, padded)` },
  { id:'sm-MixedSquare', title:'同一个串上的两条比较路', ref:'SM2.16',
    hint:'五个名字给出四个角。p、q 在两只筒中共用。末尾的 omega 是另添的比较，两条路仍可分离。',
    source:`// 两个第一轴接合，再两个第二轴接合。按先做 a、最后做 e 的次序。
// 每个 arrow(...) 都在声明额外资料。这里只核对通用边界和可填写的形状。
// 源面与靶面两个结合子 p、q 在两只二阶筒中共用。
let a, b, c, d, e = cells()
assume target(a) == source(b)
assume target(b) == source(c)
assume target(c, 2) == source(d, 2)
assume target(d, 2) == source(e, 2)

// 第一轴改变括号。
let r0 = compose(compose(c, b), a)
let r1 = compose(c, compose(b, a))
prove parallel(r0, r1)
let alpha = arrow(r0, r1)

// 第二轴的两种括号，与上一步组合成四个角。
let ed = compose(e, d, axis=2)
let u0 = compose(ed, r0, axis=2)
let u1 = compose(ed, r1, axis=2)
let v0 = compose(e, compose(d, r0, axis=2), axis=2)
let v1 = compose(e, compose(d, r1, axis=2), axis=2)
prove parallel(u0, u1)
prove parallel(v0, v1)
prove source(u0, 2) == source(v0, 2)
prove target(u0, 2) == target(v0, 2)
separate(source(u0), source(v0))

// 面上的两项结合比较。两边是第一轴的三项复合。
let p0 = compose(compose(source(e), source(d)), source(a))
let p1 = compose(source(e), compose(source(d), source(a)))
let q0 = compose(compose(target(e), target(d)), target(c))
let q1 = compose(target(e), compose(target(d), target(c)))
prove parallel(p0, p1)
prove parallel(q0, q1)
let p = arrow(p0, p1)
let q = arrow(q0, q1)
prove boundary(p, source(u0), source(v0))
prove boundary(p, source(u1), source(v1))
prove boundary(q, target(u0), target(v0))
prove boundary(q, target(u1), target(v1))

// 先修正两端，再声明两只筒的顶胞。
let lu0 = compose(q, u0)
let ru0 = compose(v0, p)
let lu1 = compose(q, u1)
let ru1 = compose(v1, p)
prove parallel(lu0, ru0)
prove parallel(lu1, ru1)
let gamma0 = arrow(lu0, ru0)
let gamma1 = arrow(lu1, ru1)
cylinder(u0, v0, [gamma0, p, q], axis=2)
cylinder(u1, v1, [gamma1, p, q], axis=2)

// 向上提升一层，包围 alpha 的外部第二轴复合随之改用第三轴。
let left = compose(identity(ed), alpha, axis=3)
let inner = compose(identity(d), alpha, axis=3)
let right = compose(identity(e), inner, axis=3)
prove boundary(left, u0, u1)
prove boundary(right, v0, v1)
let topEdge = compose(identity(q), left, axis=2)
let bottomEdge = compose(right, identity(p), axis=2)
prove boundary(topEdge, lu0, lu1)
prove boundary(bottomEdge, ru0, ru1)

// 两条路都有同一个起点和终点。在基本规则下，它们仍然可以相异。
let pathA = compose(gamma1, topEdge)
let pathB = compose(bottomEdge, gamma0)
prove boundary(pathA, lu0, ru1)
prove boundary(pathB, lu0, ru1)
prove parallel(pathA, pathB)
separate(pathA, pathB)

// 弱式再添一个四胞。严格相等或其逆树都要另给。
let omega = arrow(pathA, pathB)
prove boundary(omega, pathA, pathB)
separate(pathA, pathB)` },
  { id:'sm-ThreeAxes', title:'七项与三种轴', ref:'SM2',
    hint:'只按六处相邻接合。检查两个合法结果在哪一重面第一次相合。',
    source:`// 每个间隔只给相邻接合等式。序号 1 与 8。
let x1, x2, x3, x4, x5, x6, x7 = cells()
assume target(x1, 1) == source(x2, 1)
assume target(x2, 1) == source(x3, 1)
assume target(x3, 2) == source(x4, 2)
assume target(x4, 2) == source(x5, 2)
assume target(x5, 3) == source(x6, 3)
assume target(x6, 3) == source(x7, 3)

let first = compose(compose(x7, x6, axis=3), compose(compose(x5, x4, axis=2), compose(compose(x3, x2, axis=1), x1, axis=1), axis=2), axis=3)
let second = compose(x7, compose(x6, compose(x5, compose(x4, compose(x3, compose(x2, x1, axis=1), axis=1), axis=2), axis=2), axis=3), axis=3)

// 先核对公共边界。少取一次源仍然可以分离。
prove source(first, 3) == source(second, 3)
prove target(first, 3) == target(second, 3)
separate(source(first, 2), source(second, 2))

// 以下 arrow 是新增资料。每次先证平行，再引入一支协调胞。
let startsrc2 = source(first, 2)
let endsrc2 = source(second, 2)
prove parallel(startsrc2, endsrc2)
let src2 = arrow(startsrc2, endsrc2)
let starttgt2 = target(first, 2)
let endtgt2 = target(second, 2)
prove parallel(starttgt2, endtgt2)
let tgt2 = arrow(starttgt2, endtgt2)
let startsrc1 = compose(tgt2, source(first, 1), axis=1)
let endsrc1 = compose(source(second, 1), src2, axis=1)
prove parallel(startsrc1, endsrc1)
let src1 = arrow(startsrc1, endsrc1)
let starttgt1 = compose(tgt2, target(first, 1), axis=1)
let endtgt1 = compose(target(second, 1), src2, axis=1)
prove parallel(starttgt1, endtgt1)
let tgt1 = arrow(starttgt1, endtgt1)
let startcap = compose(tgt1, compose(identity(tgt2, 1), first, axis=2), axis=1)
let endcap = compose(compose(second, identity(src2, 1), axis=2), src1, axis=1)
prove parallel(startcap, endcap)
let cap = arrow(startcap, endcap)

cylinder(first, second, [cap, src1, tgt1, src2, tgt2], axis=3)` },
  { id:'sm-Periodic123', title:'三步重复的要求', ref:'SM11.15',
    hint:'周期要求使用三支不同的箭胞。这里给出一份有限写法，不能据此排除其他轴列的见证。',
    source:`// 三步重复的要求，与三种不同的主胞。
// 只用当前呈示的条件。a、b、c 的源和靶沿同一三循环后退，提升则前进。
// 三个值循环是为了让这一份具体见证能用有限个状态写完。
// 轴列的周期本身不要求箭胞值发生循环。

let a, b, c = cells()

assume source(a) == c
assume target(a) == c
assume source(b) == a
assume target(b) == a
assume source(c) == b
assume target(c) == b

assume identity(a) == b
assume identity(b) == c
assume identity(c) == a

assume compose(a, a) == a
assume compose(b, b) == b
assume compose(c, c) == c
assume compose(a, a, axis=2) == a
assume compose(b, b, axis=2) == b
assume compose(c, c, axis=2) == c
assume compose(a, a, axis=3) == a
assume compose(b, b, axis=3) == b
assume compose(c, c, axis=3) == c

separate(a, b)
separate(b, c)
separate(c, a)

// A、B、C 分别表示下一步用第一、二、三轴。
// 末位的 0、1、2 分别表示该状态的主胞是 a、b、c。
// 每侧的顺序是顶胞、一重源面、一重靶面、二重源面、二重靶面。
// 第一支从 A0 经 B1、C1 到 A0，另有一支经 B1、C1 到 A2。
tree A0 {
    A0 = node(a, same=a, left=[B1], right=[B1])
    A1 = node(b, same=b, left=[B2], right=[B2])
    A2 = node(c, same=c, left=[B0], right=[B0])

    B0 = node(a, axis=2, same=a,
        left=[C1, C0, C0], right=[C1, C0, C0])
    B1 = node(b, axis=2, same=b,
        left=[C2, C1, C1], right=[C2, C1, C1])
    B2 = node(c, axis=2, same=c,
        left=[C0, C2, C2], right=[C0, C2, C2])

    C0 = node(a, axis=3, same=a,
        left=[A1, A0, A0, A2, A2], right=[A1, A0, A0, A2, A2])
    C1 = node(b, axis=3, same=b,
        left=[A2, A1, A1, A0, A0], right=[A2, A1, A1, A0, A0])
    C2 = node(c, axis=3, same=c,
        left=[A0, A2, A2, A1, A1], right=[A0, A2, A2, A1, A1])
}

// 同一个 a 还允许另一份全第一轴的见证。上面的树仍旧每三步用一次第三轴。
standard E0 {
    E0 = node(a, same=a, left=[E1], right=[E1])
    E1 = node(b, same=b, left=[E2], right=[E2])
    E2 = node(c, same=c, left=[E0], right=[E0])
}` },
  { id:'sm-Extract123', title:'从三层提取一层', ref:'SM11.15–16',
    hint:'从三个相继的头部读出一重面的一步标准头部。任意深度由书中逐步提取。',
    source:`// 把 (1,2,3) 连续三层读成 A 上的一步标准弱逆。
// A 可为根的源或靶。这里只输入已有见证中用到的局部等式。
// 运行结果核对一步。如何对全部有限地址相容地迭代，见随附笔记第六节。

// 第一层的一个收缩 h 以 A 的提升为靶。
let A, h = cells()
assume target(h) == identity(A)
prove source(h, 2) == A
prove target(h, 2) == A

// 第二层取左筒的源面协调胞 d。
let j, d = cells()
assume source(j, 2) == target(h, 2)
assume target(j, 2) == source(h, 2)
let w = compose(j, h, axis=2)
assume source(d) == source(w)
assume target(d) == source(identity(source(h, 2), 2))
prove source(d, 2) == A
prove target(d, 2) == A

// 第三层共用同一个反向候选 z。它的二重源是 A 的反向候选。
let z = cell()
assume source(z, 3) == target(d, 3)
assume target(z, 3) == source(d, 3)
let y = source(z, 2)
prove boundary(y, target(A), source(A))

// 每个三阶筒用到两个位置。b 是二重靶面的协调胞，r 是源面的协调胞。
// 左筒。
let uLeft = compose(z, d, axis=3)
let vLeft = identity(source(d, 3), 3)
let bLeft, rLeft = cells()
assume source(bLeft) == target(uLeft, 2)
assume target(bLeft) == target(vLeft, 2)
assume source(rLeft) == compose(bLeft, source(uLeft))
let left = source(rLeft)
prove boundary(left, compose(y, A), identity(source(A)))

// 右筒。
let uRight = compose(d, z, axis=3)
let vRight = identity(target(d, 3), 3)
let bRight, rRight = cells()
assume source(bRight) == target(uRight, 2)
assume target(bRight) == target(vRight, 2)
assume source(rRight) == compose(bRight, source(uRight))
let right = source(rRight)
prove boundary(right, compose(A, y), identity(target(A)))

// 最后的判断给出当前局部条件容许 A 的源、靶相异的模型。
separate(source(A), target(A))` },
];
