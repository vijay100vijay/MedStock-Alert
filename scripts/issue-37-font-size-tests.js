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

const widths = [320, 360];
const themes = ['light', 'dark'];
const fonts = [
  { name: 'small', scale: 0.9 },
  { name: 'medium', scale: 1 },
  { name: 'large', scale: 1.12 },
  { name: 'extra-large', scale: 1.25 }
];

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 900 }, deviceScaleFactor: 1 });
    await page.setContent(shell, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      document.querySelector('#main').innerHTML =
        '<div class="page-head"><div><div class="eyebrow">MedStock Alert / Font preview</div><h1>Inventory heading</h1><p>Heading description and supporting text remain readable.</p></div></div>' +
        '<div class="settings-grid"><section class="settings-card"><h3>Settings card heading</h3>' +
        '<p>Supporting help text describes how this setting works and wraps when the screen is narrow.</p>' +
        '<div><label id="fontTestLabel" for="fontTestField">Medicine batch quantity</label><input id="fontTestField" class="field" value="100"></div>' +
        '<button class="btn btn-primary" type="button">Save settings</button></section><p class="hint">Help text: enter the quantity printed on the medicine pack.</p></div>';
    });

    const expected = {
      '.page-head h1': 23,
      '.page-head p': 13,
      '.settings-card h3': 12,
      '.settings-card p': 10,
      '#fontTestLabel': 10,
      '.hint': 9,
      '.settings-card .btn': 12,
      '#fontTestField': 12
    };

    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      for (const theme of themes) {
        for (const font of fonts) {
          await page.evaluate(({ themeName, scale }) => {
            document.documentElement.dataset.theme = themeName;
            document.documentElement.style.setProperty('--app-font-scale', String(scale));
          }, { themeName: theme, scale: font.scale });
          // Buttons and navigation items have short CSS transitions; measure after
          // those transitions finish so the test checks the settled font size.
          await page.waitForTimeout(220);

          const result = await page.evaluate(selectors => {
            const sizes = {};
            const clipping = {};
            for (const selector of selectors) {
              const element = document.querySelector(selector);
              if (!element) throw new Error('Missing font-size preview element: ' + selector);
              const style = getComputedStyle(element);
              const box = element.getBoundingClientRect();
              sizes[selector] = parseFloat(style.fontSize);
              clipping[selector] = {
                width: element.scrollWidth <= element.clientWidth + 1,
                height: element.scrollHeight <= element.clientHeight + 1,
                visible: box.width > 0 && box.height > 0
              };
            }
            return {
              viewportWidth: window.innerWidth,
              documentWidth: document.documentElement.scrollWidth,
              scaleValue: getComputedStyle(document.documentElement).getPropertyValue('--app-font-scale').trim(),
              sizes,
              clipping
            };
          }, Object.keys(expected));

          const context = width + 'px / ' + theme + ' / ' + font.name;
          assert.equal(result.scaleValue, String(font.scale), context + ': browser must apply the selected scale before measuring text.');
          assert.ok(result.documentWidth <= width,
            context + ': page must not gain horizontal overflow.');
          for (const [selector, baseSize] of Object.entries(expected)) {
            const actual = result.sizes[selector];
            const minimumTwelvePixelText = ['.settings-card p', '#fontTestLabel', '.hint'].includes(selector);
            const target = minimumTwelvePixelText ? Math.max(12, baseSize * font.scale) : baseSize * font.scale;
            assert.ok(Math.abs(actual - target) < 0.6,
              context + ': ' + selector + ' should scale from ' + baseSize + 'px to ' + target + 'px, received ' + actual + 'px.');
            assert.ok(result.clipping[selector].visible,
              context + ': ' + selector + ' must remain visible.');
            assert.ok(result.clipping[selector].width,
              context + ': ' + selector + ' text must not be clipped horizontally.');
            assert.ok(result.clipping[selector].height,
              context + ': ' + selector + ' text must not be clipped vertically.');
          }
          console.log('PASS ' + context + ' · headings, help, labels, buttons and fields scale without clipping');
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
