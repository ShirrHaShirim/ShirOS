// Independent examples for File → New. The book catalogue stays unchanged.
export const orbitDrafts=[
  {mode:'full',title:'逐位置逆谱族的包含',source:`orbit full Sparse <= Empty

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
`},
  {mode:'ordinary',title:'普通轴列族的包含',source:`orbit ordinary Sparse <= Empty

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
`},
  {mode:'minimum',title:'逐位置逆谱的最小根轴号',source:`orbit minimum Sparse

table Sparse closed {
    phase 1
    rank 2
    row 0 = [1]
    row 1 = [2]
    row 2 = []
}
`},
  {mode:'member',title:'差分最终周期轴列的判定',source:`orbit member Dense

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
`}
];
