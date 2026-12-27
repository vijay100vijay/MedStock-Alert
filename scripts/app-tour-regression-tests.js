'use strict';
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const checks=[
  ['First-open tour offer is stored and does not repeat automatically',html.includes("FIRST_RUN_TOUR_OFFER_KEY='medstock-first-run-tour-offer-v1'")&&html.includes("localStorage.setItem(FIRST_RUN_TOUR_OFFER_KEY,'offered')")&&html.includes("finishFirstRunTourOffer('skipped')")],
  ['First-open offer offers Start tour, Quick tour and Skip',html.includes('data-action="start-tour-first-run"')&&html.includes('data-action="start-quick-tour-first-run"')&&html.includes('data-action="skip-tour-first-run"')],
  ['Dashboard exposes guided App Tour and Quick tour only',html.includes('data-action="start-tour">Take app tour')&&html.includes('data-action="start-quick-tour">Quick tour')&&!html.includes('watch-tour-video')],
  ['Settings exposes guided App Tour and Quick tour only',html.includes('id="settingsLearningCentre"')&&html.includes('data-action="start-tour">Take app tour')&&html.includes('data-action="start-quick-tour">Quick tour')&&!html.includes('watch-tour-video')],
  ['Video Watch Tour player and video actions are removed',!html.includes('medstockTourVideo')&&!html.includes('openVideoTour')&&!html.includes('video-tour-')&&!html.includes('media/medstock-app-tour')],
  ['Full tour covers all main application pages',html.includes("page:'dashboard',target:")&&html.includes("page:'inventory',target:")&&html.includes("page:'movements',target:")&&html.includes("page:'notifications',target:")&&html.includes("page:'alerts',target:")&&html.includes("page:'discarded',target:")&&html.includes("page:'equipment',target:")&&html.includes("page:'reports',target:")&&html.includes("page:'settings',target:")],
  ['Quick tour has page-specific targets',html.includes('const quickTourSteps=[')&&html.includes("target:'#inventorySearch'")&&html.includes("target:'#expiryWindowFilter'")],
  ['Guide highlights the explained control and scrolls it into view',html.includes('tour-target-highlight')&&html.includes("target.scrollIntoView({block:'center'")],
  ['Guide card stays at or below 30 percent of viewport height',html.includes('max-height:30vh')&&html.includes('heightLimit=Math.max(120,Math.floor(viewportHeight*.30))')&&html.includes("panel.style.maxHeight=heightLimit+'px'")],
  ['Guide card can be placed below or above the highlighted control',html.includes('belowTop=targetRect.bottom+gap,aboveTop=targetRect.top-panelHeight-gap')&&/if\(belowTop\+panelHeight<=bottomBound\)top=belowTop;\s*else if\(aboveTop>=topBound\)top=aboveTop/.test(html)],
  ['Each tour card includes Back, Next, Skip, Listen and step number',html.includes('data-action="tour-prev"')&&html.includes('data-action="tour-next"')&&html.includes('data-action="tour-skip"')&&html.includes('data-action="tour-speak"')&&html.includes('tour-guide-step-count')],
  ['Android Back and Escape close the guided tour',html.includes("if($('#tourGuidePanel')){closeTourGuide();return 'tour'}")&&html.includes("if(event.key==='Escape'&&$('#tourGuidePanel'))")],
  ['Tour closes cleanly and removes the highlight',html.includes("activeTourTarget.classList.remove('tour-target-highlight')")&&html.includes('function closeTourGuide()')]
];
let failed=0;
for(const [name,ok] of checks){process.stdout.write((ok?'PASS  ':'FAIL  ')+name+'\n');if(!ok)failed++}
if(failed){process.stderr.write(failed+' App Tour check(s) failed.\n');process.exitCode=1}
else process.stdout.write('All App Tour regression checks passed.\n');
