/* Dugar MarketView 2.20.0 - daily candles per stock kept in IndexedDB ('b2_bars'), so a rescan the same day reads them
 * from the device instead of the network. localStorage is too small for ~500 stocks x 1 year of OHLCV.
 * window.BarStore.all() -> Promise<{ sym: { d: 'YYYY-MM-DD' (IST day fetched), ts, b: bars } }>
 * window.BarStore.put(sym, rec), BarStore.prune(keepDays). Everything fails soft (no IndexedDB = always network). */
(function () {
  'use strict';
  var DB = 'b2_bars', ST = 'bars', dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      if (typeof indexedDB === 'undefined') return rej(new Error('no IndexedDB'));
      var r = indexedDB.open(DB, 1);
      r.onupgradeneeded = function () { if (!r.result.objectStoreNames.contains(ST)) r.result.createObjectStore(ST); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error || new Error('IndexedDB')); };
    }).catch(function (e) { dbp = null; throw e; });
    return dbp;
  }
  function tx(mode, fn) {
    return open().then(function (db) {
      return new Promise(function (res, rej) {
        var t = db.transaction(ST, mode), s = t.objectStore(ST), out = fn(s);
        t.oncomplete = function () { res(out && out.result !== undefined ? out.result : out); };
        t.onerror = t.onabort = function () { rej(t.error || new Error('IndexedDB')); };
      });
    });
  }
  var mem = null;
  function all() {
    if (mem) return Promise.resolve(mem);
    return open().then(function (db) {
      return new Promise(function (res) {
        var out = {}, t = db.transaction(ST, 'readonly'), c = t.objectStore(ST).openCursor();
        c.onsuccess = function () { var cur = c.result; if (cur) { out[cur.key] = cur.value; cur.continue(); } };
        t.oncomplete = function () { mem = out; res(out); };
        t.onerror = function () { mem = out; res(out); };
      });
    }).catch(function () { mem = mem || {}; return mem; });
  }
  function put(sym, rec) {
    if (mem) mem[sym] = rec;
    return tx('readwrite', function (s) { s.put(rec, sym); }).catch(function () { });
  }
  function prune(keepDays) { // drop symbols not fetched in keepDays (stocks sold / universe changed)
    var cut = Date.now() - (keepDays || 10) * 864e5;
    return all().then(function (m) {
      var old = Object.keys(m).filter(function (k) { return !m[k] || !(m[k].ts > cut); });
      if (!old.length) return 0;
      old.forEach(function (k) { delete m[k]; });
      return tx('readwrite', function (s) { old.forEach(function (k) { s.delete(k); }); }).then(function () { return old.length; }, function () { return 0; });
    });
  }
  window.BarStore = { all: all, put: put, prune: prune };
})();
