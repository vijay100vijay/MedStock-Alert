'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script>/gi)];
for (let index = 0; index < scripts.length; index += 1) {
  const attributes = scripts[index][1] || '';
  if (/\\bsrc\\s*=/.test(attributes)) continue;
  const digest = createHash('sha256').update(scripts[index][2], 'utf8').digest('base64');
  console.log('Inline script #' + (index + 1) + ': sha256-' + digest + ' (' + scripts[index][2].length + ' characters)');
}
