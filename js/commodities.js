/* Dugar Portfolio 2.16.0 - Indian commodity prices for the live ticker (pure parsers, Node-testable).
 * window.Commodities / module.exports:
 *   parseNcdexLive(html, sym)      NCDEX market-watch/live_quotes page -> futures rows for one product (e.g. 'PEPPER')
 *   parseNcdexSpotCsv(csv, sym, c) NCDEX spotprices/csv_data -> latest spot row for a symbol + centre (e.g. PEPPER, Kochi)
 *   parseIbja(html)                ibjarates.com home page -> gold 999 (₹ / 10 g) and silver 999 (₹ / kg) with previous day
 *   derivedInr(usd, usdinr)        COMEX gold / silver in USD per troy oz -> approx ₹ per 10 g / ₹ per kg (no duty / GST)
 *   activeContracts(rows, now)     drops contracts past their expiry (expiry day 17:00 IST) and sorts nearest first
 *   ncdexOpen(now)                 NCDEX agri hours: Mon–Fri 10:00–17:00 IST (exchange holidays not known here)
 *   lastSessionClose(now)          time of the most recent 17:00 IST weekday close at or before now
 * All times are epoch ms; IST is computed from UTC, so the device time zone does not matter.
 */
(function () {
  'use strict';
  var IST = 5.5 * 3600000;
  var OZ = 31.1034768; // grams per troy ounce
  var MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  var MNAME = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function num(v) { var n = parseFloat(String(v === undefined || v === null ? '' : v).replace(/[,\s₹]/g, '')); return isFinite(n) ? n : NaN; }
  function istMs(y, mo, d, hh, mi) { return Date.UTC(y, mo, d, hh || 0, mi || 0) - IST; }
  function istParts(ms) { var d = new Date(ms + IST); return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), day: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() }; }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function iso(y, mo, d) { return y + '-' + p2(mo + 1) + '-' + p2(d); }
  function text(h) { return String(h || '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim(); }
  // "18-Dec-2026" / "18 Dec 2026" / "2026-12-18" -> 'YYYY-MM-DD'
  function dateIso(s) {
    s = String(s || '').trim();
    var m = s.match(/(\d{4})-(\d{2})-(\d{2})/); if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = s.match(/(\d{1,2})[\s\-\/]([A-Za-z]{3})[A-Za-z]*[\s\-\/](\d{2,4})/);
    if (m && MON[m[2].toLowerCase()] !== undefined) { var y = +m[3]; if (y < 100) y += 2000; return iso(y, MON[m[2].toLowerCase()], +m[1]); }
    m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); // IBJA dd/mm/yyyy
    if (m) return iso(+m[3], +m[2] - 1, +m[1]);
    return '';
  }
  // "Dec 02 2026 | 04:28 PM" (NCDEX live page) or "01-Dec-2026" + "16:19:00" (spot CSV) -> epoch ms IST
  function stamp(s) {
    s = String(s || '');
    var m = s.match(/([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})\D+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?/i);
    var y, mo, d, h, mi, ap;
    if (m && MON[m[1].toLowerCase()] !== undefined) { mo = MON[m[1].toLowerCase()]; d = +m[2]; y = +m[3]; h = +m[4]; mi = +m[5]; ap = m[6]; }
    else {
      m = s.match(/(\d{1,2})[\s\-]([A-Za-z]{3})[A-Za-z]*[\s\-](\d{2,4})\D+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?/i);
      if (!m || MON[m[2].toLowerCase()] === undefined) return NaN;
      d = +m[1]; mo = MON[m[2].toLowerCase()]; y = +m[3]; if (y < 100) y += 2000; h = +m[4]; mi = +m[5]; ap = m[6];
    }
    if (ap) { ap = ap.toUpperCase(); if (ap === 'PM' && h < 12) h += 12; if (ap === 'AM' && h === 12) h = 0; }
    return istMs(y, mo, d, h, mi);
  }
  function monthLabel(expiry) { var m = String(expiry || '').match(/^\d{4}-(\d{2})/); return m ? MNAME[+m[1] - 1] : ''; }

  // ---------------- NCDEX live quotes page ----------------
  // Columns: Product | Expiry | Open | Low LTP High | Close | Change | Change(%) | ATP | Spot | Spot date|time | Best buy | Best sell | OI | Graph
  function parseNcdexLive(html, sym) {
    sym = String(sym || 'PEPPER').toUpperCase();
    var out = [], seen = {};
    var rows = String(html || '').split(/<tr[\s>]/i);
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i].split(/<\/tr>/i)[0].replace(/<!--[\s\S]*?-->/g, '');
      var link = new RegExp('/products/' + sym + '(["\'?#/]|$)', 'i').test(r) || new RegExp("graph_price\\(\\s*['\"]" + sym + "['\"]", 'i').test(r);
      if (!link) continue;
      var cells = [], re = /<td[^>]*>([\s\S]*?)<\/td>/gi, m;
      while ((m = re.exec(r))) cells.push(text(m[1]));
      if (cells.length < 10) continue;
      var exp = dateIso(cells[1]);
      var g = r.match(new RegExp("graph_price\\(\\s*['\"]" + sym + "['\"]\\s*,\\s*['\"](\\d{4}-\\d{2}-\\d{2})", 'i'));
      if (!exp && g) exp = g[1];
      if (!exp || seen[exp]) continue;
      var lh = cells[3].split(' ').map(num).filter(isFinite);
      var row = {
        symbol: sym, expiry: exp, open: num(cells[2]), low: lh.length >= 3 ? lh[0] : NaN, ltp: lh.length >= 3 ? lh[1] : lh[0], high: lh.length >= 3 ? lh[2] : NaN,
        close: num(cells[4]), chg: num(cells[5]), pct: num(cells[6]), atp: num(cells[7]), spot: num(cells[8]), spotTime: stamp(cells[9]),
        bid: num(cells[10]), ask: num(cells[11]), oi: num(cells[12])
      };
      if (!isFinite(row.ltp) || row.ltp <= 0) { if (isFinite(row.close) && row.close > 0) { row.ltp = row.close; row.noTrade = true; } else continue; }
      if (!isFinite(row.pct) && isFinite(row.close) && row.close > 0) row.pct = (row.ltp - row.close) / row.close * 100;
      if (!isFinite(row.chg) && isFinite(row.close)) row.chg = row.ltp - row.close;
      seen[exp] = 1; out.push(row);
    }
    out.sort(function (a, b) { return a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : 0; });
    return out;
  }

  // ---------------- NCDEX spot CSV ----------------
  function csvLine(l) {
    var out = [], cur = '', q = false;
    for (var i = 0; i < l.length; i++) {
      var c = l[i];
      if (q) { if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur);
    return out.map(function (s) { return s.trim(); });
  }
  function parseNcdexSpotCsv(csv, sym, centre) {
    sym = String(sym || 'PEPPER').toUpperCase(); centre = String(centre || 'Kochi').toLowerCase();
    var lines = String(csv || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(function (l) { return l.trim(); });
    if (!lines.length) return null;
    var head = csvLine(lines[0]).map(function (h) { return h.toLowerCase().replace(/[^a-z]/g, ''); });
    var ix = function (k, d) { var i = head.indexOf(k); return i >= 0 ? i : d; };
    var iS = ix('symbol', 0), iC = ix('center', 1), iD = ix('pricedate', 2), iT = ix('pricetime', 3), iP = ix('price', 4);
    var best = null;
    for (var i = 1; i < lines.length; i++) {
      var c = csvLine(lines[i]);
      if (String(c[iS] || '').toUpperCase() !== sym || String(c[iC] || '').toLowerCase() !== centre) continue;
      var price = num(c[iP]), t = stamp((c[iD] || '') + ' ' + (c[iT] || ''));
      if (!isFinite(price) || price <= 0 || !isFinite(t)) continue;
      if (!best || t >= best.time) best = { symbol: sym, centre: c[iC], price: price, time: t };
    }
    return best;
  }

  // ---------------- IBJA (India Bullion and Jewellers Association) ----------------
  function unent(s) { return String(s).replace(/&quot;/g, '"').replace(/&#34;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'"); }
  function hidden(html, id) {
    var m = String(html).match(new RegExp('id="' + id + '"[^>]*value="([^"]*)"', 'i')) || String(html).match(new RegExp('value="([^"]*)"[^>]*id="' + id + '"', 'i'));
    if (!m) return null;
    try { return JSON.parse(unent(m[1])); } catch (e) { return null; }
  }
  function span(html, id) { var m = String(html).match(new RegExp('id="' + id + '"[^>]*>\\s*([\\d,\\.]+)', 'i')); return m ? num(m[1]) : NaN; }
  function series(labels, vals) {
    if (!Array.isArray(labels) || !Array.isArray(vals) || !labels.length) return null;
    var n = Math.min(labels.length, vals.length), last = n - 1;
    while (last >= 0 && !(num(vals[last]) > 0)) last--;
    if (last < 0) return null;
    var prev = last - 1; while (prev >= 0 && !(num(vals[prev]) > 0)) prev--;
    return { price: num(vals[last]), date: dateIso(labels[last]), prev: prev >= 0 ? num(vals[prev]) : NaN, prevDate: prev >= 0 ? dateIso(labels[prev]) : '' };
  }
  function parseIbja(html) {
    var g = hidden(html, 'HdnGold') || {}, s = hidden(html, 'HdnSilver') || {};
    var gold = series(g.labels, g.purity999), silver = series(s.labels, s.silverRate);
    // today's AM / PM table (PM wins once published)
    var gPm = span(html, 'lblGold999_PM'), gAm = span(html, 'lblGold999_AM'), sPm = span(html, 'lblSilver999_PM'), sAm = span(html, 'lblSilver999_AM');
    var gNow = gPm > 0 ? gPm : gAm, sNow = sPm > 0 ? sPm : sAm;
    if (!gold && gNow > 0) gold = { price: gNow, date: '', prev: NaN, prevDate: '' };
    if (!silver && sNow > 0) silver = { price: sNow, date: '', prev: NaN, prevDate: '' };
    if (gold) gold.session = gPm > 0 && gPm === gold.price ? 'PM' : (gAm > 0 && gAm === gold.price ? 'AM' : '');
    if (silver) silver.session = sPm > 0 && sPm === silver.price ? 'PM' : (sAm > 0 && sAm === silver.price ? 'AM' : '');
    if (!gold && !silver) throw new Error('IBJA: no rates on page');
    return { gold: gold, silver: silver };
  }

  // ---------------- international price converted to rupees ----------------
  function derivedInr(usdPerOz, usdinr, unit) {
    if (!(usdPerOz > 0) || !(usdinr > 0)) return NaN;
    var perGram = usdPerOz * usdinr / OZ;
    return unit === 'kg' ? perGram * 1000 : perGram * 10;
  }

  // ---------------- contract roll + hours ----------------
  function expiryEnd(expiry) { var m = String(expiry || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? istMs(+m[1], +m[2] - 1, +m[3], 17, 0) : NaN; }
  function activeContracts(rows, now) {
    now = now === undefined ? Date.now() : +now;
    return (rows || []).filter(function (r) { var e = expiryEnd(r.expiry); return isFinite(e) && now < e; })
      .sort(function (a, b) { return a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : 0; });
  }
  function ncdexOpen(now) {
    var p = istParts(now === undefined ? Date.now() : +now);
    return p.day >= 1 && p.day <= 5 && p.min >= 600 && p.min < 1020;
  }
  function lastSessionClose(now) {
    now = now === undefined ? Date.now() : +now;
    for (var k = 0; k < 8; k++) {
      var p = istParts(now - k * 86400000), t = istMs(p.y, p.mo, p.d, 17, 0);
      if (p.day >= 1 && p.day <= 5 && t <= now) return t;
    }
    return now;
  }

  var api = {
    parseNcdexLive: parseNcdexLive, parseNcdexSpotCsv: parseNcdexSpotCsv, parseIbja: parseIbja, derivedInr: derivedInr,
    activeContracts: activeContracts, ncdexOpen: ncdexOpen, lastSessionClose: lastSessionClose, monthLabel: monthLabel,
    dateIso: dateIso, stamp: stamp, expiryEnd: expiryEnd, csvLine: csvLine, OZ: OZ
  };
  if (typeof window !== 'undefined') window.Commodities = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
