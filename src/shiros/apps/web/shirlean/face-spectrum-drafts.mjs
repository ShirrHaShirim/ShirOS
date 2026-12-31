// Source examples. Every certificate and every requested path is recomputed.
const e=[
  'faceSpectrum',
  'cell e : e -> e',
  'identity(e) == e',
  'compose(e, e) == e',''
].join('\n')
const two=[
  e.trimEnd(),
  'cell x : e -> e',
  'cell y : e -> e',
  'cell p : e -> e',
  'cell q : e -> e',
  'cell a : p -> e',
  'cell b : q -> e',
  'compose(y, x) == p',
  'compose(x, y) == q',''
].join('\n')
const split=[
  'state rootState same left [even] right [odd]',
  'tail even both same start=2 step=2',
  'tail odd both same start=3 step=2',
  'root x in rootState',''
].join('\n')
const levels=[
  'tail fromThree left start=3 step=1',
  'tail fromTwo left start=2 step=1',
  'state first left [first]',''
].join('\n')
export const faceSpectrumDrafts=[
  {title:'分选与共用的根项分类',
    source:e+'cell x : e -> e\ncell y : e -> e\ncell p : e -> e\ncell a : p -> e\ncompose(x, e) == p\ncompose(y, x) == e\nclassify x at e\n'},
  {title:'两支收缩分别沿偶数轴与奇数轴继续',
    source:two+'\n'+split+'read [left(0), right(2)]\n'},
  {title:'两支收缩都要求继续取第一轴',
    source:two+'\nstate first same left [first] right [first]\nroot x in first\n'},
  {title:'第二轴在最深靶面接第一轴',
    source:e+'\n'+levels+'state start left [fromThree, fromTwo, first]\nroot e in start\nread [left(2), left(0)]\n'},
  {title:'第二轴在最深源面接第一轴',
    source:e+'\n'+levels+'state start left [fromThree, first, fromTwo]\nroot e in start\n'},
  {title:'左侧第二轴与右侧第三轴分选候选',
    source:e+'\ntail up both same start=4 step=1\nstate mix sep left [up, up, up] right [up, up, up, up, up]\nroot e in mix\nread [right(4)]\n'}
]
