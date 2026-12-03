/* node tests/fdmatch.test.js — FD filing (2.8.1): receipt holder -> person, bank name -> bank sub-account, tree totals. */
'use strict';
var assert = require('assert');
var M = require('../js/fdmatch.js');
var fails = 0;
function check(name, fn) { try { fn(); console.log('ok   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + ': ' + e.message); } }

var persons = [{ id: 'p1', name: 'Indra Devi Dugar' }, { id: 'p2', name: 'Rajiv Dugar' }, { id: 'p3', name: 'Vimal Singh Dugar' }];
var folders = [
  { id: 'f1', name: 'Indra Devi Dugar · Kotak', personId: 'p1', kind: 'fd', broker: 'Kotak' },
  { id: 'f2', name: 'Indra Devi Dugar · Union Bank', personId: 'p1', kind: 'fd' },
  { id: 'f3', name: 'Rajiv Dugar · HDFC Bank Ltd', personId: 'p2', kind: 'fd', broker: 'HDFC Bank Ltd' },
  { id: 'f4', name: 'Rajiv Dugar · Zerodha', personId: 'p2', kind: 'demat', broker: 'Zerodha' }
];

check('scanned INDRA DEVI DUGAR = Indra Devi Dugar', function () { assert.strictEqual(M.matchPerson('INDRA DEVI DUGAR', persons).id, 'p1'); });
check('extra spaces / title / word order', function () {
  assert.strictEqual(M.matchPerson('  Smt.  indra   devi  dugar ', persons).id, 'p1');
  assert.strictEqual(M.matchPerson('DUGAR INDRA DEVI', persons).id, 'p1');
});
check('initials in any order: I D Dugar, Dugar I. D., Indra D Dugar', function () {
  assert.strictEqual(M.matchPerson('I D Dugar', persons).id, 'p1');
  assert.strictEqual(M.matchPerson('Dugar I. D.', persons).id, 'p1');
  assert.strictEqual(M.matchPerson('Indra D. Dugar', persons).id, 'p1');
  assert.strictEqual(M.matchPerson('R Dugar', persons).id, 'p2');
});
check('same surname, different person: no false match', function () {
  assert.strictEqual(M.matchPerson('Sunita Dugar', persons), null);
  assert.strictEqual(M.matchPerson('Dugar', persons), null);
  assert.strictEqual(M.sameName('Rajiv Dugar', 'Indra Devi Dugar'), false);
});
check('bank aliases: Union Bank = UBI = Union Bank of India', function () {
  assert.ok(M.sameBank('Union Bank', 'UBI')); assert.ok(M.sameBank('Union Bank of India', 'union bank'));
  assert.strictEqual(M.bankName('UBI'), 'Union Bank of India');
});
check('bank aliases: HDFC = HDFC Bank Ltd = HDFC Bank Limited; SBI = State Bank of India', function () {
  assert.ok(M.sameBank('HDFC', 'HDFC Bank Ltd')); assert.ok(M.sameBank('HDFC Bank Limited', 'hdfc bank'));
  assert.ok(M.sameBank('SBI', 'State Bank of India')); assert.ok(M.sameBank('Kotak', 'Kotak Mahindra Bank Ltd.'));
});
check('different banks stay different (Bank of India vs Union Bank of India vs Indian Bank)', function () {
  assert.ok(!M.sameBank('Bank of India', 'Union Bank of India'));
  assert.ok(!M.sameBank('Indian Bank', 'Indian Overseas Bank'));
  assert.ok(!M.sameBank('HDFC Bank', 'ICICI Bank'));
});
check('bank sub-account found by folder name / broker', function () {
  assert.strictEqual(M.findBankFolder(folders, 'p1', 'Union Bank of India').id, 'f2');
  assert.strictEqual(M.findBankFolder(folders, 'p1', 'Kotak Mahindra Bank').id, 'f1');
  assert.strictEqual(M.findBankFolder(folders, 'p2', 'HDFC').id, 'f3');
  assert.strictEqual(M.findBankFolder(folders, 'p2', 'Union Bank'), null);
});
check('filing plan: scanned receipt -> existing person + existing bank folder', function () {
  var f = M.planFiling({ holder: 'INDRA DEVI DUGAR', bank: 'Union Bank of India', persons: persons, folders: folders });
  assert.strictEqual(f.person.id, 'p1'); assert.strictEqual(f.folder.id, 'f2'); assert.ok(!f.personNew && !f.folderNew);
});
check('filing plan: new bank for a known person, and a new person', function () {
  var f = M.planFiling({ holder: 'Rajiv Dugar', bank: 'Union Bank', persons: persons, folders: folders });
  assert.strictEqual(f.person.id, 'p2'); assert.ok(f.folderNew); assert.strictEqual(f.bank, 'Union Bank of India');
  var g = M.planFiling({ holder: 'SUNITA DUGAR', bank: 'hdfc bank ltd', persons: persons, folders: folders });
  assert.ok(g.personNew); assert.strictEqual(g.personName, 'Sunita Dugar'); assert.ok(g.folderNew); assert.strictEqual(g.bank, 'HDFC Bank');
});
check('filing plan: no holder on receipt -> person of the folder picked in the form', function () {
  var f = M.planFiling({ holder: '', bank: 'HDFC', fallbackPersonId: 'p2', persons: persons, folders: folders });
  assert.strictEqual(f.person.id, 'p2'); assert.strictEqual(f.folder.id, 'f3');
});
check('tree: person > bank with counts and totals, bank names normalised', function () {
  var t = M.buildTree([
    { id: 'a', personId: 'p1', personName: 'Indra Devi Dugar', bank: 'Union Bank', principal: 100, value: 110, maturity: 120 },
    { id: 'b', personId: 'p1', personName: 'Indra Devi Dugar', bank: 'UBI', principal: 200, value: 210, maturity: 230 },
    { id: 'c', personId: 'p1', personName: 'Indra Devi Dugar', bank: 'Kotak', principal: 50, value: 55, maturity: 60 },
    { id: 'd', personId: 'p2', personName: 'Rajiv Dugar', bank: 'HDFC Bank Ltd', principal: 10, value: 11, maturity: 12 },
    { id: 'e', personId: 'p2', personName: 'Rajiv Dugar', bank: '', principal: 1, value: 1, maturity: 1 }
  ]);
  assert.strictEqual(t.length, 2);
  assert.strictEqual(t[0].count, 3); assert.strictEqual(t[0].principal, 350); assert.strictEqual(t[0].value, 375); assert.strictEqual(t[0].maturity, 410);
  assert.strictEqual(t[0].banks[0].name, 'Union Bank of India'); assert.strictEqual(t[0].banks[0].count, 2); assert.strictEqual(t[0].banks[0].maturity, 350);
  assert.strictEqual(t[1].banks.map(function (b) { return b.name; }).join(','), 'HDFC Bank,Bank not set');
});
console.log(fails ? fails + ' check(s) failed' : 'all checks passed');
process.exit(fails ? 1 : 0);
