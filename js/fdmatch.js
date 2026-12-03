/* Dugar Portfolio - FD filing: holder name -> person, bank name -> bank sub-account, and the person > bank > FD tree.
 * Pure functions (browser window.FdMatch, node require) so they can be tested: node tests/fdmatch.test.js
 * 2.8.1. Stored data is never rewritten: bank names are normalised only for matching and display. */
(function (root) {
  'use strict';
  // ---- people ----
  var TITLES = /^(mr|mrs|ms|miss|smt|shri|shree|sri|sh|kum|kumari|dr|late|master|m\/s|ms\.)$/;
  function nameTokens(s) {
    return String(s || '').toLowerCase().replace(/[^a-z\s.]/g, ' ').replace(/\./g, ' ').split(/\s+/)
      .filter(function (t) { return t && !TITLES.test(t); });
  }
  function nameKey(s) { return nameTokens(s).slice().sort().join(' '); }
  // two names are the same person when, in any order, every word pairs up with a word of the other name or with its
  // initial ("I D Dugar" = "Indra Devi Dugar" = "DUGAR INDRA DEVI"), at least one full word (3+ letters) matching
  function sameName(a, b) {
    var A = nameTokens(a), B = nameTokens(b); if (!A.length || !B.length || A.length !== B.length) return false;
    if (A.slice().sort().join(' ') === B.slice().sort().join(' ')) return true;
    var used = B.map(function () { return false; }), full = 0;
    var ok = function (x, y) { return x === y || (x.length === 1 && y[0] === x) || (y.length === 1 && x[0] === y); };
    // full words first, then initials
    var order = A.map(function (t, i) { return i; }).sort(function (i, j) { return A[j].length - A[i].length; });
    for (var k = 0; k < order.length; k++) {
      var x = A[order[k]], hit = -1;
      for (var j = 0; j < B.length; j++) if (!used[j] && x === B[j]) { hit = j; break; }
      if (hit < 0) for (j = 0; j < B.length; j++) if (!used[j] && ok(x, B[j])) { hit = j; break; }
      if (hit < 0) return false;
      used[hit] = true; if (x === B[hit] && x.length >= 3) full++;
    }
    return full >= 1;
  }
  // persons: [{id, name}] -> the one person this holder name is, or null (no match, or more than one)
  function matchPerson(name, persons) {
    var list = (persons || []).filter(function (p) { return p && p.name; });
    var k = nameKey(name); if (!k) return null;
    var exact = list.filter(function (p) { return nameKey(p.name) === k; });
    if (exact.length === 1) return exact[0];
    var near = list.filter(function (p) { return sameName(name, p.name); });
    if (near.length === 1) return near[0];
    // "Indra Dugar" for "Indra Devi Dugar": every word of the shorter name in the longer one (2+ words), unique
    var T = nameTokens(name);
    if (T.length >= 2) {
      var sub = list.filter(function (p) { var P = nameTokens(p.name); var s = T.length < P.length ? T : P, l = T.length < P.length ? P : T; return s.length >= 2 && s.length < l.length && s.every(function (t) { return l.indexOf(t) >= 0; }); });
      if (sub.length === 1) return sub[0];
    }
    return null;
  }
  function titleCase(s) { return String(s || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/\b([a-z])/g, function (c) { return c.toUpperCase(); }); }

  // ---- banks ----
  // [key, test on the normalised name, display name]
  var BANKS = [
    ['sbi', /^(sbi|state bank( of india)?|state bank of india)$/, 'State Bank of India'],
    ['union', /^(ubi|union( bank)?( of india)?|union bank of india|corporation bank|andhra bank)$/, 'Union Bank of India'],
    ['hdfc', /^(hdfc( bank)?)$/, 'HDFC Bank'],
    ['icici', /^(icici( bank)?)$/, 'ICICI Bank'],
    ['axis', /^(axis( bank)?|uti bank)$/, 'Axis Bank'],
    ['kotak', /^(kotak( mahindra)?( bank)?|kmbl)$/, 'Kotak Mahindra Bank'],
    ['pnb', /^(pnb|punjab national( bank)?)$/, 'Punjab National Bank'],
    ['bob', /^(bob|bank of baroda|baroda)$/, 'Bank of Baroda'],
    ['boi', /^(boi|bank of india)$/, 'Bank of India'],
    ['canara', /^(canara( bank)?|syndicate bank)$/, 'Canara Bank'],
    ['indian', /^(indian bank|allahabad bank)$/, 'Indian Bank'],
    ['iob', /^(iob|indian overseas( bank)?)$/, 'Indian Overseas Bank'],
    ['cbi', /^(cbi|central bank( of india)?)$/, 'Central Bank of India'],
    ['uco', /^(uco( bank)?)$/, 'UCO Bank'],
    ['bom', /^(bom|mahabank|bank of maharashtra)$/, 'Bank of Maharashtra'],
    ['psb', /^(psb|punjab and sind( bank)?)$/, 'Punjab & Sind Bank'],
    ['idbi', /^(idbi( bank)?)$/, 'IDBI Bank'],
    ['idfc', /^(idfc( first)?( bank)?)$/, 'IDFC First Bank'],
    ['indusind', /^(indusind( bank)?)$/, 'IndusInd Bank'],
    ['yes', /^(yes( bank)?)$/, 'Yes Bank'],
    ['federal', /^(federal( bank)?)$/, 'Federal Bank'],
    ['rbl', /^(rbl( bank)?|ratnakar bank)$/, 'RBL Bank'],
    ['au', /^(au( small finance)?( bank)?|au sfb)$/, 'AU Small Finance Bank'],
    ['post', /^(post office|india post|po|post)$/, 'Post Office'],
    ['bajaj', /^(bajaj( finance)?|bajaj finserv)$/, 'Bajaj Finance'],
    ['shriram', /^(shriram( finance| transport finance)?)$/, 'Shriram Finance']
  ];
  function normBankText(s) {
    return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\b(the|ltd|limited|pvt|private|co op|coop|cooperative|co operative|fd|fds|term deposits?|fixed deposits?|deposits?)\b/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  // "Union Bank", "UBI", "Union Bank of India" -> 'union'; "HDFC", "HDFC Bank Ltd" -> 'hdfc'; others: normalised
  // words without "bank"
  function bankKey(s) {
    var n = normBankText(s); if (!n) return '';
    for (var i = 0; i < BANKS.length; i++) if (BANKS[i][1].test(n)) return BANKS[i][0];
    // folder names like "Indra Devi Dugar · Union Bank" are matched by their last part
    var nb = n.replace(/\bbank\b/g, ' ').replace(/\s+/g, ' ').trim();
    for (i = 0; i < BANKS.length; i++) if (BANKS[i][1].test(nb) || BANKS[i][1].test(nb + ' bank')) return BANKS[i][0];
    return nb || n;
  }
  function bankName(s) {
    var k = bankKey(s); if (!k) return '';
    for (var i = 0; i < BANKS.length; i++) if (BANKS[i][0] === k) return BANKS[i][2];
    return String(s).trim().replace(/\s+/g, ' ').replace(/\b(ltd|limited)\.?$/i, '').trim();
  }
  function sameBank(a, b) { var x = bankKey(a), y = bankKey(b); return !!x && x === y; }
  // the bank a folder stands for: its broker tag, else the part after " · " in its name
  function folderBank(m) {
    if (!m) return '';
    var parts = String(m.name || '').split(/\s*[·|>\/-]\s*/);
    var cands = [m.broker, m.bank, parts.length > 1 ? parts[parts.length - 1] : ''].filter(Boolean);
    for (var i = 0; i < cands.length; i++) { var k = bankKey(cands[i]); if (k && BANKS.some(function (b) { return b[0] === k; })) return cands[i]; }
    return m.kind === 'fd' ? (m.broker || (parts.length > 1 ? parts[parts.length - 1] : '')) : '';
  }
  // folders: [{id, name, personId, kind, broker}] -> the bank sub-account of this person for this bank, or null
  function findBankFolder(folders, personId, bank) {
    var k = bankKey(bank); if (!k) return null;
    var mine = (folders || []).filter(function (m) { return m.personId === personId; });
    var hit = mine.filter(function (m) { var fb = folderBank(m); return fb && bankKey(fb) === k; });
    return hit.filter(function (m) { return m.kind === 'fd'; })[0] || hit[0] || null;
  }
  /* plan where a new FD is filed: { person, personName, personNew, folder, bank, folderNew }
   *   holder: name on the receipt ('' = use the folder picked in the form); bank: bank name (receipt or typed)
   *   fallbackPersonId: person of the folder picked in the form. */
  function planFiling(o) {
    var persons = o.persons || [], folders = o.folders || [];
    var p = o.holder ? matchPerson(o.holder, persons) : null;
    if (!p && !o.holder && o.fallbackPersonId) p = persons.filter(function (x) { return x.id === o.fallbackPersonId; })[0] || null;
    var res = { person: p, personName: p ? p.name : titleCase(o.holder || ''), personNew: !p, bank: bankName(o.bank) || String(o.bank || '').trim() };
    res.folder = p && res.bank ? findBankFolder(folders, p.id, res.bank) : null;
    res.folderNew = !res.folder && !!res.bank;
    return res;
  }

  // ---- person > bank > FD tree ----
  /* items: [{ id, personId, personName, bank, principal, value, maturity, ... }] ->
   * [{ key, name, count, principal, value, maturity, banks: [{ key, name, count, principal, value, maturity, items }] }]
   * persons in the given order of first appearance unless opts.sort = 'value'; banks by value, largest first. */
  function buildTree(items, opts) {
    opts = opts || {};
    var persons = [], pIdx = {};
    (items || []).forEach(function (it) {
      var pk = it.personId || ('n:' + nameKey(it.personName) || 'unknown');
      var P = pIdx[pk]; if (!P) { P = pIdx[pk] = { key: pk, name: it.personName || 'Unassigned', count: 0, principal: 0, value: 0, maturity: 0, banks: [], bIdx: {} }; persons.push(P); }
      var bk = bankKey(it.bank) || '?', B = P.bIdx[bk];
      if (!B) { B = P.bIdx[bk] = { key: bk, name: bk === '?' ? 'Bank not set' : bankName(it.bank), count: 0, principal: 0, value: 0, maturity: 0, items: [] }; P.banks.push(B); }
      B.items.push(it);
      [P, B].forEach(function (g) { g.count++; g.principal += +it.principal || 0; g.value += +it.value || 0; g.maturity += +it.maturity || 0; });
    });
    persons.forEach(function (P) { delete P.bIdx; P.banks.sort(function (a, b) { return b.value - a.value; }); });
    if (opts.sort === 'value') persons.sort(function (a, b) { return b.value - a.value; });
    return persons;
  }

  var FdMatch = { nameTokens: nameTokens, nameKey: nameKey, sameName: sameName, matchPerson: matchPerson, titleCase: titleCase, bankKey: bankKey, bankName: bankName, sameBank: sameBank, folderBank: folderBank, findBankFolder: findBankFolder, planFiling: planFiling, buildTree: buildTree, BANKS: BANKS };
  if (typeof module !== 'undefined' && module.exports) module.exports = FdMatch;
  else root.FdMatch = FdMatch;
})(typeof window !== 'undefined' ? window : this);
