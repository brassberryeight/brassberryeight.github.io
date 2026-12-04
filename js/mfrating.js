/* Dugar MarketView 2.20.0 - mutual fund star rating against category peers. Pure functions, browser (window.MFRating) and Node.
 *  - series(json): mfapi.in /mf/<code> JSON -> [[ms, nav], ...] oldest first
 *  - metrics(series, now): 1y / 3y / 5y CAGR, median rolling 1-year return (last 3 years, monthly steps), max drawdown (3 years)
 *  - rate(self, peers): percentile score in the category -> 0.5 to 5 stars in half steps, with a one-line reason
 *  - pickPeers(cats, code, max): same SEBI category, same plan (Direct / Regular), Growth option (data/mf-cats.json)
 *  - suggest(selfCode, peerRatings, n): the best-rated peers to look at when a fund rates 1.5 stars or less
 * Rule-based on past NAV only, not investment advice.
 */
(function (root) {
  'use strict';
  var DAY = 864e5, YEAR = 365.25 * DAY;
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function dkey(s) { // 'DD-MM-YYYY' -> ms (UTC midnight)
    var m = String(s || '').match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/); if (!m) return NaN;
    return Date.UTC(+m[3], +m[2] - 1, +m[1]);
  }
  function series(json) {
    var j = typeof json === 'string' ? JSON.parse(json) : json, d = (j && j.data) || [], out = [];
    d.forEach(function (r) { var t = dkey(r && r.date), v = parseFloat(r && r.nav); if (fin(t) && v > 0) out.push([t, v]); });
    out.sort(function (a, b) { return a[0] - b[0]; });
    var dd = []; out.forEach(function (p) { if (!dd.length || dd[dd.length - 1][0] !== p[0]) dd.push(p); }); // one NAV per day
    return dd;
  }
  // NAV on or just before t (within tol days); binary search
  function navAt(s, t, tol) {
    var lo = 0, hi = s.length - 1, k = -1;
    while (lo <= hi) { var m = (lo + hi) >> 1; if (s[m][0] <= t) { k = m; lo = m + 1; } else hi = m - 1; }
    if (k < 0 || t - s[k][0] > (tol || 10) * DAY) return NaN;
    return s[k][1];
  }
  function cagr(s, years, end) {
    var last = navAt(s, end, 10), first = navAt(s, end - years * YEAR, 10);
    return fin(last) && fin(first) && first > 0 ? (Math.pow(last / first, 1 / years) - 1) * 100 : NaN;
  }
  function median(a) { var b = a.filter(fin).sort(function (x, y) { return x - y; }); if (!b.length) return NaN; var m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
  function metrics(s, now) {
    if (!s || s.length < 30) return null;
    var end = s[s.length - 1][0];
    if (now && now - end > 20 * DAY) return null; // stale / wound-up scheme
    var m = { r1: cagr(s, 1, end), r3: cagr(s, 3, end), r5: cagr(s, 5, end), roll: NaN, dd: NaN, n: s.length, end: end };
    var roll = [];
    for (var k = 0; k < 36; k++) { var t = end - k * (YEAR / 12), a = navAt(s, t, 10), b = navAt(s, t - YEAR, 10); if (fin(a) && fin(b) && b > 0) roll.push((a / b - 1) * 100); }
    if (roll.length >= 12) m.roll = median(roll);
    var from = end - 3 * YEAR, peak = 0, dd = 0, seen = 0;
    for (var i = 0; i < s.length; i++) { if (s[i][0] < from) continue; seen++; peak = Math.max(peak, s[i][1]); dd = Math.min(dd, s[i][1] / peak - 1); }
    if (seen >= 120 && fin(m.r1)) m.dd = dd * 100;
    if (!fin(m.r1)) return null; // younger than a year: not rated
    return m;
  }
  // weight of each measure; higher is better for all (drawdown is negative, so a smaller fall ranks higher)
  var W = { r1: 0.2, r3: 0.35, r5: 0.2, roll: 0.15, dd: 0.1 };
  function pct(v, arr) { // share of peers this value beats (ties count half), 0..1
    var n = 0, b = 0; arr.forEach(function (x) { if (!fin(x)) return; n++; if (v > x) b++; else if (v === x) b += 0.5; });
    return n ? b / n : NaN;
  }
  function score(m, peers) {
    var tot = 0, w = 0;
    Object.keys(W).forEach(function (k) {
      if (!fin(m[k])) return;
      var others = peers.map(function (p) { return p[k]; }).filter(fin);
      if (others.length < 4) return;
      tot += W[k] * pct(m[k], others); w += W[k];
    });
    return w >= 0.2 ? tot / w : NaN;
  }
  // percentile 0..1 -> 0.5..5 stars in half steps (top decile 5, bottom decile 0.5)
  function stars(p) { if (!fin(p)) return null; return Math.min(5, Math.max(0.5, Math.ceil(Math.max(p, 0.0001) * 10) / 2)); }
  function f1(v) { return (v >= 0 ? '' : '−') + Math.abs(v).toFixed(1) + '%'; }
  // self: metrics; peers: [metrics] of the other funds in the category (self excluded). Needs 5+ rated peers.
  function rate(self, peers, opts) {
    opts = opts || {};
    var ps = (peers || []).filter(Boolean);
    if (!self) return { stars: null, why: 'Less than a year of NAV history: not rated' };
    if (ps.length < 5) return { stars: null, why: 'Too few category peers loaded (' + ps.length + ') to rate' };
    var p = score(self, ps), st = stars(p);
    if (st === null) return { stars: null, why: 'Not enough comparable history to rate' };
    var key = fin(self.r3) && ps.filter(function (x) { return fin(x.r3); }).length >= 4 ? 'r3' : 'r1';
    var med = median(ps.map(function (x) { return x[key]; }));
    var why = (key === 'r3' ? '3y' : '1y') + ' return ' + f1(self[key]) + ' vs category median ' + f1(med);
    return { stars: st, score: p, why: why, switchHint: st <= 1.5, peers: ps.length, basis: key };
  }
  function pickPeers(cats, code, max) {
    if (!cats || !cats.s) return null;
    var me = null, i;
    for (i = 0; i < cats.s.length; i++) if (cats.s[i][0] === +code) { me = cats.s[i]; break; }
    if (!me) return null;
    var direct = me[2] & 1, list = cats.s.filter(function (r) { return r[1] === me[1] && (r[2] & 1) === direct && (r[2] & 2) && r[0] !== +code; }).map(function (r) { return r[0]; });
    max = max || 30;
    if (list.length > max) { // spread evenly over the list (stable day to day, not random)
      var step = list.length / max, pick = [];
      for (i = 0; i < max; i++) pick.push(list[Math.floor(i * step)]);
      list = pick;
    }
    return { category: cats.cats[me[1]], direct: !!direct, growth: !!(me[2] & 2), peers: list };
  }
  // the Growth scheme of the same fund and plan (an IDCW holding is rated on its Growth NAV: payouts lower the IDCW NAV)
  function growthSibling(cats, names, code) {
    if (!cats || !cats.s || !names) return null;
    var me = cats.s.filter(function (r) { return r[0] === +code; })[0]; if (!me || (me[2] & 2)) return null;
    function base(n) { return String(n || '').toLowerCase().replace(/\b(idcw|dividend|growth|bonus|payout|reinvest(ment)?|option|plan|direct|regular|monthly|quarterly|half yearly|annual|weekly|daily|of|and)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim(); }
    var b = base(names(me[0]));
    var hit = cats.s.filter(function (r) { return r[1] === me[1] && (r[2] & 3) === ((me[2] & 1) | 2) && base(names(r[0])) === b; })[0];
    return hit ? hit[0] : null;
  }
  // ratings: { code: { stars, score, ... } }; best first, only funds rated above the current one
  function suggest(selfCode, ratings, n) {
    var me = ratings[selfCode], floor = me && fin(me.score) ? me.score : -1;
    return Object.keys(ratings).filter(function (c) { var r = ratings[c]; return String(c) !== String(selfCode) && r && r.stars !== null && fin(r.score) && r.score > floor; })
      .sort(function (a, b) { return ratings[b].score - ratings[a].score; }).slice(0, n || 3);
  }
  function starsText(v) { // 4.5 -> '★★★★½' (plain-text fallback)
    if (!fin(v)) return '';
    var f = Math.floor(v), h = v - f >= 0.5;
    return new Array(f + 1).join('★') + (h ? '½' : '');
  }
  var api = { series: series, metrics: metrics, rate: rate, score: score, stars: stars, pickPeers: pickPeers, growthSibling: growthSibling, suggest: suggest, starsText: starsText, median: median, navAt: navAt, W: W };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.MFRating = api;
})(typeof window !== 'undefined' ? window : this);
