/* node tests/appname.test.js - 3.11: app name "MarketView" + subtitle "Dugar Family", editable in Settings › App name. */
'use strict';
var assert = require('assert'), fs = require('fs'), path = require('path');
var root = path.join(__dirname, '..');
var N = require('../js/appname.js'), P = require('../js/pdfdocs.js');
var read = function (f) { return fs.readFileSync(path.join(root, f), 'utf8'); };
var fails = 0;
function check(name, fn) { try { fn(); console.log('ok   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + ': ' + e.message); } }

check('defaults', function () {
  assert.deepStrictEqual(N.get(), { name: 'MarketView', sub: 'Dugar Family' });
  assert.deepStrictEqual(N.get({}), { name: 'MarketView', sub: 'Dugar Family' });
  assert.deepStrictEqual(N.get({ appName: '', appSub: '   ' }), { name: 'MarketView', sub: 'Dugar Family' });
  assert.deepStrictEqual(N.get({ appName: null, appSub: 42 }), { name: 'MarketView', sub: '42' });
});
check('trim, collapse spaces, cap at 30', function () {
  assert.deepStrictEqual(N.get({ appName: '  My   Money\n', appSub: ' Sharma  Family ' }), { name: 'My Money', sub: 'Sharma Family' });
  var long = N.clean('A'.repeat(40), 'x'); assert.strictEqual(long.length, 30);
  assert.strictEqual(N.clean('\u0007\t ', 'fallback'), 'fallback');
});
check('toSettings stores only non-default values', function () {
  assert.deepStrictEqual(N.toSettings('MarketView', 'Dugar Family'), { appName: '', appSub: '' });
  assert.deepStrictEqual(N.toSettings('', ''), { appName: '', appSub: '' });
  assert.deepStrictEqual(N.toSettings(' Family Wealth ', 'Dugar Family'), { appName: 'Family Wealth', appSub: '' });
});
check('PDF brand text', function () {
  assert.strictEqual(P.brandText('', 'MarketView'), 'MarketView');
  assert.strictEqual(P.brandText('  Family  Wealth ', 'MarketView'), 'Family Wealth');
});
check('no "Dugar MarketView" left in the shell', function () {
  var html = read('index.html'), man = read('manifest.webmanifest'), app = read('js/app.js');
  assert.ok(html.indexOf('Dugar MarketView') < 0 && man.indexOf('Dugar MarketView') < 0);
  assert.ok(app.replace(/^\/\*.*$/m, '').indexOf('Dugar MarketView') < 0);
  assert.strictEqual(JSON.parse(man).short_name, 'MarketView');
  assert.ok(html.indexOf('<title>MarketView · Dugar Family</title>') >= 0);
});
check('appname.js loads before app.js and is precached', function () {
  var html = read('index.html');
  assert.ok(html.indexOf('js/appname.js') > 0 && html.indexOf('js/appname.js') < html.indexOf('js/app.js"'));
  assert.ok(read('sw.js').indexOf("'js/appname.js'") > 0);
});
check('splash title: default letters, each with its own --i', function () {
  var html = read('index.html'), sp = html.slice(html.indexOf('id="splashTitle"'), html.indexOf('<script>', html.indexOf('id="splashTitle"')));
  var letters = (sp.match(/<span style="--i:(\d+)">(.)<\/span>/g) || []).map(function (x) { return x.match(/>(.)</)[1]; }).join('');
  assert.strictEqual(letters, 'MarketViewDugarFamily');
  assert.ok(/var\(--step, 70ms\)/.test(read('css/app.css')), 'letter delay adapts to length');
});
check('Settings has an App name row and the hint carries the names', function () {
  var app = read('js/app.js');
  assert.ok(app.indexOf("['appname', '🏷️', 'App name'") > 0 && app.indexOf('function openAppNameSettings') > 0);
  assert.ok(app.indexOf("appName: APP_NAME, appSub: APP_FAMILY, dark:") > 0);
});
if (fails) { console.log(fails + ' failed'); process.exit(1); }
console.log('all checks passed');
