#!/usr/bin/env node
// Sinh bản tóm tắt môn học bằng endpoint OpenAI-compatible, ghi vào web/public/data/digests.json.
// Chỉ gửi dữ liệu đã công khai mà scanner thu được; khoá API lấy từ .env do người dùng điền.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs } from './lib/util.mjs';
import { config } from './lib/env.mjs';
import { DIGEST_SYSTEM, digestInput, parseDigest } from './lib/digest-prompt.mjs';

const args = parseArgs(process.argv.slice(2));
const cfg = config();
const DRY = args.dry === true;
const FORCE = Boolean(args.force);
const LIMIT = Number(args.limit || process.env.MAX_DIGESTS_PER_RUN || 40);
const DELAY_MS = Number(args.delay || process.env.DIGEST_DELAY_MS || 500);
const COURSES_FILE = path.join(ROOT, 'web/public/data/courses.json');
const OUT_FILE = path.join(ROOT, 'web/public/data/digests.json');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function hashOf(course) {
  return crypto.createHash('sha256').update(JSON.stringify(digestInput(course))).digest('hex').slice(0, 16);
}

function loadCourses() {
  if (!fs.existsSync(COURSES_FILE)) {
    console.error('Chưa có web/public/data/courses.json — chạy `npm run scan` trước.');
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(COURSES_FILE, 'utf8'));
}

function loadExisting() {
  try {
    const data = JSON.parse(fs.readFileSync(OUT_FILE, 'utf8'));
    return data.digests && typeof data.digests === 'object' ? data.digests : {};
  } catch {
    return {};
  }
}

async function callModel(course, jsonMode) {
  const body = {
    model: cfg.openaiModel,
    temperature: 0.3,
    messages: [
      { role: 'system', content: DIGEST_SYSTEM },
      { role: 'user', content: JSON.stringify(digestInput(course), null, 1) },
    ],
  };
  if (jsonMode) body.response_format = { type: 'json_object' };

  const response = await fetch(`${cfg.openaiBaseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${cfg.openaiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(cfg.timeoutMs * 2),
  });

  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 240);
    const error = new Error(`HTTP ${response.status}: ${detail}`);
    error.status = response.status;
    throw error;
  }
  const payload = await response.json();
  return payload?.choices?.[0]?.message?.content || '';
}

async function summarise(course) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await callModel(course, true);
    } catch (error) {
      // Endpoint không hỗ trợ response_format: thử lại ngay mà không cần chờ.
      if (error.status === 400) return callModel(course, false);
      if (attempt === 3 || !/HTTP (429|5\d\d)/.test(String(error.message))) throw error;
      await sleep(1500 * attempt);
    }
  }
  return '';
}

async function main() {
  if (!cfg.openaiKey) {
    console.error('Thiếu OPENAI_API_KEY trong .env — không gọi được endpoint tóm tắt.');
    process.exit(1);
  }
  const courses = loadCourses();
  const digests = loadExisting();
  const wanted = args.course
    ? new Set(String(args.course).split(',').map((value) => value.trim().toLowerCase()))
    : null;

  const queue = courses
    .filter((course) => (wanted ? wanted.has(String(course.id).toLowerCase()) : true))
    .filter((course) => {
      const current = digests[course.id];
      return FORCE || !current || current.hash !== hashOf(course);
    })
    // Môn đã đủ bằng chứng và có nhiều tài liệu thì tóm tắt có giá trị hơn.
    .sort((a, b) => (b.materials || []).length - (a.materials || []).length || (b.confidence || 0) - (a.confidence || 0));

  const batch = wanted ? queue : queue.slice(0, LIMIT);
  console.log(
    `${courses.length} môn · ${queue.length} cần tóm tắt · lượt này ${batch.length}` +
      (DRY ? ' (dry-run)' : '') + ` · endpoint ${cfg.openaiBaseUrl} model ${cfg.openaiModel}`,
  );
  if (DRY) {
    for (const course of batch.slice(0, 15)) console.log(`  · ${course.id} (${(course.materials || []).length} tài liệu)`);
    if (batch.length > 15) console.log(`  … còn ${batch.length - 15} môn nữa`);
    return;
  }

  let done = 0;
  let failed = 0;
  for (const course of batch) {
    try {
      const parsed = parseDigest(await summarise(course), course);
      if (!parsed.ok) {
        failed += 1;
        console.warn(`  ✗ ${course.id}: ${parsed.error}`);
        continue;
      }
      digests[course.id] = { ...parsed.digest, hash: hashOf(course), generatedAt: new Date().toISOString() };
      done += 1;
      console.log(`  ✓ ${course.id} · ${parsed.digest.readFirst.length} gợi ý đọc trước`);
    } catch (error) {
      failed += 1;
      console.warn(`  ✗ ${course.id}: ${String(error.message || error).slice(0, 160)}`);
    }
    await sleep(DELAY_MS);
  }

  const ordered = Object.fromEntries(Object.entries(digests).sort(([a], [b]) => a.localeCompare(b)));
  const tmp = `${OUT_FILE}.tmp`;
  fs.writeFileSync(
    tmp,
    `${JSON.stringify(
      { generatedAt: new Date().toISOString(), model: cfg.openaiModel, count: Object.keys(ordered).length, digests: ordered },
      null,
      1,
    )}\n`,
  );
  fs.renameSync(tmp, OUT_FILE);
  console.log(`Đã ghi ${Object.keys(ordered).length} bản tóm tắt (${done} mới, ${failed} lỗi) → web/public/data/digests.json`);
}

main().catch((error) => {
  console.error('[digest] thất bại:', error);
  process.exit(1);
});
