export const commonCandidateDrafts=[
  {
    "title": "左右收缩的共用候选",
    "source": "commonCandidate common(x, y, z, Left, Right) cut 1\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = leaf(r)\n}\n"
  },
  {
    "title": "共用候选的第二层截断",
    "source": "commonCandidate common(x, y, z, Left, Right) cut 2\n\nlet A, B = cells()\nassume identity(A) == A\nassume identity(B) == B\nassume compose(A, A) == A\nassume compose(B, B) == B\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nassume compose(y, x) == A\nassume compose(x, z) == B\n\ntree Left {\n    p = node(A, same=A, left=[p], right=[p])\n}\n\ntree Right {\n    q = node(B, same=B, left=[q], right=[q])\n}\n"
  },
  {
    "title": "保留左候选和左收缩",
    "source": "commonCandidate keepLeft(x, y, z, Left, Right) cut 1\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet v = bridge(identity(B), compose(x, z))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = reverse(r, v)\n}\n"
  },
  {
    "title": "保留右候选和右收缩",
    "source": "commonCandidate keepRight(x, y, z, Left, Right) cut 1\n\nlet A, B = cells()\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet v = bridge(identity(A), compose(y, x))\n\ntree Left {\n    a = reverse(l, v)\n}\n\ntree Right {\n    b = leaf(r)\n}\n"
  },
  {
    "title": "沿比较变换根候选",
    "source": "commonCandidate transport(x, y, z, Base, Change) cut 1\n\nlet A, B = cells()\nassume identity(A) == A\nassume identity(B) == B\nassume compose(A, A) == A\nassume compose(B, B) == B\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nassume compose(y, x) == A\nassume compose(x, z) == B\nassume compose(x, y) == B\nassume compose(z, x) == A\nlet d = bridge(z, y)\n\ntree Base {\n    a = node(x, same=y, left=[p], right=[q])\n    p = node(A, same=A, left=[p], right=[p])\n    q = node(B, same=B, left=[q], right=[q])\n}\n\ntree Change {\n    b = leaf(d)\n}\n"
  },
  {
    "title": "从两份见证构造比较",
    "source": "commonCandidate compare(x, y, z, Base, Other) cut 1\n\nlet A, B = cells()\nassume identity(A) == A\nassume identity(B) == B\nassume compose(A, A) == A\nassume compose(B, B) == B\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nassume compose(y, x) == A\nassume compose(x, z) == B\nassume compose(x, y) == B\nassume compose(z, x) == A\n\ntree Base {\n    a = node(x, same=y, left=[p], right=[q])\n    p = node(A, same=A, left=[p], right=[p])\n    q = node(B, same=B, left=[q], right=[q])\n}\n\ntree Other {\n    b = node(x, same=z, left=[p], right=[q])\n    p = node(A, same=A, left=[p], right=[p])\n    q = node(B, same=B, left=[q], right=[q])\n}\n"
  }
];

export const gradedCommonCandidateDrafts=[
  {
    "title": "分层共用候选",
    "source": "commonCandidate graded common(x, y, z, Left, Right) cut 2\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet p = bridge(identity(A), compose(y, x))\nlet q = bridge(identity(B), compose(x, z))\nlet ll = bridge(compose(p, l), identity(compose(y, x)))\nlet lr = bridge(compose(l, p), identity(identity(A)))\nlet rl = bridge(compose(q, r), identity(compose(x, z)))\nlet rr = bridge(compose(r, q), identity(identity(B)))\n\ntree Left {\n    a = node(l, same=p, left=[b], right=[c])\n    b = leaf(ll)\n    c = leaf(lr)\n}\n\ntree Right {\n    d = node(r, same=q, left=[e], right=[f])\n    e = leaf(rl)\n    f = leaf(rr)\n}\n"
  },
  {
    "title": "分层保留左候选",
    "source": "commonCandidate graded keepLeft(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet v = bridge(identity(B), compose(x, z))\n\ntree Left {\n    a = leaf(l)\n}\n\ntree Right {\n    b = reverse(r, v)\n}\n"
  },
  {
    "title": "分层保留右候选",
    "source": "commonCandidate graded keepRight(x, y, z, Left, Right) cut 1\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet l = bridge(compose(y, x), identity(A))\nlet r = bridge(compose(x, z), identity(B))\nlet v = bridge(identity(A), compose(y, x))\n\ntree Left {\n    a = reverse(l, v)\n}\n\ntree Right {\n    b = leaf(r)\n}\n"
  },
  {
    "title": "分层变换根候选",
    "source": "commonCandidate graded transport(x, y, z, Base, Change) cut 1\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet yl = bridge(compose(y, x), identity(A))\nlet yr = bridge(compose(x, y), identity(B))\nlet zl = bridge(compose(z, x), identity(A))\nlet zr = bridge(compose(x, z), identity(B))\nlet d = bridge(z, y)\n\ntree Base {\n    a = node(x, same=y, left=[b], right=[c])\n    b = leaf(yl)\n    c = leaf(yr)\n}\n\ntree Change {\n    g = leaf(d)\n}\n"
  },
  {
    "title": "分层构造比较",
    "source": "commonCandidate graded compare(x, y, z, Base, Other) cut 0\n\nlet A, B = cells(0)\nlet x = arrow(A, B)\nlet y = arrow(B, A)\nlet z = arrow(B, A)\nlet yl = bridge(compose(y, x), identity(A))\nlet yr = bridge(compose(x, y), identity(B))\nlet zl = bridge(compose(z, x), identity(A))\nlet zr = bridge(compose(x, z), identity(B))\nlet rev = bridge(identity(B), compose(x, y))\n\ntree Base {\n    a = node(x, same=y, left=[b], right=[c])\n    b = leaf(yl)\n    c = reverse(yr, rev)\n}\n\ntree Other {\n    a = node(x, same=z, left=[b], right=[c])\n    b = leaf(zl)\n    c = leaf(zr)\n}\n"
  }
];
