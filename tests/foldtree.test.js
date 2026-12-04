/* node tests/foldtree.test.js - 2.19.5: collapsible folder groups (main name › sub-folder) in holdings lists:
 * tree + totals, remembered open / closed state (only open groups stored), Expand / Collapse all, migration. */
'use strict';
var assert = require('assert');
var F = require('../js/foldtree.js'), C = require('../js/core.js');
var fails = 0;
function check(name, fn) { try { fn(); console.log('ok   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + ': ' + e.message); } }
var INFO = {
  m1: { personId: 'p1', personName: 'Rajiv Dugar', folderName: 'Angel One' },
  m2: { personId: 'p1', personName: 'Rajiv Dugar', folderName: 'Zerodha' },
  m3: { personId: 'p2', personName: 'Indra Devi Dugar', folderName: 'Kotak' },
  m4: { personId: '', folderName: 'Old folder' }
};
var info = function (mid) { return INFO[mid]; };
var rows = [
  { id: 'a', memberId: 'm1', invested: 100, value: 150, pnl: 50, dayChange: 5 },
  { id: 'b', memberId: 'm2', invested: 200, value: 180, pnl: -20, dayChange: -2 },
  { id: 'c', memberId: 'm1', invested: 50, value: 70, pnl: 20, dayChange: 1 },
  { id: 'd', memberId: 'm3', invested: 1000, value: 1200, pnl: 200, dayChange: 10 },
  { id: 'e', memberId: 'm4', invested: 10, value: 'x', pnl: NaN, dayChange: undefined }
];

check('groups by main name then sub-folder, largest value first, row order kept', function () {
  var t = F.build(rows, info);
  assert.deepStrictEqual(t.map(function (p) { return p.key; }), ['p:p2', 'p:p1', 'p:__none']);
  var r = t[1];
  assert.strictEqual(r.name, 'Rajiv Dugar');
  assert.deepStrictEqual(r.folders.map(function (f) { return f.name; }), ['Angel One', 'Zerodha']);
  assert.deepStrictEqual(r.folders[0].rows.map(function (x) { return x.id; }), ['a', 'c']);
  assert.strictEqual(t[2].name, 'Not under a name');
  assert.strictEqual(t[2].folders[0].key, 'f:m4');
});
check('totals per folder and per main name (bad numbers count as 0)', function () {
  var t = F.build(rows, info), r = t[1], ao = r.folders[0];
  assert.deepStrictEqual([ao.tot.n, ao.tot.invested, ao.tot.value, ao.tot.pnl, ao.tot.day], [2, 150, 220, 70, 6]);
  assert.deepStrictEqual([r.tot.n, r.tot.invested, r.tot.value, r.tot.pnl, r.tot.day], [3, 350, 400, 50, 4]);
  assert.ok(Math.abs(r.tot.pnlPct - 50 / 350 * 100) < 1e-9);
  assert.ok(Math.abs(r.tot.dayPct - 4 / 396 * 100) < 1e-9);
  assert.deepStrictEqual([t[2].tot.n, t[2].tot.value, t[2].tot.pnl], [1, 0, 0]);
  assert.deepStrictEqual(F.build([], info), []);
  assert.deepStrictEqual(F.build(null, info), []);
});
check('keys lists every group, main names before their folders', function () {
  assert.deepStrictEqual(F.keys(F.build(rows, info)), ['p:p2', 'f:m3', 'p:p1', 'f:m1', 'f:m2', 'p:__none', 'f:m4']);
});
check('collapsed by default; toggle / setOpen remember open groups only', function () {
  assert.strictEqual(F.isOpen({}, 'f:m1'), false);
  assert.strictEqual(F.isOpen(undefined, 'f:m1'), false);
  var m = F.setOpen({}, 'f:m1');
  assert.deepStrictEqual(m, { 'f:m1': 1 });
  assert.strictEqual(F.isOpen(m, 'f:m1'), true);
  var m2 = F.setOpen(m, 'f:m1');
  assert.deepStrictEqual(m2, {});
  assert.deepStrictEqual(m, { 'f:m1': 1 }, 'input not mutated');
  assert.deepStrictEqual(F.setOpen(m, 'p:p1', true), { 'f:m1': 1, 'p:p1': 1 });
  assert.deepStrictEqual(F.setOpen(m, 'p:p1', false), { 'f:m1': 1 });
});
check('Expand all / Collapse all touch only the listed groups', function () {
  var keys = ['p:p1', 'f:m1', 'f:m2'];
  var m = F.setAll({ 'f:other': 1 }, keys, true);
  assert.deepStrictEqual(m, { 'f:other': 1, 'p:p1': 1, 'f:m1': 1, 'f:m2': 1 });
  assert.strictEqual(F.allOpen(m, keys), true);
  var c = F.setAll(m, keys, false);
  assert.deepStrictEqual(c, { 'f:other': 1 });
  assert.strictEqual(F.allOpen(c, keys), false);
  assert.strictEqual(F.allOpen(F.setOpen(c, 'p:p1', true), keys), false);
  assert.strictEqual(F.allOpen({}, []), false);
});
check('clean drops broken saved values (idempotent)', function () {
  assert.deepStrictEqual(F.clean(null), {});
  assert.deepStrictEqual(F.clean('x'), {});
  assert.deepStrictEqual(F.clean([1, 2]), {});
  var dirty = { 'f:m1': 1, 'p:p1': true, 'f:m2': 0, 'zz': 1, 'f:': 1, 'f:a b': 1, 'p:p3': 'yes' };
  var c = F.clean(dirty);
  assert.deepStrictEqual(c, { 'f:m1': 1, 'p:p1': 1 });
  assert.deepStrictEqual(F.clean(c), c);
});
check('Core.migrate: settings.foldOpen added for old states, cleaned, idempotent', function () {
  var old = { members: [{ id: 'm1', name: 'Rajiv Dugar · Angel One' }], holdings: [], settings: { theme: 'dark' } };
  var s1 = C.migrate(JSON.parse(JSON.stringify(old)));
  assert.deepStrictEqual(s1.settings.foldOpen, {});
  assert.strictEqual(s1.settings.theme, 'dark');
  var withOpen = JSON.parse(JSON.stringify(s1)); withOpen.settings.foldOpen = { 'f:m1': 1, bad: 1, 'p:x': 2 };
  var s2 = C.migrate(withOpen);
  assert.deepStrictEqual(s2.settings.foldOpen, { 'f:m1': 1 });
  var s3 = C.migrate(JSON.parse(JSON.stringify(s2)));
  assert.deepStrictEqual(s3.settings.foldOpen, { 'f:m1': 1 });
  assert.strictEqual(JSON.stringify(s3.members), JSON.stringify(s2.members));
  var broken = JSON.parse(JSON.stringify(s1)); broken.settings.foldOpen = ['f:m1'];
  assert.deepStrictEqual(C.migrate(broken).settings.foldOpen, {});
});

if (fails) { console.log(fails + ' failed'); process.exit(1); }
console.log('all checks passed');
