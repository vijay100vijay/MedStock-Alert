'use strict';
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const checks=[
  ['First-use invitation offers Start tour and Skip once',html.includes('data-action="start-tour-first-run"')&&html.includes('data-action="skip-tour-first-run"')&&html.includes("FIRST_RUN_TOUR_OFFER_KEY='medstock-first-run-tour-offer-v1'")],
  ['Dashboard exposes Quick Tour and Full Tour only',html.includes('aria-label="MedStock app introduction"')&&html.includes('data-action="start-quick-tour">Quick tour')&&html.includes('data-action="start-full-tour">Full tour')&&!html.includes('data-action="start-watch-tour"')],
  ['Settings exposes Quick Tour and Full Tour only',html.includes('aria-label="Guided app tours"')&&html.includes('data-action="start-quick-tour">Quick tour')&&html.includes('data-action="start-full-tour">Full tour')&&!html.includes('data-action="start-watch-tour"')],
  ['Full tour contains eleven screen-specific steps',html.split("{page:'").length-1===11&&html.includes("page:'dashboard',target:")&&html.includes("page:'settings',target:")],
  ['Quick tour uses four existing full-tour screens',html.includes("function activeTourSteps(){return tourMode==='quick'?[tourSteps[0],tourSteps[1],tourSteps[5],tourSteps[9]]:tourSteps}")],
  ['Guided tour chapters remain clickable',html.includes('class="tour-chapters"')&&html.includes('data-action="tour-chapter"')&&html.includes("if(a==='tour-chapter')showTourStep(Number(btn.dataset.step))")],
  ['Listen narration remains slow English and uses device speech synthesis',html.includes('data-action="tour-speak"')&&html.includes("utterance.lang=preferred?.lang||'en-IN'")&&html.includes('utterance.rate=.72')&&html.includes('window.speechSynthesis.speak(utterance)')],
  ['Guide text and tips remain accessible',html.includes('class="tour-guide-body" aria-live="polite"')&&html.includes('class="tour-guide-tip"')],
  ['Guide highlights and scrolls to the explained item',html.includes('tour-target-highlight')&&html.includes("target.scrollIntoView({block:'center',inline:'nearest',behavior:'smooth'})")],
  ['Guide text wraps and scrolls instead of clipping',html.includes('.tour-guide-panel .tour-guide-scroll{flex:1 1 auto;min-height:0;overflow-x:hidden;overflow-y:auto}')&&html.includes('.tour-guide-body,.tour-guide-tip{white-space:normal;overflow-wrap:anywhere}')],
  ['Guide card is capped at 30 percent of viewport height',html.includes('max-height:30vh')&&html.includes("viewportHeight*.30")&&html.includes("panel.style.maxHeight=heightLimit+'px'")],
  ['Guide card is positioned above or below its target',html.includes('const aboveSpace=')&&html.includes('const belowSpace=')&&html.includes('const placeBelow=belowSpace>=aboveSpace')],
  ['Android Back and Escape close the guided tour',html.includes("if($('#tourGuidePanel')){closeTourGuide();return 'tour'}")&&html.includes("if(event.key==='Escape'&&$('#tourGuidePanel'))")],
  ['Tour cleanup stops narration and removes the highlight',html.includes('function closeTourGuide()')&&html.includes('stopTourSpeech();')&&html.includes("activeTourTarget.classList.remove('tour-target-highlight')")],
  ['First-use invitation is persisted once',html.includes("localStorage.setItem(FIRST_RUN_TOUR_OFFER_KEY,'offered')")&&html.includes("else if(savedOffer==='offered')localStorage.setItem(FIRST_RUN_TOUR_OFFER_KEY,'dismissed-on-reopen')")&&html.includes("finishFirstRunTourOffer('started')")&&html.includes("finishFirstRunTourOffer('skipped')")],
  ['Guide card remains clear of the highlighted target and screen edges',html.includes("const topBound=Math.max(8,viewportTop+8),bottomBound=viewportBottom-8,gap=10;")&&html.includes("const placeBelow=belowSpace>=aboveSpace")&&html.includes("panel.style.maxHeight=Math.min(heightLimit,availableSpace)+'px'")&&html.includes("const top=placeBelow?targetRect.bottom+gap:targetRect.top-panelHeight-gap")&&html.includes("const left=Math.max(12,Math.min(window.innerWidth-panelWidth-12,targetCenter-panelWidth/2))")],
  ['Watch Tour video UI, actions and assets are removed',!html.includes('start-watch-tour')&&!html.includes('openTourVideo')&&!html.includes('tourVideoPlayer')&&!html.includes('tour-video-chapter')&&!html.includes('medstock-app-tour-')&&!html.includes('tour-video-dialog')],
  ['Automatic Watch Tour mode and pause/resume controls are removed',!html.includes("tourMode==='watch'")&&!html.includes("tourMode!=='watch'")&&!html.includes('tour-watch-pause')&&!html.includes('tour-watch-resume')&&!html.includes('Watch tour completed')]
];
let failed=0;
for(const [name,ok] of checks){process.stdout.write((ok?'PASS  ':'FAIL  ')+name+'\n');if(!ok)failed++}
if(failed){process.stderr.write(failed+' App Tour check(s) failed.\n');process.exitCode=1}
else process.stdout.write('All App Tour regression checks passed.\n');
