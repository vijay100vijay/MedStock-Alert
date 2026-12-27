'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const workflow=fs.readFileSync(path.join(root,'.github/workflows/android-debug-apk.yml'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const builder=fs.readFileSync(path.join(__dirname,'build-tour-video.py'),'utf8');
const required=[
 'Sign-in and secure access','Dashboard overview','Add stock and batch details','Live batch inventory',
 'Dispatch and stock returns','Stock history ledger','Discarded history and audit trail','Expiry alerts and watchlist',
 'Notification centre','Equipment care','Reports and analytics','Settings and app PIN','Backup and restore','Excel import and export'
];
const checks=[
 ['Video builder captures the current app in a real mobile Chromium viewport',builder.includes('is_mobile=True')&&builder.includes('VIEWPORT_WIDTH,VIEWPORT_HEIGHT=432,864')&&builder.includes('page.screenshot')],
 ['The recording is portrait phone format',builder.includes('WIDTH,HEIGHT=720,1600')&&builder.includes('SCREEN_HEIGHT=1440')],
 ['Video uses sample inventory only and tags demo transactions',builder.includes('create_sample_inventory(page)')&&builder.includes('tour-sample-dispatch')&&builder.includes("sampleTag:'medstock-demo'")],
 ['Sign-in and all requested app sections are recorded',required.every(item=>builder.includes('"title":"'+item+'"'))],
 ['Dispatch and return are shown using an outstanding sample dispatch',builder.includes('select_option("dispatched")')&&builder.includes('select_option("returned")')&&builder.includes("type:'dispatched'")],
 ['Every narrated shot highlights the explained real app control',builder.includes('locate_target(page,selector)')&&builder.includes('make_portrait_frame(screenshot,box,chapter_index')],
 ['English narration is paced at 116 words per minute',builder.includes('SPEECH_RATE=116')&&builder.includes('str(SPEECH_RATE)')],
 ['Captions are burned into the video and also written as WebVTT',builder.includes('panel.multiline_text')&&builder.includes('medstock-app-tour-captions.vtt')&&builder.includes('caption_cues.append')],
 ['Exact chapter timestamps are generated from the audio timeline',builder.includes('medstock-app-tour-chapters.json')&&builder.includes('chapter_metadata.append')],
 ['Sections pause after the narration',builder.includes('CHAPTER_PAUSE=1.25')&&builder.includes('SENTENCE_PAUSE=0.32')],
 ['MP4, poster, captions and chapter metadata are copied into both app bundles',builder.includes('medstock-app-tour-captions.vtt')&&builder.includes('medstock-app-tour-chapters.json')&&builder.includes('ROOT/"www"')&&builder.includes('ROOT/"public"')],
 ['Python and Node Playwright versions are compatible and available',workflow.includes('playwright@1.58.0')&&workflow.includes('playwright==1.58.0')&&!workflow.includes('1.58.2')],
 ['Offline player includes captions, chapter loading, replay and speed control',html.includes('<track kind="captions"')&&html.includes('medstock-app-tour-chapters.json')&&html.includes('data-action="video-tour-replay"')&&html.includes('medstockTourSpeed')],
 ['Chapter selection seeks to the exact generated timestamp and auto-plays',html.includes('data-action="video-tour-chapter"')&&html.includes('player.currentTime=target')&&html.includes('player.play().catch')],
 ['Current chapter is highlighted while the video plays',html.includes('function updateVideoTourChapter()')&&html.includes("button.classList.toggle('active',active)")],
 ['Player uses a portrait layout and chapter list below the video',html.includes('aspect-ratio:9/20')&&html.includes('id="tourChapterList"')]
];
let failed=0;
for(const [name,ok] of checks){process.stdout.write((ok?'PASS  ':'FAIL  ')+name+'\n');if(!ok)failed++}
const assetFiles=['medstock-app-tour.mp4','medstock-app-tour-poster.png','medstock-app-tour-captions.vtt','medstock-app-tour-chapters.json'];
const media=path.join(root,'media');
if(fs.existsSync(media)){
 for(const name of assetFiles){
  const p=path.join(media,name),ok=fs.existsSync(p)&&fs.statSync(p).size>100;
  process.stdout.write((ok?'PASS  ':'FAIL  ')+'Generated asset exists: '+name+'\n');if(!ok)failed++;
 }
 const metaPath=path.join(media,'medstock-app-tour-chapters.json');
 if(fs.existsSync(metaPath)){
  try{
   const metadata=JSON.parse(fs.readFileSync(metaPath,'utf8'));
   const ok=metadata.chapters?.length===14&&required.every((title,index)=>metadata.chapters[index]?.title===title)&&metadata.speech_words_per_minute===116;
   process.stdout.write((ok?'PASS  ':'FAIL  ')+'Generated chapter metadata has all 14 ordered topics and narration rate\n');if(!ok)failed++;
   const starts=metadata.chapters.map(chapter=>Number(chapter.time));
   const ordered=starts.every((value,index)=>Number.isFinite(value)&&(index===0?value===0:value>starts[index-1]));
   process.stdout.write((ordered?'PASS  ':'FAIL  ')+'Chapter timestamps are strictly ordered from zero\n');if(!ordered)failed++;
  }catch(error){process.stdout.write('FAIL  Generated chapter JSON parses\n');failed++}
 }
 const videoPath=path.join(media,'medstock-app-tour.mp4');
 if(fs.existsSync(videoPath)&&fs.statSync(videoPath).size>10000){
  try{
   const probe=execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','csv=s=x:p=0',videoPath],{encoding:'utf8'}).trim();
   const ok=probe==='720x1600';
   process.stdout.write((ok?'PASS  ':'FAIL  ')+'Generated MP4 dimensions are 720x1600\n');if(!ok)failed++;
  }catch(error){process.stdout.write('FAIL  Generated MP4 can be inspected by ffprobe\n');failed++}
 }
 for(const folder of ['www','public'])for(const name of assetFiles){
  const target=path.join(root,folder,'media',name);
  const ok=fs.existsSync(target)&&fs.statSync(target).size===fs.statSync(path.join(media,name)).size;
  process.stdout.write((ok?'PASS  ':'FAIL  ')+folder+' includes '+name+'\n');if(!ok)failed++;
 }
}
if(failed){process.stderr.write(failed+' Watch Tour check(s) failed.\n');process.exitCode=1}
else process.stdout.write('All Watch Tour checks passed.\n');
