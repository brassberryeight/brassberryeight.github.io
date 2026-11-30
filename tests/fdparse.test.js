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
console.log(fails ? fails + ' check(s) failed' : 'all checks passed');
process.exit(fails ? 1 : 0);
