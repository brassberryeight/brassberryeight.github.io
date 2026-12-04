// 2.14.9: start-screen cover assets exist, are precached, and the wide cover is chosen only on wide screens. node tests/startcover.test.js
var fs = require('fs'), path = require('path'), assert = require('assert');
var root = path.join(__dirname, '..');
var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
var sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
var css = fs.readFileSync(path.join(root, 'css/app.css'), 'utf8');
var splash = html.slice(html.indexOf('<div id="splash"'), html.indexOf('<div id="app"'));
var refs = (splash.match(/(?:src|srcset)="(img\/[^"]+)"/g) || []).map(function (s) { return s.match(/"([^"]+)"/)[1]; });
['img/cover-bull-bear-2.webp', 'img/cover-bull-bear-2.jpg', 'img/cover-bull-bear-wide.webp', 'img/cover-bull-bear-wide.jpg', 'img/factor68.webp', 'img/factor68.png'].forEach(function (f) {
  assert(refs.indexOf(f) >= 0, 'splash uses ' + f);
  assert(fs.existsSync(path.join(root, f)), f + ' exists');
});
refs.forEach(function (f) { assert(fs.existsSync(path.join(root, f)), f + ' exists'); });
console.log('ok splash images exist');
['img/cover-bull-bear-2.webp', 'img/cover-bull-bear-wide.webp', 'img/factor68.webp'].forEach(function (f) { assert(sw.indexOf("'" + f + "'") >= 0, f + ' in SHELL'); });
assert(!/cover-bull-bear\.(webp|jpg)/.test(html + sw.slice(sw.indexOf('var SHELL'))), 'old cover file no longer referenced');
console.log('ok precached');
var mq = '(min-width: 700px) and (min-aspect-ratio: 1/1)';
var wideSources = splash.match(/<source media="([^"]+)" srcset="img\/cover-bull-bear-wide/g) || [];
assert.strictEqual(wideSources.length, 2, 'wide webp + jpg sources');
assert(wideSources.every(function (s) { return s.indexOf(mq) >= 0; }), 'wide sources use the wide media query');
assert(css.indexOf('@media ' + mq) >= 0, 'css has the same wide media query');
assert(splash.indexOf('cover-bull-bear-wide') < splash.indexOf('cover-bull-bear-2'), 'wide sources come before the portrait fallback');
console.log('ok wide cover only on wide screens');
var v = JSON.parse(fs.readFileSync(path.join(root, 'version.json'), 'utf8')).version;
assert(fs.readFileSync(path.join(root, 'js/app.js'), 'utf8').indexOf("APP_VERSION = '" + v + "'") >= 0, 'APP_VERSION matches');
assert(sw.indexOf("VERSION = 'b2-web-v" + v + "'") >= 0, 'sw VERSION matches');
console.log('ok versions in sync');
console.log('all checks passed');
