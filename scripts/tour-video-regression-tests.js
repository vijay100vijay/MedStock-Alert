'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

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
    assert.equal(fs.statSync(copy).size, fs.statSync(path.join(media, filename)).size, 'Mirrored tour asset size differs: ' + path.relative(root, copy));
  }
}

process.stdout.write('PASS portrait narrated tour video, English captions, eight WebVTT chapters and public/www media copies.\n');
