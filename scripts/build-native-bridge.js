'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'native-bridge.js');

async function main() {
  await build({
    entryPoints: [path.join(__dirname, 'native-bridge-entry.js')],
    outfile: output,
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: ['es2020'],
    legalComments: 'none',
    minify: true,
  });

  fs.mkdirSync(path.join(root, 'www'), { recursive: true });
  fs.copyFileSync(output, path.join(root, 'www', 'native-bridge.js'));
  fs.mkdirSync(path.join(root, 'public'), { recursive: true });
  fs.copyFileSync(output, path.join(root, 'public', 'native-bridge.js'));
  console.log('Native local-notification bridge built for browser and Android web bundles.');
}

main().catch(error => {
  console.error('Could not build native notification bridge:', error);
  process.exitCode = 1;
});
