'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const sourcePath = path.join(root, 'index.html');
const html = fs.readFileSync(sourcePath, 'utf8');

function collectInlineScriptHashes(document, fileName) {
  const matches = [...document.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script>/gi)];
  const hashes = [];
  for (const match of matches) {
    const attributes = match[1] || '';
    if (/\\bsrc\\s*=/.test(attributes)) continue;
    const type = attributes.match(/\\btype\\s*=\\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    if (type && !['text/javascript', 'application/javascript', 'module'].includes(type)) continue;
    hashes.push(createHash('sha256').update(match[2], 'utf8').digest('base64'));
  }
  if (!hashes.length) throw new Error(fileName + ' has no executable inline scripts to authorize.');
  return [...new Set(hashes)].sort();
}

function updateScriptSourceDirective(document, hashes, fileName) {
  const meta = document.match(/<meta\\s+http-equiv=["']Content-Security-Policy["']\\s+content=["']([^"']*)["']\\s*\\/?\\s*>/i);
  if (!meta) throw new Error(fileName + ' does not contain a Content-Security-Policy meta tag.');
  const directives = meta[1].split(';').map(item => item.trim()).filter(Boolean);
  const index = directives.findIndex(item => /^script-src\\s/i.test(item));
  if (index < 0) throw new Error(fileName + ' does not contain a script-src directive.');
  const parts = directives[index].split(/\\s+/);
  const directive = parts.shift();
  const sources = parts.filter(item => !/^'sha256-[^']+'$/i.test(item));
  for (const hash of hashes) sources.push("'sha256-" + hash + "'");
  directives[index] = [directive, ...new Set(sources)].join(' ');
  const newMeta = meta[0].replace(meta[1], directives.join('; '));
  return document.replace(meta[0], newMeta);
}

const hashes = collectInlineScriptHashes(html, 'index.html');
const updated = updateScriptSourceDirective(html, hashes, 'index.html');
for (const relativePath of ['index.html', 'www/index.html', 'public/index.html']) {
  const destination = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, updated, 'utf8');
}
process.stdout.write('Updated CSP SHA-256 hashes for ' + hashes.length + ' inline script(s) in index.html, www/index.html and public/index.html.\\n');
