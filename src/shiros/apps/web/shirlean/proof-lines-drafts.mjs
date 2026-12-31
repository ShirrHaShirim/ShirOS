export const lineProofDrafts=[
  {
    "title": "逐行推导 · 名字与箭胞",
    "source": "let a, b = cells()\nassume a == b\nhave p = given(a, b)\nlet h = arrow(a, b)\nlet i = identity(h)\ncheck i\nprove b == a by symm(p)\nprove source(i) == target(i) by trans(sourceIdentity(h), symm(targetIdentity(h)))\n"
  },
  {
    "title": "逐行推导 · 跨表代换",
    "source": "theorem axisTwo(x, y) {\n    assume source(y, 2) == target(x, 2)\n    let c = compose(y, x, axis=2)\n    have p = mapSource(sourceCompose(y, x, axis=2))\n    have q = sourceCompose(source(y), source(x))\n    show source(c, 2) == source(x, 2) by trans(p, q)\n}\nlet a, b = cells()\nassume source(b, 2) == target(a, 2)\nlet u = compose(b, a, axis=2)\nprove source(u, 2) == source(a, 2) by axisTwo(x=a, y=b)\napply axisTwo(y=b, x=a)\nprove target(u, 2) == target(b, 2)\n"
  },
  {
    "title": "逐行推导 · 先分离再声明",
    "source": "let a, b = cells()\nseparate(a, b)\nassume a == b\ncompare(a, b)\nlet h = arrow(a, b)\nprove boundary(h, a, b)\n"
  },
  {
    "title": "逐行推导 · 零阶复合",
    "source": "let x, y = cells()\nassume y == x\nlet u = compose(y, x, axis=0)\nlet z = cell()\ncheck compose(y, x, axis=0)\nprove u == x by refl(x)\n"
  },
  {
    "title": "逐行推导 · 基础库",
    "source": "import ArrowCells\ndef lifted(a) {\n    return identity(a)\n}\nlet a, b = cells()\nassume lifted(a) == lifted(b)\nprove a == b by liftInjective(x=a, y=b)\napply liftHasEqualFaces(x=a)\n"
  }
]
