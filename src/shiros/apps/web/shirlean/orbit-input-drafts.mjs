export const orbitInputDrafts=[
  {
    "title": "根项的最小根轴号",
    "source": "orbitInput minimum Pair\n\ntable Pair {\n    name a, b, e\n    s(a) = b\n    t(a) = b\n    identity(a) = b\n    s(b) = a\n    t(b) = a\n    identity(b) = a\n    s(e) = e\n    t(e) = e\n    identity(e) = e\n    compose(b, b, axis=2) = b\n    compose(a, a) = a\n    let w = compose(b, b)\n    root identity(w)\n}\n"
  },
  {
    "title": "根项的逐位置逆谱族比较",
    "source": "orbitInput full Sparse <= Empty\n\ntable Sparse {\n    name a, b, c\n    s(a) = c\n    t(a) = c\n    identity(a) = b\n    s(b) = a\n    t(b) = a\n    identity(b) = c\n    s(c) = b\n    t(c) = b\n    identity(c) = a\n    compose(a, a) = a\n    compose(b, b, axis=2) = b\n    root c\n}\n\ntable Empty {\n    name e\n    s(e) = e\n    t(e) = e\n    identity(e) = e\n    root e\n}\n"
  },
  {
    "title": "根项的普通轴列族比较",
    "source": "orbitInput ordinary Sparse <= Empty\n\ntable Sparse {\n    name a, b, c\n    s(a) = c\n    t(a) = c\n    identity(a) = b\n    s(b) = a\n    t(b) = a\n    identity(b) = c\n    s(c) = b\n    t(c) = b\n    identity(c) = a\n    compose(a, a) = a\n    compose(b, b, axis=2) = b\n    root c\n}\n\ntable Empty {\n    name e\n    s(e) = e\n    t(e) = e\n    identity(e) = e\n    root e\n}\n"
  },
  {
    "title": "根项的轴列判定",
    "source": "orbitInput member Shift\n\ntable Shift {\n    name e\n    s(e) = e\n    t(e) = e\n    identity(e) = e\n    compose(e, e) = e\n    let q = compose(e, e, axis=2)\n    root identity(q)\n}\n\nsequence {\n    prefix [3]\n    block [4]\n    step 1\n}\n"
  }
];
