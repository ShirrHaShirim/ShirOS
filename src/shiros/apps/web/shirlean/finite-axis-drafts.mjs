// Editable local drafts. These are not added to the book catalogue.
export const substitutionDraft=`decide substitution Path -> Goal axes all

source Path {
    name o, b, g, h
    assume s(o) == o
    assume t(o) == o
    assume s(b) == o
    assume t(b) == o
    assume s(g) == o
    assume t(g) == b
    assume s(h) == b
    assume t(h) == identity(o)
}

target Goal {
    name a, f
    assume s(a) == a
    assume t(a) == a
    assume s(f) == a
    assume t(f) == identity(a)
}
`;
export const exponentDraft=`decide exponent Mixed ^ Free in first

source Free {
    name x
}

target Mixed {
    name a, b
    assume s(b) == b
}
`;
