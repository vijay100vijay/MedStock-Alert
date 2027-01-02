'use strict';
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const section=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i+a.length);if(i<0||j<=i)throw new Error('Missing '+a);return html.slice(i,j)};
const settings=section('function settingsPage(){','const AUTH_CONFIG_KEY=');
const dashboard=section('function dashboardTourCardHtml(){','  const tourSteps=[');
const checks=[
 ['Dashboard retains Quick and Full tours without Watch Tour',dashboard.includes('data-action="start-quick-tour">Quick tour')&&dashboard.includes('data-action="start-full-tour">Full tour')&&!dashboard.includes('Watch tour')],
 ['Settings retains Quick and Full tours without Watch Tour',settings.includes('data-action="start-quick-tour">Quick tour')&&settings.includes('data-action="start-full-tour">Full tour')&&!settings.includes('Watch tour')],
 ['Watch Tour player, chapter controls and entry action remain removed',!html.includes('function openTourVideo')&&!html.includes('TOUR_VIDEO_CHAPTERS')&&!html.includes('tourVideoPlayer')&&!html.includes('start-watch-tour')&&!html.includes('tour-video-chapter')],
 ['App tour no longer asks the user to click a manual cloud backup action',!html.includes("title:'Save My Data to Cloud'")&&!html.includes('save-my-data-to-cloud')&&!html.includes('saveMyDataToCloud')],
 ['Automatic cloud backup status is visible instead of a manual-save prompt',html.includes('function cloudBackupWarningHtml()')&&html.includes('Automatic encrypted cloud backup is enabled')],
 ['Tour narration and highlighting remain available for Quick/Full tours',html.includes("utterance.lang=preferred?.lang||'en-IN'")&&html.includes('utterance.rate=.72')&&html.includes('tour-target-highlight')&&html.includes('data-action="tour-speak"')],
 ['Tour guide keyboard and cleanup behavior remains available',html.includes('function closeTourGuide()')&&html.includes('stopTourSpeech();')&&html.includes("if(event.key==='Escape'&&$('#tourGuidePanel'))")],
 ['Tour guide panel no longer contains a Watch Tour mode',!html.includes("tourMode==='watch'")&&!html.includes("'Watch tour'")]
];
let failed=0;
for(const [name,ok] of checks){process.stdout.write((ok?'PASS  ':'FAIL  ')+name+'\n');if(!ok)failed++}
if(failed){process.stderr.write(failed+' App Tour check(s) failed.\n');process.exitCode=1}
else process.stdout.write('All Quick/Full App Tour regression checks passed.\n');
