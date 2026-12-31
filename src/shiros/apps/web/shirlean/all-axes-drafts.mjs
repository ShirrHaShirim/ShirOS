export const allAxesDrafts=[
  {
    "title": "指定项的同树与分离",
    "source": "allAxes universal Y\n\npresentation Y {\n    name x, y, c\n    assume s(x) == x\n    assume s(y) == y\n}\n\nselect first = x\nselect second = y\nselect free = c\n\ntest first, second\ntest first, basic\ntest free, basic\ntest first, free\n"
  },
  {
    "title": "第三轴上的共同代换",
    "source": "allAxes conditions Y\n\npresentation Y {\n    name a, b, c\n    let u = identity(a, times=3)\n}\n\nselect p = a\nselect q = b\nselect r = c\nselect high = compose(u, u, axis=3)\n\ncongruent q, r\nsame p, q\ndifferent p, basic\ndifferent high, p\n"
  },
  {
    "title": "五个位置的最少树数",
    "source": "allAxes minimum Y\n\npresentation Y {\n    name a, b, c, d, e\n}\n\nselect p = a\nselect q = b\nselect r = c\nselect u = d\nselect v = e\n\ndifferent p, q\ndifferent q, r\ndifferent r, u\ndifferent u, v\ndifferent v, p\n"
  },
  {
    "title": "两项提升的异树冲突",
    "source": "allAxes conditions Y\n\npresentation Y {\n    name x, y\n    assume x == y\n}\n\nselect p = identity(x)\nselect q = identity(y)\n\ndifferent p, q\n"
  }
];
