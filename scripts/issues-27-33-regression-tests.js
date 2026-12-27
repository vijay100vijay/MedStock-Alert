'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const policy = fs.readFileSync(path.join(root, 'privacy.html'), 'utf8');
assert.equal(fs.readFileSync(path.join(root, 'public/index.html'), 'utf8'), html, 'Public app copy must match the latest root app.');
assert.equal(fs.readFileSync(path.join(root, 'www/index.html'), 'utf8'), html, 'Android web copy must match the latest root app.');

function section(source, start, end) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'Missing source section: ' + start);
  return source.slice(a, b);
}

async function run() {
  // Issue 28: keyboard-aware focus and Save-button visibility are wired globally.
  assert.ok(html.includes('function syncKeyboardViewport()'));
  assert.ok(html.includes('function keepFocusedControlVisible(target)'));
  assert.ok(html.includes("document.addEventListener('focusin',event=>keepFocusedControlVisible(event.target))"));
  assert.ok(html.includes('window.visualViewport?.addEventListener'));
  assert.ok(html.includes('scrollBox.scrollTop+=rect.bottom-(visibleBottom-12)'));
  assert.ok(html.includes('--medstock-vv-height'));

  // Issue 27: Back closes overlays first, protects PIN/auth screens, then Dashboard, then exit.
  const back = section(html, 'function handleApplicationBack(){', "document.addEventListener('click',event=>{");
  assert.ok(back.indexOf('appLockLocked') >= 0 && back.indexOf('appLockLocked') < back.indexOf('mobileSidebarOpen'));
  assert.ok(back.includes('activeModal?.querySelector') && back.includes('auth-google'));
  assert.ok(back.indexOf("return 'sidebar'") < back.indexOf("return 'modal'"));
  assert.ok(back.includes("page='dashboard';pageHistory=[]"));
  assert.ok(back.indexOf("return 'page'") < back.indexOf("return 'exit'"));

  // Issue 31: summary and all nine full legal sections remain present.
  assert.ok(policy.includes('Privacy at a glance'));
  assert.ok(policy.includes('not a replacement for the full policy'));
  for (const heading of [
    '1. Information handled by the app','2. How information is stored','3. Why information is used',
    '4. Service providers and sharing','5. Notifications and camera access','6. Retention and deletion',
    '7. Security',"8. Children's privacy",'9. Changes and contact'
  ]) assert.ok(policy.includes(heading), 'Privacy policy section missing: ' + heading);
  assert.ok(policy.includes('does not encrypt the local inventory database'));
  assert.ok(policy.includes('not sold by MedStock Alert'));
  assert.ok(policy.includes('offline device cannot be reached remotely'));

  // First use is gated until the current policy version is explicitly accepted.
  assert.ok(html.includes("const PRIVACY_POLICY_ACCEPTANCE_KEY='medstock_privacy_policy_acceptance_v1'"));
  assert.ok(html.includes("function hasAcceptedPrivacyPolicy()"));
  assert.ok(html.includes("function showPrivacyAcceptance()"));
  assert.ok(html.includes('id="privacyAcceptForm"'));
  assert.ok(html.includes('id="privacyAcceptCheckbox" type="checkbox" required'));
  assert.ok(html.includes('id="privacyAcceptButton" class="btn btn-primary" type="submit" disabled'));
  assert.ok(html.includes("version:LEGAL_CONSENT_VERSION"));
  assert.ok(html.includes("const LEGAL_CONSENT_VERSION='2026-12-27-terms-v1'"));
  assert.ok(html.includes('href="./terms.html"'));
  assert.ok(html.includes('data-action="privacy-reject"')&&html.includes("app.exitApp()"));
  assert.ok(fs.existsSync(path.join(root,'terms.html'))&&fs.existsSync(path.join(root,'www/terms.html'))&&fs.existsSync(path.join(root,'public/terms.html')),'Terms of Use must be bundled for native and hosted app builds');
  assert.ok(html.includes("closeModal();\n        initAuth();"));
  assert.ok(html.includes("!$('#privacyAcceptForm')"));
  assert.ok(html.includes("else if(!hasAcceptedPrivacyPolicy())showPrivacyAcceptance();else initAuth()"));

  // Issue 29: safety stays visible; extended reminder guidance is under Help.
  const alerts = section(html, "function alertsPage(){", "function notificationsPage(){");
  assert.ok(alerts.includes('Medicine safety:'));
  assert.ok(alerts.includes('Do not dispatch expired stock or stock expiring today'));
  assert.ok(alerts.includes('<details class="help-details">'));
  assert.ok(alerts.includes('Help: expiry alerts and Android reminders'));
  assert.ok(alerts.indexOf('Medicine safety:') < alerts.indexOf('<details class="help-details">'));

  // Issue 33: short steps map to actual menu pages and keep all tour controls.
  const fullTour = section(html, 'const tourSteps=[', 'let tourIndex=0,tourMode=');
  const quickTour = section(html, 'const quickTourSteps=[', 'const videoTourChapterTitles=[');
  const pages = new Set(['dashboard','inventory','movements','notifications','alerts','discarded','equipment','reports','settings']);
  const stepPattern = /\{page:'([^']+)',(?:target:'[^']+',)?title:'([^']+)',body:'([^']*)',tip:'([^']*)'\}/g;
  const fullMatches = [...fullTour.matchAll(stepPattern)];
  const quickMatches = [...quickTour.matchAll(stepPattern)];
  assert.equal(fullMatches.length, 11, 'Full Tour must cover all current sections');
  assert.equal(quickMatches.length, 5, 'Quick Tour must remain concise');
  for (const step of [...fullMatches,...quickMatches]) {
    assert.ok(pages.has(step[1]), 'Tour points to an unknown menu page: ' + step[2]);
    assert.ok(step[3].length <= 220, 'Tour step is too long: ' + step[2]);
    assert.ok(step[4].length <= 90, 'Tour tip is too long: ' + step[2]);
  }
  for (const action of ['tour-next','tour-prev','tour-exit']) assert.ok(html.includes('data-action="' + action + '"'));

  const shell = html
    .replace(/<script\b[^>]*\bsrc\s*=[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const keyboardCode = section(html, 'function syncKeyboardViewport(){', 'let activeExpiredBatchConfirmation=null;');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 260 }, deviceScaleFactor: 1 });
    await page.setContent(shell, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        value: { height: 260, addEventListener() {} }
      });
    });
    await page.addScriptTag({ content: keyboardCode });
    for (const width of [320,360]) {
      await page.setViewportSize({ width, height: 260 });
      await page.evaluate(() => {
        const backdrop=document.querySelector('#modalBackdrop');
        const modal=document.querySelector('#modal');
        modal.innerHTML='<div class="modal-head"><h2>Keyboard test</h2></div><div class="modal-body"><div style="height:100px"></div><form id="keyboardTestForm"><label for="keyboardTestField">Batch number</label><input id="keyboardTestField" class="field"><button class="btn btn-primary" type="submit">Save</button></form></div>';
        backdrop.classList.add('open');
        document.documentElement.style.setProperty('--medstock-vv-height','260px');
      });
      await page.locator('#keyboardTestField').focus();
      await page.waitForTimeout(60);
      const visible = await page.evaluate(() => {
        const field=document.querySelector('#keyboardTestField');
        const save=document.querySelector('#keyboardTestForm button[type="submit"]');
        const modal=document.querySelector('#modal');
        const f=field.getBoundingClientRect(),s=save.getBoundingClientRect(),m=modal.getBoundingClientRect();
        return {
          fieldVisible:f.top>=0&&f.bottom<=260,
          saveVisible:s.top>=0&&s.bottom<=260,
          modalFitsKeyboard:m.height<=260.5,
          width:document.documentElement.clientWidth,
          documentWidth:document.documentElement.scrollWidth
        };
      });
      assert.ok(visible.fieldVisible, width+'px: focused field is hidden by simulated keyboard');
      assert.ok(visible.saveVisible, width+'px: Save button is hidden by simulated keyboard: '+JSON.stringify(visible));
      assert.ok(visible.modalFitsKeyboard, width+'px: popup exceeds simulated keyboard viewport');
      assert.ok(visible.documentWidth<=visible.width, width+'px: horizontal overflow detected');
    }
  } finally {
    await browser.close();
  }
  console.log('Issues 27–33 regression tests passed: keyboard focus/Save visibility at 320px and 360px, protected Back order, privacy sections, concise safety help and tour navigation.');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
