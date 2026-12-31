export const wordLevelDrafts=[
  {
    "title": "词呈示的第零级代换",
    "source": "wordLevel n=3\nbranches [a]\ninitialNonbasic []\n\npair last(a), e\n"
  },
  {
    "title": "词呈示的三列权数",
    "source": "wordLevel n=1\nbranches [a, b, c]\ninitialNonbasic [a, b, c]\n\nword twiceB = compose(last(b), last(b))\nword twiceC = compose(last(c), last(c))\npair last(a), twiceB\npair last(b), twiceC\n"
  },
  {
    "title": "同一词对的单项列",
    "source": "wordLevel n=1\nbranches [a, b]\ninitialNonbasic [a]\n\nword twiceB = compose(last(b), last(b))\npair last(a), twiceB\n"
  },
  {
    "title": "同一词对的两项列",
    "source": "wordLevel n=2\nbranches [a, b]\ninitialNonbasic [a]\n\nword twiceB = compose(last(b), last(b))\npair last(a), twiceB\n"
  },
  {
    "title": "词呈示的消元与提升",
    "source": "wordLevel n=3\nbranches [a]\ninitialNonbasic [a]\n\nword u = last(a)\npair u, compose(u, u)\n"
  }
];
