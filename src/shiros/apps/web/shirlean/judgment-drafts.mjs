export const judgmentDrafts=[
  {
    title:'判断列 · 直接引用',
    source:'judgments direct\nok []\nok [a]\nok [a, b]\n[a, b] : formed(a)\n'
  },{
    title:'判断列 · 弱化',
    source:'judgments basic\nok []\nok [a]\nok [a, b]\n[a] : formed(a)\n[a, b] : formed(a)\n'
  },{
    title:'判断列 · 缺少前提',
    source:'judgments basic\nok []\nok [a]\nok [a, b]\n[a, b] : formed(a)\n'
  },{
    title:'判断列 · 两个前提引用同一行',
    source:'judgments basic\nok []\nok [a]\n[a] : formed(a)\nok [a, a == a]\n[a, a == a] : a == a\n'
  },{
    title:'判断列 · 零阶复合',
    source:'judgments zero\nok []\nok [a]\n[a] : formed(a)\n[a] : formed(I(a))\n[a] : formed(s(I(a)))\n[a] : s(I(a)) == a\n[a] : formed(s(I(a)) @0 a)\n[a] : (s(I(a)) @0 a) == a\n'
  },
  {"title": "判断列 · 最短推导", "source": "judgments basic\nok []\nok [a]\n[a] : formed(a)\n[a] : a == a\nok [a,b]\n[a,b] : a == a\n"},
  {"title": "判断列 · 零阶推导缩短", "source": "judgments zero\nok []\nok [a]\n[a] : formed(a)\n[a] : a == a\n[a] : formed(a @0 a)\nok [a,b]\n[a,b] : formed(a)\n[a,b] : formed(a @0 a)\n[a,b] : (a @0 a) == a\n"}
]
