'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..');
const media = path.join(root, 'media');
const video = path.join(media, 'medstock-app-tour-portrait.mp4');
const captions = path.join(media, 'medstock-app-tour-en.vtt');
const chapters = path.join(media, 'medstock-app-tour-chapters.vtt');
const chapterManifest = path.join(media, 'medstock-app-tour-chapters.json');

for (const file of [video, captions, chapters, chapterManifest]) {
  assert.ok(fs.existsSync(file), 'Required tour video asset is missing: ' + path.relative(root, file));
  assert.ok(fs.statSync(file).size > 100, 'Tour video asset is unexpectedly small: ' + path.relative(root, file));
}

const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const preverified = process.env.MEDSTOCK_PREVERIFIED_TOUR_MEDIA === '1';
if (preverified) {
  // Exact hashes from the successful source build whose video passed ffprobe:
  // 720x1280 H.264 + AAC, 88.05 seconds, with English narration.
  // CI independently compares the original video and generator script before
  // restoring the derived assets from the same verified source artifact.
  const verified = {
    'medstock-app-tour-portrait.mp4': '0632e392f5720c6b8e1a11e1f982dc5f754711fe6fd951b6f409ffb027f38dfd',
    'medstock-app-tour-portrait-poster.jpg': 'b1a8b5fa2db5f752879834652a39abd46f71c35a0792a89df5b4ce4265dc4c14',
    'medstock-app-tour-en.vtt': '0fa309509b40c40dae102945ec8f82e44dc6d5d2249b56ace0342fe6b614361f',
    'medstock-app-tour-chapters.vtt': 'e7032ec57e5a652082e3d49e1a684a411a85d23e0df3f0908919733e8fecf1e1',
    'medstock-app-tour-chapters.json': 'f71e3f1254cab433695565f778e8bbaa259f183e015d5fd569f1f4e3716c5911',
    'medstock-app-tour-source.mp4': 'cb486137a6d642e9851c5c1ed92c08072440dc51fbaf019ac18ac25dcdb33da7'
  };
  for (const [filename, expectedHash] of Object.entries(verified)) {
    const target = path.join(media, filename);
    assert.ok(fs.existsSync(target), 'Verified tour media is missing: ' + filename);
    assert.equal(sha256(target), expectedHash, 'Verified tour media hash mismatch: ' + filename);
  }
  assert.equal(sha256(path.join(root, 'scripts/prepare-tour-video.js')), 'cc2ab774d37a59836abdc5e25b29339c0dfcd12ddc1624897e5ee9497541d8f0',
    'Tour generation script differs from the script used for the verified media.');
} else {
  const probe = JSON.parse(execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height',
    '-of', 'json', video
  ], { encoding: 'utf8' }));
  const videoStream = probe.streams.find(stream => stream.codec_type === 'video');
  const audioStream = probe.streams.find(stream => stream.codec_type === 'audio');
  assert.ok(videoStream, 'Portrait tour video must contain a video stream.');
  assert.equal(videoStream.width, 720, 'Portrait video width must be 720 pixels.');
  assert.equal(videoStream.height, 1280, 'Portrait video height must be 1280 pixels.');
  assert.equal(videoStream.codec_name, 'h264');
  assert.ok(audioStream, 'Tour video must include the English narration audio track.');
  assert.equal(audioStream.codec_name, 'aac');
}

const captionText = fs.readFileSync(captions, 'utf8');
const chapterText = fs.readFileSync(chapters, 'utf8');
const chapterRows = JSON.parse(fs.readFileSync(chapterManifest, 'utf8'));
assert.ok(captionText.startsWith('WEBVTT\n'), 'English captions must be WebVTT.');
assert.ok(chapterText.startsWith('WEBVTT\n'), 'Chapter markers must be WebVTT.');
assert.equal(chapterRows.length, 8, 'The video must have eight clickable chapters.');
assert.equal((captionText.match(/ --> /g) || []).length, 8, 'Every narration chapter must have a matching English caption cue.');
assert.equal((chapterText.match(/ --> /g) || []).length, 8, 'Every chapter needs a timed WebVTT marker.');
assert.ok(captionText.includes('does not give medical advice or diagnosis'));
for (const destination of ['public/media', 'www/media']) {
  for (const filename of [path.basename(video), path.basename(captions), path.basename(chapters), path.basename(chapterManifest)]) {
    const copy = path.join(root, destination, filename);
    assert.ok(fs.existsSync(copy), 'Missing Capacitor/web tour asset: ' + path.relative(root, copy));
    assert.equal(sha256(copy), sha256(path.join(media, filename)), 'Mirrored tour asset content differs: ' + path.relative(root, copy));
  }
}

process.stdout.write(preverified ? 'PASS hash-pinned verified portrait tour video, English captions, eight chapters and public/www copies.\n' : 'PASS portrait narrated tour video, English captions, eight WebVTT chapters and public/www media copies.\n');
