'use strict';
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const checks=[
  ['First-use invitation offers Start tour and Skip once',html.includes('data-action="start-tour-first-run"')&&html.includes('data-action="skip-tour-first-run"')&&html.includes("FIRST_RUN_TOUR_OFFER_KEY='medstock-first-run-tour-offer-v1'")],
  ['Dashboard exposes Quick tour, Full tour and Watch tour',html.includes('aria-label="MedStock app introduction"')&&html.includes('data-action="start-quick-tour">Quick tour')&&html.includes('data-action="start-full-tour">Full tour')&&html.includes('data-action="start-watch-tour">Watch tour')],
  ['Settings exposes Quick tour, Full tour and Watch tour',html.includes('aria-label="Guided app tours"')&&html.includes('data-action="start-quick-tour">Quick tour')&&html.includes('data-action="start-full-tour">Full tour')&&html.includes('data-action="start-watch-tour">Watch tour')],
  ['Full tour contains eleven screen-specific steps',(()=>{const fullTour=html.slice(html.indexOf('const tourSteps=['),html.indexOf('const backupTourSteps='));return ((fullTour.match(/\{page:'/g)||[]).length===11)&&fullTour.includes("page:'dashboard',target:")&&fullTour.includes("page:'settings',target:")})()],
  ['Quick tour uses four existing full-tour screens',html.includes("function activeTourSteps(){if(tourMode==='backup')return backupTourSteps;if(tourMode==='groups')return groupsTourSteps;return tourMode==='quick'?[tourSteps[0],tourSteps[1],tourSteps[5],tourSteps[9]]:tourSteps}")],
  ['Backup & Restore has a separate guided tour',html.includes('const backupTourSteps=')&&html.includes("if(a==='start-backup-tour')startTour('backup')")&&html.includes('Backup & Restore tour')],
  ['Groups has a separate guided tour',html.includes('const groupsTourSteps=')&&html.includes("if(a==='start-groups-tour')startTour('groups')")&&html.includes('Groups tour')],
  ['Watch tour uses the full tour and automatically narrates chapters',html.includes("tourMode==='watch'?")&&html.includes("tourMode==='watch')setTimeout(()=>{if(tourMode==='watch'")&&html.includes("speakTourStep(tourIndex,()=>")],
  ['Watch tour has clickable chapter navigation',html.includes('class="tour-chapters"')&&html.includes('data-action="tour-chapter"')&&html.includes("if(a==='tour-chapter')showTourStep(Number(btn.dataset.step))")],
  ['Narration is slow English and supports offline device speech synthesis',html.includes("utterance.lang=preferred?.lang||'en-IN'")&&html.includes('utterance.rate=.72')&&html.includes('window.speechSynthesis.speak(utterance)')],
  ['Narration controls provide pause and resume',html.includes('data-action="tour-watch-pause"')&&html.includes('data-action="tour-watch-resume"')&&html.includes("window.speechSynthesis.pause()")&&html.includes("window.speechSynthesis.resume()")],
  ['Captions are visible to assistive technology',html.includes('class="tour-guide-body" aria-live="polite"')&&html.includes('class="tour-guide-tip"')],
  ['Guide highlights and scrolls the explained item',html.includes('tour-target-highlight')&&html.includes("target.scrollIntoView({block:'center',inline:'nearest',behavior:'smooth'})")],
  ['Tour guide text area scrolls and long text wraps instead of clipping',html.includes('.tour-guide-panel .tour-guide-scroll{flex:1 1 auto;min-height:0;overflow-x:hidden;overflow-y:auto}')&&html.includes('.tour-guide-body,.tour-guide-tip{white-space:normal;overflow-wrap:anywhere}')],
  ['Guide card is capped at 30 percent of viewport height',html.includes('max-height:30vh')&&html.includes("viewportHeight*.30")&&html.includes("panel.style.maxHeight=heightLimit+'px'")],
  ['Guide card is positioned above or below the target',html.includes('const aboveSpace=')&&html.includes('const belowSpace=')&&html.includes('const placeBelow=belowSpace>=aboveSpace')],
  ['Android Back and Escape close the guided tour',html.includes("if($('#tourGuidePanel')){closeTourGuide();return 'tour'}")&&html.includes("if(event.key==='Escape'&&$('#tourGuidePanel'))")],
  ['Tour cleanup stops speech and removes the highlight',html.includes('function closeTourGuide()')&&html.includes('stopTourSpeech();')&&html.includes("activeTourTarget.classList.remove('tour-target-highlight')")],
  ['First-use invitation is persisted once and never repeated after being offered',html.includes("localStorage.setItem(FIRST_RUN_TOUR_OFFER_KEY,'offered')")&&html.includes("else if(savedOffer==='offered')localStorage.setItem(FIRST_RUN_TOUR_OFFER_KEY,'dismissed-on-reopen')")&&html.includes("finishFirstRunTourOffer('started')")&&html.includes("finishFirstRunTourOffer('skipped')")],
  ['Guide card stays in separate space above or below the highlighted target',html.includes("const topBound=Math.max(8,viewportTop+8),bottomBound=viewportBottom-8,gap=10;")&&html.includes("const placeBelow=belowSpace>=aboveSpace")&&html.includes("panel.style.maxHeight=Math.min(heightLimit,availableSpace)+'px'")&&html.includes("const top=placeBelow?targetRect.bottom+gap:targetRect.top-panelHeight-gap")],
  ['Guide card remains within horizontal viewport bounds',html.includes("const left=Math.max(12,Math.min(window.innerWidth-panelWidth-12,targetCenter-panelWidth/2))")&&html.includes("panel.style.left=Math.round(left)+'px'")],
  ['Dashboard and Settings Watch tour opens the narrated video player',html.includes("if(a==='start-watch-tour')openTourVideo()")&&html.includes('function openTourVideo()')&&html.includes('data-action="start-watch-tour">Watch tour')],
  ['Watch video uses the portrait 720 by 1280 video asset',html.includes('id="tourVideoPlayer"')&&html.includes('media/medstock-app-tour-portrait.mp4')&&html.includes('aspect-ratio:9/16')&&html.includes('playsinline')],
  ['English captions and WebVTT chapter track are enabled',html.includes('track kind="captions" src="media/medstock-app-tour-en.vtt"')&&html.includes('label="English" default')&&html.includes('track kind="chapters" src="media/medstock-app-tour-chapters.vtt"')],
  ['Eight clickable chapter buttons seek the video to their chapter time',html.includes('const TOUR_VIDEO_CHAPTERS=')&&html.includes("data-action=\"tour-video-chapter\"")&&html.includes("video.currentTime=Math.max(0,Number(btn.dataset.time)||0)")],
  ['Closing the video modal pauses playback',html.includes("function closeModal(){")&&html.includes("$('#tourVideoPlayer')?.pause()")]
];
let failed=0;
for(const [name,ok] of checks){process.stdout.write((ok?'PASS  ':'FAIL  ')+name+'\\n');if(!ok)failed++}
if(failed){process.stderr.write(failed+' App Tour check(s) failed.\\n');process.exitCode=1}
else process.stdout.write('All App Tour regression checks passed.\\n');
