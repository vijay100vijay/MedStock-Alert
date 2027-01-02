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
 ['Watch Tour player, chapter controls and entry action are removed',!html.includes('function openTourVideo')&&!html.includes('TOUR_VIDEO_CHAPTERS')&&!html.includes('tourVideoPlayer')&&!html.includes('start-watch-tour')&&!html.includes('tour-video-chapter')],
 ['Quick tour includes the cloud-save chapter',html.includes("function activeTourSteps(){return tourMode==='quick'?tourSteps.filter(step=>['Dashboard','Save My Data to Cloud','Live inventory','Expiry alerts','Settings'].includes(step.title)):tourSteps}")],
 ['Full tour includes all twelve app tour chapters',((html.match(/\{page:'/g)||[]).length===12)&&html.includes("title:'Save My Data to Cloud'")&&html.includes("page:'settings',target:")],
 ['Every sidebar section page header includes the cloud-save action and warning',html.includes('function cloudBackupHeaderAction()')&&html.includes('cloudBackupHeaderAction()}</div></div>${cloudBackupWarningHtml()}')&&html.includes('data-action="save-my-data-to-cloud"')],
 ['Cloud-save tour explains the 24-hour waiting period',html.includes('The encrypted upload starts when you tap')&&html.includes('the next manual save is available 24 hours later')],
 ['Tour narration and highlighting remain available for Quick/Full tours',html.includes("utterance.lang=preferred?.lang||'en-IN'")&&html.includes('utterance.rate=.72')&&html.includes('tour-target-highlight')&&html.includes('data-action="tour-speak"')],
 ['Tour guide keyboard and cleanup behavior remains available',html.includes('function closeTourGuide()')&&html.includes('stopTourSpeech();')&&html.includes("if(event.key==='Escape'&&$('#tourGuidePanel'))")],
 ['Tour guide panel no longer contains a Watch Tour mode',!html.includes("tourMode==='watch'")&&!html.includes("'Watch tour'")]
];
let failed=0;for(const [name,ok] of checks){process.stdout.write((ok?'PASS  ':'FAIL  ')+name+'\n');if(!ok)failed++}
if(failed){process.stderr.write(failed+' App Tour check(s) failed.\n');process.exitCode=1}else process.stdout.write('All Quick/Full App Tour regression checks passed.\n');
