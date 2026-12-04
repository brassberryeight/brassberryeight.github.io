/* node tests/importformats.test.js — holdings files are read by content (xlsx, CSV named .xls, whole-line-quoted TXT,
   UTF-8 with / without BOM, UTF-16 LE / BE, Windows-1252), headers are fuzzy-mapped and every holding row imports. */
'use strict';
var assert = require('assert');
var C = require('../js/core.js');
var XLSX = require('../lib/xlsx.full.min.js');

// ---- fixtures: the same columns as the ICICI Direct "Eqportfolio" export (header spaces kept as in the real file) ----
var HEAD = 'Symbol ,Qty,Avg.Price ,LTP,% change over prev close,Invested Value,Market Value,Realized Profit / Loss,Unrealized Profit / Loss,Unrealized Profit / Loss %';
var ROWS = [
  'AADHARHFC,47,315,426.15,-0.92,14805,20029.05,0,5224.049999999999,35.29',
  'ABGSHI,600,39.59,1.2,7.14,23754.000000000004,720,0,-23034,-96.97',
  'NIFTYAXIS,405,97.96,284.38,-1.39,39673.799999999996,115173.9,0,75500.1,190.30',
  'DELHAN,500,10,0,0.00,5000,0,0,-5000,-100.00',
  'NETWEB,2,"1,850.50",₹1900,0.10,"3,701",3800,0,99,2.67',
  'WOCKPHARMA,6,2154.08,2385,-2.46,12924.48,14310,-62.82,1385.5200000000004,10.72'
];
var CSV = HEAD + '\n' + ROWS.join('\n') + '\n';
function buf(s, enc) { return new Uint8Array(Buffer.from(s, enc)); }
function bomUtf8(s) { return new Uint8Array(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(s, 'utf8')])); }
function utf16(s, be, bom) {
  var le = Buffer.from((bom ? '\ufeff' : '') + s, 'utf16le');
  if (be) for (var i = 0; i + 1 < le.length; i += 2) { var t = le[i]; le[i] = le[i + 1]; le[i + 1] = t; }
  return new Uint8Array(le);
}
function lineQuoted(s) { return s.split('\n').filter(Boolean).map(function (l) { return '"' + l.replace(/"/g, '""') + '"'; }).join('\r\n'); }

function load(bytes) {
  var rd = C.readImportBytes(bytes, XLSX);
  assert.strictEqual(rd.kind, 'sheet', 'read as a table: ' + rd.format);
  var best = C.bestSheet(rd.sheets);
  return { rd: rd, t: best };
}
function checkCsv(label, bytes, enc) {
  var r = load(bytes), t = r.t, m = t.mapping;
  if (enc) assert.strictEqual(r.rd.encoding, enc, label + ' encoding');
  assert.strictEqual(t.headerIdx, 0, label + ' header row');
  assert.deepStrictEqual([m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9]],
    ['symbol', 'qty', 'avg', 'ltp', '', 'invested', 'value', 'realizedPnl', 'statementUnrealisedPnl', ''], label + ' mapping');
  assert.strictEqual(t.drafts.length, ROWS.length, label + ' rows');
  var d = t.drafts[0];
  assert.deepStrictEqual([d.symbol, d.qty, d.avgPrice, d.ltp, d.invested, d.value, d.realizedPnl, d.type, d.verified], ['AADHARHFC', 47, 315, 426.15, 14805, 20029.05, 0, 'stock', true], label + ' first row');
  assert.ok(Math.abs(d.statementUnrealisedPnl - 5224.05) < 1e-6, label + ' unrealised');
  var dh = t.drafts.filter(function (x) { return x.symbol === 'DELHAN'; })[0];
  assert.ok(dh && dh.qty === 500 && dh.ltp === 0 && dh.verified, label + ' zero-LTP row kept and verified');
  var nw = t.drafts.filter(function (x) { return x.symbol === 'NETWEB'; })[0];
  assert.ok(nw && nw.avgPrice === 1850.5 && nw.ltp === 1900 && nw.invested === 3701, label + ' NETWEB (starts with "NET") with ₹ / comma numbers');
  return t;
}

// ---- synthetic encodings / wrappers ----
checkCsv('utf-8', buf(CSV, 'utf8'), 'utf-8');
checkCsv('utf-8 BOM', bomUtf8(CSV), 'utf-8');
checkCsv('utf-16le BOM', utf16(CSV, false, true), 'utf-16le');
checkCsv('utf-16be BOM', utf16(CSV, true, true), 'utf-16be');
checkCsv('utf-16le no BOM', utf16(CSV, false, false), 'utf-16le');
checkCsv('utf-16be no BOM', utf16(CSV, true, false), 'utf-16be');
checkCsv('whole-line quoted CRLF', buf(lineQuoted(CSV), 'utf8'), 'utf-8');
checkCsv('tab separated', buf(CSV.replace(/"1,850.50"/, '1850.50').replace(/"3,701"/, '3701').replace(/,/g, '\t'), 'utf8'), 'utf-8');
// Windows-1252: "₹" is not in cp1252, so the byte check uses a name with é instead
var cp = Buffer.from('Symbol,Qty,Avg Price,Name\nNESTLEIND,3,2200,Nestl\u00e9 India\n', 'latin1');
var w = C.readImportBytes(new Uint8Array(cp), XLSX);
assert.strictEqual(w.encoding, 'windows-1252');
assert.strictEqual(C.bestSheet(w.sheets).drafts[0].name, 'Nestl\u00e9 India');
assert.strictEqual(C.decodeText(new Uint8Array([0x80, 0x41])).text, '\u20acA');

// ---- header matching ----
assert.strictEqual(C.mapHeader('Avg.Price '), 'avg');
assert.strictEqual(C.mapHeader('Average Cost'), 'avg');
assert.strictEqual(C.mapHeader('Scrip'), 'symbol');
assert.strictEqual(C.mapHeader('CMP'), 'ltp');
assert.strictEqual(C.mapHeader('P&L'), 'statementUnrealisedPnl');
assert.strictEqual(C.mapHeader('Day\'s P&L'), null);
assert.strictEqual(C.mapHeader('% change over prev close'), null);
assert.strictEqual(C.mapHeader('Unrealized Profit / Loss %'), null);
assert.strictEqual(C.mapHeader('Realized Profit / Loss'), 'realizedPnl');
assert.strictEqual(C.mapHeader('S.No.'), null);
// total rows are skipped, a symbol that merely starts with "NET" / "TOTAL" is not
var tot = C.tableAuto([['Symbol', 'Qty', 'Avg Price'], ['NETWEB', 1, 10], ['Total', 1, 10], ['Net', 2, 3]]);
assert.deepStrictEqual(tot.drafts.map(function (d) { return d.symbol; }), ['NETWEB']);
// quoted fields inside a normal CSV are not unwrapped
assert.deepStrictEqual(C.parseCSV('Name,Qty\n"A, B",1\n'), [['Name', 'Qty'], ['A, B', '1']]);

// ---- format sniffing ----
assert.strictEqual(C.sniffFormat(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])), 'zip');
assert.strictEqual(C.sniffFormat(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])), 'xls');
assert.strictEqual(C.sniffFormat(buf('%PDF-1.7\n', 'utf8')), 'pdf');
assert.strictEqual(C.sniffFormat(buf(CSV, 'utf8')), 'text');
assert.strictEqual(C.detectSource('8510438766_Eqportfolio (1).xls', ''), 'ICICI Direct');

// ---- real binary .xls (BIFF8) written by SheetJS ----
var ws = XLSX.utils.aoa_to_sheet([['Client', 'X'], [], ['Scrip Name', 'Quantity', 'Average Cost', 'CMP'], ['INFY', 10, 1500, 1600], ['Grand Total', 10, '', '']]);
var wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Holdings');
var xlsBytes = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'biff8' }));
assert.strictEqual(C.sniffFormat(xlsBytes), 'xls');
var xr = load(xlsBytes);
assert.strictEqual(xr.t.headerIdx, 2);
assert.deepStrictEqual(xr.t.drafts.map(function (d) { return [d.symbol, d.qty, d.avgPrice, d.ltp]; }), [['INFY', 10, 1500, 1600]]);

// ---- the user's three sample files, when present ----
var fs = require('fs'), path = require('path');
var dir = process.env.IMPORT_SAMPLES || path.join(__dirname, '..', '..', '..', 'files', 'uploads');
function sample(re) { try { var f = fs.readdirSync(dir).filter(function (n) { return re.test(n); })[0]; return f ? new Uint8Array(fs.readFileSync(path.join(dir, f))) : null; } catch (e) { return null; } }
var nSamples = 0;
var xlsx = sample(/^Stocks_Holdings_Statement.*\.xlsx$/);
if (xlsx) {
  nSamples++;
  var a = load(xlsx);
  assert.strictEqual(a.rd.format, 'Excel (xlsx)');
  assert.strictEqual(a.t.headerIdx, 10);
  assert.strictEqual(a.t.drafts.length, 9);
  var d0 = a.t.drafts[0];
  assert.deepStrictEqual([d0.name, d0.isin, d0.qty, d0.avgPrice, d0.invested, d0.ltp, d0.value, d0.statementUnrealisedPnl], ['ADANI PORT & SEZ', 'INE742F01042', 10, 1806.7, 18067, 1903.3, 19033, 966]);
  assert.strictEqual(C.sheetMeta(a.t.sheet.rows, a.t.headerIdx).holder, 'Rhythm Dugar');
}
[[/Eqportfolio.*\.xls$/, 'utf-8'], [/^stock idd.*\.txt$/, 'utf-8']].forEach(function (s) {
  var b = sample(s[0]); if (!b) return;
  nSamples++;
  var r = load(b);
  assert.strictEqual(r.rd.encoding, s[1]);
  assert.strictEqual(r.t.drafts.length, 58, s[0] + ' rows');
  var f0 = r.t.drafts[0];
  assert.deepStrictEqual([f0.symbol, f0.qty, f0.avgPrice, f0.ltp, f0.invested, f0.value], ['AADHARHFC', 47, 315, 426.15, 14805, 20029.05]);
  var last = r.t.drafts[57];
  assert.deepStrictEqual([last.symbol, last.qty, last.realizedPnl], ['WOCKPHARMA', 6, -62.82]);
  ['DELHAN', 'SURPOW'].forEach(function (z) { var d = r.t.drafts.filter(function (x) { return x.symbol === z; })[0]; assert.ok(d && d.ltp === 0 && d.verified, z + ' kept'); });
  assert.ok(r.t.drafts.every(function (d) { return d.verified; }), 'every row agrees with its own numbers');
  // the same file re-encoded as UTF-16 LE / BE
  var txt = C.decodeText(b).text;
  [[false, 'utf-16le'], [true, 'utf-16be']].forEach(function (e) {
    var u = load(utf16(txt, e[0], true));
    assert.strictEqual(u.rd.encoding, e[1]);
    assert.strictEqual(u.t.drafts.length, 58);
    assert.strictEqual(u.t.drafts[0].symbol, 'AADHARHFC');
  });
});
console.log('sample files checked: ' + nSamples + '/3');
console.log('all checks passed');
