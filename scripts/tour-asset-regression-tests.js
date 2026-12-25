'use strict';
const fs=require('node:fs');
const path=require('node:path');
const workflow=fs.readFileSync(path.join(__dirname,'../.github/workflows/android-debug-apk.yml'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const checks=[
  ['Tour video is restored from the versioned source asset',workflow.includes('gh release download medstock-tour-v3.9.9')&&workflow.includes('medstock-app-tour.mp4')],
  ['Compression preserves 720p dimensions',workflow.includes('-crf 26')&&workflow.includes('-pix_fmt yuv420p')&&workflow.includes('test "$video_size" = "1280x720"')],
  ['Compression preserves clear AAC audio',workflow.includes('-c:a aac -b:a 128k')&&workflow.includes('test "$audio_codec" = "aac"')],
  ['Compressed output must be smaller than the source',workflow.includes('test "$compressed_size" -lt "$original_size"')],
  ['Compressed video is copied to both app bundles',workflow.includes('cp media/medstock-app-tour.mp4 media/medstock-app-tour-poster.png www/media/')&&workflow.includes('cp media/medstock-app-tour.mp4 media/medstock-app-tour-poster.png public/media/')],
  ['App references the bundled tour video',html.includes('media/medstock-app-tour.mp4')]
];
let failed=0;
for(const [name,ok] of checks){process.stdout.write((ok?'PASS  ':'FAIL  ')+name+'\\n');if(!ok)failed++}
if(failed)process.exitCode=1;else process.stdout.write('All tour asset regression checks passed.\\n');
