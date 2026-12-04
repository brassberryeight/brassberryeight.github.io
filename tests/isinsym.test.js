/* node tests/isinsym.test.js — 2.19.9: ISIN-only stock symbols are priced through the ticker found for the ISIN */
'use strict';
var assert = require('assert');
var C = require('../js/core.js');
var fails = 0;
function check(name, fn) { try { fn(); console.log('ok   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + ': ' + e.message); } }
check('no map: ISIN gives ISIN.NS (no price)', function () { C.setIsinMap({}); assert.strictEqual(C.yahooSymbol('INE000A01011', 'NSE'), 'INE000A01011.NS'); });
check('mapped ISIN gives its ticker', function () { C.setIsinMap({ INE000A01011: 'ABCD.NS' }); assert.strictEqual(C.yahooSymbol('ine000a01011', 'NSE'), 'ABCD.NS'); });
check('mapped BSE ticker kept', function () { C.setIsinMap({ INE000B01012: 'WXYZ.BO' }); assert.strictEqual(C.yahooSymbol('INE000B01012', 'NSE'), 'WXYZ.BO'); });
check('bad map value ignored', function () { C.setIsinMap({ INE000A01011: 'junk' }); assert.strictEqual(C.yahooSymbol('INE000A01011'), 'INE000A01011.NS'); });
check('normal symbols unchanged', function () { C.setIsinMap({ INE000A01011: 'ABCD.NS' }); assert.strictEqual(C.yahooSymbol('TCS'), 'TCS.NS'); assert.strictEqual(C.yahooSymbol('500325'), '500325.BO'); });
C.setIsinMap({});
if (fails) { console.log(fails + ' failed'); process.exit(1); } else console.log('all ok');
// 2.19.10: built-in NSE list
global.ISIN_NSE = { INE000C01013: 'TESTCO' };
(function () { var C2 = C, ok = C2.yahooSymbol('INE000C01013') === 'TESTCO.NS'; console.log((ok ? 'ok   ' : 'FAIL ') + 'built-in NSE list maps ISIN'); if (!ok) process.exit(1); })();
delete global.ISIN_NSE;
