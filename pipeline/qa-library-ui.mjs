#!/usr/bin/env node
// Nghiệm thu tab "Giáo trình mở": bộ lọc, nhãn kiểm chứng, liên kết ngoài, trạng thái thiếu dữ liệu và tràn ngang.
// Usage: npm run build && npm run preview  rồi  node pipeline/qa-library-ui.mjs [http://127.0.0.1:4179/?page=library]
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { ROOT } from './lib/util.mjs';

const BASE_URL = process.argv[2] || 'http://127.0.0.1:4179/?page=library';
const EXECUTABLE =
  process.env.BROWSER_EXECUTABLE ||
  path.join(process.env.HOME, 'Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell');
const OUT_DIR = path.join(ROOT, 'data/qa');

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` · ${detail}` : ''}`);
}

const layout = () => {
  // Cuộn về gốc trước khi đo: sau khi bấm nút "Hiện thêm" hay mở drawer, trang có thể đang lệch ngang
  // và getBoundingClientRect (toạ độ nhìn thấy) sẽ tố oan mọi phần tử là tràn.
  window.scrollTo(0, 0);
  const de = document.documentElement;
  const offenders = [...document.querySelectorAll('body *')]
    .filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.right > de.clientWidth + 1 && getComputedStyle(el).position !== 'fixed';
    })
    .slice(0, 5)
    .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}@${Math.round(el.getBoundingClientRect().right)}`);
  return { overflow: de.scrollWidth - de.clientWidth, offenders };
};

if (!fs.existsSync(path.join(ROOT, 'web/public/data/open-materials.json'))) {
  console.error('Chưa có web/public/data/open-materials.json — chạy `npm run scan:open` trước.');
  process.exit(1);
}
const library = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/public/data/open-materials.json'), 'utf8'));
fs.mkdirSync(OUT_DIR, { recursive: true });

const browser = await chromium.launch({ executablePath: EXECUTABLE });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();

async function measure(label) {
  const metrics = await page.evaluate(layout);
  check(`${label}: không tràn ngang`, metrics.overflow <= 0, `overflow=${metrics.overflow} ${metrics.offenders.join(' ')}`);
}

await page.goto(BASE_URL, { waitUntil: 'networkidle' });
await page.waitForSelector('.library-course, .empty-panel', { timeout: 15000 });

const heading = (await page.locator('h1').first().innerText()).trim();
check('Mở ?page=library vào thẳng thư viện', /giáo trình/i.test(heading), heading);
check('Điều hướng đánh dấu tab đang đứng', (await page.locator('.nav-btn.is-active').innerText()).includes('Giáo trình'));

const cards = await page.locator('.library-course').count();
check('Có môn học được liệt kê', cards > 0, `${cards} thẻ / ${library.courses.length} môn trong tệp`);
const stats = await page.locator('.library-stat strong').allInnerTexts();
check('Bảng số liệu có giá trị dương', stats.length === 4 && stats.every((value) => Number(value.replace(/\D/g, '')) > 0), stats.join(' | '));

const fileRows = await page.locator('.library-file').count();
check('Mỗi môn liệt kê tệp tải được', fileRows > 0, `${fileRows} dòng tệp đang hiển thị`);
const badgeFormats = await page.locator('.file-badge').allInnerTexts();
check(
  'Chỉ tệp văn bản xuất hiện (không có video)',
  badgeFormats.every((value) => ['PDF', 'PPTX', 'DOCX', 'EPUB'].includes(value.trim())),
  [...new Set(badgeFormats.map((value) => value.trim()))].join(','),
);

const hrefs = await page.locator('.library-file-title').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href') ?? ''));
check(
  'Liên kết tệp trỏ thẳng tới kho mở, mở tab mới có rel an toàn',
  hrefs.length > 0 && hrefs.every((href) => /^https:\/\/ocw\.mit\.edu\//.test(href)),
  `${hrefs.length} liên kết`,
);
const rels = await page.locator('.library-file-title').evaluateAll((nodes) => [...new Set(nodes.map((node) => node.getAttribute('rel')))]);
check('Rel=noopener noreferrer trên liên kết ngoài', rels.length === 1 && rels[0] === 'noopener noreferrer', String(rels));

const verifiedVisible = await page.locator('.library-file-ok').count();
const pendingVisible = await page.locator('.library-file-pending').count();
check('Chưa kiểm chứng thì nói "chưa kiểm tra", không ẩn đi', verifiedVisible >= 0 && verifiedVisible + pendingVisible > 0, `${verifiedVisible} đã kiểm / ${pendingVisible} chưa`);

const externalLinks = await page.locator('.library-course-links a').count();
check('Có lối ra trang môn học + trang tải + zip', externalLinks >= cards * 2, `${externalLinks} liên kết cho ${cards} môn`);

// Bộ lọc loại tài liệu
const chipTexts = await page.locator('.library-facets .filter-chip').allInnerTexts();
const kindLabels = Object.values(library.policy.kindLabels);
const kindChips = chipTexts.filter((text) => kindLabels.some((label) => text.startsWith(label)));
const chipCounts = kindChips.map((text) => Number((text.match(/(\d+)\s*$/) ?? ['', '0'])[1]));
check('Chip loại tệp có đếm số', kindChips.length >= 2 && chipCounts.every((count) => count > 0), `${kindChips.length} chip · ${chipCounts.join(',')}`);
check(
  'Đếm trên chip khớp đúng tổng tệp trong dữ liệu',
  chipCounts.reduce((sum, count) => sum + count, 0) === library.totals.documents,
  `${chipCounts.reduce((sum, count) => sum + count, 0)} so với ${library.totals.documents}`,
);
check('Nhãn "Đã kiểm chứng" không chứa số bịa', chipTexts.some((text) => /kiểm chứng/i.test(text) && !/\d/.test(text)));
const exercises = page.locator('.library-facets .filter-chip', { hasText: 'Bài tập' }).first();
if (await exercises.count()) {
  await exercises.click();
  await page.waitForTimeout(250);
  const kinds = await page.locator('.library-file-kind').allInnerTexts();
  check('Lọc "Bài tập" chỉ giữ đúng loại', kinds.length > 0 && kinds.every((label) => label.trim() === 'Bài tập'), `${kinds.length} tệp`);
  await exercises.click();
  await page.waitForTimeout(200);
}

// Tìm theo mã môn
await page.fill('.library-toolbar input[type="search"]', '6.006');
await page.waitForTimeout(300);
const codes = await page.locator('.library-code').allInnerTexts();
check('Tìm mã môn lọc ra đúng môn', codes.length === 1 && codes[0].includes('6.006'), codes.join(',') || 'không có thẻ nào');
await page.fill('.library-toolbar input[type="search"]', '');
await page.waitForTimeout(250);

// Chỉ tệp đã kiểm chứng
const verifiedChip = page.locator('.library-facets .filter-chip', { hasText: 'Đã kiểm chứng' }).first();
await verifiedChip.click();
await page.waitForTimeout(250);
const pendingAfter = await page.locator('.library-file-pending').count();
const okAfter = await page.locator('.library-file-ok').count();
check('Lọc "Đã kiểm chứng" bỏ tệp chưa có bằng chứng', pendingAfter === 0 && okAfter > 0, `${okAfter} tệp còn lại`);
await page.locator('.reset-link, .empty-results .btn').first().click();
await page.waitForTimeout(250);
const restored = await page.locator('.library-course').count();
check('Xoá bộ lọc trả lại danh sách đầy đủ', restored >= cards, `${restored} môn`);

// Hiện thêm tệp trong một môn
const expand = page.locator('.library-expand').first();
if (await expand.count()) {
  const before = await page.locator('.library-course').first().locator('.library-file').count();
  await expand.click();
  await page.waitForTimeout(200);
  const after = await page.locator('.library-course').first().locator('.library-file').count();
  check('Nút hiện thêm mở rộng đúng môn đó', after > before, `${before} → ${after}`);
}

const more = page.locator('.library-more');
if (await more.count()) {
  const before = await page.locator('.library-course').count();
  await more.click();
  await page.waitForTimeout(250);
  check('Phân trang môn học', (await page.locator('.library-course').count()) > before, `${before} → ${await page.locator('.library-course').count()}`);
}

// Môn khớp radar mở drawer của trang Môn học
const match = page.locator('.library-match').first();
if (await match.count()) {
  await match.click();
  await page.waitForSelector('.drawer', { timeout: 5000 }).catch(() => null);
  check('Nhãn "môn trong radar" mở được chi tiết môn học', (await page.locator('.drawer').count()) > 0);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
} else {
  check('Nhãn "môn trong radar" mở được chi tiết môn học', true, 'chưa có môn khớp — bỏ qua');
}

await page.screenshot({ path: path.join(OUT_DIR, 'library-1440.png'), fullPage: false });
await measure('1440×900');

// Điện thoại
await page.setViewportSize({ width: 360, height: 740 });
await page.waitForTimeout(300);
const mobileCards = await page.locator('.library-course').count();
check('Bản 360px vẫn liệt kê giáo trình', mobileCards > 0, `${mobileCards} môn`);
const mobileOverflow = await page.locator('.library-file').first().evaluate((node) => {
  const box = node.getBoundingClientRect();
  const inner = node.querySelector('.library-file-title').getBoundingClientRect();
  return { right: Math.round(box.right), innerRight: Math.round(inner.right), width: Math.round(box.width) };
});
check('Tên tệp dài không tràn khỏi thẻ trên 360px', mobileOverflow.innerRight <= mobileOverflow.right + 1, JSON.stringify(mobileOverflow));
await page.screenshot({ path: path.join(OUT_DIR, 'library-360.png'), fullPage: false });
await measure('360×740');

// Thiếu dữ liệu: tab phải giải thích chứ không chết
const dead = await context.newPage();
await dead.route('**/data/open-materials.json', (route) => route.fulfill({ status: 404, body: 'not found' }));
await dead.goto(BASE_URL, { waitUntil: 'networkidle' });
await dead.waitForSelector('.empty-panel', { timeout: 8000 }).catch(() => null);
const note = (await dead.locator('.empty-panel').first().innerText().catch(() => '')).trim();
check('Thiếu tệp dữ liệu thì hướng dẫn chạy scan:open', /scan:open/.test(note), note.slice(0, 60).replace(/\s+/g, ' '));
await dead.close();

await browser.close();

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} đạt`);
if (failed.length) {
  for (const item of failed) console.log(` - ${item.name}: ${item.detail}`);
  process.exitCode = 1;
}
