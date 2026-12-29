'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function requiredFileErrors(root, entries) {
  const errors = [];
  for (const entry of entries) {
    const relative = typeof entry === 'string' ? entry : entry.path;
    const minimumBytes = typeof entry === 'string' ? 1 : (entry.minimumBytes || 1);
    const fullPath = path.resolve(root, relative);
    let stat;
    try { stat = fs.statSync(fullPath); }
    catch (_) {
      errors.push('Missing required build file: ' + relative);
      continue;
    }
    if (!stat.isFile()) errors.push('Required build path is not a file: ' + relative);
    else if (stat.size < minimumBytes) errors.push('Required build file is empty or incomplete: ' + relative + ' (minimum ' + minimumBytes + ' bytes).');
  }
  return errors;
}

function javascriptSyntaxError(source, filename) {
  try {
    new vm.Script(source, { filename });
    return null;
  } catch (error) {
    return filename + ' has a JavaScript syntax error: ' + error.message;
  }
}

function javascriptTreeErrors(root, entries) {
  const errors = [];
  function visit(relative) {
    const fullPath = path.resolve(root, relative);
    if (!fs.existsSync(fullPath)) {
      errors.push('Missing JavaScript source path: ' + relative);
      return;
    }
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(fullPath).sort()) visit(path.join(relative, name));
      return;
    }
    if (!stat.isFile() || !/\.js$/i.test(relative)) return;
    const source = fs.readFileSync(fullPath, 'utf8');
    // ESM bridge entry is parsed and bundled by esbuild in the build pipeline.
    if (/^\\s*(?:import|export)\\s/m.test(source)) return;
    const issue = javascriptSyntaxError(source, relative);
    if (issue) errors.push(issue);
  }
  for (const relative of entries) visit(relative);
  return errors;
}

function htmlScriptErrors(html, baseDirectory, htmlLabel) {
  const errors = [];
  const tags = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let match;
  let index = 0;
  while ((match = tags.exec(html))) {
    index += 1;
    const attributes = match[1] || '';
    const sourceMatch = attributes.match(/\bsrc\s*=\s*(["'])(.*?)\1/i);
    const typeMatch = attributes.match(/\btype\s*=\s*(["'])(.*?)\1/i);
    const scriptType = typeMatch ? typeMatch[2].toLowerCase() : '';
    if (scriptType && !['text/javascript', 'application/javascript', 'text/ecmascript', 'application/ecmascript', 'module'].includes(scriptType)) continue;
    if (!sourceMatch) {
      const code = match[2] || '';
      if (code.trim()) {
        const issue = javascriptSyntaxError(code, htmlLabel + ':inline-script-' + index);
        if (issue) errors.push(issue);
      }
      continue;
    }

    const source = sourceMatch[2].trim();
    if (!source || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(source)) continue;
    const relative = source.split(/[?#]/, 1)[0].replace(/^\/+/, '');
    const fullPath = path.resolve(baseDirectory, relative);
    const base = path.resolve(baseDirectory) + path.sep;
    if (fullPath !== path.resolve(baseDirectory) && !fullPath.startsWith(base)) {
      errors.push(htmlLabel + ' references a local script outside the web bundle: ' + source);
      continue;
    }
    let contents;
    try { contents = fs.readFileSync(fullPath, 'utf8'); }
    catch (_) {
      errors.push(htmlLabel + ' references a missing local script: ' + source);
      continue;
    }
    if (!fs.statSync(fullPath).isFile()) {
      errors.push(htmlLabel + ' references a local script path that is not a file: ' + source);
      continue;
    }
    const issue = javascriptSyntaxError(contents, path.relative(baseDirectory, fullPath));
    if (issue) errors.push(issue);
  }
  return errors;
}


function localMediaAssetErrors(html, baseDirectory, htmlLabel) {
  const errors = [];
  const mediaExtension = /\.(?:mp4|webm|mov|m4v|mp3|m4a|wav|png|jpe?g|webp|gif|svg|vtt|woff2?|ttf|otf)$/i;
  const base = path.resolve(baseDirectory);
  const prefix = base + path.sep;

  function validate(reference) {
    const source = String(reference || '').trim();
    if (!source || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(source)) return;
    const relative = source.split(/[?#]/, 1)[0].replace(/^\/+/, '');
    if (!mediaExtension.test(relative)) return;
    const target = path.resolve(base, relative);
    if (target !== base && !target.startsWith(prefix)) {
      errors.push(htmlLabel + ' references a local media asset outside the web bundle: ' + source);
      return;
    }
    let stat;
    try { stat = fs.statSync(target); }
    catch (_) {
      errors.push(htmlLabel + ' references a missing local media asset: ' + source);
      return;
    }
    if (!stat.isFile()) errors.push(htmlLabel + ' references a local media path that is not a file: ' + source);
    else if (stat.size < 1) errors.push(htmlLabel + ' references an empty local media asset: ' + source);
  }

  const attributes = /\b(?:src|poster|href)\s*=\s*(["'])(.*?)\1/gi;
  let match;
  while ((match = attributes.exec(html))) validate(match[2]);

  const cssUrls = /url\(\s*(?:(["'])(.*?)\1|([^)]*?))\s*\)/gi;
  while ((match = cssUrls.exec(html))) validate(match[2] || match[3]);

  return errors;
}

module.exports = { requiredFileErrors, javascriptSyntaxError, javascriptTreeErrors, htmlScriptErrors, localMediaAssetErrors };
