/* node tests/datacheck.test.js - 2.19.4: duplicate holdings (same person, same holding, same broker), merge maths,
 * stray single-word names, and the migration of the new state fields (unassigned folders, dupOk) being idempotent. */
'use strict';
var assert = require('assert');
var D = require('../js/datacheck.js'), C = require('../js/core.js');
var fails = 0;
function check(name, fn) { try { fn(); console.log('ok   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + ': ' + e.message); } }
var canon = C.brokerCanon;
function st() {
  return {
    persons: [{ id: 'p1', name: 'Rhythm Dugar' }, { id: 'p2', name: 'Rhythm' }, { id: 'p3', name: 'Priya Dugar' }, { id: 'p4', name: 'Priya' }, { id: 'p5', name: 'Rajiv Dugar HUF', entity: 'HUF' }, { id: 'p6', name: 'Rajiv Dugar' }],
    members: [{ id: 'm1', personId: 'p1', broker: 'Kotak' }, { id: 'm1b', personId: 'p1', broker: 'Kotak' }, { id: 'm2', personId: 'p1', broker: 'ICICI' }, { id: 'm3', personId: 'p3', broker: 'Kotak' }],
    holdings: [
      { id: 'a', memberId: 'm1', type: 'stock', symbol: 'TCS', exchange: 'NSE', qty: 10, avgPrice: 3000, buyDate: '2024-05-10', source: 'Kotak' },
      { id: 'b', memberId: 'm1b', type: 'stock', symbol: 'TCS.NS', qty: 5, avgPrice: 3600, buyDate: '2023-01-02', source: 'Kotak Securities', isin: 'INE467B01029' },
      { id: 'c', memberId: 'm2', type: 'stock', symbol: 'TCS', qty: 4, avgPrice: 3500, source: 'ICICI' },            // other broker: not a duplicate
      { id: 'd', memberId: 'm3', type: 'stock', symbol: 'TCS', qty: 4, avgPrice: 3500, source: 'Kotak' },            // other person
      { id: 'e', memberId: 'm1', type: 'stock', symbol: 'TCS', qty: 2, avgPrice: 3550, position: 'short', source: 'Kotak' }, // short: separate
      { id: 'f', memberId: 'm1', type: 'stock', symbol: 'INFY', qty: 0, avgPrice: 1500, source: 'Kotak' },          // sold: ignored
      { id: 'g', memberId: 'm1', type: 'mf', schemeCode: '120503', units: 100, invested: 5000, folio: '111', source: 'Kotak' },
      { id: 'h', memberId: 'm1', type: 'mf', schemeCode: '120503', units: 50, invested: 3000, folio: '', source: 'Kotak', buyDate: '2022-03-01' },
      { id: 'i', memberId: 'm1', type: 'mf', schemeCode: '999', units: 10, invested: 100, folio: 'A1', source: 'Kotak' },
      { id: 'j', memberId: 'm1', type: 'mf', schemeCode: '999', units: 10, invested: 100, folio: 'B2', source: 'Kotak' }, // two folios: separate
      { id: 'k', memberId: 'm1', type: 'fd', bank: 'SBI', principal: 100000 },
      { id: 'l', memberId: 'm1', type: 'fd', bank: 'SBI', principal: 100000 }                                       // FDs never compared
    ]
  };
}
check('holding keys: ISIN / symbol / scheme code; FD not compared', function () {
  assert.deepStrictEqual(D.holdingKeys({ type: 'stock', symbol: 'tcs.ns' }), ['stock:S:TCS']);
  assert.deepStrictEqual(D.holdingKeys({ type: 'stock', symbol: 'TCS', isin: 'INE467B01029' }), ['stock:I:INE467B01029', 'stock:S:TCS']);
  assert.deepStrictEqual(D.holdingKeys({ type: 'mf', schemeCode: 120503 }), ['mf:C:120503']);
  assert.deepStrictEqual(D.holdingKeys({ type: 'fd' }), []);
});
check('same person + same holding + same broker across two folders = duplicate (symbol-only entry matches the ISIN one); other broker / person / short / sold are not', function () {
  var g = D.findDuplicates(st(), { canon: canon });
  var tcs = g.filter(function (x) { return x.holdings[0].type === 'stock'; });
  assert.strictEqual(tcs.length, 1);
  assert.deepStrictEqual(tcs[0].ids, ['a', 'b']);
  assert.strictEqual(tcs[0].personId, 'p1'); assert.strictEqual(tcs[0].broker, canon('Kotak'));
});
check('funds: blank folio joins the only folio; two different folios stay separate', function () {
  var g = D.findDuplicates(st(), { canon: canon });
  var mf = g.filter(function (x) { return x.holdings[0].type === 'mf'; });
  assert.strictEqual(mf.length, 1); assert.deepStrictEqual(mf[0].ids, ['g', 'h']);
});
check("'keep both' signature hides the group; a third copy later brings it back", function () {
  var s = st(), isStock = function (x) { return x.holdings[0].type === 'stock'; };
  s.dupOk = [D.groupSig(['b', 'a'])];
  assert.strictEqual(D.findDuplicates(s, { canon: canon }).filter(isStock).length, 0);
  s.holdings.push({ id: 'z', memberId: 'm1', type: 'stock', symbol: 'TCS', qty: 1, avgPrice: 1, source: 'Kotak' });
  assert.strictEqual(D.findDuplicates(s, { canon: canon }).filter(isStock).length, 1);
});
check('merge stocks: qty added, weighted average cost, earliest buy date kept, ISIN filled', function () {
  var s = st(), r = D.mergeHoldings([s.holdings[0], s.holdings[1]]);
  assert.strictEqual(r.keepId, 'b'); // bought first
  assert.deepStrictEqual(r.removeIds, ['a']);
  assert.strictEqual(r.fields.qty, 15);
  assert.strictEqual(r.fields.avgPrice, 3200); // (10*3000 + 5*3600) / 15
  assert.strictEqual(r.fields.buyDate, '2023-01-02');
  assert.strictEqual(r.fields.isin, undefined); // keep already has it
  var r2 = D.mergeHoldings([s.holdings[1], s.holdings[0]]); assert.strictEqual(r2.fields.avgPrice, 3200);
});
check('merge funds: units and invested added, earliest date, folio filled from the other entry', function () {
  var s = st(), r = D.mergeHoldings([s.holdings[6], s.holdings[7]]);
  assert.strictEqual(r.keepId, 'h'); assert.strictEqual(r.fields.units, 150); assert.strictEqual(r.fields.invested, 8000);
  assert.strictEqual(r.fields.buyDate, '2022-03-01'); assert.strictEqual(r.fields.folio, '111');
  assert.strictEqual(D.mergeHoldings([s.holdings[6]]), null);
});
check('dd-mm-yyyy and ISO buy dates compare correctly', function () {
  var r = D.mergeHoldings([{ id: 'x', qty: 1, avgPrice: 10, buyDate: '05-01-2024' }, { id: 'y', qty: 1, avgPrice: 20, buyDate: '2023-12-31' }]);
  assert.strictEqual(r.keepId, 'y'); assert.strictEqual(r.fields.buyDate, '2023-12-31'); assert.strictEqual(r.fields.avgPrice, 15);
});
check('stray names: single-word names that are a word of a fuller name; HUF / unrelated skipped', function () {
  var r = D.strayNames(st().persons);
  assert.deepStrictEqual(r.map(function (x) { return x.name; }), ['Rhythm', 'Priya']);
  assert.deepStrictEqual(r[0].like.map(function (x) { return x.name; }), ['Rhythm Dugar']);
  assert.deepStrictEqual(D.strayNames([{ id: 1, name: 'Rajiv' }, { id: 2, name: 'Rajiv Dugar HUF' }]), []);
  assert.deepStrictEqual(D.strayNames([{ id: 1, name: 'Anu' }, { id: 2, name: 'Anupam Jain' }]), []);
});
check('migrate: unassigned sub-folder stays without a main name (no re-created "Rhythm"), and is idempotent', function () {
  var s = { persons: [{ id: 'p1', name: 'Rhythm Dugar' }], members: [{ id: 'm1', personId: 'p1', name: 'Rhythm Dugar · Kotak', broker: 'Kotak' }, { id: 'm9', personId: '', unassigned: true, name: 'Rhythm · Zerodha', broker: 'Zerodha', fromName: 'Rhythm' }], holdings: [{ id: 'h1', memberId: 'm9', type: 'stock', symbol: 'TCS', qty: 1, avgPrice: 1, source: 'Zerodha' }] };
  var a = C.migrate(JSON.parse(JSON.stringify(s)));
  assert.strictEqual(a.persons.length, 1);
  var m9 = a.members.filter(function (m) { return m.id === 'm9'; })[0];
  assert.strictEqual(m9.personId, ''); assert.strictEqual(m9.unassigned, true); assert.strictEqual(m9.fromName, 'Rhythm');
  assert.deepStrictEqual(a.dupOk, []);
  var b = C.migrate(JSON.parse(JSON.stringify(a)));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(b)), JSON.parse(JSON.stringify(a)));
});
check('migrate: assigned again -> flag dropped; old states without the new fields still load', function () {
  var a = C.migrate({ persons: [{ id: 'p1', name: 'X Y' }], members: [{ id: 'm1', personId: 'p1', unassigned: true, name: 'X' }], holdings: [] });
  assert.strictEqual(a.members[0].unassigned, undefined);
  var old = C.migrate({ persons: [{ id: 'p1', name: 'X Y' }], members: [{ id: 'm1', personId: 'p1', name: 'X' }], holdings: [], dupOk: ['a+b', 'a+b', 5] });
  assert.deepStrictEqual(old.dupOk, ['a+b']);
});
if (fails) { console.log(fails + ' failed'); process.exit(1); } else console.log('all checks passed');
