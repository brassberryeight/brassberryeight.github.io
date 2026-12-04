/* Dugar MarketView 2.19.0 - technical scans and FII / DII parsing. Pure functions, browser (window.Signals) and Node.
 *  - bars(json): Yahoo chart / spark JSON -> { SYM: { t, o, h, l, c, v, ohlc } } (daily bars)
 *  - strategies(b): one-day bullish / bearish setups (StockEdge-style Cannon / Sword / Dagger)
 *  - patterns(b): chart patterns from swing points (triangle, H&S, flag, wedge, channel, multiple top/bottom, rounding)
 *  - parseFiiDii(text): NSE /api/fiidiiTradeReact (cash market, provisional, Rs crore)
 *  - parseParticipantOI(text): NSE fao_participant_oi_DDMMYYYY.csv (F&O open interest, contracts)
 * Rule-based screens on daily closes: they describe price action, they are not advice.
 */
(function (root) {
  'use strict';
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function num(x) { if (fin(x)) return x; var n = parseFloat(String(x == null ? '' : x).replace(/[,\s₹]/g, '')); return isFinite(n) ? n : NaN; }

  // ---------- bars ----------
  function oneBars(c) {
    if (!c) return null;
    var ts = c.timestamp || [], q = (c.indicators && c.indicators.quote && c.indicators.quote[0]) || {};
    var cl = q.close || (c.indicators && c.indicators.adjclose && c.indicators.adjclose[0] && c.indicators.adjclose[0].adjclose) || c.close || [];
    if (!ts.length && Array.isArray(c.close)) ts = c.timestamp || [];
    var out = { t: [], o: [], h: [], l: [], c: [], v: [], real: [], ohlc: !!(q.open && q.high && q.low) };
    for (var i = 0; i < cl.length; i++) {
      var C0 = cl[i]; if (!fin(C0) || C0 <= 0) continue;
      var prev = out.c.length ? out.c[out.c.length - 1] : C0;
      var O = out.ohlc && fin(q.open[i]) ? q.open[i] : prev, H = out.ohlc && fin(q.high[i]) ? q.high[i] : Math.max(O, C0), L = out.ohlc && fin(q.low[i]) ? q.low[i] : Math.min(O, C0);
      out.t.push(ts[i] ? ts[i] * 1000 : 0); out.o.push(O); out.h.push(Math.max(H, O, C0)); out.l.push(Math.min(L, O, C0)); out.c.push(C0);
      out.v.push(q.volume && fin(q.volume[i]) ? q.volume[i] : NaN);
      out.real.push(out.ohlc && fin(q.open[i]) && fin(q.high[i]) && fin(q.low[i])); // true candle (open / high / low known), not close-only
    }
    // spark / chart often omit today's bar until the next day: add it from meta (regularMarketPrice / day high / low)
    var mt = c.meta || {};
    if (out.c.length && fin(mt.regularMarketPrice) && mt.regularMarketTime) {
      var lt = out.t[out.t.length - 1], mtm = mt.regularMarketTime * 1000;
      if (lt && Math.floor((mtm + 19800000) / 864e5) > Math.floor((lt + 19800000) / 864e5)) {
        var pc = out.c[out.c.length - 1], P = mt.regularMarketPrice;
        var MH = fin(mt.regularMarketDayHigh) ? mt.regularMarketDayHigh : Math.max(P, pc), ML = fin(mt.regularMarketDayLow) ? mt.regularMarketDayLow : Math.min(P, pc);
        out.t.push(mtm); out.o.push(fin(mt.regularMarketOpen) ? mt.regularMarketOpen : pc); out.h.push(Math.max(MH, P)); out.l.push(Math.min(ML, P)); out.c.push(P); out.v.push(fin(mt.regularMarketVolume) ? mt.regularMarketVolume : NaN); out.real.push(fin(mt.regularMarketOpen) && fin(mt.regularMarketDayHigh) && fin(mt.regularMarketDayLow));
      }
    }
    return out.c.length ? out : null;
  }
  function bars(json) {
    var j = typeof json === 'string' ? JSON.parse(json) : json, out = {};
    if (j && j.spark && j.spark.result) j.spark.result.forEach(function (r) { var b = oneBars(r.response && r.response[0]); if (b) out[r.symbol] = b; });
    else if (j && j.chart && j.chart.result && j.chart.result[0]) { var c = j.chart.result[0], b = oneBars(c); if (b) out[(c.meta && c.meta.symbol) || '_'] = b; }
    else if (j && typeof j === 'object') Object.keys(j).forEach(function (k) { var r = j[k]; if (r && (r.close || r.timestamp)) { var b = oneBars(r); if (b) out[k] = b; } }); // v8 spark map form
    return out;
  }

  function istDay(ms) { return new Date(ms + 19800000).toISOString().slice(0, 10); }
  // 2.19.1: lay real daily candles (from exchange quotes, kept per day) over close-only bars; a newer day is appended.
  // log: { 'YYYY-MM-DD': [open, high, low, close, volume] }
  function mergeCandles(b, log) {
    if (!b || !log) return b;
    var days = Object.keys(log).sort(), idx = {};
    b.t.forEach(function (t, k) { if (t) idx[istDay(t)] = k; });
    days.forEach(function (d) {
      var x = log[d]; if (!x || !(x[3] > 0)) return;
      var k = idx[d];
      if (k === undefined) {
        var lastD = b.t.length ? istDay(b.t[b.t.length - 1]) : '';
        if (d <= lastD) return;
        b.t.push(Date.parse(d + 'T10:00:00Z')); b.o.push(x[0]); b.h.push(x[1]); b.l.push(x[2]); b.c.push(x[3]); b.v.push(fin(x[4]) ? x[4] : NaN); b.real.push(fin(x[0]) && fin(x[1]) && fin(x[2]));
        idx[d] = b.t.length - 1; return;
      }
      if (fin(x[0]) && fin(x[1]) && fin(x[2])) { b.o[k] = x[0]; b.h[k] = Math.max(x[1], x[0], b.c[k]); b.l[k] = Math.min(x[2], x[0], b.c[k]); b.real[k] = true; }
      if (fin(x[4]) && !fin(b.v[k])) b.v[k] = x[4];
    });
    return b;
  }
  function lastCandle(b) { // what the newest bar is: date, open / high / low / close, true candle or close-only
    if (!b || !b.c.length) return null;
    var k = b.c.length - 1;
    return { day: b.t[k] ? istDay(b.t[k]) : '', o: b.o[k], h: b.h[k], l: b.l[k], c: b.c[k], real: !!(b.real && b.real[k]) };
  }

  // ---------- indicators ----------
  function sma(a, n, i) { if (i + 1 < n) return NaN; var s = 0; for (var k = i - n + 1; k <= i; k++) s += a[k]; return s / n; }
  function emaArr(a, n) { var k = 2 / (n + 1), out = [], e = NaN; for (var i = 0; i < a.length; i++) { if (i === n - 1) { var s = 0; for (var j = 0; j < n; j++) s += a[j]; e = s / n; } else if (i >= n) e = a[i] * k + e * (1 - k); out.push(i >= n - 1 ? e : NaN); } return out; }
  function rsiArr(c, n) {
    n = n || 14; var out = [], ag = 0, al = 0;
    for (var i = 0; i < c.length; i++) {
      if (i === 0) { out.push(NaN); continue; }
      var d = c[i] - c[i - 1], g = d > 0 ? d : 0, l = d < 0 ? -d : 0;
      if (i <= n) { ag += g; al += l; if (i === n) { ag /= n; al /= n; out.push(al ? 100 - 100 / (1 + ag / al) : 100); } else out.push(NaN); continue; }
      ag = (ag * (n - 1) + g) / n; al = (al * (n - 1) + l) / n; out.push(al ? 100 - 100 / (1 + ag / al) : 100);
    }
    return out;
  }
  function maxOf(a, from, to) { var m = -Infinity; for (var i = Math.max(0, from); i <= to; i++) if (a[i] > m) m = a[i]; return m; }
  function minOf(a, from, to) { var m = Infinity; for (var i = Math.max(0, from); i <= to; i++) if (a[i] < m) m = a[i]; return m; }
  function avgVol(v, from, to) { var s = 0, n = 0; for (var i = Math.max(0, from); i <= to; i++) if (fin(v[i]) && v[i] > 0) { s += v[i]; n++; } return n ? s / n : NaN; }

  // ---------- one-day strategies ----------
  var STRATS = [
    { k: 'cannon', bias: 'bull', icon: '💥', label: 'Cannon (Momentum)', what: 'Strong momentum with up-move potential in the next session: close at a 20-day high above rising 20/50-day EMAs, RSI 60–80, a +1.5% day.' },
    { k: 'sword', bias: 'bull', icon: '🗡️', label: 'Sword (Continuation)', what: 'Uptrend resuming: price dipped to the 20-day EMA in the last few days and closed back above the previous day\'s high.' },
    { k: 'dagger', bias: 'bull', icon: '🔪', label: 'Dagger (Reversal)', what: 'Turned bullish after a fall: a bullish engulfing / hammer candle or RSI back above 40 after an oversold dip.' },
    { k: 'bcannon', bias: 'bear', icon: '🧨', label: 'Breakdown (Bearish momentum)', what: 'Strong selling: close at a 20-day low below falling 20/50-day EMAs, RSI 20–40, a −1.5% day.' },
    { k: 'bsword', bias: 'bear', icon: '⛏️', label: 'Bearish continuation', what: 'Downtrend resuming: price bounced to the 20-day EMA and closed back below the previous day\'s low.' },
    { k: 'bdagger', bias: 'bear', icon: '🪓', label: 'Bearish reversal', what: 'Turned bearish after a rise: a bearish engulfing / shooting-star candle or RSI back below 60 after an overbought run.' }
  ];
  function strategies(b) {
    var out = [];
    if (!b || b.c.length < 60) return out;
    var c = b.c, o = b.o, h = b.h, l = b.l, v = b.v, i = c.length - 1;
    var e20 = emaArr(c, 20), e50 = emaArr(c, 50), r = rsiArr(c, 14);
    var chg = (c[i] / c[i - 1] - 1) * 100, av = avgVol(v, i - 20, i - 1), vr = fin(v[i]) && av > 0 ? v[i] / av : NaN;
    var volOk = !fin(vr) || vr >= 1.2; // close-only data has no volume: do not block on it
    var body = Math.abs(c[i] - o[i]), rng = Math.max(h[i] - l[i], 1e-9), lowWick = Math.min(o[i], c[i]) - l[i], upWick = h[i] - Math.max(o[i], c[i]);
    function add(k, why) { var s = STRATS.filter(function (x) { return x.k === k; })[0]; out.push({ k: k, bias: s.bias, label: s.label, icon: s.icon, why: why }); }
    var vtxt = fin(vr) ? ' · volume ' + vr.toFixed(1) + '× avg' : '';
    // bullish
    if (c[i] > e20[i] && e20[i] > e50[i] && e20[i] > e20[i - 5] && c[i] >= maxOf(h, i - 20, i - 1) * 0.998 && r[i] >= 60 && r[i] <= 80 && chg >= 1.5 && volOk)
      add('cannon', '20-day high · RSI ' + r[i].toFixed(0) + ' · ' + (chg >= 0 ? '+' : '') + chg.toFixed(1) + '%' + vtxt);
    var dipped = false; for (var k = i - 5; k < i; k++) if (l[k] <= e20[k] * 1.01) dipped = true;
    if (e20[i] > e50[i] && c[i] > e50[i] && e50[i] >= e50[i - 10] && dipped && c[i] > h[i - 1] && c[i] > e20[i] && r[i] >= 45 && r[i] <= 68)
      add('sword', 'bounce off 20-day EMA ' + e20[i].toFixed(1) + ' · RSI ' + r[i].toFixed(0));
    var fell = (maxOf(c, i - 20, i - 3) / minOf(c, i - 5, i - 1) - 1) >= 0.07 || minOf(r, i - 5, i - 1) < 35;
    var R = b.real || [], real2 = !!(R[i] && R[i - 1]), real1 = !!R[i];
    var engulf = real2 && c[i - 1] < o[i - 1] && c[i] > o[i] && c[i] >= o[i - 1] && o[i] <= c[i - 1];
    var hammer = real1 && lowWick >= 2 * body && upWick <= body && c[i] >= o[i] && rng > 0;
    var rsiUp = r[i] > 40 && minOf(r, i - 5, i - 1) < 32;
    if (fell && c[i] < e50[i] * 1.03 && chg > 0.5 && (engulf || hammer || rsiUp))
      add('dagger', (engulf ? 'bullish engulfing' : hammer ? 'hammer' : 'RSI back above 40') + ' after a fall · RSI ' + r[i].toFixed(0));
    // bearish
    if (c[i] < e20[i] && e20[i] < e50[i] && e20[i] < e20[i - 5] && c[i] <= minOf(l, i - 20, i - 1) * 1.002 && r[i] <= 40 && r[i] >= 20 && chg <= -1.5 && volOk)
      add('bcannon', '20-day low · RSI ' + r[i].toFixed(0) + ' · ' + chg.toFixed(1) + '%' + vtxt);
    var popped = false; for (var k2 = i - 5; k2 < i; k2++) if (h[k2] >= e20[k2] * 0.99) popped = true;
    if (e20[i] < e50[i] && c[i] < e50[i] && e50[i] <= e50[i - 10] && popped && c[i] < l[i - 1] && c[i] < e20[i] && r[i] <= 55 && r[i] >= 32)
      add('bsword', 'rejected at 20-day EMA ' + e20[i].toFixed(1) + ' · RSI ' + r[i].toFixed(0));
    var rose = (maxOf(c, i - 5, i - 1) / minOf(c, i - 20, i - 3) - 1) >= 0.07 || maxOf(r, i - 5, i - 1) > 65;
    var bengulf = real2 && c[i - 1] > o[i - 1] && c[i] < o[i] && c[i] <= o[i - 1] && o[i] >= c[i - 1];
    var star = real1 && upWick >= 2 * body && lowWick <= body && c[i] <= o[i] && rng > 0;
    var rsiDn = r[i] < 60 && maxOf(r, i - 5, i - 1) > 68;
    if (rose && c[i] > e50[i] * 0.97 && chg < -0.5 && (bengulf || star || rsiDn))
      add('bdagger', (bengulf ? 'bearish engulfing' : star ? 'shooting star' : 'RSI back below 60') + ' after a rise · RSI ' + r[i].toFixed(0));
    return out;
  }

  // ---------- chart patterns ----------
  var PATTERNS = [
    { k: 'triangle', icon: '🔺', label: 'Triangle Patterns', what: 'Price coils between converging trend lines; usually a continuation of the prior trend once it breaks out.' },
    { k: 'hs', icon: '👤', label: 'Head and Shoulders Patterns', what: 'Three peaks with the middle one highest (or three troughs, inverse): a trend-reversal formation.' },
    { k: 'flag', icon: '🚩', label: 'Flag Patterns', what: 'A sharp move (the pole) followed by a small, tight counter-trend consolidation: a continuation pattern.' },
    { k: 'wedge', icon: '📐', label: 'Wedge Patterns', what: 'Two converging trend lines sloping the same way; a rising wedge leans bearish, a falling wedge bullish.' },
    { k: 'channel', icon: '🛤️', label: 'Channel Patterns', what: 'Price moves between two parallel lines that act as support and resistance.' },
    { k: 'multi', icon: '⛰️', label: 'Multiple Top & Bottom Patterns', what: 'Price holds a high (double / triple top, bearish) or a low (double / triple bottom, bullish) several times.' },
    { k: 'round', icon: '🥣', label: 'Rounding Top & Bottom Patterns', what: 'A slow, curved turn in price (a saucer bottom or a dome top): a gradual reversal.' }
  ];
  function pivots(b, from, w) {
    var hi = [], lo = [], n = b.c.length;
    for (var i = Math.max(from, w); i < n - w; i++) {
      var isH = true, isL = true;
      for (var k = i - w; k <= i + w; k++) { if (k === i) continue; if (b.h[k] > b.h[i]) isH = false; if (b.l[k] < b.l[i]) isL = false; }
      if (isH && !(hi.length && i - hi[hi.length - 1].i <= w)) hi.push({ i: i, p: b.h[i] }); // equal neighbours: keep the first
      if (isL && !(lo.length && i - lo[lo.length - 1].i <= w)) lo.push({ i: i, p: b.l[i] });
    }
    return { hi: hi, lo: lo };
  }
  function fit(pts) { // least squares p = a + s*i ; slope as % of mean price per bar
    var n = pts.length, sx = 0, sy = 0, sxx = 0, sxy = 0;
    pts.forEach(function (q) { sx += q.i; sy += q.p; sxx += q.i * q.i; sxy += q.i * q.p; });
    var d = n * sxx - sx * sx; if (!d) return null;
    var s = (n * sxy - sx * sy) / d, a = (sy - s * sx) / n, m = sy / n;
    var err = 0; pts.forEach(function (q) { err = Math.max(err, Math.abs(q.p - (a + s * q.i)) / m); });
    return { a: a, s: s, pct: s / m * 100, at: function (i) { return a + s * i; }, err: err };
  }
  function patterns(b) {
    var out = [];
    if (!b || b.c.length < 60) return out;
    var c = b.c, n = c.length, i = n - 1, last = c[i];
    function add(k, name, bias, why, stage) { var P = PATTERNS.filter(function (x) { return x.k === k; })[0]; out.push({ k: k, family: P.label, icon: P.icon, name: name, bias: bias, why: why, stage: stage || 'forming' }); }
    var pv = pivots(b, Math.max(0, n - 130), 4), H = pv.hi, L = pv.lo;
    // multiple tops / bottoms: last 2-3 swing highs within 3%, a real dip between, price still near
    function multi(arr, top) {
      if (arr.length < 2) return;
      var lastP = arr.slice(-3), group = [lastP[lastP.length - 1]];
      for (var k = lastP.length - 2; k >= 0; k--) { if (Math.abs(lastP[k].p / group[0].p - 1) <= 0.03 && group[group.length - 1].i - lastP[k].i >= 8) group.push(lastP[k]); else break; }
      if (group.length < 2) return;
      var a = group[group.length - 1].i, z = group[0].i, lvl = group.reduce(function (s, q) { return s + q.p; }, 0) / group.length;
      var mid = top ? minOf(b.l, a, z) : maxOf(b.h, a, z), depth = top ? 1 - mid / lvl : mid / lvl - 1;
      if (depth < 0.05 || i - z > 25) return;
      var nm = (group.length >= 3 ? 'Triple ' : 'Double ') + (top ? 'top' : 'bottom');
      var broke = top ? last < mid : last > mid;
      add('multi', nm, top ? 'bear' : 'bull', (top ? 'peaks' : 'lows') + ' near ' + lvl.toFixed(1) + ' · neckline ' + mid.toFixed(1), broke ? 'breakout' : 'forming');
    }
    multi(H, true); multi(L, false);
    // head and shoulders (and inverse)
    function hs(arr, top) {
      if (arr.length < 3) return;
      var s1 = arr[arr.length - 3], hd = arr[arr.length - 2], s2 = arr[arr.length - 1];
      if (i - s2.i > 20 || s2.i - s1.i < 15) return;
      var big = top ? hd.p > Math.max(s1.p, s2.p) * 1.03 : hd.p < Math.min(s1.p, s2.p) * 0.97;
      var even = Math.abs(s1.p / s2.p - 1) <= 0.05;
      if (!big || !even) return;
      var neck = top ? Math.min(minOf(b.l, s1.i, hd.i), minOf(b.l, hd.i, s2.i)) : Math.max(maxOf(b.h, s1.i, hd.i), maxOf(b.h, hd.i, s2.i));
      add('hs', top ? 'Head and shoulders' : 'Inverse head and shoulders', top ? 'bear' : 'bull', 'head ' + hd.p.toFixed(1) + ' · neckline ' + neck.toFixed(1), (top ? last < neck : last > neck) ? 'breakout' : 'forming');
    }
    hs(H, true); hs(L, false);
    // trend-line families on the last ~60 bars: triangle / wedge / channel
    var H2 = H.filter(function (q) { return q.i >= n - 70; }), L2 = L.filter(function (q) { return q.i >= n - 70; });
    if (H2.length >= 2 && L2.length >= 2 && H2.length + L2.length >= 5) {
      var fh = fit(H2), fl = fit(L2);
      if (fh && fl && fh.err < 0.04 && fl.err < 0.04) {
        var w0 = fh.at(Math.min(H2[0].i, L2[0].i)) - fl.at(Math.min(H2[0].i, L2[0].i)), w1 = fh.at(i) - fl.at(i);
        var flatT = 0.04, sH = fh.pct, sL = fl.pct, conv = w1 > 0 && w1 < w0 * 0.75;
        var inside = last <= fh.at(i) * 1.02 && last >= fl.at(i) * 0.98;
        var stage = last > fh.at(i) * 1.005 ? 'breakout' : (last < fl.at(i) * 0.995 ? 'breakdown' : 'forming');
        var lv = ' · resistance ' + fh.at(i).toFixed(1) + ' · support ' + fl.at(i).toFixed(1);
        if (conv && (inside || stage !== 'forming')) {
          if (sH < -flatT && sL > flatT) add('triangle', 'Symmetrical triangle', stage === 'breakdown' ? 'bear' : (stage === 'breakout' ? 'bull' : 'neutral'), 'lower highs, higher lows' + lv, stage);
          else if (Math.abs(sH) <= flatT && sL > flatT) add('triangle', 'Ascending triangle', 'bull', 'flat top, rising lows' + lv, stage);
          else if (sH < -flatT && Math.abs(sL) <= flatT) add('triangle', 'Descending triangle', 'bear', 'falling highs, flat bottom' + lv, stage);
          else if (sH > flatT && sL > flatT && sL > sH) add('wedge', 'Rising wedge', 'bear', 'both lines rising, converging' + lv, stage);
          else if (sH < -flatT && sL < -flatT && sH < sL) add('wedge', 'Falling wedge', 'bull', 'both lines falling, converging' + lv, stage);
        } else if (w1 > 0 && Math.abs(w1 / w0 - 1) <= 0.3 && (sH * sL > 0 || (Math.abs(sH) <= flatT && Math.abs(sL) <= flatT)) && inside) {
          var dir = Math.abs(sH + sL) / 2 <= flatT ? 'Horizontal' : (sH > 0 ? 'Ascending' : 'Descending');
          add('channel', dir + ' channel', dir === 'Ascending' ? 'bull' : (dir === 'Descending' ? 'bear' : 'neutral'), 'parallel lines' + lv, stage);
        }
      }
    }
    // flag: pole of >=10% in <=12 bars ending 4-15 bars ago, then a tight drift against it
    for (var end = i - 4; end >= i - 15 && end > 15; end--) {
      var st = end - 10, cons = { hi: maxOf(b.h, end + 1, i), lo: minOf(b.l, end + 1, i) };
      var pmin = minOf(c, st, end), pmax = maxOf(c, st, end), up = c[end] / pmin - 1, dn = 1 - c[end] / pmax;
      var cdrift = (c[i] / c[end + 1] - 1);
      if (up >= 0.12 && c[end] >= pmax && c[end] >= maxOf(c, end - 25, end) && cons.hi <= c[end] * 1.02 && (cons.hi / cons.lo - 1) <= up * 0.4 && cdrift <= 0.01 && last >= c[end] * (1 - up * 0.5)) {
        add('flag', 'Bull flag', 'bull', 'pole +' + (up * 100).toFixed(0) + '% · consolidating ' + (i - end) + ' days', last > maxOf(b.h, end + 1, i - 1) * 0.995 ? 'breakout' : 'forming'); break; }
      if (dn >= 0.12 && c[end] <= pmin && c[end] <= minOf(c, end - 25, end) && cons.lo >= c[end] * 0.98 && (cons.hi / cons.lo - 1) <= dn * 0.4 && cdrift >= -0.01 && last <= c[end] * (1 + dn * 0.5)) {
        add('flag', 'Bear flag', 'bear', 'pole −' + (dn * 100).toFixed(0) + '% · consolidating ' + (i - end) + ' days', last < minOf(b.l, end + 1, i - 1) * 1.005 ? 'breakdown' : 'forming'); break; }
    }
    // rounding: quadratic fit on last 80 closes, curvature sign, good fit, extreme in the middle
    var N = Math.min(80, n), xs = [], ys = [];
    for (var q = n - N; q < n; q++) { xs.push((q - (n - N)) / N); ys.push(c[q]); }
    var qf = quad(xs, ys);
    if (qf && qf.r2 > 0.85) {
      var vx = -qf.b / (2 * qf.a);
      if (vx > 0.3 && vx < 0.75) {
        var rim = qf.a > 0 ? Math.max(ys[0], maxOf(ys, 0, 10)) : Math.min(ys[0], minOf(ys, 0, 10));
        var amp = Math.abs(qf.a) * 0.25 / (ys.reduce(function (s, y) { return s + y; }, 0) / ys.length);
        var vy = qf.a * vx * vx + qf.b * vx + qf.c, edges = qf.a > 0 ? Math.min(ys[0], ys[ys.length - 1]) / vy - 1 : 1 - Math.max(ys[0], ys[ys.length - 1]) / vy;
        if (amp >= 0.05 && edges >= 0.06) add('round', qf.a > 0 ? 'Rounding bottom' : 'Rounding top', qf.a > 0 ? 'bull' : 'bear', 'curved ' + (qf.a > 0 ? 'base' : 'dome') + ' over ' + N + ' days · rim ' + rim.toFixed(1), (qf.a > 0 ? last > rim : last < rim) ? 'breakout' : 'forming');
      }
    }
    return out;
  }
  function quad(x, y) {
    var n = x.length, S = [0, 0, 0, 0, 0], T = [0, 0, 0];
    for (var i = 0; i < n; i++) { var p = 1; for (var k = 0; k < 5; k++) { S[k] += p; if (k < 3) T[k] += p * y[i]; p *= x[i]; } }
    var M = [[S[4], S[3], S[2], T[2]], [S[3], S[2], S[1], T[1]], [S[2], S[1], S[0], T[0]]];
    for (var col = 0; col < 3; col++) { var piv = M[col][col]; if (!piv) return null; for (var r = 0; r < 3; r++) if (r !== col) { var f = M[r][col] / piv; for (var cc = col; cc < 4; cc++) M[r][cc] -= f * M[col][cc]; } }
    var a = M[0][3] / M[0][0], b = M[1][3] / M[1][1], c0 = M[2][3] / M[2][2];
    var my = T[0] / n, ssT = 0, ssE = 0;
    for (var j = 0; j < n; j++) { var fy = a * x[j] * x[j] + b * x[j] + c0; ssT += (y[j] - my) * (y[j] - my); ssE += (y[j] - fy) * (y[j] - fy); }
    return { a: a, b: b, c: c0, r2: ssT ? 1 - ssE / ssT : 0 };
  }


  // ---------- 2.20.0: bar cache helpers + trend summary (Suggestions) ----------
  function cloneBars(b) { if (!b) return null; var o = { ohlc: b.ohlc }; ['t', 'o', 'h', 'l', 'c', 'v', 'real'].forEach(function (k) { o[k] = (b[k] || []).slice(); }); return o; }
  function lastDay(b) { return b && b.t && b.t.length && b.t[b.t.length - 1] ? istDay(b.t[b.t.length - 1]) : ''; }
  // can a scan use cached bars (fetched today) instead of the network?
  // o: { fetchedDay, today, session, live, force, age, fetchedTs, quoteTs, needAfter }
  // - the bars must be from today's fetch and hold the latest session's candle
  // - market open (live): today's candle must come from a quote in the last 10 min (held stocks: the price refresh
  //   logs it) or bars fetched in the last 30 min; a Rescan (force) never takes the 30-min-old bars
  // - after the close (needAfter = 3:35 pm IST): only bars or a quote from after the close count (the formed candle)
  function cacheUsable(b, o) {
    if (!b || !o || !o.fetchedDay || o.fetchedDay !== o.today) return false;
    var ld = lastDay(b), now = o.now || Date.now();
    if (!ld || ld < o.session) return false;
    if (o.live) return (o.quoteTs > 0 && now - o.quoteTs < 10 * 60000) || (!o.force && o.age < 30 * 60000);
    if (o.needAfter) return o.fetchedTs >= o.needAfter || o.quoteTs >= o.needAfter;
    return true;
  }
  function advice(b) {
    if (!b || b.c.length < 60) return null;
    var c = b.c, i = c.length - 1, last = c[i];
    var d50 = sma(c, 50, i), d200 = sma(c, 200, i), n52 = Math.min(c.length, 250);
    var hi = maxOf(b.h, i - n52 + 1, i), lo = minOf(b.l, i - n52 + 1, i), pos = hi > lo ? (last - lo) / (hi - lo) : NaN;
    var pats = patterns(b), strs = strategies(b), pts = [], bull = 0, bear = 0, hardBear = 0, bearName = '';
    pats.concat(strs).forEach(function (h) { if (h.bias === 'bull') bull++; else if (h.bias === 'bear') { bear++; if (!h.stage || h.stage !== 'forming') { hardBear++; bearName = bearName || h.name || h.label; } } }); // a setup, or a pattern that has broken down
    var up = fin(d200) && last > d200 && d50 > d200, down = fin(d200) && last < d200 && d50 < d200;
    if (fin(d200)) pts.push((last >= d200 ? 'Above' : 'Below') + ' 200-day average ' + d200.toFixed(1) + ' (' + ((last / d200 - 1) * 100 >= 0 ? '+' : '') + ((last / d200 - 1) * 100).toFixed(1) + '%)');
    else pts.push('Less than 200 days of data: no 200-day average');
    if (fin(d50)) pts.push('50-day average ' + d50.toFixed(1) + (fin(d200) ? (d50 > d200 ? ' above' : ' below') + ' the 200-day' : ''));
    if (fin(pos)) pts.push('52-week range ' + lo.toFixed(1) + ' – ' + hi.toFixed(1) + ' · at ' + Math.round(pos * 100) + '% of it');
    pats.forEach(function (p) { pts.push('Pattern: ' + p.name + ' (' + p.stage + ')'); });
    strs.forEach(function (s) { pts.push('Setup: ' + s.label); });
    var verdict, why;
    if ((down && (bear > 0 || pos < 0.35)) || (fin(d200) && last < d200 * 0.9) || (hardBear > 0 && bull === 0 && !up)) { verdict = 'Review'; why = down ? 'downtrend (below falling averages)' : (fin(d200) && last < d200 * 0.9 ? 'more than 10% below the 200-day average' : 'bearish signal: ' + bearName); }
    else if (up && bear === 0) { verdict = 'Hold'; why = 'uptrend (above rising averages)'; }
    else { verdict = 'Watch'; why = up ? 'uptrend with a bearish signal' : (down ? 'downtrend, no fresh breakdown' : 'no clear trend'); }
    return { verdict: verdict, why: why, points: pts, d50: d50, d200: d200, pos52: pos, hi52: hi, lo52: lo, price: last, bull: bull, bear: bear };
  }

  // ---------- FII / DII ----------
  function parseFiiDii(text) {
    var j = typeof text === 'string' ? JSON.parse(text) : text;
    var arr = Array.isArray(j) ? j : (j && (j.data || j.fiidii || j.rows)) || [];
    var out = { date: '', fii: null, dii: null };
    arr.forEach(function (r) {
      var cat = String(r.category || r.Category || '').toUpperCase();
      var x = { buy: num(r.buyValue), sell: num(r.sellValue), net: num(r.netValue) };
      if (!fin(x.net) && fin(x.buy) && fin(x.sell)) x.net = x.buy - x.sell;
      if (!fin(x.net)) return;
      if (/FII|FPI/.test(cat)) out.fii = x; else if (/DII/.test(cat)) out.dii = x;
      if (r.date && !out.date) out.date = String(r.date);
    });
    if (!out.fii && !out.dii) throw new Error('No FII / DII rows');
    return out;
  }
  function parseParticipantOI(text) {
    var lines = String(text || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean), head = null, out = { asOn: '', rows: {} };
    var m = (lines[0] || '').match(/as on\s+(.+?)\s*"?$/i); if (m) out.asOn = m[1].replace(/"/g, '');
    lines.forEach(function (ln) {
      var cells = ln.split(',').map(function (s) { return s.replace(/"/g, '').trim(); });
      if (/client type/i.test(cells[0])) { head = cells; return; }
      if (!head || cells.length < 5) return;
      var row = {}; head.forEach(function (hd, k) { if (k) row[hd.toLowerCase().replace(/\s+/g, ' ')] = num(cells[k]); });
      out.rows[cells[0].toUpperCase()] = row;
    });
    var f = out.rows.FII; if (!f) throw new Error('No FII row');
    function g(r, k) { return r[k] || 0; }
    out.fii = {
      idxFutLong: g(f, 'future index long'), idxFutShort: g(f, 'future index short'),
      stkFutLong: g(f, 'future stock long'), stkFutShort: g(f, 'future stock short'),
      idxCallLong: g(f, 'option index call long'), idxCallShort: g(f, 'option index call short'),
      idxPutLong: g(f, 'option index put long'), idxPutShort: g(f, 'option index put short')
    };
    return out;
  }

  var api = { bars: bars, mergeCandles: mergeCandles, lastCandle: lastCandle, istDay: istDay, strategies: strategies, patterns: patterns, cloneBars: cloneBars, lastDay: lastDay, cacheUsable: cacheUsable, advice: advice, STRATS: STRATS, PATTERNS: PATTERNS, parseFiiDii: parseFiiDii, parseParticipantOI: parseParticipantOI, _ema: emaArr, _rsi: rsiArr };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.Signals = api;
})(typeof window !== 'undefined' ? window : this);
