/* Dugar Portfolio - web network layer (used when there is no Android bridge).
 * Browsers enforce CORS, so each upstream host is routed through a strategy list:
 *   mfapi.in          -> direct (sends ACAO *), then relay
 *   Yahoo Finance     -> relay (r.jina.ai) on query1, then query2
 *   Google News RSS   -> rss2json (JSON), then relay
 *   AMFI NAVAll.txt   -> relay (portal.amfiindia.com)
 *   NSE corporate APIs, screener.in -> relay only
 *   NCDEX (ncdex.com), IBJA (ibjarates.com) -> relay as raw HTML / CSV, then the second public relay (allorigins)
 * Google hosts (accounts.google.com, *.googleapis.com: 2.9.0 account sync in js/gdrive.js) are never relayed.
 * A custom proxy prefix (e.g. the user's own Cloudflare Worker) is tried first when set.
 * All requests go through a small queue: 2.20.0 per-lane limits (public relay 2 in flight as before; direct mfapi.in /
 * own proxy up to 6 / 8, so fund NAVs no longer wait behind the relay), spacing between starts,
 * per-relay requests-per-minute budget, 429 cooldown, in-memory cache + in-flight dedupe.
 */
(function () {
  'use strict';
  var CFG_KEY = 'fp_net_v1';
  var DEFAULTS = {
    relay: 'https://r.jina.ai/',                         // prefix; target URL is appended raw
    rss: 'https://api.rss2json.com/v1/api.json?rss_url=', // prefix; target URL appended encoded
    rssKey: '',                                          // optional rss2json api key
    relay2: 'https://api.allorigins.win/raw?url=',       // 2.16.0: second public relay (NCDEX / IBJA only); target URL appended encoded
    custom: ''                                           // optional own proxy; '{url}' placeholder, or prefix (ending '=' -> encoded)
  };
  var cfg = load();
  function load() {
    var c = {};
    try { c = JSON.parse(localStorage.getItem(CFG_KEY)) || {}; } catch (e) { c = {}; }
    return Object.assign({}, DEFAULTS, c);
  }
  function getConfig() { return Object.assign({}, cfg); }
  function setConfig(c) {
    cfg = Object.assign({}, DEFAULTS, c || {});
    var store = {};
    Object.keys(cfg).forEach(function (k) { if (cfg[k] !== DEFAULTS[k]) store[k] = cfg[k]; });
    try { localStorage.setItem(CFG_KEY, JSON.stringify(store)); } catch (e) { }
    memCache = {};
  }

  // ---------- rate limiting ----------
  var LANES = {
    relay: { perMin: 18, spacing: 400, hits: [], coolUntil: 0, max: 2, busy: 0 },
    rss: { perMin: 8, spacing: 1500, hits: [], coolUntil: 0, max: 1, busy: 0 },
    relay2: { perMin: 10, spacing: 1500, hits: [], coolUntil: 0, max: 1, busy: 0 },
    custom: { perMin: 120, spacing: 50, hits: [], coolUntil: 0, max: 8, busy: 0 },
    direct: { perMin: 120, spacing: 50, hits: [], coolUntil: 0, max: 6, busy: 0 }
  };
  var MAX_INFLIGHT = 10, inflight = 0, queue = [], lastStart = 0, GAP = 60, timer = null;
  function laneWait(l, now) {
    var L = LANES[l];
    L.hits = L.hits.filter(function (t) { return now - t < 60000; });
    var w = 0;
    if (L.coolUntil > now) w = L.coolUntil - now;
    if (L.hits.length >= L.perMin) w = Math.max(w, L.hits[0] + 60000 - now + 50);
    if (L.hits.length) w = Math.max(w, L.hits[L.hits.length - 1] + L.spacing - now);
    return w;
  }
  function pump() {
    clearTimeout(timer); timer = null;
    var now = Date.now(), soonest = Infinity;
    for (var i = 0; i < queue.length && inflight < MAX_INFLIGHT; i++) {
      var job = queue[i];
      var L = LANES[job.lane];
      if (L.busy >= L.max) continue; // this lane is full: a later job on another lane may still start
      var w = Math.max(laneWait(job.lane, now), lastStart + GAP - now);
      if (w <= 0) {
        queue.splice(i, 1); i--;
        inflight++; L.busy++; lastStart = now; L.hits.push(now);
        (function (LL) { job.run().then(job.res, job.rej).then(function () { inflight--; LL.busy--; pump(); }); })(L);
      } else soonest = Math.min(soonest, w);
    }
    if (queue.length && soonest !== Infinity && inflight < MAX_INFLIGHT) timer = setTimeout(pump, Math.max(30, soonest));
  }
  // 2.19.1: pri jobs (what the user is waiting on: Analyze stock, an open report) go ahead of background jobs
  function schedule(lane, run, pri) {
    return new Promise(function (res, rej) {
      var job = { lane: lane, run: run, res: res, rej: rej, pri: !!pri, url: curUrl };
      if (pri) { var k = 0; while (k < queue.length && queue[k].pri) k++; queue.splice(k, 0, job); } else queue.push(job);
      pump();
    });
  }
  var curUrl = '';
  function bump(url) { // an already-queued background request the user now waits on: move it to the front
    for (var k = queue.length - 1; k >= 0; k--) if (queue[k].url === url && !queue[k].pri) { var jb = queue.splice(k, 1)[0]; jb.pri = true; var m = 0; while (m < queue.length && queue[m].pri) m++; queue.splice(m, 0, jb); }
  }
  function queueSize() { return queue.length + inflight; }

  // ---------- fetch helpers ----------
  function fetchText(url, headers, timeoutMs) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var to = setTimeout(function () { if (ctl) ctl.abort(); }, timeoutMs || 30000);
    return fetch(url, { headers: headers || {}, signal: ctl ? ctl.signal : undefined, credentials: 'omit', cache: 'no-store' }).then(function (r) {
      return r.text().then(function (t) {
        clearTimeout(to);
        if (!r.ok) { var e = new Error('HTTP ' + r.status + relayMsg(t)); e.status = r.status; throw e; }
        return t;
      });
    }, function (e) {
      clearTimeout(to);
      var err = new Error(e && e.name === 'AbortError' ? 'Timeout' : 'Network/CORS error'); err.status = 0; throw err;
    });
  }
  function relayMsg(t) {
    try { var j = JSON.parse(t); var m = j.message || j.readableMessage || (j.error && (j.error.description || j.error)); return m ? ': ' + String(m).slice(0, 100) : ''; } catch (e) { return ''; }
  }
  // r.jina.ai may wrap the body ("Title: ...\nURL Source: ...\nMarkdown Content:\n...")
  function unwrapRelay(t, expect) {
    var s = String(t || '');
    var k = s.indexOf('Markdown Content:');
    if (k >= 0 && /^Title:|^URL Source:/m.test(s.slice(0, k))) s = s.slice(k + 17).replace(/^\s+/, '');
    if (expect === 'json') {
      var trimmed = s.trim();
      if (trimmed[0] !== '{' && trimmed[0] !== '[') {
        var a = s.indexOf('{'), b = s.lastIndexOf('}');
        if (a >= 0 && b > a) s = s.slice(a, b + 1);
      }
      JSON.parse(s); // validates; throws on HTML error pages
    }
    return s;
  }
  function viaCustom(url) {
    var p = cfg.custom.trim();
    if (p.indexOf('{url}') >= 0) return p.replace('{url}', encodeURIComponent(url));
    return /[=]$/.test(p) ? p + encodeURIComponent(url) : p + url;
  }
  // r.jina.ai percent-decodes the target once before fetching it, so an encoded '&' in a symbol (M%26M.NS)
  // would split the query string and silently drop every symbol after it. Re-escape reserved escapes.
  function relayEscape(url) { return String(url).replace(/%(25|26|23|2B|3D|3F)/gi, '%25$1'); }
  function viaRelay(url) { var p = cfg.relay.trim(); return /[=]$/.test(p) ? p + encodeURIComponent(url) : p + (isJinaish() ? relayEscape(url) : url); }
  function viaRss(url) {
    return cfg.rss.trim() + encodeURIComponent(url) + (cfg.rssKey ? '&api_key=' + encodeURIComponent(cfg.rssKey) + '&count=20' : '');
  }
  function isJinaish() { return /jina\.ai/.test(cfg.relay); }

  function strategies(url) {
    var u; try { u = new URL(url); } catch (e) { return [{ lane: 'direct', url: url }]; }
    var host = u.hostname, out = [];
    // 2.9.0: Google sign-in / Drive / Gmail requests carry an access token: direct only, never via a relay or custom proxy
    if (/(^|\.)(accounts\.google\.com|googleapis\.com|googleusercontent\.com)$/i.test(host)) return [{ lane: 'direct', url: url, target: host }];
    var expect = /finance\.yahoo\.com$|mfapi\.in$/.test(host) || (/nseindia\.com$/.test(host) && !/(^|\.)n?s?e?archives\.nseindia\.com$/.test(host) && !/\.(csv|xls|zip|txt)$/i.test(u.pathname)) ? 'json' : 'text'; // 2.19.0: NSE archive CSVs are text
    var relayHdr = isJinaish() ? { 'X-Return-Format': 'text' } : {};
    function relay(target) { if (cfg.relay) out.push({ lane: 'relay', url: viaRelay(target), headers: relayHdr, unwrap: expect }); }
    if (cfg.custom) out.push({ lane: 'custom', url: viaCustom(url), unwrap: expect });
    if (/mfapi\.in$/.test(host)) {
      out.push({ lane: 'direct', url: url, unwrap: 'json' });
      relay(url);
    } else if (/finance\.yahoo\.com$/.test(host)) {
      var q1 = url.replace(/\/\/query2\./, '//query1.'), q2 = url.replace(/\/\/query1\./, '//query2.');
      relay(q1); relay(q2);
    } else if (host === 'news.google.com') {
      if (cfg.rss) out.push({ lane: 'rss', url: viaRss(url), rss2json: true });
      relay(url);
    } else if (/bseindia\.com$/.test(host)) {
      // BSE APIs answer only with a bseindia.com Referer; r.jina.ai forwards X-Referer upstream
      if (cfg.relay) out.push({ lane: 'relay', url: viaRelay(url), headers: Object.assign({ 'X-Referer': 'https://www.bseindia.com/' }, relayHdr), unwrap: 'text' });
    } else if (/nseindia\.com$|screener\.in$/.test(host)) {
      relay(url); // no CORS and bot-protected: relay only
    } else if (/(^|\.)(ncdex\.com|ibjarates\.com)$/.test(host)) {
      // 2.16.0: NCDEX / IBJA send no CORS header; ask r.jina.ai for the raw page (not its markdown), then allorigins
      if (cfg.relay) out.push({ lane: 'relay', url: viaRelay(url), headers: isJinaish() ? { 'X-Return-Format': 'html' } : {}, unwrap: 'text' });
      if (cfg.relay2) out.push({ lane: 'relay2', url: cfg.relay2.trim() + encodeURIComponent(url) });
    } else if (/amfiindia\.com$/.test(host)) {
      relay(url.replace('//www.amfiindia.com/', '//portal.amfiindia.com/'));
    } else {
      out.push({ lane: 'direct', url: url });
      relay(url);
    }
    out.forEach(function (s) { var m = s.url.replace(/^[^:]+:\/\/[^/]+\/?/, '').match(/https?(?::\/\/|%3A%2F%2F)([^/%?]+)/i); s.target = s.lane === 'direct' ? host : (m ? m[1] : host); });
    return out;
  }

  // ---------- cache ----------
  var memCache = {}, inflightReq = {};
  function cacheGet(url, ttl) { var c = memCache[url]; return c && ttl && Date.now() - c.t < ttl ? c.text : null; }

  // a relay that refuses one upstream host (e.g. jina blocking news.google.com) is skipped for that host only
  var hostBlocks = {}, coolHosts = {};
  function blockKey(s) { return s.lane + '|' + s.target; }
  function attempt(s, pri) {
    var now = Date.now();
    var cool = Math.max(LANES[s.lane].coolUntil, coolHosts[blockKey(s)] || 0);
    if (cool > now) return Promise.reject(Object.assign(new Error((s.lane === 'rss' ? 'News' : 'Data') + ' relay busy, retry in ' + Math.ceil((cool - now) / 1000) + ' s'), { status: 429 }));
    if (hostBlocks[blockKey(s)] > now) return Promise.reject(Object.assign(new Error(s.lane + ' relay refuses ' + s.target), { status: 403 }));
    return schedule(s.lane, function () {
      return fetchText(s.url, s.headers, s.lane === 'relay' ? 40000 : 30000).then(function (t) {
        if (s.rss2json) {
          var j = JSON.parse(t);
          if (j.status !== 'ok') { var e = new Error('rss2json: ' + String(j.message || 'error').slice(0, 90)); e.status = 429; throw e; }
          return t;
        }
        return s.unwrap ? unwrapRelay(t, s.unwrap) : t;
      }).catch(function (e) {
        if (e.status === 429 || /too many|short period|rate limit/i.test(e.message)) coolHosts[blockKey(s)] = Date.now() + 60000;
        else if (e.status === 403 || e.status === 451 || /blocked|abuse/i.test(e.message)) hostBlocks[blockKey(s)] = Date.now() + 15 * 60000;
        throw e;
      });
    }, pri);
  }

  /** GET url as text. opts.ttl (ms) enables the in-memory cache; opts.check(text) may throw to reject a reply. Rejects with the last error. */
  function get(url, opts) {
    opts = opts || {};
    var hit = cacheGet(url, opts.ttl);
    if (hit !== null) return Promise.resolve(hit);
    if (inflightReq[url]) { if (opts.pri) bump(url); return inflightReq[url]; }
    var list = strategies(url), i = 0, lastErr = null;
    function next() {
      if (i >= list.length) return Promise.reject(lastErr || new Error('No route'));
      var s = list[i++];
      curUrl = url;
      return attempt(s, opts.pri).then(function (t) { if (opts.check) opts.check(t); return t; }).catch(function (e) { lastErr = e; return next(); }); // 2.16.0: opts.check(text) throws -> try the next route
    }
    var p = next().then(function (t) {
      delete inflightReq[url];
      if (opts.ttl) memCache[url] = { t: Date.now(), text: t };
      return t;
    }, function (e) { delete inflightReq[url]; throw e; });
    inflightReq[url] = p;
    return p;
  }

  window.WebNet = {
    get: get, getConfig: getConfig, setConfig: setConfig, defaults: function () { return Object.assign({}, DEFAULTS); },
    strategies: strategies, unwrapRelay: unwrapRelay, relayEscape: relayEscape, queueSize: queueSize,
    clearCache: function () { memCache = {}; }
  };
})();
