/* Dugar MarketView 2.18.0 - NSE / BSE equity trading holidays. Pure data + helpers, browser (window.Holidays) and Node
 * (module.exports) compatible. Weekends are handled by the callers; this list is the WEEKDAY closures.
 * 2026: NSE circular NSE/FAOP/71777 (12 Dec 2025) plus 15 Jan 2026 (Maharashtra municipal elections, announced separately).
 * 2027: NOT published by NSE / BSE yet (it normally appears in December) - add dates in Settings > Behaviour > Market holidays,
 * or extend HOLIDAYS below once the circular is out. Dates are IST calendar days 'YYYY-MM-DD'. */
(function (root) {
  'use strict';
  var HOLIDAYS = {
    '2026-01-15': 'Maharashtra municipal elections',
    '2026-01-26': 'Republic Day',
    '2026-03-03': 'Holi',
    '2026-03-26': 'Shri Ram Navami',
    '2026-03-31': 'Shri Mahavir Jayanti',
    '2026-04-03': 'Good Friday',
    '2026-04-14': 'Dr. Baba Saheb Ambedkar Jayanti',
    '2026-05-01': 'Maharashtra Day',
    '2026-05-28': 'Bakri Id',
    '2026-06-26': 'Muharram',
    '2026-09-14': 'Ganesh Chaturthi',
    '2026-10-02': 'Mahatma Gandhi Jayanti',
    '2026-10-20': 'Dussehra',
    '2026-11-10': 'Diwali-Balipratipada',
    '2026-11-24': 'Prakash Gurpurb Sri Guru Nanak Dev',
    '2026-12-25': 'Christmas'
  };
  var LAST_YEAR = 2026; // newest year the built-in list covers
  var extra = {};
  var KEY = /^\d{4}-\d{2}-\d{2}$/;
  // user-added closures (and special sessions are not modelled): keeps only well-formed, real calendar dates
  function setExtra(list) {
    extra = {};
    (Array.isArray(list) ? list : []).forEach(function (k) {
      k = String(k || '').trim();
      if (!KEY.test(k)) return;
      var d = new Date(k + 'T00:00:00Z');
      if (isNaN(+d) || d.toISOString().slice(0, 10) !== k) return;
      extra[k] = 'Added by you';
    });
    return Object.keys(extra).sort();
  }
  function name(key) { return HOLIDAYS[key] || extra[key] || ''; }
  function isHoliday(key) { return !!name(key); }
  function covered(key) { return +String(key).slice(0, 4) <= LAST_YEAR; }
  // upcoming closures from `fromKey` (inclusive), built-in + user, in date order
  function upcoming(fromKey, n) {
    var all = {}, k;
    for (k in HOLIDAYS) all[k] = HOLIDAYS[k];
    for (k in extra) all[k] = extra[k];
    return Object.keys(all).sort().filter(function (x) { return x >= fromKey; }).slice(0, n || 5).map(function (x) { return [x, all[x]]; });
  }
  var api = { HOLIDAYS: HOLIDAYS, LAST_YEAR: LAST_YEAR, setExtra: setExtra, name: name, isHoliday: isHoliday, covered: covered, upcoming: upcoming };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.Holidays = api;
})(typeof window !== 'undefined' ? window : this);
