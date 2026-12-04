/* Dugar Portfolio 2.16.0 - commodities in the live ticker + moving ticker (node tests/commodities.test.js)
 * Fixture tests/fixtures/ncdex-live-pepper.html = rows cut from https://www.ncdex.com/market-watch/live_quotes (2 Dec 2026). */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const X = require(path.join(__dirname, '../js/commodities.js'));
let n = 0;
function ok(name, c) { assert.ok(c, name); n++; console.log(`ok   ${name}`); }
const IST = 5.5 * 3600000;
const ist = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi || 0) - IST;

// ---------- NCDEX live quotes ----------
const html = fs.readFileSync(path.join(__dirname, 'fixtures/ncdex-live-pepper.html'), 'utf8');
const rows = X.parseNcdexLive(html, 'PEPPER');
ok('live: three PEPPER contracts, Jeera ignored', rows.length === 3 && rows.every(r => r.symbol === 'PEPPER'));
ok('live: sorted by expiry', rows.map(r => r.expiry).join() === '2026-12-18,2027-01-20,2027-03-19');
ok('live: Dec LTP / close / change % read', rows[0].ltp === 770.9 && rows[0].close === 768.6 && rows[0].pct === 0.3 && rows[0].chg === 2.3);
ok('live: low / high around LTP', rows[0].low === 768.8 && rows[0].high === 772.1);
ok('live: commented-out cells skipped (OI = 127)', rows[0].oi === 127 && rows[0].bid === 766 && rows[0].ask === 771.4);
ok('live: spot 764.80 at Dec 02 2026 04:28 PM IST', rows[0].spot === 764.8 && rows[0].spotTime === ist(2026, 12, 2, 16, 28));
ok('live: comma thousands', X.parseNcdexLive(html, 'JEERAUNJHA')[0].open === 26910);
ok('live: empty / junk page -> []', X.parseNcdexLive('<html>blocked</html>').length === 0);
const noTrade = html.replace('<li class="ltp">783</li>', '<li class="ltp"></li>').replace('<li class="low">783', '<li class="low">').replace('<li class="high">783</li>', '<li class="high"></li>');
const far = X.parseNcdexLive(noTrade, 'PEPPER')[2];
ok('live: no trade today -> previous close, flagged', far.ltp === 766 && far.noTrade === true);
// markup re-serialised by a relay (attributes in another order, single quotes) still parses
const reser = html.replace(/class="([^"]*)"/g, "class='$1'").replace(/href="https:\/\/www\.ncdex\.com\/products\/PEPPER"/g, "href='/products/PEPPER'");
ok('live: re-serialised markup still parses', X.parseNcdexLive(reser, 'PEPPER').length === 3);

// ---------- spot CSV ----------
const csv = 'Symbol,Center,"Price Date","Price Time",Price\nBAJRA,Jaipur,01-Dec-2026,12:23:00,"2,750.00"\nPEPPER,Kochi,01-Dec-2026,12:30:00,763.10\nPEPPER,Kochi,01-Dec-2026,16:19:00,763.70\nPEPPER,Delhi,01-Dec-2026,17:00:00,900.00\n';
const sp = X.parseNcdexSpotCsv(csv, 'PEPPER', 'Kochi');
ok('spot: latest Kochi row wins', sp.price === 763.7 && sp.time === ist(2026, 12, 1, 16, 19));
ok('spot: quoted thousands', X.parseNcdexSpotCsv(csv, 'BAJRA', 'Jaipur').price === 2750);
ok('spot: missing symbol -> null', X.parseNcdexSpotCsv(csv, 'JEERA', 'Unjha') === null && X.parseNcdexSpotCsv('', 'PEPPER', 'Kochi') === null);
ok('csv: quoted comma field', X.csvLine('A,"1,2",B').join('|') === 'A|1,2|B');

// ---------- IBJA ----------
const ib = '<input type="hidden" name="HdnGold" id="HdnGold" value="{&quot;labels&quot;:[&quot;30/11/2026&quot;,&quot;01/12/2026&quot;,&quot;02/12/2026&quot;],&quot;purity999&quot;:[125131,125271,124933],&quot;purity916&quot;:[1,2,3]}" />' +
  '<input type="hidden" name="HdnSilver" id="HdnSilver" value="{&quot;labels&quot;:[&quot;30/11/2026&quot;,&quot;01/12/2026&quot;,&quot;02/12/2026&quot;],&quot;silverRate&quot;:[152369,153350,152062]}" />' +
  '<span id="lblGold999_AM">123996</span><span id="lblGold999_PM">124933</span><span id="lblSilver999_AM">150271</span><span id="lblSilver999_PM">152062</span>';
const r = X.parseIbja(ib);
ok('ibja: gold 999 ₹/10g with previous day', r.gold.price === 124933 && r.gold.prev === 125271 && r.gold.date === '2026-12-02' && r.gold.prevDate === '2026-12-01');
ok('ibja: silver 999 ₹/kg with previous day', r.silver.price === 152062 && r.silver.prev === 153350);
ok('ibja: session = PM', r.gold.session === 'PM');
ok('ibja: AM only (no history) still gives a price', X.parseIbja('<span id="lblGold999_AM">123996</span><span id="lblGold999_PM"></span>').gold.price === 123996);
assert.throws(() => X.parseIbja('<html>nothing</html>')); n++; console.log('ok   ibja: page without rates throws');

// ---------- derived INR ----------
const g = X.derivedInr(3110.34768, 90, '10g');
ok('derived: $/oz × USDINR -> ₹ per 10 g', Math.abs(g - 90000) < 0.01);
ok('derived: silver per kg', Math.abs(X.derivedInr(31.1034768, 90, 'kg') - 90000) < 0.01);
ok('derived: missing input -> NaN', isNaN(X.derivedInr(NaN, 90)) && isNaN(X.derivedInr(3000, 0)));

// ---------- contract roll ----------
ok('roll: before expiry all three', X.activeContracts(rows, ist(2026, 12, 2, 12)).length === 3);
ok('roll: expiry day 16:59 IST still Dec', X.activeContracts(rows, ist(2026, 12, 18, 16, 59))[0].expiry === '2026-12-18');
ok('roll: expiry day 17:00 IST -> Jan is near month', X.activeContracts(rows, ist(2026, 12, 18, 17, 0))[0].expiry === '2027-01-20');
ok('roll: after Jan expiry -> Mar', X.activeContracts(rows, ist(2027, 1, 21, 10)).map(x => x.expiry).join() === '2027-03-19');
ok('roll: all expired -> []', X.activeContracts(rows, ist(2027, 4, 1, 10)).length === 0);
ok('month label', X.monthLabel('2027-01-20') === 'Jan' && X.monthLabel('2026-12-18') === 'Dec');

// ---------- hours ----------
ok('hours: Wed 2 Dec 2026 11:00 IST open', X.ncdexOpen(ist(2026, 12, 2, 11)));
ok('hours: 17:00 IST closed, 09:59 closed', !X.ncdexOpen(ist(2026, 12, 2, 17)) && !X.ncdexOpen(ist(2026, 12, 2, 9, 59)));
ok('hours: Saturday closed', !X.ncdexOpen(ist(2026, 12, 5, 12)));
ok('last close: Wed 23:40 -> Wed 17:00', X.lastSessionClose(ist(2026, 12, 2, 23, 40)) === ist(2026, 12, 2, 17));
ok('last close: Sun -> Fri 17:00', X.lastSessionClose(ist(2026, 12, 6, 12)) === ist(2026, 12, 4, 17));
ok('last close: Mon 09:00 -> Fri 17:00', X.lastSessionClose(ist(2026, 12, 7, 9)) === ist(2026, 12, 4, 17));
ok('stamp: "Dec 02 2026 | 12:05 AM"', X.stamp('Dec 02 2026 | 12:05 AM') === ist(2026, 12, 2, 0, 5));

// ---------- market.js: ticker config, commodity quotes, marquee maths ----------
global.window = global;
const store = {};
global.localStorage = { getItem(k) { return k in store ? store[k] : null; }, setItem(k, v) { store[k] = String(v); } };
global.document = { hidden: false, addEventListener() { }, querySelector() { return null; }, querySelectorAll() { return []; }, body: { classList: { add() { }, remove() { } } } };
global.addEventListener = () => { };
store.fp_live_v1 = JSON.stringify({ bar: true, watch: ['TCS.NS'], every: '30' }); // a pre-2.16 config
window.Core = require(path.join(__dirname, '../js/core.js'));
window.Commodities = X;
require(path.join(__dirname, '../js/market.js'));
const M = window.Market;
const c0 = M.state().cfg;
ok('cfg: old config keeps its values', c0.every === '30' && c0.watch[0] === 'TCS.NS' && c0.bar === true);
ok('cfg: new ticker items default on', ['goldInr', 'silverInr', 'pepperFut', 'pepperSpot'].every(k => c0.cx[k] === true));
ok('cfg: moving ticker on, normal speed by default', c0.marquee === true && c0.speed === 'normal');
store.fp_live_v1 = JSON.stringify({ cx: { pepperSpot: false }, marquee: false, speed: 'fast' });
const c1 = M.loadCfg();
ok('cfg: a switched-off item stays off, others on', c1.cx.pepperSpot === false && c1.cx.goldInr === true && c1.marquee === false && c1.speed === 'fast');
ok('cfg: unknown speed -> normal', (store.fp_live_v1 = JSON.stringify({ speed: 'warp' }), M.loadCfg().speed === 'normal'));
ok('bar: commodities follow the usual items', M.barItems().slice(-4).join() === 'IN:GOLD,IN:SILVER,NCDEX:PEPPER:1,NCDEX:PEPPER:SPOT' && M.barItems()[0] === '^NSEI');
c0.cx.pepperSpot = false;
ok('bar: a hidden item leaves the bar', M.barItems().indexOf('NCDEX:PEPPER:SPOT') < 0);
c0.cx.pepperSpot = true;

// commodity quotes from saved data (as after a fetch)
const S = M.state();
S.CX.pepper = { rows, at: ist(2026, 12, 2, 16, 30) };
S.CX.ibja = Object.assign(r, { at: ist(2026, 12, 2, 18) });
M.applyCx();
const Q = S.Q;
const f1 = Q['NCDEX:PEPPER:1'];
// the near month depends on today's date: compare with the roll
const act = X.activeContracts(rows, Date.now());
if (act.length) ok(`pepper slot 1 = nearest active contract (${act[0].expiry})`, f1 && f1.expiry === act[0].expiry && f1.price === act[0].ltp && f1.label === `Pepper ${X.monthLabel(act[0].expiry)} fut`);
else ok('pepper: no active contract left in the fixture -> slot empty', !f1);
ok('gold ₹ from IBJA with change %', Q['IN:GOLD'].price === 124933 && Math.abs(Q['IN:GOLD'].pct - (124933 / 125271 - 1) * 100) < 1e-9 && !Q['IN:GOLD'].approx);
ok('spot Kochi from the live page, no change %', Q['NCDEX:PEPPER:SPOT'].price === 764.8 && isNaN(Q['NCDEX:PEPPER:SPOT'].pct));
// IBJA unreachable -> derived from GC=F × USDINR, marked approx
S.CX.ibja = null; delete Q['IN:GOLD'];
Q['GC=F'] = { price: 3110.34768, prev: 3079.2442, time: 1 }; Q['USDINR=X'] = { price: 90, prev: 90 };
M.applyCx();
ok('gold fallback: intl × USD/INR, approx', Math.abs(Q['IN:GOLD'].price - 90000) < 0.01 && Q['IN:GOLD'].approx === true && /approx/.test(Q['IN:GOLD'].src) && Math.abs(Q['IN:GOLD'].pct - 1.0101) < 0.01);

// marquee maths: smooth, wraps seamlessly, never restarts on its own
ok('marquee: moves right-to-left by speed × time', M.mqStep(0, 1000, 50, 1000) === 50);
ok('marquee: wraps at one copy width', Math.abs(M.mqStep(990, 1000, 50, 1000) - 40) < 1e-9);
ok('marquee: zero width -> no move', M.mqStep(12, 1000, 50, 0) === 12);
ok('marquee: drag backwards wraps into range', M.mqWrap(-30, 1000) === 970);
let off = 0; for (let i = 0; i < 600; i++) off = M.mqStep(off, 16.667, M.SPEEDS.normal, 1234);
ok('marquee: 10 s at normal speed = 500 px', Math.abs(off - 500) < 0.5);
ok('speeds: slow < normal < fast', M.SPEEDS.slow < M.SPEEDS.normal && M.SPEEDS.normal < M.SPEEDS.fast);

// ---------- net.js routes NCDEX / IBJA through relays (never direct) ----------
require(path.join(__dirname, '../js/net.js'));
const st = window.WebNet.strategies('https://www.ncdex.com/market-watch/live_quotes');
ok('net: NCDEX via r.jina.ai (raw HTML) then allorigins', st.length === 2 && st[0].lane === 'relay' && st[0].headers['X-Return-Format'] === 'html' && st[1].lane === 'relay2' && /allorigins/.test(st[1].url));
ok('net: relay target host recognised', st.every(s => s.target === 'www.ncdex.com'));
ok('net: IBJA same routes', window.WebNet.strategies('https://ibjarates.com/').map(s => s.lane).join() === 'relay,relay2');
ok('net: Yahoo routes unchanged', window.WebNet.strategies('https://query1.finance.yahoo.com/v7/finance/spark?symbols=GC%3DF').every(s => s.lane === 'relay'));

console.log(`all passed (${n})`);
process.exit(0);
