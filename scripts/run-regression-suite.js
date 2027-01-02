#!/usr/bin/env node
'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

// Keep the full test inventory, but run independent files in parallel groups.
// Tests are source-readers or isolated regression harnesses; no group mutates
// the repository, so parallel execution does not change their inputs.
const groups = [
  {
    name: 'tour-and-app-core',
    scripts: [
      'build-input-validation-regression-tests.js',
      'app-tour-regression-tests.js',
      'tour-video-regression-tests.js',
      'app-regression-tests.js',
      'date-import-regression-tests.js',
      'pin-setup-regression-tests.js',
      'source-sync-regression-tests.js'
    ]
  },
  {
    name: 'feature-parity-and-notifications',
    scripts: [
      'feature-parity-regression-tests.js',
      'native-notification-regression-tests.js',
      'reminder-settings-regression-tests.js',
      'certificate-regression-tests.js',
      'google-only-local-workspace-regression-tests.js'
    ]
  },
  {
    name: 'inventory-safety-and-versioning',
    scripts: [
      'android-backup-regression-tests.js',
      'local-inventory-encryption-regression-tests.js',
      'expired-batch-confirmation-regression-tests.js',
      'sample-data-regression-tests.js',
      'requirement-regression-tests.js',
      'release-signing-config-tests.js',
      'android-version-config-tests.js',
      'issues-13-15-regression-tests.js',
      'issues-16-18-regression-tests.js'
    ]
  },
  {
    name: 'auth-privacy-and-settings',
    scripts: [
      'mfa-regression-tests.js',
      'account-deletion-regression-tests.js',
      'legal-navigation-regression-tests.js',
      'settings-support-regression-tests.js',
      'auth-flow-regression-tests.js',
      'security-hardening-regression-tests.js',
      'password-security-regression-tests.js',
      'crash-reporting-regression-tests.js'
    ]
  },
  {
    name: 'backup-accessibility-and-deletion',
    scripts: [
      'backup-restore-regression-tests.js',
      'cloud-backup-regression-tests.js',
      'accessibility-regression-tests.js',
      'external-deletion-page-regression-tests.js'
    ]
  },
  {
    name: 'cloud-team-and-apk-alignment',
    scripts: [
      'phase1-cloud-team-regression-tests.js',
      'phase2-team-alert-regression-tests.js',
      'phase3-realtime-regression-tests.js',
      'apk-source-alignment-regression-tests.js'
    ]
  }
];

function pipeOutput(stream, destination, label) {
  let pending = '';
  stream.setEncoding('utf8');
  stream.on('data', chunk => {
    pending += chunk;
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() || '';
    for (const line of lines) destination.write('[' + label + '] ' + line + '\n');
  });
  stream.on('end', () => {
    if (pending) destination.write('[' + label + '] ' + pending + '\n');
  });
}

function runGroup(group) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, group.scripts.map(file => path.join(__dirname, file)), {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    pipeOutput(child.stdout, process.stdout, group.name);
    pipeOutput(child.stderr, process.stderr, group.name);
    child.once('error', error => resolve({ name: group.name, code: 1, error: error.message }));
    child.once('close', (code, signal) => resolve({
      name: group.name,
      code: Number.isInteger(code) ? code : 1,
      signal: signal || null
    }));
    process.stdout.write('START ' + group.name + ' (' + group.scripts.length + ' scripts)\n');
  });
}

(async () => {
  const results = await Promise.all(groups.map(runGroup));
  for (const result of results) {
    if (result.code === 0 && !result.signal) {
      process.stdout.write('PASS GROUP ' + result.name + '\n');
    } else {
      process.stderr.write('FAIL GROUP ' + result.name + ' (exit=' + result.code +
        (result.signal ? ', signal=' + result.signal : '') +
        (result.error ? ', error=' + result.error : '') + ')\n');
    }
  }
  const failed = results.filter(result => result.code !== 0 || result.signal);
  if (failed.length) {
    process.stderr.write(failed.length + ' of ' + groups.length + ' regression groups failed.\n');
    process.exitCode = 1;
  } else {
    process.stdout.write('PASS ALL ' + groups.length + ' parallel regression groups.\n');
  }
})().catch(error => {
  process.stderr.write((error.stack || error.message || String(error)) + '\n');
  process.exitCode = 1;
});
