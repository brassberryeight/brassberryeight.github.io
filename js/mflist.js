/* Dugar MarketView: every AMFI mutual fund scheme saved in the app (data/mf-schemes.json from
 * AMFI NAVAll), so fund search is instant and works offline. window.MFLIST.search(q) answers in mfapi.in's format
 * ([{schemeCode, schemeName}]); MFLIST.searchText(q, online) falls back to mfapi.in only when nothing matches here.
 * 2.17.0 */
(function () {
  var list = null, loading = null, byCode = {}, byIsin = {}, asOf = '';
  function norm(s) { return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  // spelling variants people type: "mid cap" = "midcap", "idcw" = "dividend"
  function squash(s) { return norm(s).replace(/\b(mid|small|large|multi|flexi|micro|multi)\s+cap\b/g, '$1cap').replace(/\bdividend\b/g, 'idcw').replace(/\bdiv\b/g, 'idcw').replace(/\bgr\b/g, 'growth').replace(/\bdir\b/g, 'direct').replace(/\breg\b/g, 'regular'); }
  function load() {
    if (list) return Promise.resolve(list);
    if (loading) return loading;
    loading = fetch('data/mf-schemes.json').then(function (r) { if (!r.ok) throw new Error('mf list ' + r.status); return r.json(); }).then(function (j) {
      asOf = j.asOf || '';
      list = (j.s || []).map(function (r) {
        var o = { schemeCode: r[0], schemeName: r[1], isin: r[2] || '', isin2: r[3] || '', k: ' ' + squash(r[1]) + ' ' };
        byCode[r[0]] = o; if (o.isin) byIsin[o.isin.toUpperCase()] = o; if (o.isin2) byIsin[o.isin2.toUpperCase()] = o;
        return o;
      });
      return list;
    }).catch(function (e) { loading = null; throw e; });
    return loading;
  }
  function searchNow(q, max) {
    if (!list) return [];
    var t = squash(q).split(' ').filter(Boolean);
    if (!t.length) return [];
    if (t.length === 1 && /^\d{5,6}$/.test(t[0])) return byCode[t[0]] ? [pub(byCode[t[0]])] : [];
    if (t.length === 1 && /^inf[0-9a-z]{9}$/.test(t[0])) return byIsin[t[0].toUpperCase()] ? [pub(byIsin[t[0].toUpperCase()])] : [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var o = list[i], ok = true;
      for (var j = 0; j < t.length; j++) if (o.k.indexOf(' ' + t[j]) < 0) { ok = false; break; }
      if (ok) out.push(o);
    }
    out.sort(function (a, b) { return a.schemeName.length - b.schemeName.length; });
    return out.slice(0, max || 100).map(pub);
  }
  function pub(o) { return { schemeCode: o.schemeCode, schemeName: o.schemeName, isin: o.isin }; }
  function search(q, max) { return load().then(function () { return searchNow(q, max); }); }
  // Same text as https://api.mfapi.in/mf/search?q=..., from the saved list; online(q) only when the list has no match
  function searchText(q, online) {
    return search(q).then(function (r) { if (r.length || !online) return JSON.stringify(r); return online(q); }, function () { return online ? online(q) : '[]'; });
  }
  window.MFLIST = {
    load: load, search: search, searchNow: searchNow, searchText: searchText,
    byIsin: function (isin) { return list && isin ? (byIsin[String(isin).toUpperCase()] ? pub(byIsin[String(isin).toUpperCase()]) : null) : null; },
    byCode: function (c) { return list && byCode[c] ? pub(byCode[c]) : null; },
    asOf: function () { return asOf; }, count: function () { return list ? list.length : 0; }
  };
  if (typeof module !== 'undefined') module.exports = window.MFLIST;
})();
