/* node tests/fdparse.test.js — FD receipt text parser checks (Union Bank of India receipt, 2.8.0 fix).
 * OCR runs on the phone (tesseract); here we feed OCR-like text of the same receipt in the layouts tesseract produces. */
'use strict';
var assert = require('assert');
var FP = require('../js/fdparse.js');

var BLOCK = [ // page-segmentation "auto" (block mode): two-column header, then the table row by row
  'Union Bank of India',
  'A Government of India Undertaking',
  'FIXED DEPOSIT DETAILS',
  'Name : INDRA DEVI DUGAR Mobile No : 919435541212',
  'Address : CO VIMAL SINGH Nominee Name : RAJIV DUGAR',
  'DUGAR MADHUKUNJ',
  'Email Id : Branch Name : GUWAHATI MAIN',
  'City : GUWAHATI Type of FD : DRIC-DEP.',
  'REINVEST.CERT.',
  'Pin : 781001 FD Account No : 300103030069292',
  'Maturity Amount | INR 471968.00',
  'Tenure | 2 Years',
  'Maturity Date | 05 Feb 2027',
  'Interest Rate | 7.1 %P.A',
  'Start Date | 05 Feb 2025'
].join('\n');

var SPARSE = [ // sparse mode (psm 11): every cell on its own line, labels column first, then values
  'Name', ': INDRA DEVI DUGAR', 'Mobile No', ': 919435541212', 'Pin', ': 781001', 'FD Account No', ': 300103030069292',
  'Maturity Amount', 'Tenure', 'Maturity Date', 'Interest Rate', 'Start Date',
  'INR 471968.00', '2 Years', '05 Feb 2027', '7.1 %P.A', '05 Feb 2025'
].join('\n');

var WRAPPED = [ // what produced the bug: "Maturity Amount" followed by the date column before the amount
  'Maturity Amount Tenure Maturity Date 05 Feb 2027 Interest Rate 7.1 %P.A',
  'Start Date 05 Feb 2025 INR 471968.00 2 Years',
  'Pin : 781001 Mobile No : 919435541212 FD Account No : 300103030069292'
].join('\n');

var COMMAS = 'Principal Amount : Rs. 4,10,000.00\nMaturity Value : ₹ 4,71,968\nRate of Interest 7.10%\nDeposit Date 05/02/2025 Maturity Date 05/02/2027';

function near(a, b, tol) { return Math.abs(a - b) <= tol; }
var fails = 0;
function check(name, fn) { try { fn(); console.log('ok   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + ': ' + e.message); } }

[['block layout', BLOCK], ['sparse / column layout', SPARSE], ['wrapped row (2.7.9 bug)', WRAPPED], ['sparse + block combined (app second pass)', SPARSE + '\n' + BLOCK]].forEach(function (c) {
  var r = FP.parseFdText(c[1]);
  check(c[0] + ': maturity amount 471968', function () { assert.strictEqual(r.maturityAmount, 471968); });
  check(c[0] + ': principal derived ≈ 4.10 L', function () { assert.ok(r.principalDerived, 'principal should be derived'); assert.ok(near(r.principal, 410000, 1500), 'got ' + r.principal); });
  check(c[0] + ': rate 7.1', function () { assert.strictEqual(r.rate, 7.1); });
  check(c[0] + ': dates and tenure', function () {
    assert.strictEqual(r.startDate.toDateString(), new Date(2025, 1, 5).toDateString());
    assert.strictEqual(r.maturityDate.toDateString(), new Date(2027, 1, 5).toDateString());
    assert.strictEqual(r.tenureMonths, 24);
  });
  if (/Union Bank/.test(c[1])) check(c[0] + ': bank', function () { assert.strictEqual(r.bank, 'Union Bank of India'); });
  console.log('     -> principal ' + r.principal + ', maturity ' + r.maturityAmount + ', rate ' + r.rate + ', fdNo ' + r.fdNo);
});
var rc = FP.parseFdText(COMMAS);
check('Indian commas + Rs/₹: principal 410000', function () { assert.strictEqual(rc.principal, 410000); assert.ok(!rc.principalDerived); });
check('Indian commas + Rs/₹: maturity 471968', function () { assert.strictEqual(rc.maturityAmount, 471968); });
check('years, PIN, phone and account numbers are never amounts', function () {
  var r = FP.parseFdText('Maturity Amount 2027\nPin 781001\nMobile No 919435541212\nFD Account No 300103030069292');
  assert.strictEqual(r.maturityAmount, undefined);
  assert.strictEqual(r.principal, undefined);
});
check('amount below ₹1,000 rejected', function () { assert.ok(isNaN(FP.findAmount('Maturity Amount : 999', /maturity amount/i))); });

// ---------------- 2.8.1: Union Bank "Term Deposit Advice" (table, light-grey italic values) ----------------
// Fixtures in tests/fixtures/ are REAL tesseract 5 output (bundled lib/ocr eng model) of the user's phone screenshot,
// after js/ocrprep.js preprocessing exactly as the app's scan passes do it (see README "FD scan" for how to regenerate).
var fs = require('fs'), path = require('path');
function fx(n) { var b = path.join(__dirname, 'fixtures', 'ubi-advice-' + n); return { text: fs.readFileSync(b + '.txt', 'utf8'), words: JSON.parse(fs.readFileSync(b + '.words.json', 'utf8')) }; }
function iso(d) { return d ? d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) : String(d); }
function expectUbi(name, r) {
  check(name + ': principal 1077107', function () { assert.strictEqual(r.principal, 1077107); assert.ok(!r.principalDerived); });
  check(name + ': rate 6.7', function () { assert.strictEqual(r.rate, 6.7); });
  check(name + ': start 2025-02-05 (not the advice date 2026-11-30)', function () { assert.strictEqual(iso(r.startDate), '2025-02-05'); });
  check(name + ': maturity 2027-08-06', function () { assert.strictEqual(iso(r.maturityDate), '2027-08-06'); });
  check(name + ': maturity amount 1170146', function () { assert.strictEqual(r.maturityAmount, 1170146); });
  check(name + ': FD no 300103030069291', function () { assert.strictEqual(r.fdNo, '300103030069291'); });
  check(name + ': bank Union Bank of India, holder', function () { assert.strictEqual(r.bank, 'Union Bank of India'); assert.strictEqual(r.holder, 'INDRA DEVI DUGAR'); });
  console.log('     -> ' + JSON.stringify({ p: r.principal, mat: r.maturityAmount, rate: r.rate, start: iso(r.startDate), mdate: iso(r.maturityDate), tenure: r.tenureMonths + 'm ' + r.tenureDays + 'd', printed: r.tenurePrinted, fdNo: r.fdNo }));
}
var P1 = fx('p1-gray2400-psm3'), P2 = fx('p2-gray3000-psm11'), P3 = fx('p3-bin2000-psm3'), P0 = fx('p0-raw-psm3');
expectUbi('UBI OCR pass 1 (gray 2400, psm 3) text only', FP.parseFdText(P1.text));
expectUbi('UBI OCR pass 1 + word boxes', FP.parseFdText(P1.text, { words: P1.words }));
var R2 = FP.parseFdText(P2.text, { words: P2.words }), R3 = FP.parseFdText(P3.text, { words: P3.words });
check('UBI pass 2 (psm 11 cells) rebuilt into a row by word positions: principal + maturity amount', function () { assert.strictEqual(R2.principal, 1077107); assert.strictEqual(R2.maturityAmount, 1170146); });
expectUbi('UBI all passes merged (pass 3 misreads 1077207 / 2005 are outvoted)', FP.mergeResults([FP.parseFdText(P1.text, { words: P1.words }), R2, R3, FP.parseFdText(P0.text, { words: P0.words })]));
expectUbi('UBI pass 1 + pass 2 merged', FP.mergeResults([R2, FP.parseFdText(P1.text, { words: P1.words })]));
var R0 = FP.parseFdText(P0.text, { words: P0.words });
check('UBI raw screenshot OCR (no preprocessing): values row unreadable, only FD no; CIF / account numbers never amounts', function () {
  assert.strictEqual(R0.fdNo, '300103030069291'); assert.strictEqual(R0.principal, undefined); assert.strictEqual(R0.maturityAmount, undefined); assert.ok(FP.countFields(R0) < 3);
});
check('UBI: printed tenure (456 days) vs dates is flagged, dates win', function () { var r = FP.parseFdText(P1.text); assert.strictEqual(r.tenurePrinted, '456 days 0 month 0 year'); assert.strictEqual(r.tenureMonths, 30); assert.ok(r.warnings && /does not match/.test(r.warnings[0])); });

// clean table text as the PDF text layer gives it (labels split over two lines)
var PDF_TABLE = [
  'Date: 2026-11-30', 'Your FD account no. 300103030069291', 'A. Customer Name/s  1)INDRA DEVI DUGAR  2) Mode of Operation:',
  'CIF Number:  Frequency of Interest', '217850089  Payment:  6.7 & 300102010014148',
  'TDR a/c No.  Tenure  Interest Rate  Principal  Value Date  Maturity  Maturity', 'Amt  Date  Value',
  '300103030069291  456 days 0 month 0 year  6.7  1077107  2025-02-05  2027-08-06  1170146', 'Union Bank of India'
].join('\n');
expectUbi('PDF text layer table, labels split over two lines', FP.parseFdText(PDF_TABLE));
check('header with only one amount column: label decides (Maturity Value)', function () {
  var r = FP.parseFdText('FDR No  Deposit Date  Due Date  ROI  Maturity Value\n123456789012  05-Feb-25  05-Feb-27  7.10  4,71,968');
  assert.strictEqual(r.maturityAmount, 471968); assert.ok(r.principalDerived); assert.strictEqual(iso(r.startDate), '2025-02-05'); assert.strictEqual(iso(r.maturityDate), '2027-02-05'); assert.strictEqual(r.rate, 7.1);
});
check('dates: YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, DD Mon YYYY, DD-Mon-YY', function () {
  ['2025-02-05', '05-02-2025', '05/02/2025', '05 Feb 2025', '05-Feb-25', '5 February 2025'].forEach(function (d) {
    var r = FP.parseFdText('Principal Amount : 100000\nStart Date : ' + d + '\nMaturity Date : 05/02/2027\nRate of interest : 7%');
    assert.strictEqual(iso(r.startDate), '2025-02-05', d);
  });
});
check('advice / print date is not the start date', function () {
  var r = FP.parseFdText('Date: 2026-11-30\nPrincipal : 50000\nMaturity Date : 2027-08-06\nTenure : 1 year 3 months 10 days\nRate 7.0 %');
  assert.notStrictEqual(iso(r.startDate), '2026-11-30');
  assert.strictEqual(r.tenureMonths, 15); assert.strictEqual(r.tenureDays, 10);
});
check('tenure forms: "2 Years", "24 months", "1 year 3 months 10 days", "456 days 0 month 0 year", "1Y 3M"', function () {
  [['2 Years', 24, 0], ['24 months', 24, 0], ['1 year 3 months 10 days', 15, 10], ['456 days 0 month 0 year', 0, 456], ['1Y 3M', 15, 0], ['456 days Omonth Oyear', 0, 456]].forEach(function (c) {
    var t = FP.parseTenure(FP.normalizeOcr(c[0])); assert.ok(t, c[0]); assert.strictEqual(t.m, c[1], c[0]); assert.strictEqual(t.d, c[2], c[0]);
  });
});
check('9+ digit plain numbers (CIF, account) are never amounts', function () {
  var r = FP.parseFdText('Principal Amount 217850089\nMaturity Amount 300102010014148');
  assert.strictEqual(r.principal, undefined); assert.strictEqual(r.maturityAmount, undefined);
});
check('table: principal + maturity both present are kept as printed', function () {
  var r = FP.parseFdText('Deposit Amt | Rate | Open Date | Maturity Date | Maturity Amt\n2,00,000 | 7.25 | 01/04/2024 | 01/04/2025 | 2,14,934');
  assert.strictEqual(r.principal, 200000); assert.strictEqual(r.maturityAmount, 214934); assert.ok(!r.principalDerived); assert.strictEqual(r.rate, 7.25);
});
console.log(fails ? fails + ' check(s) failed' : 'all checks passed');
process.exit(fails ? 1 : 0);
