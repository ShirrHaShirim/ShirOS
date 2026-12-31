const test = require("node:test");
const assert = require("node:assert/strict");
const {compare, fold} = require("../src/shiros/apps/web/shircode-diff.js");

function check(before, after) {
  const report = compare(before, after);
  assert.equal(Boolean(report.tooLarge), false);
  const old = [], next = [];
  let added = 0, removed = 0;
  for (const row of report.rows) {
    const token = row.text + row.eol;
    if (row.kind !== "add") {
      old.push(token);
      assert.equal(row.oldLine, old.length);
    } else {
      assert.equal(row.oldLine, null);
      added++;
    }
    if (row.kind !== "remove") {
      next.push(token);
      assert.equal(row.newLine, next.length);
    } else {
      assert.equal(row.newLine, null);
      removed++;
    }
  }
  assert.equal(old.join(""), before);
  assert.equal(next.join(""), after);
  assert.equal(report.identical, before === after);
  assert.equal(report.oldLines, old.length);
  assert.equal(report.newLines, next.length);
  assert.equal(report.added, added);
  assert.equal(report.removed, removed);
  return report;
}

test("numbers both sides independently, deletions appear before insertions", () => {
  const report = check("x = 1\nprint(x)\n", "# note\nx = 2\nprint(x)\n");
  assert.deepEqual(report.rows.map(row => row.kind), ["remove", "add", "add", "same"]);
  assert.equal(report.added, 2);
  assert.equal(report.removed, 1);
  assert.equal(report.rows.at(-1).oldLine, 2);
  assert.equal(report.rows.at(-1).newLine, 3);
});

test("new and removed files, empty lines, EOL and Unicode round trip exactly", () => {
  const samples = [
    "", "\r", "\n", "\r\n", "\n\n", "\r\r\n", "\r\nλ\n", "a\nb", "a\nb\n", "a\nb\n\n",
    "\t # 𐐷 雪\n🧑‍🎨\r\n", "é", "e\u0301", "\uFEFFx\r\n", "<img src=x onerror='boom()'>",
  ];
  for (const a of samples) for (const b of samples) check(a, b);
  assert.equal(compare("", "").rows.length, 0);
  assert.equal(compare("", "\n").added, 1);
  assert.equal(compare("x", "x\n").added, 1);
  assert.equal(compare("a\r\n", "a\n").mixedEndings, true);
});

test("minimal line edits agree with tiny exhaustive LCS reference cases", () => {
  const strings = [""];
  for (let i = 1; i < 64; i++) {
    const token = i % 2 ? "def f():\n" : "\n";
    strings.push(strings[Math.floor((i - 1) / 2)] + token);
  }
  function lcs(x, y) {
    const a = x.split("\n"), b = y.split("\n");
    a.pop(); b.pop();
    const values = Array.from({length: a.length + 1}, () => Array(b.length + 1).fill(0));
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        values[i][j] = a[i - 1] === b[j - 1]
          ? values[i - 1][j - 1] + 1 : Math.max(values[i - 1][j], values[i][j - 1]);
      }
    }
    return values[a.length][b.length];
  }
  for (const a of strings) for (const b of strings) {
    const diff = check(a, b);
    assert.equal(diff.approximate, false);
    assert.equal(diff.oldLines - diff.removed, lcs(a, b));
  }
});

test("fold keeps three context lines on each side and can expand without loss", () => {
  const same = "pass\n".repeat(12);
  const {rows} = check(same + "a\n" + same + "b\n" + same, same + "A\n" + same + "B\n" + same);
  const compact = fold(rows);
  const toggles = compact.filter(row => row.kind === "fold");
  assert.deepEqual(toggles.map(row => row.count), [9, 6, 9]);
  assert.equal(compact.filter(row => row.kind === "same").length, 12);
  const full = fold(rows, new Set(toggles.map(row => row.start)));
  assert.deepEqual(full.filter(row => row.kind !== "fold"), rows);
  assert.ok(full.filter(row => row.kind === "fold").every(row => row.open));
});

test("large duplicate blocks use bounded comparisons and retain every line", () => {
  const body = "  pass\n".repeat(40_000);
  const report = check("before\n" + body + "old\n", "after\n" + body + "new\n");
  assert.equal(report.approximate, true);
  assert.equal(report.added, 2);
  assert.equal(report.removed, 2);
  assert.equal(fold(report.rows).length, 11);
  const simple = check(body + "old\n", body + "new\n");
  assert.equal(simple.approximate, false);
});

test("oversized documents skip the preview instead of implying a partial diff", () => {
  for (const source of ["a".repeat(2_500_001), "\n".repeat(60_001)]) {
    const report = compare(source, "");
    assert.equal(report.tooLarge, true);
    assert.equal(report.identical, false);
    assert.equal(report.added, undefined);
    assert.equal(report.removed, undefined);
    assert.equal(report.rows.length, 0);
    assert.equal(compare(source, source).identical, true);
  }
});
