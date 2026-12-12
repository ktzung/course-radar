import fs from 'node:fs';
import path from 'node:path';
import { config } from './lib/env.mjs';
import { openDb } from './lib/db.mjs';
import { searchWeb, resolveProvider } from './lib/search.mjs';
import { fetchPage } from './lib/http.mjs';
import { robotsFor } from './lib/robots.mjs';
import { extractCourse, findMaterialHops, looksLikeProgramPage, materialsFrom } from './lib/extract.mjs';
import { enrichWithLLM, llmEnabled } from './lib/llm.mjs';
import { verifyMaterials } from './lib/resources.mjs';
import { exportAll } from './lib/export.mjs';
import {
  ROOT,
  cleanText,
  hostOf,
  isAllowedHost,
  isBlockedUrl,
  isProbablyLogin,
  normalizeUrl,
  parseArgs,
  pLimit,
  readJson,
  sha1,
  truncate,
} from './lib/util.mjs';
import {
  evaluateRecency,
  isoWeek,
  pickTermPair,
  searchTermStrings,
  termLabel,
  termStart,
} from './lib/dates.mjs';

const cfg = config();
const args = parseArgs(process.argv.slice(2));
const now = new Date();
const week = Number(args.week) || isoWeek(now);
const dryRun = Boolean(args.dry);
const force = Boolean(args.refresh);
const useLlm = !args['no-llm'] && llmEnabled(cfg);
const mode = 'live';

const universityConfig = readJson(path.join(ROOT, 'config/universities.json')).universities;
const topicConfig = readJson(path.join(ROOT, 'config/topics.json')).topics;

const db = openDb(args.db ? path.resolve(ROOT, args.db) : undefined);
db.upsertUniversities(universityConfig);
db.upsertTopics(topicConfig);

const acceptedPairs = new Map();

const runId = db.startRun({ mode, startedAt: now.toISOString() });
const stats = {
  queries: 0,
  pages: 0,
  accepted: 0,
  rejected: 0,
  llmCalls: 0,
  errors: 0,
  skipped: 0,
  resourcesChecked: 0,
  resourcesVerified: 0,
  newCourses: 0,
  updatedCourses: 0,
  reasons: {},
  errorSamples: [],
};

function reject(reason, detail = '') {
  stats.rejected += 1;
  stats.reasons[reason] = (stats.reasons[reason] || 0) + 1;
  if (detail && stats.errorSamples.length < 20) stats.errorSamples.push({ reason, detail });
}

function log(message) {
  console.log(`[scan] ${message}`);
}

function selectTopics(topics, count) {
  if (args.topic) {
    const wanted = new Set(String(args.topic).split(',').map((item) => item.trim()));
    return topics.filter((topic) => wanted.has(topic.id));
  }
  if (count <= 0) return [];
  const core = topics.filter((topic) => (topic.weight || 1) >= 2);
  const rest = topics.filter((topic) => (topic.weight || 1) < 2);
  const picked = [];
  for (let index = 0; index < count; index += 1) {
    const pool = index % 2 === 0 ? core : rest;
    if (!pool.length) continue;
    const offset = Math.floor(index / 2);
    const topic = pool[(week + offset) % pool.length];
    if (topic && !picked.some((item) => item.id === topic.id)) picked.push(topic);
  }
  return picked;
}

function querySeed(university, topic) {
  let hash = week;
  for (const char of `${university.domain}|${topic?.id || 'all'}`) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return hash;
}

function buildQuery(university, topic, terms) {
  const phrase = topic.queries[(week + university.domain.length) % topic.queries.length] || topic.labelEn;
  const pair = pickTermPair(terms, querySeed(university, topic));
  const termClause = pair.map((term) => `"${term}"`).join(' OR ');
  const mode = querySeed(university, topic) % 6;
  if (mode === 0) {
    return `"${university.name}" "${phrase}" (course OR syllabus) schedule (${termClause})`;
  }
  if (mode === 1) {
    return `site:${university.domain} "${phrase}" (schedule OR timetable OR "course schedule") (${termClause})`;
  }
  if (mode === 2) {
    return `site:${university.domain} "${phrase}" ("lecture notes" OR slides OR assignments OR materials) (${termClause})`;
  }
  return `site:${university.domain} "${phrase}" (course OR syllabus) (${termClause})`;
}

function genericQuery(university, terms) {
  const pair = pickTermPair(terms, querySeed(university, null));
  const termClause = pair.map((term) => `"${term}"`).join(' OR ');
  const mode = querySeed(university, null) % 4;
  if (mode === 0) {
    return `"${university.name}" (course OR syllabus) schedule (${termClause}) -admissions -news`;
  }
  if (mode === 1) {
    return `site:${university.domain} (${termClause}) (schedule OR timetable) -admissions -news`;
  }
  return `site:${university.domain} (${termClause}) (course OR syllabus) -admissions -news`;
}

const EXTERNAL_COURSE_HOSTS = /(^|\.)(sites\.google\.com|github\.io|gitlab\.io|notion\.site|instructure\.com|moodlecloud\.com|readthedocs\.io|web\.app|firebaseapp\.com)$/i;

function isExternalCourseHost(host) {
  return EXTERNAL_COURSE_HOSTS.test(host);
}

function mentionsUniversity(html, university) {
  const text = String(html || '').toLowerCase();
  if (text.includes(university.name.toLowerCase())) return true;
  if (text.includes(university.domain.toLowerCase())) return true;
  const root = university.domain.split('.')[0];
  return root.length >= 3 && new RegExp(`\\b${root}\\b`, 'i').test(text);
}

function bestResults(results, limit) {
  return results
    .map((result) => {
      let score = 0;
      const text = `${result.title} ${result.snippet}`.toLowerCase();
      if (/syllabus/.test(text)) score += 4;
      if (/course|class|lecture|module/.test(text)) score += 2;
      if (/\b(cs|cse|comp|cos|csci|eecs|inf)\b/.test(text)) score += 1;
      if (/\b\d{2,4}[a-z]?\b/.test(text)) score += 1;
      if (/\b(spring|summer|fall|autumn|winter)\s*20\d{2}\b/i.test(text)) score += 2;
      score += urlPathScore(result.url);
      return { ...result, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

const NON_HTML_RE = /\.(pdf|ps|docx?|pptx?|xlsx?|zip|rar|7z|gz|tgz|tar|dmg|exe|msi|iso|mp4|mov|avi|mp3|wav|png|jpe?g|gif|svg|webp)(?:[?#]|$)/i;
const COURSE_PATH_RE = /\/(?:courses?|classes|class|teaching|lehre|studium|studies|modules?|module|syllabus|curriculum)(?:\/|$)/i;
const NAV_PATH_RE = /\/(?:about|news|events?|calendar|people|faculty|staff|admissions?|tuition|fees?|library|alumni|giving|careers?|jobs?|research|publications?|blog|profile)(?:\/|$)/i;

function urlPathScore(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return -20;
  }
  const path = parsed.pathname;
  let score = 0;
  if (COURSE_PATH_RE.test(path)) score += 5;
  if (/\/~[^/]+/.test(path)) score += 3;
  if (NAV_PATH_RE.test(path)) score -= 6;
  if (NON_HTML_RE.test(path)) score -= 12;
  return score;
}

function verifyQuote(quote, pageText) {
  if (!quote) return null;
  const normalizedQuote = cleanText(quote).toLowerCase().slice(0, 60);
  if (!normalizedQuote) return null;
  return cleanText(pageText).toLowerCase().includes(normalizedQuote) ? cleanText(quote) : null;
}

function mergeLlm(course, llm, { now, windowDays, futureDays, minTermYear }) {
  if (llm.title && !course.courseCode) course.title = truncate(llm.title, 220);
  if (llm.courseCode && !course.courseCode) course.courseCode = llm.courseCode;
  if (llm.description && (!course.description || course.description.length < 80)) course.description = llm.description;
  if (llm.instructors?.length && !course.instructors.length) course.instructors = llm.instructors;
  if (llm.level && (!course.level || course.level === 'unknown')) course.level = llm.level;
  if (llm.topics?.length) course.topics = llm.topics;
  if (llm.language && !course.language) course.language = llm.language;
  if (llm.syllabusUrl && !course.syllabusUrl) {
    const valid = normalizeUrl(llm.syllabusUrl, course.url);
    if (valid) course.syllabusUrl = valid;
  }
  if (llm.materials?.length && !course.materials.length) {
    course.materials = llm.materials
      .map((item) => ({ ...item, url: normalizeUrl(item.url, course.url) }))
      .filter((item) => item.url);
  }

  if (llm.term && !course.term) {
    const recency = evaluateRecency({
      term: llm.term,
      now,
      windowDays,
      futureDays,
      minTermYear,
    });
    if (!recency.recent) return { ok: false, reason: 'stale', detail: `LLM: ${recency.detail}` };
    course.term = { season: llm.term.season, year: llm.term.year, label: termLabel(llm.term) };
    course.recencyBasis = 'llm-term';
  }

  course.confidence = Math.max(course.confidence, llm.confidence || 0);
  course.needsReview = course.confidence < 0.75;
  course.evidence.llm = {
    used: true,
    quote: verifyQuote(llm.quote, course._pageText || ''),
    reason: llm.reason || null,
  };
  if (llm.quote) {
    const verified = verifyQuote(llm.quote, course._pageText || '');
    if (verified) course.evidence.quote = verified;
  }
  return { ok: true };
}

function makeCourse({ extracted, university, candidate, finalUrl }) {
  const course = {
    ...extracted.course,
    university: university.name,
    universityDomain: university.domain,
    country: university.country,
    region: university.region,
    url: finalUrl,
    finalUrl,
    canonicalUrl: normalizeUrl(finalUrl),
    topics: extracted.course.topics?.length ? extracted.course.topics : candidate.topicIds,
    evidence: { ...extracted.evidence, discoveredBy: candidate.query || 'seed-url', quote: null },
    needsReview: extracted.course.needsReview,
  };
  course.evidence.quote = extracted.evidence.quote;
  if (!course.topics?.length) course.topics = ['unclassified'];
  return course;
}

async function processCandidate(candidate, universitiesByDomain) {
  const university = universitiesByDomain.get(candidate.universityDomain);
  if (!university) return;

  const canonical = normalizeUrl(candidate.url);
  if (!canonical) {
    reject('invalid-url', candidate.url);
    return;
  }

  if (!force) {
    const seen = db.seenRecently(canonical, cfg.refetchAfterDays);
    if (seen) {
      stats.skipped += 1;
      if (seen.status === 'accepted') db.touchCourse(canonical, now);
      return;
    }
  }

  const robots = await robotsFor(canonical, {
    userAgent: cfg.userAgent,
    delayMs: cfg.requestDelayMs,
    timeoutMs: cfg.timeoutMs,
  });

  if (!robots.allowed) {
    reject('robots-disallowed', canonical);
    db.markSeen({ url: canonical, universityDomain: university.domain, status: 'rejected', reason: 'robots-disallowed', now });
    return;
  }

  const page = await fetchPage(canonical, {
    userAgent: cfg.userAgent,
    timeoutMs: cfg.timeoutMs,
  });
  stats.pages += 1;

  if (!page.ok) {
    reject(page.reason, canonical);
    db.markSeen({
      url: canonical,
      universityDomain: university.domain,
      status: 'rejected',
      reason: page.reason,
      now,
    });
    return;
  }

  if (isProbablyLogin(page.finalUrl)) {
    reject('login-wall', page.finalUrl);
    db.markSeen({ url: canonical, universityDomain: university.domain, status: 'rejected', reason: 'login-wall', now });
    return;
  }

  const finalHost = hostOf(page.finalUrl);
  const sameDomain = isAllowedHost(finalHost, university.domain);
  if (!sameDomain && !isExternalCourseHost(finalHost)) {
    reject('external-redirect', page.finalUrl);
    db.markSeen({ url: canonical, universityDomain: university.domain, status: 'rejected', reason: 'external-redirect', now });
    return;
  }

  if (!sameDomain && !mentionsUniversity(page.html, university)) {
    reject('external-unaffiliated', page.finalUrl);
    db.markSeen({ url: canonical, universityDomain: university.domain, status: 'rejected', reason: 'external-unaffiliated', now });
    return;
  }

  const extracted = extractCourse(page.html, {
    url: canonical,
    finalUrl: page.finalUrl,
    university: university.name,
    universityDomain: university.domain,
    lastModified: page.lastModified,
    topics: topicConfig,
    now,
    windowDays: cfg.windowDays,
    futureDays: cfg.futureDays,
    minTermYear: cfg.minTermYear,
  });

  if (!extracted.ok) {
    reject(extracted.reason, `${canonical} — ${extracted.detail || ''}`);
    db.markSeen({
      url: canonical,
      universityDomain: university.domain,
      status: 'rejected',
      reason: extracted.reason,
      title: extracted.evidence?.titleText,
      lastModified: page.lastModified,
      now,
    });
    return;
  }

  const finalUrl = normalizeUrl(page.finalUrl) || canonical;
  let course = makeCourse({ extracted, university, candidate, finalUrl });
  course._pageText = extracted.pageText;

  if (useLlm && course.confidence < cfg.llmThreshold && stats.llmCalls < cfg.maxLlmCalls) {
    const llm = await enrichWithLLM({
      cfg,
      url: canonical,
      finalUrl,
      university: university.name,
      universityDomain: university.domain,
      httpStatus: page.status,
      lastModified: page.lastModified,
      pageText: extracted.pageText,
      heuristic: {
        title: course.title,
        courseCode: course.courseCode,
        term: course.term,
        topics: course.topics,
      },
      topics: topicConfig,
    });
    if (llm && !llm.error) {
      stats.llmCalls += 1;
      if (llm.isCourse === false) {
        reject('llm-not-course', `${canonical} — ${llm.reason || ''}`);
        db.markSeen({ url: canonical, universityDomain: university.domain, status: 'rejected', reason: 'llm-not-course', now });
        return;
      }
      const merged = mergeLlm(course, llm, {
        now,
        windowDays: cfg.windowDays,
        futureDays: cfg.futureDays,
        minTermYear: cfg.minTermYear,
      });
      if (!merged.ok) {
        reject(merged.reason, `${canonical} — ${merged.detail || ''}`);
        db.markSeen({ url: canonical, universityDomain: university.domain, status: 'rejected', reason: merged.reason, now });
        return;
      }
    } else if (llm?.error) {
      stats.errors += 1;
      if (stats.errorSamples.length < 20) stats.errorSamples.push({ reason: 'llm', detail: llm.error });
    }
  }

  if (!course.topics?.length) {
    reject('off-topic', `${canonical} — không khớp chủ đề CNTT nào`);
    db.markSeen({ url: canonical, universityDomain: university.domain, status: 'rejected', reason: 'off-topic', now });
    return;
  }

  if (!course.courseCode && !course.term) {
    reject('not-course', `${canonical} — thiếu cả mã môn và học kỳ`);
    db.markSeen({ url: canonical, universityDomain: university.domain, status: 'rejected', reason: 'not-course', now });
    return;
  }

  if (looksLikeProgramPage({ title: course.title, courseCode: course.courseCode, url: canonical })) {
    reject('not-course', `${canonical} — trang chương trình/khoa, không phải một môn`);
    db.markSeen({ url: canonical, universityDomain: university.domain, status: 'rejected', reason: 'not-course', now });
    return;
  }

  delete course._pageText;
  course.country = university.country;
  course.region = university.region;
  course.needsReview = course.confidence < 0.75;

  // Trang môn học thường chỉ ghi "Lecture notes →"; giáo trình thật nằm ở trang con cùng host.
  if (cfg.materialHops > 0) {
    const known = new Set((course.materials || []).map((item) => normalizeUrl(item.url)).filter(Boolean));
    known.add(canonical);
    known.add(finalUrl);
    for (const hopUrl of findMaterialHops(page.html, page.finalUrl, { limit: cfg.materialHops, alreadySeen: known })) {
      const hopRobots = await robotsFor(hopUrl, {
        userAgent: cfg.userAgent,
        delayMs: cfg.requestDelayMs,
        timeoutMs: cfg.timeoutMs,
      });
      if (!hopRobots.allowed) continue;
      const hop = await fetchPage(hopUrl, { userAgent: cfg.userAgent, timeoutMs: cfg.timeoutMs });
      stats.pages += 1;
      if (!hop.ok) continue;
      for (const material of materialsFrom(hop.html, hop.finalUrl, course.courseCode)) {
        const key = normalizeUrl(material.url);
        if (!key || known.has(key)) continue;
        known.add(key);
        course.materials.push({ ...material, via: hop.finalUrl });
      }
      if (course.materials.length >= 60) break;
    }
  }

  if (cfg.verifyResources) {
    const candidates = [
      ...(course.syllabusUrl ? [{ type: 'syllabus', label: 'Đề cương môn học', url: course.syllabusUrl }] : []),
      ...(course.materials || []),
    ];
    const verification = await verifyMaterials(candidates, {
      cacheGet: db.getResourceCheck.bind(db),
      cacheSet: db.setResourceCheck.bind(db),
      cacheDays: cfg.resourceCacheDays,
      timeoutMs: cfg.resourceTimeoutMs,
      userAgent: cfg.userAgent,
      max: cfg.maxResourcesPerCourse,
      now,
    });
    stats.resourcesChecked += verification.checked;
    stats.resourcesVerified += verification.materials.length;

    if (!verification.materials.length) {
      const detail = `${canonical} — không có tài nguyên tải/xem được (${verification.checked} liên kết đã kiểm tra)`;
      reject('no-resources', detail);
      db.markSeen({
        url: canonical,
        universityDomain: university.domain,
        status: 'rejected',
        reason: 'no-resources',
        title: course.title,
        now,
      });
      return;
    }

    course.materials = verification.materials;
    course.syllabusUrl = verification.materials.find((item) => item.type === 'syllabus')?.url || null;
    course.evidence.resources = {
      checked: verification.checked,
      verified: verification.materials.length,
      rejected: verification.rejected.length,
    };
  }

  const start = termStart(course.term);
  course.status = start && start > now ? 'upcoming' : 'active';

  const result = db.upsertCourse(course, { runId, source: 'live', now });
  if (result.action === 'new') stats.newCourses += 1;
  if (result.action === 'updated') stats.updatedCourses += 1;
  stats.accepted += 1;

  for (const topicId of candidate.topicIds.length ? candidate.topicIds : ['__all__']) {
    const key = `${university.domain}|${topicId}`;
    acceptedPairs.set(key, (acceptedPairs.get(key) || 0) + 1);
  }

  db.markSeen({
    url: canonical,
    universityDomain: university.domain,
    status: 'accepted',
    reason: null,
    title: course.title,
    lastModified: page.lastModified,
    contentHash: sha1(extracted.pageText),
    now,
  });

  log(`✓ ${university.domain} · ${course.title}${course.term ? ` · ${course.term.label}` : ''} (${result.action})`);
}

async function loadCandidatesFromUrls() {
  const target = typeof args.urls === 'string' ? args.urls : 'data/seed-urls.txt';
  const file = path.isAbsolute(target) ? target : path.join(ROOT, target);
  if (!fs.existsSync(file)) throw new Error(`Không tìm thấy file URL: ${file}`);
  const rows = fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));

  const universitiesByDomain = new Map(db.getUniversities().map((item) => [item.domain, item]));
  const candidates = [];
  for (const row of rows) {
    const [rawUrl, domainHint] = row.split('|').map((item) => item.trim());
    const url = normalizeUrl(rawUrl);
    if (!url) continue;
    const domain = domainHint || [...universitiesByDomain.keys()].find((item) => isAllowedHost(hostOf(url), item));
    if (!domain || !universitiesByDomain.has(domain)) {
      log(`Bỏ qua URL ngoài danh sách trường: ${row}`);
      continue;
    }
    candidates.push({ url, universityDomain: domain, topicIds: [], query: 'seed-url', title: '' });
  }
  return { candidates, universitiesByDomain };
}

async function discoverCandidates() {
  const provider = resolveProvider(cfg);
  if (!provider) {
    throw new Error(
      'Chưa có SERPER_API_KEY hoặc TAVILY_API_KEY. Thêm một key vào .env (xem README) hoặc chạy `npm run scan:urls`.',
    );
  }

  const maxQueries = Number(args['max-queries']) || cfg.maxQueries;
  const maxPages = Number(args['max-pages']) || cfg.maxPages;
  const topics = selectTopics(db.getTopics(), Number(args.topics) || cfg.topicsPerRun);
  if (!topics.length) throw new Error('Không chọn được chủ đề nào. Kiểm tra config/topics.json hoặc --topic.');

  const terms = searchTermStrings(now, cfg.minTermYear);
  const universities = db
    .getUniversities()
    .filter((university) => !args.region || university.region === args.region)
    .filter((university) => !args.university || String(args.university).split(',').includes(university.domain));

  const coverageMap = db.getCoverageMap();
  const bandRank = (band) => {
    const value = Number(String(band || '').split('-')[0]);
    return Number.isFinite(value) ? value : 9999;
  };
  universities.sort((a, b) => {
    const aDate = coverageMap.get(a.domain) || '';
    const bDate = coverageMap.get(b.domain) || '';
    return (
      aDate.localeCompare(bDate) ||
      bandRank(a.qsBand) - bandRank(b.qsBand) ||
      a.name.localeCompare(b.name)
    );
  });

  const limited = args.limit ? universities.slice(0, Number(args.limit)) : universities;
  const jobs = [];
  for (const university of limited) {
    for (const topic of topics) {
      jobs.push({ university, topic, query: buildQuery(university, topic, terms) });
    }
    if (sha1(`${university.domain}|${week}`).charCodeAt(0) % 4 === 0) {
      jobs.push({ university, topic: null, query: genericQuery(university, terms) });
    }
  }

  const selectedJobs = jobs.slice(0, maxQueries);
  log(`${limited.length} trường · ${topics.map((topic) => topic.id).join(', ')} · ${selectedJobs.length} truy vấn · ${provider}`);

  if (dryRun) {
    for (const job of selectedJobs.slice(0, 20)) console.log(`  ${job.query}`);
    log(`Dry run: ${selectedJobs.length} truy vấn, tối đa ${maxPages} trang.`);
    return { candidates: [], universitiesByDomain: new Map(), selectedJobs, topics, maxPages };
  }

  const universitiesByDomain = new Map(limited.map((item) => [item.domain, item]));
  const candidates = new Map();
  const scannedPairs = new Map();
  let consecutiveAuthErrors = 0;

  const searchLimit = pLimit(3);
  await Promise.all(
    selectedJobs.map((job) =>
      searchLimit(async () => {
        const result = await searchWeb({
          query: job.query,
          domain: job.university.domain,
          cfg,
          cacheGet: db.getSearchCache.bind(db),
          cacheSet: db.setSearchCache.bind(db),
          limit: 20,
        });

        stats.queries += 1;
        db.recordQuery({
          runId,
          query: job.query,
          universityDomain: job.university.domain,
          topicId: job.topic?.id || '__all__',
          provider: result.provider,
          results: result.results.length,
          error: result.error,
          now,
        });

        const pairKey = `${job.university.domain}|${job.topic?.id || '__all__'}`;
        scannedPairs.set(pairKey, { universityDomain: job.university.domain, topicId: job.topic?.id || '__all__' });

        if (result.error) {
          stats.errors += 1;
          if (stats.errorSamples.length < 20) stats.errorSamples.push({ reason: 'search', detail: result.error });
          if (/-(401|403)/.test(result.error) || result.error === 'missing-search-key') consecutiveAuthErrors += 1;
          return;
        }
        consecutiveAuthErrors = 0;

        const externalJob = !job.query.startsWith('site:');
        for (const item of bestResults(result.results, 5)) {
          const url = normalizeUrl(item.url);
          if (!url || isBlockedUrl(url) || isProbablyLogin(url)) continue;
          if (NON_HTML_RE.test(new URL(url).pathname)) continue;
          const host = hostOf(url);
          const allowed = isAllowedHost(host, job.university.domain) || (externalJob && isExternalCourseHost(host));
          if (!allowed) continue;
          const existing = candidates.get(url);
          if (existing) {
            if (job.topic && !existing.topicIds.includes(job.topic.id)) existing.topicIds.push(job.topic.id);
            continue;
          }
          candidates.set(url, {
            url,
            universityDomain: job.university.domain,
            topicIds: job.topic ? [job.topic.id] : [],
            query: job.query,
            title: item.title,
          });
        }
      }),
    ),
  );

  if (consecutiveAuthErrors > 5) {
    throw new Error('Search API từ chối xác thực nhiều lần. Kiểm tra SERPER_API_KEY/TAVILY_API_KEY và hạn mức.');
  }

  const ranked = [...candidates.values()].sort((a, b) => {
    const score = (item) => urlPathScore(item.url) + (item.topicIds.length ? 3 : 0) + (item.title ? 1 : 0);
    return score(b) - score(a);
  });
  const selected = ranked.slice(0, maxPages * 2);
  log(`${stats.queries} truy vấn → ${candidates.size} URL ứng viên → chọn ${selected.length} để tải`);

  return { candidates: selected, universitiesByDomain, selectedJobs, topics, maxPages, scannedPairs };
}

async function main() {
  let candidates;
  let universitiesByDomain;
  let scannedPairs = new Map();

  if (args.urls) {
    ({ candidates, universitiesByDomain } = await loadCandidatesFromUrls());
    log(`Chế độ URL trực tiếp: ${candidates.length} trang`);
  } else {
    const discovered = await discoverCandidates();
    if (dryRun) {
      db.close();
      return;
    }
    candidates = discovered.candidates;
    universitiesByDomain = discovered.universitiesByDomain;
    scannedPairs = discovered.scannedPairs || new Map();
  }

  const maxPages = Number(args['max-pages']) || cfg.maxPages;
  const selected = candidates.slice(0, maxPages);
  const crawlLimit = pLimit(4);

  let processed = 0;
  await Promise.all(
    selected.map((candidate) =>
      crawlLimit(async () => {
        try {
          await processCandidate(candidate, universitiesByDomain);
        } catch (error) {
          stats.errors += 1;
          if (stats.errorSamples.length < 20) {
            stats.errorSamples.push({ reason: 'crawl', detail: `${candidate.url} — ${error.message}` });
          }
        } finally {
          processed += 1;
          if (processed % 20 === 0) log(`Đã xử lý ${processed}/${selected.length} trang`);
        }
      }),
    ),
  );

  const archived = db.archiveStale({ now, minTermYear: cfg.minTermYear });
  const summary = {
    ...stats,
    startedAt: now.toISOString(),
    finishedAt: new Date().toISOString(),
    provider: resolveProvider(cfg),
    universities: universitiesByDomain.size,
    candidates: candidates.length,
    archived,
    topicsScanned: [...scannedPairs.values()],
  };

  for (const pair of scannedPairs.values()) {
    db.recordCoverage({
      universityDomain: pair.universityDomain,
      topicId: pair.topicId,
      accepted: acceptedPairs.get(`${pair.universityDomain}|${pair.topicId}`) || 0,
      now,
    });
  }

  db.finishRun(runId, summary);
  // Một lượt quét hỏng (hết credit, mất mạng, DB tạm rỗng) không được xoá dữ liệu của site đang live.
  const previousCourses = (() => {
    const file = path.join(ROOT, 'web/public/data/courses.json');
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')).length;
    } catch {
      return 0;
    }
  })();
  const freshCount = db.countCourses();
  let meta;
  let keptPrevious = false;
  if (args['no-export']) {
    meta = { totals: { courses: freshCount } };
  } else if (!freshCount && previousCourses) {
    meta = { totals: { courses: previousCourses } };
    keptPrevious = true;
  } else {
    meta = exportAll(db, {
      mode,
      windowDays: cfg.windowDays,
      minTermYear: cfg.minTermYear,
      now: new Date(),
      runSummary: summary,
    });
  }

  log(
    `Kết quả: ${summary.queries} truy vấn · ${summary.pages} trang · ${summary.accepted} nhận (${summary.newCourses} mới, ${summary.updatedCourses} cập nhật) · ${summary.rejected} loại · ${summary.llmCalls} lượt LLM · ${summary.resourcesVerified}/${summary.resourcesChecked} tài nguyên đạt · ${summary.errors} lỗi`,
  );
  if (Object.keys(summary.reasons).length) {
    log(`Lý do loại: ${Object.entries(summary.reasons).map(([reason, count]) => `${reason}=${count}`).join(', ')}`);
  }
  log(
    keptPrevious
      ? `Không môn nào đạt — giữ nguyên ${meta.totals.courses} môn đã xuất trước, không ghi đè web/public/data`
      : `Đã xuất ${meta.totals.courses} môn → web/public/data`,
  );

  db.close();
}

main().catch((error) => {
  console.error(`[scan] LỖI: ${error.message}`);
  try {
    db.finishRun(runId, { ...stats, error: error.message, finishedAt: new Date().toISOString() });
    db.close();
  } catch {
    // Ignore cleanup errors.
  }
  process.exit(1);
});
