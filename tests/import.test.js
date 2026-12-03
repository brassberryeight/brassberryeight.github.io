/* node tests/import.test.js — ICICI Direct Eqportfolio export (2.8.2) */
'use strict';
var assert = require('assert'), fs = require('fs'), path = require('path');
var C = require('../js/core.js'), XLSX = require('../lib/xlsx.full.min.js');
var fails = 0;
function check(name, fn) { try { fn(); console.log('ok   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + ': ' + e.message); } }
var FN = '8504314999_Eqportfolio.xls';
var buf = fs.readFileSync(path.join(__dirname, 'fixtures/icici-eqportfolio-sample.xls'));
var wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
var rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
var t = C.tableAuto(rows);
var head = rows.slice(0, t.headerIdx + 1).map(function (r) { return r.join(' '); }).join('\n');
var all = rows.slice(0, 25).map(function (r) { return r.join(' '); }).join('\n');
check('all 3 holdings parsed', function () { assert.strictEqual(t.drafts.length, 3); });
check('Avg.Price column mapped', function () { assert.strictEqual(t.mapping[2], 'avg'); var a = t.drafts[0]; assert.strictEqual(a.symbol, 'AADHARHFC'); assert.strictEqual(a.qty, 47); assert.strictEqual(a.avgPrice, 315); });
check('source is ICICI Direct from file name', function () { assert.strictEqual(C.detectSource(FN, all), 'ICICI Direct'); });
check('source is ICICI Direct from headers even when renamed (GROWW symbol ignored)', function () { assert.strictEqual(C.detectSource('holdings.xls', head), 'ICICI Direct'); });
check('trading ID from file name', function () { assert.strictEqual(C.fileMeta(FN).clientId, '8504314999'); });
check('known account -> Vimal Singh Dugar HUF', function () { assert.strictEqual(C.knownAccount('8504314999').holder, 'VIMAL SINGH DUGAR HUF'); assert.strictEqual(C.knownAccount('1234567890'), null); });
check('other brokers still detected', function () { assert.strictEqual(C.detectSource('Groww_holdings.xlsx', ''), 'Groww'); assert.strictEqual(C.detectSource('angelone holdings.csv', ''), 'Angel One'); });
console.log(fails ? fails + ' failing' : 'all checks passed'); process.exit(fails ? 1 : 0);
