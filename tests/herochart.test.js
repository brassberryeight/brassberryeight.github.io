/* node tests/herochart.test.js - 2.19.3: Home hero Nifty chart parsing (latest IST session, previous close from the
 * session before), SVG paths, Indian number format and gold ticker strings. */
'use strict';
var assert = require('assert');
var H = require('../js/herochart.js'), Hol = require('../js/holidays.js');
var fails = 0;
function check(name, fn) { try { fn(); console.log('ok   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + ': ' + e.message); } }
function ist(key, hh, mm) { return Date.parse(key + 'T00:00:00Z') + (hh * 60 + mm) * 60000 - 5.5 * 3600000; }
// two sessions of 5-min bars: Wed 2 Dec closes at 25670, Thu 3 Dec trades 25776.5 -> 25648.5
function chart(extraMeta, todayBars) {
  var ts = [], cl = [];
  [[ '2026-12-02', [25700, 25750, null, 25670]], ['2026-12-03', todayBars || [25776.5, 25820, 25480.75, 25648.5]]].forEach(function (d) {
    d[1].forEach(function (v, i) { ts.push(Math.floor(ist(d[0], 9, 15 + i * 5) / 1000)); cl.push(v); });
  });
  var meta = Object.assign({ symbol: '^NSEI', regularMarketPrice: 25648.5, regularMarketTime: Math.floor(ist('2026-12-03', 15, 30) / 1000), chartPreviousClose: 25607.2, previousClose: 25893.2, fulldayChange: -21.5, range: '5d' }, extraMeta || {});
  return JSON.stringify({ chart: { result: [{ meta: meta, timestamp: ts, indicators: { quote: [{ close: cl }] } }] } });
}
check('latest session only, previous close = last bar of the session before (not Yahoo previousClose)', function () {
  var s = H.parseSession(chart());
  assert.strictEqual(s.day, '2026-12-03');
  assert.strictEqual(s.points.length, 4);
  assert.strictEqual(s.prevClose, 25670);
  assert.strictEqual(s.price, 25648.5);
  assert.ok(Math.abs(s.chg + 21.5) < 1e-9);
  assert.ok(Math.abs(s.pct + 0.08375) < 1e-4);
  assert.strictEqual(s.hi, 25820); assert.strictEqual(s.lo, 25480.75);
});
check('null closes are skipped', function () { var s = H.parseSession(chart()); assert.ok(s.points.every(function (p) { return p[1] > 0; })); });
check('one-session reply: previous close from meta.fulldayChange', function () {
  var j = JSON.parse(chart()); var r = j.chart.result[0];
  r.timestamp = r.timestamp.slice(4); r.indicators.quote[0].close = r.indicators.quote[0].close.slice(4);
  var s = H.parseSession(j); assert.strictEqual(s.prevClose, 25670);
});
check('meta price newer than the last bar is appended to the line', function () {
  var s = H.parseSession(chart({ regularMarketPrice: 25700 })); assert.strictEqual(s.points[s.points.length - 1][1], 25700); assert.strictEqual(s.price, 25700);
});
check('error reply throws (fallback SVG stays)', function () { assert.throws(function () { H.parseSession('{"chart":{"result":null,"error":{"description":"No data found"}}}'); }, /No data/); });
check('chart paths: x within the 09:15-15:30 session, area closed, prev-close line inside the box', function () {
  var s = H.parseSession(chart()), p = H.chartPaths(s, 1000, 300, 20, 30);
  assert.ok(/^M0\.0 /.test(p.line));
  assert.ok(/Z$/.test(p.area));
  assert.ok(p.prevY >= 20 && p.prevY <= 270);
  assert.ok(p.lastX > 0 && p.lastX < 100, 'a 15-minute session sits at the left: ' + p.lastX);
  assert.strictEqual(p.up, false);
  assert.strictEqual(H.chartPaths({ points: [[1, 2]] }, 10, 10), null);
});
check('Indian number format', function () {
  assert.strictEqual(H.fmtNum(8336737.5), '83,36,737.50');
  assert.strictEqual(H.fmtNum(25648.5), '25,648.50');
  assert.strictEqual(H.fmtNum(999.456, 1), '999.5');
  assert.strictEqual(H.fmtNum(-1234567, 0), '-12,34,567');
  assert.strictEqual(H.fmtNum(NaN), '—');
});
check('ticker item: price, signed change, % and direction', function () {
  var t = H.tickerItem('GOLD', { price: 132450, prev: 131000 }, { rupee: true, dp: 0 });
  assert.strictEqual(t.price, '₹1,32,450'); assert.strictEqual(t.chg, '+1,450'); assert.strictEqual(t.pct, '+1.11%'); assert.strictEqual(t.dir, 1);
  var d = H.tickerItem('NIFTY', { price: 25648.5, chg: -21.5, pct: -0.0838 });
  assert.strictEqual(d.chg, '−21.50'); assert.strictEqual(d.pct, '−0.08%'); assert.strictEqual(d.dir, -1);
});
check("ticker item: missing data shows '—', never an error", function () {
  var t = H.tickerItem('SILVER', null, { rupee: true });
  assert.strictEqual(t.price, '—'); assert.strictEqual(t.chg, ''); assert.strictEqual(t.pct, ''); assert.strictEqual(t.dir, 0);
  assert.strictEqual(H.tickerItem('X', { price: 10 }).pct, '');
  assert.strictEqual(H.tickerItem('G', { price: 100, approx: true }, { rupee: true, dp: 0 }).price, '₹100 ≈');
});
check('status line: open / holiday name / weekend', function () {
  assert.strictEqual(H.statusLine(ist('2026-12-18', 11, 0), true, Hol), 'Market open');
  assert.strictEqual(H.statusLine(ist('2026-12-25', 11, 0), false, Hol), 'Market closed · Christmas');
  assert.strictEqual(H.statusLine(ist('2026-12-19', 11, 0), false, Hol), 'Market closed · weekend');
  assert.strictEqual(H.statusLine(ist('2026-12-18', 17, 0), false, Hol), 'Market closed');
});
check('session label', function () {
  var s = H.parseSession(chart());
  assert.strictEqual(H.sessionLabel(s, false), 'Last session · Thu 3 Dec');
  assert.strictEqual(H.sessionLabel(s, true), 'Live · 15:30 IST');
});
if (fails) { console.log(fails + ' failed'); process.exit(1); } else console.log('all checks passed');
