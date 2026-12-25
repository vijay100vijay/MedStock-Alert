'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

const supabasePackage = require(path.join(root, 'node_modules/@supabase/supabase-js/package.json'));
const xlsxPackage = require(path.join(root, 'node_modules/xlsx/package.json'));
if (supabasePackage.version !== '2.121.0') {
  throw new Error('Expected @supabase/supabase-js 2.121.0; found ' + supabasePackage.version);
}
if (xlsxPackage.version !== '0.20.3') {
  throw new Error('Expected official SheetJS 0.20.3; found ' + xlsxPackage.version);
}

const esbuild = require(path.join(root, 'node_modules/esbuild'));
const vendorDir = path.join(root, 'vendor');
fs.mkdirSync(vendorDir, { recursive: true });
const supabaseEntry = [
  "import { createClient } from '@supabase/supabase-js';",
  "window.supabase = Object.assign(window.supabase || {}, { createClient });"
].join('\n');

esbuild.buildSync({
  stdin: {
    contents: supabaseEntry,
    resolveDir: root,
    sourcefile: 'supabase-browser-entry.js',
    loader: 'js'
  },
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: ['es2020'],
  outfile: path.join(vendorDir, 'supabase.js'),
  legalComments: 'eof'
});

const xlsxSource = path.join(root, 'node_modules/xlsx/dist/xlsx.full.min.js');
if (!fs.existsSync(xlsxSource) || fs.statSync(xlsxSource).size < 10000) {
  throw new Error('The official SheetJS 0.20.3 standalone browser build was not found.');
}
fs.copyFileSync(xlsxSource, path.join(vendorDir, 'xlsx.full.min.js'));

for (const destination of ['public/vendor', 'www/vendor']) {
  const dir = path.join(root, destination);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(vendorDir, 'supabase.js'), path.join(dir, 'supabase.js'));
  fs.copyFileSync(path.join(vendorDir, 'xlsx.full.min.js'), path.join(dir, 'xlsx.full.min.js'));
}

console.log(
  'Bundled @supabase/supabase-js ' + supabasePackage.version +
  ' and SheetJS ' + xlsxPackage.version +
  ' into vendor/, public/vendor/ and www/vendor/.'
);
