'use strict';
const fs=require('node:fs');
const path=require('node:path');
const workflow=fs.readFileSync(path.join(__dirname,'../.github/workflows/android-debug-apk.yml'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const builder=fs.readFileSync(path.join(__dirname,'build-tour-video.py'),'utf8');
const checks=[
  ['Android workflow records a fresh tour from real app screens',workflow.includes('scripts/build-tour-video.py')&&workflow.includes('Create fresh narrated tour')&&!workflow.includes('gh release download medstock-tour-v3.9.9')],
  ['Video has longer 14-second scenes for slower explanations',builder.includes('SCENE_SECONDS = 14')],
  ['Video narration uses slower clear English speech',builder.includes('"-s", "140"')],
  ['Video remains 720p and uses slow, subtle screen movement',builder.includes('WIDTH, HEIGHT = 1280, 720')&&builder.includes('zoom+0.00012,1.04')],
  ['Compression preserves 720p dimensions',workflow.includes('-crf 26')&&workflow.includes('-pix_fmt yuv420p')&&workflow.includes('test "$video_size" = "1280x720"')],
  ['Compression preserves clear AAC audio',workflow.includes('-c:a aac -b:a 128k')&&workflow.includes('test "$audio_codec" = "aac"')],
  ['Compressed video must be smaller than the source',workflow.includes('test "$compressed_size" -lt "$original_size"')],
  ['Compressed video is copied to both app bundles',workflow.includes('cp media/medstock-app-tour.mp4 media/medstock-app-tour-poster.png www/media/')&&workflow.includes('cp media/medstock-app-tour.mp4 media/medstock-app-tour-poster.png public/media/')],
  ['App references the bundled tour video',html.includes('media/medstock-app-tour.mp4')],
  ['All eight video chapter buttons jump to their matching scenes',html.includes('data-action="video-tour-chapter"')&&[0,14,28,42,56,70,84,98].every(t=>html.includes('time:'+t+','))],
  ['Dashboard has a persistent guided-tour entry point',html.includes('data-action="start-tour">▶ Start guided tour')],
  ['Guided tour no longer opens a screen-covering modal',html.includes('tour-guide-panel')&&html.includes("panel.className='tour-guide-panel'")&&!html.includes("openModal(`<div class=\"modal-head\"><div><div class=\"tour-kicker\">${tourMode==='quick'?'Quick Tour':'Full Tour'}")],
  ['Spoken guided tour is paced slowly',html.includes('utterance.rate=.72;')]
];
let failed=0;
for(const [name,ok] of checks){process.stdout.write((ok?'PASS  ':'FAIL  ')+name+'\\n');if(!ok)failed++}
if(failed)process.exitCode=1;else process.stdout.write('All updated tour regression checks passed.\\n');
