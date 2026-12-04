// 2.20.0: MF star rating against category peers (half stars), peers from data/mf-cats.json, suggestions
const assert = require('assert');
const R = require('../js/mfrating.js');
const DAY = 864e5, end = Date.UTC(2026, 11, 2);
function fund(cagr, years, wob) { // daily NAV growing at cagr % a year with a wobble
  const data = [], n = Math.round(years * 365);
  for (let i = n; i >= 0; i--) { const t = end - i * DAY, y = (n - i) / 365; const nav = 10 * Math.pow(1 + cagr / 100, y) * (1 + (wob || 0) * Math.sin(i / 30)); const d = new Date(t); data.push({ date: ('0' + d.getUTCDate()).slice(-2) + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + d.getUTCFullYear(), nav: nav.toFixed(4) }); }
  return { meta: {}, data: data.reverse() }; // mfapi.in: newest first
}
const s = R.series(fund(12, 6));
assert.ok(s[0][0] < s[s.length - 1][0], 'oldest first');
const m = R.metrics(s, end);
assert.ok(Math.abs(m.r1 - 12) < 0.3 && Math.abs(m.r3 - 12) < 0.3 && Math.abs(m.r5 - 12) < 0.3, 'cagr ' + JSON.stringify(m));
assert.ok(m.dd <= 0 && m.dd > -1, 'tiny drawdown on a smooth line');
assert.ok(Math.abs(m.roll - 12) < 0.5, 'rolling 1y');
// a young fund (< 1 year) is not rated; a stale one neither
assert.strictEqual(R.metrics(R.series(fund(10, 0.5)), end), null);
assert.strictEqual(R.metrics(s, end + 60 * DAY), null);
// stars: 0.5..5 in half steps
assert.strictEqual(R.stars(1), 5); assert.strictEqual(R.stars(0.95), 5); assert.strictEqual(R.stars(0.9), 4.5);
assert.strictEqual(R.stars(0.42), 2.5); assert.strictEqual(R.stars(0), 0.5); assert.strictEqual(R.stars(0.05), 0.5); assert.strictEqual(R.stars(NaN), null);
[0, .1, .2, .33, .5, .77, .99].forEach(p => { const v = R.stars(p); assert.ok(v * 2 === Math.round(v * 2) && v >= 0.5 && v <= 5); });
// ranking: best of 10 -> 5 stars, worst -> 0.5 + switch hint, reason names 3y vs median
const peers = [8, 9, 10, 11, 12, 13, 14, 15, 16].map(c => R.metrics(R.series(fund(c, 6, 0.02)), end));
const best = R.rate(R.metrics(R.series(fund(20, 6, 0.02)), end), peers);
assert.strictEqual(best.stars, 5); assert.ok(!best.switchHint);
assert.ok(/^3y return 20\.\d% vs category median 12\.\d%$/.test(best.why), best.why);
const worst = R.rate(R.metrics(R.series(fund(4, 6, 0.02)), end), peers);
assert.strictEqual(worst.stars, 0.5); assert.ok(worst.switchHint);
const mid = R.rate(R.metrics(R.series(fund(12.2, 6, 0.02)), end), peers);
assert.ok(mid.stars >= 2.5 && mid.stars <= 3.5, 'mid ' + mid.stars);
// too few peers -> no stars, never fake ones
const few = R.rate(m, peers.slice(0, 3));
assert.strictEqual(few.stars, null); assert.ok(/Too few/.test(few.why));
assert.strictEqual(R.rate(null, peers).stars, null);
// only 1y history -> rated on 1y
const young = R.rate(R.metrics(R.series(fund(30, 1.5)), end), peers);
assert.ok(/^1y return/.test(young.why), young.why);
// peers: same category, same plan, growth only, self excluded, evenly sampled
const cats = { cats: ['Equity Scheme - Flexi Cap Fund', 'Debt Scheme - Liquid Fund'], s: [[1, 0, 3], [2, 0, 3], [3, 0, 2], [4, 0, 1], [5, 1, 3], [6, 0, 3], [7, 0, 1]] };
const pk = R.pickPeers(cats, 1, 30);
assert.deepStrictEqual(pk.peers, [2, 6]); assert.strictEqual(pk.direct, true); assert.strictEqual(pk.category, 'Equity Scheme - Flexi Cap Fund');
assert.deepStrictEqual(R.pickPeers(cats, 3, 30).peers, []); // regular growth: no other regular growth peer
assert.strictEqual(R.pickPeers(cats, 99), null);
const big = { cats: ['X'], s: Array.from({ length: 100 }, (_, i) => [i + 1, 0, 3]) };
assert.strictEqual(R.pickPeers(big, 1, 15).peers.length, 15);
// IDCW holding -> rated on the Growth option of the same fund and plan
const names = { 4: 'ABC Flexi Cap Fund - Direct Plan - IDCW Option', 1: 'ABC Flexi Cap Fund - Direct Plan - Growth Option', 2: 'XYZ Flexi Cap Fund - Direct Plan - Growth', 7: 'ABC Flexi Cap Fund - Regular Plan - IDCW' };
const cats2 = { cats: ['F'], s: [[1, 0, 3], [2, 0, 3], [4, 0, 1], [7, 0, 0]] };
assert.strictEqual(R.growthSibling(cats2, c => names[c], 4), 1);
assert.strictEqual(R.growthSibling(cats2, c => names[c], 1), null); // already growth
assert.strictEqual(R.growthSibling(cats2, c => names[c], 7), null); // no regular growth sibling
// suggestions: best-rated first, only above the current fund, at most 3
const rt = { a: { stars: 1, score: 0.1 }, b: { stars: 5, score: 0.95 }, c: { stars: 4, score: 0.8 }, d: { stars: 3, score: 0.5 }, e: { stars: 0.5, score: 0.02 }, f: { stars: null } };
assert.deepStrictEqual(R.suggest('a', rt, 3), ['b', 'c', 'd']);
assert.deepStrictEqual(R.suggest('b', rt, 3), []);
assert.strictEqual(R.starsText(4.5), '★★★★½'); assert.strictEqual(R.starsText(3), '★★★');
// the real category file: every row is [code, catIndex, flags] and the index is valid
const real = require('../data/mf-cats.json');
assert.ok(real.cats.length > 30 && real.s.length > 5000);
assert.ok(real.s.every(r => Number.isInteger(r[0]) && r[1] >= 0 && r[1] < real.cats.length && r[2] >= 0 && r[2] <= 3));
assert.ok(real.cats.indexOf('Equity Scheme - Flexi Cap Fund') >= 0 && real.cats.indexOf('Equity Schemes - Flexi Cap Fund') < 0, 'category names merged');
const ppfas = R.pickPeers(real, 122639, 15); // Parag Parikh Flexi Cap Direct Growth
assert.ok(ppfas && ppfas.direct && /Flexi Cap/.test(ppfas.category) && ppfas.peers.length === 15, JSON.stringify(ppfas));
console.log('mfrating all passed');
