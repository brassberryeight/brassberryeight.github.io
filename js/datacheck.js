/* Dugar MarketView 2.19.4 - Check accounts: duplicate holdings and stray single-word names. Pure helpers, browser
 * (window.DataCheck) and Node (module.exports) compatible; no DOM, no app state of its own.
 *   holdingKeys(h)                 what makes two holdings "the same" (any one match): stock / SGB / bond = ISIN or symbol
 *                                  (a short position kept apart); fund = AMFI scheme code or ISIN (name only without both).
 *                                  FDs and 'Other' assets are never compared (two FDs in one bank are normal). [] = not checked.
 *   findDuplicates(state, opts)    groups of 2+ open holdings with the same person, same holding and same broker.
 *                                  opts.canon(broker) -> canonical broker name (Core.brokerCanon); opts.ok = signatures
 *                                  the user marked "keep both" (state.dupOk). Funds with two different folio numbers are
 *                                  separate holdings; an entry without a folio joins the only folio group.
 *   groupSig(ids)                  stable signature of a group (sorted ids): a new duplicate later is flagged again
 *   mergeHoldings(list)            { keep, removeIds, fields } - quantities / units / invested / realised P&L added,
 *                                  weighted average cost, earliest buy date, missing identifiers filled from the others
 *   strayNames(persons)            single-word main names ("Priya") that are a word of another, fuller main name
 *                                  ("Priya Dugar") -> [{ id, name, like:[{ id, name }] }]  (companies / HUFs skipped)
 */
(function (root) {
  'use strict';
  function num(v) { var n = +v; return isFinite(n) ? n : 0; }
  function norm(s) { return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function sym(s) { return String(s || '').trim().toUpperCase().replace(/\s+/g, '').replace(/^(NSE|BSE):/, '').replace(/\.(NS|BO)$/, '').replace(/-(EQ|BE)$/, ''); }
  function isin(s) { var v = String(s || '').trim().toUpperCase(); return /^IN[A-Z0-9]{9}\d$/.test(v) ? v : ''; }
  function isOpen(h) {
    if (!h || h.closedDate || /redeem|closed|sold/i.test(String(h.fdStatus || h.status || ''))) return false;
    if (h.type === 'mf') return num(h.units) > 0 || (!('units' in h) && num(h.invested) > 0);
    if ('qty' in h) return num(h.qty) > 0;
    if ('units' in h) return num(h.units) > 0;
    return true;
  }

  // every identity a holding can be matched by: two entries are the same holding when any one matches
  // (a manual entry with only the symbol and an imported one with ISIN + symbol are the same scrip)
  function holdingKeys(h) {
    if (!h) return [];
    var t = h.type, out = [];
    if (t === 'stock') {
      var sf = h.position === 'short' ? ':short' : '';
      if (isin(h.isin)) out.push('stock:I:' + isin(h.isin) + sf);
      if (sym(h.symbol)) out.push('stock:S:' + sym(h.symbol) + sf);
    } else if (t === 'mf') {
      var sc = String(h.schemeCode || '').trim();
      if (sc) out.push('mf:C:' + sc);
      if (isin(h.isin)) out.push('mf:I:' + isin(h.isin));
      if (!out.length && norm(h.name)) out.push('mf:N:' + norm(h.name)); // name only when there is no code / ISIN
    } else if (t === 'sgb' || t === 'bond') {
      if (isin(h.isin)) out.push(t + ':I:' + isin(h.isin));
      if (sym(h.symbol)) out.push(t + ':S:' + sym(h.symbol));
      if (!out.length && norm(h.name)) out.push(t + ':N:' + norm(h.name));
    }
    return out; // fd, other: not compared
  }
  function holdingKey(h) { return holdingKeys(h)[0] || ''; }
  function groupSig(ids) { return ids.slice().sort().join('+'); }

  function findDuplicates(state, opts) {
    opts = opts || {};
    var canon = opts.canon || function (b) { return String(b || '').trim(); };
    var ok = {}; (opts.ok || (state && state.dupOk) || []).forEach(function (s) { ok[s] = 1; });
    var mem = {}; ((state && state.members) || []).forEach(function (m) { mem[m.id] = m; });
    var buckets = {}, order = [];
    ((state && state.holdings) || []).forEach(function (h) {
      if (!isOpen(h)) return;
      var keys = holdingKeys(h); if (!keys.length) return;
      var m = mem[h.memberId], pid = m ? (m.personId || '') : '';
      var src = h.source && h.source !== 'Manual' ? h.source : (m ? m.broker : '');
      var broker = canon(src) || '';
      var pb = pid + '|' + broker;
      if (!buckets[pb]) { buckets[pb] = { personId: pid, broker: broker, list: [] }; order.push(pb); }
      buckets[pb].list.push({ h: h, keys: keys });
    });
    // within one person + broker: union entries that share any identity
    var groups = [];
    order.forEach(function (pb) {
      var b = buckets[pb], parent = b.list.map(function (x, i) { return i; }), seen = {};
      var find = function (i) { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
      b.list.forEach(function (x, i) { x.keys.forEach(function (k) { if (seen[k] === undefined) seen[k] = i; else parent[find(i)] = find(seen[k]); }); });
      var by = {}, ord = [];
      b.list.forEach(function (x, i) { var r = find(i); if (!by[r]) { by[r] = []; ord.push(r); } by[r].push(x.h); });
      ord.forEach(function (r) { if (by[r].length > 1) groups.push({ key: holdingKey(by[r][0]), personId: b.personId, broker: b.broker, list: by[r] }); });
    });
    buckets = {}; order = [];
    groups.forEach(function (g, i) { buckets[i] = g; order.push(i); });
    var out = [];
    order.forEach(function (bk) {
      var b = buckets[bk]; if (b.list.length < 2) return;
      var parts;
      if (b.list[0].type === 'mf') {
        var byFolio = {}, blank = [], folios = [];
        b.list.forEach(function (h) { var f = String(h.folio || '').replace(/\s+/g, '').toUpperCase(); if (!f) blank.push(h); else { if (!byFolio[f]) { byFolio[f] = []; folios.push(f); } byFolio[f].push(h); } });
        if (folios.length === 1) parts = [byFolio[folios[0]].concat(blank)];
        else parts = folios.map(function (f) { return byFolio[f]; }).concat([blank]);
      } else parts = [b.list];
      parts.forEach(function (list) {
        if (list.length < 2) return;
        var ids = list.map(function (h) { return h.id; }), sig = groupSig(ids);
        if (ok[sig]) return;
        out.push({ key: b.key, personId: b.personId, broker: b.broker, ids: ids, sig: sig, holdings: list });
      });
    });
    return out;
  }

  function dateKey(d) {
    var s = String(d || '').trim(), m;
    if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[1] + m[2] + m[3];
    if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/))) return m[3] + (m[2].length < 2 ? '0' : '') + m[2] + (m[1].length < 2 ? '0' : '') + m[1];
    return '';
  }
  var FILL = ['isin', 'bseCode', 'schemeCode', 'folio', 'exchange', 'symbol', 'name', 'msId', 'issueDate', 'maturityDate', 'coupon', 'couponFreq', 'faceValue', 'issuePrice', 'series', 'lastPrice', 'lastNav', 'mfBroker', 'notes'];
  function mergeHoldings(list) {
    list = (list || []).filter(Boolean);
    if (list.length < 2) return null;
    // keep the entry bought first (else the first listed): its folder, id and history stay
    var keep = list.slice().sort(function (a, b) { var x = dateKey(a.buyDate) || '99999999', y = dateKey(b.buyDate) || '99999999'; return x < y ? -1 : x > y ? 1 : list.indexOf(a) - list.indexOf(b); })[0];
    var f = {};
    var has = function (k) { return list.some(function (h) { return h[k] !== undefined && h[k] !== '' && h[k] !== null; }); };
    var sum = function (k) { return list.reduce(function (s, h) { return s + num(h[k]); }, 0); };
    var round = function (v, d) { var p = Math.pow(10, d); return Math.round(v * p) / p; };
    if (has('qty')) {
      var q = sum('qty'); f.qty = round(q, 6);
      if (has('avgPrice') && q > 0) f.avgPrice = round(list.reduce(function (s, h) { return s + num(h.qty) * num(h.avgPrice); }, 0) / q, 4);
    }
    if (has('units')) f.units = round(sum('units'), 6);
    if (has('invested')) f.invested = round(sum('invested'), 2);
    if (has('realizedPnl')) f.realizedPnl = round(sum('realizedPnl'), 2);
    if (has('statementUnrealisedPnl')) f.statementUnrealisedPnl = round(sum('statementUnrealisedPnl'), 2);
    if (has('sipBaseInvested')) f.sipBaseInvested = round(sum('sipBaseInvested'), 2);
    var dates = list.map(function (h) { return { k: dateKey(h.buyDate), v: h.buyDate }; }).filter(function (d) { return d.k; }).sort(function (a, b) { return a.k < b.k ? -1 : 1; });
    if (dates.length) f.buyDate = dates[0].v;
    FILL.forEach(function (k) {
      if (keep[k] !== undefined && keep[k] !== '' && keep[k] !== null) return;
      var o = list.filter(function (h) { return h !== keep && h[k] !== undefined && h[k] !== '' && h[k] !== null; })[0];
      if (o) f[k] = o[k];
    });
    return { keep: keep, keepId: keep.id, removeIds: list.filter(function (h) { return h !== keep; }).map(function (h) { return h.id; }), fields: f };
  }

  var SKIP_ENTITY = /^(huf|company|firm|trust|llp|partnership|business)$/i;
  function strayNames(persons) {
    var ps = (persons || []).filter(function (p) { return p && p.name; });
    var out = [];
    ps.forEach(function (p) {
      var w = norm(p.name);
      if (!w || w.indexOf(' ') >= 0 || w.length < 3 || /^\d+$/.test(w)) return;
      if (p.entity && p.entity !== 'Individual' && SKIP_ENTITY.test(p.entity)) return;
      var like = ps.filter(function (q) {
        if (q.id === p.id) return false;
        var t = norm(q.name).split(' ');
        return t.length >= 2 && t.indexOf(w) >= 0 && !/\bhuf\b/.test(norm(q.name));
      }).map(function (q) { return { id: q.id, name: q.name }; });
      if (like.length) out.push({ id: p.id, name: p.name, like: like });
    });
    return out;
  }

  var api = { holdingKey: holdingKey, holdingKeys: holdingKeys, findDuplicates: findDuplicates, groupSig: groupSig, mergeHoldings: mergeHoldings, strayNames: strayNames, isOpen: isOpen, dateKey: dateKey };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.DataCheck = api;
})(typeof window !== 'undefined' ? window : this);
