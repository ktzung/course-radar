// Hàm thuần cho kho mở (MIT OCW…). Tách khỏi network để pipeline/test đo được chất lượng khớp.
import * as cheerio from 'cheerio';
import { cleanText, normalizeUrl } from './util.mjs';

const OCW_COURSE_RE = /https?:\/\/ocw\.mit\.edu\/courses\/([^/"#?]+)\/?/gi;
const TERM_RE = /^(winter|spring|summer|fall|autumn)$/i;
const STOP = new Set(['introduction','to','of','and','the','a','an','for','in','on','with']);
const SMALL = new Set(['of','and','the','a','an','for','in','on','with','to','at','by']);

export function parseSitemapIndex(xml) {
  const seen = new Set();
  const urls = [];
  for (const match of String(xml ?? '').matchAll(OCW_COURSE_RE)) {
    const slug = match[1];
    const url = `https://ocw.mit.edu/courses/${slug}/`;
    if (seen.has(slug)) continue;
    seen.add(slug);
    urls.push(url);
  }
  return urls;
}

function toTitle(words) {
  return words
    .map((word, index) =>
      !index || !SMALL.has(word) ? word.charAt(0).toUpperCase() + word.slice(1) : word,
    )
    .join(' ');
}

export function parseOcwSlug(url) {
  const slug = decodeURIComponent(String(url ?? '').replace(/\/+$/, '').split('/').pop() || '').toLowerCase();
  if (!slug) return null;
  const parts = slug.split('-');
  const numeric = [];
  let index = 0;
  while (index < parts.length && /^[a-z]?\d+[a-z]?$/.test(parts[index])) {
    numeric.push(parts[index].toUpperCase());
    index += 1;
  }
  const tail = parts.slice(-2);
  const year = /^\d{4}$/.test(tail[1] ?? '') ? Number(tail[1]) : null;
  const term = year && TERM_RE.test(tail[0] ?? '') ? tail[0].toLowerCase() : null;
  const titleParts = parts.slice(index, term ? parts.length - 2 : parts.length);
  const title = toTitle(titleParts.join(' ').replace(/\s+/g, ' ').trim().split(' '));
  if (!title || title.length < 6) return null;

  return {
    slug,
    url: `https://ocw.mit.edu/courses/${slug}/`,
    code: numeric.length ? `${numeric[0]}.${numeric.slice(1).join('')}` : null,
    title,
    term,
    year,
  };
}

// MIT đánh số theo khoa: 6.x là EECS. Lọc theo mã để tránh "security" khớp môn kinh tế học.
export function filterDepartments(entries, prefixes = ['6']) {
  const list = (prefixes ?? ['6']).map(String);
  return (entries ?? []).filter((entry) => {
    if (!entry.code) return false;
    const dept = entry.code.split('.')[0];
    return list.some((prefix) => dept === prefix || dept.startsWith(`${prefix}j`) || dept.startsWith(`${prefix}a`));
  });
}

export function normalizeTitle(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((word) => word && !STOP.has(word));
}

export function titleSimilarity(a, b) {
  const left = new Set(normalizeTitle(a));
  const right = new Set(normalizeTitle(b));
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / Math.min(left.size, right.size);
}

export function topicsOf(title, topics) {
  const haystack = ` ${normalizeTitle(title).join(' ')} `;
  const hits = [];
  for (const topic of topics ?? []) {
    for (const keyword of topic.keywords ?? []) {
      const needle = ` ${normalizeTitle(keyword).join(' ')} `;
      if (needle.length > 2 && haystack.includes(needle)) {
        hits.push({ id: topic.id, label: topic.label, color: topic.color });
        break;
      }
    }
  }
  return hits;
}

// OCW lặp lại một môn theo nhiều học kỳ — giữ bản mới nhất cho mỗi mã.
export function newestPerCode(entries) {
  const best = new Map();
  for (const entry of entries ?? []) {
    const key = entry.code || entry.slug;
    const current = best.get(key);
    if (!current || (entry.year ?? 0) > (current.year ?? 0)) best.set(key, entry);
  }
  return [...best.values()];
}

export function rankForRadar(entries, radarCourses, { minScore = 0.6 } = {}) {
  const withTopics = (entries ?? []).map((entry) => {
    let matched = null;
    let score = 0;
    for (const course of radarCourses ?? []) {
      const codeHit = Boolean(entry.code && course.courseCode && entry.code.replace(/\s/g, '') === String(course.courseCode).replace(/\s/g, ''));
      const titleHit = titleSimilarity(entry.title, course.title);
      const candidate = codeHit ? Math.max(0.9, titleHit) : titleHit;
      if (candidate > score) {
        score = candidate;
        matched = course;
      }
    }
    return { ...entry, matchedCourseId: score >= minScore ? matched?.id ?? null : null, matchScore: Number(score.toFixed(2)) };
  });
  return withTopics.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || b.matchScore - a.matchScore);
}

/** OCW tải được dưới dạng tệp văn bản mới là "giáo trình"; video/audio đã có trang riêng, gộp vào là sai nhãn. */
export const OCW_DOCUMENT_FORMATS = new Set(['pdf', 'ppt', 'pptx', 'doc', 'docx', 'epub']);

export const OCW_KIND_LABELS = {
  slides: 'Slide bài giảng',
  notes: 'Ghi giảng',
  exercises: 'Bài tập',
  solutions: 'Đáp án',
  exams: 'Đề thi',
  readings: 'Tài liệu đọc thêm',
  projects: 'Dự án / Hướng dẫn',
  other: 'Tài liệu khác',
};

// Thứ tự khớp quyết định nhãn: "problem-set-solutions" phải ra Đáp án chứ không phải Bài tập.
const OCW_KIND_RULES = [
  ['slides', /slide|presentation/],
  ['solutions', /solution|answer/],
  ['exams', /exam|quiz|midterm|final/],
  ['exercises', /problem.?set|assignment|homework|worksheet|exercise|activit|laborator|\blab\b/],
  ['readings', /reading|reference|textbook|article/],
  ['projects', /project|tutorial|competition|design/],
  ['notes', /note|lecture|handout|chapter|recitation|summary/],
];

export function ocwKindOf(...parts) {
  const haystack = parts.filter(Boolean).join(' ').toLowerCase();
  for (const [kind, re] of OCW_KIND_RULES) {
    if (re.test(haystack)) return kind;
  }
  return 'other';
}

const SIZE_UNITS = { b: 1, kb: 1000, kib: 1024, mb: 1_000_000, mib: 1_048_576, gb: 1_000_000_000 };

export function parseOcwSizeLabel(text) {
  const match = /([\d][\d.,]*)\s*(gib|mib|kib|gb|mb|kb|b)\b/i.exec(cleanText(text));
  if (!match) return null;
  const unit = SIZE_UNITS[match[2].toLowerCase()];
  const raw = match[1];
  // "1,2" là dấu phẩy thập phân; "1,024" mới là phân cách hàng nghìn. Dấu chấm luôn là thập phân ở trang tiếng Anh.
  const normalized = raw.includes(',') && !/,\d{3}(\D|$)/.test(raw) ? raw.replace(',', '.') : raw.replace(/,/g, '');
  const value = Number(normalized);
  if (!unit || !Number.isFinite(value)) return null;
  return Math.round(value * unit);
}

function titleFromUrl(url) {
  try {
    const name = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || '');
    return cleanText(name.replace(/\.[a-z0-9]+$/, '').replace(/^[0-9a-f]{24,}_/i, '').replace(/[_\-.]+/g, ' '));
  } catch {
    return '';
  }
}

function formatOf(url) {
  const match = /\.([a-z0-9]{1,5})$/i.exec(String(url ?? '').split('?')[0]);
  return match ? match[1].toLowerCase() : null;
}

function sectionKeyOf($, el) {
  for (const parent of $(el).parents()) {
    const id = $(parent).attr('id') || '';
    if (id.startsWith('resource-list-container-')) return id.slice('resource-list-container-'.length);
  }
  return '';
}

// Một hàng tệp trong danh mục OCW: link tải trực tiếp, nhãn người đọc, kích thước, trang mô tả.
function collectOcwItems($, rows, baseUrl, fallback) {
  const files = [];
  const seen = new Set();
  for (const el of rows) {
    const row = $(el);
    const href = row.find('a.resource-thumbnail').first().attr('href');
    const url = href ? normalizeUrl(href, baseUrl) : null;
    if (!url || seen.has(url)) continue;
    const format = formatOf(url);
    if (!format) continue;
    const resourceHref = row.find('a.resource-list-title').first().attr('href');
    const key = sectionKeyOf($, el) || fallback.key;
    const label = cleanText(fallback.label);
    const sizeLabel = cleanText(row.find('.resource-list-file-size').text());
    seen.add(url);
    files.push({
      url,
      format,
      kind: ocwKindOf(key, label),
      sectionKey: key,
      sectionLabel: label,
      title: cleanText(row.find('a.resource-list-title').first().text()) || titleFromUrl(url),
      resourceUrl: resourceHref ? normalizeUrl(resourceHref, baseUrl) : null,
      sizeLabel,
      sizeBytes: parseOcwSizeLabel(sizeLabel),
      document: OCW_DOCUMENT_FORMATS.has(format),
    });
  }
  return files;
}

/**
 * Trang `/download` của môn học: danh mục tệp chính thức OCW công bố, chia theo mục (Lecture Notes…).
 * Mỗi mục hiển thị tối đa 10 tệp — `seeAllUrl` có nghĩa là mục còn tệp chưa lộ ra.
 */
export function parseOcwDownloadPage(html, baseUrl) {
  let $;
  try {
    $ = cheerio.load(String(html ?? ''));
  } catch {
    return { sections: [], files: [], zipUrl: null };
  }
  const sections = [];
  for (const el of $('.resource-list')) {
    const block = $(el);
    const container = block.find('[id^="resource-list-container-"]').first();
    const key = (container.attr('id') || '').replace('resource-list-container-', '');
    const label = cleanText(block.find('h4').first().text());
    const seeAll = block
      .find('a')
      .filter((_, a) => /see all/i.test($(a).text()))
      .first()
      .attr('href');
    const files = collectOcwItems($, block.find('.resource-item'), baseUrl, { key, label });
    if (!key && !files.length) continue;
    sections.push({
      key,
      label,
      kind: ocwKindOf(key, label),
      seeAllUrl: seeAll ? normalizeUrl(seeAll, baseUrl) : null,
      files,
      documentCount: files.filter((file) => file.document).length,
    });
  }
  const files = sections.flatMap((section) => section.files);
  const zipUrl =
    $('a')
      .filter((_, a) => /\.zip$/i.test($(a).attr('href') || '') && /download course/i.test($(a).text()))
      .first()
      .attr('href') || null;
  return { sections, files, zipUrl: zipUrl ? normalizeUrl(zipUrl, baseUrl) : null };
}

/** Trang `/resources/<muc>/`: toàn bộ tệp của một mục, chỗ để lấy phần vượt 10 tệp đầu. */
export function parseOcwResourcePage(html, baseUrl, { sectionKey = '', sectionLabel = '' } = {}) {
  let $;
  try {
    $ = cheerio.load(String(html ?? ''));
  } catch {
    return [];
  }
  const heading = cleanText($('h1').first().text());
  return collectOcwItems($, $('.resource-item'), baseUrl, {
    key: sectionKey,
    label: sectionLabel || (heading && heading !== 'Download' ? heading : ''),
  });
}

const OCW_EXPAND_PRIORITY = ['notes', 'slides', 'exercises', 'exams', 'readings', 'projects', 'solutions', 'other'];

/** Ưu tiên mục nhiều giá trị học tập nhất; Đáp án xếp sau vì người học cần đề trước. */
export function ocwSectionsToExpand(sections, { max = 3 } = {}) {
  return (sections ?? [])
    .filter((section) => section.seeAllUrl && section.documentCount > 0)
    .sort(
      (a, b) =>
        OCW_EXPAND_PRIORITY.indexOf(a.kind) - OCW_EXPAND_PRIORITY.indexOf(b.kind) ||
        b.documentCount - a.documentCount,
    )
    .slice(0, Math.max(0, max));
}

