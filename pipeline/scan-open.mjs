#!/usr/bin/env node
// Thu thập giáo trình mở của MIT OCW → web/public/data/open-materials.json cho thư viện giao diện.
// Chỉ dùng trang công khai (sitemap + /download + /resources/…), tôn trọng robots.txt và nhịp REQUEST_DELAY_MS.
// Một lượt chỉ quét một phần danh mục: kho có gần 200 môn khoa 6, chia nhỏ thì vừa ngân sách Actions, vừa không dồn request.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './lib/env.mjs';
import { openDb } from './lib/db.mjs';
import { fetchPage, XML_TYPES } from './lib/http.mjs';
import { robotsFor } from './lib/robots.mjs';
import { verifyMaterials } from './lib/resources.mjs';
import {
  OCW_DOCUMENT_FORMATS,
  OCW_KIND_LABELS,
  filterDepartments,
  newestPerCode,
  ocwKindOf,
  ocwSectionsToExpand,
  parseOcwDownloadPage,
  parseOcwResourcePage,
  parseOcwSlug,
  parseSitemapIndex,
  rankForRadar,
  topicsOf,
} from './lib/open-materials.mjs';
import { ROOT, parseArgs, readJson, writeJson } from './lib/util.mjs';

const cfg = config();
const args = parseArgs(process.argv.slice(2));
const registry = readJson(path.join(ROOT, 'config/open-materials.json'));
const OUT_FILE = path.join(ROOT, 'web/public/data/open-materials.json');
const COURSES_FILE = path.join(ROOT, 'web/public/data/courses.json');
const DRY = args.dry === true;
const now = new Date();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const source = (registry.sources ?? []).find((item) => item.id === (args.source || 'mit-ocw') && item.enabled !== false);
if (!source) {
  console.error(`Không tìm thấy nguồn "${args.source || 'mit-ocw'}" đã bật trong config/open-materials.json.`);
  process.exit(1);
}

const limits = registry.limits ?? {};
const ciRun = process.env.CI === 'true';
const maxCourses = Number(args.limit || process.env.OPEN_MAX_COURSES_PER_RUN || limits.maxCoursesPerRun || 12);
const expandSections = Number(args.expand || process.env.OPEN_SECTIONS_PER_COURSE || limits.sectionsPerCourse || 3);
const verifyBudget = Number(args.verify ?? process.env.OPEN_VERIFY_PER_RUN ?? limits.verifyPerRun ?? 40);
const docsPerCourse = Number(args.docs || limits.docsPerCourse || 24);
const refreshDays = Number(args.refreshDays || limits.refreshDays || 120);
const harvestAll = Boolean(args.all);
// Mỗi môn mất 2–6 request, chưa kể HEAD kiểm tệp. Trần giờ bảo đảm lượt ngày trên Actions còn thời gian
// commit và phát hành thay vì bị Actions cắt giữa chừng; hết giờ thì phần còn lại lượt sau quét tiếp.
const budgetMin = Number(process.env.OPEN_TIME_BUDGET_MIN || (ciRun ? 12 : 0));

const stats = { pages: 0, blocked: 0, failed: 0, harvested: 0, expanded: 0, verified: 0, dropped: 0 };
const db = openDb(args.db ? path.resolve(ROOT, args.db) : undefined);
const topics = db.getTopics();

async function getDocument(url, { xml = false } = {}) {
  const robots = await robotsFor(url, { userAgent: cfg.userAgent, delayMs: cfg.requestDelayMs });
  if (!robots.allowed) {
    stats.blocked += 1;
    console.warn(`  robots.txt chặn ${robots.reason} — bỏ ${url}`);
    return null;
  }
  const result = await fetchPage(url, {
    userAgent: cfg.userAgent,
    timeoutMs: cfg.timeoutMs,
    contentTypes: xml ? XML_TYPES : undefined,
    accept: xml ? 'application/xml,text/xml,*/*;q=0.1' : undefined,
  });
  if (!result.ok) {
    stats.failed += 1;
    console.warn(`  ${result.reason || `http-${result.status}`} — bỏ ${url}`);
    return null;
  }
  stats.pages += 1;
  return result.html;
}

function radarCourses() {
  if (!fs.existsSync(COURSES_FILE)) return [];
  const list = readJson(COURSES_FILE);
  return Array.isArray(list) ? list.map((course) => ({ id: course.id, title: course.title, courseCode: course.courseCode })) : [];
}

async function buildCatalog() {
  console.log(`Danh mục ${source.name}: ${source.sitemapIndex}`);
  const xml = await getDocument(source.sitemapIndex, { xml: true });
  if (!xml) {
    console.error('Không lấy được sitemap — dừng, giữ dữ liệu đang có.');
    return [];
  }
  const entries = newestPerCode(filterDepartments(parseSitemapIndex(xml).map(parseOcwSlug).filter(Boolean), source.departments));
  const matched = rankForRadar(entries, radarCourses());
  console.log(`  ${matched.length} môn thuộc khoa ${source.departments.join('/')} (đã gộp bản mới nhất theo mã).`);
  for (const entry of matched) {
    db.upsertOpenCourse(
      {
        source: source.id,
        slug: entry.slug,
        code: entry.code,
        title: entry.title,
        url: entry.url,
        term: entry.term,
        year: entry.year,
        topics: topicsOf(entry.title, topics).map((topic) => topic.id),
        matchedCourseId: entry.matchedCourseId,
        matchScore: entry.matchScore,
      },
      { now },
    );
  }
  return matched;
}

function mergeFiles(...groups) {
  const byUrl = new Map();
  for (const file of groups.flat()) {
    if (!file?.url) continue;
    const previous = byUrl.get(file.url);
    // Trang /resources/ có cùng tệp với /download — giữ bản có nhãn dài hơn, không nhân bản ghi.
    if (previous && (previous.title || '').length >= (file.title || '').length) continue;
    byUrl.set(file.url, file);
  }
  return [...byUrl.values()];
}

async function harvestCourse(course) {
  const downloadUrl = `${course.url}download`;
  const html = await getDocument(downloadUrl);
  if (!html) return null;
  const parsed = parseOcwDownloadPage(html, downloadUrl);
  let files = parsed.files;
  let expanded = 0;
  for (const section of ocwSectionsToExpand(parsed.sections, { max: expandSections })) {
    const page = await getDocument(section.seeAllUrl);
    if (!page) continue;
    const full = parseOcwResourcePage(page, section.seeAllUrl, { sectionKey: section.key, sectionLabel: section.label });
    const before = files.length;
    files = mergeFiles(files, full);
    if (files.length > before) expanded += 1;
  }
  const documents = files.filter((file) => OCW_DOCUMENT_FORMATS.has(file.format));
  return { files, documents, zipUrl: parsed.zipUrl, expanded };
}

async function verifyFiles() {
  const urls = db.pendingOpenFileChecks(source.id, verifyBudget);
  if (!urls.length) return { probed: 0, reused: 0, dead: 0 };
  const { materials, rejected } = await verifyMaterials(
    urls.map((url) => ({ url })),
    {
      cacheGet: (url) => db.getResourceCheck(url, cfg.resourceCacheDays),
      cacheSet: (row) => db.setResourceCheck({ ...row, now }),
      cacheDays: cfg.resourceCacheDays,
      timeoutMs: cfg.resourceTimeoutMs,
      userAgent: cfg.userAgent,
      max: urls.length,
      concurrency: 2,
      now,
    },
  );
  let probed = 0;
  let reused = 0;
  for (const result of [...materials, ...rejected]) {
    // Kết quả quét môn học đã kiểm tra cùng URL thì chép sang bản ghi giáo trình, khỏi gọi lại lần nữa.
    if (result.checkMethod === 'cache') reused += 1;
    else probed += 1;
    db.setOpenFileCheck({ url: result.url, ok: result.verified, status: result.httpStatus, now });
  }
  const dead = rejected.length;
  stats.verified = probed;
  stats.dropped = dead;
  console.log(`  ${probed} tệp mới kiểm tra, ${reused} tệp lấy từ cache, ${dead} tệp không còn tải được.`);
  return { probed, reused, dead };
}

const KIND_ORDER = ['slides', 'notes', 'exercises', 'exams', 'readings', 'projects', 'solutions', 'other'];

function exportLibrary(catalog) {
  const courses = db.listOpenCourses(source.id);
  const filesBySlug = new Map();
  for (const file of db.listOpenFiles(source.id)) {
    if (!OCW_DOCUMENT_FORMATS.has(file.format)) continue;
    if (!filesBySlug.has(file.slug)) filesBySlug.set(file.slug, []);
    filesBySlug.get(file.slug).push(file);
  }

  const items = [];
  let dropped = 0;
  for (const course of courses) {
    const all = filesBySlug.get(course.slug) ?? [];
    if (!all.length) continue;
    const usable = all.filter((file) => file.verified !== false);
    dropped += all.length - usable.length;
    const sorted = [...usable].sort(
      (a, b) =>
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
        String(a.sectionLabel).localeCompare(String(b.sectionLabel)) ||
        String(a.title).localeCompare(String(b.title), 'en'),
    );
    const documents = sorted.slice(0, docsPerCourse).map((file) => ({
      title: file.title,
      url: file.url,
      format: file.format,
      kind: file.kind,
      kindLabel: OCW_KIND_LABELS[file.kind] ?? OCW_KIND_LABELS.other,
      sectionLabel: file.sectionLabel,
      sizeBytes: file.sizeBytes,
      resourceUrl: file.resourceUrl,
      verified: file.verified ?? null,
      httpStatus: file.httpStatus ?? null,
      checkedAt: file.checkedAt ?? null,
    }));
    items.push({
      slug: course.slug,
      code: course.code,
      title: course.title,
      url: course.url,
      downloadUrl: `${course.url}download`,
      zipUrl: course.zipUrl,
      term: course.term,
      year: course.year,
      topics: course.topics,
      matchedCourseId: course.matchedCourseId,
      matchScore: course.matchScore,
      counts: documents.reduce((acc, doc) => ({ ...acc, [doc.kind]: (acc[doc.kind] ?? 0) + 1 }), {}),
      totalDocuments: sorted.length,
      truncated: sorted.length > documents.length,
      verifiedCount: documents.filter((doc) => doc.verified === true).length,
      checkedCount: documents.filter((doc) => doc.verified !== null).length,
      documents,
    });
  }

  items.sort(
    (a, b) =>
      Number(Boolean(b.matchedCourseId)) - Number(Boolean(a.matchedCourseId)) ||
      b.totalDocuments - a.totalDocuments ||
      (b.year ?? 0) - (a.year ?? 0),
  );

  const totals = {
    catalog: catalog.length,
    harvested: items.length,
    documents: items.reduce((sum, course) => sum + course.documents.length, 0),
    available: items.reduce((sum, course) => sum + course.totalDocuments, 0),
    pdf: items.reduce((sum, course) => sum + course.documents.filter((doc) => doc.format === 'pdf').length, 0),
    slides: items.reduce((sum, course) => sum + course.documents.filter((doc) => /pptx?$/.test(doc.format)).length, 0),
    bytes: items.reduce((sum, course) => sum + course.documents.reduce((inner, doc) => inner + (doc.sizeBytes ?? 0), 0), 0),
    verified: items.reduce((sum, course) => sum + course.verifiedCount, 0),
    dropped,
    kinds: items.reduce((acc, course) => {
      for (const doc of course.documents) acc[doc.kind] = (acc[doc.kind] ?? 0) + 1;
      return acc;
    }, {}),
  };

  return {
    generatedAt: now.toISOString(),
    source: {
      id: source.id,
      name: source.name,
      home: source.home,
      license: source.license,
      licenseUrl: source.licenseUrl,
      departments: source.departments,
    },
    policy: {
      crawl: 'sitemap công khai + trang /download của từng môn, theo nhịp REQUEST_DELAY_MS',
      moderation: 'Chỉ liệt kê tệp do trường công bố; tệp kiểm tra không còn tải được thì loại khỏi danh sách.',
      kindLabels: OCW_KIND_LABELS,
    },
    totals,
    courses: items,
  };
}

async function main() {
  const started = Date.now();
  const catalog = await buildCatalog();
  if (!catalog.length) process.exit(1);

  const staleBefore = now.getTime() - refreshDays * 86400000;
  const stored = db.listOpenCourses(source.id);
  const wanted = args.course ? new Set(String(args.course).split(',')) : null;
  const pending = stored
    .filter((course) => (wanted ? wanted.has(course.slug) || wanted.has(course.code) : !course.harvestedAt || new Date(course.harvestedAt).getTime() < staleBefore))
    .sort(
      (a, b) =>
        Number(Boolean(b.matchedCourseId)) - Number(Boolean(a.matchedCourseId)) ||
        (b.year ?? 0) - (a.year ?? 0) ||
        String(a.code).localeCompare(String(b.code)),
    )
    .slice(0, harvestAll || wanted ? Infinity : maxCourses);

  console.log(
    `Quét tệp giáo trình: ${pending.length} môn (bước nhảy ${refreshDays} ngày), mở rộng ${expandSections} mục/môn${
      budgetMin ? `, trần ${budgetMin} phút` : ''
    }${ciRun ? ', nhịp CI' : ''}.`,
  );
  for (const [index, course] of pending.entries()) {
    if (budgetMin && Date.now() - started > budgetMin * 60000) {
      console.log(`  Hết trần ${budgetMin} phút — còn ${pending.length - index} môn để lượt sau.`);
      break;
    }
    const result = await harvestCourse(course);
    if (!result) continue;
    const documents = result.documents;
    stats.harvested += 1;
    stats.expanded += result.expanded;
    console.log(
      `  ${course.code ?? course.slug} — ${documents.length} tệp tài liệu (${result.files.length - documents.length} tệp khác), zip ${result.zipUrl ? 'có' : 'không'}`,
    );
    if (DRY) continue;
    db.syncOpenFiles(
      source.id,
      course.slug,
      documents.map((file) => ({ ...file, kind: file.kind ?? ocwKindOf(file.sectionKey, file.sectionLabel) })),
      { now },
    );
    db.markOpenCourseHarvested({
      source: source.id,
      slug: course.slug,
      documentCount: documents.length,
      zipUrl: result.zipUrl,
      expanded: result.expanded > 0,
      now,
    });
  }

  if (!DRY && verifyBudget > 0) {
    await verifyFiles();
  }

  const library = exportLibrary(catalog);
  console.log(
    `Tổng: ${library.totals.harvested}/${library.totals.catalog} môn có giáo trình, ${library.totals.documents} tệp (${library.totals.pdf} PDF, ${library.totals.slides} slide), ${library.totals.verified} tệp đã kiểm chứng.`,
  );
  if (DRY) {
    console.log('--dry: không ghi tệp.');
    return;
  }
  writeJson(OUT_FILE, library);
  console.log(`Đã ghi ${path.relative(ROOT, OUT_FILE)} (${Math.round(JSON.stringify(library).length / 1024)} kB).`);
  console.log(`Hoàn tất trong ${((Date.now() - started) / 1000).toFixed(0)}s, ${stats.pages} trang đã lấy, ${stats.failed} lỗi, ${stats.blocked} bị robots chặn.`);
}

main().catch((error) => {
  console.error('scan-open thất bại:', error?.stack || error);
  process.exitCode = 1;
});
