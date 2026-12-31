export const orbitPresentationDrafts=[
  {
    "title": "有限呈示的完整替换",
    "source": "orbitPresentation replace G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    name x\n    assume x == compose(e, e)\n}\n"
  },
  {
    "title": "呈示根项的最小根轴号",
    "source": "orbitPresentation minimum G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    assume compose(e, e) == e\n    name x\n    let w = compose(e, e, axis=2)\n    assume x == w\n    root identity(x)\n}\n"
  },
  {
    "title": "呈示根项的逐位置逆谱族比较",
    "source": "orbitPresentation full Pair <= Empty\n\npresentation Pair {\n    name a, b\n    assume identity(a) == b\n    assume identity(b) == a\n    assume compose(a, a) == a\n    root a\n}\n\npresentation Empty {\n    name e\n    assume identity(e) == e\n    root e\n}\n"
  },
  {
    "title": "呈示根项的普通轴列族比较",
    "source": "orbitPresentation ordinary Pair <= Empty\n\npresentation Pair {\n    name a, b\n    assume identity(a) == b\n    assume identity(b) == a\n    assume compose(a, a) == a\n    root a\n}\n\npresentation Empty {\n    name e\n    assume identity(e) == e\n    root e\n}\n"
  },
  {
    "title": "呈示根项的轴列判定",
    "source": "orbitPresentation member G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    assume compose(e, e) == e\n    name x\n    let w = compose(e, e, axis=2)\n    assume x == w\n    root identity(x)\n}\n\nsequence {\n    prefix [3]\n    block [4]\n    step 1\n}\n"
  },
  {
    "title": "完整替换失败时的根项判定",
    "source": "orbitPresentation minimum G\n\npresentation G {\n    name e\n    assume identity(e) == e\n    name x\n    assume x == compose(e, e)\n    assume compose(x, e) == e\n    assume compose(e, x) == e\n    root e\n}\n"
  }
];
