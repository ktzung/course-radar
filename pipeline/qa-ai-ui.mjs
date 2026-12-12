#!/usr/bin/env node
// Nghiệm thu luồng AI trong drawer: mở môn học, cấu hình endpoint giả, sinh tóm tắt, kiểm cổng phản-hallucination.
// Usage: node pipeline/qa-ai-ui.mjs [http://127.0.0.1:4179/?page=courses]
// Cần bản build: npm run build && npm run preview
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { ROOT } from './lib/util.mjs';

const BASE_URL = process.argv[2] || 'http://127.0.0.1:4179/?page=courses';
const MOCK_PORT = Number(process.env.MOCK_PORT || 8799);
const MOCK_URL = `http://127.0.0.1:${MOCK_PORT}/v1`;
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

const mock = spawn(process.execPath, [path.join(ROOT, 'pipeline/mock-openai.mjs'), String(MOCK_PORT)], {
  stdio: 'ignore',
});
const stopMock = () => {
  try {
    mock.kill('SIGKILL');
  } catch {
    /* already gone */
  }
};
process.on('exit', stopMock);
await new Promise((resolve, reject) => {
  const started = Date.now();
  const probe = setInterval(async () => {
    try {
      const response = await fetch(`${MOCK_URL}/models`);
      if (response.ok) {
        clearInterval(probe);
        resolve();
      }
    } catch {
      /* server chưa sẵn sàng */
    }
    if (Date.now() - started > 15000) {
      clearInterval(probe);
      reject(new Error('mock-openai không khởi động được'));
    }
  }, 250);
});

fs.mkdirSync(OUT_DIR, { recursive: true });

// Fixture: lấy một môn thật rồi gán định dạng tệp, vì bản xuất hiện tại chưa có trường format.
const realCourses = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/public/data/courses.json'), 'utf8'));
const fixture = structuredClone(realCourses.find((course) => (course.materials || []).length >= 3) || realCourses[0]);
fixture.materials = fixture.materials.map((item, index) =>
  index === 0 ? { ...item, url: 'https://web.stanford.edu/class/cs143/lectures/01-intro.pdf', format: 'pdf' } : item,
);
const hostedDigest = {
  generatedAt: '2026-12-12T04:00:00.000Z',
  model: 'ci-model',
  count: 1,
  digests: {
    [fixture.id]: {
      summary:
        'Môn này dẫn các bạn đi từ phân tích từ vựng tới tối ưu mã, mỗi chương kèm một bài tập dựng công cụ thật. ' +
        'Điểm nặng nằm ở đồ án cuối kỳ, nên người học cần chuẩn bị thời gian liên tục thay vì học dồn.',
      readFirst: [{ url: fixture.materials[0].url, why: 'Chương mở đầu, các tuần sau giả định đã đọc.' }],
      gaps: ['Trang môn không nêu điều kiện tiên quyết'],
      hash: 'fixture',
      generatedAt: '2026-12-12T04:00:00.000Z',
    },
  },
};

const browser = await chromium.launch({ executablePath: EXECUTABLE });

for (const view of [
  { width: 1440, height: 900, tag: 'desktop' },
  { width: 360, height: 740, tag: 'mobile' },
]) {
  const label = view.tag;
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err.message)));

  await page.goto(BASE_URL, { waitUntil: 'load' });
  await page.waitForSelector('.course-title-btn, .course-card-title button', { timeout: 30000 });
  check(`${label}: nút AI nằm trên header`, (await page.locator('.ai-trigger').count()) === 1);

  // ---- Luồng 1: dữ liệu thật, chưa cấu hình endpoint ----
  await page.locator('.course-title-btn, .course-card-title button').first().click();
  await page.waitForSelector('.digest-section', { timeout: 10000 });
  const prompt = await page.locator('.digest-section').innerText();
  check(`${label}: drawer nhắc cấu hình AI khi chưa có khoá`, /Cấu hình AI/.test(prompt), prompt.slice(0, 60).replace(/\n/g, ' '));

  await page.locator('.digest-section button:has-text("Cấu hình AI")').click();
  await page.waitForSelector('.ai-modal', { timeout: 5000 });
  check(`${label}: hộp cấu hình có ba trường AI và hai trường kho chung`, (await page.locator('.ai-field input').count()) === 5);

  await page.locator('.ai-field input').nth(0).fill(`${MOCK_URL}/`);
  await page.locator('.ai-field input').nth(1).fill('mock-tutor');
  await page.locator('.ai-field input').nth(2).fill('sk-qa-secret-key');
  await page.locator('.ai-actions button:has-text("Kiểm tra endpoint")').click();
  const settled = page.locator('.ai-notice').filter({ hasNotText: 'Đang kiểm tra' });
  await settled.waitFor({ state: 'visible', timeout: 15000 });
  const probeNote = await settled.innerText();
  check(`${label}: kiểm tra endpoint báo thành công`, /khoá API được chấp nhận/i.test(probeNote), probeNote.slice(0, 80));

  await page.locator('.ai-actions button:has-text("Lưu cấu hình")').click();
  await page.waitForTimeout(200);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('ccr:ai') || '{}'));
  check(`${label}: chuẩn hoá URL bỏ xong /chat/completions`, saved.baseUrl === MOCK_URL, String(saved.baseUrl));

  const visible = await page.locator('.ai-modal').innerText();
  check(`${label}: khoá hiện dạng che, không lộ nguyên văn`, !visible.includes('sk-qa-secret-key') && /sk-q…/.test(visible), visible.match(/Đang lưu: \S+/)?.[0] ?? '');

  await page.screenshot({ path: path.join(OUT_DIR, `ai-${label}-settings.png`) });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  check(`${label}: Escape đóng hộp cấu hình`, (await page.locator('.ai-modal').count()) === 0);
  check(
    `${label}: Escape không đóng luôn drawer bên dưới`,
    (await page.locator('.drawer').count()) === 1,
    `drawer=${await page.locator('.drawer').count()}`,
  );
  await page.screenshot({ path: path.join(OUT_DIR, `ai-${label}-drawer.png`), fullPage: false });

  // ---- Luồng 2: sinh tóm tắt qua endpoint giả ----
  check(`${label}: có nút tóm tắt sau khi lưu cấu hình`, (await page.locator('.digest-section button:has-text("Tóm tắt bằng AI")').count()) === 1);
  await page.locator('.digest-section button:has-text("Tóm tắt bằng AI")').click();
  await page.waitForSelector('.digest-summary', { timeout: 20000 });
  const summary = await page.locator('.digest-summary').innerText();
  check(`${label}: bản tóm tắt render đủ ý`, summary.length > 120, `${summary.length} ký tự`);

  const readUrls = await page.locator('.digest-read a').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('href')));
  const courseMaterials = await page.evaluate(async () => {
    const list = await fetch(`${new URL('data/courses.json', location.href).pathname}`).then((r) => r.json());
    const title = document.querySelector('.drawer h2')?.textContent?.trim();
    const found = list.find((item) => item.title === title);
    return (found?.materials || []).map((item) => item.url);
  });
  const outside = readUrls.filter((url) => !courseMaterials.includes(url));
  check(`${label}: mọi liên kết "đọc trước" có trong danh mục tài liệu`, readUrls.length >= 1 && outside.length === 0, `${readUrls.length} link, lệch ${outside.length}`);
  const gaps = await page.locator('.digest-gaps li').count();
  check(`${label}: mục "trang môn không nêu" hiển thị`, gaps >= 1, `${gaps} mục`);
  const foot = await page.locator('.digest-foot').innerText();
  check(`${label}: ghi rõ do mô hình tạo`, /mô hình mock-tutor tạo/i.test(foot), foot.slice(0, 70).replace(/\n/g, ' '));
  await page.screenshot({ path: path.join(OUT_DIR, `ai-${label}-digest.png`), fullPage: false });

  // ---- Luồng 3: tải lại, cache trong trình duyệt vẫn còn ----
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.course-title-btn, .course-card-title button', { timeout: 30000 });
  await page.locator('.course-title-btn, .course-card-title button').first().click();
  await page.waitForSelector('.digest-summary', { timeout: 10000 });
  check(`${label}: cache bản tóm tắt sau khi tải lại`, (await page.locator('.digest-summary').count()) === 1);
  const origin = await page.locator('.digest-origin').innerText();
  check(`${label}: nhãn nguồn là bản trình duyệt`, /trình duyệt/i.test(origin), origin);

  let m = await page.evaluate(layout);
  check(`${label}: không tràn ngang khi drawer mở`, m.overflow <= 1, JSON.stringify(m));

  // ---- Luồng 4: bản tóm tắt do pipeline tạo sẵn + nhãn định dạng tệp ----
  await page.evaluate(() => localStorage.removeItem('ccr:ai-digests'));
  await page.route('**/data/courses.json', (route) => route.fulfill({ json: [fixture] }));
  await page.route('**/data/digests.json', (route) => route.fulfill({ json: hostedDigest }));
  await page.goto(BASE_URL, { waitUntil: 'load' });
  await page.waitForSelector('.course-title-btn, .course-card-title button', { timeout: 30000 });
  await page.locator('.course-title-btn, .course-card-title button').first().click();
  await page.waitForSelector('.digest-section', { timeout: 10000 });
  const hostedText = await page.locator('.digest-section').innerText();
  check(`${label}: dùng bản tóm tắt có sẵn trong data`, /máy tạo/i.test(hostedText) && (await page.locator('.digest-summary').count()) === 1);
  const badges = await page.locator('.resource-item .fmt-badge').count();
  check(`${label}: nhãn định dạng tệp xuất hiện trong tài nguyên`, badges === 1, `${badges} badge`);
  const hostedOrigin = await page.locator('.digest-origin').innerText();
  const hostedFoot = await page.locator('.digest-foot').innerText();
  check(
    `${label}: bản của pipeline ghi rõ máy của CI`,
    /quét/i.test(hostedOrigin) && /ci-model/.test(hostedFoot),
    `${hostedOrigin} | ${hostedFoot.slice(0, 40)}`,
  );
  await page.screenshot({ path: path.join(OUT_DIR, `ai-${label}-hosted.png`), fullPage: false });
  m = await page.evaluate(layout);
  check(`${label}: không tràn ngang với bản tóm tắt sẵn`, m.overflow <= 1, JSON.stringify(m));

  check(`${label}: không có lỗi JS`, errors.length === 0, errors.slice(0, 2).join(' | '));
  await context.close();
}

await browser.close();
stopMock();

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} kiểm tra đạt`);
if (failed.length) {
  for (const item of failed) console.log(`· ${item.name} — ${item.detail}`);
  process.exitCode = 1;
}
