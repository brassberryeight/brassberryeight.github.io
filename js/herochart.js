/* Dugar MarketView 2.19.3 - Home hero: real Nifty 50 chart + gold ticker. Pure helpers, browser (window.HeroChart) and
 * Node (module.exports) compatible; no DOM here (js/app.js draws).
 *   parseSession(json)          Yahoo v8 chart (range=5d, interval=5m) -> the latest IST session only:
 *                               { points:[[ms, close]], day:'YYYY-MM-DD', price, prevClose, chg, pct, time, hi, lo }
 *                               Previous close = the last 5-min close of the session before (Yahoo's 1d chartPreviousClose
 *                               for indices can be two sessions old), then meta.fulldayChange, then the change %.
 *   chartPaths(s, w, h)         SVG path strings for the session line / area, x scaled to 09:15-15:30 IST
 *   fmtNum(n, dp)               Indian digit grouping ('25,648.50'), '—' when missing
 *   tickerItem(name, q, opts)   { name, price, chg, pct, dir, approx } display strings for one ticker entry ('—' when missing)
 *   statusLine(now, isOpen, H)  'Market open' / 'Market closed' / 'Market closed · Christmas'
 *   sessionLabel(s, isOpen)     'Live · 11:42 IST' / 'Last session · Wed 2 Dec'
 * All IST maths is done from UTC, so the device time zone does not matter. */
(function (root) {
  'use strict';
  var IST = 5.5 * 3600000;
  var OPEN_MIN = 9 * 60 + 15, CLOSE_MIN = 15 * 60 + 30;
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function isNum(n) { return typeof n === 'number' && isFinite(n); }
  function istKey(ms) { return new Date(ms + IST).toISOString().slice(0, 10); }
  function istHm(ms) { var d = new Date(ms + IST), p = function (n) { return (n < 10 ? '0' : '') + n; }; return p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()); }
  function dayStart(key) { return Date.parse(key + 'T00:00:00Z') - IST; }

  function parseSession(json) {
    var j = typeof json === 'string' ? JSON.parse(json) : json;
    var r = j && j.chart && j.chart.result && j.chart.result[0];
    if (!r) throw new Error((j && j.chart && j.chart.error && j.chart.error.description) || 'No chart data');
    var m = r.meta || {}, ts = r.timestamp || [];
    var q = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {}, cl = q.close || [];
    var all = [];
    for (var i = 0; i < ts.length; i++) { var v = cl[i]; if (isNum(v) && v > 0 && isNum(ts[i])) all.push([ts[i] * 1000, v]); }
    if (!all.length) {
      if (!isNum(m.regularMarketPrice)) throw new Error('No chart data');
      all.push([(m.regularMarketTime || 0) * 1000 || Date.now(), m.regularMarketPrice]);
    }
    var day = istKey(all[all.length - 1][0]);
    var pts = all.filter(function (p) { return istKey(p[0]) === day; });
    var before = all.filter(function (p) { return istKey(p[0]) < day; });
    var mt = isNum(m.regularMarketTime) ? m.regularMarketTime * 1000 : NaN;
    var metaToday = isNum(mt) && istKey(mt) === day && isNum(m.regularMarketPrice) && m.regularMarketPrice > 0;
    var price = metaToday ? m.regularMarketPrice : pts[pts.length - 1][1];
    var prev = NaN;
    if (before.length) prev = before[before.length - 1][1];
    else if (metaToday && isNum(m.fulldayChange)) prev = price - m.fulldayChange;
    else if (metaToday && isNum(m.regularMarketChangePercent)) prev = price / (1 + m.regularMarketChangePercent / 100);
    else if (m.range === '1d' && isNum(m.chartPreviousClose)) prev = m.chartPreviousClose;
    if (!(prev > 0)) prev = NaN;
    if (metaToday && pts.length && pts[pts.length - 1][1] !== price) pts.push([Math.max(mt, pts[pts.length - 1][0]), price]);
    var hi = -Infinity, lo = Infinity;
    pts.forEach(function (p) { if (p[1] > hi) hi = p[1]; if (p[1] < lo) lo = p[1]; });
    var chg = isNum(prev) ? price - prev : NaN;
    return {
      symbol: m.symbol || '', points: pts, day: day, price: price, prevClose: prev, chg: chg, pct: isNum(prev) ? chg / prev * 100 : NaN,
      time: metaToday ? mt : pts[pts.length - 1][0], hi: hi, lo: lo
    };
  }

  // x: share of the 09:15-15:30 session (a live session draws only up to now); y: the day's range plus the previous close
  function chartPaths(s, w, h, padTop, padBot) {
    if (!s || !s.points || s.points.length < 2) return null;
    padTop = padTop === undefined ? 8 : padTop; padBot = padBot === undefined ? 4 : padBot;
    var t0 = dayStart(s.day) + OPEN_MIN * 60000, t1 = dayStart(s.day) + CLOSE_MIN * 60000;
    var lo = s.lo, hi = s.hi;
    if (isNum(s.prevClose)) { lo = Math.min(lo, s.prevClose); hi = Math.max(hi, s.prevClose); }
    var span = hi - lo || Math.max(1, hi * 0.001);
    var X = function (t) { return Math.max(0, Math.min(1, (t - t0) / (t1 - t0))) * w; };
    var Y = function (v) { return padTop + (1 - (v - lo) / span) * (h - padTop - padBot); };
    var d = s.points.map(function (p, i) { return (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1); }).join('');
    var x0 = X(s.points[0][0]).toFixed(1), xn = X(s.points[s.points.length - 1][0]).toFixed(1);
    return {
      line: d, area: d + 'L' + xn + ' ' + h + 'L' + x0 + ' ' + h + 'Z',
      prevY: isNum(s.prevClose) ? +Y(s.prevClose).toFixed(1) : NaN, lastX: +xn, lastY: +Y(s.points[s.points.length - 1][1]).toFixed(1),
      up: !(s.chg < 0)
    };
  }

  function fmtNum(n, dp) {
    if (!isNum(n)) return '—';
    dp = dp === undefined ? 2 : dp;
    var neg = n < 0, s = Math.abs(n).toFixed(dp), parts = s.split('.'), x = parts[0];
    if (x.length > 3) { var last = x.slice(-3), rest = x.slice(0, -3); x = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last; }
    return (neg ? '-' : '') + x + (parts[1] ? '.' + parts[1] : '');
  }
  function signed(n, dp) { return isNum(n) ? (n > 0 ? '+' : n < 0 ? '−' : '') + fmtNum(Math.abs(n), dp) : ''; }

  // q: { price, chg, pct, prev, approx } (any subset). opts.rupee prefixes ₹, opts.dp decimals
  function tickerItem(name, q, opts) {
    opts = opts || {}; q = q || {};
    var price = isNum(q.price) && q.price > 0 ? q.price : NaN;
    var chg = isNum(q.chg) ? q.chg : (isNum(price) && isNum(q.prev) && q.prev > 0 ? price - q.prev : NaN);
    var pct = isNum(q.pct) ? q.pct : (isNum(chg) && isNum(q.prev) && q.prev > 0 ? chg / q.prev * 100 : NaN);
    var dp = opts.dp === undefined ? 2 : opts.dp;
    return {
      name: name,
      price: isNum(price) ? (opts.rupee ? '₹' : '') + fmtNum(price, dp) + (q.approx ? ' ≈' : '') : '—',
      chg: isNum(price) ? signed(chg, dp) : '',
      pct: isNum(price) && isNum(pct) ? (pct > 0 ? '+' : pct < 0 ? '−' : '') + Math.abs(pct).toFixed(2) + '%' : '',
      dir: isNum(price) && isNum(chg) ? (chg > 0 ? 1 : chg < 0 ? -1 : 0) : 0,
      approx: !!q.approx
    };
  }

  function statusLine(now, open, H) {
    if (open) return 'Market open';
    var key = istKey(now === undefined ? Date.now() : +now);
    var hn = H && H.name ? H.name(key) : '';
    var dow = new Date(key + 'T00:00:00Z').getUTCDay();
    return 'Market closed' + (hn ? ' · ' + hn : (dow === 0 || dow === 6 ? ' · weekend' : ''));
  }
  function sessionLabel(s, open) {
    if (!s || !s.day) return '';
    var d = new Date(s.day + 'T00:00:00Z');
    if (open) return 'Live · ' + istHm(s.time) + ' IST';
    return 'Last session · ' + DOW[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MON[d.getUTCMonth()];
  }

  var api = { parseSession: parseSession, chartPaths: chartPaths, fmtNum: fmtNum, signed: signed, tickerItem: tickerItem, statusLine: statusLine, sessionLabel: sessionLabel, istKey: istKey, istHm: istHm };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.HeroChart = api;
})(typeof window !== 'undefined' ? window : this);
