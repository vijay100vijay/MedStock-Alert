'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
// The header is static markup. Remove app scripts so this test measures the real
// production HTML/CSS without needing authentication, cloud services or plugins.
const shell = source
  .replace(/<script\b[^>]*\bsrc\s*=[^>]*>[\s\S]*?<\/script>/gi, '')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');

const widths = [320, 360];
const themes = ['light', 'dark'];
const fontScales = [
  { name: 'small', scale: 0.9 },
  { name: 'medium', scale: 1 },
  { name: 'large', scale: 1.12 },
  { name: 'extra-large', scale: 1.25 }
];

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 800 }, deviceScaleFactor: 1 });
    await page.setContent(shell, { waitUntil: 'domcontentloaded' });

    const modalLayering = await page.evaluate(() => {
      const z = selector => Number.parseInt(getComputedStyle(document.querySelector(selector)).zIndex, 10);
      return { backdrop: z('.modal-backdrop'), topbar: z('.topbar'), sidebar: z('.sidebar') };
    });
    assert.equal(modalLayering.backdrop, 100, 'Modal popup must use z-index 100.');
    assert.ok(modalLayering.backdrop > modalLayering.topbar && modalLayering.backdrop > modalLayering.sidebar,
      'Modal popup must appear above both the top bar and bottom/navigation menu.');

    assert.equal(await page.locator('.brand-name').innerText(), 'MedStock Alert',
      'The full MedStock Alert app name must be present in the mobile header.');
    assert.equal(await page.locator('.auth-label-mobile').innerText(), 'Sign in',
      'The compact mobile sign-in label must be available.');
    for (const action of ['watch-tour-video', 'start-quick-tour', 'open-notifications']) {
      assert.equal(await page.locator('.sidebar-shortcuts [data-action="' + action + '"]').count(), 1,
        'The ' + action + ' action must remain accessible from the sidebar.');
    }

    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      for (const theme of themes) {
        for (const font of fontScales) {
          await page.evaluate(({ themeName, scale }) => {
            document.documentElement.dataset.theme = themeName;
            document.documentElement.style.setProperty('--app-font-scale', String(scale));
          }, { themeName: theme, scale: font.scale });

          const measurements = await page.evaluate(() => {
            const rect = selector => {
              const el = document.querySelector(selector);
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return { left: r.left, right: r.right, width: r.width, clientWidth: el.clientWidth, scrollWidth: el.scrollWidth };
            };
            const title = document.querySelector('.brand-name');
            return {
              viewport: window.innerWidth,
              documentWidth: document.documentElement.scrollWidth,
              topbar: rect('.topbar'),
              toggle: rect('#mobileMenuToggle'),
              brand: rect('.brand'),
              title: rect('.brand-name'),
              signIn: rect('#authSignInBtn'),
              titleText: title?.textContent?.trim() || '',
              titleWhiteSpace: getComputedStyle(title).whiteSpace,
              titleOverflow: getComputedStyle(title).textOverflow,
              titleFontSize: getComputedStyle(title).fontSize,
              mobileSignInVisible: getComputedStyle(document.querySelector('.auth-label-mobile')).display !== 'none',
              fullSignInHidden: getComputedStyle(document.querySelector('.auth-label-full')).display === 'none'
            };
          });

          const context = width + 'px / ' + theme + ' / ' + font.name;
          assert.equal(measurements.titleText, 'MedStock Alert', context + ': full product name must remain in the header.');
          assert.ok(measurements.documentWidth <= width, context + ': page must not overflow horizontally.');
          assert.ok(measurements.title.scrollWidth <= measurements.title.clientWidth + 1,
            context + ': product name text must not be clipped.');
          assert.equal(measurements.titleWhiteSpace, 'nowrap', context + ': product name must stay on one line.');
          assert.equal(measurements.titleOverflow, 'clip', context + ': product name must not be ellipsized.');
          assert.ok(measurements.toggle.right <= measurements.brand.left + 1, context + ': hamburger must not overlap the brand.');
          assert.ok(measurements.brand.right <= measurements.signIn.left + 1, context + ': brand and sign-in button must not overlap.');
          assert.ok(measurements.signIn.right <= measurements.topbar.right + 1, context + ': sign-in button must remain inside the header.');
          assert.ok(measurements.mobileSignInVisible && measurements.fullSignInHidden,
            context + ': compact sign-in label must be shown instead of the long desktop label.');
          console.log('PASS ' + context + ' · title ' + measurements.titleFontSize + ' · header fits');
        }
      }
    }
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
