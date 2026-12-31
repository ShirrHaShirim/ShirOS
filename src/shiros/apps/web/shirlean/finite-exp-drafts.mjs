export const finiteExpDrafts=[
  {
    "title": "基本代表的一级反例",
    "source": "basicRepresentatives Y\n\npresentation Y {\n    # 提升和取面\n    name a\n    assume a == identity(s(a))\n}\n"
  },
  {
    "title": "不同运算的同一输出类",
    "source": "basicRepresentatives Y\n\npresentation Y {\n    # 同一个名字等于提升和复合\n    name a, b\n    assume s(a) == t(a)\n    assume b == identity(a)\n    assume b == compose(a, a)\n}\n"
  },
  {
    "title": "自复合与基本代表",
    "source": "basicRepresentatives Y\n\npresentation Y {\n    # 第一轴自复合\n    name a\n    assume s(a) == t(a)\n    assume compose(a, a) == a\n}\n"
  },
  {
    "title": "最细分划中的不同类",
    "source": "basicRepresentatives Y\n\npresentation Y {\n    # 两个提升各给出一条运算记录\n    name x, y\n    assume x == y\n    assume identity(x) == identity(x)\n    assume identity(y) == identity(y)\n}\n"
  }
];
