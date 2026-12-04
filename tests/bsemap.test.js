// 2.19.12: built-in BSE list: CODE.BO for BSE-only stocks, listedInfo, instant local search
require('../js/isinmap.js'); require('../js/bsemap.js');
var C = require('../js/core.js'), assert = require('assert');
assert.strictEqual(C.yahooSymbol('INE002A01018'), 'RELIANCE.NS');
assert.strictEqual(C.yahooSymbol('INE714B01016'), 'ANDHRAPET.BO');
assert.strictEqual(C.yahooSymbol('500012'), 'ANDHRAPET.BO');
assert.strictEqual(C.yahooSymbol('500325'), 'RELIANCE.BO');
assert.strictEqual(C.yahooSymbol('ANDHRAPET', 'BSE'), 'ANDHRAPET.BO');
assert.strictEqual(C.yahooSymbol('TRENT'), 'TRENT.NS');
var i = C.listedInfo('ANDHRAPET'); assert.strictEqual(i.yahoo, 'ANDHRAPET.BO'); assert.strictEqual(i.bseCode, '500012'); assert.strictEqual(i.isin, 'INE714B01016');
i = C.listedInfo('TRENT'); assert.strictEqual(i.bseCode, '500251'); assert.strictEqual(i.isin, 'INE849A01020');
assert.strictEqual(C.listedInfo('500325').nse, 'RELIANCE');
assert.strictEqual(C.listedInfo('NOSUCHCO'), null);
var r = C.localStockSearch('reliance ind', 3); assert.strictEqual(r[0].yahoo, 'RELIANCE.NS'); assert.strictEqual(r[0].bseCode, '500325');
assert.strictEqual(C.localStockSearch('TCS', 1)[0].isin, 'INE467B01029');
console.log('bsemap ok');
// 2.19.13: broker short names
assert.strictEqual(C.listedByName('LARSEN & TOUBR').yahoo, 'LT.NS');
assert.strictEqual(C.listedByName('LARSENTOUBR').bseCode, '500510');
assert.strictEqual(C.listedByName('RELIANCE INDUS').yahoo, 'RELIANCE.NS');
assert.strictEqual(C.listedByName('TATA CONSULTAN').yahoo, 'TCS.NS');
assert.strictEqual(C.listedByName('TATA'), null);
console.log('names ok');
