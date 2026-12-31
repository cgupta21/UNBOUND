const assert = require('node:assert/strict');

// The route never takes another vehicle or commits a crime. Any growth of the
// fixed population is a regression, even if it disappears before the next sample.
const expected = { people: 80, traffic: 24, cars: 10, patrols: 1, marine: 0 };
function checkSample(state) {
  assert.deepEqual(state.counts, expected);
  assert.deepEqual(state.peaks, expected);
  assert.ok(state.heapMiB > 0 && Number.isFinite(state.heapMiB));
}

// Compare low-water marks, not individual garbage collection cycles. Require
// sustained growth across three five-minute windows and an absolute increase.
function checkGrowth(history) {
  if (history.length < 15) return;
  for (const [key, budget] of [
    ['heapMiB', 16],
    ['rssMiB', 128],
    ['nodes', 500],
    ['listeners', 80],
  ]) {
    const recent = history.slice(-15).map(s => s[key]);
    if (key === 'rssMiB' && recent.some(x => x === null)) continue;
    assert.ok(recent.every(Number.isFinite), key + ' samples missing');
    const [a, b, c] = [0, 5, 10].map(i => Math.min(...recent.slice(i, i + 5)));
    assert.ok(
      !(a < b && b < c && c - a > budget),
      key + ' sustained growth ' + [a, b, c].join(' -> ')
    );
  }
}
module.exports = { checkSample, checkGrowth };
