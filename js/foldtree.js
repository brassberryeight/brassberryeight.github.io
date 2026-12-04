/* Dugar MarketView 2.19.5: collapsible folder groups (main name › sub-folder) for holdings lists.
 * Pure logic, no DOM: build the tree with totals, and the remembered open / closed state.
 * Node (module.exports) compatible; js/app.js draws.
 * State shape (S.settings.foldOpen): { "p:<personId>": 1, "f:<memberId>": 1 } - only OPEN groups are stored, so every
 * folder starts collapsed and a missing / broken value simply means "all collapsed". */
(function (root) {
  'use strict';
  var MAX_KEYS = 2000;

  function num(v) { v = +v; return isFinite(v) ? v : 0; }
  function zero() { return { n: 0, invested: 0, value: 0, pnl: 0, day: 0 }; }
  function add(t, r) { t.n++; t.invested += num(r.invested); t.value += num(r.value); t.pnl += num(r.pnl); t.day += num(r.dayChange); }
  function pct(t) { t.pnlPct = t.invested ? t.pnl / Math.abs(t.invested) * 100 : 0; t.dayPct = t.value - t.day ? t.day / Math.abs(t.value - t.day) * 100 : 0; return t; }

  // rows: holding rows ({ memberId, invested, value, pnl, dayChange, ... }) already filtered and sorted by the caller
  // (row order inside each sub-folder is kept). info(memberId) -> { personId, personName, folderName }.
  // Returns main names sorted by value (largest first), each with sub-folders sorted the same way; rows without a
  // main name go under one "Not under a name" group (key "p:" + '__none').
  function build(rows, info) {
    var persons = [], pBy = {};
    (rows || []).forEach(function (r) {
      var i = (info && info(r.memberId)) || {};
      var pid = i.personId || '__none';
      var p = pBy[pid];
      if (!p) { p = pBy[pid] = { key: 'p:' + pid, id: pid, name: i.personId ? (i.personName || 'Unnamed') : 'Not under a name', folders: [], fBy: {}, tot: zero() }; persons.push(p); }
      var mid = r.memberId || '__none';
      var f = p.fBy[mid];
      if (!f) { f = p.fBy[mid] = { key: 'f:' + mid, id: mid, name: i.folderName || 'No folder', rows: [], tot: zero() }; p.folders.push(f); }
      f.rows.push(r); add(f.tot, r); add(p.tot, r);
    });
    var byVal = function (a, b) { return b.tot.value - a.tot.value || String(a.name).localeCompare(String(b.name)); };
    persons.forEach(function (p) { delete p.fBy; p.folders.forEach(function (f) { pct(f.tot); }); p.folders.sort(byVal); pct(p.tot); });
    persons.sort(byVal);
    return persons;
  }

  // every group key in a tree (main names first, then their sub-folders)
  function keys(tree) {
    var out = [];
    (tree || []).forEach(function (p) { out.push(p.key); p.folders.forEach(function (f) { out.push(f.key); }); });
    return out;
  }

  // clean a saved value: a plain object of "p:..." / "f:..." keys set to 1; anything else is dropped (idempotent)
  function clean(map) {
    var out = {};
    if (!map || typeof map !== 'object' || Array.isArray(map)) return out;
    var n = 0;
    Object.keys(map).forEach(function (k) {
      if (n >= MAX_KEYS) return;
      if (/^[pf]:[^\s]{1,120}$/.test(k) && (map[k] === 1 || map[k] === true)) { out[k] = 1; n++; }
    });
    return out;
  }
  function isOpen(map, key) { return !!(map && map[key]); }
  // returns a NEW map with one group set open (true) / closed (false) / flipped (undefined)
  function setOpen(map, key, open) {
    var out = clean(map);
    if (open === undefined) open = !out[key];
    if (open) out[key] = 1; else delete out[key];
    return out;
  }
  // Expand all / Collapse all for the given keys (other remembered groups are left as they were)
  function setAll(map, list, open) {
    var out = clean(map);
    (list || []).forEach(function (k) { if (open) out[k] = 1; else delete out[k]; });
    return clean(out);
  }
  // true when every listed group is open (drives the Expand all / Collapse all label)
  function allOpen(map, list) { return !!(list && list.length) && list.every(function (k) { return isOpen(map, k); }); }

  var api = { build: build, keys: keys, clean: clean, isOpen: isOpen, setOpen: setOpen, setAll: setAll, allOpen: allOpen };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.FoldTree = api;
})(typeof window !== 'undefined' ? window : this);
