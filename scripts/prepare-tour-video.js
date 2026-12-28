#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const mediaDir = path.join(root, 'media');
const sourceCandidates = [
  path.join(mediaDir, 'medstock-app-tour-source.mp4'),
  path.join(mediaDir, 'medstock-app-tour.mp4')
];
const source = sourceCandidates.find(file => fs.existsSync(file) && fs.statSync(file).size > 100000);
const output = path.join(mediaDir, 'medstock-app-tour-portrait.mp4');
const poster = path.join(mediaDir, 'medstock-app-tour-portrait-poster.jpg');
const captionsPath = path.join(mediaDir, 'medstock-app-tour-en.vtt');
const chaptersPath = path.join(mediaDir, 'medstock-app-tour-chapters.vtt');
const manifestPath = path.join(mediaDir, 'medstock-app-tour-chapters.json');

const chapters = [
  { title: 'Dashboard overview', start: 0, text: 'Welcome to MedStock Alert. This tour shows how to review inventory, monitor expiry alerts, record stock activity, and manage organisation settings.' },
  { title: 'Batch-wise inventory', start: 15, text: 'Search by medicine, batch, manufacturer, or supplier. Check quantities and expiry dates before recording a stock change.' },
  { title: 'Stock history', start: 26, text: 'Stock History logs receipts, issues, returns, and adjustments. Review entries to trace stock movement.' },
  { title: 'Expiry alerts', start: 36, text: 'Expiry alerts highlight batches nearing expiry. Check each batch and follow your organisation procedures.' },
  { title: 'Discarded history', start: 46, text: 'Discarded History records removed stock, including the batch, quantity, date, and reason.' },
  { title: 'Reports and analytics', start: 56, text: 'Reports summarise stock value, product counts, and quantities by unit. Export only when permitted.' },
  { title: 'Device reminders and backups', start: 66, text: 'Settings manages organisation details, reminders, backups, and the app lock. Store exports securely.' },
  { title: 'Google-only cloud access', start: 77, text: 'Google sign-in opens your invited organisation workspace. MedStock Alert tracks stock; it does not give medical advice or diagnosis.' }
];

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    ...options
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(command + ' failed (' + result.status + '):\n' + (result.stderr || result.stdout || 'No diagnostic output'));
  }
  return result.stdout.trim();
}

function probeDuration(file) {
  return Number(run('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1', file
  ]));
}

function timestamp(seconds) {
  const milliseconds = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(milliseconds / 3600000);
  const minutes = Math.floor((milliseconds % 3600000) / 60000);
  const wholeSeconds = Math.floor((milliseconds % 60000) / 1000);
  const ms = milliseconds % 1000;
  return String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0') + ':' +
    String(wholeSeconds).padStart(2, '0') + '.' + String(ms).padStart(3, '0');
}

function ensureCommand(command, args = ['--version']) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.error || result.status !== 0) throw new Error('Required video build command is unavailable: ' + command);
}

function copyToWebRoots(filename) {
  for (const destination of ['public/media', 'www/media']) {
    const targetDir = path.join(root, destination);
    fs.mkdirSync(targetDir, { recursive: true });
    fs.copyFileSync(path.join(mediaDir, filename), path.join(targetDir, filename));
  }
}

function main() {
  if (!source) throw new Error('Missing source tour video. Restore media/medstock-app-tour-source.mp4 from a previous successful APK before preparing the portrait video.');
  ensureCommand('ffmpeg', ['-version']);
  ensureCommand('ffprobe', ['-version']);
  ensureCommand('espeak', ['--version']);

  const videoDuration = probeDuration(source);
  if (!Number.isFinite(videoDuration) || videoDuration < 80) {
    throw new Error('The source tour video is unexpectedly short (' + videoDuration + ' seconds).');
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'medstock-tour-video-'));
  try {
    const audioFiles = [];
    const captionCues = [];
    const concatInputs = ['-y', '-f', 'lavfi', '-t', videoDuration.toFixed(3), '-i', 'anullsrc=r=22050:cl=mono'];

    chapters.forEach((chapter, index) => {
      const audioFile = path.join(tempDir, 'chapter-' + (index + 1) + '.wav');
      run('espeak', ['-v', 'en-us', '-s', '135', '-p', '48', '-a', '170', '-w', audioFile, chapter.text]);
      const speechDuration = probeDuration(audioFile);
      const nextStart = index + 1 < chapters.length ? chapters[index + 1].start : videoDuration;
      const available = nextStart - chapter.start;
      if (speechDuration > available - 0.25) {
        throw new Error('Tour narration for "' + chapter.title + '" is too long (' + speechDuration.toFixed(2) + 's) for its ' + available + 's chapter slot.');
      }
      audioFiles.push({ file: audioFile, start: chapter.start, speechDuration });
      concatInputs.push('-i', audioFile);
      captionCues.push({
        start: chapter.start,
        end: Math.min(nextStart, chapter.start + speechDuration + 0.35),
        text: chapter.text
      });
    });

    const mixParts = audioFiles.map((item, index) =>
      '[' + (index + 1) + ':a]adelay=' + Math.round(item.start * 1000) + '|' + Math.round(item.start * 1000) + '[voice' + index + ']'
    );
    const mixLabels = audioFiles.map((_, index) => '[voice' + index + ']').join('');
    const filter = mixParts.join(';') + ';[0:a]' + mixLabels + 'amix=inputs=' + (audioFiles.length + 1) + ':duration=first:normalize=0,volume=1.35[aout]';
    const narrationFile = path.join(tempDir, 'narration.wav');
    run('ffmpeg', [
      ...concatInputs,
      '-filter_complex', filter,
      '-map', '[aout]', '-t', videoDuration.toFixed(3),
      '-ac', '1', '-ar', '22050', '-c:a', 'pcm_s16le', narrationFile
    ]);

    const videoFilter = [
      '[0:v]split=2[backgroundSource][foregroundSource]',
      '[backgroundSource]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,gblur=sigma=28,eq=brightness=-0.16:saturation=0.68[background]',
      '[foregroundSource]scale=720:404:force_original_aspect_ratio=decrease,pad=720:404:(ow-iw)/2:(oh-ih)/2:color=black[foreground]',
      '[background][foreground]overlay=(W-w)/2:(H-h)/2,format=yuv420p[portrait]'
    ].join(';');
    run('ffmpeg', [
      '-y', '-i', source, '-i', narrationFile,
      '-filter_complex', videoFilter,
      '-map', '[portrait]', '-map', '1:a:0',
      '-t', videoDuration.toFixed(3), '-r', '24',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '27',
      '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k',
      '-movflags', '+faststart', output
    ]);

    const actualDuration = probeDuration(output);
    const captions = ['WEBVTT', ''];
    captionCues.forEach((cue, index) => {
      captions.push(String(index + 1), timestamp(cue.start) + ' --> ' + timestamp(cue.end), cue.text, '');
    });
    fs.writeFileSync(captionsPath, captions.join('\n'), 'utf8');

    const chapterVtt = ['WEBVTT', ''];
    chapters.forEach((chapter, index) => {
      const end = index + 1 < chapters.length ? chapters[index + 1].start : actualDuration;
      chapterVtt.push(String(index + 1), timestamp(chapter.start) + ' --> ' + timestamp(end), chapter.title, '');
    });
    fs.writeFileSync(chaptersPath, chapterVtt.join('\n'), 'utf8');
    fs.writeFileSync(manifestPath, JSON.stringify(chapters.map(({ title, start }) => ({ title, start })), null, 2) + '\n', 'utf8');

    run('ffmpeg', ['-y', '-ss', '3', '-i', output, '-frames:v', '1', '-q:v', '2', poster]);
    for (const filename of [path.basename(output), path.basename(poster), path.basename(captionsPath), path.basename(chaptersPath), path.basename(manifestPath)]) {
      copyToWebRoots(filename);
    }
    console.log('PASS portrait tour video: ' + actualDuration.toFixed(2) + ' seconds, 720x1280, English narration and caption/chapter tracks.');
    console.log('Chapters: ' + chapters.map(chapter => chapter.title).join(' | '));
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(error.message || error);
  process.exitCode = 1;
}
