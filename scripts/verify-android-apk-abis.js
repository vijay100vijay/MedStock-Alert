'use strict';
const fs = require('node:fs');
const cp = require('node:child_process');
const apk = process.argv[2];
const variant = process.argv[3];
if (!apk || !variant) throw new Error('Usage: node verify-android-apk-abis.js <apk> <debug|release>');
const entries = cp.execFileSync('unzip', ['-Z1', apk], { encoding: 'utf8' }).split(/\\r?\\n/);
const abis = [...new Set(entries.map(x => x.match(/^lib\\/([^/]+)\\//)?.[1]).filter(Boolean))].sort();
const arm = ['arm64-v8a', 'armeabi-v7a'];
for (const abi of arm) if (!abis.includes(abi)) throw new Error(variant + ' APK missing required ABI ' + abi + '; found: ' + abis.join(', '));
if (variant === 'release') {
  if (abis.some(x => x === 'x86' || x === 'x86_64')) throw new Error('Release APK contains emulator ABI: ' + abis.join(', '));
  if (abis.some(x => !arm.includes(x))) throw new Error('Release APK contains unexpected ABI: ' + abis.join(', '));
} else if (variant === 'debug') {
  for (const abi of ['x86', 'x86_64']) if (!abis.includes(abi)) throw new Error('Debug APK must retain emulator ABI ' + abi + '; found: ' + abis.join(', '));
}
console.log('PASS  ' + variant + ' APK ABIs: ' + abis.join(', '));
