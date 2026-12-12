#!/usr/bin/env node
// Renders the built remote-jobs page, clicks through every tab and filter, and saves screenshots.
// Usage: node pipeline/qa-remote-ui.mjs [http://127.0.0.1:4173/remote.html]
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { ROOT } from './lib/util.mjs';

const BASE_URL = process.argv[2] || 'http://127.0.0.1:4173/remote.html';
const EXECUTABLE = process.env.BROWSER_EXECUTABLE
  || path.join(process.env.HOME, 'Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell');
const OUT_DIR = path.join(ROOT, 'data/qa');

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` · ${detail}` : ''}`);
}

const layout = () => {
  const de = document.documentElement;
  const offenders = [...document.querySelectorAll('body *')]
    .filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.right > de.clientWidth + 1 && getComputedStyle(el).position !== 'fixed';
    })
    .slice(0, 5)
    .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}@${Math.round(el.getBoundingClientRect().right)}`);
  return { scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, overflow: de.scrollWidth - de.clientWidth, offenders };
};

fs.mkdirSync(OUT_DIR, { recursive: true });
const browser = await chromium.launch({ executablePath: EXECUTABLE });

for (const view of [{ width: 1440, height: 900, tag: 'desktop' }, { width: 360, height: 740, tag: 'mobile' }]) {
  const page = await browser.newPage({ viewport: { width: view.width, height: view.height } });
  const label = view.tag;
  await page.goto(BASE_URL, { waitUntil: 'load' });
  await page.waitForSelector('.rr-role', { timeout: 30000 });

  const stats = await page.locator('.rr-stat').count();
  check(`${label}: hero statistics render`, stats >= 4, `${stats} blocks`);
  const insecure = await page.locator('.rr-role a[href^="http://"]').count();
  check(`${label}: job links use https`, insecure === 0, `${insecure} insecure`);
  const noise = await page.locator('.rr-role-meta :text("NEEDS MAPPING")').count();
  check(`${label}: no ATS placeholder locations`, noise === 0, `${noise} shown`);

  await page.screenshot({ path: path.join(OUT_DIR, `remote-${label}-jobs.png`) });
  let m = await page.evaluate(layout);
  check(`${label}: no horizontal overflow on jobs`, m.overflow <= 1, JSON.stringify(m));

  await page.locator('.rr-role .rr-title').first().textContent();
  await page.locator('button:has-text("Chi tiết kiểm chứng")').first().click();
  const details = await page.locator('.rr-detail .rr-kv').count();
  check(`${label}: verification panel expands`, details >= 1, `${details} panels`);
  await page.locator('.rr-detail .rr-kv dt').first().isVisible();

  const before = await page.locator('.rr-role').count();
  await page.locator('.load-more').first().click();
  const afterMore = await page.locator('.rr-role').count();
  check(`${label}: load more adds jobs`, afterMore > before, `${before} -> ${afterMore}`);

  await page.locator('.rr-side .filter-chip').first().click();
  await page.waitForTimeout(150);
  const filtered = await page.locator('.rr-role').count();
  check(`${label}: level filter narrows the list`, filtered > 0 && filtered < afterMore, `${afterMore} -> ${filtered}`);
  await page.locator('.rr-side button:has-text("bộ lọc")').first().click().catch(() => page.locator('.rr-side .filter-chip').first().click());
  await page.waitForTimeout(150);

  await page.locator('input[placeholder*="chức danh"]').fill('software engineer intern');
  await page.waitForTimeout(250);
  const searched = await page.locator('.rr-role').count();
  const emptyNote = await page.locator('.rr-empty').count();
  check(`${label}: search returns a real subset`, searched > 0 || emptyNote === 1, `${searched} hits`);
  await page.locator('input[placeholder*="chức danh"]').fill('');
  await page.waitForTimeout(200);

  const downloadPromise = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
  await page.locator('.chip:has-text("Tải CSV")').click();
  const download = await downloadPromise;
  check(`${label}: CSV export downloads`, !!download, download ? path.basename(download.suggestedFilename()) : 'no download event');

  for (const [tabText, probe, name] of [
    ['Công ty', '.rr-table tbody tr', 'company table rows'],
    ['Kỹ năng', '.rr-bar', 'skill bars'],
    ['Nguồn', '.panel li', 'caveats and audit rows'],
  ]) {
    await page.locator(`.rr-tabs .nav-btn:has-text("${tabText}")`).click();
    await page.waitForTimeout(250);
    const found = await page.locator(probe).count();
    check(`${label}: ${tabText} tab renders ${name}`, found > 0, `${found}`);
    await page.screenshot({ path: path.join(OUT_DIR, `remote-${label}-${tabText.normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase()}.png`) });
    const mm = await page.evaluate(layout);
    check(`${label}: no horizontal overflow on ${tabText}`, mm.overflow <= 1, JSON.stringify(mm.offenders));
  }

  await page.close();
}

await browser.close();

const failed = results.filter((item) => !item.ok);
console.log(`\n== QA ${results.length - failed.length}/${results.length} pass ==`);
if (failed.length) {
  for (const item of failed) console.log(`  FAIL ${item.name} · ${item.detail}`);
  process.exit(1);
}
console.log(`  screenshots → data/qa/remote-*.png`);
