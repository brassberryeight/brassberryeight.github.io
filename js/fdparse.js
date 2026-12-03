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
  var DATE_RE = /(\d{1,2})[\/\-. ](\d{1,2}|jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[\/\-., ]+(\d{4}|\d{2})\b|\b(\d{4})[\-\/.](\d{1,2})[\-\/.](\d{1,2})\b/ig;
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
  // 2.8.1: a plain run of 9+ digits (CIF 217850089, account numbers) is an identifier, not an amount; 9 digits are
  // accepted only with INR / Rs / ₹ or Indian commas (10,77,10,700).
  function plausible(numStr, cur) {
    var digits = numStr.split('.')[0].replace(/,/g, '');
    if (digits.length > 9) return NaN;
    if (digits.length === 9 && !cur && numStr.indexOf(',') < 0) return NaN;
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


  // ---- 2.8.1: OCR clean-up, tenure, and tables ----
  // common tesseract slips on receipts: "Omonth" / "O year" (letter O for zero), "2027.08.06", "6,7 %"
  function normalizeOcr(raw) {
    return String(raw || '').replace(/\r/g, '')
      .replace(/\b[Oo](?=\s*(?:months?|years?|yrs?|days?)\b)/g, '0')
      .replace(/(\d\s*(?:months?|years?|yrs?|days?))(?=\d)/gi, '$1 ')
      .replace(/[ \t]+/g, ' ');
  }
  var TEN_UNIT = '(?:years?|yrs?|y|months?|mths?|mos?|m|days?|d)';
  var TEN_RE = new RegExp('(?:\\d{1,4}\\s*' + TEN_UNIT + '\\b[\\s,&]*(?:and\\s+)?)+', 'i');
  // "456 days 0 month 0 year", "2 Years", "24 months", "1 year 3 months 10 days", "1Y 3M" -> { m, d }
  function parseTenure(str) {
    var m = TEN_RE.exec(String(str || '')); if (!m) return null;
    var re = new RegExp('(\\d{1,4})\\s*(' + TEN_UNIT + ')\\b', 'ig'), x, mo = 0, d = 0, any = false;
    while ((x = re.exec(m[0]))) {
      var n = +x[1], u = x[2].toLowerCase(); any = true;
      if (/^y/.test(u)) mo += n * 12; else if (/^m/.test(u)) mo += n; else d += n;
    }
    if (!any || (!mo && !d)) return null;
    return { m: mo, d: d, text: m[0].trim() };
  }
  // field labels used in table headers
  var FIELD_LABELS = [
    ['matAmt', /maturity\s*(value|amount|amt|proceeds)|amount\s*(on|at|payable\s*on)\s*maturity|maturity\s*val/i],
    ['matDate', /maturity\s*date|date\s*of\s*maturity|due\s*date|matures?\s*on/i],
    ['start', /value\s*date|start\s*date|open(ing)?\s*date|date\s*of\s*(deposit|issue|opening|investment)|deposit\s*date|issue\s*date|effective\s*date|from\s*date|booking\s*date/i],
    ['principal', /principal|deposit\s*(amt|amount)|amount\s*of\s*(the\s*)?deposit|fd\s*amount|investment\s*amount|amount\s*deposited/i],
    ['rate', /interest\s*rate|rate\s*of\s*interest|\broi\b|int\.?\s*rate|rate\s*\(?%/i],
    ['tenure', /tenure|period|\bterm\b(?!\s*deposit)/i],
    ['fdNo', /\b(tdr|fdr|stdr|mmdr|td|fd|receipt|certificate|deposit)\s*(a\/?c\.?\s*)?(no|number|num|#)\b|\ba\/?c\.?\s*no\b|account\s*(no|number)/i]
  ];
  function labelsIn(t) {
    var out = [];
    FIELD_LABELS.forEach(function (fl) { var re = new RegExp(fl[1].source, 'ig'), m; while ((m = re.exec(t))) { out.push({ f: fl[0], i: m.index }); if (!m[0].length) re.lastIndex++; } });
    // "Maturity Date" also contains "date"; "Maturity Value" must not be read as "Value Date"
    return out.sort(function (a, b) { return a.i - b.i; });
  }
  // typed tokens of one table row, left to right
  var TOK_RE = new RegExp('(' + TEN_RE.source + ')|(' + DATE_RE.source + ')|((?:(?:rs\\.?|inr|₹)\\s*)?\\d[\\d,]*(?:\\.\\d{1,3})?\\s*%?)', 'ig');
  function rowTokens(line) {
    var out = [], m; TOK_RE.lastIndex = 0;
    while ((m = TOK_RE.exec(line))) {
      if (!m[0].trim()) { TOK_RE.lastIndex++; continue; }
      var raw = m[0].trim(), tok = { raw: raw, i: m.index };
      if (m[1]) { var tn = parseTenure(raw); if (!tn) continue; tok.type = 'tenure'; tok.v = tn; }
      else if (m[2]) { var ds = allDates(raw); if (!ds.length) continue; tok.type = 'date'; tok.v = ds[0].d; }
      else {
        var cur = /^(rs|inr|₹)/i.test(raw), num = raw.replace(/^(rs\.?|inr|₹)\s*/i, '').replace(/\s*%$/, ''), digits = num.replace(/[,.]/g, '');
        if (/^\d{1,2}(\.\d{1,3})?$/.test(num) && (/%$/.test(raw) || /\./.test(num)) && +num > 0 && +num < 20) { tok.type = 'rate'; tok.v = +num; }
        else if (!cur && num.indexOf(',') < 0 && num.indexOf('.') < 0 && digits.length >= 9 && digits.length <= 20) { tok.type = 'id'; tok.v = num; }
        else { var v = plausible(num, cur); if (isFinite(v)) { tok.type = 'amount'; tok.v = v; } else if (/^\d{2,3}$/.test(num)) { tok.type = 'int'; tok.v = +num; } else continue; }
      }
      out.push(tok);
    }
    return out;
  }
  // a row of table values: >= 3 typed values of >= 2 kinds, and (almost) no words left besides units / currency
  function isValueRow(line, toks) {
    toks = toks || rowTokens(line);
    var typed = toks.filter(function (t) { return t.type !== 'int'; });
    if (typed.length < 3) return false;
    var kinds = {}; typed.forEach(function (t) { kinds[t.type] = 1; });
    if (Object.keys(kinds).length < 2 || !(kinds.date || kinds.amount)) return false;
    var rest = line; toks.slice().reverse().forEach(function (t) { rest = rest.slice(0, t.i) + ' ' + rest.slice(t.i + t.raw.length); });
    rest = rest.replace(/\b(rs|inr|p\.?a|days?|months?|years?)\b/ig, ' ').replace(/[^A-Za-z]/g, '');
    return rest.length <= 4;
  }
  /* Map one row of values to fields. labels: [{f, i}] from the header (order of appearance) or, with word
   * positions, cellLabels[k] = field of the column above token k. Type decides first (dates, amounts, rate, tenure,
   * id); the header breaks ties (one amount / one date) and orders columns of the same type. */
  function mapRow(toks, labels, cellLabels) {
    var out = {}, has = {}; (labels || []).forEach(function (l) { has[l.f] = (has[l.f] || 0) + 1; });
    var colOf = function (k) { return cellLabels && cellLabels[k]; };
    var dates = [], amts = [];
    toks.forEach(function (t, k) {
      var c = colOf(k);
      if (t.type === 'date') { if (c === 'start' || c === 'matDate') out[c === 'start' ? 'startDate' : 'maturityDate'] = t.v; else dates.push(t.v); }
      else if (t.type === 'amount') { if (c === 'principal' || c === 'matAmt') out[c === 'principal' ? 'principal' : 'maturityAmount'] = t.v; else amts.push(t.v); }
      else if (t.type === 'rate' && !out.rate) out.rate = t.v;
      else if (t.type === 'tenure' && !out.tenure) out.tenure = t.v;
      else if (t.type === 'id' && !out.fdNo) out.fdNo = t.v;
      else if (t.type === 'int' && (c === 'rate' || (has.rate && !out.rate && toks.length >= 5)) && t.v >= 20 && t.v < 200 && !toks.some(function (o) { return o.type === 'rate'; })) { out.rate = t.v >= 100 ? t.v / 100 : t.v / 10; out.rateGuessed = true; } // "67" = 6.7 (point lost)
      else if (t.type === 'int' && out.rateInt === undefined && t.v >= 20 && t.v < 200) out.rateInt = t.v; // checked against the amounts later
    });
    dates.sort(function (a, b) { return a - b; });
    if (dates.length >= 2) { if (!out.startDate) out.startDate = dates[0]; if (!out.maturityDate) out.maturityDate = dates[dates.length - 1]; }
    else if (dates.length === 1) {
      if (out.startDate && !out.maturityDate && dates[0] > out.startDate) out.maturityDate = dates[0];
      else if (out.maturityDate && !out.startDate && dates[0] < out.maturityDate) out.startDate = dates[0];
      else if (has.matDate && !has.start) out.maturityDate = dates[0]; else if (has.start && !has.matDate) out.startDate = dates[0];
    }
    if (amts.length >= 2) {
      var a = amts.slice().sort(function (x, y) { return x - y; }), mx = a[a.length - 1], pr = a[0];
      if (a.length >= 3 && Math.abs(a[a.length - 2] + a[0] - mx) <= mx * 0.01) pr = a[a.length - 2]; // principal + interest = maturity
      if (!out.principal) out.principal = pr; if (!out.maturityAmount && mx > pr) out.maturityAmount = mx;
    } else if (amts.length === 1) {
      var v1 = amts[0];
      if (out.principal && !out.maturityAmount && v1 > out.principal) out.maturityAmount = v1;
      else if (out.maturityAmount && !out.principal && v1 < out.maturityAmount) out.principal = v1;
      else if (has.matAmt && !has.principal) out.maturityAmount = v1; else if (has.principal && !has.matAmt) out.principal = v1;
    }
    return out;
  }
  function fmtIso(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  // one mapped row -> canonical "Label : value" lines that the label-on-the-same-line rules below read
  function canonLines(o) {
    var L = [];
    if (o.principal) L.push('Principal Amount : ' + o.principal);
    if (o.maturityAmount) L.push('Maturity Amount : ' + o.maturityAmount);
    if (o.rate) L.push('Interest Rate : ' + o.rate + ' %');
    if (o.startDate) L.push('Start Date : ' + fmtIso(o.startDate));
    if (o.maturityDate) L.push('Maturity Date : ' + fmtIso(o.maturityDate));
    if (o.tenure) L.push('Tenure : ' + o.tenure.text);
    return L;
  }
  // tables in plain OCR / PDF text: a header line (or two, when labels wrap: "Principal" / "Amt") with field labels,
  // then a row of values. Header OCR is often garbled, so the row also counts on its own when its values are typed.
  function tablesFromText(s) {
    var lines = String(s).split('\n'), res = [];
    for (var i = 0; i < lines.length; i++) {
      var toks = rowTokens(lines[i]); if (!isValueRow(lines[i], toks)) continue;
      var hdr = '', k = i - 1, n = 0;
      while (k >= 0 && n < 3) { if (lines[k].trim()) { if (isValueRow(lines[k])) break; hdr = lines[k] + '\n' + hdr; n++; } k--; }
      var o = mapRow(toks, labelsIn(hdr));
      o.line = lines[i].trim(); res.push(o);
    }
    return res;
  }
  /* Word boxes from tesseract (data.words, or blocks > paragraphs > lines > words): [{text, x0, y0, x1, y1}].
   * Rebuilds rows by position (psm 11 returns each cell on its own line) and maps value cells to the header words
   * standing above them, so "Principal" / "Amt" split over two lines still names its column. */
  function wordsToRows(words) {
    var ws = (words || []).filter(function (w) { return w && w.text && String(w.text).trim() && isFinite(w.x0) && isFinite(w.y1); })
      .map(function (w) { return { t: String(w.text).trim(), x0: w.x0, x1: w.x1, y0: w.y0, y1: w.y1, cy: (w.y0 + w.y1) / 2, h: Math.max(1, w.y1 - w.y0) }; })
      .sort(function (a, b) { return a.cy - b.cy; });
    var rows = [];
    ws.forEach(function (w) {
      var r = rows.length && rows[rows.length - 1];
      if (r && Math.abs(w.cy - r.cy) <= Math.max(r.h, w.h) * 0.55) { r.ws.push(w); r.cy = (r.cy * (r.ws.length - 1) + w.cy) / r.ws.length; r.h = Math.max(r.h, w.h); }
      else rows.push({ ws: [w], cy: w.cy, h: w.h });
    });
    rows.forEach(function (r) {
      r.ws.sort(function (a, b) { return a.x0 - b.x0; });
      var cells = [], gap = r.h * 1.2;
      r.ws.forEach(function (w) { if (/^[|\[\]_—-]+$/.test(w.t)) return; var c = cells[cells.length - 1]; if (c && w.x0 - c.x1 <= gap) { c.t += ' ' + w.t; c.x1 = w.x1; } else cells.push({ t: w.t, x0: w.x0, x1: w.x1 }); });
      r.cells = cells; r.text = cells.map(function (c) { return c.t; }).join(' | ');
    });
    return rows;
  }
  function tablesFromWords(words) {
    var rows = wordsToRows(words), res = [];
    rows.forEach(function (r, i) {
      var toks = rowTokens(r.text); if (!isValueRow(r.text, toks)) return;
      var hdrRows = [];
      for (var k = i - 1; k >= 0 && hdrRows.length < 3; k--) { if (r.cy - rows[k].cy > r.h * 6) break; if (isValueRow(rows[k].text)) break; hdrRows.unshift(rows[k]); }
      // column of each token = the cell it sits in; column bounds = midpoints between neighbouring cells
      var cells = r.cells, bounds = cells.map(function (c, j) { return [j ? (cells[j - 1].x1 + c.x0) / 2 : -1e9, j < cells.length - 1 ? (c.x1 + cells[j + 1].x0) / 2 : 1e9]; });
      var cellLabel = cells.map(function (c, j) {
        var t = hdrRows.map(function (hr) { return hr.ws.filter(function (w) { var cx = (w.x0 + w.x1) / 2; return cx >= bounds[j][0] && cx < bounds[j][1]; }).map(function (w) { return w.t; }).join(' '); }).join(' ');
        var l = labelsIn(t); return l.length ? l[0].f : '';
      });
      var pos = 0, starts = cells.map(function (c) { var at = r.text.indexOf(c.t, pos); pos = at + c.t.length; return at; });
      var tokCol = toks.map(function (t) { var j = 0; for (var q = 0; q < starts.length; q++) if (starts[q] <= t.i) j = q; return cellLabel[j]; });
      var o = mapRow(toks, labelsIn(hdrRows.map(function (h) { return h.text; }).join('\n')), tokCol);
      o.line = r.text; res.push(o);
    });
    return { rows: rows, tables: res };
  }
  // tesseract.js result -> flat word list (v4/v5 data.words, or v5/v6 blocks)
  function wordsOf(data) {
    if (!data) return [];
    var src = data.words;
    if (!src || !src.length) { src = []; (data.blocks || []).forEach(function (b) { (b.paragraphs || []).forEach(function (p) { (p.lines || []).forEach(function (l) { (l.words || []).forEach(function (w) { src.push(w); }); }); }); }); }
    return src.map(function (w) { var b = w.bbox || w; return { text: w.text, x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, conf: w.confidence }; });
  }
  // advice / print date ("Date: 2026-11-30") is never the deposit date
  var DOC_DATE_RE = /(^|\n)[ \t]*(date|dated|print(ed)?\s*(on|date)|generated\s*on|advice\s*date|report\s*date|as\s*on)\s*[:\-]?\s*$/i;
  // fields a scan pass found (to pick the best OCR pass)
  var CORE = ['principal', 'maturityAmount', 'rate', 'startDate', 'maturityDate', 'tenureMonths', 'fdNo'];
  function countFields(r) { return r ? CORE.filter(function (k) { return k === 'principal' ? (r.principal > 0 && !r.principalDerived) : (k === 'tenureMonths' ? r.tenureMonths !== undefined : !!r[k]); }).length : 0; }
  // several OCR passes -> one result: start from the pass with the most fields, fill the gaps from the others
  // (a value two passes agree on beats a single pass)
  function mergeResults(list) {
    list = (list || []).filter(Boolean); if (!list.length) return {};
    var best = list.slice().sort(function (a, b) { return countFields(b) - countFields(a); })[0], out = {};
    Object.keys(best).forEach(function (k) { out[k] = best[k]; });
    var keys = ['bank', 'principal', 'maturityAmount', 'rate', 'startDate', 'maturityDate', 'tenureMonths', 'tenureDays', 'fdNo', 'holder', 'nominee', 'compounding', 'tenurePrinted'];
    keys.forEach(function (k) {
      var vals = list.map(function (r) { return k === 'principal' && r.principalDerived ? undefined : r[k]; }).filter(function (v) { return v !== undefined && v !== null && v !== '' && !(typeof v === 'number' && isNaN(v)); });
      if (!vals.length) return;
      var key = function (v) { return v instanceof Date ? +v : String(v); }, cnt = {};
      vals.forEach(function (v) { cnt[key(v)] = (cnt[key(v)] || 0) + 1; });
      var top = vals.slice().sort(function (a, b) { return cnt[key(b)] - cnt[key(a)]; })[0];
      var cur = out[k], curOk = cur !== undefined && cur !== null && cur !== '' && !(typeof cur === 'number' && isNaN(cur)) && !(k === 'principal' && out.principalDerived);
      if (!curOk || (cnt[key(top)] >= 2 && cnt[key(cur)] < cnt[key(top)])) { out[k] = top; if (k === 'principal') delete out.principalDerived; }
    });
    out.passes = list.length;
    return out;
  }

  /* parseFdText(text, opts) - opts.words: tesseract word boxes (see wordsOf) for position-based table reading.
   * Tables (header row of labels, values in the row below) are turned into canonical "Label : value" lines first,
   * then the label-on-the-same-line rules read everything. */
  function parseFdText(raw, opts) {
    opts = opts || {};
    var s0 = normalizeOcr(raw);
    var tabs = tablesFromText(s0);
    if (opts.words && opts.words.length) { var tw = tablesFromWords(opts.words); tabs = tw.tables.concat(tabs); }
    var tab = {};
    tabs.forEach(function (o) { Object.keys(o).forEach(function (k) { if (tab[k] === undefined) tab[k] = o[k]; }); });
    var pre = canonLines(tab);
    var s = (pre.length ? pre.join('\n') + '\n' : '') + s0;
    var flat = s.replace(/\n/g, ' ');
    var r = { raw: s0 };
    if (tabs.length) r.table = tabs.map(function (o) { return o.line; });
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
    // unlabelled dates: leave out the advice / print date ("Date: 2026-11-30")
    var ds = allDates(s).filter(function (x) { return !DOC_DATE_RE.test(s.slice(Math.max(0, x.i - 40), x.i)); }).map(function (x) { return x.d; }).sort(function (a, b) { return a - b; });
    if (!r.startDate && ds.length >= 2) r.startDate = ds[0];
    if (!r.maturityDate && ds.length >= 2) r.maturityDate = ds[ds.length - 1];
    if (r.startDate && r.maturityDate && r.maturityDate <= r.startDate) { if (ds.length >= 2) { r.startDate = ds[0]; r.maturityDate = ds[ds.length - 1]; } }
    var tre = /(period|tenure|\bterm\b(?!\s*deposit)|duration)\s*(\(\s*\w+\s*\))?\s*[:\-|]?\s*/ig, tmm, tp = tab.tenure || null;
    while (!tp && (tmm = tre.exec(flat))) { var tt = flat.slice(tmm.index + tmm[0].length, tmm.index + tmm[0].length + 40); var pt = /^\d/.test(tt) ? parseTenure(tt) : null; if (pt && pt.text && tt.indexOf(pt.text) === 0) tp = pt; }
    if (tp) { r.tenureMonths = tp.m; r.tenureDays = tp.d; r.tenurePrinted = tp.text; }
    if (tab.fdNo && !/(fdr?|deposit|account|a\/c|receipt|certificate|tdr?)\s*(no|number|num|#)\.?\s*[:\-]?\s*[A-Z0-9]{5}/i.test(s0)) s += '\nFD No : ' + tab.fdNo, flat = s.replace(/\n/g, ' ');
    var fm = flat.match(/(fdr?|deposit|term\s*deposit|account|a\/c|receipt|certificate|td)\s*(no|number|num|#)\.?\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-\/]{4,24})/i);
    if (fm) r.fdNo = fm[3];
    if (/monthly\s*(compound|interest\s*compound)/i.test(flat)) r.compounding = 'monthly';
    else if (/half[\s-]*yearly/i.test(flat)) r.compounding = 'half-yearly';
    else if (/(simple\s*interest|interest\s*pay\s*out|payout|non[\s-]*cumulative)/i.test(flat)) r.compounding = 'simple';
    else if (/(yearly|annual)\s*compound/i.test(flat)) r.compounding = 'yearly';
    else if (/quarter/i.test(flat)) r.compounding = 'quarterly';
    var nre = /nominee(?:'?s)?[ \t]*(?:name)?[ \t]*[:\-]?[ \t]*([A-Za-z][A-Za-z .]{2,40}?)(?=\s+(?:branch|type|mobile|relation|address|email|city|pin|fd|account|a\/c|date|dob|age|share)\b|\s*[:|]|[ \t]*\n|$)/ig, nmm;
    while ((nmm = nre.exec(s))) { if (!/^(name|details|not|nil|none|na|n a)\b/i.test(nmm[1].trim())) { r.nominee = nmm[1].trim().replace(/\s{2,}/g, ' ').replace(/\b([a-z])([a-z]*)/gi, function (_, f, rest) { return f.toUpperCase() + rest.toLowerCase(); }); break; } }
    // "A. Customer Name/s 1) INDRA DEVI DUGAR 2) Mode of Operation" (Union Bank advice)
    var cn = s.match(/customer\s*name\s*(?:\/\s*s|\(s\)|s)?\s*[:\-]?\s*(?:\d\s*\)\s*)?([A-Z][A-Za-z.]*(?: [A-Z][A-Za-z.]*){0,4}?)(?=\s{2,}|\s*\d\s*\)|\s*\n|\s+(?:mode|cif|joint|scheme|address|nominee|mobile|pan)\b|$)/i);
    var nm = cn ? [cn[0], '', '', '', cn[1]] : s.match(/(name\s*of\s*(the\s*)?(depositor|holder|customer|applicant|investor)s?|depositor\s*name|customer\s*name|account\s*holder|first\s*holder|name)\s*[:\-]?\s*([A-Za-z][A-Za-z .]{2,40})/i);
    if (nm) r.holder = nm[4].trim().replace(/\s{2,}/g, ' ');
    // tenure from dates; maturity date from start + tenure when only those are printed
    if (r.startDate && r.maturityDate) {
      var t = tenureBetween(r.startDate, r.maturityDate), pr0 = tp;
      if (pr0) { var dd = Math.round((r.maturityDate - r.startDate) / DAYMS), pd = Math.round(pr0.m * 30.44 + pr0.d);
        if (Math.abs(dd - pd) > Math.max(7, pd * 0.05)) (r.warnings = r.warnings || []).push('Tenure printed on the receipt (' + pr0.text + ') does not match its dates (' + t.m + ' months ' + t.d + ' days). The dates are used; please check them.'); }
      r.tenureMonths = t.m; r.tenureDays = t.d;
    }
    else if (r.startDate && !r.maturityDate && (r.tenureMonths || r.tenureDays)) r.maturityDate = new Date(r.startDate.getFullYear(), r.startDate.getMonth() + (r.tenureMonths || 0), r.startDate.getDate() + (r.tenureDays || 0));
    var cmp = r.compounding || 'quarterly';
    // a "maturity amount" smaller than the principal is a misread: drop it
    if (r.principal > 0 && r.maturityAmount > 0 && r.maturityAmount < r.principal) delete r.maturityAmount;
    // a rate whose decimal point OCR lost ("67" in the rate column): accept 6.7 only when the amounts confirm it
    // over the printed tenure or the dates
    if (!r.rate && tab.rateInt && r.principal > 0 && r.maturityAmount > r.principal) {
      var cands = [tab.rateInt / 10, tab.rateInt / 100].filter(function (c) { return c >= 2 && c <= 15; }), yrsL = [];
      if (tp) yrsL.push((tp.m * 30.4375 + tp.d) / 365);
      if (r.startDate && r.maturityDate) yrsL.push((r.maturityDate - r.startDate) / (365 * DAYMS));
      cands.forEach(function (c) { yrsL.forEach(function (y) { if (!r.rate && y > 0 && Math.abs(solveRate(r.principal, r.maturityAmount, y, cmp) - c) <= 0.25) { r.rate = c; r.rateGuessed = true; } }); });
    }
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

  var FdParse = { parseFdText: parseFdText, parseTenure: parseTenure, tablesFromText: tablesFromText, tablesFromWords: tablesFromWords, wordsToRows: wordsToRows, wordsOf: wordsOf, mergeResults: mergeResults, countFields: countFields, normalizeOcr: normalizeOcr, rowTokens: rowTokens, findAmount: findAmount, maskNonAmounts: maskNonAmounts, allDates: allDates, tenureBetween: tenureBetween, solveRate: solveRate, amountAt: amountAt, BANKS: BANKS };
  if (typeof module !== 'undefined' && module.exports) module.exports = FdParse;
  else root.FdParse = FdParse;
})(typeof window !== 'undefined' ? window : this);
