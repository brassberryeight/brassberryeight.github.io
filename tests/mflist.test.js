// 2.17.0: saved AMFI scheme list search
var fs = require('fs'), path = require('path'), assert = require('assert');
global.window = global;
var raw = fs.readFileSync(path.join(__dirname, '..', 'data', 'mf-schemes.json'), 'utf8');
global.fetch = function () { return Promise.resolve({ ok: true, json: function () { return Promise.resolve(JSON.parse(raw)); } }); };
var L = require('../js/mflist.js');
L.search('axis small cap regular growth').then(function (r) {
  assert.ok(r.length >= 1); assert.ok(r.some(function (x) { return String(x.schemeCode) === '125350'; }), 'Axis Small Cap Regular Growth');
  assert.ok(L.count() > 5000);
  assert.strictEqual(String(L.byIsin('INF209K01BO6').schemeCode), '103173');
  assert.strictEqual(L.searchNow('103173')[0].schemeName.indexOf('Aditya Birla Sun Life Large Cap'), 0);
  assert.ok(L.searchNow('hdfc midcap').length > 0, 'midcap spelling');
  return L.searchText('zzzz nothing', function () { return Promise.resolve('online'); });
}).then(function (t) { assert.strictEqual(t, 'online'); console.log('mflist.test.js: all passed'); }).catch(function (e) { console.error(e); process.exit(1); });
