/* node tests/heatcols.test.js - 3.12: Home "sorted by % change" rows carry LTP / NAV and today's ₹ gain (overall ₹ P&L in Overall mode). */
var assert = require('assert'), fs = require('fs'), path = require('path');
var root = path.join(__dirname, '..');
var app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
var fails = 0;
function check(name, fn) { try { fn(); console.log('ok   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + ': ' + e.message); } }

var i0 = app.indexOf('function heatItemsFor('), i1 = app.indexOf('function heatCap(');
var src = app.slice(i0, i1);
// fake sample data only
var A = { aggregateStocks: function () { return [
  { ys: 'AAA.NS', label: 'AAA', value: 197000, price: 1234.5, hasPrice: true, priceSource: 'live', dayPct: 4.99, dayChange: 9412, invested: 150000, pnl: 47000 },
  { ys: 'BBB.NS', label: 'BBB', value: 50000, price: 500, hasPrice: true, priceSource: 'stale', dayPct: NaN, dayChange: 0, invested: 60000, pnl: -10000 },
  { ys: 'CCC.NS', label: 'CCC', value: 20000, price: NaN, hasPrice: false, priceSource: 'cost', dayPct: NaN, dayChange: 0, invested: 20000, pnl: 0 }
]; } };
var heatItemsFor = new Function('A', 'CACHE', src + '; return heatItemsFor;')(A, { quotes: {}, stats: {} });
var rows = [
  { id: 'm1', type: 'mf', name: 'Fund One', value: 80000, pnl: 8000, pnlPct: 11.1, dayChange: 320, dayChangePct: 0.4, m: { hasPrice: true, price: 45.1234, dayKnown: true, priceSource: 'nav' } },
  { id: 'm2', type: 'mf', name: 'Fund Two', value: 30000, pnl: 1000, pnlPct: 3.4, dayChange: 0, dayChangePct: 0, m: { hasPrice: true, price: 210, dayKnown: false, priceSource: 'nav' } },
  { id: 'f1', type: 'fd', name: 'FD', h: { bank: 'SBI' }, value: 100000, pnl: 4000, pnlPct: 4, dayChange: 0, m: { hasPrice: false, priceSource: 'cost' } }
];
function by(list, k) { var o = {}; list.forEach(function (x) { o[x.label] = x; }); return o[k]; }

check('stocks today: LTP and today ₹ gain; unknown day move gives NaN (shown as —), not 0', function () {
  var l = heatItemsFor(rows, 'day', 'stocks', 80);
  assert.strictEqual(by(l, 'AAA').ltp, 1234.5); assert.strictEqual(by(l, 'AAA').amt, 9412); assert.strictEqual(by(l, 'AAA').ltpKind, 'LTP');
  assert.ok(isNaN(by(l, 'BBB').amt)); assert.strictEqual(by(l, 'BBB').ltp, 500);
  assert.ok(isNaN(by(l, 'CCC').amt)); assert.ok(isNaN(by(l, 'CCC').ltp));
});
check('overall mode: ₹ is the overall P&L', function () {
  var l = heatItemsFor(rows, 'pnl', 'stocks', 80);
  assert.strictEqual(by(l, 'AAA').amt, 47000); assert.strictEqual(by(l, 'BBB').amt, -10000); assert.ok(isNaN(by(l, 'CCC').amt));
});
check('all assets: funds show NAV; fund without a current previous NAV is unknown; FD has no LTP', function () {
  var l = heatItemsFor(rows, 'day', 'all', 80);
  assert.strictEqual(by(l, 'Fund One').ltpKind, 'NAV'); assert.strictEqual(by(l, 'Fund One').ltp, 45.1234); assert.strictEqual(by(l, 'Fund One').amt, 320);
  assert.ok(isNaN(by(l, 'Fund Two').amt)); assert.ok(isNaN(by(l, 'Fund Two').pct));
  assert.ok(isNaN(by(l, 'SBI FD').ltp)); assert.ok(isNaN(by(l, 'SBI FD').amt));
  assert.strictEqual(heatItemsFor(rows, 'pnl', 'all', 80).filter(function (x) { return x.label === 'SBI FD'; })[0].amt, 4000);
});
check('column rows blur ₹ amounts under Hide amounts but keep LTP visible', function () {
  var d = app.slice(app.indexOf('function drawColumns('), app.indexOf('function treemapItems('));
  assert.ok(/cr-a[^\n]*data-amt/.test(d), 'today ₹ gain carries data-amt');
  assert.ok(/<span data-amt>' \+ C\.fmtShort\(it\.value\)/.test(d), 'value carries data-amt');
  assert.ok(!/cr-ltp"[^>]*data-amt/.test(d), 'LTP not blurred');
});
console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0);
