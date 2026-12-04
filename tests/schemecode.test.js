// 2.16.2: an "AMFI scheme code" column in a CSV sets the fund's exact scheme (no name search)
global.window = global;
var C = require('../js/core.js'), assert = require('assert');
var csv = 'Member,Scheme Name,Scheme Code,ISIN,Folio No,Units,Invested Amount,Current Value\n' +
  'Indradevi Dugar,Aditya Birla Sun Life Large Cap Fund - Regular - IDCW,103173,INF209K01165,1015453161,7943.8080,225120.00,301546.95\n' +
  'Priya Dugar,Axis Small Cap Fund - Regular Growth,125350,,908108745446,329.1810,21380,38619.51\n';
var rd = C.readImportBytes(new Uint8Array(Buffer.from(csv)), null), best = C.bestSheet(rd.sheets);
var vals = Object.keys(best.mapping).map(function (k) { return best.mapping[k]; });
assert.ok(vals.indexOf('schemeCode') >= 0, 'scheme code column mapped');
assert.strictEqual(vals.filter(function (v) { return v === 'name'; }).length, 1, 'name still mapped once');
assert.strictEqual(best.drafts.length, 2);
assert.strictEqual(best.drafts[0].schemeCode, '103173');
assert.strictEqual(best.drafts[0].type, 'mf');
assert.strictEqual(best.drafts[1].schemeCode, '125350');
assert.strictEqual(best.drafts[1].memberName, 'Priya Dugar');
// a non-numeric code is ignored
var rd2 = C.readImportBytes(new Uint8Array(Buffer.from('Scheme Name,Scheme Code,Units\nSome Fund Growth,abc,10\n')), null);
assert.ok(!C.bestSheet(rd2.sheets).drafts[0].schemeCode);
console.log('schemecode.test.js: all passed');
// 2.16.3: sync replaces a wrongly guessed scheme code
var diff = C.snapshotDiff([{ id: 'h1', type: 'mf', schemeCode: '103174', folio: '1015453161', name: 'Aditya Birla Sun Life Large Cap Fund - Regular - IDCW', units: 7943.808, invested: 225120 }],
  [{ type: 'mf', schemeCode: '103173', folio: '1015453161', name: 'Aditya Birla Sun Life Large Cap Fund - Regular - IDCW', qty: 7943.808, invested: 225120 }]);
assert.strictEqual(diff.updated.length, 1, 'matched by name and updated');
assert.ok(diff.updated[0].changes.some(function (c) { return c.f === 'Scheme code' && c.to === '103173'; }));
console.log('schemecode sync: passed');
