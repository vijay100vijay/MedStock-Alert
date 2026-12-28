'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  requiredFileErrors,
  javascriptSyntaxError,
  javascriptTreeErrors,
  htmlScriptErrors,
  localMediaAssetErrors
} = require('./build-input-validation');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'medstock-build-input-check-'));
try {
  fs.mkdirSync(path.join(root, 'www'), { recursive: true });
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(root, 'www/native-bridge.js'), 'window.MedStockLocalNotifications = null;\n');
  fs.writeFileSync(path.join(root, 'scripts/good.js'), 'const ready = true;\n');

  assert.deepEqual(requiredFileErrors(root, ['www/native-bridge.js']), []);
  assert.match(requiredFileErrors(root, ['www/missing.js'])[0], /Missing required build file/);
  assert.match(requiredFileErrors(root, [{ path: 'www/native-bridge.js', minimumBytes: 1000 }])[0], /empty or incomplete/);

  assert.equal(javascriptSyntaxError('const valid = 1;', 'valid.js'), null);
  assert.match(javascriptSyntaxError('function broken( {', 'broken.js'), /syntax error/);
  assert.deepEqual(javascriptTreeErrors(root, ['scripts']), []);
  fs.writeFileSync(path.join(root, 'scripts/broken.js'), 'const broken = ;\n');
  assert.ok(javascriptTreeErrors(root, ['scripts']).some(issue => issue.includes('scripts/broken.js has a JavaScript syntax error')));

  const validHtml = '<script src="native-bridge.js"></script><script>window.appReady = true;</script>';
  assert.deepEqual(htmlScriptErrors(validHtml, path.join(root, 'www'), 'www/index.html'), []);
  const missingHtml = '<script src="missing.js"></script>';
  assert.ok(htmlScriptErrors(missingHtml, path.join(root, 'www'), 'www/index.html').some(issue => issue.includes('missing local script')));
  const brokenInline = '<script>function broken( {</script>';
  assert.ok(htmlScriptErrors(brokenInline, path.join(root, 'www'), 'www/index.html').some(issue => issue.includes('syntax error')));
  const brokenExternal = '<script src="native-bridge.js"></script>';
  fs.writeFileSync(path.join(root, 'www/native-bridge.js'), 'const broken = ;');
  assert.ok(htmlScriptErrors(brokenExternal, path.join(root, 'www'), 'www/index.html').some(issue => issue.includes('syntax error')));


  fs.mkdirSync(path.join(root, 'www/media'), { recursive: true });
  fs.writeFileSync(path.join(root, 'www/media/tour.mp4'), 'video');
  fs.writeFileSync(path.join(root, 'www/media/poster.jpg'), 'poster');
  assert.deepEqual(
    localMediaAssetErrors('<video poster="media/poster.jpg"><source src="media/tour.mp4"></video>', path.join(root, 'www'), 'www/index.html'),
    []
  );
  assert.ok(localMediaAssetErrors('<img src="media/missing.png">', path.join(root, 'www'), 'www/index.html').some(issue => issue.includes('missing local media asset')));
  assert.ok(localMediaAssetErrors('<img src="../outside.svg">', path.join(root, 'www'), 'www/index.html').some(issue => issue.includes('outside the web bundle')));

  process.stdout.write('PASS build input validation detects missing files, undersized assets, broken scripts and missing or escaping media references.\n');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
