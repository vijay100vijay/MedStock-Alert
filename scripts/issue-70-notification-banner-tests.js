'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const shell = source
  .replace(/<script\b[^>]*\bsrc\s*=[^>]*>[\s\S]*?<\/script>/gi, '')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
    await page.setContent(shell, { waitUntil: 'domcontentloaded' });
    const widths = [320, 360, 768, 1024];
    const themes = ['light', 'dark'];
    const scales = [0.9, 1, 1.12, 1.25];

    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      for (const theme of themes) {
        for (const scale of scales) {
          const result = await page.evaluate(({ themeName, fontScale }) => {
            document.documentElement.dataset.theme = themeName;
            document.documentElement.style.setProperty('--app-font-scale', String(fontScale));
            const banner = document.querySelector('#notificationPermissionBanner');
            banner.classList.add('show');
            const layout = document.querySelector('.layout');
            const close = banner.querySelector('[data-action="dismiss-notification-banner"]');
            const allow = banner.querySelector('[data-action="request-notifications"]');
            const bannerRect = banner.getBoundingClientRect();
            const layoutRect = layout.getBoundingClientRect();
            return {
              bannerPosition: getComputedStyle(banner).position,
              bannerDisplay: getComputedStyle(banner).display,
              bannerBottom: bannerRect.bottom,
              layoutTop: layoutRect.top,
              bannerWidth: bannerRect.width,
              viewportWidth: window.innerWidth,
              documentWidth: document.documentElement.scrollWidth,
              closeExists: !!close,
              closeIsDirectChild: close?.parentElement === banner,
              allowExists: !!allow,
              closeAccessibleName: close?.getAttribute('aria-label') || '',
              allowText: allow?.textContent.trim() || ''
            };
          }, { themeName: theme, fontScale: scale });

          const context = width + 'px / ' + theme + ' / scale ' + scale;
          assert.equal(result.bannerPosition, 'relative', context + ': permission notice must remain in normal document flow.');
          assert.equal(result.bannerDisplay, 'flex', context + ': visible notice must use its flex layout.');
          assert.ok(result.bannerBottom <= result.layoutTop + 1, context + ': app navigation and page content must start after the notice, never underneath it.');
          assert.ok(result.bannerWidth <= result.viewportWidth, context + ': notice must fit the viewport.');
          assert.ok(result.documentWidth <= width, context + ': notice must not cause horizontal page overflow.');
          assert.ok(result.closeExists && result.closeIsDirectChild && result.closeAccessibleName, context + ': notice must expose an accessible dismiss button outside the decorative bell icon.');
          assert.ok(result.allowExists && /enable reminders/i.test(result.allowText), context + ': the small reminder banner must expose the Enable reminders action.');
        }
      }
    }

    console.log('PASS: Notification permission banner stays in page flow at 320px, 360px, 768px and 1024px across light/dark themes and four font scales.');
    console.log('PASS: No content overlap or horizontal overflow; accessible dismiss and Allow actions remain available.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
