'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');

const root = path.resolve(__dirname, '..');
const expectedVersion = '2.121.0';
let packageDirectory = path.dirname(require.resolve('@supabase/supabase-js'));
let packageJson;
while (packageDirectory !== path.dirname(packageDirectory)) {
  const candidate = path.join(packageDirectory, 'package.json');
  if (fs.existsSync(candidate)) {
    const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
    if (parsed.name === '@supabase/supabase-js') { packageJson = parsed; break; }
  }
  packageDirectory = path.dirname(packageDirectory);
}
if (!packageJson || packageJson.version !== expectedVersion) {
  throw new Error('Expected @supabase/supabase-js ' + expectedVersion + ', found ' + packageJson.version + '.');
}

async function main() {
  const outputs = [
    path.join(root, 'vendor', 'supabase.min.js'),
    path.join(root, 'www', 'vendor', 'supabase.min.js'),
    path.join(root, 'public', 'vendor', 'supabase.min.js')
  ];
  const primary = outputs[0];
  fs.mkdirSync(path.dirname(primary), { recursive: true });
  await build({
    entryPoints: [require.resolve('@supabase/supabase-js')],
    outfile: primary,
    bundle: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'supabase',
    target: ['es2020'],
    legalComments: 'none',
    minify: true
  });
  for (const destination of outputs.slice(1)) {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(primary, destination);
  }
  const size = fs.statSync(primary).size;
  if (size < 10000) throw new Error('Bundled Supabase browser SDK is unexpectedly small.');
  console.log('Bundled @supabase/supabase-js ' + expectedVersion + ' locally (' + size + ' bytes) into vendor/, www/vendor/ and public/vendor/.');
}

main().catch(error => {
  console.error('Could not bundle the local Supabase browser SDK:', error);
  process.exitCode = 1;
});
