'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..', 'www');
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.webmanifest': 'application/manifest+json'
};

function serveFile(request, response) {
  const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const target = path.resolve(root, relative);
  if (!target.startsWith(root + path.sep) && target !== path.join(root, 'index.html')) {
    response.writeHead(403); response.end('Forbidden'); return;
  }
  fs.readFile(target, (error, bytes) => {
    if (error) { response.writeHead(404); response.end('Not found'); return; }
    response.writeHead(200, {
      'Content-Type': mime[path.extname(target).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    response.end(bytes);
  });
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

async function readUiAudit(page, viewport, fontName) {
  return page.evaluate(({ width, font }) => {
    const visible = element => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' &&
        Number(style.opacity || 1) > 0 && rect.width > 0 && rect.height > 0 &&
        !element.closest('[aria-hidden="true"]');
    };
    const controls = [...document.querySelectorAll('input:not([type="hidden"]),select,textarea')]
      .filter(visible);
    const missingFields = controls.filter(element =>
      !element.getAttribute('aria-label') &&
      !element.getAttribute('aria-labelledby') &&
      !(element.labels && [...element.labels].some(label => label.textContent.trim()))
    ).map(element => element.id || element.name || element.outerHTML.slice(0, 100));
    const buttons = [...document.querySelectorAll('button')].filter(visible);
    const missingButtons = buttons.filter(button => {
      const text = button.innerText.trim().replace(/\s+/g, ' ');
      const hasText = text && !/^[×x✕✖☰≡⌕▶▦▤⇄▧♢🔔⚙▥?]+$/u.test(text);
      return !hasText && !button.getAttribute('aria-label') &&
        !button.getAttribute('aria-labelledby') && !button.getAttribute('title');
    }).map(button => button.id || button.className || button.outerHTML.slice(0, 100));
    const size = element => {
      const rect = element.getBoundingClientRect();
      return { width: Math.round(rect.width * 10) / 10, height: Math.round(rect.height * 10) / 10 };
    };
    const tooSmallButtons = buttons.filter(button => {
      const rect = button.getBoundingClientRect();
      return rect.width < 48 || rect.height < 48;
    }).map(button => ({ label: button.innerText.trim().slice(0, 40), size: size(button) }));
    const tooSmallFields = controls.filter(element => {
      const rect = element.getBoundingClientRect();
      return rect.width < 48 || rect.height < 48;
    }).map(element => ({ id: element.id || element.name || element.tagName, size: size(element) }));
    const textSelectors = [
      'label', '.hint', '.note', '.panel-sub', '.metric-top', '.metric-foot',
      '.nav-label', '.tab', '.link-btn', '.alert-date', 'th', '.status',
      '.footer-note', '.modal-head p', '.notification-permission-copy span',
      '.notification-setup-note', '.notification-setup-point', '.settings-card p', '.empty p',
      '.section-label', '.reminder-option small', '.product-cell small'
    ];
    const smallText = [];
    for (const selector of textSelectors) {
      for (const element of document.querySelectorAll(selector)) {
        if (!visible(element)) continue;
        const fontSize = parseFloat(getComputedStyle(element).fontSize);
        if (fontSize < 12) smallText.push({ selector, text: element.textContent.trim().slice(0, 45), px: Math.round(fontSize * 10) / 10 });
      }
    }
    const contrastTargets = [
      'label', '.hint', '.note', '.panel-sub', '.metric-top', '.metric-foot',
      '.nav-label', '.tab', '.link-btn', '.alert-date', 'th', '.status',
      '.footer-note', '.modal-head p', '.notification-permission-copy span',
      '.notification-setup-note', '.notification-setup-point', '.settings-card p', '.empty p',
      '.section-label', '.reminder-option small', '.product-cell small', '.nav-btn',
      '.sidebar-action-btn', '.btn'
    ];
    const parseColor = value => {
      const match = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      return match ? [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])] : null;
    };
    const blend = (foreground, background) => {
      const alpha = foreground[3];
      return [0, 1, 2].map(i => foreground[i] * alpha + background[i] * (1 - alpha)).concat([1]);
    };
    const relative = color => {
      const channels = color.slice(0, 3).map(v => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    };
    const ratio = (foreground, background) => {
      const a = relative(foreground), b = relative(background);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const contrastFailures = [];
    const seen = new Set();
    for (const selector of contrastTargets) {
      for (const element of document.querySelectorAll(selector)) {
        if (!visible(element)) continue;
        const textColor = parseColor(getComputedStyle(element).color);
        if (!textColor) continue;
        let ancestor = element, background = [255, 255, 255, 1];
        while (ancestor && ancestor !== document.documentElement) {
          const candidate = parseColor(getComputedStyle(ancestor).backgroundColor);
          if (candidate && candidate[3] > 0) {
            background = candidate[3] < 1 ? blend(candidate, background) : candidate;
            if (candidate[3] === 1) break;
          }
          ancestor = ancestor.parentElement;
        }
        const effectiveText = textColor[3] < 1 ? blend(textColor, background) : textColor;
        const value = ratio(effectiveText, background);
        if (value < 4.5) {
          const key = selector + '|' + element.textContent.trim().slice(0, 32) + '|' + value.toFixed(2);
          if (!seen.has(key)) {
            seen.add(key);
            contrastFailures.push({ selector, text: element.textContent.trim().slice(0, 35), ratio: Math.round(value * 100) / 100 });
          }
        }
      }
    }
    const wrappingProblems = [];
    for (const selector of ['.head-actions', '.modal-foot', '.tour-actions', '.toolbar', '.tabs']) {
      for (const element of document.querySelectorAll(selector)) {
        if (!visible(element)) continue;
        const style = getComputedStyle(element);
        if (element.scrollWidth > element.clientWidth + 1 && !['auto', 'scroll'].includes(style.overflowX)) {
          wrappingProblems.push({ selector, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, flexWrap: style.flexWrap });
        }
      }
    }
    return {
      width, font, theme: document.documentElement.dataset.theme || 'light',
      documentWidth: document.documentElement.scrollWidth,
      missingFields,
      missingButtons,
      tooSmallButtons,
      tooSmallFields,
      smallText,
      contrastFailures,
      wrappingProblems
    };
  }, { width: viewport, font: fontName });
}

(async () => {
  const server = http.createServer(serveFile);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const url = 'http://127.0.0.1:' + address.port + '/';
  const browser = await chromium.launch({ headless: true });
  const timings = [];
  const audits = [];
  try {
    for (const width of [320, 360]) {
      for (let repeat = 0; repeat < 3; repeat++) {
        const context = await browser.newContext({
          viewport: { width, height: 900 },
          deviceScaleFactor: 1,
          serviceWorkers: 'block'
        });
        const page = await context.newPage();
        const vendorScriptRequests = [];
        page.on('request', request => {
          const pathname = new URL(request.url()).pathname;
          if (/^\/vendor\/(?:supabase\.js|xlsx\.full\.min\.js)$/i.test(pathname)) vendorScriptRequests.push(pathname);
        });
        await page.route('https://xvsagsfuejuzfkkysdgv.supabase.co/**', route =>
          route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
        await page.addInitScript(() => {
          window.__medstockDashboardReadyMs = null;
          const observer = new MutationObserver(() => {
            if (document.querySelector('#main .page-head h1')) {
              requestAnimationFrame(() => {
                if (window.__medstockDashboardReadyMs === null) window.__medstockDashboardReadyMs = performance.now();
              });
              observer.disconnect();
            }
          });
          observer.observe(document, { childList: true, subtree: true });
        });
        const started = Date.now();
        await page.goto(url, { waitUntil: 'load', timeout: 30000 });
        await page.waitForSelector('#main .page-head h1', { state: 'visible', timeout: 15000 });
        const measured = await page.evaluate(() => {
          const navigation = performance.getEntriesByType('navigation')[0];
          const paints = performance.getEntriesByType('paint');
          return {
            dashboardReadyMs: window.__medstockDashboardReadyMs ?? performance.now(),
            domInteractiveMs: navigation ? navigation.domInteractive : null,
            domContentLoadedMs: navigation ? navigation.domContentLoadedEventEnd : null,
            loadEventEndMs: navigation ? navigation.loadEventEnd : null,
            firstContentfulPaintMs: paints.find(item => item.name === 'first-contentful-paint')?.startTime ?? null,
            blockingVendorScripts: [...document.scripts].filter(script => script.src && !script.async && !script.defer).map(script => new URL(script.src).pathname),
            vendorScriptTags: [...document.scripts].filter(script => script.src && /\/vendor\/(?:supabase\.js|xlsx\.full\.min\.js)$/i.test(new URL(script.src).pathname)).map(script => new URL(script.src).pathname)
          };
        });
        measured.elapsedFromNavigationMs = Date.now() - started;
        measured.vendorScriptRequests = [...vendorScriptRequests];
        measured.width = width;
        timings.push(measured);
        await context.close();
      }
    }

    for (const width of [320, 360]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        deviceScaleFactor: 1,
        serviceWorkers: 'block'
      });
      const page = await context.newPage();
      await page.route('https://xvsagsfuejuzfkkysdgv.supabase.co/**', route =>
        route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
      await page.goto(url, { waitUntil: 'load', timeout: 30000 });
      await page.waitForSelector('#main .page-head h1', { state: 'visible', timeout: 15000 });

      const themeModes = process.argv.includes('--issue-22') ? ['light', 'dark'] : ['light'];
      for (const theme of themeModes) {
        for (const font of [{ name: 'normal', scale: 1 }, { name: 'extra-large', scale: 1.25 }]) {
          const applyAuditPreferences = () => page.evaluate(({ themeName, scale }) => {
            document.documentElement.dataset.theme = themeName;
            document.documentElement.style.setProperty('--app-font-scale', String(scale));
          }, { themeName: theme, scale: font.scale });
          await applyAuditPreferences();
        const dashboardAudit = await readUiAudit(page, width, font.name);
        dashboardAudit.page = 'dashboard';
        audits.push(dashboardAudit);

        for (const pageName of ['inventory', 'movements', 'discarded', 'alerts', 'equipment', 'reports', 'settings', 'notifications']) {
          await page.locator('#mobileMenuToggle').click();
          await page.locator('.nav-btn[data-page="' + pageName + '"]').click();
          await page.waitForTimeout(30);
          await applyAuditPreferences();
          const audit = await readUiAudit(page, width, font.name);
          audit.page = pageName;
          audits.push(audit);
        }

        if (font.name === 'normal') {
          await page.locator('#authSignInBtn').click();
          await applyAuditPreferences();
          const authAudit = await readUiAudit(page, width, font.name);
          authAudit.page = 'sign-in modal';
          audits.push(authAudit);
          await page.locator('.modal-backdrop.open [data-close]').first().click();
          await page.locator('#mobileMenuToggle').click();
          await page.locator('.nav-btn[data-page="equipment"]').click();
          await page.locator('[data-action="add-equipment"]').click();
          await applyAuditPreferences();
          const equipmentAudit = await readUiAudit(page, width, font.name);
          equipmentAudit.page = 'add-equipment modal';
          audits.push(equipmentAudit);
          await page.locator('.modal-backdrop.open [data-close]').first().click();
        }
        }
      }
      await context.close();
    }

    const summary = {
      baseline: process.argv.includes('--baseline'),
      startup: {
        widths: [320, 360],
        runsPerWidth: 3,
        medianByWidth: [320, 360].map(width => {
          const group = timings.filter(item => item.width === width);
          const values = key => median(group.map(item => item[key]).filter(Number.isFinite));
          return {
            width,
            dashboardReadyMs: Math.round(values('dashboardReadyMs')),
            firstContentfulPaintMs: Math.round(values('firstContentfulPaintMs')),
            domContentLoadedMs: Math.round(values('domContentLoadedMs')),
            loadEventEndMs: Math.round(values('loadEventEndMs')),
            blockingVendorScripts: group[0].blockingVendorScripts,
            vendorScriptRequests: [...new Set(group.flatMap(item => item.vendorScriptRequests || []))]
          };
        }),
        rawRuns: timings
      },
      ui: audits.map(item => ({
        page: item.page,
        width: item.width,
        font: item.font,
        documentWidth: item.documentWidth,
        missingFields: item.missingFields.length,
        missingFieldExamples: item.missingFields.slice(0, 5),
        missingButtons: item.missingButtons.length,
        missingButtonExamples: item.missingButtons.slice(0, 5),
        under48Buttons: item.tooSmallButtons.length,
        under48ButtonExamples: item.tooSmallButtons.slice(0, 5),
        under48Fields: item.tooSmallFields.length,
        under48FieldExamples: item.tooSmallFields.slice(0, 5),
        textUnder12: item.smallText.length,
        textUnder12Examples: item.smallText.slice(0, 5),
        contrastFailures: item.contrastFailures.length,
        contrastExamples: item.contrastFailures.slice(0, 5),
        wrappingProblems: item.wrappingProblems
      }))
    };
    console.log('MEDSTOCK_ISSUES_20_25_DIAGNOSTICS=' + JSON.stringify(summary));
    const issueSelection = process.argv.filter(argument => /^--issue-(?:25|24|22|23|20)$/.test(argument));
    const selectedIssues = new Set(issueSelection.map(argument => argument.slice('--issue-'.length)));
    if (!process.argv.includes('--baseline')) {
      const failures = [];
      if (selectedIssues.has('20')) {
        const appSource = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
        assert.ok(!appSource.includes('<script src="vendor/supabase.js"></script>'), 'Supabase must not block initial HTML parsing.');
        assert.ok(!appSource.includes('<script src="vendor/xlsx.full.min.js"></script>'), 'XLSX must not block initial HTML parsing.');
        assert.ok(appSource.includes("loadVendorScript('vendor/supabase.js','supabase')"), 'Supabase must load on demand.');
        assert.ok(appSource.includes("loadVendorScript('vendor/xlsx.full.min.js','XLSX')"), 'XLSX must load on demand.');
        for (const measurement of timings) {
          assert.ok(!measurement.vendorScriptRequests?.length, 'Cold startup at ' + measurement.width + 'px must not request a heavy vendor bundle.');
          assert.ok(!measurement.blockingVendorScripts.some(source => /\/vendor\/(?:supabase|xlsx)/i.test(source)), 'Cold startup at ' + measurement.width + 'px must not block on a heavy vendor bundle.');
        }
      }
      for (const audit of audits) {
        if (!selectedIssues.size || selectedIssues.has('25')) {
          if (audit.missingFields.length) failures.push(audit.page + ' has controls without accessible labels at ' + audit.width);
          if (audit.missingButtons.length) failures.push(audit.page + ' has icon-only buttons without accessible names at ' + audit.width);
        }
        if (!selectedIssues.size || selectedIssues.has('24')) {
          if (audit.tooSmallButtons.length) failures.push(audit.page + ' has buttons below 48px at ' + audit.width);
          if (audit.tooSmallFields.length) failures.push(audit.page + ' has fields below 48px at ' + audit.width);
        }
        if (!selectedIssues.size || selectedIssues.has('22')) {
          if (audit.smallText.length) failures.push(audit.page + ' has labels/help text below 12px at ' + audit.width);
          if (audit.contrastFailures.length) failures.push(audit.page + ' has text contrast below WCAG AA at ' + audit.width);
        }
        if (!selectedIssues.size || selectedIssues.has('23')) {
          if (audit.documentWidth > audit.width) failures.push(audit.page + ' has horizontal overflow at ' + audit.width);
          if (audit.wrappingProblems.length) failures.push(audit.page + ' has crowded non-wrapping control groups at ' + audit.width);
        }
      }
      assert.deepEqual(failures, [], failures.join('\n'));
    }
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
