/* node tests/backup.test.js - full, partial and legacy backup validation. */
'use strict';
var assert = require('assert');
var C = require('../js/core.js');
var fails = 0;
function check(name, fn) { try { fn(); console.log('ok   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + ': ' + e.message); } }

check('legacy full-state backups remain valid', function () {
  assert.strictEqual(C.validateBackup({ state: { members: [], holdings: [] } }), null);
});
check('portfolio-only and settings-only backups validate their selected sections', function () {
  assert.strictEqual(C.validateBackup({ sections: ['portfolio'], state: { members: [], holdings: [] } }), null);
  assert.strictEqual(C.validateBackup({ sections: ['settings'], state: { settings: {} } }), null);
});
check('partial backups reject missing section data and unknown sections', function () {
  assert.strictEqual(C.validateBackup({ sections: ['portfolio'], state: { holdings: [] } }), 'Missing members/holdings');
  assert.strictEqual(C.validateBackup({ sections: ['settings'], state: {} }), 'Missing settings');
  assert.strictEqual(C.validateBackup({ sections: ['unknown'], state: {} }), 'Unknown backup section');
  assert.strictEqual(C.validateBackup({ sections: [], state: {} }), 'Backup has no data');
});

if (fails) process.exitCode = 1;
else console.log('all checks passed');
