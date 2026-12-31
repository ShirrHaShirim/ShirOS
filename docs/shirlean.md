# ShirLean · 把箭胞推导写成代码

双击项目根目录的 [Start-ShirLean.cmd](../Start-ShirLean.cmd)，或在已打开的 ShirOS 工作台选择 **学术 → ShirLean**。选中「用代码证明提升的两面相同」，按 `Ctrl + Enter` 检查。右边列出判断，点行号可以回到源码，点步骤的前提编号可以追查其来由。

ShirLean 的源文件后缀为 `.shir`。工作台和命令行共用一个 JavaScript 检查器，直接解释《现代基础数理哲学》的箭胞项、条件与推演规则。两者运行时都不调用 Lean 4、Lake 或 Mathlib。原先的 Lean 4 页继续处理 `.lean` 文件。两种文件的语法和证书各自独立。

要直接改一份较完整的代码，可以用「文件 → 打开源码或证书」选择 [FirstSteps.shir](../examples/shirlean/FirstSteps.shir)。它把同一个计算按两种次序展开，证明两者平行，再给出它们可以分开的实例。最后几行留作可取消注释的练习。

## 一份完整证明

```shir
theorem equalFaces(x) {
    have p = sourceIdentity(x)
    have q = targetIdentity(x)
    let u = identity(x)
    show source(u) == target(u) by trans(p, symm(q))
}

let A, B = cells()
let f = arrow(A, B)
apply equalFaces(x=f)
```

`identity(x)` 是恒等提升。按 1.1.17，其源和靶各自同余于 `x`。这两条证明都以 `x` 结束。`symm(q)` 将第二条反向，`trans` 才能把两段接成所求的等式。试着把 `symm(q)` 改为 `q`，再检查。即使结论仍然可证，指定的这条证明也会因中项不同而被拒绝。

在本例中，`equalFaces` 对任意箭胞成立。末尾两行引入 `f` 的边界并使用定理。删除末尾三行，定理依然可以独立验算。

## 单名声明表上的正轴推导

**目标**　令 $k$ 为正整数，$a$ 为声明表中仅有的名字。取
$$
 X=I^ka,\qquad C=X\circ_k X.
$$
设 $w$ 是由 $s,t$ 组成的有限词，从最外层向内读。若两个字母都出现，称 $w$ 为混合词。专用目标有以下两种形式。

1. $wC$ 的形成判断，允许空词和任意正长度的词。
2. $wC\equiv a$，其中 $|w|=k$。

**格式**　首行写 `axis-goal basic`。第二行先写 `[a] : `，再写 `formed(...)` 或 `... == a`。专用格式要求写明每段的正整数次数，包括 `s^1`、`t^1` 和 `I^1`。轴号和次数以十进制书写，不加前导零。名字由 1 至 64 个字符组成，以英文字母开头，后面可以有英文字母、十进制数字和下划线。目标可有一个末尾换行。命令行读取原稿时去除开头的一个字节序标记，把换行统一为 LF。证书与处理后的整份原稿绑定，末尾换行参与比较。

**例　第 24 轴的混合取面**　以下目标取面 24 次。按浅层方程得到的复合轴号为 3，所得推导共 318 行，分为 35 段。

```shir
axis-goal basic
[a] : s^5(t^19((I^24(a) @24 I^24(a)))) == a
```

在“文件”菜单选择“新建第 24 轴的混合取面”。在“判断”页输入判断号 264，可查到第 24 轴复合的形成规则及其三个前提。选择前提可转到对应的判断。选择“展开为普通判断列”，新稿按 `judgments basic` 的规则逐行回放。原稿保留在稿件列表中。

**例　第 4096 轴的混合取面**　以下目标的推导有 23 段，核验时逐次计算前提行号并检查 49163 个判断。

```shir
axis-goal basic
[a] : s^1(t^4095((I^4096(a) @4096 I^4096(a)))) == a
```

**例　复合的形成**　以下目标的推导到第 11 行结束。

```shir
axis-goal basic
[a] : formed((I^1(a) @1 I^1(a)))
```

**构造与核验**　以两种取面分别消去输入的 $k$ 次提升，用所得同余形成 $C$，再按 $w$ 的末字母到首字母逐步形成所需表达式。对混合词的取值目标，程序比较直接用主层方程和先用浅层方程的各份构造。参数 `--at 0` 指定直接构造。参数 `--at j` 在 $1\le j<k$ 时指定浅层方程右端的轴号 $j$。两种参数都只用于混合词的取值目标。接受正证书的依据是各步推演规则和末行与目标的逐字核对。`rows` 是该证书对应的判断数。

将第一个目标存为 `axis.shir`。以下命令分别构造证书、独立回放、展开为普通判断列、回放普通判断列的证书。

```sh
node scripts/shirlean.mjs construct axis.shir --out axis.json
node scripts/shirlean.mjs replay axis.json --source axis.shir
node scripts/shirlean.mjs expand axis.json --source axis.shir --out full.shir --proof full.json
node scripts/shirlean.mjs replay full.json --source full.shir
```

对 `axis-goal basic` 也可以运行 `check` 自动构造证书，或运行 `audit` 查看依据。`construct` 还可以读取一份只给出一项目标的 `judgments basic` 原稿。对于这种原稿，`check` 检验原有判断列，`construct` 另行构造推导。独立回放时用 `--source` 指定实际采用的目标原稿。

**容量与结果**　专用目标的轴号最多为 32768，取面词最多有 400000 个字母和 2048 个幂。推导最多有 400000 行、20000 段，每段至多 32 条指令。普通判断列含首行最多为 1000 行，复合轴号至多为 128，并受源码长度、嵌套深度与符号数等限制。`expand` 另行检查这些条件。`proved` 表示推导已核验，`unsupported` 表示目标超出这种构造的适用范围，`invalid` 表示输入或推导记录有误，`exhausted` 表示计算超限。

## 有限标记表上的扭转方程

`twist` 按一张有限的后继表检验两列标记能否配对。标记从 0 开始编号。`phi` 的下标是原标记，该处的值是它的后继。列中可以多次出现同一个标记，每次出现各占一个位置。

```shir
twist forward
phi [1, 2, 2]
left [0, 1]
right [2, 0]
```

`forward` 要求左列的每个位置经过有限次迭代到达所配的右侧标记。上述左列的下标 0 配到右列的下标 1，迭代零次。左列的下标 1 配到右列的下标 0，迭代一次。两张位置表互逆，每个位置只用一次。

```shir
twist common
phi [1, 1]
left [1]
right [0]
```

`common` 允许两侧各自迭代。左侧的 1 迭代零次，右侧的 0 迭代一次，两者都得到 1。将方式换为 `forward`，这组输入没有正向配对。

```shir
twist forward
phi [1, 1]
left [1]
right [0]
```

这份反证书可以只列出标记 1。它的后继仍是 1。左列含有一个这样的标记，右列一个也没有。一般地，正向配对的反证给出一份对后继封闭的标记表，表内标记在左列中的位置数严格大于它们在右列中的位置数。对共同后继配对，还要逐个核验后继在表内的标记是否也在表内。原列不等长时，直接核验列长。

```shir
twist records
phi [1, 1]
first [0, 1] [1]
second [1] []
```

`records` 的两份记录各按正列、负列的次序给出。把第一正列与第二负列连接为 A，把第二正列与第一负列连接为 B。在本例中 A 为 `[0, 1]`，B 为 `[1, 1]`。两列有共同后继配对，因而两份记录在所给扭转下等价。这个判断只使用标记和方向。若要求一份修改列具有指定的端点和末接合，另需给出相应的箭胞。

正证书给出两张互逆的位置表、各位置的迭代次数和路径经过的标记。记号 ⊔ 表示连接，≈ 表示存在保标记的位置双射。核验器先重放每次迭代，再按证书中的另一对位置表，独立核对下列相应方程的每个位置。

- `forward` 检验 A ⊔ φH ≈ B ⊔ H。
- `common` 和 `records` 检验 A ⊔ φH ⊔ K ≈ B ⊔ H ⊔ φK。

### 正负记录的相互到达距离

`twist distance n` 检验给定的十进制自然数 `n` 是否等于两份记录相互到达的距离。按 `records` 的次序读入两份记录并组成两列 A、B。从 A 到 B 作正向部分配对时，每个左下标至多使用一次，每个右下标也至多使用一次。只允许左侧的标记迭代到右侧的标记。交换 A、B 后另作一次正向部分配对。距离是这两个方向最少未配左位置数的和。它等于零当且仅当两个方向都存在正向配对。

```shir
twist distance 1
phi [1, 0, 1]
first [2] []
second [1] []
```

在这个判断中，A 为 `[2]`，B 为 `[1]`。从 A 到 B 使用三元组 `[0, 0, 1]`，即左下标 0 的标记 2 迭代一次，得到右下标 0 处的标记 1。未配左位置数为 0。从 B 到 A 没有可用的配对。标记 0、1 的后继仍在这两个标记中，B 中的 1 无法迭代到 A 中的 2。反向最少未配左位置数为 1，距离为 0 + 1 = 1。首行改为 `twist distance 0` 时，核验同一距离的两份最优性证据即可证伪该等式。

每个方向的证书包含一张三元组表和一张对后继封闭的标记子表。若原列中有重复的标记，按出现的位置分别计数。核验器逐行检查下标、互异性与迭代终点，逐个检查子表中的标记及其后继。若子表中的左位置数等于子表中的右位置数加上未配左位置数，任何其他配对也至少要留下这么多未配左位置。核验器重新计算两个最小值及其和，最后与原稿中的数比较。证书有误或计算超限时分别报告核验错误或资源限制。

在工作台的文件菜单中新建扭转原稿，检查后从判断行查看配对或缺额。用已保存的证书核验时先打开原稿，再选择“用文件核对当前稿”。命令行使用 `node scripts/shirlean.mjs replay proof.json --source example.shir`。证书须和原稿逐字对应。表长和 A、B 的长度各限 128，证书中 H、K 各限 40000 项。资源耗尽时保留未决状态。

### 标记映射对最少未配数和距离的作用

**输入**　`phi` 与 `psi` 分别给出源和目标的后继表，长度各不超过 128。表中第一个位置的下标为 0。对源的每个标记 `i`，`beta[i]` 是目标中的一个标记。映射逐项作用于记录的正列和负列，保留位置和符号。两个位置即使映到同一个标记，也分别参与配对。两张后继表的长度可以不同，映射可以把不同标记映到同一标记。

**判断**　对源中任意两份有限正负记录，按前一节组成 A、B。记从 A 到 B 正向配对的最少未配左位置数为 $\nu$，记两个方向的最少未配左位置数之和为 $d$。首行选用以下四种判断之一。每一行比较的都是映射后的值和映射前的值。

| 首行 | 比较条件 |
| --- | --- |
| `twist map nuLe` | $\nu$ 不增加 |
| `twist map nuEq` | $\nu$ 保持不变 |
| `twist map distanceLe` | $d$ 不增加 |
| `twist map distanceEq` | $d$ 保持不变 |

**记号　可达与居间**　在各自的后继表中，若从 $x$ 出发迭代有限次后得到 $y$，记 $x\preceq y$。迭代次数可以为零。若
$$
 (x\preceq y\land y\preceq z)\lor(z\preceq y\land y\preceq x),
$$
则称 $y$ 在 $x,z$ 之间。三个标记可以重复。

**核验规则**　正证书 `map-proof` 中的 `left`、`right` 分别给出源和目标的轨道资料。起点 $i$ 对应的记录 `[a, b]` 表示第 $a+b$ 次迭代首次出现已访问的标记，重复的是第 $a$ 次迭代的标记。核验器逐项检查 $a\ge 0$、$b>0$、$a+b$ 不超过表长、前 $a+b$ 项互不相同以及最后的返回等式。后继由表确定，因而此后只会重复已经访问的标记。由这两张轨道表得到两个可达关系。

1. 对 `nuLe`，源中每个可达的有序对的像都必须可达。对 `nuEq`，还要检查像可达的每个有序对在源中都可达。
2. 对 `distanceLe`，源中每个满足居间条件的有序三元组的像都必须满足居间条件。对 `distanceEq`，还要检查像满足居间条件的每个三元组在源中都满足居间条件。

**反例证书**　`map-counter` 的 `left`、`right` 给出两份负列为空的记录的正列。`before`、`after` 分别给出映射前和映射后的最优性证书。核验器从原稿中的 `beta` 重算像列，用部分配对和封闭标记表核对两个值。`Le` 反例要求后一个值严格较大，`Eq` 反例要求两个值不同。超出计算限制时，工作台报告资源不足。

**例　反向排列保持距离**　在下列两张表中，可达次序都是 $0\preceq1\preceq2$。对任意 $x,y$，$x\preceq y$ 当且仅当 $2-y\preceq2-x$。因此 $x\preceq y\preceq z$ 当且仅当 $2-z\preceq2-y\preceq2-x$。交换 $x,z$ 得居间条件的另一种次序，故反向排列保持并反映居间关系。

```shir
twist map distanceEq
phi [1, 2, 2]
psi [1, 2, 2]
beta [2, 1, 0]
```

**例　方向改变使最少未配数增大**　把正列 `[0]` 与 `[1]` 配对，两份负列都为空。从 0 迭代一次可达 1。像列为 `[2]` 与 `[1]`，从 2 出发的每一次迭代仍为 2。正向最少未配数从 0 变为 1。

```shir
twist map nuLe
phi [1, 2, 2]
psi [1, 2, 2]
beta [2, 1, 0]
```

**例　单项记录的距离不足以判定距离不增**　在三项链中，两份不同的单项正记录之间恰有一个方向可以配对，距离为 1。置换 `[1, 0, 2]` 保持这些距离。取正列 `[0, 2]` 与 `[1]`，两份负列都为空。正向以 0 配 1，反向以 1 配 2，两次最少未配数分别为 1 和 0。映射后两列为 `[1, 2]` 与 `[0]`。正向两项都不能到达 0，反向以 0 配 1，两次最少未配数分别为 2 和 0。距离从 1 增至 2。

```shir
twist map distanceLe
phi [1, 2, 2]
psi [1, 2, 2]
beta [1, 0, 2]
```

## 由两种表示恢复原式

`recoverZero` 检验两个基本表达式能否由同一份表示记录生成。首行写 `recoverZero` 或 `recoverZero axes k l`，其中 `k` 和 `l` 是不同的正整数。接下来的两个逻辑行依次用 `first` 和 `second` 给出两个表示。原式允许使用 `@0`。两个输入只用名字、取面、恒等提升和正轴复合。名字按字面比较。此判断的对象是表达式的构造，项的形成和同余另用 `judgments` 检验。

**规则　表示记录**　每处零阶复合取两个不同的非空边界词。一个词由 `s`、`t` 组成，从最外层向内读。词长为 k 时，把两个已经表示的输入各提升 k 次，沿第 k 轴复合，再从末字母到首字母逐次取面。其余构造保留名字、运算符、轴号和输入次序。判定中先展开次数记号，语法树相同的连续取面可以写成幂。

**例　同一子式的两个位置**　两个输入如下。

```shir
recoverZero
first  s(I(a) @1 I(a)) @2 t(I(a) @1 I(a))
second t(I(a) @1 I(a)) @2 s(I(a) @1 I(a))
```

原式为 `((a @0 a) @2 (a @0 a))`。最外层是第二轴复合。第一个输入在两份表示中使用的词依次为 `s`、`t`，第二个输入依次用 `t`、`s`。工作台在“判断”中按位置列出两词。

**例　两个固定轴**　首行的 `axes 1 2` 把每个零阶复合位置的第一词固定为 `s`，第二词固定为 `ss`。下列原稿恢复出 `(a @0 a)`。

```shir
recoverZero axes 1 2
first  s(I(a) @1 I(a))
second s^2(I^2(a) @2 I^2(a))
```

**例　冲突位置**　下列两式的最外层必须表示零阶复合。去掉两种表示规定的取面、复合和提升后，第一对输入都是 `a`，第二对为 `a`、`b`。证书中的地址为 `[2]`。根地址是空列，一元运算的输入编号为 1，二元运算按书写次序编号为 1、2。

```shir
recoverZero
first  s(I(a) @1 I(a))
second t(I(a) @1 I(b))
```

**核验与回放**　将原稿存为 `pair.shir`，运行以下命令。

```sh
node scripts/shirlean.mjs check pair.shir --out pair.json
node scripts/shirlean.mjs replay pair.json --source pair.shir
```

`proved` 给出唯一的表示记录和原式。正证书先记录构造，再按书写次序记录输入。核验器从根开始按证书同时核对两种表示。`refuted` 表示不存在满足原稿要求的记录。反证书只列一条地址，核验器核对每一步的构造是否为必需，并检查末端的冲突。工作台先打开独立原稿，再选“文件 → 用文件核对当前稿”。`invalid` 表示输入或证书有误，`exhausted` 表示计算超限。轴号和单个幂的次数最多为 128，括号嵌套最多为 280 层。展开后的深度以名字为一层，最多为 280 层。两式展开后合计最多有 48000 个节点。源码至多有 65536 个 UTF-16 码元、1000 行和 12000 个词法记号。每个名字至多有 96 个 UTF-16 码元。`--work N` 分别限制求解和重放。

## 给定判断列的检验与转换

首行 `judgments basic` 选择基本演算，`judgments direct` 选择直接引用演算，`judgments zero` 选择零阶扩充演算。每个判断写出所用的整张声明表。声明下标从 0 起，判断号从 1 起。空行、注释、选择演算的一行都不占判断号。括号内换行时，一个判断可以占用多个源码行。

| 写法 | 判断 |
| --- | --- |
| `ok []` | 空表合法 |
| `ok [a, b]` | 顺次声明名字 `a`、`b` 所得的表合法 |
| `ok [a, b, a == b]` | 在表末添加同余声明后，扩张表合法 |
| `[a, b] : formed(a)` | 在这张表中，`a` 已形成 |
| `[a, b, a == b] : a == b` | 在扩张表中，`a` 与 `b` 同余 |

**例　直接引用名字。** 声明表的下标 0 处是 `a`。判断 4 用判断 3 作为前提，直接引用该项。

```shir
judgments direct
ok []
ok [a]
ok [a, b]
[a, b] : formed(a)
```

**例　引用末项后弱化。** 上一例改用 `judgments basic` 时，判断 4 不能引用末项 `b` 来形成 `a`。在判断 3 后补入 `[a] : formed(a)`，所得五行是基本演算中的推导。判断 5 的前提依次是判断 4 和判断 3。

```shir
judgments basic
ok []
ok [a]
ok [a, b]
[a] : formed(a)
[a, b] : formed(a)
```

**例　两个前提引用同一行。** 判断 4 要求同余的两端都在原表中形成。两端同为 `a`，因此三个前提依次引用判断 2、3、3。

```shir
judgments basic
ok []
ok [a]
[a] : formed(a)
ok [a, a == a]
[a, a == a] : a == a
```

在工作台的“文件”菜单中选择“新建判断列”开头的任一稿件。点击右侧判断可查看规则、前提的次序和对应稿行。检验通过后，基本演算和直接引用演算可以通过“转换到另一种演算”互换。对基本演算的稿件，可另选“嵌入零阶扩充演算”。对零阶扩充演算的稿件，选择“消去零阶复合”得到基本演算的新稿。每次转换都保留原稿。

**例　零阶复合的形成和取值。** 第 6 个判断是恒等提升的源方程。第 7 个判断引用第 3、5、6 个判断。第 8 个判断依次引用第 7、3 个判断。

```shir
judgments zero
ok []
ok [a]
[a] : formed(a)
[a] : formed(I(a))
[a] : formed(s(I(a)))
[a] : s(I(a)) == a
[a] : formed(s(I(a)) @0 a)
[a] : (s(I(a)) @0 a) == a
```

**规则　逐行消去零阶复合。** 设 `y @0 x` 的先行输入为 `x`，后行输入为 `y`。消去运算保留名字、源、靶、恒等提升和正轴复合，在 `y @0 x` 处取 `x` 的消去结果。对每个判断同时消去声明表和判断式中的零阶复合。原推导中各个判断的位置保持不变。三类涉及零阶复合的规则按下列方式转换。

1. 形成规则的前提依次是 `formed(x)`、`formed(y)` 和 `y == x`。消去后的结论与第一个前提的像逐字相同，采用该前提转换后的规则和前提行号。
2. 取值方程的前提依次是 `formed(y @0 x)` 和 `formed(x)`。消去后的等式两端相同，以第二个前提的像应用自反性。
3. 相容性规则的前提依次是 `y == v`、`x == u`、`formed(y @0 x)` 和 `formed(v @0 u)`。消去后的结论与第二个前提的像逐字相同，采用该前提转换后的规则和前提行号。

**例　原判断在消去后的位置。** 对上例消去零阶复合，判断 1 至 6 保持不变。判断 7 与判断 3 都是 `[a] : formed(a)`，都由判断 2 引用末项得到。判断 8 为 `[a] : a == a`，由判断 3 应用自反性得到。

命令行转换的目标演算由 `--to` 指定。省略时，基本演算转入直接引用演算，直接引用演算及零阶扩充演算转入基本演算。

```sh
node scripts/shirlean.mjs translate basic.shir --to zero --out zero.shir --proof lift.json
node scripts/shirlean.mjs translate zero.shir --out basic-copy.shir --proof erase.json
node scripts/shirlean.mjs replay erase.json --source zero.shir --target basic-copy.shir
```

**检验结果。** `proved` 表示给定判断列构成推导。`notDerivation` 给出第一个找不到规则实例的判断号 `failed`，并核验此前的每一行。保留这一失败前缀的任何延长列都不能成为推导。前两例给出了插入前提后可推导同一末行的情形。两种结果都能导出证书，核验成功时 `ok` 都为 `true`。原稿或证书格式错误返回 `invalid`，不支持的演算返回 `unsupported`，超过工作量或源码容量返回 `exhausted`，内部错误返回 `error`。这四种情况没有推导判定结果。

**命令行。** 以第一例保存的 `direct.shir` 为输入。每个输出路径须为新文件。

```sh
node scripts/shirlean.mjs check direct.shir --out rows.json
node scripts/shirlean.mjs audit direct.shir
node scripts/shirlean.mjs replay rows.json --source direct.shir
node scripts/shirlean.mjs translate direct.shir --out basic.shir --proof pair.json
node scripts/shirlean.mjs replay pair.json --source direct.shir --target basic.shir
```

`check`、`audit`、`replay` 和 `translate` 都可加 `--json`。各阶段的工作量上限由 `--work N` 指定，默认 8000000，范围为 1 至 100000000。命令行读取 UTF-8 原稿，移除一个开头的字节次序标记，把换行统一为 LF。回放时须提供独立原稿。证书中的原稿文本须与实际输入相符。

**记录与回放。** `shirlean.judgments/1` 的 `steps` 逐行给出规则名、声明下标列和前提判断号列。只有直接引用的下标列非空。其余参数由当前判断及指定前提确定。检验器按给定的次序逐项核对前提。若 `failed` 非零，检验器还要穷尽这一行的规则实例，核对先前的判断中确实没有满足全部前提的实例。其余判断不参与此前各行的证明。

**转换。** 程序先检验仅更换演算是否可行。需要补行时，从直接引用转到基本演算，先在以被引项为末项的前缀中引用该项，然后逐次弱化。从基本演算转到直接引用演算，遇到弱化时，在扩张表中重新写出得到较短表下原判断所需的各行。已有的中间判断可以复用。原稿中原本重复的判断各自保留。程序核验转换结果，未求每一份原稿的最少补行数。

`shirlean.judgments.translation/1` 的 `from` 和 `to` 是两份判断列证书，`ends` 依次给出各原判断在转换稿中的位置。回放时独立检验两份推导，再按语法树逐项核对声明表、判断种类和表达式，检验位置严格递增且最后一个位置正是转换稿的末行。`--lines` 与 `--lines --compact` 用于从普通 ShirLean 程序展开基本推演步骤。给定判断列用首行选择演算，直接运行 `check`。

### 用正轴复合表示零阶复合

**定义　正轴表示。** 设 $k$ 为正整数，$s,t,I$ 分别为源、靶和恒等提升，$y\circ_k x$ 表示 `y @k x`。对 $D=s,t,I$，规定 $D^0x=x$ 和 $D^{i+1}x=D(D^ix)$。记

$$
P_k(y,x)=s^k(I^ky\circ_k I^kx).
$$

改写保留名字、一元运算和各正轴复合。在每一处 `y @0 x`，先改写两个输入，所得结果分别为 $Y$ 和 $X$，再取 $P_k(Y,X)$。同一改写作用于声明表中的同余声明和各判断中的表达式。

**规则　判断的对应位置。** `translate --axis K` 从 `judgments zero` 转到 `judgments basic`。对原稿的第 $i$ 个判断，证书在 `ends` 中给出改写稿的判断号 $r_i$。设原稿和改写稿的判断数分别为 $n,m$。重放程序分别检验两份推导，逐项核对第 $r_i$ 个判断的声明表、判断种类和表达式，并检验

$$
1\le r_1<\cdots<r_n=m.
$$

两个原判断即使改写成逐字相同的判断，也有不同的对应位置。证书的格式为 `shirlean.judgments.positive/1`，其中 `axis` 记录 $k$，`from` 和 `to` 分别记录两份推导。

**例　同一零阶复合在两张表中的形成。** 以下稿件保存为 `zero-nine.shir`。第 5 个判断在表 `[a]` 中形成零阶复合。第 8 个判断把第 5 个判断弱化到表 `[a,b]`，第 9 个判断给出该复合的取值。

```shir
judgments zero
ok []
ok [a]
[a] : formed(a)
[a] : a == a
[a] : formed(a @0 a)
ok [a,b]
[a,b] : formed(a)
[a,b] : formed(a @0 a)
[a,b] : (a @0 a) == a
```

取 $k=2$。第 5、8、9 个判断中的 `a @0 a` 都改写为 $s^2(I^2a\circ_2 I^2a)$。工作台生成的基本推导含 31 个判断，九个对应位置依次为 $1,2,3,4,25,28,29,30,31$。

```sh
node scripts/shirlean.mjs translate zero-nine.shir --axis 2 --out axis-two.shir --proof pair-two.json
node scripts/shirlean.mjs replay pair-two.json --source zero-nine.shir --target axis-two.shir
```

**操作　检查改写稿。** 工作台中选择“新建判断列 · 零阶推导缩短”。检验通过后，在“判断”页展开“最短推导与正轴表示”，输入正轴号（1 至 128），选择“用正轴表示零阶复合”。“查看逐行对应”列出原判断号和改写后的判断号。点击对应项可定位原判断。“打开改写副本”保留原稿并另开改写稿。命令行核对两份独立稿件时需同时指定 `--source` 和 `--target`。

### 最短推导与已排除的长度

**定义　比较范围。** 推导的长度为其中的判断数。给定一份长度为 $n$ 的推导，查找的对象为同一演算中具有同一末表、同一末判断的推导。设指定的判断数上限为 $b$，其中 $0\le b\le n$。省略 `--bound` 时取 $b=n$。候选推导的中间判断可以与原稿不同。每次应用规则所列的前提必须按该规则规定的次序引用。

**记号　已经核实的界。** 设 $m$ 为已核验的候选推导长度，$e$ 为排除记录的末层编号。这份记录排除了长度为 $0$ 至 $e$ 的全部推导。最短长度 $l$ 满足

$$
e+1\le l\le m,\qquad 0\le e\le b.
$$

证书记录原推导 `upper`、候选推导 `proof` 和排除记录 `negative`。重放程序分别检验两份推导及其末判断，逐层核对排除记录中每个需要继续的状态及其全部必要后继，由核验结果计算 `excludedThrough`、`length`、`status` 和 `within`。

| 条件 | `status` | 已证结论 |
| --- | --- | --- |
| $e=m-1$ | `minimum` | $l=m$ |
| $e=b<m-1$ | `excluded` | $b<l\le m$ |
| $e<b$ 且 $e<m-1$ | `partial` | $e+1\le l\le m$ |

`within` 回答 $l\le b$ 是否成立。若 $m\le b$，结果为 `true`。若 $e=b$，结果为 `false`。其余情形为 `"unknown"`。

**例　最短长度与指定上限。** 在以下基本演算的推导中，第 4 个判断由第 3 个判断应用自反性得到，第 6 个判断由第 4、5 个判断应用弱化规则得到。稿件保存为 `six.shir`。

```shir
judgments basic
ok []
ok [a]
[a] : formed(a)
[a] : a == a
ok [a,b]
[a,b] : a == a
```

| 参数 | $e$ | $m$ | `status` | `within` |
| --- | --- | --- | --- | --- |
| `--bound 4` | 4 | 6 | `excluded` | `false` |
| `--bound 5` | 5 | 6 | `minimum` | `false` |
| `--bound 5 --max-states 0` | 4 | 6 | `partial` | `"unknown"` |
| `--max-states 0` | 4 | 6 | `partial` | `true` |

**例　先取值再弱化。** 对 `zero-nine.shir`，第 5 个判断之后可在 `[a]` 中直接求值，随后只弱化所得的同余判断。下列推导含 8 个判断，排除记录覆盖到 7 个判断。

```shir
judgments zero
ok []
ok [a]
[a] : formed(a)
[a] : a == a
[a] : formed(a @0 a)
[a] : compose(a, a, axis=0) == a
ok [a,b]
[a,b] : (a @0 a) == a
```

```sh
node scripts/shirlean.mjs minimum zero-nine.shir --out eight.shir --proof eight.json
node scripts/shirlean.mjs replay eight.json --source zero-nine.shir
node scripts/shirlean.mjs minimum six.shir --bound 5 --max-states 0 --proof bounds.json --json
```

**操作　查找与回放。** 在“判断”页的“查找最短推导”或“最短推导与正轴表示”中设置判断数上限和展开状态上限。展开状态上限 `--max-states` 默认为 4096。取 0 时仍核验原推导、尝试删行并计算初始下界。若查找达到限额而已经取得可核验的证书，`resource` 为 `exhausted`，显示的上下界只采用已经核验的部分。若在取得证书前达到限额，则 `ok` 为 `false`，`status` 为 `exhausted`。原稿的某一行缺少前提时，`notDerivation` 指明首个失败的判断。

`minimum` 支持 `--work N` 和 `--json`，其中 $1\le N\le 100000000$。当 `minimum` 的结果为 `partial` 时，退出码为 2，已经核验的证书仍可导出。`replay` 校验证书成功时退出码为 0，即使证书给出的只是最短长度的上下界。回放 `shirlean.judgments.minimum/2` 或旧版 `/1` 证书时，`--source` 指定原稿。重放依据证书中的两份推导和排除记录重新判定上下界。状态数上限与实际消耗只在查找时显示。

## 名字、条件与形成

一行写一条语句。圆括号和方括号内可以换行。`//` 开始行注释。名字区分大小写，也可用汉字。整份稿件可以用普通英文键盘输入。

| 写法 | 含义 |
| --- | --- |
| `let x = cell()` | 引入新的箭胞名。暂不指定它的面或绝对维数。 |
| `let A, B = cells()` | 同时引入多个新名字。 |
| `let f = arrow(A, B)` | 引入新名字，并加入 `source(f) == A` 和 `target(f) == B` 两条条件。这使 `A` 与 `B` 平行。 |
| `let h = compose(g, f)` | 给已经成立的项起别名。先行项是 `f`，后行项是 `g`。 |
| `assume source(g) == target(f)` | 向当前呈示加入一条条件。等式两端都必须已能形成。 |
| `check compose(g, f)` | 检查是否允许形成该项。 |
| `prove source(f) == A` | 要求在当前条件下给出同余推导。 |
| `prove boundary(f, A, B)` | 核对已有边界，不添加条件。 |
| `prove parallel(f, g)` | 分别核对源和靶。`reverse(f, g)` 交叉核对。两者可带 `axis=2`。 |
| `prove frame(x, a, b, dim=2)` | 在底界 `a, b` 中检查相对维数。这里取三重源靶，并验底界平行。 |
| `compare(f, g)` | 返回同余推导或能区分两项的取值表。 |
| `separate(f, g)` | 要求当前呈示不能推出同余。增加条件后应重新判断。 |

呈示就是目前引入的名字和条件。`=` 用于赋值和具名传参，`==` 在判断中表示箭胞同余。基本规则不默认结合律、严格单位律、交换律或提升保持复合。`assume` 不能用一条包含尚未形成的复合的等式，为该复合自己补出接合面。书例「待修正的接合条件」专门演示了这个错误。

## 写一个可以反复调用的构造

```shir
def horizontal(f, g) {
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
separate(w, identity(compose(v, u)))
```

`def` 的定义体从参数开始。块中只能用 `assume` 写条件，用 `let` 为已有项取名，最后用 `return` 返回箭胞项。定义不能偷偷引入新箭胞或捕获外面的变量。每次调用都要在调用者的呈示中核对条件。展开时沿用原有构造，内核不增加新的原始运算。

这里最值得试的是最后一行。`w` 与先复合再提升的结果具有相同的两面，但两者在基本规则下仍可分开。把 `separate` 换成等式证明，就会看到相同边界为什么还不足以证明同余。

## 按轴复合

```shir
let A, B, C = cells()
let f = arrow(A, B)
let g = arrow(A, B)
let u = arrow(B, C)
let v = arrow(B, C)

let x = arrow(f, g)
let y = arrow(u, v)
let w = compose(y, x, axis=2)

prove source(w) == compose(u, f)
prove target(w) == compose(v, g)
prove source(w, 2) == A
prove target(w, 2) == C
```

`compose(y, x, axis=k)` 在第 `k` 轴接合，`k` 要写成具体的自然数。先检查 `source(y, k) == target(x, k)`。第一轴可以省略。第二轴复合取一次面后得到第一轴复合，再取一次面就读出最外两端。

第零轴先要求 `y == x`，随后缩写为 `x`。`source(x, 0)`、`target(x, 0)` 和 `identity(x, 0)` 都展开为 `x`。实际代码里的嵌套括号决定复合次序。

## 证明、代入和基础库

```shir
import ArrowCells

let A, B, C = cells()
let f = arrow(A, B)
let g = arrow(B, C)

apply firstSource(x=f, y=g)
apply liftComparison(f=f, g=g)

have p = liftSource(x=f)
have q = liftTarget(x=f)
let i = identity(f)
prove source(i) == target(i) by trans(p, symm(q))
```

`import ArrowCells` 只能放在稿件开头。检查器每次都会单独验算 [ArrowCells.shir](../src/shiros/apps/web/shirlean/ArrowCells.shir) 的 18 条定理。选择「呈示与各行」的导入行，能逐条展开参数、条件和结论。书例中的基础库是可编辑的副本，不会改变其它文件导入的原文。

每条 `theorem` 在独立的呈示中开始，只有用 `show` 完成后才能被调用。`apply` 以名字给出全部参数，检查每一项条件和代入后的结论。定理块内另外声明的原始名字也要代入。`let` 绑定的中间表达式不需要另传。以同余为结论的定理可以放在 `have` 或 `by` 后，直接返回证明项。

| 证明调用 | 所做的事 |
| --- | --- |
| `refl(x)`、`symm(p)`、`trans(p, q)` | 自反、反向、接合。`trans` 要求展开后的中项逐字一致。 |
| `given(a, b)`、`auto(a, b)` | 前者直接读取同方向原条件，后者请求一次自动推导。 |
| `mapSource(p)`、`mapTarget(p)`、`mapIdentity(p)` | 对同余两端施同一个一元运算。 |
| `mapCompose(p, q, axis=2)` | 对两条同余逐端复合。两边都要单独检查接合面。 |
| `sourceGlobular(x)`、`targetGlobular(x)` | 应用球状律。 |
| `sourceIdentity(x)`、`targetIdentity(x)` | 读取恒等提升的两个面。 |
| `sourceCompose(y, x, axis=2)`、`targetCompose(y, x, axis=2)` | 按主层或浅层规则展开复合的面。 |

省略 `by` 时，内核要求自动搜索交出推导。写出 `by` 时，指定证明要逐步成立。形成项、代入前提和显式 `auto` 仍各自生成检查任务。

## 结构比较的消去

一份消去稿以 `eliminate` 开始，依次写名字、呈示条件、比较指标、主推导和结论。`eliminate graded to 0` 要求在分层的基本演算中核对结论。`eliminate bottomless to 0` 采用无底演算，名字和形式参数都省去层号。省略 `to` 及其后的非负整数时，目标级号为零。

名字和基本运算符号的级号为零。表达式的级号取其中各符号级号的最大值。比较符号的级号等于两个端点表达式的最高级号加一。结论中每个符号的级号都须小于或等于目标级号。分层时，比较符号的两个端点须在同一正层，比较项比端点高一层。

每个指标的形式参数写在 `comparison` 的圆括号里。`require` 的每端限于一个参数或对它沿同一方向取若干次面。`endpoints` 写出两个端点。对第一级指标，检查器在基本演算中核对两端形成且平行。更高的指标须在 `strict` 后写出 `admit` 推导，由 `return` 依次列明两个端点的形成、两源同余和两靶同余的依据。严格投影保持各基本运算，把比较项投影为其源端投影的一次恒等提升。`strict` 核验两个端点的严格投影同余。

**例　用比较推导复合的形成**

```shir
eliminate graded to 0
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
```

`assume` 给出呈示中的同余。`require` 只在指标 `Across` 的边界呈示中给出条件。`endpoints` 指定源端和靶端。两端须已形成且平行，`strict basic` 另要求两端的严格投影在基本演算中同余。`apply` 的两个列表依次引用所有实参的形成和代入后各条件的同余，最后两个引用给出代入后两个端点的形成。

`base` 核对基本演算中的同余。`edgeS` 给出比较项的源与 `s(b)` 的同余。`rev` 反转这条同余，`step` 把它与 `equal` 接合。`restored` 由 `rev` 和 `step` 得到 `s(b) == t(a)`，所以 `compose(b, a)` 形成。两个输入都在第 2 层，接合条件在第 1 层，复合在第 2 层。原推导使用了比较符号，结论的目标级号为 0。

**例　保留第一级的比较符号**

选择「分层消去与保留的比较符号」。`D` 的两端都是 `x`，故 `D` 的级号为 1。`Bridge` 的端点为 `D(x)` 和 `identity(x)`，故 `Bridge` 的级号为 2。`admit` 中每次调用的比较符号均须已经声明且级号严格较低。`return` 的四个引用依次给出两端形成、两源同余和两靶同余。

`a` 在第 1 层，`D(a)` 在第 2 层，`Bridge(a)` 在第 3 层。首行的 `to 1` 允许结论 `D(a) == D(a)` 含有 `D`。改为 `to 0`，结论中 `D` 的级号就超过目标级号。

**例　无底演算的严格投影**

选择「无底演算中的消去与严格投影」。`strict` 中的 `leftUnit(x)` 用于核对两个端点的严格投影。主推导通过比较项的两个面和球状律得到 `s(compose(identity(t(a)), a)) == s(a)`。结论比较的是两个源。

`show formed(u)` 和 `show u == v` 要求主推导末行给出所写判断。只核对呈示和指标表时省去主推导，末行写 `show ok`。检查或回放通过后，在「判断」中查看「输入证据」，点行号可定位名字、条件、指标和推导行。「依据」列出呈示条件、结论及对应条目。「另存为代码稿」生成独立的规范格式稿。导出的 JSON 证书与生成时的源码逐字对应。

## 比较筒和完整的循环见证

```shir
let u, v = cells()
assume source(u, 2) == source(v, 2)
assume target(u, 2) == target(v, 2)
let r = arrow(source(u), source(v))
let q = arrow(target(u), target(v))
let h = arrow(compose(q, u), compose(v, r))
cylinder(u, v, [h, r, q], axis=2)
```

第 `k` 阶比较筒要填 `2*k-1` 个位置。先给顶胞，再逐层给源面、靶面。检查从最深层往回走，同一个协调位置在两面共享。换掉 `r`、`q` 的顺序即可测试方向。

```shir
let o = cell()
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
}
```

第一张表展开后先沿第二轴，再一直沿第一轴。第二张表一直沿第二轴。两种见证可以有同一个主胞，轴列仍有区别。`standard` 要求共用候选、左右两侧齐全并按标准轴列递进。`tree` 还可用 `side` 指定单侧、不同候选或不同轴。工作台的「异轴逆树」给出了实例。

有限状态表中所有状态必须从根可达。每条回边也逐位置核对。通过后，沿任意有限地址都有确定的后继。这一方法检查给定的正则见证，不能据一棵有限截断树断言完整的逆已经存在，也不能从某一张表失败推出不存在其它见证。

## 用两种相加和代入做试验

在工具栏选「加乘」。先选「两个加号」，看两棵树下面的两项结论。`sum2(x,x)` 与 `sum(x,x)` 在原表中仍然不同余。给了 SM5.6 所列的局部比较后，可以用折线从一端走到另一端。折线中逆读一次，只是沿同一支比较从靶走向源。

选「作用与代入」，或写这两行再按 `Ctrl + Enter`。

```text
left = sub(r(x), sum2(u(x), sum(O, u(x))))
right = sum(x, x)
```

| 输入 | 读法 |
| --- | --- |
| `x`、`O` | 活动叶与固定零叶，`O` 是大写字母 |
| `sum(P,Q)`、`sum2(P,Q)` | 分别沿第一、第二轴接合，书写在右的项先行 |
| `sub(P,Q)` | 把 P 中原有的每一处 x 同时换成 Q |
| `r(P)`、`t(P)`、`u(P)` | 按第三轴作固定作用。它们保持所给的边界。直接对 P 取源、取靶或提升则会改变边界 |

上例有十步。选第七步，点「复制为新稿」。新稿里 `eta7` 由 `arrow` 声明，`carry1` 由 `compose` 沿外树搬运。将 `axis=4` 改成 `axis=3` 后重新检查，接合会失败。还原后可回放整份新稿。原来编辑的文件保留在稿件列表中。

再选「交换次序」。`sub(r(x),u(x))` 留下一个空字，`sub(u(x),r(x))` 留下一个 `ur`。两个字各有一格，所记的作用不同。依据 SM5.13 的分类，在这一批比较下没有折线。`O` 的空表和 `x` 的一格空字也不同。

「导出」分别保存两式问题、折线证书。问题 JSON 可粘回加乘面板。折线证书记规则、位置和方向，可用书稿 SM5 所附的 `TreeProof.mjs` 及 `tree-proof.mjs` 核验。保存到同一目录后运行

```powershell
node TreeProof.mjs SM5.problem.json --verify SM5.certificate.json
```

工作台用 [tree-proof.mjs](../src/shiros/apps/web/shirlean/tree-proof.mjs) 生成并逐步匹配折线。每个局部箭头单列为假设。原表及每一步分别产生一份 ShirLean 源码，须经过检查与证书回放。分离的必要性、整理法总能找到一条路的证明在书中，面板只处理给定的有限输入。书中的全轴正记录另有合拆规则，不能在这里把补项当成零。

稿件列表还收录「从一支比较读出二和四」「原来的接法能否找回」「同一个串上的两条比较路」「七项与三种轴」「三步重复的要求」「从三层提取一层」等例子。它们都是独立可改、可回放的 `.shir` 稿。

## 从一张有限表恢复加乘

在「加乘」里选「看合支表」。矩阵的行列从 0 开始，格中记两个输入由同一个根接合后得到的值。先用「五个记号」，取原点 0 和两次 3。工作台得到四项。

| 操作 | 值 | 怎么复算 |
| --- | --- | --- |
| 原合支 | 3 | 第 3 行第 3 列 |
| 加法 | 1 | 在第 0 列找值 3，找到第 1 行 |
| 内根乘法 | 4 | 两棵树各有两个内根，深度各为 0 和 1。四对内根分别贡献 1、2、2、4，按恢复的加法相加 |
| 整树代入 | 3 | 将左边那棵树的每片叶同时换成右树，回原表逐层查值 |

给定一个可交换、可消去且满足矩形等式的有限合支表 `C`，选原点 `o`。定义 `a+b` 为方程 `C(z,o) = C(a,b)` 的解，`h=C(o,o)`，`V(a)=C(a,o)−h`。零元是 `o`，乘法单位是 `h`。核实恢复的群和两种乘法的完整论证见书稿 SM21.10–16。将原点改成 3，按 `Ctrl + Enter`。以 3 为叶只能再生成 3，乘法和整树代入的表因而只剩一格。加法仍可用于全表。点任一结果格，可换两项重算。

点击「复制为新稿」，记号分别用公共两面上的一胞表示。每一格原合支都是写明的条件。程序给出加法所满足的方程，沿树核对内根配对的每一层，再逐步查整树代入的结果。任一输入不在原点生成的部分里时，原稿只核对加法。已编辑的稿件不受影响。点击「看两棵树」可以回到原先的两式。

表的检查与复算在 [OneTable.mjs](../src/shiros/apps/web/shirlean/OneTable.mjs) 中。数值表最多 64 行，逐格原稿最多 8 行。ShirLean 核查的是具体呈示中的取值判断。消去律与矩形律的有限枚举、对任意表都成立的证明各自独立。可将「题目 JSON」和「运算报告」放在同一目录，按真实文件名运行下列命令。

```powershell
node src/shiros/apps/web/shirlean/OneTable.mjs table.json --verify report.json
```

## 在同一对树上更换规则

选「加乘 → 看多轴树」。这里的输入是试算用的简写。「原稿 .shir」会输出逐行展开、可再编辑的 ShirLean 代码。每份试算用同一个原始名字 `z`。例如

```text
let E = e(2)
let D = c(1, E, E)
P = c(2, E, c(1, E, D))
Q = c(2, D, D)
R = D
```

`e(2)` 是 `identity(identity(z))`，`lift(P)` 再提升一次，`c(k,A,B)` 要在两支的第 k 重面核对接合条件。`copies(k,n,A)` 把 n 份 A 沿第 k 轴向右加括号。`row(4,2,1)` 用逐层的叶数造右梳。输入也可以是含 `left`、`right` 和可选 `multiplier` 的 JSON。树的三种写法为 `"z"`、`["I",T]` 和 `[k,T,U]`。名字从前文取，每棵树按实际展开的位置计数。

上例中 P 有一片叶只经过第二轴，Q 没有。选择「逐层读数」可查原层和各重面的计数。选择「两种乘法」比较整树代入和同高换叶。「找回轴号」按 SM30.21 的定理给出加乘方程的解。

进入「改写证明」，每次选定一组条件。

| 选择 | 原稿核对的事项 |
| --- | --- |
| 原项 | 逐字形成与各重面，两序代入。两支已是同高平树时还包括同高乘法。 |
| M | 逐轴换支与结合、提升越过接合、两端都能形成的方格。 |
| N | M 的条件外，可在三个相应面相同的地方移根。 |
| M · 先同乘 R | 先按 SM27.4 展开同高换叶的两项，在 M 中改写，不用移根。 |

上述例子在 N 里一次就可移到同一棵树。两边同乘 R 之后，在 M 中也能会合。按「上一步」「下一步」可查局部位置、改写前后和依据所在的原稿行。一条条件可以多次使用。逐字相同的两支交换时，叶位仍互换。选择「复制为新稿」保留当前编辑稿。

[AxisTable.mjs](../src/shiros/apps/web/shirlean/AxisTable.mjs) 实现各层的判据。[axis-laws.mjs](../src/shiros/apps/web/shirlean/axis-laws.mjs) 按配列与梳形构造路线。[axis-rules.mjs](../src/shiros/apps/web/shirlean/axis-rules.mjs) 不调用路线构造器，按给出的路径重算每一步，检查局部实例、先前可用的面和终形。再由 [axis-worker.mjs](../src/shiros/apps/web/shirlean/axis-worker.mjs) 对展开的 `.shir` 检查并回放。原稿中的 `assume` 是有限个附加条件。内核不会把整张 M 或 N 的判等定理当作公理。`separate` 针对这份有限呈示，关于所有规则的分离另由 SM27.11、SM28.6 证明。

「保存读数」和「改写记录」的文件可用本页「读入记录」对照当前输入复算。「内核证书」和 `.shir` 用工作台的文件功能或下文命令行回放。每棵输入上限为 12 层、64 叶、255 节点。两条路线合计至多 2048 步。展开乘积和内核还各有上限，超限时仍可看已有的计数。

## 同一对树能不能给比较筒

仍在「看多轴树」，选择「比较筒」。令两端同高为 d，ρ 为连续取面到两份原树第一次逐字相同的次数。先查原树能否形成。只在取类后形成的表达式须先选定已经接好的原项。

- 原表中不用加条件便能给普通筒，恰在 ρ < n ≤ d + 1。只要求普通筒时，已经给出的树本身就可用来修正两端。判据见 SM43.6。
- 「只添名」先在旧表中证明两端平行，再添一支箭。n < ρ 时无解。n = ρ > 0 时要 n 个新名，n > d + 1 时要 n − 1 个。见 SM43.8、SM43.34。
- 「M 扩表」和「N 扩表」还查每次添箭的两个端点在 SM43.12 所给的赋值中读数相同。这里要求每个协调位置都带标准逆树。n ≤ d + 1 时还须 n ≥ ρ 及两项在相应表里同类。n = d + 2 时任意同高原项都能比较，从 d + 3 起连普通筒也没有。见 SM43.17、SM43.35。

在「两列四叶」例子上，原表能给普通二阶筒。两端有共同一重面，却只在 N 中同类。选「N 扩表」「前 2 层」，比较筒上的两个面位置共用一支箭，这支箭又可以作自己的反向候选。原稿共用 15 个新名。改选「两端同乘 R」「第 1 阶」，M 扩表也能给出带逆的比较。

[axis-tubes.mjs](../src/shiros/apps/web/shirlean/axis-tubes.mjs) 按指定阶数生成原稿。每次添箭时先写 `prove parallel(A, B)`，再写 `let h = arrow(A, B)`。展开原稿可查源和靶的次序，`cylinder` 按实际修正后的端点核对全部位置。[axis-extension.mjs](../src/shiros/apps/web/shirlean/axis-extension.mjs) 在内核检查与回放以后独立读取声明，核实每个新名的前置平行判断，并在两种限制扩表下核对模型中的值。导出的内核证书保存原稿和各项判断。直接在编辑器回放证书时只复核原稿本身。

每次可取 1 到 12 阶。若写标准逆的前 l 层，长度小于 l 的每个地址都给出反向候选和两支收缩，末层只给主胞。界面可选 l 从零到三。前缀只占有限张声明表。任意有限地址都能相容地继续，由 SM43.15、SM43.35 另证。

## 从原树开始给出比较

「原树接合」对应 SM48。先选「两支同换」。两边第一轴的接缝都要求两支的一重面逐字相同。第一棵的两支分别取面都得到 X，第二棵都得到 Y。若只先换左支，接缝就会要求 X 与 Y 逐字相同，检查不能通过。

```text
X = identity(compose(identity(z), identity(z)))
Y = compose(identity(z, 2), identity(z, 2), axis=2)
P = compose(identity(X), identity(X))
Q = compose(identity(Y), identity(Y))
```

原树比较记录共三行。第一行用提升越过接合，将 X 与 Y 比较。第二行对两端都提升。第三行在两个输入处都引用第二行，验明两棵整树各自成立。每次只许引用更早的行。若有一步需要接缝，必须在这一步开始和结束时都在原表形成。原树比较的检查不把商表的回答当作证明。

把三行分别写成第一、二、二阶筒，逐筒填写需要 5 个名字。两只二阶筒的第一重面都是第一行的比较，合起来只需 3 个。SM48.25 的计数固定了这些行及其阶数。再给最后一行的每个不同位置一层逆，原稿共用 9 个新名。选择「指定重面」可另试从一个实际的平树搬到具有指定重面的平树，搬移中每次只改一处。

- `planPasting(left, right, mode)` 寻路。`verifyPasting(left, right, mode, certificate)` 逐项重算两端、重面、局部规则和引用关系。统一换名或调换两行都要重新核对。
- `pastingSource(left, right, mode, certificate, {compact: true, rungs: 1})` 为这些比较写出具体原稿。在每个 `arrow` 以前单列 `prove parallel`，由 `cylinder` 逐个检查边界。高阶筒已交还的低阶比较不重写。`replayPastingSource` 另查原稿是否与所给的原树记录相符。
- `原树比较记录` 保存有限推导。`内核证书` 供同一份原稿回放。前者检查比较的许可，后者检查给出的项及判断。单独一份内核证书不说明哪个扩表许可添这些箭。把原树记录导回试算页时，仍要在相同的题目上重算。

## 在一条分支上读周期

打开「轴列」。这里另起一题，零层可用独立的 `z` 或 `identity(source(z))`，每升一层就在前项上添一个回路。全层统一取轴和指定一条分支是两件事。

1. 选「五层 · 2,4」，共 7 处头部。两步以后能接上全取第一轴的尾列。再选「三层 · 2,4」，也有 7 处头部，下一层已无法共用一个轴号。这两例用的零层也不同。
2. 选「一三二往复」。有限的行号表可以反复使用，核对所到的层数即可判断能否一直继续。只截前三步时，共有 1、2、20 处头部。选「一二三分支」后，周期在这两种扩表内通不过。SM11 的另一份声明表仍可给出一二三往复的见证。
3. 可只列一条地址。`auditSpectrum` 另按原题检查应列各处是否到齐。即使删掉一整支后内核能回放余下的声明，缺了地址也不能交作全树的回答。

有限截断、统一无限尾列和一条分支上的无限周期分别按 SM43、SM45 判断。有限原稿只核实上面写到的头部。没有把未列的位置当作内核已验。

## 看一串能怎样加括号

在「加乘 → 看多轴树」打开「试括号」。这里先保留有限串，槽号相同就须代同一棵树。每张表上方的判断使用所有允许的填法，下方的图和 ShirLean 原稿只验当前实例。

```text
height = 2
E = e(2)
word = chain(E, 2, E, 1, E, 2, E)
```

这一串有五种保序括号，三种能接。选「查看这份填写的接缝」，对照第 2、3 种的一重面。将四处 `E` 改为 `x0, x1, x2, x3` 以后，五项的输入条件就要重新计算。「每种读法能保证什么」逐项列出哪些输入会同时让别的读法形成。空域单独列出，不作通用读法。

```text
height = 2
W = c(2, c(2,x0,x3), c(1,x1,x2))
A = put(W,0)
B = put(W,3)
```

把四位的 `W` 嵌回第 0 位和第 3 位，七个位置按原编号展开。这两份写法处处同时形成。把 `3` 改为 `1`，可以分别选 A、B 查看另一边失败的具体接缝。`put` 只用由 `c` 和连续编号位置写的同高模板，允许重名。

```text
mode = raw
height = 1
x2 = input(2)
need(c(1,x0,x1))
same(face(1,x2), x0)
A = lift(c(1,x0,x1))
B = c(2,lift(x0),lift(x1))
```

默认 `mode = flat` 只填平树，`mode = raw` 也可在整项外提升。默认各位置高二。`input` 在初用这个位置前另定其高度。`need` 要求能形成，`same` 要求两边实际形成且原树相同。`face(j,P)` 在 P 形成后取 j 次面。名字定义本身只是缩写。别把本页的输入直接当作内核原稿，点「原稿 .shir」可取得实例的逐行证明。

消去从上往下，把每个接缝的等号送到规定的层。填值从下往上。可选格数等于还能严格缩小非空域的最多次数。「最短解」使每个位置的叶数同时最少。「分离解」用一份输入同时区分所有未被当前条件强制的读法，并分开那些能分别取得不同结果的已强制读法。若选「只用已知条件」并得一份使所有括号都失败的填写，换括号也无法挽救这组输入。

`axis-domains.mjs` 导出 `readDomains(source)`、`domainWitness(source,key,separate)`、`domainRecord` 与 `verifyDomains`。key 取 `'base'`、自零起的读法编号、`'both'` 或 `'equal'`。后两种用于 A、B 两份读法。`separate` 默认真。保存的记录重新消去并实填，原稿证书由内核独立回放。单个输入不超过 8192 字符、32 个位置和 12 层，穷举括号用 2 至 7 项。语法错误、超限、给定条件不相容和特定填写失配分别显示。一般证明见 SM72，原根同轴旋转与同步改括号另见 SM74。

在「试括号」选「两处同转 → 怎样改括号」。相同的六份输入共有 42 种括号，18 种合法。第 20 种和第 23 种中间用第一轴接，左右一重面必须逐字相同。试把左边三项改成右结合，右边不改，就会破坏这道接缝。两处一起转便能保持形成。第几种始终按全部括号编号，程序接口从零起算。

`domain-audit.mjs` 的 `auditDomains(record)` 只与主程序共用读题步骤。它另行合并各位置指针，核对蕴涵、可选格数与实际填法，树太大没有展开时另报 `limit`。`axis-brackets.mjs` 的 `bracketGraph(source,witness)` 和 `bracketRoute(graph,witness,from,to)` 先使一步同时转动的最多处数最小，再使全路转动总处数最小。`bracketSource(record,rungs)` 在能接通的例中另生成比较筒。用「存同转记录」可保存题目、两端编号与求得的步骤。重新载入会从题目重算，文件里的路线不能自行充当证明。

## 整圈的加乘与换序

在「加乘」中选「看整圈」。下标从零起。两个起点时，`F = [1, 0]` 表示从第一个起点多绕一周再走一步，从第二个起点只走一步。`F * G` 把 F 中每个字母换成 G 在同一个起点的整段。界面先实际写字、查每条缝，再独立核对周数公式。

- **逐叶代入**　输入两份填写和要相接的各份。默认例子给出 `F * G = [2, 1]`、`G * F = [1, 2]`。展开下方四种认同条件，可以分辨只要求一个运算律与另外允许消去的差别。周长可选 2 到 8，每格至多多走 9 周。保存的逐字记录可交给 [replayCycleArithmetic](../src/shiros/apps/web/shirlean/cycle-arithmetic.mjs) 复算。
- **读出自然数**　常列上的乘法由相接方程唯一确定。若换用每个名字在整份填写中的出现次数，则逐叶代入直接成为乘法。试零与三，可以看到同一份单步填写的两个读数。
- **行读与列读**　先试两种次序能否形成，再查是否能用括号与同轴方格换到目标。三行三列、周长二的全异例无法换序。让格 2 与格 6 同名即可逐步走通。可逐格选同一出发点的名字，行、列及周长上限为 12。
- **两条路**　填原路的端点、名字和目标位置排列，允许回路长短不同。每次交换两个相邻回路，须在同一接点切开三次并保留首箭和末箭。此处至多 256 支。程序对同名内箭调整配对，再实际重放得到的顺序。矩形也能送到此处作第二次检验，得到的步数可以不同。
- **逐层写筒**　给一条有限路，生成两种括号间的比较。也可在能换序的例子里选「生成方格原稿」。结合箭、方格箭及需要另添的续筒顶箭均按两面记条件。点击「检查并重放」核验当前原稿，可另存或复制为独立文稿。若按步骤分为数份，每份单独声明，逐份核验只给出各段的比较。

- **找出和**　逐行写端点。每份输入都用新名，取名规则和把各份接起的次序分别给出。先看双瓣五元和，点开第零行、从第 2 份开始的展开，比较两种加括号的方式。可进入「两条路」回放换序，或为已找到的路径生成 `.shir` 稿。试一次「有向四边形」，看看两端已接好时哪一个接续仍不允许交换。程序列出最多六支箭、二至七元的所有取名置换，另列同一置换下方格类与具体写法的数量。
- **圈与矩阵**　先固定端点，容许代入所有同端的非空路径。比较「两条二步圈」和「改作一条轨道」。交换两次代入的次序，前者保留两个不同的乘积，后者一旦要求左分配和一处加法可消，便只剩一个类。选「从正表取零」可以看见两份非负矩阵如何由处处为正的填写表示。各格输入从 0 至 9。选「生成代入原稿」会为每个输入行给出 `def`，再以原箭和另一份填写分别调用。ShirLean 逐项核查这些定义、调用、两端及选出的一对原项分离。保存的实际行程、两次分配试验和乘积可以独立重放。

下面的命令可在项目根目录核对导出的 `CircleRecord.json`，把末尾参数换成保存路径。

```powershell
node --input-type=module -e "import fs from 'node:fs'; import {replayCircles} from './src/shiros/apps/web/shirlean/circle-matrices.mjs'; console.log(replayCircles(JSON.parse(fs.readFileSync(process.argv[1],'utf8'))))" CircleRecord.json
```

相接、代入、配对、同余和最小性判据的证明见 SM53–64。工具只核对指定输入。ShirLean 的 `check` 与 `replay` 针对给出的原稿及其实际条件运行。读数相同不自动增加任何一支比较箭。

## 核对依据

检查通过后，右侧「依据」按定义、定理、逆树和当前呈示分别列出条件、调用和书稿条目。试打开第一份示例。`equalFaces(x)` 没有局部条件，`arrow(A, B)` 产生的两条边界只出现在应用它的呈示里。检查器会在回放时重新生成这张清单。

清单包含各块里声明的全部条件和经过的中间步骤，可能多于证明结论所需的最小集合。当前呈示里的条件按行生效。每张逆树沿用其声明位置的条件。`ArrowCells` 中实际调用到的定理另列，库的其它定理仍会经过检查。

## 在分离表上继续计算

选中「从第二轴复合读回原胞」，点击 `separate(a, b)` 的判断，再展开「继续扩张」。同一张表上，检查器给两个值各自做提升和复合。若请求的运算已有指定值，就沿用它。否则先核对接合，再按低一轴的结果补出两面，为新胞分配新编号。每次试算都重新核对扩张后的整张表，原证书保持不变。

第二轴有一条可独立核对的理由。对 `tower(x)` 取两重源，先由主层规则得到提升两次的重源，再由两次恒等提升的源规则读回 `x`。下面的证明适用于任意输入。

```shir
import ArrowCells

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
separate(tower(a), tower(b))
```

同一个程序的前两条定理在各自的参数下成立。最后两次分离只针对当时的呈示。不同分离表各有独立的编号，只有在同一张表的扩张中才沿用原来的编号。

## 打开书例和专项核验

工具栏上的「书例」打开可检索目录。输入 `SM97` 查整章，输入 `SM97.8` 查单条，输入 `SM106 family` 查同时匹配条号和指令的条目。还可按专题或类型筛选。选中条目后，标题下方说明哪些前提已给定、哪些结论由程序核对。点「在新稿中打开」会另建一份可编辑的本机稿。先前的稿件仍在左上方列表中。

书稿附件里的 `ShirBook.html` 可以直接在浏览器打开。它内含当前分发的书例和检查器，地址末尾的 `#SeparateAxes` 可直接定位一份稿。复制到编辑区后，`Ctrl + Enter` 重新检查，点击「回放」逐条核对证书。把 `let beta = y` 中的 `y` 改成 `x`，重新检查会在下一行 `prove beta == y` 停下。恢复原文后，用「文件 → 用文件核对当前稿」选取同名的 `.shir.json` 文件即可对照书稿保存的证书。

| 书例或页面 | 可以检验的内容 |
| --- | --- |
| `CoreFaces` 与 `CorePartial` | 同一组接缝下的高轴取面、提升与复合的先后次序、偏表达式在定义域内的等值。 |
| `TwoWitnesses` | 从两支第二轴收缩的等式推导三支第一轴等式。给定呈示内没有两支竖向反箭，仍能填写循环逆树。 |
| `SeparateAxes` 与 `markedPair` | 保留同一组根资料，比较逐位置选轴、共用轴列和重选筒面。第二份稿中第一靶面换成第二轴平方。 |
| `CoreAbsorb` | 用局部乘法表计算交换两边，并检查三值流的两个二阶筒。无限统一轴列的刻画见 SM107。 |
| 「周期轴列」 | 改动周期前缀或循环段，读出跨接缝的位置限制。子页分别计算极小换轴组、周期代价和两支见证的分叉。 |
| 「两条路」「置换反例」「逆树」 | 核验给定边表的路径、置换取值和有限层的逆见证。生成的箭胞源码可在编辑区另开。 |
| 「六状态」「低位续读」 | 计算指定输出下的状态合并，或复算给定低位数据的延长数及稳定层数。 |

## 原表中的见证和新增的见证

```shir
let o = cell()
let a = arrow(o,o)
let b = arrow(o,o)
let c = arrow(o,o)
noArrow(a,c)
let f = bridge(a,b)
let g = bridge(b,c)
let h = findArrow(a,c)
prove boundary(h,a,c)
noArrow(c,a)
findArrow(c,a)
```

`bridge` 要求两个端点已平行，并向呈示中添一支有给定边界的新箭。`findArrow` 和 `noArrow` 只在当前呈示里判断。独写 `findArrow(c,a)` 时，构造出旧项和证明不存在旧项都是完整的回答。写 `let h = findArrow(a,c)` 则要求构造成功，`h` 指代这次证明给出的那一项。两个端点不一定唯一决定见证，换一份合法证明可能选中另一支项。需要判定某一支指定的项时，直接写项并核对其边界或同余。`noArrow(c,a)` 则要求给出否定证据，后续扩张可能使原先的否定判断不再成立。

## 轴距通式、分类与联立填写

```shir
family faces(x,y) along(d,j) {
    assume source(y,j+d) == target(x,j+d)
    let p = compose(y,x,axis=j+d)
    prove source(p,j) == compose(source(y,j),source(x,j),axis=d)
    show target(p,j) == compose(target(y,j),target(x,j),axis=d)
}
```

`d,j` 是任意正整数。`along` 按层号从低到高记录间隔。这里先取 `j` 重面，剩余轴号为 `d`。标尺决定同一名字的每个出现位置能否同时排在相应层次上。把间隔顺序调换会改变这个约束。`show` 给出可调用的结论。具体调用 `apply` 时还要满足该通式的每条假设。

```shir
family compare(x) varying(k,r,d) {
    let a = identity(x,k)
    classify(source(compose(a,a,axis=r),d),source(a,d))
}
```

`varying` 在可用的层次序中逐类核验。末行 `classify` 区分两项同余、两项可分离和复合缺缝。它给出分类。要得到可用 `apply` 调用的结论，改用 `show`，并让所列结论在各类中都成立。

```shir
let x = cell()
assume source(x,3) == x
scan(k,r) {
    classify(source(x,k),source(x,r))
}
scan(k) {
    classifyArrow(source(x,k),target(x,k+1))
}
```

`scan` 先固定已有的有限呈示，再让查询中的参数取遍正整数。`classifyArrow` 检验从第一项至第二项是否已有见证。与 `varying` 的区别在于这里允许原条件中出现固定周期。各分支的可达范围、判定和见证一起接受回放。

```shir
let x = cell()
assume source(x) == target(x)
assume compose(x,x) == x
solve(z) {
    require z == compose(z,z)
}
```

`solve` 中同名未知项的各次出现必须由同一项填写。`require` 可检验等式和 `formed`。列举以有正轴复合或正次数提升的分解圈为依据，并沿已验证的依赖向外传递。经过取面时，给定面一般无法恢复原项。检查器若不能保证列全，会报告所缺的条件。只有列全且没有一份通过，才得到零解。

## 谱表和完整见证

每份原稿可以在普通呈示或已给出的树后加一项逆谱判断。附加部分中的每条声明、每侧的开头、每个位置和每个结束括号各占一行。末行给出待核验的判断。打开书例副本后，核验结果中的位置可以点选。工作台把所选位置接到原文末行的地址上，再核验修改后的全文。导出证书前可以退一层或回到根。

### 查找一张见证图

```shir
let e = cell()
assume identity(e) == e
assume compose(e, e, axis=3) == e
spectrum Fork {
    head = same(L(1, [left]), R(1, [right]))
    left = separate(L(2, [left, left, left]))
    right = separate(R(3, [right, right, right, right, right]))
}
searchTree(e, Fork)
```

第一行谱状态是根。`same` 要求左右两侧共用候选。`separate` 允许每侧自行选择，也可以只列一侧。第 `k` 轴的每一侧要列 `2k−1` 个后继，位置从零计。顶位置为 0，深度 `j` 的源、靶位置分别为 `2j−1` 和 `2j`。这个例子中，一侧的顶位进入第二轴，另一侧进入第三轴。以后两支都不必回到第一轴。若要求在所有位置都取双侧逆，还要在后两行中补写各自的另一侧。

`searchTree` 对给出的有限呈示和谱表求证。正证书列出闭合见证图及其推导。书例 `CoDeleted` 列出的删除证书说明呈示不足以强制所求逆谱。根处第一层仍然有见证。反例从有限部分模型扩张为完整模型的依据见书稿 1.1.267 和 SM112。

### 用规则生成无穷多层

```shir
let a = cell()
spectrum Standard {
    q = same(L(1, [q]), R(1, [q]))
}
law U(p) = compose(identity(p), identity(p)) == identity(p)
corule tower(x) at q {
    use U(x)
    main identity(x)
    L identity(x) {
        identity(identity(x)) => tower(identity(x))
    }
    R identity(x) {
        identity(identity(x)) => tower(identity(x))
    }
}
coinduct(identity(a), Standard, tower(a)) at [step(0, 0), step(1, 0)]
```

`U` 是对每个 `p` 另加的条件，`use U(x)` 使用它在 `x` 处的实例。给出根处的一条平方等式不能代替这个条件。左侧和右侧的协调胞都取二次提升。把 `identity(x)` 代入下一条规则的 `main`，恰好得到该协调胞。每次核验先检查本行的主胞、候选、两端和所有协调位置。递归调用只给出后继规则及代入，不能为当前步骤提供等式。书例 `CoMutual` 还给出两条互相调用的规则和每次代入时要重新核对的 `require` 条件。

`step(i, j)` 先按实际头部中各侧的次序选第 `i` 侧，再取该侧的位置 `j`。两个下标都从零计，只有右侧时它的下标也是 0。省略 `at` 时核验规则，`at []` 另取根的头部。

根地址上的主胞是 `coinduct` 所给的根项。每走一步，先用父节点的实参代入所选位置的项，把所得的项作为子节点的主胞。后继规则的实参仍按该位置的调用式代入。即使规则的 `main` 代入后与这个主胞同余，也不以它替换读回的项。读数的逐字相同指解析后的项逐字相同，分隔符旁的空格不属于项。

### 读取已经给出的树

`readTree(T) at [step(1, 0)]` 读取输入树 `T` 的指定子树。`readPrefixes(T, [[], [step(1, 0)]])` 同时读取多个地址，各地址共用前缀上的整份头部。书例 `CoActual` 中两处的主胞相同，所用的候选不同。

`extract123(T, target)` 从逐层使用第一、第二、第三轴的循环谱中，依照实际见证提取根的一重靶的标准逆。取一重源可改用 `source`。`transformTree(T, source, 1)` 允许逐段的取面和移步，`decideReading` 可对指定入口给出没有相应读法的证书。书例 `CoNoReading` 同时给出了该入口的标准逆，说明要分清读法和逆本身。输出的标准图可以另取副本核验。

### 按地址读取无界轴号

```shir
let a = cell()
assume compose(identity(a), identity(a)) == identity(a)
liftSquare(a) at [L(0), R(0), L(3)]
```

这里只用一次提升的平方条件。根主胞是 `identity(a)`，在第 `k` 轴的深度 `j` 处，下一轴取 `k+1−j`。所列三步先取两次顶位置，随后取第三轴的二重源位置，到达第二轴。后继按 `L` 和 `R` 指明方向。头部中的项号可在项表中展开。

- `axisHead(m, r, k)` 使用 `identity(e) == e` 和若干正轴自复合等式。`m` 为最高的已给轴号，没有自复合等式时取零。`r` 为主胞取面回到 `e` 的已知界，`k` 为所求轴号。书例 `CoHead24` 逐项核对 47 个位置。
- `forceAxes(m, Clock)` 用初值为零的时钟。`clock = linear(a, b)` 把 `n` 更新为 `an+b`。侧表中的 `linear(c, d)` 给出轴号 `cn+d`，`bound(u, v, …)` 给出返回界上限 `un+v`。动态轴按顶位、中间源、中间靶、最深源、最深靶列五个后继。书例 `CoGrow` 和 `CoDouble` 分别按加一和倍增展开。`CoFall` 给出一条有限障碍地址，`CoClose` 改变平方条件后可以继续展开。
- `chooseHeights([1, 2], 2, 2, Rows)` 给出平方所在的提升层、根层号和已知下界。每侧按基准层选轴，实际轴号为当前层号减基准层再加一。六项后继把第一轴的顶位单列在上述五项之前。同一状态可以有多行。此模式要求呈示前缀与规范展开逐字相同，包括空格和换行。可从书例 `CoMarkedTarget` 和 `CoMarkedSource` 取副本，比较最后两个位置的作用。

### 查看结论和依据

`check` 生成证书，`replay` 只读原文和所给证书。二者都在核验通过后重建判断及其结论。对于这些逆谱指令，`--json` 的 `ok` 表示这份核验是否成功。`claim` 指明判断的对象，`status` 指明结论。

核验和回放 `coinduct` 时，呈示条件与 `law` 所列的全称条件分别计数。结论明列每类非零的条数。末项依据中的 `conditions` 列出呈示条件，`localLaws` 记录全称条件的条数。

|状态|含义|
|---|---|
|`proved`|所列条件下已证明相应判断|
|`refuted`|给出反例或排除记录，证伪了报告中指明的判断|
|`insufficient`|当前呈示不足以强制要求，或表内没有对全部赋值通用的选择|
|`unsupported`|当前规则无法表达这项要求|
|`limit`|某项工作量或展开量超限|
|`unknown`|尚未完成判定|
|`invalid`|输入或证据有误|

前三种结论都要有核验通过的证书。不能用退出码 0 区分这三种结论。规则无法表达、超限、尚未完成判定和输入错误都没有数学上的否定效力。命令行可从工作台书例按编号导出同一份原文。

```powershell
node scripts/shirlean.mjs example CoLift --out lift.shir
node scripts/shirlean.mjs check lift.shir --out lift.json
node scripts/shirlean.mjs replay lift.json --source lift.shir --json
```

## 左右收缩的共用候选

在无底基本呈示中取主胞 `x`，记它的源为 `A`、靶为 `B`。给定从 `B` 到 `A` 的两支胞 `y`、`z`。第一轴复合 `compose(y, x)` 简记为 `yx`，先取 `x`，再取 `y`。左收缩从 `yx` 到 `identity(A)`，右收缩从 `xz` 到 `identity(B)`。对两支收缩分别给出见证的有限部分，程序按“左右收缩的共用候选”构造根候选为 `y(xz)` 的截断，保留复合的括号。

**例**　在「文件」中选「新建左右收缩的共用候选」。

```shir
commonCandidate common(x, y, z, Left, Right) cut 1

let A, B = cells()
let x = arrow(A, B)
let y = arrow(B, A)
let z = arrow(B, A)
let l = bridge(compose(y, x), identity(A))
let r = bridge(compose(x, z), identity(B))

tree Left {
    a = leaf(l)
}

tree Right {
    b = leaf(r)
}
```

这里 `l` 和 `r` 分别是给定的左、右收缩。两棵树都只给出主胞。输出有三个地址，根处的主胞为 `x`，候选为 `compose(y, compose(x, z))`。地址 `L` 和 `R` 处的主胞分别是关于这个候选的新左收缩和新右收缩。

**给定见证。** 首行指定操作、三个项名、两棵树的标题和查询。其后先写有序基本呈示，再按标题次序写两棵树。树中首个状态为根。每个状态都要从根可达。后继可以引用本树已写或待写的状态。在无底演算中可以引用自身。每条闭合边的边界都要核验。

|状态|所给资料|
|---|---|
|`a = leaf(l)`|主胞 `l`。|
|`b = reverse(r, v)`|主胞 `r` 和具有反向边界的 `v`，未给左右收缩。|
|`p = node(A, same=A, left=[p], right=[p])`|主胞和候选都是 `A`，左右后继都为 `p`。这组输入要求相应的反向边界和收缩边界在基本呈示中成立。|

树标题可带实参。`tree Left(v=A) {` 表示在这棵树中把参数 `v` 代为 `A`。各参数用新名字，实参在原呈示中形成，所有代入同时进行。树的参数只在本树内有效。

**截断和地址。** `root` 表示空地址。从根起，按从左到右的字母依次取左后继 `L` 或右后继 `R`。头部由该处的主胞、候选、左右后继的主胞组成。深度为零的截断含有根主胞。

|首行末尾|输出|
|---|---|
|`cut d`|列出从深度零到深度 `d` 的全部地址。末层只列主胞，较浅的各层都列头部。|
|`heads [root, L, L]`|按所列顺序给出三个头部，保留重复的地址。所需深度为最长地址长度加一。|
|`mains [L, R]`|只给所列地址的主胞。地址须等长，所需深度即地址长度。|

`mains [root]` 和 `cut 0` 都只给根主胞。`heads [root]` 要求完整的根头部。空列表 `[]` 没有指定地址，不能作这两类查询的参数。

**五种操作。** 把下表中的操作放在首行的 `commonCandidate` 与查询之间。记查询所需的输出深度为 `d`。检验所给输入的截断深度后，只在查询的地址列出结果。

|操作|输入和结果|
|---|---|
|`common(x, y, z, Left, Right)`|由左、右收缩取共用候选 `y(xz)`。|
|`keepLeft(x, y, z, Left, Right)`|保留 `y` 和给定左支，重建右支。|
|`keepRight(x, y, z, Left, Right)`|保留 `z` 和给定右支，重建左支。|
|`transport(x, y, u, Base, Change)`|用从 `u` 到 `y` 的比较 `Change`，把 `Base` 的根候选从 `y` 换为 `u`。|
|`compare(x, y, u, Base, Other)`|从根候选分别为 `y`、`u` 的两份见证构造从 `u` 到 `y` 的比较。|

前三种操作在正深度时都需要左、右收缩各有深度为 `d−1` 的截断。深度一时，`keepLeft` 还需要右收缩的反向胞，`keepRight` 还需要左收缩的反向胞。深度零时只取 `x`，仍核验给定的两支收缩。

后两种操作中，`Base` 和 `Other` 的根主胞必须是 `x`，根候选分别是 `y` 和 `u`。这些项在展开别名和代入实参后逐字比较。`transport` 在正深度时要求 `Base` 到深度 `d`、`Change` 到深度 `d−1`。深度零时仍检验 `Base` 的根头部和比较的边界。`compare` 要求两棵树都到深度 `d+1`。深度零时，还需要 `Base` 的右收缩有一支反向胞，所得比较只给主胞。

**核验和限额。** 选择项号可查看该项的构造和直接子项。`κ` 后的编号指向结构比较的指标，括号内按原次序列出实参。回放按原文重新核对声明、输入见证、每个地址、项表和指标的准入记录。构造中使用的基本指标都要核验，即使未在最终的地址读数中出现。输出项表还可含有从原指标递归得到的比较指标。两个项的边界同余时，项表仍保留各自的构造。资料不足时报告 `insufficient`，已给的项未形成或边界不符时报告 `invalid`，超过资源限额时报告 `limit`。这些情形均不产生证书。

每棵树至多 64 个状态。`cut` 至多取深度 8，`heads` 和 `mains` 每次指定 1 至 512 个地址，每个地址至多 128 个字母。基本判断展开后至多 1000 行、65536 个 UTF-16 码元。弱演算的项表至多 120000 项，项深至多 512，比较指标至多 10000 个。工作量和导出文件另受限额约束。

### 分层演算中的有限截断

在首行 `commonCandidate` 之后写 `graded`，即可在分层基本呈示中使用上述五种操作。省略 `graded` 时沿用无底演算。两种模式共用 `cut`、`heads` 和 `mains`。分层模式核验所给的有限截断及所请求的有限地址。

**声明和形成。** `cell(d)`、`cells(d)` 分别引入一个或一组第 `d` 层的名字，层号取 0 至 9007199254740991 的整数。同余的两端须同层。`arrow(A, B)` 要求两端已形成且同层，引入高一层的新名字，并添加源等于 `A`、靶等于 `B` 的条件。`bridge(A, B)` 要求两端已平行。两端为零胞时没有需要比较的面。每次取面降一层，零胞没有面。每次恒等提升升一层。超出安全整数的层号按资源超限处理。

第 `k` 正轴的复合要求两输入在同一层，`k` 不超过该层的层号，并满足相应的接合条件。复合仍在原层。零轴是简写，`compose(y, x, axis=0)` 在 `y` 与 `x` 已形成、同层且同余时取 `x`。

**地址和层号。** 首行指定的主胞及两个反向候选须在同一正层。若主胞在第 `d` 层，`compare` 的输出根主胞在第 `d+1` 层，其余四种操作的输出根主胞在第 `d` 层。地址每增加一个字母，主胞升一层。候选与所在地址的主胞同层，两支收缩都高一层。同层的多个状态可以共用后继。沿后继边层号严格增加，因而分层见证的状态图没有有向圈。无底演算仍可用有限闭图表示见证。

**例**　由两支二胞构造共用候选。

```shir
commonCandidate graded common(x, y, z, Left, Right) cut 1

let A, B = cells(0)
let x = arrow(A, B)
let y = arrow(B, A)
let z = arrow(B, A)
let l = bridge(compose(y, x), identity(A))
let r = bridge(compose(x, z), identity(B))

tree Left {
    a = leaf(l)
}

tree Right {
    b = leaf(r)
}
```

根处的主胞 `x` 和候选 `compose(y, compose(x, z))` 都在第一层。地址 `L` 和 `R` 的主胞在第二层。若只把深度改为二，原两棵树缺少后继，程序报告 `insufficient`。在「文件」中选「新建分层共用候选」，可取得补齐这两棵树的源码。该例的输出截断深度为二，末层的四个主胞在第三层。

**构造限额。** 分层演算中，复合轴号至多 128。包括未在输出项表中出现的依赖在内，整份构造至多引入 1600 个比较指标。单个指标的低级准入推导至多 1600 行。读取指定地址仍须核验全部给定的声明和树中状态。

**读数与回放。** 地址旁列出该处主胞的层号。项表中的层号是每个项的绝对层号。`κ` 的编号指向输出比较指标表，其中的形参层号用于核对实际代入。准入记录按全部构造依赖另行编号，逐项列出引入级号、各实参的层号和比较胞的层号。级号表示引入比较符号所用的推演级次。

`check`、`replay`、`format` 和 `audit` 沿用原命令。回放按原文选择模式，并重新核验各步的层号及比较指标的准入记录。总证书仍用 `shirlean/1`。分层判断的 `proof.format` 是 `shirlean/common-candidate/graded/1`，无底判断沿用 `shirlean/common-candidate/1`。分层输出中的 `dag.dims[i]` 给出第 `i` 项的层号，项号从零起算。

## 完整见证与按地址读取

在 `commonCandidate` 后写 `lazy`，并按首行次序用两份 `witness` 给出完整见证。五种变换的根处条件与前述相同。完整见证给出根的头部和左右后继的构造，可沿任意有限地址逐步取得头部。输出只列本次查询的读数。

在无底演算中，每个见证块可依次列出谱 `spectrum`、规则 `corule` 和根调用 `coinduct`。谱的每个状态都在第一轴上按左、右次序给出两侧，左右共用候选，每侧各有一个后继。规则的局部前提用 `require` 声明。块中不另加 `law`、`use` 或读取地址。程序核验整张规则表，在基本呈示下核验根调用和变换所需的边界。读取后继时按所选位置的调用式代入实参。

**例**　在「文件」中选「新建完整见证的共用候选」。

```shir
commonCandidate lazy common(x, y, z, Left, Right) cut 2

let A = cell()
assume identity(A) == A
assume compose(A, A) == A
let x = arrow(A, A)
let y = arrow(A, A)
let z = arrow(A, A)
assume compose(y, x) == A
assume compose(x, z) == A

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
    coinduct(A, Both, Spin(A, A))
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
    coinduct(A, Both, Spin(A, A))
}
```

在此呈示中，`identity(A)`、`compose(A, A)`、`compose(y, x)` 和 `compose(x, z)` 都与 `A` 同余。两份输入的根主胞均可取 `A`。根调用的两个实参都是 `A`。进入任一后继，两个实参都成为 `identity(A)`。每深入一步，各实参再取一次恒等提升。规则的三个局部前提因同余的相容性而保持。输出根主胞为 `x`，根候选为 `compose(y, compose(x, z))`。`cut 2` 列出根和两个直接后继的头部以及四个末端主胞。

把查询改为 `heads [root, L]` 时，只列根和左后继的头部。改为 `cut 0` 时，只列根主胞。两种查询都要核验两份完整输入。工作台将输入头部与原规则调用分行列出，其中的项号和比较指标仅指输入项表及其指标。输出另行编号。证书回放从原文重新核验两份构造，按地址重算实参、头部和输出，逐项核对两套记录。

### 指定见证和带参变换

在无底演算和分层演算中，`identity(a)` 给出恒等提升的指定见证。设 `x` 从 `A` 到 `B`，`y` 和 `z` 都从 `B` 到 `A`。沿用第一轴复合的简记。三种结构比较给出的指定见证如下。

|指定见证|主胞的源|主胞的靶|
|---|---|---|
|`omegaK(x, y, z)`|`y(xz)`|`(yx)z`|
|`omegaH(x, y, z)`|`identity(A) z`|`z`|
|`omegaJ(x, y, z)`|`y identity(B)`|`y`|

在 `node(x, y, U, V)` 中，`x` 是主胞，`y` 是候选。把 `U`、`V` 分别写成上述四种指定见证之一。它们的主胞须分别具有左、右收缩的边界。分层演算使用 `commonCandidate graded lazy`，逐项核对层号。原有的无底 `corule` 规则没有形参层号，限用于无底演算。

**例**　在「文件」中选「新建分层完整见证」。

```shir
commonCandidate graded lazy common(x, x, x, Left, Right) heads [root, LR]

let A = cell(0)
let x = identity(A)

witness Left = omegaH(x, x, x)
witness Right = omegaJ(x, x, x)
```

这里 `x` 是零胞 `A` 的恒等提升。两份结构比较的主胞都从 `compose(x, x)` 指向 `x`，层号均为二。查询的输出头部分别在根和地址 `LR`，相应的主胞在第一层和第三层。

在两份 `witness` 之前可声明一组 `producer` 规则。每条规则保留所给见证的根主胞和候选，左右分别写一个后继调用。左侧实参从 `left(v)` 构成，右侧从 `right(v)` 构成。把本侧后继主胞的形式源、靶分别记为 0 和 1。`flip` 交换源和靶。`compose(y, x)` 要求 `x` 的靶和 `y` 的源相同，复合的源取 `x` 的源，靶取 `y` 的靶。每侧所得实参须从 0 指向 1。生产规则调用只出现在每侧最外层。因而每取得一个头部，递归调用都位于它的后继处。每条规则都须从两份输入之一可达。

**例**　在「文件」中选「新建带参见证变换」。其中 `F(v)` 的左侧取
`G(compose(compose(left(v), flip(left(v))), left(v)))`。从右向左，三个因子的方向依次为 0 到 1、1 到 0、0 到 1，故传给 `G` 的完整见证仍从 0 指向 1。

`insufficient` 表示缺少所需输入。`invalid` 包括规则不合法、项未形成、根处条件不满足或所给证书核对失败。超出可用计算量或容量时返回 `limit`。同一份输入在不同查询下所需的计算量可以不同。

## 有限呈示的基本代表判据

### 输入

**原始操作**　采用「名字、条件与形成」「按轴复合」「证明、代入和基础库」中的无底基本演算。无底表示名字和项都不带层号。源、靶、恒等提升各取一个项作输入。复合有两个输入，按轴号和接合条件检查能否形成。一个项的源和靶称为它的两个面。两个已形成的项之间写 \(u\equiv v\)，表示用当前条件和基本推演规则可以推出它们同余。在源码中，同余写作 `==`。

**记号**　源、靶和恒等提升分别记为 \(s,t,I\)。相邻的一元运算从右向左施行，\(s^k,t^k\) 分别表示连续取 \(k\) 次源、连续取 \(k\) 次靶。复合写作 \(y\circ_k x\)，其中 \(x\) 先行。源码中 `k` 和 `m` 所占的位置填写十进制整数。

**项的形成**　从名字出发，用表中写法把已经写出的表达式作为输入，有限次构成新表达式。先检查输入，再检查外层运算。已声明的名字是基本项。表中每一行都要求输入已经形成。满足表中条件时，运算的结果是基本项。

| 写法 | 检查和展开 |
|---|---|
| `s(x)`、`t(x)`、`identity(x)` | 分别取源、取靶、作恒等提升。也可写 `source(x)`、`target(x)`、`I(x)`。 |
| 一元运算的第二个参数 `times=m` | 次数为正整数。省略时取一次。零次运算直接写原项。 |
| `compose(y, x, axis=k)`，\(k>0\) | 在加入当前声明前核验 \(s^k y\equiv t^k x\)。省略 `axis` 时取第一轴。 |
| `compose(y, x, axis=0)` | 先核验 \(y\equiv x\)，再把整个表达式换成 \(x\)。 |

**声明**　有限基本呈示由有限个名字和依次添加的基本项同余条件组成。首行 `basicRepresentatives Y` 选定靶呈示。下一行写 `presentation Y {`，块末写 `}`，标题须与首行一致。标题和名字以英文字母或下划线开头，后续字符还可以是数字或英文单引号。`#`、`//` 或 `--` 引出到行末的说明，可用中文。

空块给出空呈示。从空块开始，在结束的右花括号前按顺序填写以下各行。

- `name a, b` 依次引入一个或多个新名字。每个新名字随即可以用作项。
- `let z = u` 先检查 \(u\) 的形成，再用新别名 `z` 指代它。别名和名字都不得与本块中已有的名字或别名重复。即使没有使用别名，也要检查该行。别名不增加名字或同余条件。
- `assume u == v` 先按此前各行分别检查 \(u,v\) 的形成，再把 \(u\equiv v\) 加入条件，供以后的行使用。

这里给出整个靶呈示，块内不写 `root`。检查时按「项的形成」展开别名、次数和零轴简写。

### 判断与操作

**级号**　按「结构比较的消去」中的无底规则，比较符号用形式参数、这些参数须满足的条件和两个端点指定。端点给出比较项的源和靶。名字及基本运算的级号为零。比较符号的级号比两个端点中出现的最高级号大一。第 \(r\) 级演算允许使用至多第 \(r\) 级的符号，\(r\) 为正整数。并演算允许各个有限级的符号。

**代换与基本代表**　给定源呈示 \(T\) 和靶呈示 \(Y\)，在所取演算中给 \(Y\) 的每个名字指定一个在 \(T\) 中形成的项，称为这个名字的像。把这些像同时代入 \(Y\) 的各条条件。若所得两端都形成且同余，这份赋值就是从 \(T\) 到 \(Y\) 的代换。两份代换在每个名字上的像分别同余时，算作同一支箭。若这支箭有一份代换的全部名字像都是基本项，就称它有基本代表。

**判定问题**　对于每个有限基本呈示 \(T\)，从 \(T\) 到所给 \(Y\) 的每支箭是否都有基本代表？工作台把这个问题标作「指数定理的第 2 项」。结论栏分别用「基本代表条件成立」或「已核验一级反例」报告答案，适用范围为各正级和并演算。这个入口只接收 \(Y\)，不计算指数定理的第 1 项。

**操作**　证书是与原文一起保存的有限记录，供回放时逐项核对。从「文件」选择「新建基本代表的一级反例」或打开一份 `.shir` 源码。按 `Ctrl + Enter` 检查。「判断」展示检查结果和证书中的表格。「依据」列出实际声明及结论，其中的书稿条目只供查阅。点击记录号或项号可查看相应行，点击名字或条件的行号可回到源码。用「文件 → 导出证书」保存原文和证书，用「回放」复核当前证书，或用「文件 → 用文件核对当前稿」核对已保存的证书。

### 有限图与合并依据

**有限项表**　展开后的每个名字、各条同余两端和其中逐层取出的各个输入各占一个顶点。逐字相同的项共用顶点。只有在别名中出现的项不单独加入。表中还补入记录所需的面和轴号较小的复合。原顶点从零起编号。表中各项用顶点号表示。`N` 按声明顺序列出各名字的顶点号。

| 原始记录 | 各栏含义 |
|---|---|
| `H` | 一条同余条件的左端、右端和声明序号。声明从 1 起逐个计数，同一行声明的多个名字分开计数。 |
| `B` | 母项、它的源、它的靶。母项指接受取面操作的项。 |
| `J` | 恒等提升的输入、输出。 |
| `M` | 复合的轴号、输入 \(y\)、输入 \(x\)、输出。 |
| `G` | 接合条件的两端 \(s^k y,t^k x\) 和原复合项。 |

**补表规则**　初次收录的子项中若有取源或取靶的项，便给它的母项同时记录源和靶。提升的两个面都记作其输入。对第 \(k\) 轴复合，两输入分别取到第 \(k\) 重源和靶。在这两列中，给同一重的源和靶记录相同的下一重源、相同的下一重靶。这里用到的球状律是 \(ssu\equiv stu\)、\(tsu\equiv ttu\)。第一轴复合的源是 \(sx\)，靶是 \(ty\)。轴号大于 1 时，复合的源是 \(sy\circ_{k-1}sx\)，靶是 \(ty\circ_{k-1}tx\)。从每个原复合项分别沿源和靶逐次降到第一轴，记录各次复合和取面。记录号在每张表内从零起算。

**分组**　另加一个顶点 \(\bot\)，编号等于原顶点总数。开始时每个顶点单独成一类。含 \(\bot\) 的类叫零类，其他类叫非零类。每次合并把两个不同的类换成一个类，保留原顶点号。每一步都在当前分组上检查合并条件，然后再改变分组。这里的分组用于检查证书，合并两个顶点不向原呈示添加同余。

**边与闭路**　把两个类按起点、终点的次序连起来得到一条有向边。各类及所列的有向边组成有限图。对 `B`，从母项所在的类分别向源和靶所在的类连边。对 `J` 和 `M`，从输出类向每个输入类连边。只保留两端都非零的边。从一个类出发，每次沿一条边行至终点，所得记录叫路径。只列起点也算一条路径。闭路记录至少一条边，末边终点回到首边起点，各条边的起点互不重复。一条起点与终点相同的边也构成闭路。

**合并记录**　证书中的 `merges` 按执行次序列出两顶点、依据和所引记录号。下表中的运算指提升或指定轴号的复合。提升只有一个输入，复合的输入位置依次为 \(y,x\)。输入位置从 1 起编号。核验运算号时，在 `J` 之后续接 `M` 并从零统一编号。源、靶的位置分别为 1、2。

| 依据 | 所引记录须满足的条件 | 合并对象 |
|---|---|---|
| `H`、`G` | 有对应的同余或接合记录 | 记录的两端 |
| `face` | 两条取面记录的母项同类 | 两源或两靶 |
| `zeroFace` | 母项在零类 | 所指的面与 \(\bot\) |
| `arg` | 两条运算记录的输出同类，运算相同 | 同一位置的两个输入 |
| `clash` | 两条运算记录的输出同类，运算不同 | 第一条的输出与 \(\bot\) |
| `zeroArg` | 运算输出在零类 | 所指的输入与 \(\bot\) |
| `zeroOut` | 每个输入都在零类 | 输出与 \(\bot\) |
| `cycle` | 所列边逐条来自取面或运算记录，并构成闭路 | 首边的起点与 \(\bot\) |

需要两条记录时，按记录号从小到大引用。对闭路中的一条边，证书记录它来自取面表（B）还是运算表（O）、该表的记录号以及所取的面或输入位置。回放时按这些资料逐步复核，不要求重做搜索。

**终止检查**　每次合并使类数减少一。设原顶点数为 \(n\)。合并前有 \(n+1\) 类。若合并 \(j\) 次后有 \(n+1-j\) 类，再合并一次就有 \(n+1-(j+1)\) 类。其中始终恰有一个零类。核验通过的记录至多有 \(n\) 次合并。

- `eliminated` 要求所有原顶点都已并入零类。空呈示没有原顶点，合并表为空。
- `counterexample` 要求还有非零类。回放重新核对各条同余和接合的两端同类，同类母项的同向面同类，零类的面属于零类。对每条运算记录，输出非零当且仅当至少一个输入非零。输出属于同一个非零类的各条记录必须有同样的运算和逐位置相同的输入类。还要按下列规定核对路径、实际代换和名字的像。

### 第一级反例的读取

**单名源呈示**　令 \(b\) 为 `M` 中最大的轴号。没有复合记录时取 \(b=0\)。记 \(E_b\) 为只有一个名字 \(e\) 的呈示，依次给出条件
\[
se\equiv e,\qquad te\equiv e,\qquad Ie\equiv e,\qquad
e\circ_k e\equiv e\quad(1\leq k\leq b).
\]
先由前两条得到 \(s^k e\equiv e\) 和 \(t^k e\equiv e\)。第一重就是所给条件，从第 \(k\) 重到下一重分别对两端取源、取靶，再接上第一重条件。因此每个所列复合都能接合。\(b=0\) 时没有复合条件。

**比较项**　取一个形式参数 \(v\)，不附加条件，两个端点都取 \(v\)。记这个比较符号为 \(K\)。按「结构比较的消去」的准入检查，两个端点都形成，源与源、靶与靶以及两个严格投影都是同一项与自身的比较，所需同余均用自反性。端点的级号为零，所以 \(K\) 的级号为 1。代入 \(e\) 得到 \(K(e)\)，其源和靶都同余于 \(e\)。

**路径读数**　零类的读数 \(\lambda\) 为 0。一条边的终点称为它的起点的后继。核对每个非零类的正整数读数时，先看它有没有后继。没有后继要求读数为 1，有后继要求读数比各后继的最大读数大 1。沿每条保留的边，读数至少减少 1，故无法沿边返回原类。从读数为 \(h\) 的类出发，每条路径至多经过 \(h\) 个类。若 \(h=1\)，路径只含起点。若 \(h>1\)，按后继的最大读数取一个读数为 \(h-1\) 的后继，逐次取到 1，恰好经过 \(h\) 个类。因此这里的读数是最长路径上的顶点数，单独一个顶点也计 1。

**选定非零类**　非零类用其中最小的原顶点号标记。在不作任何运算输出的非零类中，选择读数最大的一个，读数相同时取标号最小者。读数最小的非零类必在选择范围内。否则按「终止检查」，它作为运算输出有一个非零输入类。由「路径读数」，这个输入类的读数还要更小，与所取的最小读数矛盾。选定的类在证书中记为 `pivot`。

**反例项表**　表中的项号从零起算，每一步只引用已有的项号。

| 项号或次序 | 填入的项 |
|---|---|
| `#0` | \(e\)，用作零类和其余不作运算输出的类的值 |
| `#1` | \(K(e)\)，用作选定类的值 |
| 此后的各行 | 按读数递增处理作运算输出的非零类，同一读数按标号递增。按记录对输入项作提升或复合。非零输入的读数较小，故输入都已有项号。 |

**逐项核验**　回放按反例项表的先后次序为各项登记记号。项号标识表中的行，记号用来比较这些行所给的值。先给 \(e\) 和 \(K(e)\) 两个不同记号。提升的输入记作 \(e\) 或复合的两个输入都记作 \(e\) 时，结果记作 \(e\)。其余结果按运算和各输入的记号逐位登记，完全相同的记录共用一个记号。取 \(e\) 或 \(K(e)\) 的任一面都得 \(e\)，其他项按「补表规则」取面。每次复合先计算两端的相应重面，要求所得记号相同。

按「反例项表」给每一类指定项号后，原顶点取其所在类的项号。回放用这些记号逐项核对 `H`、`G` 的两端和 `B`、`J`、`M` 的全部记录。`witness` 中的 `L` 是 \(b\)，`dag` 是反例项表，`values` 按原顶点号列出项号，`images` 按名字声明次序列出各个像的项号。至少要有一个名字的像的记号与 \(e\) 不同。`nonbasic` 给出第一个这样的名字在名字表中从零起算的位置。在「名字的像」中，可按名字查看实际赋值。不作运算输出的非零类中，只有选定类赋值为 \(K(e)\)，其余都赋值为 \(e\)。

### 结果与回放

**证书字段**　导出的 `.json` 文件中，`answers[0].proof` 保存一份 `shirlean.finite-exp/2` 证书。`question` 给出有序声明及所用的项，`graph` 保存有限项表的记录，`proof` 保存合并表和结论类别。反例另有分组、路径读数和实际代换。按原顶点次序，`groups` 给出所属类中最小的原顶点号，`active` 在零类取 0，在非零类取 1，`height` 给出路径读数 \(\lambda\)。回放先核对证书中的原文，再按原文重建声明和有限项表，最后按「合并记录」「终止检查」核验结果。

**命令行**　将源码保存为 `target.shir`，将证书写到一个未使用过的文件名。`check` 先生成并核验证书，`replay` 用原文复核所给证书，`audit` 列出声明和判断。

```text
node scripts/shirlean.mjs check target.shir --out target.json --json
node scripts/shirlean.mjs replay target.json --source target.shir --json
node scripts/shirlean.mjs audit target.shir
```

| 返回结果 | 工作台和命令行的含义 |
|---|---|
| `proved`，`finiteExp.kind` 为 `eliminated` | 基本代表条件成立。 |
| `refuted`，`finiteExp.kind` 为 `counterexample` | 已核验一级反例。 |
| `invalid` | 语法、声明的形成或证书核验有误。按报错的行、列核查。 |
| `limit` | 容量或计算量超限，未作判定。 |

前两种结果都通过核验，退出码为 0。检查或回放报告 `invalid` 时退出码为 1，报告 `limit` 时为 2。`unknown` 表示运行未能完成，也返回 2。失败时没有判定证书。

**例　补入的面**

```shir
basicRepresentatives Y

presentation Y {
    # 提升和取面
    name a
    assume a == identity(s(a))
}
```

在「合并依据」中，第一步按 `H` 把 \(a\) 与 \(I(sa)\) 合并。两者的靶分别记作 \(ta\) 和 \(sa\)，第二步按 `face` 合并这两项。四个顶点留下两个非零类。\(sa\) 所在的类不是运算输出，取值 \(K(e)\)。\(a\) 的像为 \(IK(e)\)，源取 \(K(e)\)，再提升回到 \(IK(e)\)，故条件两端的记号相同。名字的像含有 \(K(e)\)，工作台列出这个第一级反例。

**例　不同运算的同一输出类**

```shir
basicRepresentatives Y

presentation Y {
    # 同一个名字等于提升和复合
    name a, b
    assume s(a) == t(a)
    assume b == identity(a)
    assume b == compose(a, a)
}
```

第一条条件把第一轴自复合所需的源和靶接合。条件把 \(b\)、\(Ia\) 与 \(a\circ_1 a\) 并入同一类。提升和复合的源分别为 \(a\) 和 \(sa\)，按 `face` 合并，连同第一条条件就使 \(a,sa,ta\) 同类。提升和复合的输出同类，按 `clash` 把输出类并入零类，再按 `zeroArg` 把输入 \(a\) 所在的类并入零类。六个顶点都进入零类。

**例　自复合**

```shir
basicRepresentatives Y

presentation Y {
    # 第一轴自复合
    name a
    assume s(a) == t(a)
    assume compose(a, a) == a
}
```

两条条件分别合并 \(sa,ta\) 和 \(a\circ_1 a,a\)。从复合输出到输入 \(a\) 的边构成闭路。按 `cycle` 将 \(a\) 所在的类并入零类，再按 `zeroFace` 把两个面所在的类并入零类。四个顶点都进入零类。

**例　不同类给出同余的值**

```shir
basicRepresentatives Y

presentation Y {
    # 两个提升各给出一条运算记录
    name x, y
    assume x == y
    assume identity(x) == identity(x)
    assume identity(y) == identity(y)
}
```

条件只使 \(x,y\) 两个名字合并。它们的提升仍分属两类。四个顶点留下三个非零类。两个名字的像都取 \(K(e)\)，因此两个提升的记录给出逐字相同的项 \(IK(e)\)。反例项表中两行的项号不同，逐项核验时共用一个记号。

## 指定基本项的树与共同代换

### 呈示、指定位置和树

**输入**　沿用「有限呈示的基本代表判据」的无底基本项、声明次序、代换和级号。靶是一份有限基本呈示，源可取任意有限基本呈示。代换的各个分量允许使用并演算。首行写 `allAxes`、判断方式和靶名。随后按原来的 `presentation` 写法给出靶。呈示可以为空。

**指定位置**　在右花括号之后，每行 `select p = u` 给已形成的基本项 `u` 指定一个位置 `p`。所有位置按出现次序排成有限列，允许空列。同一个项可以指定多次。位置名只指这一列中的一次出现，须和所有原名字、别名及先前的位置名不同，也不能取 `basic`。位置名不能作基本项使用。每次复合都先在当时的声明前缀中检查接合。零轴要求两输入已经同余，结果取右输入。所有 `select` 均写在检验或附加条件之前。

**约化**　把一支代换的各分量代入指定项。对于非基本项上的取面，提升的源和靶都改写成其输入。第一轴复合 `compose(y, x)` 的源改写成 `s(x)`，靶改写成 `t(y)`。第 \(k\) 轴复合在 \(k>1\) 时取面，改写成对两个输入取同向面后的第 \(k-1\) 轴复合。结构比较的源和靶按其给定端点代入全部实参。反复使用这些改写，直到取面都在基本子项中进行。原来的基本项本身不作这一步改写。

**同树**　把约化式中每个不再包含于更大的基本子项的基本子项换成标有其同余类的叶。其余运算各占一个节点，保留运算标记和全部输入的次序。比较的标记包含形式参数、条件和两个端点，未在端点中使用的实参仍占原位置。这是第零级约化树。把所有基本叶的标记改成同一个星号，得到这里比较的树。两棵树的根标记相同，且对应的各棵输入树依次相同时，称为同树。两棵星号树相同。树只含一个星号表示代换后的项有基本代表。条件中的 `basic` 表示这棵星号树，不能用它代替某个项。

**计数**　从空记录列开始，依次读取各指定位置的树。遇到未记过的树时，把它添在末尾。读完后的列长是这支代换的树数。星号树实际出现时计一次。单独写在条件中的 `basic` 不增加树数。非基本树数只计星号树以外的树。

### 三种判断

| 首行 | 指定列之后的写法 | 所判定的结论 |
|---|---|---|
| `allAxes universal Y` | 每行 `test p, q` 或 `test p, basic` | 对每一行，检验所有代换是否都使所列两端同树。左端必须是指定位置 |
| `allAxes conditions Y` | 每行一条附加条件 | 有无同一支代换使全部条件成立 |
| `allAxes minimum Y` | 与 `conditions` 相同 | 有解时，满足全部条件的代换中最少出现多少棵不同的树 |

**附加条件**　`same p, q` 要求同树。`different p, q` 要求异树。这两种条件的任一端均可用 `basic`。`congruent p, q` 要求两像在源上实际同余，两端都须是指定位置。附加条件只筛选代换，不能用来形成呈示内的项或指定项。

**例　不同的基本叶**

```shir
allAxes universal Y

presentation Y {
    name x, y, c
    assume s(x) == x
    assume s(y) == y
}

select first = x
select second = y
select free = c

test first, second
test first, basic
test free, basic
test first, free
```

选择「文件 → 新建指定项的同树与分离」。前两个检验均答是。两条 `assume` 使前两个名字分别与自己的源同类。两处取面记录各给出一条从该类回到自身的边，闭路检查把它们归入星号类。最后两个检验均答否，证书中的同一支代换使 `free` 取非基本值。在原呈示中，两个名字各自取源后仍回到自身，核查同余时没有把它们合并。若再指定 `compose(x, y, axis=0)`，形成检查在这一行失败。

**例　第三轴复合与附加条件**

```shir
allAxes conditions Y

presentation Y {
    name a, b, c
    let u = identity(a, times=3)
}

select p = a
select q = b
select r = c
select high = compose(u, u, axis=3)

congruent q, r
same p, q
different p, basic
different high, p
```

选择「文件 → 新建第三轴上的共同代换」。连取三次源和连取三次靶都把 `u` 送回 `a`，所以第三轴复合在读取附加条件以前已经形成。核验结果为有解。原稿要求 `q` 和 `r` 的像实际同余，对 `p` 和 `q` 只要求同树。给出的代换使三个位置同树，`high` 与它们异树，共命中两棵非基本树。

**例　冲突的异树条件**

```shir
allAxes conditions Y

presentation Y {
    name x, y
    assume x == y
}

select p = identity(x)
select q = identity(y)

different p, q
```

选择「文件 → 新建两项提升的异树冲突」。原来的同余把 `x` 和 `y` 合并。对同类输入施行同一提升时，两个输出也同类。最后一行要求两棵树不同，所以无解。选择冲突条件的行号可回到原稿。

**例　五个位置的最少树数**

```shir
allAxes minimum Y

presentation Y {
    name a, b, c, d, e
}

select p = a
select q = b
select r = c
select u = d
select v = e

different p, q
different q, r
different r, u
different u, v
different v, p
```

选择「文件 → 新建五个位置的最少树数」。相邻两项须异树。若只有两棵树，沿前四对交替取得两树，第五个位置就与第一个同树，违反最后一行。证书给出的代换让 `p,r` 同树，`q,u` 同树，`v` 另取一棵树。这三组两两异树，故最少为三。

### 回放和结果

**操作**　按 `Ctrl + Enter` 检查。「判断」中选择位置名或行号可定位原稿。「名字的像」中的项号指向「代换的生成式」。最少树数问题还列出下界各支的父节点、增加的同树假设和冲突行。「呈示与各行」给出声明顺序，「规则」说明写法，「依据」列出条件与核验结果。

**合并依据**　把指定项及其子项编入前述有限项表，补入必要的面和降轴复合。另设的零类代表星号。各条 `same` 和 `congruent` 只在原表形成后加入合并记录。除前述接合、运算和闭路检查外，此处还复核下列两种关系。

1. 若两条运算记录的运算标记相同，且各输入依次同类，则合并输出。复合的轴号也是标记的一部分。
2. 将每一项已记录的源类和靶类连一条无向边。能沿这些边互达的类称为平行类，允许长度为零的路径。两项的类平行时，有记录的两源同类，两靶同类。检查闭路时可沿平行关系借用已有的面记录。平行关系本身不合并出发的两个类。

**代换和结论**　有解时，证书把所有名字的像写在一个单名源上。该名字的源、靶、提升及规定轴号内的自复合都与自身同余。回放逐个核验生成式、比较的端点和实参、所有取面和复合记录以及原来和新增的各对条件。同类顶点采用同一生成式。异类顶点由树上可逐项检查的不同标记或输入位置分开。报告中的级号只给出这支构造的上界。

**普遍检验和共同代换**　`universal` 逐行给出 `yes` 或 `no`。所有 `no` 都由一支代换同时实现。`conditions` 有解时，指定位置同组表示在每支解中同树。两种判断都给出指定列可同时达到的最大树数和最大非基本树数。类号只用于当前问题。

**最少树数**　`minimum` 给出的分组属于达到最少树数的那支代换。给出的代换若使用了额外的同树对，这些条件只用于实现上界。空列有解时树数为零。非空列至少出现一棵树。若所给代换命中 \(k\ge2\) 棵树，下界每次选取 \(k\) 个不同位置。若树数更少，逐个从不同树的记录中划去所选位置的树，就会遇到一次重复。下界把每一对位置同树的可能逐对列出，分别加入该对的假设，直到与原来某条 `different` 条件冲突。退出一支即撤去该支新添的假设。根处已能推出冲突时，结果为无解，`minimum` 取 `null`。

**独立回放**　用「文件 → 导出源码」和「文件 → 导出证书」分别保存两份文件。先打开 `.shir` 原稿，再选「文件 → 用文件核对当前稿」提交 `.json` 文件。按钮「回放」复核当前已生成的证书。核验按原稿首行确定判断方式，从原稿重建问题，逐项核对证据。只给一份自带原文的指定项证书不能代替原稿。源码文件按 UTF-8 读取，去掉开头的一个字节顺序标记，换行统一为 LF。空格和注释参加原文核对。

**命令行**　原稿文件取名 `selected.shir`。导出时使用新文件名。回放必须用 `--source` 指定原稿。

```powershell
node scripts/shirlean.mjs check selected.shir --out selected.json
node scripts/shirlean.mjs replay selected.json --source selected.shir --json
node scripts/shirlean.mjs audit selected.shir
```

**证书和上限**　总证书格式为 `shirlean/1`。`answers[0].mode` 必须和原稿相符。`answers[0].proof` 包含原问题、有序有限项表和核验记录。普遍检验的内证格式是 `shirlean.all-axes/1`，附加条件和最少树数的格式分别是 `shirlean.all-axes-conditions/1` 和 `shirlean.all-axes-minimum/1`。文本证书拒绝重复字段及带小数点或指数的数字。工作台和命令行的证书文件上限是 8 MiB，有限项表至多有 5000 个原顶点。下界至多有 20000 个节点，嵌套深度至多为 512。计算超限、格式不合、项未形成或核验失败时都没有数学结论。


## 有限后续轴号表

### 一次给定各层的表

`spectrumTable` 处理源和靶相同的全轴模型。给出正整数 `k` 和候选数 `candidates`。要求有同一个主胞和同一列候选，各取 `k` 次面后都得到同一个胞。候选号 `g` 从零开始。层号 `layer` 是已取面的次数，从 $0$ 到 $k-1$。在第 $j$ 层取首轴 $m=k-j$。`left` 表示候选在复合的左边，`right` 表示候选在右边。

一行先列顶位置的轴号，再按深度从小到大列各对位置的轴号，每对先源后靶，共 $2m-1$ 个正整数。每个轴号 $n$ 在相应位置要求第 $n$ 轴共用双侧头部，后续各处都取第一轴共用双侧头部。行属于该表，指在指定侧、候选和层上，有同一份头部同时满足全部位置的后续要求。表按行的成员关系比较。重行逐次编号，不用行的重数指定实现数。

### 精确判断和最小补全

`exact` 列出各表的全部成员。未列出的行不允许出现。`complete` 只列出必须出现的行，可以另用 `forbid` 列出禁行。此时求逐表包含于一切可行补全的表族。

**例　两个非空表和四个空表。**　在“文件”菜单中选择“新建非空末层表的共同补全”。

```text
spectrumTable complete k=1 candidates=3
left g=0 layer=0 [2]
right g=1 layer=0 [3]
forbid right g=2 layer=0 [3]
```

非空末层表必须相同，含 $[2]$ 的末层表还须含 $[1]$。所以左侧候选 $0$ 与右侧候选 $1$ 的表都要含 $[1],[2],[3]$。其余四表均取空表，禁行没有出现。这给出最小补全。

**例　首位减一。**

```text
spectrumTable exact k=2 candidates=1
right g=0 layer=0 [6, 3, 3]
right g=0 layer=1 [3]
```

非末层的一行向下一层取面时，以第一对中的源面或靶面轴号作首位，保留其后的各对轴号。原首位大于一时，还须用该数减一作新首位。这里第一对要求 $[3]$，首位减一另要求 $[5]$。原稿缺少 $[5]$，所以给定表族不能精确实现。首行改用 `complete` 后，只须添入 $[5]$。

### 证书与复核

在“判断”中查看原行、禁行和逐条依据，点击行号可返回原稿。原行和补行连续编号，禁行单独编号，都从零起。有解时核验器先核每一步的来源，再核闭合条件及有限字构造的参数、各位置的字、轴号、取面结果与后续。这里允许任意长度的有限字。限制为有限表不要求模型的论域有限。无解时，精确判断指出一条缺行，补全判断从必需行推出禁行。较长的反证可以直接记录原行位置、取面次数和末层非空的依据，由核验器复算。两种否定都是可回放的数学判断。超出容量或预算时不给判断。

导出证书后，先打开独立的原稿，再用“文件 → 用文件核对当前稿…”选择证书。命令行也须另给 `--source`。原稿按 UTF-8 读取后把换行统一成 LF，证书直接核对原文字段和逐项数据。

```powershell
node scripts/shirlean.mjs check table.shir --out table.json
node scripts/shirlean.mjs replay table.json --source table.shir --json
node scripts/shirlean.mjs audit table.shir
node scripts/shirlean.mjs format table.shir
```

本项的检查、审计、回放可加 `--work N`，默认 $8\,000\,000$，允许 $0$ 到 $100\,000\,000$。生成、外层读取、独立核验各阶段分别计费。证书不能指定预算。表的层号和候选号按实际出现的行存放。模型和逐步增添的记录至多有 $32\,000$ 个位置。直接按原位置核算的反证不复制中间行，其索引同受 $32\,000$ 项限制。原稿、数据节点和证书文件均另有容量限制。

书稿《各次取面后可实现的后续轴号表》的有限表部分给出同时实现的判据，书稿《逐层给定的行与最小补全》给出下界与禁行的判据。程序只接受有限列出的给定行和禁行。

## 末项之间给定词对时的最低级号

### 呈示与初项要求

**输入**　沿用「有限呈示的基本代表判据」中无底有限基本呈示、代换和级号的含义。首行 `wordLevel n=` 后写正整数 \(n\)。次行 `branches` 后列出互不相同的列名。按列名的先后次序从零开始编号，记列数为 \(d\)。第三行 `initialNonbasic` 后列出其中若干列的名字，每个名字至多出现一次。记所列下标的范围为 \(A\)。两份名单均用方括号，名字用逗号隔开。`[]` 表示空列。

**构造**　各列共用一个名字 \(e\)。加入 \(se\equiv te\equiv Ie\equiv e\) 和 \(e\circ_1 e\equiv e\)。在第 \(i\) 列，先声明一个以 \(e\) 为源和靶的新名字 \(x_{1,i}\)。设 \(1\le p<n\)。在 \(x_{p,i}\) 形成后声明两个新名字。第一个 \(a_{p,i}\) 从 \(x_{p,i}\) 到 \(e\)，第二个 \(b_{p,i}\) 从 \(e\) 到 \(x_{p,i}\)。取
\[
x_{p+1,i}=a_{p,i}\circ_1 b_{p,i}.
\]
前者的源和后者的靶都同余于 \(x_{p,i}\)，所以复合形成。它的源和靶都同余于 \(e\)。由此逐项得到每列的 \(n\) 项。\(x_{1,i}\) 称为初项，\(x_{n,i}\) 称为末项。

**词和词对**　`e` 指共用名字，`last(a)` 指列 `a` 的末项。两者都是词。若 `U`、`V` 是词，则 `compose(U, V)` 也是词，表示以 `U` 为左输入、`V` 为右输入的第一轴复合。也可以显写 `axis=1` 作为第三个参数。每个词的源和靶都同余于 \(e\)。`word` 给已形成的词取名。所有定义在词对之前，只可引用先前定义的词。`pair U, V` 声明一个新名字，指定其源为 `U`，靶为 `V`。重复写一对词给出两个不同的名字。词对不要求两端同余。

**判断**　代换的源在所有无底有限基本呈示中变化，靶是按上述次序得到的呈示。要求 \(i\in A\) 时初项的像没有基本代表，\(i\notin A\) 时初项的像有基本代表。满足这项要求的代换所在的最小级号称为最低级号。`wordLevel` 同时给出最低级号和第 \(n\) 级是否有解。`allAxes minimum` 统计指定位置中不同的树，另用该入口给出的级号表示所构造代换的上界。

### 权数和判定证书

**权数**　给各列的末项指定非负整数 \(m_i\)。`e` 的权数为零，`last` 所指末项的权数为该列的 \(m_i\)，复合词的权数为两部分权数之和。一个词在两处出现，其权数计入两次。要求每个词对的两端等权，且 \(i\in A\) 时 \(m_i>0\)。当 \(n=1\) 时还要求 \(i\notin A\) 的各列取 \(m_i=0\)。当 \(n>1\) 时，未列入 \(A\) 的列没有这一项零权要求。

**核验**　程序采用书稿中「指定初项的最低级号」和「权数条件的可判定性」两项判据。上界由达到该级号的代换给出，逐列核对各项的形成步骤和每个新名字的两道边界。下界分三种情形核对。

1. \(A\) 为空时，把全部名字换成单名源呈示中的 \(e\)，第零级已满足要求。
2. \(A\) 非空时，任取一个指定的初项。它的像没有基本代表，沿该列至末项给出下界 \(n\)。若给出满足全部要求的权数，核验这些权数及相应的第 \(n\) 级代换。
3. 若权数条件无解，证书给出各轮消元的记录和一个被迫为零的指定坐标。第 \(n\) 级因而无解。另给出的第 \(n+1\) 级代换达到下界。这份代换中按列记录的零和一只表示该列是否在 \(A\) 中。

**消元记录**　当 \(n=1\) 时只对 \(A\) 中的下标取单位向量，其余情形对所有列取单位向量。单位向量在对应坐标取一，在其他坐标取零。按下标递增的次序排列这些向量。依次读入各对词，对当前每个向量计算左端权数和与右端权数和的差。保留差为零的向量，再按原次序把正差向量与负差向量两两配对。若向量 \(u\) 给出正差 \(p\)，向量 \(v\) 给出负差 \(-q\)，就添入 \(qu+pv\)。每轮核对所有差、保留项和新项。按上述书稿中的判据，每个满足相应等权条件及零权限制的解都有一个正整数倍可由末列向量作非负整数线性组合得到。若末列中的向量在某个指定坐标全为零，则该坐标不能取正权数。

### 可回放的词呈示

**例　所有初项都有基本代表**　初项要求列为空。把共用名字、各列名字和词对给出的新名字都换成共用的基本名字，得到第零级代换。

```shir
wordLevel n=3
branches [a]
initialNonbasic []

pair last(a), e
```

**例　三个正权数**　两对词依次要求 \(m_a=2m_b\)、\(m_b=2m_c\)。取 \((4,2,1)\) 满足两式和三个正权数要求，最低级号为 \(1\)。

```shir
wordLevel n=1
branches [a, b, c]
initialNonbasic [a, b, c]

word twiceB = compose(last(b), last(b))
word twiceC = compose(last(c), last(c))
pair last(a), twiceB
pair last(b), twiceC
```

**例　初项就是末项**　只有第一列的初项指定为没有基本代表。第二列的末项就是初项，须取 \(m_b=0\)。由 \(m_a=2m_b\) 得 \(m_a=0\)，与 \(m_a>0\) 矛盾。最低级号为 \(2\)。

```shir
wordLevel n=1
branches [a, b]
initialNonbasic [a]

word twiceB = compose(last(b), last(b))
pair last(a), twiceB
```

**例　初项和末项分开**　保留同一词对，把 \(n\) 改成 \(2\)。第二列初项的像仍须有基本代表。两列末项的权数可依次取 \(2,1\)，满足 \(2=1+1\)。此时第 \(n\) 级有解，最低级号为 \(2\)。

```shir
wordLevel n=2
branches [a, b]
initialNonbasic [a]

word twiceB = compose(last(b), last(b))
pair last(a), twiceB
```

**例　一个词与它的自复合**　词对要求 \(m_a=m_a+m_a\)。消去一个 \(m_a\) 后得 \(m_a=0\)，与正权数要求矛盾。第三级无解，第四级代换满足要求。

```shir
wordLevel n=3
branches [a]
initialNonbasic [a]

word u = last(a)
pair u, compose(u, u)
```

### 导出、核对和容量

**操作**　在“文件”菜单中选择任一词呈示例稿，检查后可在结果中查看初项要求和词对，点击列名或行号可定位原稿。导出 `.shir` 原稿和 `.json` 证书。核对时先打开原稿，再选“用文件核对当前稿”。命令行也须另给原稿。

```powershell
node scripts/shirlean.mjs check words.shir --out words.json
node scripts/shirlean.mjs audit words.shir
node scripts/shirlean.mjs replay words.json --source words.shir --json
```

**回放**　文件以 UTF-8 读取。原稿开头去掉一个字节顺序标记，换行统一为 LF。模块接口直接核对给定的字符串。原稿首行决定判断方式。逐字核对原稿后，还核对列的次序、初项要求的次序、带括号的词和全部有序词对。工作台重新计算级号与第 \(n\) 级的可解性，证书不能指定这两个结果。证书的 JSON 不带字节顺序标记，同一对象中的字段名不得重复。

**容量**　原稿至多 65 536 个 UTF-16 码元、1 000 行、12 000 个词法符号，括号嵌套深度至多 280。名字以英文字母或下划线起首，其余位置还可使用十进制数字或直撇号，长度至多 96 个码元。列名与词名互不重复，保留字为 `wordLevel`、`branches`、`initialNonbasic`、`e`、`last`、`compose`、`word` 和 `pair`。正整数 \(n\) 用无前导零的十进制记法，至多为 \(2^{53}-1\)。列数至多 40 000。若 \(A\) 非空，还要求 \(nd\le 40\,000\)。消元矩阵累计至多 300 000 个坐标，证书中的权数和消元数据各以绝对值至多 4 096 位的十进制整数表示。计算权数和及消元系数时，临时整数的绝对值至多 16 384 位。文件至多 8 MiB。求解、证书解码和重放分别计量。模块调用方可给出 0 至 100 000 000 的整数预算，缺省为 8 000 000。原稿不合语法、证书未通过、超出容量或工作量上限以及运行中断时均无数学结论。

## 从有序有限呈示判定完整替换

在无底基本演算中，给定有限个名字和按顺序添加的同余条件。取一张非空有限表，表中源、靶、恒等提升处处有值，各轴复合可以只给出一部分，按 1.1.267 逐次为每个待定运算取新值。若有这样的表，使所得扩张与原呈示的项模型在遗忘名字赋值后同构，就称该呈示有完整替换。原名字可以对应于扩张中的表外项。

**声明次序。** `presentation` 块至少声明一个名字。`name` 引入新名字，`let` 用新符号指代一个已经形成的项，`assume` 添加同余条件。三种声明可以交错。每个别名的值和每条条件的两端都须在此前的声明下形成。即使后面没有用到别名，也要检验其值的形成。别名不增加条件。`compose(y, x, axis=k)` 表示先取 `x` 后取 `y`，省略轴号时取第一轴。正轴要求相应的重源与重靶同余，零轴要求两输入同余。

**完整替换的判据。** 按 SM114a.99–103，从全部名字和条件得到有限片段，按同余类取顶点。仅在别名或根项中出现的运算不增加片段的记录。提升和正轴复合各给出从输入到输出的运算记录，相同记录合并为一条。记全部提升圈上的顶点组成的集合为 `W`。对于圈外输出，从它向记录中的每个圈外输入连边。完整替换成立当且仅当以下三项同时成立。

1. 每条输出在 `W` 中的记录，其输入都在 `W` 中。
2. 每个圈外顶点恰有一条产生它的记录。
3. 圈外顶点之间的有向边不构成圈。

**例**　在「文件」中选「新建有限呈示的完整替换」。

```shir
orbitPresentation replace G

presentation G {
    name e
    assume identity(e) == e
    name x
    assume x == compose(e, e)
}
```

提升圈只有一个顶点，由 `e` 给出。圈外顶点由 `x` 给出，唯一的产生记录是 `e` 的第一轴平方。替换所得的表只有一个表值，没有平方记录。代表 `x` 的项是扩张中新添的第一轴平方。

**指定根项。** `replace` 只判定完整替换，块内不写 `root`。其余问题在各自的呈示块末行用 `root` 指定根项。按 SM114a.104，完整替换成立时先取 `W` 中的表值，再依次用已有的代表项构造圈外顶点的代表项。把每个名字的代表项代入根项，按有限表和根项求原呈示强制的谱族。

|首行|问题|
|---|---|
|`orbitPresentation minimum G`|逐位置逆谱族是否非空。非空时给出最小根轴号。|
|`orbitPresentation full G <= H`|左侧强制的逐位置逆谱族是否包含于右侧相应的族。|
|`orbitPresentation ordinary G <= H`|左侧强制的普通轴列族是否包含于右侧相应的族。|
|`orbitPresentation member G`|给定的轴列是否属于强制的普通轴列族。呈示块后另写 `sequence`，用法同 `orbitInput member`。|

**检查和回放。** 工作台列出名字对应的顶点和产生记录。完整替换成立时，按构造次序列出代表项。失败时，证书给出违反第一项的记录、缺少产生记录的圈外顶点、产生同一圈外顶点的两条记录或一个圈外有向圈。两侧的声明和根项都须合法。若所问涉及根项且有一侧不能完整替换，显示「完整替换不成立，指定根项未判定」。此时仍可导出证书。`--json` 中的 `ok: true` 表示证据通过核验，`status: "blocked"` 表示未判定根项，没有 `answer` 字段。声明错误和资源超限均不产生证书。

**例**　在上例中删去末条条件，保留 `name x`，再添加条件 `assume compose(e, e) == e`。此时 `x` 没有产生记录，完整替换不成立。把首行换成 `orbitPresentation minimum G`，并在右花括号前写 `root e`，程序给出 `blocked`。由 `identity(e) == e` 和 `compose(e, e) == e`，各位置都取第一轴即得到根项 `e` 的一个逆谱。

## 从有限表和根项求逆谱族

在「文件」中选「新建根项的最小根轴号」。每张表的运算记录给出一组等式。判断这组等式在指定根项上强制哪些逆谱，就是问在满足等式的每个模型的每份赋值下，哪些逆谱都有完整实现。原表中不同的名字在某份赋值下可以取同一个值。

**有限表。** `name` 声明表值。每个表值都要给出源 `s`、靶 `t` 和恒等提升 `identity`，且提升后取任一面都须回到输入。表有限，提升因而是置换，源和靶都是它的逆。正轴复合只列已给定的记录。`compose(y, x, axis=k)` 表示先取 `x` 再取 `y`，省略轴号时取第一轴。表内复合的两输入和输出须相同。若轴号大于一，取面所得的低一轴平方也须列在表中。

**根项。** 运算记录之后可用 `let` 为子项取名，末行的 `root` 指定根项。根项可使用未列为表内记录的复合。按 1.1.267 对待定运算分别给出新值，沿项的构成检查各次复合。零轴要求两输入相等，第 `k` 正轴要求两输入的 `k` 重面相等。两项的相位和返回次数相同不足以判定它们相等。

**根资料。** 取根项所在的提升圈，以圈内最先声明的表值为相位零，按提升次序编号。项表按构成次序从零编号。每行列出与该项同相位的表值和首次返回次数。首次返回次数指在上述扩张中至少取多少次面才回到表内，表内的项取零。相位每取一次面减一，按圈长计算。由 SM114.21 后的推论，这个次数给出每份赋值下的返回上界。把各相位的平方记录、根相位和这个上界交给周期提升表判据。

**例。** 下表的提升圈为 `a, b` 和 `e`。在第一个圈内，`b` 只有第二轴平方记录。给第一轴复合 `w` 取新值，一次取面得到 `a`。`identity(w)` 与 `a` 同相位，取两次面首次回表。根相位是零，返回参数是二。从二起检验，零相位已有第一轴平方，所以最小根轴号为三。若改取 `root e`，根所在的圈没有第一轴平方，逐位置逆谱族为空。

```shir
orbitInput minimum Pair

table Pair {
    name a, b, e
    s(a) = b
    t(a) = b
    identity(a) = b
    s(b) = a
    t(b) = a
    identity(b) = a
    s(e) = e
    t(e) = e
    identity(e) = e
    compose(b, b, axis=2) = b
    compose(a, a) = a
    let w = compose(b, b)
    root identity(w)
}
```

另三种问题分别有独立稿件。

- `orbitInput full A <= B` 依次给出两张表及其根项，判断左边强制的逐位置逆谱族是否包含于右边强制的逐位置逆谱族。
- `orbitInput ordinary A <= B` 判断相同方向的普通轴列族包含。若左表根项所在的圈有一个相位缺第一轴平方，左边的普通轴列族为空，包含成立。
- `orbitInput member A` 在表后给出 `sequence` 块，判断该呈示是否在根项上强制所给轴列。前段、块和步长采用 `orbit member` 的写法。

将示例保存为 `root.shir`，可在命令行检查、回放、查阅依据和格式化。

```powershell
node scripts/shirlean.mjs check root.shir --out root.json
node scripts/shirlean.mjs replay root.json --source root.shir --json
node scripts/shirlean.mjs audit root.shir
node scripts/shirlean.mjs format root.shir --out root-formatted.shir
```

`judgment` 为 `orbit-input`。`orbitInput.question` 保存原表及项表，`orbitInput.extraction` 保存根所在的圈和每个子项的记录。`trace` 每行的第一项是同相位表值在原表中的下标，第二项是首次返回次数。`orbit.question` 给出算出的周期表及问题，`orbit.summary` 给出判定资料。命令行在读取源码时把换行统一为 LF。回放核对原文，重新检查原表、全部项和提取结果，再核验周期表的证书。输入不合法或运算超限时不作数学判定。

## 有限取面表上的分支逆谱

### 取面表与根项

**定义　原值与部分运算表。** `faceSpectrum` 稿件中的每一条 `cell x : a -> b` 声明一个原值 `x`，并规定 $sx=a,\ tx=b$。每个原值恰有一条这样的声明。所有源、靶都必须是表中原值，可以在后面声明。用 `identity(a) == b` 记录 $J(a)=b$，用 `compose(b, a) == c` 记录第一轴复合 $M(b,a)=c$。每种运算在同一输入处至多有一条记录。各表必须满足
$$
ssx=stx,\quad tsx=ttx,\qquad
J(a)=b\ \Longrightarrow\ sb=tb=a,\qquad
M(b,a)=c\ \Longrightarrow\ sb=ta,\ sc=sa,\ tc=tb.
$$

**约定　呈示与根项。** 每条记录给出一个等式。满足呈示的赋值将原值送入全轴模型，保持所列等式，允许不同原值有相同的像。根项由原值、源、靶、恒等提升及正轴复合组成。核对根项时，先核对各输入的形成条件，再计算各输入的正规式。提升和第一轴复合的输入与表中记录相符时，取所记的结果。其余提升和复合保留运算及输入。取面按原值的两面、恒等提升的取面方程以及复合的边界方程计算。复合 `compose(y, x, axis=k)` 要求 $s^k y=t^k x$。

### 状态与地址

**定义　单个状态。** `state` 后给出状态名和左侧 `left`、右侧 `right` 中至少一侧的后继表。第 $k$ 轴的一侧列出 $2k-1$ 个状态名。第 $0$ 项是比较筒的顶位置，对 $1\le j<k$，第 $2j-1$ 项和第 $2j$ 项分别是深度 $j$ 的源面和靶面位置。一个状态同时指定两侧时，在状态名后写 `same` 或 `sep`。`same` 将两侧合为一组，共用一个候选。`sep` 将两侧分为两组，分别指定候选。单侧自成一组。每个位置的后继单独列出，允许引用当前状态或稍后声明的状态。

**定义　轴号递增的后继。** `tail` 后依次写状态名和 `left`、`right` 或 `both`。若写 `both`，还要指定 `same` 或 `sep`。设 `start` 为 $a\ge2$，`step` 为 $b\ge1$。进入这个状态后，从 $d=0$ 开始，第 $d$ 层的各侧使用第 $a+db$ 轴，所有位置都接第 $d+1$ 层，侧别与候选分组保持不变。

**记号　根与地址。** `root X in v` 指定根项 `X` 和初始状态 `v`。所问的是每个满足呈示的赋值下，`X` 是否都具有满足全部状态和后继要求的完整见证。这一条件成立时，称呈示在该根项上**强制**这份逆谱。`read` 给出从根出发的有限地址。每一步由侧别和该侧的位置号指定。`read []` 只展开根头部。省略 `read` 时只判定完整逆谱。

**例　两支收缩分别沿偶数轴与奇数轴继续。** 在“文件”菜单中选择“新建两支收缩分别沿偶数轴与奇数轴继续”。

```shir
faceSpectrum
cell e : e -> e
identity(e) == e
compose(e, e) == e
cell x : e -> e
cell y : e -> e
cell p : e -> e
cell q : e -> e
cell a : p -> e
cell b : q -> e
compose(y, x) == p
compose(x, y) == q

state rootState same left [even] right [odd]
tail even both same start=2 step=2
tail odd both same start=3 step=2
root x in rootState
read [left(0), right(2)]
```

根处两侧都用第一轴，共用候选 `y`。左、右复合的值依次是 `p`、`q`，向 `identity(e)` 的两支收缩分别取 `a`、`b`。指定地址先进入 `a` 所在的左顶位置，再进入第二轴右侧深度为 $1$ 的靶面位置。三个头部的轴号依次为 $1,2,4$，位置总数依次为 $2,6,14$。将地址改为 `[right(0), left(4)]`，三个头部的轴号依次为 $1,3,5$，位置总数依次为 $2,10,18$。

**例　两支收缩继续使用第一轴。** 保留上例的表，将 `state rootState` 及其后的内容改为以下两行。

```text
state first same left [first] right [first]
root x in first
```

检验结果为 `insufficient`。在该表的正规式模型中，`p` 和 `q` 都有到 `e` 的箭，从 `e` 到这两个原值都没有箭。根处所有合法选择的左顶位置都不能按要求接续。核验器逐项检查这一点。

**例　同一深度的两个位置。** 下列稿件在第二轴的最深靶面接第一轴，检验结果为 `proved`。

```shir
faceSpectrum
cell e : e -> e
identity(e) == e
compose(e, e) == e
tail fromThree left start=3 step=1
tail fromTwo left start=2 step=1
state first left [first]
state start left [fromThree, fromTwo, first]
root e in start
read [left(2), left(0)]
```

将 `start` 的三项依次改为 `[fromThree, first, fromTwo]` 并删去 `read` 行，检验结果为 `insufficient`。此时深度为 $1$ 的源面接第一轴，所需的不等式 $1>2-1$ 不成立。

### 根项分类

**构造　原值间的可达关系。** 起初对每个原值 $a$ 记下 $aRa$ 与 $sa\,R\,ta$。按以下两条规则补入新对，直到没有新对。

1. 若 $aRb,\ bRc$，补入 $aRc$。
2. 若 $bRb',\ aRa'$，且表中有 $M(b,a)=c,\ M(b',a')=c'$，补入 $cRc'$。

**约定　分类的适用范围。** `classify X at e` 代替 `state`、`tail`、`root` 与 `read`。要求 $se=te=J(e)=M(e,e)=e$，根项 `X` 的正规式的源和靶都为 $e$，且每个同时满足 $eRa$ 和 $aRe$ 的原值 $a$ 都等于 $e$。缺少任一条件时，仍可用 `root` 判定单独给出的谱。

**记号　根处每个候选组的坐标。** 行号 $i$ 对应左侧，列号 $j$ 对应右侧，各从 $0$ 到 $2$。每个坐标按下表确定。

| 坐标 | 对应一侧的要求 |
| --- | --- |
| 0 | 该侧不在这组中，或在组中使用第 $k\ge2$ 轴 |
| 1 | 该侧属于这组且使用第一轴，进入该侧顶位置后所有在场侧的轴号都大于 $1$ |
| 2 | 该侧属于这组且使用第一轴，进入该侧顶位置后至少有一侧仍使用第一轴 |

**规则　读取分类。** `classify` 给出一张三行三列的表。第 $i$ 行的长度 $m_i$ 是该行标有“有”的格数，这些格子的列号满足 $0\le j<m_i$。呈示强制一份指定的谱当且仅当下列两个条件都成立。

1. 根处每个候选组的坐标都标有“有”。
2. 在每个地址，若沿第 $k\ge2$ 轴进入深度 $h$ 的位置，除最深靶面外，后继处每个在场侧的轴号都大于 $k-h$。顶位置按 $h=0$ 计算。

**构造　单格测试。** $(0,0)$ 总在表内。测试其他格子时，根处保留正坐标对应的各侧，都用第一轴，两侧同时出现时共用候选。坐标为 $1$ 的一侧接左侧轴号 $2,3,4,\ldots$ 的子谱，坐标为 $2$ 的一侧接左侧轴号恒为 $1$ 的子谱。检验 $(i,j)$ 时，若正证书通过核验，则对每个 $r\le i$ 和 $s\le j$ 在 $(r,s)$ 处填“有”。若负证书通过核验，则对每个 $r\ge i$ 和 $s\ge j$ 在 $(r,s)$ 处填“无”。选择 $(0,0)$ 以外的任一格，可在新稿中单独检验相应的谱。

**算法　确定三行长度。**

1. 初始列由所有满足 $3\ge m_0\ge m_1\ge m_2\ge0,\ m_0\ge1$ 的整数三元组组成。按 $m_0=1,2,3$ 分别有 $3,6,10$ 项，共 $19$ 项。
2. 若列中只剩一项，输出这一项。否则，对每个尚未确定的格 $(i,j)$，在当前列中分别计算满足 $j<m_i$ 和 $j\ge m_i$ 的三元组个数。
3. 在两个数之差的绝对值最小的格子中，取行号最小的一行，再取该行中列号最大的一个。按单格测试的规则检验这一格。若答案为有，保留 $j<m_i$ 的各项。若答案为无，保留 $j\ge m_i$ 的各项。返回第 2 步。

每次保留的三元组都与已经核验的全部答案相符。任意两项若在第 $i$ 行的长度不同，以两个长度中较小的一个作列号，就有一格的答案不同。因此列中还有两项以上时，第 3 步一定能减少项数。对初始列的 $19$ 项分别执行上述步骤，有 $13$ 项在第 $4$ 次测试后确定，有 $6$ 项在第 $5$ 次测试后确定。

**例　分选和共用。** 设两侧同用第一轴。进入左侧顶位置后只用左侧第一轴，进入右侧顶位置后只用左侧，轴号依次为 $2,3,4,\ldots$。

```shir
faceSpectrum
cell e : e -> e
identity(e) == e
compose(e, e) == e
cell x : e -> e
cell y : e -> e
cell p : e -> e
cell a : p -> e
compose(x, e) == p
compose(y, x) == e
classify x at e
```

依次测试 $(0,2),(2,0),(1,1),(0,1)$，答案依次为无、有、无、有。三行长度为 $(2,1,1)$。左、右分选时，两个组的坐标 $(2,0)$ 和 $(0,1)$ 都在表中。这份谱的高轴部分逐层递增，满足读取分类的第 2 条，故分选的谱受强制。改为共用时，唯一一组的坐标 $(2,1)$ 在表外，呈示不足以推出这份谱。

### 证书与回放

**规则　核对证书。** `proved` 对应完整见证图。核验器对每一组核对候选，再对每个独立位置核对后继。给出 `read` 时，还要检验该地址上每一层的全部头部数据以及下一主项与所选协调项的一致性。`insufficient` 对应正规式模型中的删除记录。每条记录要么没有合法选择，要么每个合法选择都有一个位置只能转入秩严格较低的失败记录。分类结果 `verified` 要求每份测试证书都通过核验，且全表每格都有根据。

**约定　未取得判定结果的情形。** 稿件或证书不合法时返回 `invalid`，所问内容超出规则的适用范围时返回 `unsupported`，超出容量或计算预算时返回 `exhausted`，程序发生内部错误时返回 `error`。若只在展开地址时超限，删去 `read` 行可单独核验完整谱。

**例　命令行核对。** 将偶数轴与奇数轴的例稿保存为 `branch.shir`。回放时由 `--source` 给出独立原稿。`--work` 为每个计算阶段指定工作量上限。

```sh
node scripts/shirlean.mjs check branch.shir --work 8000000 --out branch.json
node scripts/shirlean.mjs replay branch.json --source branch.shir
node scripts/shirlean.mjs audit branch.shir
```

## 两张取面表的比较

### 给定深度的截断

**定义　深度与强制。** 根地址的长度为 $0$。每进入一个协调位置，地址长度增加 $1$。设 $T$ 是一份分支逆谱，$d$ 是自然数。深度 $d$ 的截断只要求在长度小于 $d$ 的地址给出头部，并将每个位置的协调胞作为下一地址的主胞。记 $A\Vdash_d T$ 表示在每个满足表 $A$ 的赋值下，指定根项都能实现这个截断。深度 $0$ 不要求给出头部。

**约定　比较的方向。** `faceComparison` 的两段 `left` 和 `right` 分别给出表 $A$ 和 $B$。两段各自声明原值及运算，各以一行 `root X at e via p` 结束。$X$ 是本表的根项，$e,p$ 是本表中满足下列等式的原值，可以相同。
$$
se=te=J(e)=e,\qquad sp=tp=e,\qquad M(p,e)=e.
$$
记 $N$ 为两表原值个数之和。若 $z$ 是 $X$ 的正规式，还要求 $a=tz$ 为原值且 $t^Na=e$。比较的命题为
$$
  \text{对每份逆谱 } T \text{ 和每个自然数 } d,\qquad
     A\Vdash_d T\ \Longrightarrow\ B\Vdash_d T.
$$
两张表的名字分别解释。检验反向包含时，交换两段的内容，保留段名及其次序。

**记号　可达原值。** 沿用“根项分类”中的关系 $R$，写 $R(a)=\{b:aRb\}$。对原值的两个子范围 $U,V$，定义
$$
 \Phi(U,V)=\bigcup_{\substack{b\in U,\ a\in V\\M(b,a)\text{ 有记录}}} R(M(b,a)).
$$
对正规式 $z$ 定义 $D(z)$。若 $z$ 是原值 $a$，令 $D(z)=R(a)$。若 $z$ 是第一轴复合 $y\circ_1 x$，令 $D(z)=\Phi(D(y),D(x))$。其余情形令 $D(z)=\varnothing$。

**定义　地址上的记录与填写。** 记录 $\mathsf T(r,a)$ 给出 $t^r z=a$，其中 $r\ge1$，$a$ 为原值。使用这份记录时，每个在场侧的轴号都必须大于 $r$。若 $D(z)\ne\varnothing$，还可用记录
$$
 \mathsf C(sz,tz,\ell(z),D(z)),\qquad
 \ell(z)=
 \begin{cases}
 z & z\text{ 是原值},\\
 \ast & z\text{ 不是原值}.
 \end{cases}
$$
两种记录的次数分别是 $r$ 和 $1$。根项优先取 $\mathsf C$ 记录，$D(z)$ 为空时取 $\mathsf T(1,tz)$。在每个展开的地址，**填写**给出输入记录、各组候选以及每个位置向后继传递的记录。各项必须同时满足该处的头部要求，后继的输入必须等于该位置所传的记录。完整填写对所有合法地址给出这些资料。

**记号　原值记录。** 对原值 $a$，记 $\mathsf C_a=\mathsf C(sa,ta,a,R(a))$。对任意 $\mathsf C$ 记录 $\alpha$，记 $s_\alpha,t_\alpha,\ell_\alpha,E_\alpha$ 为它的四个分量。

**规则　第一轴的候选和后继。** 设主胞记录为 $\mathsf C$ 记录 $\tau$。第一轴的候选必须有 $\mathsf C$ 记录 $\beta$，满足 $s_\beta=t_\tau,\ t_\beta=s_\tau$。设
$$
 (\gamma,\alpha,p)=
 \begin{cases}
  (\beta,\tau,s_\tau)&\text{左侧},\\
  (\tau,\beta,t_\tau)&\text{右侧}.
 \end{cases}
$$
要求 $v=J(p)$ 有记录，且 $v\in\Phi(E_\gamma,E_\alpha)$。顶位置可以传 $\mathsf T(1,v)$。要传 $\mathsf C$ 记录，必须有两个原值 $\ell_\gamma,\ell_\alpha$ 以及表项 $M(\ell_\gamma,\ell_\alpha)=u$。此时可传以 $u,v$ 为源、靶的任一 $\mathsf C$ 记录。

**规则　第二轴的候选和后继。** 设主胞取一次靶得到的原值为 $a$。若输入为 $\mathsf C$ 记录 $\tau$，则 $a=t_\tau$。若输入为 $\mathsf T(1,a)$，则直接用其中的 $a$。候选取一次靶所得的原值 $b$ 必须满足 $sb=ta,\ tb=sa$。若和第一轴共用候选 $\beta$，还须有 $b=t_\beta$。在左侧要求 $M(b,a)=J(sa)$，在右侧要求 $M(a,b)=J(ta)$。以 $c$ 记相应等式的公共值。顶位置传 $\mathsf T(2,c)$，深度 $1$ 的源面位置传 $\mathsf T(1,c)$。在靶面位置，若 $J(c)$ 无记录，传 $\mathsf T(1,c)$。若 $J(c)$ 有记录，传满足 $s_\eta=t_\eta=c,\ J(c)\in E_\eta$ 的任一 $\mathsf C$ 记录 $\eta$。

**规则　有限深度的比较证书。**

1. `proved` 的证书分别列出次数为 $1$ 和次数大于 $1$ 的两张表。每行的位串先列左表的记录，再列右表的记录。位值 $1$ 表示该行含有相应记录。高次数的各行另列开始适用的次数。次数为 $1$ 的表须含全一行，高次数的表须含从次数 $2$ 起适用的全一行。这两行对应空截断。核验器再检查各位置分别选取适用行后，按同一个头部要求向前计算一层所得的行仍在相应表中。最后核对次数为 $1$ 的每一行，只要含左根记录就必须含右根记录。
2. `refuted` 的证书给出一份有限检验，各分支可以在不同深度终止。左表在各展开位置给出合格的填写。右表在未展开的位置不拒绝任何记录，再从这些位置起逐层向根核对所列的拒绝记录。若某输入被拒绝，则它的每一份合法输出都至少有一个位置将被拒绝的记录传给后继。没有合法输出时也满足这个条件。根处须拒绝右根记录。在次数为 $r$ 的未展开位置，接入首轴为 $r+N+1$、步长为 $1$ 的左侧尾谱。两表使用同一份谱。取原有限检验的最大高度为深度，左表仍有填写，右表已经在有限检验中拒绝根记录。`separate` 分别重放左表的完整见证和右表的删除记录。

**例　第二轴最深靶面上的分离。** 将下列稿件保存为 `pair.shir`。

```shir
faceComparison
left
  cell e : e -> e
  cell p : e -> e
  cell x : p -> e
  identity(e) == e
  compose(p, e) == e
  root e @1 e at e via p
right
  cell e : e -> e
  cell p : e -> e
  identity(e) == e
  compose(p, e) == e
  root e @1 e at e via p
```

根项 $e\circ_1e$ 没有对应的复合记录。在两表中都有 $R(e)=\{e\}$，故
$$
 D(e\circ_1e)=\Phi(\{e\},\{e\})=\varnothing .
$$
根的输入为 $\mathsf T(1,e)$。分离谱在根处只用左侧第二轴。取候选原值 $p$，有 $sp=tp=e$ 和 $M(p,e)=J(e)=e$。在最深靶面位置接右侧第一轴，其余两个位置在这份有限检验中不再展开。

1. 左表有 $sx=p,\ tx=e$，所以 $e\in R(p)$。最深靶面可传原值 $p$ 的 $\mathsf C$ 记录，因为 $sp=tp=e$ 且 $J(e)=e\in D(p)$。在后继取候选 $e$，由 $M(p,e)=J(e)$ 得到右侧第一轴的填写。
2. 在右表中，$R(e)=\{e\},\ R(p)=\{p\}$。对任意正规式 $z$，若 $D(z)$ 非空，则 $z$ 是原值。事实上，提升和高轴复合的 $D$ 都为空。若第一轴复合的 $D$ 非空，则两个输入的 $D$ 都非空，按输入的构造归纳，两者都是原值。唯一可用的表项是 $M(p,e)=e$，这对输入在正规化时已经返回原值 $e$。所以最深靶面能传且允许接第一轴的记录只有 $e$ 的 $\mathsf C$ 记录。右侧第一轴要求有 $M(e,b)$ 的记录，右表中没有这样的 $b$。

两表共有 $N=3+2=5$ 个原值。根的顶位置和源面位置分别收到次数 $2$ 和 $1$，右侧第一轴的顶位置收到次数 $1$。三处的尾谱分别从轴号 $2+5+1=8$、$1+5+1=7$ 和 $1+5+1=7$ 开始。取深度 $2$ 的截断时，根的顶位置和源面位置都取相应尾谱的第一个头部。执行下列命令，得到分离深度 $2$。两份导出的稿件具有相同的后继表和尾谱。左表回放返回 `proved`，右表回放返回 `insufficient`。

```sh
node scripts/shirlean.mjs check pair.shir --out pair.json
node scripts/shirlean.mjs replay pair.json --source pair.shir
node scripts/shirlean.mjs separate pair.json --source pair.shir --out split
node scripts/shirlean.mjs replay split-left.json --source split-left.shir
node scripts/shirlean.mjs replay split-right.json --source split-right.shir
```

### 传递完整填写所需的预读层数

**定义　共同初段。** 一份输入 $P$ 包含逆谱及其在左表上的完整填写。对自然数 $d$，记 $P\sim_d P'$ 表示两份输入在长度不超过 $d$ 的地址上有相同的合法地址、头部要求、输入记录、各组候选及各位置的输出。对右表资料也用这个记号。关系 $\sim_0$ 比较根处的全部资料。

**定义　统一的预读上界。** 若对每一族给定的输入 $(P_i)$，都能在右表上给出同一指标族的资料 $(Q_i)$，其中 $Q_i$ 与 $P_i$ 的逆谱相同，且对任意两项 $i,j$ 及每个自然数 $d$ 都有
$$
 P_i\sim_{d+m}P_j\quad\Longrightarrow\quad Q_i\sim_d Q_j,
$$
则称自然数 $m$ 为统一的预读上界。有限深度的比较逐次判定每个截断能否实现。预读上界还约束不同输入所对应的右表填写。

**规则　排除统一上界。** `obstruction` 查找一张有限表，每行有正整数秩、一个左表输入记录和若干列需要排除的右表输入记录。各行的列数相同。指定根行的左表输入必须是左根记录，且至少有一列排除右根记录。每行同时给出以下资料。

1. 一个有限检验及其左表填写。在各个未展开的位置，每列可以取空集，或引用一行秩更低的记录，取所引行各列的并作为该列排除的范围。
2. 一个头部及其左表填写。在每个位置上，所有列共同取空集，或共同引用同一行同秩的记录，分别取与原列同号的列作为排除范围。

两项都要逐位置检查所引行的左表输入，并在各列核对右表的拒绝条件。搜索上界只限制寻找证书的过程。通过重放后，`judgment` 为 `face-delay`，`status` 为 `refuted`，`answer` 为 `unbounded`。此处证伪的是统一上界的存在性。

**例　有限深度互相包含而预读层数无界。** 将下列稿件保存为 `delay.shir`。

```shir
faceComparison
left
  cell e : e -> e
  cell x : e -> e
  cell z : e -> e
  cell w : z -> e
  cell v : e -> e
  cell a : v -> e
  cell b : e -> v
  cell c : e -> v
  cell u : v -> v
  identity(e) == e
  identity(v) == u
  compose(e, e) == e
  compose(v, x) == v
  compose(a, b) == v
  compose(c, a) == u
  compose(a, c) == z
  compose(v, v) == e
  compose(e, v) == e
  root x at e via e
right
  cell e : e -> e
  cell x : e -> e
  cell z : e -> e
  cell w : z -> e
  cell v0 : e -> e
  cell a0 : v0 -> e
  cell b0 : e -> v0
  cell c0 : e -> v0
  cell u0 : v0 -> v0
  cell v1 : e -> e
  cell a1 : v1 -> e
  cell b1 : e -> v1
  cell c1 : e -> v1
  cell u1 : v1 -> v1
  identity(e) == e
  identity(v0) == u0
  identity(v1) == u1
  compose(e, e) == e
  compose(v0, x) == v0
  compose(a0, b0) == v0
  compose(c0, a0) == u0
  compose(a0, c0) == z
  compose(v0, v0) == e
  compose(v1, x) == v1
  compose(a1, b1) == v1
  compose(c1, a1) == u1
  compose(v1, v1) == e
  compose(e, v1) == e
  root x at e via e
```

在两种比较方向上，`check` 都返回 `proved`。对原方向运行以下命令。

```sh
node scripts/shirlean.mjs obstruction delay.shir --max-axis 2 --width 1
node scripts/shirlean.mjs obstruction delay.shir --max-axis 2 --width 2 --out delay.json
node scripts/shirlean.mjs replay delay.json --source delay.shir
```

第一条命令只查一列，返回 `undetermined`。第二条命令允许两列，得到五行证书。工作台可直接重放一份五行证书，也可按给定上界另行查找。

**例　长度为三的地址。** 在“九个原值到十四个原值”的例稿中取高度 $4$，依次打开两表的四份填写。根处只用左侧第一轴，随后两层只用右侧第一轴。第四层的两侧共用候选，左侧用第一轴，右侧分别用第一轴和第二轴。沿 `read [left(0), right(0), right(0)]` 得到下表。

| 第四层右侧的轴号 | 九值表的候选 | 十四值表的候选 |
| --- | --- | --- |
| $1$ | $v,b,b,c$ | $v_0,b_0,b_0,c_0$ |
| $2$ | $v,b,b,c$ | $v_1,b_1,b_1,c_1$ |

在十四值表中，根候选的下标由第四层右侧的轴号决定。具体计算如下。

1. 记 $E=\{e,v_0,v_1\}$，$i=0,1$。由 $a_i,b_i,w$ 的源、靶以及传递性，得到 $E\times E$ 和 $\{z\}\times E$ 中的全部可达对。加入所有 $(y,y)$ 后，所得关系对传递和第一轴复合都封闭。事实上，从 $z$ 出发只能到达 $z$ 或 $E$ 中的值，从 $E$ 出发只能到达 $E$ 中的值，其余各值只能到达本身。复合表的输出若为 $z$ 或 $u_i$，则两个输入都只与自身有关，故对应的另一表项必与原表项相同。其余输出都在 $E$ 中。这就确定了 $R$。
2. 对非原值正规式，若 $D$ 非空，则最外层是第一轴复合。按 $\Phi$ 的定义，参与取并的各项只能为 $E,\{z\}\cup E,\{u_i\}$。因此 $a_i,b_i,c_i,x,w$ 只能分别从这些原值本身到达。若并中含 $z$，两个输入就只能是 $a_0,c_0$。若含 $u_i$，两个输入就只能是 $c_i,a_i$。这两种复合在正规化时都已返回原值，所以非原值正规式的非空 $D$ 只能是 $E$。对任意正规式 $z'$ 和 $y\in D(z')$，按 $z'$ 的构造归纳有 $sy=sz',\ ty=tz'$。原值的情形由第 1 步所列各对的两面相同得到。若 $z'=u\circ_1 v$，按 $\Phi$ 的定义有 $b\in D(u),a\in D(v)$ 使 $y\in R(M(b,a))$。由第 1 步、复合表的两面等式和归纳假设，
   $$
     sy=sM(b,a)=sa=sv=sz',\qquad
     ty=tM(b,a)=tb=tu=tz'.
   $$
   提升和高轴复合的 $D$ 为空。由于 $e\in E$，非原值正规式的 $D$ 非空时两面都是 $e$。
3. 前三层的后继都要用第一轴，故由第一轴规则，前三层都必须向顶位置传 $\mathsf C$ 记录。根处以 $x$ 为第二个输入的复合只有 $M(v_i,x)=v_i$。顶位置传出的记录须以 $v_i,e$ 为源、靶。由第 2 步和取面表，只能传 $\mathsf C_{a_i}$。
4. 主胞记录为 $\mathsf C_{a_i}$ 时，候选的源、靶为 $e,v_i$，只能取 $b_i$ 或 $c_i$。在中间两层，取 $c_i$ 时只有 $M(a_0,c_0)=z$ 可用，传出的 $\mathsf C$ 记录只能是 $\mathsf C_w$。表中没有以 $w$ 为输入的复合，$R(w)=\{w\}$，下一层无法用第一轴。故中间两层都取 $b_i$，由 $M(a_i,b_i)=v_i$ 仍传 $\mathsf C_{a_i}$。
5. 第四层左侧第一轴要求 $J(v_i)=u_i$，只有 $M(c_i,a_i)=u_i$ 可以满足这个要求。共用候选时，右侧第一轴要求 $M(a_i,c_i)$ 有记录且其输出可达 $e$，只有 $i=0$ 的表项满足。右侧第二轴则要求 $M(e,v_i)=e$，只有 $i=1$ 的表项满足。因此两份右表填写的根候选分别只能是 $v_0$ 和 $v_1$。

两份左表输入在长度不超过 $2$ 的地址上一致。若 $m\le2$，取 $d=0$，共同初段条件要求两份右表填写在根处也一致，与第 5 步矛盾。两份左表输入首次在长度 $3$ 处有别，故对这两项取 $m=3$ 就足够。对全部自然数 $m$ 的反证由上一例的证书给出。

**约定　例稿的计算范围。** 高度输入框接受 $2$ 至 $1000$ 的整数。高度增加时，状态数和读取地址的长度同时增加。四份例稿都受每篇 $1000$ 行的上限及各阶段工作量限制。

**例　工作量上限与行数上限。** 高度为 $566$ 时，四份例稿按默认预算都能核验。高度为 $567$ 时，十四值表中末层用右侧第二轴的例稿有 $601$ 行。按默认预算检查返回 `exhausted`，在命令行加 `--work 8000000` 后返回 `proved`。高度为 $1000$ 时，该例稿需要 $1034$ 行，超出工作台的单篇行数上限。

**约定　未取得证书时的结果。** `--max-axis` 限制搜索使用的最大轴号，`--width` 指定列数，默认值都是 $2$。`undetermined` 表示在当前搜索范围内没有找到证书。超出工作量或容量限制时返回 `exhausted`。原稿或证书不合法时返回 `invalid`，工具不适用于所给问题时返回 `unsupported`，内部错误返回 `error`。工作台在层数搜索未取得证书时保留已经核验的有限深度比较，并标明可导出证书所对应的问题。

## 周期提升表与逆谱族

在「文件」中选「新建逐位置逆谱族的包含」。生成的稿件只含一道问题。第一行指定左表和右表，接着依次写两表。

```shir
orbit full Sparse <= Empty

table Sparse closed {
    phase 2
    rank 0
    row 0 = [1]
    row 1 = [2]
    row 2 = []
}

table Empty closed {
    phase 0
    rank 0
    row 0 = []
}
```

每张表的行号从零起连续编号，行数就是周期。每行按严格递增次序列出该相位已有平方的正轴号。空行写作 `[]`。`closed` 要求平方对取面闭合。某行给出第 `k` 轴且 `k > 1` 时，前一行必须有第 `k − 1` 轴。第零行的前一行是末行。例如，把 `row 1 = [2]` 改成 `row 1 = [3]` 后，检查会定位到 `3`，指出第零行缺第二轴。`phase` 是根相位，`rank` 是非负的根返回参数。这两项随表给出。

按 `Ctrl + Enter` 后，「判断」先列两表的根资料。每行从第一轴起连续出现的轴号构成初段。`Sparse` 的初段长度依次为 1、0、0。点平方记录的原行号可以回到源码。「呈示与各行」逐行说明初段长度及首个缺失的轴号。「依据」列出原表及本次所用的判据。

- `orbit full Sparse <= Empty` 判断左表强制的每个逐位置逆谱是否都由右表强制。同一层各位置可以取不同的轴号。这一例的包含不成立。分离谱在根取第三轴，在顶位置取第四轴，在其余位置按左表的最小可用轴延长。
- 将首行换成 `orbit ordinary Sparse <= Empty`，或选「新建普通轴列族的包含」。普通轴列在同一层各处采用相同的轴号。`Sparse` 的第一相位缺第一轴平方，因而普通轴列族为空，包含成立。两张表的平方记录与上一例相同。
- 非空左族的包含成立时，检查器核对根限制，并按两周期的最大公因数对相位与根相位之差取余。「初段长度的界」列出每一类的左表最大值、证书界和右表最小值，三者依次不减。

选「新建逐位置逆谱的最小根轴号」。这份稿件只取一张表。

```shir
orbit minimum Sparse

table Sparse closed {
    phase 1
    rank 2
    row 0 = [1]
    row 1 = [2]
    row 2 = []
}
```

从 `rank` 起逐一取整数 `j`，按周期考察相位 `phase − j`。本例在 `j` 为 2、3、4 时依次到达相位 2、1、0，直到相位 0 才有第一轴平方。有效返回参数为 4，最小根轴号为 5。经过一个周期仍找不到第一轴平方时，逐位置逆谱族为空。

选「新建差分最终周期轴列的判定」。这份稿件在表后另给一条普通轴列。

```shir
orbit member Dense

table Dense closed {
    phase 0
    rank 0
    row 0 = [1, 2]
}

sequence {
    prefix [4]
    block [4]
    step 1
}
```

层号从零起。先读前段 `prefix`，再读原块 `block`。每重复一次块，块内每一项都增加 `step`。前段可空，块至少有一项，两者都按原顺序保留重复项。`step` 可以为零。本例从 4、4、5、6 开始，随后逐层加一，属于 `Dense` 强制的普通轴列族。把块改成 `[4, 5]`，每两层只增加一，增速不足，结论改为「不属于该族」。在「给定轴列」输入层号可查对应轴号，判定依据覆盖前段和整个无限尾段。

四类问题都使用 `.shir` 源码与 JSON 证书。`--json` 返回的 `ok` 表示核验是否通过。核验通过时，`answer` 为 `yes` 或 `no`，`status` 相应为 `proved` 或 `refuted`。在 `minimum` 中，`yes` 表示谱族非空，`orbit.summary.A.minimum` 是最小根轴号的十进制字符串。`no` 表示谱族为空，该字段为 `null`。语法错误、超限和证书不符都没有 `answer`。

「打开源码或证书」按证书随附的原文回放。「用文件核对当前稿」按编辑器中的源码回放。取面闭合、根资料和初段之外的平方记录都要重新核对。只改空格或注释后，须对改过的源码重新检查。将导出的源码保存为 `orbit.shir` 后，可在项目根目录执行以下命令。

```powershell
node scripts/shirlean.mjs check orbit.shir --out orbit.json
node scripts/shirlean.mjs replay orbit.json --source orbit.shir --json
node scripts/shirlean.mjs audit orbit.shir
node scripts/shirlean.mjs format orbit.shir --out formatted-orbit.shir
```

## 保存和回放

- 编辑时保存在本机当前浏览器、当前工作台地址的本地存储中。切换电脑、浏览器或端口前，用 `Ctrl + S` 导出 UTF-8 源码。
- `Ctrl + /` 注释或取消注释，`Tab` 插入缩进，`Ctrl + Enter` 检查。修改源码会撤下旧结论。
- 「文件 → 导出证书」保存带原文的 JSON。「回放」重新核对当前证书。「用文件核对当前稿」还要求所选证书与编辑器原文完全一致。
- 回放带地址的 `coinduct` 总证书时，先核验原文和全部局部推导，再重算指定地址的头部。所存头部须与新版或旧版的重算结果完全相同。旧版以规则的 `main` 代入实参后的项为主胞，其余字段与新版相同。回放返回新版头部和新版证书，保留所给证书。单项校验 `verifyCoReading` 只接受新版头部。
- 「另存为代码稿」按语法树将支持的旧式记号转成代码，新稿单独检查。原稿和旧证书保留原来的对应关系。

在项目根目录运行以下命令即可使用同一套规则。命令行只需要 Node.js，`--out` 只新建文件。

```powershell
node scripts/shirlean.mjs examples
node scripts/shirlean.mjs check examples/shirlean/FirstSteps.shir
node scripts/shirlean.mjs example def --out example.shir
node scripts/shirlean.mjs audit example.shir
node scripts/shirlean.mjs check example.shir --out proof.json
node scripts/shirlean.mjs replay proof.json --source example.shir
node scripts/shirlean.mjs format example.shir --out formatted.shir
node scripts/shirlean.mjs check src/shiros/apps/web/shirlean/ArrowCells.shir
```

`check` 和 `replay` 可加 `--json` 取逐行报告。`audit` 重新检查原稿，成功时加 `--json` 可取各块的依据清单。文件名 `-` 指标准输入。退出码 `0` 表示检查或命令成功，`1` 表示源码或证书未通过，`2` 表示资源超限、尚未判定、规则无法表达、文件或用法问题。读源码时使用 UTF-8，移除文件头的 BOM 并把换行统一为 LF。验证比较规范化后的原文，包括空格和注释。

## 内核的责任范围

1. 书稿 1.1.1–24 与 1.4.4 的相关规则给出名字、取面、恒等提升、有限轴复合、呈示和代换。[syntax.mjs](../src/shiros/apps/web/shirlean/syntax.mjs) 负责读入语法。[elaborate.mjs](../src/shiros/apps/web/shirlean/elaborate.mjs) 按顺序检查作用域和形成条件。[proof.mjs](../src/shiros/apps/web/shirlean/proof.mjs) 检查显式证明。
2. 书稿 1.1.262–268 的有限表由 [core.mjs](../src/shiros/apps/web/shirlean/core.mjs) 生成。[search.mjs](../src/shiros/apps/web/shirlean/search.mjs) 负责寻找证据。[kernel.mjs](../src/shiros/apps/web/shirlean/kernel.mjs) 独立核对每条同余或平行指令，检查前提、方向、轴数及末项。证书回放不运行搜索。显式证明由源码自身提供，证书另行记录其中的自动判断。
3. 分离证书给出一个有限**部分**结构。逐项核对球状律、已指定的提升与复合、全部条件及目标的不同取值。[extension.mjs](../src/shiros/apps/web/shirlean/extension.mjs) 按需计算 1.1.267 的有限扩张步骤。回放原证书时若有缺项，就会拒绝该证书。从任意有限表到完整模型的一般元证明仍由书稿给出。
4. [tree.mjs](../src/shiros/apps/web/shirlean/tree.mjs) 按 1.1.34、1.1.45、1.1.61–64 检查比较筒和有限状态逆树。筒与状态表中的轴号是具体索引。有限表的展开给出一类无穷见证。任意无穷树的存在性或排除还需另外证明。
5. [ruler.mjs](../src/shiros/apps/web/shirlean/ruler.mjs) 核对轴距通式的层次和伸长条件。[varying.mjs](../src/shiros/apps/web/shirlean/varying.mjs) 与 [scan.mjs](../src/shiros/apps/web/shirlean/scan.mjs) 分别重建层次序与固定呈示上的参数分区。[arrow-kernel.mjs](../src/shiros/apps/web/shirlean/arrow-kernel.mjs) 对正例逐步构项，对负例核查部分模型及封闭关系。[fill.mjs](../src/shiros/apps/web/shirlean/fill.mjs) 检查联立填写。
6. 专项核验页有各自的数学输入和复算规则。点开页面、运行一次数值核算、将生成的源码交箭胞检查器核验，三者的证据不同。各类算法的一般正确性证明见书稿相应条目。

7. [replay.mjs](../src/shiros/apps/web/shirlean/replay.mjs) 根据原文选择核验入口。[co-program.mjs](../src/shiros/apps/web/shirlean/co-program.mjs) 先检查前缀证明，再核对谱表、规则、输入图或轴列的专用证书。所有递归位置都要与本行的协调胞相合。有限图、规则表和地址记录的一般可靠性论证见 SM112–116、SM120。

8. [orbit-source.mjs](../src/shiros/apps/web/shirlean/orbit-source.mjs) 检查周期提升表和问题的写法。[orbit.mjs](../src/shiros/apps/web/shirlean/orbit.mjs) 生成证据。[orbit-verify.mjs](../src/shiros/apps/web/shirlean/orbit-verify.mjs) 按 SM114.16–21 的判据核对证据，回放只加载核验所需的模块。输入轴号、返回参数和步长都在 JavaScript 安全整数范围内，导出的最小根轴号等计算结果可超过此范围。每次求解和独立核验各有 2,000,000 个工作单位。

9. [orbit-input-source.mjs](../src/shiros/apps/web/shirlean/orbit-input-source.mjs) 读取有限表和根项。[orbit-input.mjs](../src/shiros/apps/web/shirlean/orbit-input.mjs) 计算提升圈、各子项的相位和首次返回次数。[orbit-input-verify.mjs](../src/shiros/apps/web/shirlean/orbit-input-verify.mjs) 从原表和项表独立重算，再核验周期提升表的证据。项表最多 48,000 项。各项的首次返回次数须在非负安全整数范围内。提取和周期表判定各有 2,000,000 个工作单位，复核时重新计数。

10. [orbit-presentation-source.mjs](../src/shiros/apps/web/shirlean/orbit-presentation-source.mjs) 读取有序呈示。[orbit-presentation.mjs](../src/shiros/apps/web/shirlean/orbit-presentation.mjs) 生成完整替换或失败证据。[orbit-presentation-verify.mjs](../src/shiros/apps/web/shirlean/orbit-presentation-verify.mjs) 依次检验声明，重建有限片段、运算记录和提升圈，核验每一侧的证据。需要判定根项时，由核验器重建代换后的问题，再调用有限表核验器。原项深度至多 512，复合轴号至多 8192，每次构造的有限片段至多 5000 项。呈示核验与有限表核验各有 2,000,000 个工作单位。

11. [common-candidate-source.mjs](../src/shiros/apps/web/shirlean/common-candidate-source.mjs) 读取两份实树和地址。[common-candidate-input.mjs](../src/shiros/apps/web/shirlean/common-candidate-input.mjs) 从原文重建基本判断。[common-weak.mjs](../src/shiros/apps/web/shirlean/common-weak.mjs) 记录弱演算中的项及结构比较。[common-replay.mjs](../src/shiros/apps/web/shirlean/common-replay.mjs) 独立重算指定地址和项表，随后由有限记录核验器核对所用指标的准入证书。分层演算另由 [common-graded-ground.mjs](../src/shiros/apps/web/shirlean/common-graded-ground.mjs) 复核基本推导的层号。

检查器本身仍须接受代码审查。现有测试覆盖了具体推导、分离表、证书损坏、旧记号转写、有限见证图、地址读取和工作台交互。测试不能替代对检查器正确性的普遍证明。

单稿上限为 65,536 个 UTF-16 码元、1,000 行、12,000 个词法单元。基本项中的具体复合轴号至多 128，比较筒阶数至多 12，每张逆树表至多 64 个状态。其它工作量上限见 `LIMITS`。达到上限或超时会单独报告，不会生成否定结论。

```powershell
node --test (Get-ChildItem -LiteralPath tests -File -Filter 'shirlean*.test.mjs').FullName
python -m pytest tests/test_shirlean_launcher.py tests/test_shirlean_workbench_ui.py tests/test_shirlean_math_ui.py
```

## 逐行推导与独立回放

工作台保留“检查”按钮。选择稿件标题旁的“逐行推导”，可把当前稿的基本判断列在“判断”和“呈示与各行”中。选取 K 编号可查看前提，选取 L 编号可回到原稿。“依据”按作用域显示全部声明条件、实际核过的规则和书稿条目。文件菜单中有五份逐行推导例稿。

在“文件”菜单选“导出证书 .json”保存完整记录。“导出逐行记录 .txt”列出便于阅读的推导。证书须与独立原稿一并核对。先打开对应的 `.shir` 文件，再选“用文件核对当前稿…”。“回放”复核当前通过的证书。编辑原稿会清除旧的核验结果。要改用普通证书，可先选“检查”。

```shir
let a, b = cells()
assume a == b
prove b == a by symm(given(a, b))
```

将这三行保存为 `example.shir`。第 1 行按先后次序引入两个新名字。第 2 行在原表中核对两个名字都已形成，再加入同余条件。第 3 行引用该条件，应用对称性。逐行证书将这三行展开成 11 个基本判断。K1 是空表合法，K11 是最后的同余。

```sh
node scripts/shirlean.mjs check example.shir --lines --out proof.json
node scripts/shirlean.mjs audit example.shir --lines
node scripts/shirlean.mjs replay proof.json --lines --source example.shir
```

`check` 和 `replay` 加 `--json` 可输出核验报告和证书，`audit --json` 只列依据。证书带有原稿全文，比较时保留空白和注释。命令行和工作台读取 UTF-8 原稿时去掉一个开头的字节次序标记，把 CRLF 和 CR 换为 LF。证书文本按原样核验，允许一个开头的字节次序标记，拒绝重复字段和带小数点、指数或符号的整数。模块接口直接按传入的字符串比较。

### 记录的读法

逐字项 `τ` 和声明表 `Γ` 从 0 编号，判断 `K` 从 1 编号。每个判断列出规则、声明表、实例参数、前提行号和结论。每个前提都按同一个实例核对，行号严格小于当前行号。几处前提可以引用同一行。合法、形成、同余三种判断分别写作 `ok(Γ)`、`Γ ⊢ x ↓` 和 `Γ ⊢ x ≡ y`。空表规则没有参数，也没有前提。新声明只能使用先前的表。沿声明表弱化时，每次通过一条声明。

源稿中的 `arrow(u, v)` 先核对端点，再扩张名字和两道取面条件。`bridge(u, v)` 还须事先证明端点平行。`let` 给已有项起别名。`compose(y, x, axis=0)` 先在该处的表中核对 `y == x`，消去零阶复合后以 `x` 继续推导。零阶平行和零阶反向不在逐行入口的范围内。正轴复合分别核对两个输入的形成及接合。

逐行入口受理基本声明、项、局部定义、定理、手写同余推导、基础库 `ArrowCells`、有限比较筒和已有的 `compare`、`separate`。定理的实参逐项填写，定理中的条件在调用处重新核对。对分离结论，另行检查当时的声明表、有限部分表与赋值。两个项在该表中取值不同，按书稿推论“有限部分表中的分离”，可判定原呈示中没有所求同余。后加的条件可能使两项同余。分离表不能充当基本判断的前提。逆树、参数族、填写、寻箭和各专用文件继续使用原入口。

### 状态和限额

生成和重放成功分别标为 `derived`、`verified`。`invalid` 指输入或证书有误，`unproved` 指要求的判断没有通过，`unsupported` 指超出逐行入口的规则范围。`exhausted` 指达到限额，`error` 指核验过程发生错误。这五种状态都不签发证书。命令行成功返回 0，`invalid` 和 `unproved` 返回 1，另三种状态及命令行用法错误返回 2。

默认逐行工作量为 800 万。可用 `--work N` 指定 1 至 1 亿的整数。生成阶段和独立重放分别计量，外部记录的读取另计同一上限。原检查程序的各项限额仍然有效。未压缩的逐行记录至多有 68 000 个基本判断、96 000 个逐字项、60 000 个待核位置，证书至多 8 MiB。原稿仍受 65 536 个码元、1 000 行及轴号 128 的上限约束。工作台单次运行限时 20 秒。可读文本限 16 777 216 个码元，文本过长时可保留完整的 JSON 证书。

## 逐行证书中的连续弱化

“压缩推导”逐步核验每个判断，将同一条声明链上的连续弱化合在一条记录中。

在工作台中选择“压缩推导”，可用“展开判断号”填写正整数，再点“定位判断”。记录号 `R` 和判断号 `K` 都从 1 开始。记录合并后，前提按钮仍指向展开后的实际判断。“前一步”和“后一步”逐次通过一项声明。两端的判断号可直接定位到本段的首步和末步。点 `L` 后的行号可回到原稿，点 `Γ` 后的表号可核对该步所用的声明表。

“导出证书”保存完整的压缩记录。“导出逐行记录”保存含起止判断号的可读文本。核对已保存的证书时，先打开原稿，再选“用文件核对当前稿”。若刚在同一稿上核对了另一种逐行格式，先点“检查”恢复普通入口，再按文件格式读入。原稿、格式或内层记录不符时，回放失败。

```sh
node scripts/shirlean.mjs example PackedRun --out packed.shir
node scripts/shirlean.mjs check packed.shir --lines --compact --out packed.json --step 100000
node scripts/shirlean.mjs replay packed.json --lines --compact --source packed.shir --step 100000 --json
node scripts/shirlean.mjs audit packed.shir --lines --compact
```

`--step N` 在核对整份记录后，单列第 `N` 个基本判断及其直接前提。使用 `--json` 时，`step.raw` 是该步的规则名、表号、实例参数、前提判断号列和结论，`step.premises` 逐项列出直接前提。`step.record` 是对应的记录号。`first` 和 `last` 是该记录的首末判断号。超出判断号范围时报告 `range`。省去 `--step` 后，`--json` 同时给出全部证书。`--out` 新建的文件只保存证书。

书例 `PackedRun` 有 9 400 条记录，展开为 124 279 个判断，另有一张分离表。第 100 000 个判断属于原稿第 325 行的第 5 125 条记录。这条记录从第 99 924 个判断排至第 100 143 个判断。第 100 000 步把第 99 999 步的同余从表 `Γ367` 弱化到表 `Γ368`。另一个前提是第 5 356 步给出的 `Γ368` 合法。

### 记录、展开与上限

`--lines` 选用 `shirlean.lines/3`。`--lines --compact` 选用 `shirlean.lines/4`。二者接受相同的原稿语法和规则。压缩格式的 `steps` 数组每项是一条存储记录，`rows` 每段的截止号和所引记录号均按此数组计算，同余分离仍单列。除连续弱化外，每条记录恰有一个判断。连续弱化有两个前提记录，分别给出起始判断和终表的合法性。起表与终表须处于同一个作用域，沿声明表的前缀关系相隔至少两项。任一步的第二前提由该步实际经过的声明表确定。第一步引用起始判断，以后各步引用紧邻的前一步。内部判断如需另作引用，须在此处结束一条记录。

`lineProof.steps` 统计展开后的判断，`records` 统计存储记录，`spans` 统计连续弱化记录，`withinSpans` 统计连续弱化所含的全部判断。压缩格式的 68 000 条上限按存储记录计算。核验仍逐个处理全部判断，每个内部判断均计入工作量。逐字项、待核位置、原稿、证书和运行时间的上限沿用逐行入口的规定。工作量或容量不足时报告 `exhausted`。

## 取面约化的步数

命令行选项 `--reduction` 判定给定项是否存在指定步数的完整约化列。请求文件是含有 `templates`、`term`、`d` 和 `steps` 四个字段的 JSON 对象。

**定义　端点与项的编码**　设 $a$ 是唯一的名字，$B(v,u)=v\circ_1u$。端点 $U$ 由 $a$ 和 $B$ 有限次生成。`templates` 按顺序列出允许的端点，编号从 $0$ 开始。项的构造还允许 $A_U(z)=s(\kappa_{\Gamma;U,U}(z))$，其中 $\Gamma$ 给出 $a$ 和 $sa\equiv ta$。`term` 是待约化的项。

|构造|JSON 编码|
|---|---|
|名字 $a$|`"a"`|
|二元复合 $B(v,u)$|`[v,u]`|
|编号为 $j$ 的端点所确定的 $A_U(z)$|`{"source":j,"input":z}`|

**规则　一步约化**　在当前项中选定一处 $A_U(z)$，将 $U$ 中的每一处 $a$ 同时替换为 $z$，再将所得的项代入选定的位置。地址 `[]` 表示根。在 $B(v,u)$ 中，`1` 指向 $v$，`2` 指向 $u$。在 $A_U(z)$ 中，`1,1` 依次经过源算子和比较符号，到达 $z$。完整约化列的末项不含 $A_U$。`steps` 给出所要求的约化次数，允许取 $0$。

**判定条件**　`d` 是正整数。记 $m(U)$ 为 $U$ 中 $a$ 的出现次数。自动构造要求每个端点满足 $m(U)\in\{1,1+d\}$。在此条件下，最少步数 $L$ 和最多步数 $H$ 满足

$$
\begin{aligned}
L(a)&=H(a)=0,\\
L(B(v,u))&=L(v)+L(u),& H(B(v,u))&=H(v)+H(u),\\
L(A_U(z))&=1+L(z),& H(A_U(z))&=1+m(U)H(z).
\end{aligned}
$$

指定步数 $n$ 可实现当且仅当 $L\le n\le H$ 且 $d$ 整除 $n-L$。`route` 证书的 `data` 按执行次序列出全部地址。核验器逐步在当前项中替换指定位置，检查末项是否已经完全约化，再与原项直接展开所得的结果逐处比较。手写地址列也可以用于 $m(U)$ 不满足上述条件的端点表。

`excluded` 证书的 `data` 给出十进制字符串 `lower`、`upper` 和排除理由 `reason`。核验器对原项中每一处 $A_U$ 计数一次得到 $L$。在该处将严格包含它的各个 $A_V$ 的 $m(V)$ 相乘，空积取 $1$。所有位置的乘积之和给出 $H$。根为 $B$ 时两边的贡献相加，根为 $A_U$ 时根本身贡献 $1$，输入中的每项贡献都乘以 $m(U)$，这就给出上式中 $H$ 的递推关系。`below` 表示 $n<L$，`above` 表示 $n>H$，`gap` 表示 $L\le n\le H$ 且 $d$ 不整除 $n-L$。

**例　同一项的两条完整约化列**　文件 `reduction.json` 的内容为

```json
{"d":1,"templates":[["a","a"]],"term":{"source":0,"input":{"source":0,"input":"a"}},"steps":3}
```

端点为 $U=B(a,a)$。原项 $A_U(A_U(a))$ 的步数下界为 $1+1=2$，上界为 $1+2\cdot1=3$。地址列 `[[],[1],[2]]` 先约化根，再依次约化两个输入。将 `steps` 改为 $2$ 时，地址列为 `[[1,1],[]]`。两条约化列的末项都是 $B(B(a,a),B(a,a))$。

```sh
node scripts/shirlean.mjs check reduction.json --reduction --out route.json --json
node scripts/shirlean.mjs replay route.json --reduction --source reduction.json --json
```

**例　区间内缺少的步数**　取 $U=B(B(a,a),a)$、$d=2$ 和 $A_U(A_U(A_U(a)))$。下界为 $3$，上界为 $1+3(1+3)=13$。可实现的步数为 $3,5,7,9,11,13$。当 `steps` 为 $4$ 时，$4-3=1$ 不能被 $2$ 整除，排除理由为 `gap`。

**文件和结果**　`--out` 新建证书文件。证书有 `format`、`source`、`kind`、`data` 四个字段，格式名为 `shirlean.reduction/1`。`replay` 需要用 `--source` 另给原稿，连同空白和文件开头的字节顺序标记逐字核对。核验通过时，`ok` 为 `true`，`status` 以 `proved` 和 `refuted` 分别表示指定步数存在和不存在。`unsupported` 表示自动判定条件不满足，`invalid` 表示输入或证书有误，`exhausted` 表示资源上限已达到，`error` 表示程序未能完成核验。

原稿和证书各限 8 MiB，使用 UTF-8。JSON 根的深度为 $0$，最大深度为 $26$，每个文件至多含 1 400 010 个 JSON 值。整数的绝对值至多为 $2^{53}-1$，禁止重复字段、负零、小数和指数写法。端点表和原项合计至多 100 000 个构造节点，逐步重放时每一项至多 100 000 个节点、2 048 层。约化列至多 100 000 步，地址中的数字合计至多 2 000 000 个。生成与重放各有 8 000 000 次计数操作的上限。`--work N` 可以调低各自的上限。

### 混合端点的指定步数

`--reduction --forest` 使用同一请求格式，允许各个端点的名字出现次数取任意正整数。字段 `d` 仍须为正整数。森林算法只依据端点表、原项和指定步数判定。

**构造　按位置列出后继**　用有序森林记录每一处可以约化的 $A_U(z)$。名字对应空森林。$B(v,u)$ 对应两个输入的森林依次连接。$A_U(z)$ 对应一棵根标记为 $m(U)$ 的树，根的子森林由 $z$ 给出。先访问第一棵树的根，再依次访问它的子森林和其余各树。在标记为 $m$ 的位置约化一次，就把该处的树替换成它的子森林顺序连接 $m$ 次所得的森林。

**证书**　正证书沿用 `shirlean.reduction/1` 的 `route` 格式，地址按原项逐步重放。否定证书的 `format` 是 `shirlean.forest/1`，`kind` 是 `blocked`，`source` 是原稿全文，`data` 是由行号列组成的数组。核验从第 $0$ 行的原项森林开始，依次读取各行。

1. 行对应已用步数与当前有序森林组成的有序对。首次遇到新的一对时，按遇到的次序从 $0$ 起连续编号。再次遇到同一对时，引用原行号。
2. 在指定步数之前，每一行按访问次序列出所有位置约化后的行号。即使两处约化给出相同的后继，两项也必须分别列出。空森林对应空行。
3. 到达指定步数时，森林必须非空，该行为空。若此时出现空森林，相应的路径就给出指定步数的完整约化列。核验器拒绝这份否定证书。全部行核验完毕后还要核对行数。

**例　两个位置给出同一后继**　将以下内容存为 `mixed.json`。

```json
{"d":1,"templates":[["a","a"],[["a","a"],"a"]],"term":[{"source":0,"input":"a"},{"source":0,"input":"a"}],"steps":3}
```

```sh
node scripts/shirlean.mjs check mixed.json --reduction --forest --out blocked.json --json
node scripts/shirlean.mjs replay blocked.json --source mixed.json --reduction --forest --json
```

初始森林有两棵单节点树，根标记都是 $2$。约化其中任一位置都只剩一棵单节点树，第二步得到空森林。第三步没有可供约化的位置。因此否定证书的 `data` 为 `[[1,1],[2],[]]`。把请求的 `steps` 改为 $2$ 后，正证书给出地址列 `[[1],[2]]`。

**资源上限**　森林搜索和否定证书核验各以 1 000 000 次计数操作为上限，`--work N` 可以调低这个数。请求至多 10 000 步，端点与原项合计至多 10 000 个节点。搜索还原正证书地址时，单项至多 10 000 个节点、512 层。每个森林至多 2 048 个节点，全表至多 4 096 行、32 768 个后继行号。搜索时存储的各行森林合计至多 500 000 个节点。正证书的独立重放沿用取面约化的地址核验规则。达到资源上限而未完成判定时报告 `exhausted`。
