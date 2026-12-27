'use strict';

const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const script = path.join(__dirname, 'build-tour-video.py');
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

const result = spawnSync(python, [script], {
  cwd: root,
  stdio: 'inherit',
  env: process.env
});

if (result.error) {
  console.error('Could not start the Watch Tour builder:', result.error.message);
  process.exitCode = 1;
} else if (result.status !== 0) {
  process.exitCode = result.status || 1;
}
