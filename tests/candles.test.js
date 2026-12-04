// 3.01: candlestick patterns (playbook PDF rules) + weekly bearish screener
const assert = require('assert');
const S = require('../js/signals.js');
// candles as [open, high, low, close]; last one is the latest
function B(cs) { return { o: cs.map(x => x[0]), h: cs.map(x => x[1]), l: cs.map(x => x[2]), c: cs.map(x => x[3]) }; }
function has(cs, k) { const b = B(cs); return S.candleTest(b, cs.length - 1).some(p => p.k === k); }
const F = [100, 101, 99, 100.5]; // filler
const cases = {
  // 1-candle bullish
  hammer: { yes: [[100, 102.4, 94, 102]], no: [[100, 103, 94, 102]] },
  dragonfly: { yes: [[100, 100.1, 95, 100.05]], no: [[100, 102.5, 97.5, 100.05]] },
  // 1-candle bearish
  shootingstar: { yes: [[102, 108, 99.6, 100]], no: [[102, 108, 97, 100]] },
  gravestone: { yes: [[100, 105, 99.95, 100.05]], no: [[100, 102.5, 97.5, 100.05]] },
  // 2-candle
  bullengulf: { yes: [[102, 102.5, 99.5, 100], [99.8, 103.5, 99.5, 103]], no: [[102, 102.5, 99.5, 100], [100.5, 103.5, 100.2, 103]] },
  bearengulf: { yes: [[100, 102.5, 99.5, 102], [102.2, 102.5, 98.5, 99]], no: [[100, 102.5, 99.5, 102], [101.5, 102, 98.5, 99]] },
  piercing: { yes: [[110, 110.5, 99.5, 100], [99, 107, 98.5, 106]], no: [[110, 110.5, 99.5, 100], [99, 104, 98.5, 103]] },
  darkcloud: { yes: [[100, 110.5, 99.5, 110], [111, 111.5, 103, 104]], no: [[100, 110.5, 99.5, 110], [111, 111.5, 106, 107]] },
  // 3-candle
  morningstar: { yes: [[110, 110.5, 99.5, 100], [99.5, 100.5, 98, 99.8], [100, 108, 99.8, 107.5]], no: [[110, 110.5, 99.5, 100], [99.5, 100.5, 98, 99.8], [100, 104.5, 99.8, 104]] },
  eveningstar: { yes: [[100, 110.5, 99.5, 110], [110.5, 112, 110, 110.8], [110.5, 110.7, 102, 102.5]], no: [[100, 110.5, 99.5, 110], [110.5, 112, 110, 110.8], [110.5, 110.7, 105, 106]] },
  soldiers: { yes: [[100, 104.2, 99.8, 104], [102, 108.3, 101.8, 108], [106, 112.2, 105.8, 112]], no: [[100, 104.2, 99.8, 104], [102, 108.3, 101.8, 108], [109, 112.2, 108.8, 112]] },
  crows: { yes: [[112, 112.2, 107.8, 108], [110, 110.2, 103.7, 104], [106, 106.2, 99.8, 100]], no: [[112, 112.2, 107.8, 108], [110, 110.2, 103.7, 104], [106, 106.2, 98, 104.5 - 4.4]] }
};
// clean hammer: body 100->102 (2), lower wick 6 (>= 4), upper wick 0.4 (<= 0.6)
cases.hammer.yes = [[100, 102.4, 94, 102]]; cases.hammer.no = [[100, 103, 94, 102]]; // upper wick 1 > 0.3 x body
// crows negative: 3rd close not near its low (close in the upper part of its range)
cases.crows.no = [[112, 112.2, 107.8, 108], [110, 110.2, 103.7, 104], [106, 106.2, 99.8, 103]];
let n = 0;
Object.keys(cases).forEach(k => {
  assert.ok(has([F, F].concat(cases[k].yes), k), k + ' should match');
  assert.ok(!has([F, F].concat(cases[k].no), k), k + ' should not match');
  n += 2;
});
// every PDF pattern has a test, and each is strictly bull or bear
assert.deepStrictEqual(S.CANDLES.map(c => c.k).sort(), Object.keys(cases).sort());
assert.ok(S.CANDLES.every(c => c.bias === 'bull' || c.bias === 'bear'));
assert.strictEqual(S.CANDLES.find(c => c.k === 'dragonfly').bias, 'bull');
assert.strictEqual(S.CANDLES.find(c => c.k === 'gravestone').bias, 'bear');
// a dragonfly-shaped candle is not also reported as a hammer
assert.ok(!has([F, F, [100, 100.1, 95, 100.05]], 'hammer'));

// integration: 80 true daily candles in a downtrend into the 20 EMA, ending with a hammer -> candle row in patterns()
{
  const t0 = Date.UTC(2026, 0, 5, 4); const b = { t: [], o: [], h: [], l: [], c: [], v: [], real: [], ohlc: true };
  for (let i = 0; i < 80; i++) { const c = 100 + Math.sin(i / 4) * 2; b.t.push(t0 + i * 864e5); b.o.push(c - 0.3); b.h.push(c + 0.8); b.l.push(c - 1.1); b.c.push(c); b.v.push(1000); b.real.push(true); }
  const last = b.c[78]; b.t.push(t0 + 80 * 864e5); b.o.push(last); b.h.push(last + 1.25); b.l.push(last - 8); b.c.push(last + 1.2); b.v.push(2000); b.real.push(true);
  const p = S.patterns(b).filter(x => x.k === 'candle');
  assert.ok(p.some(x => x.name === 'Hammer' && x.bias === 'bull'), JSON.stringify(p));
  assert.ok(/RSI \d+/.test(p[0].why) && /2 × body/.test(p[0].why), p[0].why); // ~12 weeks of data: no weekly RSI yet
  assert.ok(['atlevel', 'nolevel', 'confluence'].indexOf(p[0].stage) >= 0);
  // close-only bars are not checked
  b.real[80] = false; assert.ok(!S.patterns(b).some(x => x.k === 'candle'), 'close-only candle skipped');
  // advice ignores soft candle hits
  b.real[80] = true; const ad = S.advice(b); assert.ok(ad.points.some(x => /^Candle: Hammer/.test(x)));
}
// weekly bars: Monday-start IST weeks
{
  const mon = Date.UTC(2026, 10, 30, 4); const b = { t: [], o: [], h: [], l: [], c: [], v: [], real: [] };
  for (let i = 0; i < 7; i++) { const d = mon + (i < 5 ? i : i + 2) * 864e5; b.t.push(d); b.o.push(10 + i); b.h.push(12 + i); b.l.push(9 + i); b.c.push(11 + i); b.v.push(1); b.real.push(true); }
  const w = S.weekly(b);
  assert.deepStrictEqual(w.c, [15, 17]); assert.deepStrictEqual(w.o, [10, 15]); assert.strictEqual(w.h[0], 16); assert.strictEqual(w.l[0], 9);
  assert.strictEqual(w.days[0], 4); // week closed on Friday
}
// Wilder RSI + EMA as in the PDF
{
  const c = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.00, 46.03, 46.41, 46.22, 45.64];
  const r = S._rsi(c, 14);
  assert.ok(Math.abs(r[14] - 70.46) < 0.1, 'first RSI ' + r[14]); // classic Wilder example
  const e = S._ema([1, 2, 3, 4, 5], 3); assert.strictEqual(e[2], 2); assert.strictEqual(e[3], 4 * 0.5 + 2 * 0.5);
}
// weekly bearish screener (PDF section 5): rally into a falling 50-week EMA, RSI 53-62, weekly shooting star
{
  function build(drop, weeksUp, upPct, spike) {
    const b = { t: [], o: [], h: [], l: [], c: [], v: [], real: [], ohlc: true }; const mon = Date.UTC(2025, 11, 1, 4);
    const W = 60; let wc = [];
    for (let w = 0; w < W - 1; w++) { wc.push(w < W - 1 - weeksUp ? 200 - drop * w / (W - 1 - weeksUp) : 0); }
    const base = 200 - drop; for (let k = 0; k < weeksUp; k++) wc[W - 1 - weeksUp + k] = base * (1 + upPct * (k + 1) / weeksUp);
    let prev = wc[0];
    for (let w = 0; w < W; w++) {
      const target = w < W - 1 ? wc[w] : prev;
      for (let d = 0; d < 5; d++) {
        const t = mon + (w * 7 + d) * 864e5; let o, c, h, l;
        if (w < W - 1) { o = prev + (target - prev) * d / 5; c = prev + (target - prev) * (d + 1) / 5; h = Math.max(o, c) * 1.002; l = Math.min(o, c) * 0.998; }
        else { o = prev; c = prev * (d === 4 ? 0.99 : 1); h = d === 1 ? prev * (1 + spike) : Math.max(o, c); l = Math.min(o, c) * 0.999; }
        b.t.push(t); b.o.push(o); b.h.push(h); b.l.push(l); b.c.push(c); b.v.push(1000); b.real.push(true);
        if (w < W - 1) prev = c; 
      }
    }
    return b;
  }
  const wb = build(60, 4, 0.15, 0.04), r = S.weeklyBear(wb);
  assert.ok(r && r.bias === 'bear' && /Shooting star/.test(r.name) && /53–62/.test(r.why) && r.stage === 'weekclosed', JSON.stringify(r));
  assert.ok(S.patterns(wb).some(x => x.k === 'wkbear'));
  const nb = build(60, 4, 0.15, 0); assert.strictEqual(S.weeklyBear(nb), null, 'no shooting star -> no hit');
  wb.real[wb.real.length - 3] = false; assert.strictEqual(S.weeklyBear(wb), null, 'close-only day in the week -> skipped');
  const sh = build(60, 4, 0.15, 0.04); ['t','o','h','l','c','v','real'].forEach(k => sh[k] = sh[k].slice(-200)); assert.strictEqual(S.weeklyBear(sh), null, 'under 52 weeks');
}
console.log('candles: ' + n + ' pattern cases, all passed');
