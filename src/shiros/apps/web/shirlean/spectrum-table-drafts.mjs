export const spectrumTableDrafts=[
  {
    "title": "末层有二也有一",
    "source": "spectrumTable exact k=1 candidates=1\nleft g=0 layer=0 [2]\nleft g=0 layer=0 [1]\n"
  },
  {
    "title": "相邻层缺少首位减一所得的行",
    "source": "spectrumTable exact k=2 candidates=1\nright g=0 layer=0 [6, 3, 3]\nright g=0 layer=1 [3]\n"
  },
  {
    "title": "非空末层表的共同补全",
    "source": "spectrumTable complete k=1 candidates=3\nleft g=0 layer=0 [2]\nright g=1 layer=0 [3]\nforbid right g=2 layer=0 [3]\n"
  },
  {
    "title": "由顶层补到末层",
    "source": "spectrumTable complete k=4 candidates=2\nleft g=0 layer=0 [7, 2, 5, 1, 3, 2, 6]\nright g=1 layer=3 [8]\nforbid left g=1 layer=3 [1]\n"
  },
  {
    "title": "由相邻层的行推出禁行",
    "source": "spectrumTable complete k=4 candidates=2\nleft g=0 layer=0 [7, 2, 5, 1, 3, 2, 6]\nright g=1 layer=3 [8]\nforbid right g=1 layer=3 [4]\n"
  }
]
