#!/usr/bin/env node
// Nghiệm thu dữ liệu chung trong Chromium thật: thích, bình luận, báo cáo, góp ý — nối vào mock Supabase.
// Usage: node pipeline/qa-community-ui.mjs [http://127.0.0.1:4179/?page=courses]
// Cần bản build: npm run build && npm run preview
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { ROOT } from './lib/util.mjs';

const BASE_URL = process.argv[2] || 'http://127.0.0.1:4179/?page=courses';
const MOCK_PORT = Number(process.env.MOCK_PORT || 8801);
const MOCK_URL = `http://127.0.0.1:${MOCK_PORT}`;
const ANON_KEY = 'mock-anon-key';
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

const mock = spawn(process.execPath, [path.join(ROOT, 'pipeline/mock-supabase.mjs'), String(MOCK_PORT)], {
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
      const response = await fetch(`${MOCK_URL}/_state`);
      if (response.ok) {
        clearInterval(probe);
        resolve();
      }
    } catch {
      /* server chưa nghe cổng */
    }
    if (Date.now() - started > 15000) {
      clearInterval(probe);
      reject(new Error('mock-supabase không khởi động được'));
    }
  }, 250);
});

const state = async () => fetch(`${MOCK_URL}/_state`).then((response) => response.json());
const resetState = async () => {
  await fetch(`${MOCK_URL}/_reset`, { method: 'POST' });
};

fs.mkdirSync(OUT_DIR, { recursive: true });
const browser = await chromium.launch({ executablePath: EXECUTABLE });

for (const view of [
  { width: 1440, height: 900, tag: 'desktop' },
  { width: 360, height: 740, tag: 'mobile' },
]) {
  const label = view.tag;
  const stamp = Date.now().toString(36).slice(-4);
  await resetState();
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err.message)));

  await page.goto(BASE_URL, { waitUntil: 'load' });
  await page.waitForSelector('.course-title-btn, .course-card-title button', { timeout: 30000 });

  // ---- Luồng 1: chưa cấu hình kho ----
  await page.locator('.course-title-btn, .course-card-title button').first().click();
  await page.waitForSelector('.community-section', { timeout: 10000 });
  const courseId = await page.evaluate(async () => {
    const list = await fetch(`${new URL('data/courses.json', location.href).pathname}`).then((r) => r.json());
    const title = document.querySelector('.drawer h2')?.textContent?.trim();
    return list.find((item) => item.title === title)?.id ?? null;
  });
  const closed = await page.locator('.community-section').innerText();
  check(`${label}: drawer nhắc cấu hình khi chưa có kho`, /Cấu hình dữ liệu chung/.test(closed), closed.slice(0, 50).replace(/\n/g, ' '));
  check(`${label}: chưa cấu hình thì không có nút thích`, (await page.locator('.like-btn').count()) === 0);

  await page.locator('.community-section button:has-text("Cấu hình dữ liệu chung")').click();
  await page.waitForSelector('.ai-modal', { timeout: 5000 });
  const group = await page.locator('.ai-group').innerText();
  check(`${label}: hộp cấu hình có mục dữ liệu chung`, /dữ liệu chung/i.test(group) && /chưa cấu hình/i.test(group), group.replace(/\n/g, ' '));

  const storeInputs = page.locator('.ai-modal .ai-group ~ .ai-field input');
  await storeInputs.nth(0).fill('supabase.example');
  await page.locator('.ai-modal button:has-text("Lưu kho chung")').click();
  const badUrl = await page.locator('.ai-notice').innerText();
  check(`${label}: URL sai bị chặn trước khi gọi mạng`, /không hợp lệ/i.test(badUrl), badUrl.slice(0, 60));

  await storeInputs.nth(0).fill(`${MOCK_URL}/`);
  await storeInputs.nth(1).fill(ANON_KEY);
  await page.locator('.ai-modal button:has-text("Kiểm tra kho")').click();
  const settled = page.locator('.ai-notice').filter({ hasNotText: 'Đang kiểm tra' });
  await settled.waitFor({ state: 'visible', timeout: 15000 });
  const probeNote = await settled.innerText();
  check(`${label}: kiểm tra kho xác nhận anon key + RLS`, /PostgREST trả lời/.test(probeNote), probeNote.slice(0, 70));

  await page.locator('.ai-modal button:has-text("Lưu kho chung")').click();
  await page.waitForTimeout(200);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('ccr:store') || '{}'));
  check(`${label}: lưu cấu hình, cắt xong dấu / cuối URL`, saved.url === MOCK_URL, String(saved.url));
  const visibleModal = await page.locator('.ai-modal').innerText();
  check(`${label}: anon key hiển thị dạng che`, !visibleModal.includes(ANON_KEY) && /mock…-key/.test(visibleModal), visibleModal.match(/Đang lưu: \S+/)?.[0] ?? '');
  await page.screenshot({ path: path.join(OUT_DIR, `community-${label}-settings.png`) });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  check(`${label}: Escape chỉ đóng hộp cấu hình`, (await page.locator('.ai-modal').count()) === 0 && (await page.locator('.drawer').count()) === 1);

  // ---- Luồng 2: lượt thích ----
  await page.locator('.community-section').scrollIntoViewIfNeeded();
  check(`${label}: nhãn chưa kiểm duyệt hiện khi kho đã bật`, (await page.locator('.community-unmoderated').count()) === 1);
  await page.locator('.like-btn').click();
  await page.waitForSelector('.like-btn.is-on', { timeout: 10000 });
  const likedState = await state();
  check(`${label}: máy chủ nhận đúng một lượt thích`, likedState.likes.length === 1 && likedState.likes[0].course_id === courseId, JSON.stringify(likedState.likes[0] ?? {}));
  const likeLine = await page.locator('.community-actions').innerText();
  check(`${label}: số lượt thích lấy từ máy chủ`, /1 lượt thích/.test(likeLine), likeLine.replace(/\n/g, ' '));

  // ---- Luồng 3: bình luận + nhãn kiểm duyệt + nhịp gửi ----
  const note = `Trắc nghiệm QA ${label} ${stamp} — môn này cần xem lại lịch đồ án.`;
  await page.locator('.community-form input').fill(`Người thử ${label}`);
  await page.locator('.community-form textarea').fill(note);
  const counter = await page.locator('.community-form .char-count').innerText();
  check(`${label}: đếm ký tự theo đúng nội dung`, counter.startsWith(String(note.length)), counter);
  await page.locator('.community-form button[type="submit"]').click();
  await page.waitForSelector('.community-item', { timeout: 15000 });
  const commentState = await state();
  check(`${label}: bình luận nằm trong kho, đúng tác giả`, commentState.comments.length === 1 && commentState.comments[0].author === `Người thử ${label}`, commentState.comments[0]?.body?.slice(0, 30) ?? '');
  const posted = await page.locator('.community-item').first().innerText();
  check(`${label}: bình luận render nguyên văn, có nhãn thời gian`, posted.includes(note) && /cách đây|vừa xong/.test(posted), posted.slice(0, 40).replace(/\n/g, ' '));
  check(`${label}: báo gửi thành công`, (await page.locator('.community-notice').count()) === 1);
  await page.screenshot({ path: path.join(OUT_DIR, `community-${label}-comments.png`) });

  // Hai lượt gửi liền của cùng một visitor thẳng vào PostgREST, bỏ qua trần nhịp phía máy khách.
  const bypass = await page.evaluate(
    async ({ mockUrl, key, body }) => {
      const post = async () => {
        const response = await fetch(`${mockUrl}/rest/v1/course_comments`, {
          method: 'POST',
          headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify([{ course_id: 'qa-course-id', visitor: 'visitor-bypass-cooldown', body }]),
        });
        return { status: response.status, message: (await response.text()).slice(0, 80) };
      };
      await post();
      return post();
    },
    { mockUrl: MOCK_URL, key: ANON_KEY, body: 'bỏ qua trần nhịp phía máy khách' },
  );
  check(`${label}: RLS chặn gửi dồn cả khi bỏ qua client`, bypass.status === 403, JSON.stringify(bypass));

  await page.locator('.community-form textarea').fill('Bình luận thứ hai ngay sau đó.');
  await page.locator('.community-form button[type="submit"]').click();
  const cooldown = await page.locator('.digest-error').innerText();
  check(`${label}: chặn hai bình luận trong 60 giây`, /chờ \d+ giây/i.test(cooldown), cooldown.replace(/\n/g, ' ').slice(0, 50));

  // ---- Luồng 4: báo cáo bình luận ----
  await page.locator('.community-report').first().click();
  await page.waitForSelector('.community-reported', { timeout: 10000 });
  const reportState = await state();
  check(`${label}: báo cáo được ghi, không lộ danh tính`, reportState.reports.length === 1 && reportState.reports[0].comment_id === commentState.comments[0].id, JSON.stringify(reportState.reports[0] ?? {}).slice(0, 80));

  // ---- Luồng 5: tải lại vẫn đọc được dữ liệu chung ----
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.course-title-btn, .course-card-title button', { timeout: 30000 });
  await page.locator('.course-title-btn, .course-card-title button').first().click();
  await page.waitForSelector('.community-section', { timeout: 10000 });
  await page.waitForSelector('.community-item', { timeout: 10000 });
  check(`${label}: máy khách khác thấy bình luận đã gửi`, (await page.locator('.community-item').count()) === 1);
  check(`${label}: trạng thái "đã thích" được nhớ lại`, (await page.locator('.like-btn.is-on').count()) === 1);
  let m = await page.evaluate(layout);
  check(`${label}: không tràn ngang khi drawer có dữ liệu chung`, m.overflow <= 1, JSON.stringify(m));

  await page.locator('.like-btn').click();
  await page.waitForTimeout(400);
  const afterUnlike = await state();
  check(`${label}: bỏ thích xoá bản ghi trên máy chủ`, afterUnlike.likes.length === 0 && (await page.locator('.like-btn.is-on').count()) === 0, JSON.stringify(afterUnlike.likes));

  // ---- Luồng 6: form góp ý + bẫy bot ----
  await page.goto(BASE_URL, { waitUntil: 'load' });
  await page.waitForSelector('#gop-y', { timeout: 15000 });
  await page.locator('#gop-y').scrollIntoViewIfNeeded();
  await page.locator('.feedback-form textarea').fill('Góp ý QA: nên thêm đại học Việt Nam vào danh mục quét.');
  await page.evaluate(() => {
    const input = document.querySelector('.hp-field input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'Công ty spam');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('.feedback-form button[type="submit"]').click();
  await page.waitForSelector('.feedback-error', { timeout: 10000 });
  const honeypot = await page.locator('.feedback-error').innerText();
  const afterBot = await state();
  check(`${label}: bẫy bot chặn bản ghi không nhìn thấy`, /form bị từ chối/i.test(honeypot) && afterBot.messages.length === 0, `${honeypot} | messages=${afterBot.messages.length}`);

  await page.evaluate(() => {
    const input = document.querySelector('.hp-field input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('.feedback-form textarea').fill('Góp ý QA: nên thêm đại học Việt Nam vào danh mục quét.');
  await page.locator('.feedback-form button[type="submit"]').click();
  await page.waitForSelector('.feedback-done', { timeout: 10000 });
  const afterSend = await state();
  check(`${label}: góp ý vào được contact_messages`, afterSend.messages.length === 1 && afterSend.messages[0].body.includes('đại học Việt Nam'), afterSend.messages[0]?.body?.slice(0, 30) ?? '');
  await page.screenshot({ path: path.join(OUT_DIR, `community-${label}-feedback.png`) });
  m = await page.evaluate(layout);
  check(`${label}: dải góp ý không tràn ngang`, m.overflow <= 1, JSON.stringify(m));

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
