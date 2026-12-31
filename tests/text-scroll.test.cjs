const assert = require('node:assert/strict');
const {endOfChunk} = require('../src/shiros/apps/web/text-scroll.js');
for (const value of ['a'.repeat(50000), '中文🎵𝄞\n'.repeat(30000), '', '🎵'.repeat(10001)]) {
  const parts = []; let offset = 0;
  while (offset < value.length) {
    const end = endOfChunk(value, offset);
    assert(end > offset && end - offset <= 4000);
    const part = value.slice(offset, end);
    assert(!/[\uD800-\uDBFF]$/.test(part));
    parts.push(part); offset = end;
  }
  assert.equal(parts.join(''), value);
}
assert.throws(() => endOfChunk('hello', 0, 1), RangeError);
console.log('Continuous chunk reconstruction passed');
