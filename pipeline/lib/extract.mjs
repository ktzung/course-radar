import * as cheerio from 'cheerio';
import { classifyTopics, inferLevel } from './classify.mjs';
import {
  evaluateRecency,
  parseTermFromUrl,
  parseTerms,
  pickTerm,
  termLabel,
  termStart,
} from './dates.mjs';
import {
  cleanText,
  hostOf,
  isAllowedHost,
  isProbablyLogin,
  normalizeUrl,
  truncate,
} from './util.mjs';

const BAD_CODE_PREFIXES = new Set([
  'HTML', 'UTF', 'ISO', 'HTTP', 'HTTPS', 'SHA', 'AES', 'RSA', 'MP', 'MP3', 'MP4',
  'COVID', 'IEEE', 'ACM', 'US', 'UK', 'EU', 'AI', 'ML', 'PDF', 'URL', 'API', 'SQL',
  'CSS', 'JSON', 'XML', 'GPU', 'CPU', 'RAM', 'SSD', 'USB', 'TCP', 'UDP', 'IP', 'DNS',
  'CMU', 'MIT', 'NYU', 'UCLA', 'UCB', 'GT', 'ETH', 'NUS', 'NTU', 'KAIST', 'UCL',
]);

const GENERIC_TITLE_RE =
  /^(?:programs? (?:and|&) courses?|courses?|all courses|course (?:list|catalog(?:ue)?|search|finder|offerings)|class search|module (?:list|catalog(?:ue)?)|study programmes?|curriculum|find (?:a )?course(?: syllabus)?|course syllabus|important documents|non-degree courses?|special topics courses?|.*\bcourse list\b.*)$/i;

const LISTING_TITLE_RE =
  /\b(?:class schedule|course schedule|schedule of classes|course offerings?|special course offerings?|upcoming classes|upcoming class schedule|non-degree courses?|academic year (?:weekend|program)|research group|items where year is)\b/i;

function isGenericTitle(value) {
  return GENERIC_TITLE_RE.test(cleanText(value).replace(/[.:]+$/, ''));
}

function stripGenericPrefix(value) {
  return cleanText(
    cleanText(value)
      .replace(/^course\s+syllabus\s+for\s+/i, '')
      .replace(
        /^(?:programs? (?:and|&) courses?|course (?:list|catalog(?:ue)?)|courses?)\s*[:\-–—|]\s*/i,
        '',
      ),
  );
}

function metaContent($, names) {
  for (const name of names) {
    const value =
      $(`meta[name="${name}"]`).attr('content') ||
      $(`meta[property="${name}"]`).attr('content') ||
      $(`meta[itemprop="${name}"]`).attr('content');
    if (value && cleanText(value)) return cleanText(value);
  }
  return null;
}

function readJsonLd($) {
  const items = [];
  $('script[type="application/ld+json"]').each((_, element) => {
    try {
      const data = JSON.parse($(element).text());
      const queue = Array.isArray(data) ? [...data] : [data];
      while (queue.length) {
        const item = queue.shift();
        if (!item || typeof item !== 'object') continue;
        items.push(item);
        if (Array.isArray(item['@graph'])) queue.push(...item['@graph']);
      }
    } catch {
      // Ignore malformed JSON-LD.
    }
  });
  return items;
}

function stripSiteSuffix(value, university) {
  let text = cleanText(value);
  if (!text) return '';
  const universityPattern = university
    ? new RegExp(`\\s*[|–—]\\s*[^|]*${university.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^|]*$`, 'i')
    : null;
  if (universityPattern) text = text.replace(universityPattern, '');

  const parts = text.split(/\s*[|•]\s*/).map((part) => cleanText(part)).filter(Boolean);
  if (parts.length > 1) {
    text = parts
      .map((part) => ({ part, score: candidateScore(part) }))
      .sort((a, b) => b.score - a.score || b.part.length - a.part.length)[0].part;
  }
  text = text
    .replace(/^(CMU|MIT|Stanford|Berkeley|Harvard|Oxford|Cambridge)\s+(?=[A-Z0-9][A-Z0-9.-]*\d)/i, '')
    .replace(/\b(home\s*page|homepage|course home|main page)\b\s*[:\-–|]?\s*/gi, '');
  return cleanText(text.replace(/\s*[-–—]\s*(home|homepage)\s*$/i, ''));
}

function candidateScore(value, code) {
  let score = 0;
  if (value.length >= 8) score += 2;
  if (value.length > 120) score -= 2;
  if (code && new RegExp(code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'), 'i').test(value)) {
    score += 4;
  }
  if (/\b(course|seminar|studio|lecture|class|module)\b/i.test(value)) score += 1;
  if (/\b(home|welcome|department of|faculty of|school of)\b/i.test(value)) score -= 2;
  return score;
}

function extractCodeFromString(text) {
  const value = cleanText(text);
  if (!value) return null;
  const patterns = [
    /\b(\d{1,2}\.\d{3,4})\b/,
    /\b(\d{2}-\d{3}(?:\/\d{3})?)\b/,
    /\b([A-Z]{2,6})[\s._-]{0,2}(\d{2,4}[A-Z]?)\b/,
  ];
  for (const pattern of patterns) {
    for (const match of value.matchAll(new RegExp(pattern.source, 'g'))) {
      const prefix = (match[1] || '').toUpperCase();
      const number = match[2] || '';
      if (BAD_CODE_PREFIXES.has(prefix)) continue;
      if (
        !match[2] &&
        !/^\d{1,2}\.\d{3,4}$/.test(match[1]) &&
        !/^\d{2}-\d{3}/.test(match[1])
      ) {
        continue;
      }
      if (/^20\d{2}$/.test(number)) continue;
      const raw = cleanText(match[0]);
      if (raw.length < 3) continue;
      return match[2] ? `${prefix} ${number}`.replace(/\s+/g, ' ').trim() : raw;
    }
  }
  return null;
}

function extractCourseCode({ title, headings, url, text }) {
  const sources = [
    { text: title, weight: 4 },
    { text: headings, weight: 3 },
    { text: decodeURIComponent(url), weight: 2 },
    { text: text.slice(0, 1200), weight: 1 },
  ];
  let best = null;
  for (const source of sources) {
    const code = extractCodeFromString(source.text);
    if (code) {
      const score = source.weight + (source.text === title ? 2 : 0);
      if (!best || score > best.score) best = { code, score };
    }
  }
  return best?.code || null;
}

function extractInstructors($, text, jsonLd) {
  const names = [];
  for (const item of jsonLd) {
    const instructor = item.instructor || item.teacher;
    if (!instructor) continue;
    const list = Array.isArray(instructor) ? instructor : [instructor];
    for (const person of list) {
      if (typeof person === 'string') names.push(person);
      else if (person?.name) names.push(person.name);
    }
  }

  const patterns = [
    /(?:instructor(?:s)?|taught by|teaching team|course staff|lecturer(?:s)?|professor)\s*[:\-–]\s*([^\n.;]{3,140})/gi,
    /(?:giảng viên|giáo viên)\s*[:\-–]\s*([^\n.;]{3,140})/gi,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const chunk = match[1]
        .replace(/\s+(?:syllabus|schedule|lecture|office hours?|email|credits?|prerequisites?|course\s+staff)\b.*$/i, '')
        .replace(/\s*·.*$/, '');
      names.push(...chunk.split(/\s*(?:,|;|&|\band\b|\bvà\b|\/)\s*/));
    }
  }

  const cleaned = names
    .map((name) => cleanText(name).replace(/^(?:dr|prof|professor|ms|mr|mrs)\.?\s+/i, ''))
    .filter((name) => name.length >= 3 && name.length <= 80)
    .filter((name) => !/^(tbd|staff|instructor|lecturer|professor|teaching team|course staff)$/i.test(name))
    .filter((name) => !/https?:|@/.test(name));

  return [...new Set(cleaned)].slice(0, 5);
}

function classifyMaterial(text, href) {
  const value = `${text} ${href}`.toLowerCase();
  if (/syllab/.test(value)) return 'syllabus';
  if (/schedule|calendar|weekly|timetable|course plan/.test(value)) return 'schedule';
  if (/youtube|youtu\.be|vimeo|panopto|echo360|mediaspace|kaltura|recording|video/.test(value)) return 'video';
  if (/assignment|homework|pset|problem set|exercise|bài tập/.test(value)) return 'assignment';
  if (/lab|project|đồ án/.test(value)) return 'lab';
  if (/slide|lecture note|lecture|class note|course note|handout|notes/.test(value)) return 'lecture';
  if (/textbook|reading|reference|sách/.test(value)) return 'textbook';
  if (/syllab/.test(value)) return 'syllabus';
  return null;
}

const DIRECT_FILE_RE = /\.(pdf|pptx?|docx?|xlsx?|zip|ipynb|txt|md|rtf|odt|ods|mp4|mov|avi)(?:[?#]|$)/i;
const GENERIC_PATH_RE = /\/(?:about|news|events?|calendar|manuals?|handbooks?|timetabl\w*|people|faculty|admissions?|tuition|fees?|library|alumni|giving|careers?|jobs?|research\/labs?|profile|publications?|blog)\b/i;
const EXTERNAL_RESOURCE_HOSTS = /(^|\.)(docs\.google\.com|drive\.google\.com|dropbox\.com|github\.com|gitlab\.com|youtube\.com|youtu\.be|vimeo\.com|panopto\.com|echo360\.org|mediaspace\.|kaltura\.com|notion\.site|canvas\.instructure\.com|blackboard\.com|gradescope\.com|piazza\.com)$/i;
const SPECIFIC_RESOURCE_LABEL_RE = /syllab|schedule|timetable|course\s*plan|weekly\s*plan|lecture\s*notes?|course\s*notes?|class\s*notes?|slides?|assignments?|homework|problem\s*sets?|\bpsets?\b|readings?|textbook|lab\s*(?:manual|notes)|projects?/i;

const FILE_EXT_RE = /\.(pdf|pptx?|docx?|xlsx?|zip|ipynb|txt|md|rtf|odt|ods)(?:[?#]|$)/i;

/** Định dạng tệp của một URL tuyệt đối; null nếu là trang HTML. */
export function fileFormat(url) {
  const match = FILE_EXT_RE.exec(String(url || ''));
  return match ? match[1].toLowerCase() : null;
}

function labelFromFile(url) {
  let name = '';
  try {
    name = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || '');
  } catch {
    return '';
  }
  return name.replace(FILE_EXT_RE, '').replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Trang con dễ chứa giáo trình: /lectures, /notes, trang cá nhân giảng viên có dấu ~. */
const HOP_PATH_RE = /\/(?:lecture|lectures|notes?|materials?|resources?|slides?|handouts?|topics?|lessons?|readings?|weeks?|units?|content|files?|syllabus|schedule|assignments?|projects?)(?:\/|$|[?#])/i;
const HOP_TEXT_RE = /lecture\s*(?:notes?|slides?)|course\s*materials?|reading\s*list|syllabus|schedule|assignments?|problem\s*sets?|tu\s*li[eệ]u|b[ả]i\s*gi[ả]ng/gi;

export function findMaterialHops(html, baseUrl, { limit = 2, alreadySeen = new Set() } = {}) {
  let $;
  try {
    $ = cheerio.load(html);
  } catch {
    return [];
  }
  let base;
  try {
    base = new URL(baseUrl);
  } catch {
    return [];
  }
  const scored = [];
  $('a[href]').each((_, element) => {
    const href = $(element).attr('href');
    const text = cleanText($(element).text());
    if (!href || /^(?:javascript:|#|mailto:)/i.test(href)) return;
    const absolute = normalizeUrl(href, baseUrl);
    if (!absolute) return;
    if (FILE_EXT_RE.test(absolute) || DIRECT_FILE_RE.test(absolute)) return;
    let target;
    try {
      target = new URL(absolute);
    } catch {
      return;
    }
    if (target.hostname !== base.hostname) return;
    if (GENERIC_PATH_RE.test(target.pathname)) return;
    if (alreadySeen.has(target.href.replace(/[?#].*$/, ''))) return;

    let score = 0;
    if (HOP_PATH_RE.test(target.pathname)) score += 3;
    const keywordHits = (text.match(HOP_TEXT_RE) || []).length;
    score += Math.min(keywordHits, 3);
    if (/\/~[\w.-]+\/?$/.test(target.pathname)) score += 2;
    if (text && text.length <= 60) score += 1;
    if (target.pathname === '/' || target.pathname.split('/').filter(Boolean).length === 0) score -= 4;
    if (score < 3) return;
    scored.push({ url: target.href.replace(/[#?].*$/, ''), score });
  });

  const best = new Map();
  for (const hop of scored) {
    const current = best.get(hop.url);
    if (current === undefined || hop.score > current) best.set(hop.url, hop.score);
  }
  return [...best.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)
    .slice(0, limit)
    .map(([url]) => url);
}

const PROGRAM_TITLE_RE = /\b(dipl[oô]me|course\s+week|summer\s+school|winter\s+school|graduate\s+school|semester\s+\d{4}|\d{4}\s*\/\s*\d{2,4})\b/i;
const OVERVIEW_PATH_RE = /\/(?:overview|teaching|courses|programs?|programmes?|curriculum)\/?$|\/(?:spring|summer|fall|autumn|winter)[-_]?semester[-_]?\d{4}\/?$/i;

export function looksLikeProgramPage({ title = '', courseCode = null, url = '' }) {
  if (PROGRAM_TITLE_RE.test(title)) return true;
  let overviewPath = false;
  try {
    overviewPath = OVERVIEW_PATH_RE.test(new URL(url).pathname);
  } catch {
    return false;
  }
  if (!overviewPath) return false;
  if (!courseCode) return true;
  return !/\b[a-z]{2,5}[\s._-]?\d{2,4}[a-z]?\b/i.test(title);
}

function isLikelyCourseMaterial({ text, url, baseUrl, code, type }) {
  const target = new URL(url);
  const base = new URL(baseUrl);
  if (DIRECT_FILE_RE.test(target.pathname)) return true;

  const codeRe = code
    ? new RegExp(code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'), 'i')
    : null;
  if (codeRe && (codeRe.test(text) || codeRe.test(decodeURIComponent(url)))) return true;

  if (target.hostname !== base.hostname) {
    return EXTERNAL_RESOURCE_HOSTS.test(target.hostname) && SPECIFIC_RESOURCE_LABEL_RE.test(text);
  }

  const baseDir = base.pathname.endsWith('/') ? base.pathname : base.pathname.replace(/[^/]*$/, '');
  if (baseDir === '/' || target.pathname.startsWith(baseDir)) return true;
  if (GENERIC_PATH_RE.test(target.pathname)) return false;

  const segments = target.pathname.split('/').filter(Boolean);
  if (segments.length <= 1 && SPECIFIC_RESOURCE_LABEL_RE.test(text)) return true;
  return type === 'syllabus' && SPECIFIC_RESOURCE_LABEL_RE.test(text);
}

function extractMaterials($, baseUrl, code = null, limit = 40) {
  const materials = [];
  const seen = new Set();
  const content = $('body').clone();
  content.find('script, style, noscript, svg, nav, header, footer, aside, form').remove();

  content.find('a[href]').each((_, element) => {
    const href = content.find(element).attr('href');
    let text = cleanText(content.find(element).text());
    if (!href) return;
    const absolute = normalizeUrl(href, baseUrl);
    if (!absolute || seen.has(absolute)) return;
    // Liên kết trần kiểu <a href="lec03.pdf"> không có anchor text — lấy tên tệp làm nhãn.
    const fromFile = !text && FILE_EXT_RE.test(absolute) ? labelFromFile(absolute) : '';
    if (!text && !fromFile) return;
    if (text && text.length > 90 && !FILE_EXT_RE.test(absolute)) return;
    const label = text || fromFile;
    const type = classifyMaterial(label, absolute);
    if (!type) return;
    if (!isLikelyCourseMaterial({ text: label, url: absolute, baseUrl, code, type })) return;
    seen.add(absolute);
    materials.push({ type, format: fileFormat(absolute), label: truncate(label, 70), url: absolute });
  });

  const rank = (item) => (item.format ? 0 : item.type === 'syllabus' ? 1 : item.type === 'schedule' ? 2 : 3);
  return materials
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.item);
}

/** Trích tài liệu từ một HTML bất kỳ (trang môn học hoặc trang con chứa giáo trình). */
export function materialsFrom(html, baseUrl, code = null, limit = 40) {
  let $;
  try {
    $ = cheerio.load(html);
  } catch {
    return [];
  }
  return extractMaterials($, baseUrl, code, limit);
}

function extractDescription($) {
  const meta = metaContent($, ['description', 'og:description', 'twitter:description']);
  if (meta && meta.length >= 40 && !/^(home|welcome)\b/i.test(meta)) return truncate(meta, 500);

  const paragraphs = [];
  $('main p, article p, .content p, #content p, p').each((_, element) => {
    const text = cleanText($(element).text());
    if (text.length >= 100 && text.length <= 900) paragraphs.push(text);
  });
  if (paragraphs.length) return truncate(paragraphs[0], 500);
  return null;
}

function extractDateModified($, jsonLd) {
  for (const item of jsonLd) {
    if (item.dateModified) return item.dateModified;
    if (item.datePublished) return item.datePublished;
  }
  return metaContent($, [
    'article:modified_time',
    'article:published_time',
    'dateModified',
    'date',
    'citation_publication_date',
  ]);
}

function extractCredits(text) {
  const match = text.match(/\b(\d{1,2})\s*(?:credits?|units?|ects|tín chỉ)\b/i);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 && value <= 30 ? value : null;
}

function countCourseCodes(text) {
  const codes = new Set();
  const regex = /\b([A-Z]{2,6})[\s._-]{0,2}(\d{2,4}[A-Z]?)\b/g;
  for (const match of text.matchAll(regex)) {
    const prefix = match[1].toUpperCase();
    if (BAD_CODE_PREFIXES.has(prefix)) continue;
    if (/^20\d{2}$/.test(match[2])) continue;
    codes.add(`${prefix}${match[2]}`);
    if (codes.size > 20) break;
  }
  return codes.size;
}

function quoteFor(text, title, term) {
  const clean = cleanText(text);
  if (term?.label && clean.toLowerCase().includes(term.label.toLowerCase())) {
    const index = clean.toLowerCase().indexOf(term.label.toLowerCase());
    return truncate(clean.slice(Math.max(0, index - 40), index + term.label.length + 40), 180);
  }
  return truncate(title || clean, 160);
}

export function extractCourse(html, {
  url,
  finalUrl,
  university,
  universityDomain,
  lastModified = null,
  topics = [],
  now = new Date(),
  windowDays = 730,
  futureDays = 180,
  minTermYear = now.getUTCFullYear() - 2,
} = {}) {
  const $ = cheerio.load(html || '');
  const language = (($('html').attr('lang') || 'en').split('-')[0] || 'en').toLowerCase();
  const jsonLd = readJsonLd($);

  const body = $('body').clone();
  body.find('script, style, noscript, svg, nav, footer, header, aside, form').remove();
  body.find('br, p, li, div, tr, td, th, h1, h2, h3, h4, h5, h6, section, article').each((_, element) => {
    $(element).append(' ');
  });
  const mainText = cleanText(body.text()).slice(0, 25000);

  const ogTitle = metaContent($, ['og:title', 'twitter:title']);
  const docTitle = cleanText($('title').text());
  const h1s = $('h1').map((_, element) => cleanText($(element).text())).get().filter(Boolean);
  const headings = h1s.join(' · ');

  const codeFromRaw = extractCodeFromString(`${h1s[0] || ''} ${ogTitle || ''} ${docTitle} ${decodeURIComponent(url)}`);
  const titleCandidates = [
    h1s[0],
    ogTitle,
    docTitle,
    h1s.join(': '),
  ]
    .filter(Boolean)
    .map((value) => stripGenericPrefix(stripSiteSuffix(value, university)))
    .filter(Boolean);

  const specificTitles = titleCandidates.filter((value) => !isGenericTitle(value));
  const titlePool = specificTitles.length ? specificTitles : titleCandidates;
  const title = titlePool
    .map((value) => ({ value, score: candidateScore(value, codeFromRaw) }))
    .sort((a, b) => b.score - a.score)[0]?.value || '';
  const titleIsGeneric = isGenericTitle(title);

  const code = extractCourseCode({ title, headings, url: finalUrl || url, text: mainText });
  const titleCode = extractCourseCode({ title, headings, url: finalUrl || url, text: '' });
  const description = extractDescription($);
  const instructors = extractInstructors($, mainText, jsonLd);
  const materials = extractMaterials($, finalUrl || url, code);
  const syllabusUrl = materials.find((item) => item.type === 'syllabus')?.url || null;
  const credits = extractCredits(mainText);
  const dateModified = extractDateModified($, jsonLd);

  const termFromTitle = pickTerm([...parseTerms(title), ...parseTerms(headings)], { title });
  const bodyTerms = [
    ...parseTerms(mainText.slice(0, 2500)),
    ...parseTerms(mainText.slice(2500, 12000)),
  ];
  const term = termFromTitle || pickTerm(bodyTerms, { title }) || null;
  const urlTerm = parseTermFromUrl(finalUrl || url) || parseTermFromUrl(url);

  const recency = evaluateRecency({
    term,
    lastModified,
    dateModified,
    urlTerm,
    url: finalUrl || url,
    pageText: mainText.slice(0, 5000),
    now,
    windowDays,
    futureDays,
    minTermYear,
  });

  const isLogin = isProbablyLogin(finalUrl || url) || (/sign in|log in/i.test(title) && !code);
  const pagePath = (() => {
    try {
      return new URL(finalUrl || url).pathname.replace(/\/+$/, '');
    } catch {
      return '';
    }
  })();
  const rootPageWithoutCourse =
    pagePath === '' && !code && !/\b(course|seminar|studio|lecture|class|module|syllabus)\b/i.test(title);
  const codeCount = countCourseCodes(mainText);
  const isCatalog =
    titleIsGeneric || LISTING_TITLE_RE.test(title) || codeCount > 20 || (codeCount > 12 && !titleCode);
  const signalText = `${title} ${headings} ${decodeURIComponent(url)} ${mainText.slice(0, 800)}`.toLowerCase();
  const hasCourseSignal =
    Boolean(code) ||
    /\b(course|seminar|studio|lecture|class|module|syllabus)\b/.test(signalText) ||
    /\/(course|courses|class|classes|syllabus|module)s?\//.test(signalText);

  const evidence = {
    termText: term?.label || null,
    termRaw: term?.raw || urlTerm?.raw || null,
    titleText: truncate(title, 160),
    syllabusLink: Boolean(syllabusUrl),
    instructorText: instructors[0] || null,
    httpStatus: 200,
    lastModified: lastModified || null,
    dateModified: dateModified || null,
    finalUrl: finalUrl || url,
    fetchedAt: now.toISOString(),
    quote: quoteFor(mainText, title, term || urlTerm),
    recencyBasis: recency.basis,
    recencyDetail: recency.detail,
  };

  if (isLogin) {
    return { ok: false, reason: 'login-wall', detail: 'Trang yêu cầu đăng nhập', evidence };
  }
  if (isCatalog) {
    const detail =
      titleIsGeneric || LISTING_TITLE_RE.test(title)
        ? `Trang danh sách môn học: “${truncate(title, 80)}”`
        : `Phát hiện ${codeCount} mã môn trên trang`;
    return { ok: false, reason: 'catalog-listing', detail, evidence };
  }
  if (rootPageWithoutCourse) {
    return { ok: false, reason: 'not-course', detail: 'Trang gốc không có mã môn', evidence };
  }
  if (!title || title.length < 4 || mainText.length < 250 || !hasCourseSignal) {
    return { ok: false, reason: 'not-course', detail: 'Không đủ tín hiệu trang môn học', evidence };
  }
  if (!recency.recent) {
    return {
      ok: false,
      reason: recency.basis === 'term' ? 'stale' : 'undated',
      detail: recency.detail,
      evidence,
    };
  }

  let confidence = 0.25;
  if (code || /\b(course|seminar|studio|lecture|class)\b/i.test(title)) confidence += 0.25;
  if (term) confidence += 0.2;
  else confidence += 0.08;
  if (syllabusUrl) confidence += 0.15;
  if (isAllowedHost(hostOf(finalUrl || url), universityDomain)) confidence += 0.1;
  if (description && description.length >= 180) confidence += 0.08;
  if (instructors.length) confidence += 0.05;
  if (materials.length >= 2) confidence += 0.05;
  if (recency.basis === 'url-term' || recency.basis === 'url-year') confidence -= 0.12;
  if (codeCount > 8) confidence -= 0.1;
  confidence = Math.round(Math.min(0.98, Math.max(0, confidence)) * 100) / 100;

  if (confidence < 0.5) {
    return { ok: false, reason: 'low-confidence', detail: `Điểm tin cậy ${confidence}`, evidence };
  }

  const topicsResult = classifyTopics(`${title} ${description || ''} ${mainText.slice(0, 1500)}`, {
    topics,
    max: 3,
  });

  const start = termStart(term);
  const status = start && start > now ? 'upcoming' : 'active';

  const course = {
    university,
    universityDomain,
    title: truncate(title, 220),
    courseCode: code,
    url,
    finalUrl: finalUrl || url,
    term: term ? { season: term.season, year: term.year, label: termLabel(term) } : null,
    level: inferLevel({ title, code }),
    language,
    description,
    instructors,
    credits,
    syllabusUrl,
    materials,
    topics: topicsResult,
    status,
    recencyBasis: recency.basis,
    confidence,
    needsReview: confidence < 0.75,
    evidence,
  };

  return { ok: true, course, confidence, pageText: mainText.slice(0, 15000), evidence };
}
