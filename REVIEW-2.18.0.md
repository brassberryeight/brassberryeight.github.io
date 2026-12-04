# Review of Dugar MarketView 2.17.2 -> 2.18.0

Checked: syntax (all JS), eslint no-undef / duplicate keys (clean), all 22 existing test files (pass), headless boot with
sample holdings, all 20 screens, 120 theme / font / pattern / layout controls clicked one after another (0 errors).

## Problems found
1. **No exchange-holiday calendar (FIXED).** `Core.isMarketOpen` only looked at weekends, so on NSE holidays the app showed
   "Market open / LIVE", polled prices every 20 s and called the weekend's close "Today". Next one: **Fri 25 Dec 2026**.
   Fix: `js/holidays.js` (official 2026 list from NSE circular NSE/FAOP/71777 + 15 Jan 2026), used by market-open,
   last-session, previous-trading-day and MF NAV expectation. **NSE has not published 2027 yet** - add dates in
   Settings > Behaviour > Market holidays, or extend `HOLIDAYS` when the circular is out. Muhurat / special sessions are not modelled.
2. **Low contrast (FIXED).** Muted text under 4.5:1 in Nordic Frost, Sakura Pop, Soft indigo, Atom, Cobalt Paper, Sand;
   Solar Flare accent 2.7:1. New `tests/themecontrast.test.js` guards every theme.
   Not changed: green / red gain-loss text is 3.1-3.9:1 in about 14 light themes (fine for big numbers, weak for small table text in sunlight).
   The new High Contrast theme passes AAA.
3. **~1.4 MB of scripts block first paint (NOT changed).** `xlsx.full.min.js` (930 KB), `pdf.min.js` (368 KB), `pdfdocs.js`, `gsearch.js`
   load on every start but are only needed for import / Downloads / search. They can be loaded on demand without a build tool
   (the approach used in the earlier 2.12.0 zip). Say the word and I will port it here.
4. Dead code (lint): `memberColor`, `backMode`, `renameFolder`, unused `done`, `errs`, `VIEW_CLS`, `exitAsking`, `allowUnload`, `P0`, `lastChk`.
5. Commodity prices scrape HTML (IBJA, NCDEX). Not tested live here; they break silently when those pages change. Keep the existing fallbacks and the Node fixtures current.

## Added
- Privacy mode (eye in top bar, press-and-hold to peek, optional "start hidden"). Checked: 61 of 61 rupee amounts on 9 screens are covered.
- Themes: Saffron Ivory, Monsoon Slate, High Contrast (colour, font, shape, depth and behaviour each differ). 
- `tests/holidays.test.js`, `tests/themecontrast.test.js`. Version 2.18.0 synced in app.js, sw.js, version.json; new files in sw.js SHELL; README updated.

## Ideas worth building next (not built)
- Tax P&L: STCG / LTCG per FY with FIFO lots and the 31-Jan-2018 grandfathering; needs real buy lots (also fixes XIRR, which is only as good as lot data).
- Target allocation + rebalancing ("buy X of Y") per person and for the whole family; single-stock concentration warning.
- Dividend / corporate-action calendar from the data you already fetch; FD ladder planner; SIP step-up tracker.
- "If something happens" family sheet (accounts, nominees, where documents are) as an encrypted PDF.
- Home dashboard builder (hide / reorder cards), tablet two-pane view, a text-size slider (90-130 %) and automatic day / night theme.
- Seasonal themes (Tricolour for 26 Jan / 15 Aug, Diwali gold) that switch themselves on.
