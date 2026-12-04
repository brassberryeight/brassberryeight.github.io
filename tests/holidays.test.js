/* node tests/holidays.test.js - 2.18.0: NSE / BSE weekday holidays are not trading days (market-open flag, last session,
 * previous trading day) and user-added closures are validated. */
'use strict';
var assert = require('assert');
var C = require('../js/core.js'), H = require('../js/holidays.js');
var fails = 0;
function check(name, fn) { try { fn(); console.log('ok   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + ': ' + e.message); } }
// IST wall clock -> epoch ms
function ist(key, hh, mm) { return Date.parse(key + 'T00:00:00Z') + ((hh * 60 + mm) * 60000) - 5.5 * 3600000; }

check('official 2026 list: 15 weekday closures from the NSE circular + the 15 Jan election day', function () {
  assert.strictEqual(Object.keys(H.HOLIDAYS).length, 16);
  Object.keys(H.HOLIDAYS).forEach(function (k) { var d = new Date(k + 'T00:00:00Z').getUTCDay(); assert.ok(d >= 1 && d <= 5, k + ' must be a weekday'); });
});
check('Christmas 2026 (Fri) at 11:00 IST: market NOT open', function () { assert.strictEqual(C.isMarketOpen(ist('2026-12-25', 11, 0)), false); });
check('normal Friday 18 Dec 2026 at 11:00 IST: open; 15:31 closed; 09:14 closed', function () {
  assert.strictEqual(C.isMarketOpen(ist('2026-12-18', 11, 0)), true);
  assert.strictEqual(C.isMarketOpen(ist('2026-12-18', 15, 31)), false);
  assert.strictEqual(C.isMarketOpen(ist('2026-12-18', 9, 14)), false);
});
check('weekend still closed', function () { assert.strictEqual(C.isMarketOpen(ist('2026-12-19', 11, 0)), false); });
check('last session on Christmas afternoon is Thu 24 Dec', function () { assert.strictEqual(C.lastSessionKey(ist('2026-12-25', 14, 0)), '2026-12-24'); });
check('Mon 28 Dec morning looks back past the weekend AND Christmas: last session Thu 24 Dec', function () { assert.strictEqual(C.lastSessionKey(ist('2026-12-28', 8, 0)), '2026-12-24'); });
check('prev trading day skips holiday + weekend (Mon 26 Jan 2026 -> Fri 23 Jan; Wed 4 Mar -> Mon 2 Mar)', function () {
  assert.strictEqual(C.prevWeekdayKey('2026-01-27'), '2026-01-23');
  assert.strictEqual(C.prevWeekdayKey('2026-03-04'), '2026-03-02');
});
check('a NAV dated the day before a holiday is current on the holiday', function () {
  assert.strictEqual(C.navIsCurrent({ date: '24-12-2026' }, ist('2026-12-25', 20, 0)), true);
});
check('user holidays: valid dates kept, junk and impossible dates dropped, sorted, de-duplicated', function () {
  var ok = C.setExtraHolidays(['2027-01-26', ' 2027-01-26 ', '2027-02-30', 'tomorrow', '', null, '2026-12-31']);
  assert.deepStrictEqual(ok, ['2026-12-31', '2027-01-26']);
  assert.strictEqual(C.isMarketOpen(ist('2027-01-26', 11, 0)), false);
  assert.strictEqual(C.isMarketOpen(ist('2027-01-27', 11, 0)), true);
});
check('clearing the user list restores trading on those days', function () { C.setExtraHolidays([]); assert.strictEqual(C.isMarketOpen(ist('2027-01-27', 11, 0)), true); assert.strictEqual(C.isHoliday('2027-01-26'), false); });
check('coverage flag: 2027 has no built-in list yet', function () { assert.strictEqual(H.covered('2026-12-03'), true); assert.strictEqual(H.covered('2027-01-04'), false); });
check('upcoming() lists the next closures in order', function () {
  var u = H.upcoming('2026-12-03', 3); assert.deepStrictEqual(u.map(function (x) { return x[0]; }), ['2026-12-25']);
});
console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
