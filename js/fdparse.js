/* Dugar Portfolio - FD receipt text parser (pure functions, no DOM).
 * Works in the browser (window.FdParse) and in node (module.exports), so it can be tested: node tests/fdparse.test.js
 * 2.8.0: amounts are read from the same line / table cell as their label ("Maturity Amount | INR 471968.00"),
 * dates, years, PIN codes, phone, account and FD numbers are never taken as amounts, and an amount must be
 * >= 1,000 and not look like a year (1900-2100). When the receipt prints no principal it is worked out from the
 * maturity amount, rate, tenure / dates and compounding (quarterly by default). */
(function (root) {
  'use strict';
  var DAYMS = 86400000;
  var MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
  var DATE_RE = /(\d{1,2})[\/\-. ](\d{1,2}|jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[\/\-., ]+(\d{4}|\d{2})\b|\b(\d{4})-(\d{2})-(\d{2})\b/ig;
  function mkDate(d, m, y) {
    y = +y; if (y < 100) y += 2000;
    var mm = isNaN(+m) ? MONTHS[String(m).toLowerCase().slice(0, 4)] : (+m - 1);
    if (mm === undefined) mm = MONTHS[String(m).toLowerCase().slice(0, 3)];
    if (mm === undefined || mm < 0 || mm > 11 || +d < 1 || +d > 31 || y < 1990 || y > 2100) return null;
    return new Date(y, mm, +d);
  }
  function allDates(s) {
    var out = [], m; DATE_RE.lastIndex = 0;
    while ((m = DATE_RE.exec(s))) { var d = m[4] ? mkDate(m[6], m[5], m[4]) : mkDate(m[1], m[2], m[3]); if (d) out.push({ d: d, i: m.index, len: m[0].length }); }
    return out;
  }
  function dateAfter(s, labelRe) {
    var m = labelRe.exec(s); if (!m) return null;
    var tail = s.slice(m.index + m[0].length, m.index + m[0].length + 40);
    var ds = allDates(tail); return ds.length ? ds[0].d : null;
  }

  // ---- amounts ----
  // Blank out everything that is a number but never a rupee amount: dates, years, PIN codes, phone / mobile,
  // account / FD / customer / CIF numbers, IFSC, percentages. Same length, so positions still line up.
  function blank(m) { return m.replace(/[^\n]/g, ' '); }
  function maskNonAmounts(s) {
    var t = String(s);
    t = t.replace(DATE_RE, blank); DATE_RE.lastIndex = 0;
    t = t.replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, blank);                                           // times
    t = t.replace(/(pin\s*(code)?|pincode|postal\s*code|zip)\s*[:\-]?\s*\d{3}\s?\d{3}\b/ig, blank);  // PIN 781001
    t = t.replace(/(mobile|phone|mob|tel|contact|ph)\.?\s*(no\.?|number)?\s*[:\-]?\s*\+?[\d\s\-]{8,16}\d/ig, blank);
    t = t.replace(/(a\/c|account|acct|fdr?|deposit|receipt|certificate|customer|cif|cust|td|folio|ref(erence)?|ckyc|ucic)\s*(id|no|number|num|#)\.?\s*[:\-]?\s*[A-Z0-9][A-Z0-9\-\/]{3,24}/ig, blank);
    t = t.replace(/\b[A-Z]{4}0[A-Z0-9]{6}\b/g, blank);                                               // IFSC
    t = t.replace(/\d{1,2}(\.\d{1,3})?\s*%/g, blank);                                                  // 7.1 %
    t = t.replace(/\b\d+\s*(years?|yrs?|months?|mths?|days?)\b/ig, blank);                            // 2 Years
    return t;
  }
  var AMT_RE = /(rs\.?|inr|₹|`)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d,])/ig;
  // plausible rupee amount: >= 1,000, at most 9 digits before the decimal point (< ₹100 crore),
  // and not a bare 4-digit year 1900-2100 unless written with INR / Rs / ₹
  function plausible(numStr, cur) {
    var digits = numStr.split('.')[0].replace(/,/g, '');
    if (digits.length > 9) return NaN;
    var v = parseFloat(numStr.replace(/,/g, ''));
    if (!isFinite(v) || v < 1000) return NaN;
    if (!cur && /^\d{4}$/.test(numStr) && v >= 1900 && v <= 2100) return NaN;
    return v;
  }
  function amountsIn(t) {
    var out = [], m; AMT_RE.lastIndex = 0;
    while ((m = AMT_RE.exec(t))) { var v = plausible(m[2], m[1]); if (isFinite(v)) out.push({ v: v, cur: !!m[1], i: m.index }); }
    return out;
  }
  // amount for a label: 1) same line as the label (table row / "label : value"), 2) the next ~60 characters
  // when OCR broke the row over lines. Labels and values are matched on the masked text.
  function findAmount(s, labelRe) {
    var t = maskNonAmounts(s), lines = t.split('\n');
    var re = new RegExp(labelRe.source, labelRe.flags.replace('g', '') + 'g'), m;
    for (var li = 0; li < lines.length; li++) {
      re.lastIndex = 0;
      while ((m = re.exec(lines[li]))) {
        var a = amountsIn(lines[li].slice(m.index + m[0].length));
        if (a.length) return a[0].v;
        if (!m[0].length) re.lastIndex++;
      }
    }
    var flat = t.replace(/\n/g, ' ');
    re.lastIndex = 0;
    while ((m = re.exec(flat))) {
      var b = amountsIn(flat.slice(m.index + m[0].length, m.index + m[0].length + 60));
      if (b.length) return b[0].v;
      if (!m[0].length) re.lastIndex++;
    }
    return NaN;
  }

  var BANKS = ['State Bank of India', 'SBI', 'HDFC Bank', 'ICICI Bank', 'Axis Bank', 'Kotak Mahindra Bank', 'Punjab National Bank', 'PNB', 'Bank of Baroda', 'Canara Bank', 'Union Bank of India', 'Bank of India', 'IndusInd Bank', 'Yes Bank', 'IDFC First Bank', 'IDBI Bank', 'Federal Bank', 'Indian Bank', 'Indian Overseas Bank', 'Central Bank of India', 'UCO Bank', 'Bank of Maharashtra', 'Punjab & Sind Bank', 'AU Small Finance Bank', 'Equitas Small Finance Bank', 'Ujjivan Small Finance Bank', 'Suryoday Small Finance Bank', 'Utkarsh Small Finance Bank', 'Jana Small Finance Bank', 'RBL Bank', 'Bandhan Bank', 'DCB Bank', 'Karur Vysya Bank', 'South Indian Bank', 'City Union Bank', 'Karnataka Bank', 'Tamilnad Mercantile Bank', 'Saraswat Bank', 'Cosmos Bank', 'TJSB', 'SVC Bank', 'Kalupur Commercial Co-operative Bank', 'Ahmedabad Mercantile Co-operative Bank', 'Nutan Nagarik Sahakari Bank', 'Ahmedabad District Co-operative Bank', 'Gujarat State Co-operative Bank', 'Post Office', 'India Post', 'Bajaj Finance', 'Shriram Finance', 'Mahindra Finance', 'LIC Housing Finance', 'PNB Housing Finance', 'Sundaram Finance', 'ICICI Home Finance', 'HDFC Ltd'];
  var MAT_LABEL = /(maturity\s*(amount|value|amt)|amount\s*(on|at|payable\s*on)\s*maturity|maturity\s*proceeds)\s*(\(\s*(rs|inr|₹)\.?\s*\))?\s*[:\-|]?/i;
  var PRIN_LABEL = /(principal(\s*amount)?|deposit\s*amount|amount\s*of\s*(the\s*)?deposit|deposit\s*amt|amount\s*deposited|investment\s*amount|fd\s*amount|term\s*deposit\s*amount|(?<!maturity\s{0,3})(?<!interest\s{0,3})\bamount\s*\(?(rs|inr|₹)|(?<!maturity\s{0,3})(?<!interest\s{0,3})\bamount\b(?!\s*(on|at|payable)\s*maturity))\s*(\(\s*(rs|inr|₹)\.?\s*\))?\s*[:\-|]?/i;

  function parseFdText(raw) {
    var s = String(raw || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ');
    var flat = s.replace(/\n/g, ' ');
    var r = { raw: s };
    for (var i = 0; i < BANKS.length; i++) { var b = BANKS[i]; var re = new RegExp('\\b' + b.replace(/[.*+?^${}()|[\]\\&]/g, function (c) { return c === '&' ? '(?:&|and)' : '\\' + c; }) + '\\b', 'i'); if (re.test(flat)) { r.bank = b === 'SBI' ? 'State Bank of India' : (b === 'PNB' ? 'Punjab National Bank' : b); break; } }
    if (!r.bank) { var AL = [[/\bunion\s*bank\b|\bubin0?\d|\bvyom\b|\bdric[\s-]*dep/i, 'Union Bank of India'], [/\bsbin0?\d|\bstate\s*bank\b/i, 'State Bank of India'], [/\bbarb0?\d|\bbob\b/i, 'Bank of Baroda'], [/\bhdfc0?\d/i, 'HDFC Bank'], [/\bicic0?\d/i, 'ICICI Bank'], [/\bpunb0?\d/i, 'Punjab National Bank'], [/\bcnrb0?\d/i, 'Canara Bank'], [/\bkkbk0?\d/i, 'Kotak Mahindra Bank'], [/\butib0?\d/i, 'Axis Bank']];
      for (var ai = 0; ai < AL.length; ai++) if (AL[ai][0].test(flat)) { r.bank = AL[ai][1]; break; }
      if (!r.bank) { var gb = flat.match(/\b([A-Z][A-Za-z]{2,20}(?:\s+[A-Z][A-Za-z]{1,20}){0,2}\s+Bank(?:\s+of\s+[A-Z][a-z]+)?)\b/); if (gb && !/^(the|your|our|nominee|branch)\b/i.test(gb[1])) r.bank = gb[1]; } }
    r.maturityAmount = findAmount(s, MAT_LABEL);
    // table read column by column (labels first, values later): the only amount written with INR / Rs / ₹
    if (!(r.maturityAmount > 0) && MAT_LABEL.test(flat)) {
      var cur = amountsIn(maskNonAmounts(flat)).filter(function (a) { return a.cur; });
      var distinct = cur.map(function (a) { return a.v; }).filter(function (v, k, arr) { return arr.indexOf(v) === k; });
      if (distinct.length === 1) r.maturityAmount = distinct[0];
    }
    // principal: same rules, with the maturity / interest amounts taken out first
    var noMat = s.replace(new RegExp(MAT_LABEL.source + '[^\\n\\d]{0,25}(rs\\.?|inr|₹)?\\s*[\\d,]+(\\.\\d+)?', 'ig'), function (m) { return blank(m); })
      .replace(/interest\s*(amount|amt|earned|payable)?\s*[:\-|]?\s*(rs\.?|inr|₹)?\s*[\d,]+(\.\d+)?/ig, function (m) { return blank(m); });
    r.principal = findAmount(noMat, PRIN_LABEL);
    if (r.principal > 0 && r.maturityAmount > 0 && r.principal === r.maturityAmount) r.principal = NaN;
    var rm = flat.match(/(rate\s*of\s*interest|interest\s*rate|\broi\b|int\.?\s*rate|\brate)\s*(\(\s*%?\s*p\.?\s*a\.?\s*\))?\s*(%|p\.?a\.?)?\s*[:\-|]?\s*(\d{1,2}(?:\.\d{1,3})?)\s*%?/i);
    if (rm && +rm[4] > 0 && +rm[4] < 20) r.rate = +rm[4];
    else { var pm = flat.match(/(\d{1,2}\.\d{1,3})\s*%/); if (pm && +pm[1] < 20) r.rate = +pm[1]; }
    r.startDate = dateAfter(flat, /(date\s*of\s*(deposit|issue|opening|investment)|deposit\s*date|start\s*date|value\s*date|opening\s*date|issue\s*date|booking\s*date|effective\s*date|period\s*from|\bfrom\b)/i);
    r.maturityDate = dateAfter(flat, /(maturity\s*date|date\s*of\s*maturity|due\s*date|matur(es|ing|ity)\s*on|period\s*to|\bto\b)/i);
    var ds = allDates(flat).map(function (x) { return x.d; }).sort(function (a, b) { return a - b; });
    if (!r.startDate && ds.length >= 2) r.startDate = ds[0];
    if (!r.maturityDate && ds.length >= 2) r.maturityDate = ds[ds.length - 1];
    if (r.startDate && r.maturityDate && r.maturityDate <= r.startDate) { if (ds.length >= 2) { r.startDate = ds[0]; r.maturityDate = ds[ds.length - 1]; } }
    var tm = flat.match(/(?:period|tenure|term)\s*[:\-|]?\s*(?:(\d{1,3})\s*(?:years?|yrs?|y)\b)?\s*(?:(\d{1,3})\s*(?:months?|mths?|m)\b)?\s*(?:(\d{1,4})\s*(?:days?|d)\b)?/i);
    if (tm && (tm[1] || tm[2] || tm[3])) { r.tenureMonths = (+tm[1] || 0) * 12 + (+tm[2] || 0); r.tenureDays = +tm[3] || 0; }
    var fm = flat.match(/(fdr?|deposit|term\s*deposit|account|a\/c|receipt|certificate|td)\s*(no|number|num|#)\.?\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-\/]{4,24})/i);
    if (fm) r.fdNo = fm[3];
    if (/monthly\s*(compound|interest\s*compound)/i.test(flat)) r.compounding = 'monthly';
    else if (/half[\s-]*yearly/i.test(flat)) r.compounding = 'half-yearly';
    else if (/(simple\s*interest|interest\s*pay\s*out|payout|non[\s-]*cumulative)/i.test(flat)) r.compounding = 'simple';
    else if (/(yearly|annual)\s*compound/i.test(flat)) r.compounding = 'yearly';
    else if (/quarter/i.test(flat)) r.compounding = 'quarterly';
    var nre = /nominee(?:'?s)?[ \t]*(?:name)?[ \t]*[:\-]?[ \t]*([A-Za-z][A-Za-z .]{2,40}?)(?=\s+(?:branch|type|mobile|relation|address|email|city|pin|fd|account|a\/c|date|dob|age|share)\b|\s*[:|]|[ \t]*\n|$)/ig, nmm;
    while ((nmm = nre.exec(s))) { if (!/^(name|details|not|nil|none|na|n a)\b/i.test(nmm[1].trim())) { r.nominee = nmm[1].trim().replace(/\s{2,}/g, ' ').replace(/\b([a-z])([a-z]*)/gi, function (_, f, rest) { return f.toUpperCase() + rest.toLowerCase(); }); break; } }
    var nm = s.match(/(name\s*of\s*(the\s*)?(depositor|holder|customer|applicant|investor)s?|depositor\s*name|customer\s*name|account\s*holder|first\s*holder|name)\s*[:\-]?\s*([A-Za-z][A-Za-z .]{2,40})/i);
    if (nm) r.holder = nm[4].trim().replace(/\s{2,}/g, ' ');
    // tenure from dates; maturity date from start + tenure when only those are printed
    if (r.startDate && r.maturityDate) { var t = tenureBetween(r.startDate, r.maturityDate); r.tenureMonths = t.m; r.tenureDays = t.d; }
    else if (r.startDate && !r.maturityDate && (r.tenureMonths || r.tenureDays)) r.maturityDate = new Date(r.startDate.getFullYear(), r.startDate.getMonth() + (r.tenureMonths || 0), r.startDate.getDate() + (r.tenureDays || 0));
    var cmp = r.compounding || 'quarterly';
    // a "maturity amount" smaller than the principal is a misread: drop it
    if (r.principal > 0 && r.maturityAmount > 0 && r.maturityAmount < r.principal) delete r.maturityAmount;
    // rate from amounts when the receipt did not show it
    if (!r.rate && r.principal > 0 && r.maturityAmount > r.principal && r.startDate && r.maturityDate) r.rate = solveRate(r.principal, r.maturityAmount, (r.maturityDate - r.startDate) / (365 * DAYMS), cmp);
    // principal missing on the receipt: work it out from maturity amount + rate + tenure (bank style: full periods compounded,
    // leftover days simple). Editable in the form.
    if (!(r.principal > 0) && r.maturityAmount > 0 && r.rate > 0) {
      var f1 = 0;
      if (r.startDate && r.maturityDate) f1 = growthFactor(r.startDate, r.maturityDate, r.rate, cmp);
      else if (r.tenureMonths || r.tenureDays) f1 = amountAt(1, r.rate, (r.tenureMonths || 0) / 12 + (r.tenureDays || 0) / 365, cmp);
      if (f1 > 1) { r.principal = Math.round(r.maturityAmount / f1); r.principalDerived = true; }
    }
    if (!(r.principal > 0)) delete r.principal; if (!(r.maturityAmount > 0)) delete r.maturityAmount;
    return r;
  }
  function growthFactor(start, end, rate, cmp) {
    if (cmp === 'simple') return 1 + rate / 100 * ((end - start) / DAYMS) / 365;
    var nper = { monthly: 12, quarterly: 4, 'half-yearly': 2, yearly: 1 }[cmp] || 4, step = 12 / nper, k = 0, d0 = start;
    while (k < 1200) { var nx = new Date(start.getFullYear(), start.getMonth() + step * (k + 1), start.getDate()); if (nx > end) break; k++; d0 = nx; }
    return Math.pow(1 + rate / 100 / nper, k) * (1 + rate / 100 * ((end - d0) / DAYMS) / 365);
  }
  function tenureBetween(a, b) {
    var m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
    if (b.getDate() < a.getDate()) m--;
    var base = new Date(a.getFullYear(), a.getMonth() + m, a.getDate());
    if (base.getDate() !== a.getDate()) base = new Date(a.getFullYear(), a.getMonth() + m + 1, 0);
    return { m: Math.max(0, m), d: Math.max(0, Math.round((b - base) / DAYMS)) };
  }
  function solveRate(P, M, yrs, comp) {
    var f = function (r) { return amountAt(P, r, yrs, comp) - M; }, lo = 0.01, hi = 25;
    for (var i = 0; i < 60; i++) { var mid = (lo + hi) / 2; if (f(mid) > 0) hi = mid; else lo = mid; }
    return Math.round((lo + hi) / 2 * 100) / 100;
  }
  function amountAt(P, ratePct, yrs, comp) {
    var r = ratePct / 100, n = { monthly: 12, quarterly: 4, 'half-yearly': 2, yearly: 1 }[comp];
    if (comp === 'simple' || !n) return P * (1 + r * yrs);
    return P * Math.pow(1 + r / n, n * yrs);
  }

  var FdParse = { parseFdText: parseFdText, findAmount: findAmount, maskNonAmounts: maskNonAmounts, allDates: allDates, tenureBetween: tenureBetween, solveRate: solveRate, amountAt: amountAt, BANKS: BANKS };
  if (typeof module !== 'undefined' && module.exports) module.exports = FdParse;
  else root.FdParse = FdParse;
})(typeof window !== 'undefined' ? window : this);
