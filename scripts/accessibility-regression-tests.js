'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function testSkipNavigationAndLandmarks() {
  assert.ok(html.includes('<a class="skip-link" href="#main">Skip to main content</a>'),
    'Keyboard users need a visible-on-focus skip link.');
  assert.ok(html.includes('<main class="main" id="main" tabindex="-1" aria-label="Main content"></main>'),
    'The skip link target must be a named, focusable main landmark.');
  assert.ok(html.includes('id="pageAnnouncement" class="sr-only" role="status" aria-live="polite" aria-atomic="true"'),
    'Page changes must be announced without moving screen-reader focus.');
  assert.ok(html.includes('function announcePageChange()') &&
    html.includes("names={dashboard:'Dashboard',inventory:'Live inventory'") &&
    html.includes('announcePageChange();'),
    'In-app navigation should announce the new page name.');
  console.log('PASS  Skip navigation, main landmark and screen-reader page announcements');
}

function testKeyboardAndDialogAccessibility() {
  const start = html.indexOf('  let modalReturnFocus=null;');
  const end = html.indexOf('\n\n  const PRIVACY_POLICY_ACCEPTANCE_KEY', start);
  assert.ok(start >= 0 && end > start, 'Accessible modal manager must exist.');
  const modalSource = html.slice(start, end);
  assert.ok(modalSource.includes("backdrop.setAttribute('aria-labelledby',heading.id)"),
    'Dialog must be programmatically named from its heading.');
  assert.ok(modalSource.includes('modalReturnFocus=document.activeElement'),
    'Opening a dialog must remember the control that launched it.');
  assert.ok(modalSource.includes('returnTarget.focus'),
    'Closing a dialog must return focus to its launcher.');
  assert.ok(modalSource.includes("event.key!=='Tab'") && modalSource.includes('event.shiftKey') &&
    modalSource.includes('focusable[0].focus()') && modalSource.includes('focusable[focusable.length-1].focus()'),
    'Tab and Shift+Tab must stay inside an open dialog.');
  assert.ok(modalSource.includes("heading.setAttribute('tabindex','-1')") &&
    modalSource.includes('initialFocus.focus'),
    'Dialog opening should place focus on its heading or first available control.');
  assert.ok(html.includes('aria-modal="true" aria-label="Dialog"'),
    'Dialog container must expose modal semantics before it opens.');
  assert.ok(html.includes('function ensureAccessibleControlNames(root=document)') &&
    html.includes('ensureAccessibleControlNames(modal)') &&
    html.includes('ensureAccessibleControlNames(main)'),
    'Dynamically rendered fields and icon buttons must receive accessible names.');
  console.log('PASS  Dialog names, initial focus, focus restoration and keyboard focus trap');
}

function testTouchTargetsAndReadableControls() {
  const start = html.indexOf('/* Issue 24: expose a consistent 48dp minimum interactive area');
  const end = html.indexOf('/* Accessibility baseline:', start);
  assert.ok(start >= 0 && end > start, '48dp target rules must exist before the accessibility baseline.');
  const touchCss = html.slice(start, end);
  for (const selector of ['button:not(.sidebar-scrim)', '.btn', '.link-btn', '.nav-btn',
    '.sidebar-action-btn', '.tab', '.x-btn', '.notification-permission-dismiss', '.mobile-menu-toggle']) {
    assert.ok(touchCss.includes(selector), '48dp target rule must include ' + selector);
  }
  assert.ok(touchCss.includes('min-height:48px'), 'Interactive controls must have at least 48 CSS px height.');
  assert.ok(touchCss.includes('min-width:48px'), 'Small icon controls must have at least 48 CSS px width.');
  assert.ok(touchCss.includes('input[type="checkbox"],input[type="radio"]') &&
    touchCss.includes('min-width:48px') && touchCss.includes('min-height:48px'),
    'Checkbox and radio hit areas must be at least 48 CSS px.');
  assert.ok(html.includes("const scales={small:.9,medium:1,large:1.12,'extra-large':1.25}"),
    'Large and extra-large app text settings must remain available.');
  console.log('PASS  48dp interactive targets and large-text preferences');
}

function testFocusContrastMotionAndNonColourStatus() {
  const cssStart = html.indexOf('/* Accessibility baseline:');
  const cssEnd = html.indexOf('.dashboard-tour-card', cssStart);
  assert.ok(cssStart >= 0 && cssEnd > cssStart, 'Accessibility CSS block must be present.');
  const css = html.slice(cssStart, cssEnd);
  assert.ok(css.includes(':focus-visible') && css.includes('outline:3px solid #075fc5'),
    'Keyboard focus must have a high-visibility outline.');
  assert.ok(css.includes('html[data-theme="dark"] :focus-visible') && css.includes('#a7dcff'),
    'Keyboard focus must also be visible in dark mode.');
  assert.ok(css.includes('@media(prefers-reduced-motion:reduce)'),
    'Animations and transitions must respect reduced-motion preferences.');
  assert.ok(css.includes('@media(forced-colors:active)'),
    'High-contrast/forced-colour system modes must retain visible controls.');
  assert.ok(html.includes("function statusPill(s){return `<span class=\"status ${s.key}\">${esc(s.label)}</span>`}"),
    'Stock and expiry status must include readable text labels, not colour alone.');
  assert.ok(html.includes("label:'Expired'") && html.includes("label:'Expires today'") &&
    html.includes("label:'Critical'") && html.includes("label:'Safe'"),
    'Expiry states must be understandable without colour perception.');
  assert.ok(html.includes('.status.safe{color:') && html.includes('.status.warning{color:') &&
    html.includes('.status.critical,.status.expired{color:'),
    'Status text colours must remain explicitly styled for readability.');
  console.log('PASS  Focus visibility, reduced motion, forced colours and text-based status labels');
}

testSkipNavigationAndLandmarks();
testKeyboardAndDialogAccessibility();
testTouchTargetsAndReadableControls();
testFocusContrastMotionAndNonColourStatus();
