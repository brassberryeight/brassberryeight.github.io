// 3.01: RSI signals split Bullish / Bearish (playbook rules, Wilder RSI 14)
const assert = require('assert');
const S = require('../js/signals.js');
const W = (prior, last2) => Array(20).fill(prior).map((x, k) => typeof prior === 'function' ? prior(k) : x).concat(last2);
const has = (wr, k) => S.rsiWeekly(wr).indexOf(k) >= 0;
// bull regime (weekly RSI held 45-70) -----------------------------------------
const bullR = k => 50 + (k % 5) * 4;                    // 50..66, min >= 38
assert.ok(has(W(bullR, [48, 43]), 'rsibuyzone'), 'buy zone 40-45 in bull regime');
assert.ok(!has(W(bullR, [48, 47]), 'rsibuyzone'), '47 is not 40-45');
assert.ok(!has(W(k => 30 + (k % 4) * 5, [48, 43]), 'rsibuyzone'), 'not a bull regime');
assert.ok(has(W(bullR, [56, 59]), 'rsihealthy'), 'healthy 55-62 rising');
assert.ok(!has(W(bullR, [61, 59]), 'rsihealthy'), 'falling RSI is not healthy continuation');
// bear regime (weekly RSI held 25-58) ------------------------------------------
const bearR = k => 30 + (k % 5) * 7;                    // 30..58, max <= 65
assert.ok(has(W(bearR, [60, 57]), 'rsibearceil'), 'bear ceiling 53-62 turning down');
assert.ok(!has(W(bearR, [55, 57]), 'rsibearceil'), 'rising RSI is not turning down');
assert.ok(!has(W(bullR, [60, 57]), 'rsibearceil'), 'not a bear regime');
assert.ok(has(W(bearR, [36, 30]), 'rsitrap'), 'oversold 20-35 in a bear regime = trap warning');
assert.ok(!has(W(bearR, [36, 38]), 'rsitrap'));
// ceiling break / regime breakdown -------------------------------------------
assert.ok(has(W(k => 40 + (k % 4) * 4, [55, 63]), 'rsiceiling'), 'weekly RSI above 60 after 12 weeks below 60');
assert.ok(!has(W(k => 40 + (k % 4) * 7, [55, 63]), 'rsiceiling'), 'was already above 60 recently (61)');
assert.ok(has(W(k => 45 + (k % 4) * 5, [41, 36]), 'rsibreakdown'), 'close below 38 after holding 40+');
assert.ok(!has(W(k => 45 + (k % 4) * 5, [41, 39]), 'rsibreakdown'), '39 is not a decisive break below 38');
// every RSI rule is strictly bull or bear; the trap is a bearish-side warning, never bullish
assert.ok(S.RSIS.every(r => r.bias === 'bull' || r.bias === 'bear'));
assert.strictEqual(S.RSIS.find(r => r.k === 'rsitrap').bias, 'bear');
assert.ok(S.RSIS.find(r => r.k === 'rsitrap').warn);
// daily divergence (hand-built lows / highs and RSI) --------------------------
function bars(n, f) { const b = { o: [], h: [], l: [], c: [] }; for (let i = 0; i < n; i++) { const c = f(i); b.o.push(c); b.h.push(c + 1); b.l.push(c - 1); b.c.push(c); } return b; }
{
  const b = bars(60, () => 100), r = Array(60).fill(50);
  b.l[40] = 90; r[40] = 33;         // earlier low, RSI 33 (30-40)
  b.l[58] = 88; r[58] = 41;         // newer lower low, RSI higher low
  r[59] = 44;                       // rising today
  assert.ok(S.rsiDiv(b, r, 'bull'), 'bullish divergence');
  const r2 = r.slice(); r2[58] = 30; assert.ok(!S.rsiDiv(b, r2, 'bull'), 'RSI lower low: no divergence');
  const r3 = r.slice(); r3[40] = 48; assert.ok(!S.rsiDiv(b, r3, 'bull'), 'earlier RSI 48 is not out of 30-40');
  const r4 = r.slice(); r4[59] = 39; assert.ok(!S.rsiDiv(b, r4, 'bull'), 'RSI not rising today');
}
{
  const b = bars(60, () => 100), r = Array(60).fill(50);
  b.h[40] = 110; r[40] = 74;        // earlier high, RSI 74 (60-75+)
  b.h[58] = 112; r[58] = 63;        // newer higher high, RSI lower high
  r[59] = 60;                       // rolling over
  assert.ok(S.rsiDiv(b, r, 'bear'), 'bearish divergence');
  const r2 = r.slice(); r2[58] = 78; assert.ok(!S.rsiDiv(b, r2, 'bear'), 'RSI higher high: no divergence');
  const r3 = r.slice(); r3[40] = 55; assert.ok(!S.rsiDiv(b, r3, 'bear'), 'earlier RSI 55 is below 60');
}
// end to end on a 1-year daily series: rows land in the RSI family with bull / bear only
{
  const t0 = Date.UTC(2025, 11, 1, 4), b = { t: [], o: [], h: [], l: [], c: [], v: [], real: [], ohlc: false };
  for (let i = 0; i < 260; i++) { const c = 100 + i * 0.4 + Math.sin(i / 6) * 6; b.t.push(t0 + Math.floor(i / 5) * 7 * 864e5 + (i % 5) * 864e5); b.o.push(c); b.h.push(c + 1); b.l.push(c - 1); b.c.push(c); b.v.push(1); b.real.push(false); }
  const rs = S.rsiSignals(b);
  rs.forEach(x => { assert.strictEqual(x.k, 'rsi'); assert.ok(x.bias === 'bull' || x.bias === 'bear'); assert.ok(x.soft); });
  const all = S.patterns(b).filter(x => x.k === 'rsi'); assert.strictEqual(all.length, rs.length);
}
console.log('rsi signals: all passed');
