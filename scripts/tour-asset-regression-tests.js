'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const builder = fs.readFileSync(path.join(__dirname, 'build-tour-video.py'), 'utf8');
const nodeBuilder = fs.readFileSync(path.join(__dirname, 'build-tour-video.js'), 'utf8');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const tourWorkflow = fs.readFileSync(path.join(root, '.github/workflows/watch-tour-assets.yml'), 'utf8');
const androidWorkflow = fs.readFileSync(path.join(root, '.github/workflows/android-debug-apk.yml'), 'utf8');

const required = [
  'Sign-in and secure access','Dashboard overview','Add stock and batch details','Live batch inventory',
  'Dispatch and stock returns','Stock history ledger','Discarded history and audit trail','Expiry alerts and watchlist',
  'Notification centre','Equipment care','Reports and analytics','Settings and app PIN','Backup and restore',
  'Excel import and export'
];
const assets = [
  'medstock-app-tour.mp4',
  'medstock-app-tour-poster.png',
  'medstock-app-tour-captions.vtt',
  'medstock-app-tour-chapters.json'
];
const serviceWorkers = ['service-worker.js','public/service-worker.js','www/service-worker.js']
  .map(file=>fs.readFileSync(path.join(root,file),'utf8'));

const checks = [
  ['Video builder captures real mobile Chromium app screens',builder.includes('is_mobile=True')&&builder.includes('VIEWPORT_WIDTH,VIEWPORT_HEIGHT=432,864')&&builder.includes('page.screenshot')],
  ['The recording uses the required portrait phone format',builder.includes('WIDTH,HEIGHT=720,1600')&&builder.includes('SCREEN_HEIGHT=1440')],
  ['The walkthrough uses sample-only inventory and marks demo movements',builder.includes('create_sample_inventory(page)')&&builder.includes('tour-sample-dispatch')&&builder.includes("sampleTag:'medstock-demo'")],
  ['All 14 requested app topics are recorded in order',required.every(title=>builder.includes('"title":"'+title+'"'))],
  ['Dispatch and return chapters use a sample dispatch',builder.includes('select_option("dispatched")')&&builder.includes('select_option("returned")')&&builder.includes("type:'dispatched'")],
  ['Narrated shots highlight the actual app control being explained',builder.includes('locate_target(page,selector)')&&builder.includes('make_portrait_frame(screenshot,box,chapter_index')],
  ['English narration rate is fixed and repeatable',builder.includes('SPEECH_RATE=116')&&builder.includes('str(SPEECH_RATE)')],
  ['Captions and timed chapter metadata are generated',builder.includes('medstock-app-tour-captions.vtt')&&builder.includes('caption_cues.append')&&builder.includes('medstock-app-tour-chapters.json')&&builder.includes('chapter_metadata.append')],
  ['The builder writes the assets to root, www and public',builder.includes('for folder in (ROOT,ROOT/"www",ROOT/"public")')],
  ['Node build command invokes the same maintained Python builder',nodeBuilder.includes('build-tour-video.py')&&nodeBuilder.includes('spawnSync')&&packageJson.scripts?.['build:watch-tour']==='node scripts/build-tour-video.js'],
  ['Dedicated asset workflow pins a matching Python Playwright version',tourWorkflow.includes('playwright==1.58.0')&&tourWorkflow.includes('Pillow==11.1.0')&&tourWorkflow.includes('python-version: "3.12"')],
  ['Dedicated asset workflow installs FFmpeg, narration and DejaVu fonts',tourWorkflow.includes('ffmpeg')&&tourWorkflow.includes('espeak')&&tourWorkflow.includes('fonts-dejavu-core')],
  ['Dedicated workflow persists generated assets to the repository',tourWorkflow.includes('contents: write')&&tourWorkflow.includes('git push origin "HEAD:${GITHUB_REF_NAME}"')],
  ['Android build validates committed assets rather than rebuilding the video',androidWorkflow.includes('Verify committed offline Watch Tour assets')&&!androidWorkflow.includes('.venv-tour/bin/python scripts/build-tour-video.py')],
  ['Offline player includes poster, captions, chapters, replay and speed controls',html.includes('poster="media/medstock-app-tour-poster.png"')&&html.includes('<track kind="captions"')&&html.includes('medstock-app-tour-chapters.json')&&html.includes('data-action="video-tour-replay"')&&html.includes('medstockTourSpeed')],
  ['Chapter navigation seeks to the chapter timestamp and plays it',html.includes('data-action="video-tour-chapter"')&&html.includes('player.currentTime=target')&&html.includes('player.play().catch')],
  ['Watch Tour has visible 10-second backward and forward skip controls',html.includes('data-action="video-tour-back-10"')&&html.includes('data-action="video-tour-forward-10"')&&html.includes('aria-label="Go back 10 seconds"')&&html.includes('aria-label="Skip forward 10 seconds"')],
  ['10-second seeking is clamped to the video start and end',html.includes('function skipVideoTour(seconds)')&&html.includes('Math.min(duration,Math.max(0,(Number(player.currentTime)||0)+offset))')&&html.includes("if(!Number.isFinite(offset))return")],
  ['The current chapter is highlighted during playback',html.includes('function updateVideoTourChapter()')&&html.includes("button.classList.toggle('active',active)")],
  ['Player layout is portrait with a chapter list beneath it',html.includes('aspect-ratio:9/20')&&html.includes('id="tourChapterList"')],
  ['All three service workers use the same optional Watch Tour cache logic',serviceWorkers.every(sw=>sw===serviceWorkers[0])&&serviceWorkers[0].includes('Promise.allSettled(OPTIONAL_OFFLINE_FILES.map(file=>cache.add(file)))')],
  ['Core offline files remain required while Watch Tour assets are optional',serviceWorkers[0].includes('cache.addAll(CORE_FILES)')&&serviceWorkers[0].includes('OPTIONAL_OFFLINE_FILES')]
];

let failed=0;
for(const [name,ok] of checks){
  process.stdout.write((ok?'PASS  ':'FAIL  ')+name+'\n');
  if(!ok)failed++;
}

const media=path.join(root,'media');
if(!fs.existsSync(media)||!fs.statSync(media).isDirectory()){
  process.stderr.write('FAIL  Generated media/ folder is missing. Run npm run build:watch-tour.\n');
  failed++;
}
for(const name of assets){
  const source=path.join(media,name);
  const valid=fs.existsSync(source)&&fs.statSync(source).isFile()&&fs.statSync(source).size>(name.endsWith('.mp4')?10000:100);
  process.stdout.write((valid?'PASS  ':'FAIL  ')+'Generated Watch Tour asset exists: media/'+name+'\n');
  if(!valid)failed++;
  if(valid){
    for(const folder of ['www','public']){
      const destination=path.join(root,folder,'media',name);
      const copied=fs.existsSync(destination)&&fs.statSync(destination).isFile()&&fs.statSync(destination).size===fs.statSync(source).size;
      process.stdout.write((copied?'PASS  ':'FAIL  ')+folder+'/media contains '+name+'\n');
      if(!copied)failed++;
    }
  }
}

const chapterPath=path.join(media,'medstock-app-tour-chapters.json');
if(fs.existsSync(chapterPath)){
  try{
    const metadata=JSON.parse(fs.readFileSync(chapterPath,'utf8'));
    const valid=metadata.chapters?.length===14&&required.every((title,index)=>metadata.chapters[index]?.title===title)&&metadata.speech_words_per_minute===116&&Number(metadata.duration_seconds)>30;
    process.stdout.write((valid?'PASS  ':'FAIL  ')+'Chapter metadata contains 14 ordered topics and the recording duration\n');
    if(!valid)failed++;
    const starts=metadata.chapters.map(chapter=>Number(chapter.time));
    const ends=metadata.chapters.map(chapter=>Number(chapter.end));
    const ordered=starts.every((value,index)=>Number.isFinite(value)&&(index===0?value===0:value>starts[index-1]))&&ends.every((value,index)=>Number.isFinite(value)&&value>starts[index]&&(index===0||value<=starts[index+1]||index===ends.length-1));
    process.stdout.write((ordered?'PASS  ':'FAIL  ')+'Chapter timestamps are increasing and have valid boundaries\n');
    if(!ordered)failed++;
  }catch(error){
    process.stdout.write('FAIL  Chapter metadata JSON parses\n');
    failed++;
  }
}

const captionsPath=path.join(media,'medstock-app-tour-captions.vtt');
if(fs.existsSync(captionsPath)){
  const captions=fs.readFileSync(captionsPath,'utf8');
  const cueCount=(captions.match(/ --> /g)||[]).length;
  const valid=captions.startsWith('WEBVTT')&&cueCount>=35;
  process.stdout.write((valid?'PASS  ':'FAIL  ')+'WebVTT captions contain the narrated shots ('+cueCount+' cues)\n');
  if(!valid)failed++;
}

const videoPath=path.join(media,'medstock-app-tour.mp4');
if(fs.existsSync(videoPath)&&fs.statSync(videoPath).size>10000){
  try{
    const probe=JSON.parse(execFileSync('ffprobe',[
      '-v','error','-show_entries','format=duration:stream=codec_type,codec_name,width,height',
      '-of','json',videoPath
    ],{encoding:'utf8'}));
    const video=probe.streams?.find(stream=>stream.codec_type==='video');
    const audio=probe.streams?.find(stream=>stream.codec_type==='audio');
    const valid=video?.codec_name==='h264'&&video.width===720&&video.height===1600&&audio?.codec_name==='aac'&&Number(probe.format?.duration)>30;
    process.stdout.write((valid?'PASS  ':'FAIL  ')+'MP4 has H.264 portrait video, AAC narration and a valid duration\n');
    if(!valid)failed++;
  }catch(error){
    process.stdout.write('FAIL  MP4 can be inspected by ffprobe: '+error.message+'\n');
    failed++;
  }
}

if(failed){
  process.stderr.write(failed+' Watch Tour check(s) failed.\n');
  process.exitCode=1;
}else{
  process.stdout.write('All Watch Tour asset and packaging checks passed.\n');
}
