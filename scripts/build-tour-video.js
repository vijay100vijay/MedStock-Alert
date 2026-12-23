'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const sourceDir = path.join(root, 'media');
const outputRelative = path.join('media', 'medstock-app-tour.mp4');
const partPattern = /^medstock-tour\\.part-(\\d{2})\\.b64$/;

function main() {
  if (!fs.existsSync(sourceDir)) {
    throw new Error('The tour video source folder is missing.');
  }

  const parts = fs.readdirSync(sourceDir)
    .map(name => ({ name, match: name.match(partPattern) }))
    .filter(item => item.match)
    .sort((a, b) => Number(a.match[1]) - Number(b.match[1]));

  if (parts.length < 2) {
    throw new Error('Tour video source parts are incomplete. Restore all media/medstock-tour.part-NN.b64 files.');
  }

  const encoded = parts.map(item => fs.readFileSync(path.join(sourceDir, item.name), 'utf8').trim()).join('');
  if (!encoded || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new Error('Tour video source data is not valid Base64.');
  }

  const video = Buffer.from(encoded, 'base64');
  if (video.length < 100000 || video.subarray(4, 8).toString('ascii') !== 'ftyp') {
    throw new Error('The generated tour video is incomplete or is not an MP4 file.');
  }

  for (const folder of ['www', 'public']) {
    const destination = path.join(root, folder, outputRelative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, video);
    console.log('Created ' + path.relative(root, destination) + ' (' + video.length.toLocaleString('en-IN') + ' bytes).');
  }
}

try {
  main();
} catch (error) {
  console.error('Tour video build failed:', error.message || error);
  process.exitCode = 1;
}
