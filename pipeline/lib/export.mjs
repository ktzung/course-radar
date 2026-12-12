import fs from 'node:fs';
import path from 'node:path';
import { ROOT, csvEscape, nowIso, writeJson } from './util.mjs';
import { nextDailyRun, termEnd, termLabel } from './dates.mjs';

const OUTPUT_DIR = path.join(ROOT, 'web/public/data');
const EXPORT_DIR = path.join(ROOT, 'data/export');

function countBy(list, keyFn) {
  const map = new Map();
  for (const item of list) {
    const key = keyFn(item);
    if (key == null) continue;
    map.set(key, (map.get(key) || 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

function weekKey(date) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() - day + 1);
  return d.toISOString().slice(0, 10);
}

function normalizeCourse(course, now) {
  const firstSeen = new Date(course.firstSeen);
  const isNew = !Number.isNaN(firstSeen.getTime()) && now.getTime() - firstSeen.getTime() <= 7 * 86400000;
  const end = course.term ? termEnd(course.term) : null;
  return {
    ...course,
    isNew,
    isEnded: end ? end < now : false,
    termLabel: course.term ? termLabel(course.term) : null,
    confidence: Math.round((Number(course.confidence) || 0) * 100) / 100,
    materials: (course.materials || []).map((item) => ({
      type: item.type || 'other',
      label: item.label || item.type || 'Tài liệu',
      url: item.url,
      verified: item.verified === true,
      httpStatus: item.httpStatus ?? null,
      contentType: item.contentType || null,
      checkedAt: item.checkedAt || null,
    })),
  };
}

export function exportAll(db, { mode = 'live', windowDays = 730, now = new Date(), minTermYear = now.getUTCFullYear() - 2, runSummary = null } = {}) {
  const rawCourses = db.getAllCourses();
  const courses = rawCourses.map((course) => normalizeCourse(course, now));
  const active = courses.filter((course) => course.status !== 'archived');
  const sources = [...new Set(active.map((course) => course.source).filter(Boolean))];
  const resolvedMode = mode === 'demo' ? 'demo' : sources.length === 1 && sources[0] === 'demo' ? 'demo' : sources.length === 0 ? 'empty' : sources.includes('demo') ? 'mixed' : 'live';

  const coverage = db.getCoverageRows();
  const lastRun = db.getLastRun();
  const topics = db.getTopics();
  const topicMeta = new Map(topics.map((topic) => [topic.id, topic]));

  const topicCounts = countBy(
    active.flatMap((course) => (course.topics?.length ? course.topics : ['unclassified'])),
    (id) => id,
  );

  const terms = countBy(active.filter((course) => course.term?.year), (course) => course.term.label);

  const timelineMap = new Map();
  for (let index = 11; index >= 0; index -= 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    date.setUTCDate(date.getUTCDate() - index * 7);
    timelineMap.set(weekKey(date), 0);
  }
  for (const course of active) {
    const key = weekKey(course.firstSeen);
    if (key && timelineMap.has(key)) timelineMap.set(key, timelineMap.get(key) + 1);
  }

  const facets = {
    byTopic: topicCounts.map(([id, count]) => ({
      id,
      label: topicMeta.get(id)?.label || 'Chưa phân loại',
      color: topicMeta.get(id)?.color || '#94a3b8',
      count,
    })),
    byRegion: countBy(active, (course) => course.region).map(([label, count]) => ({ label, count })),
    byCountry: countBy(active, (course) => course.country).slice(0, 12).map(([label, count]) => ({ label, count })),
    byBand: countBy(active, (course) => course.rankBand || 'CSRankings').map(([label, count]) => ({ label, count })),
    byLevel: countBy(active, (course) => course.level || 'unknown').map(([label, count]) => ({ label, count })),
    byTerm: terms.map(([label, count]) => ({ label, count })),
    bySource: countBy(active, (course) => course.source || 'unknown').map(([label, count]) => ({ label, count })),
    timeline: [...timelineMap.entries()].map(([week, count]) => ({ week, count })),
  };

  const meta = {
    generatedAt: nowIso(now),
    nextUpdateAt: nextDailyRun(now).toISOString(),
    timezone: 'Asia/Ho_Chi_Minh',
    windowDays,
    minTermYear,
    mode: resolvedMode,
    totals: {
      courses: active.length,
      universities: new Set(active.map((course) => course.universityDomain)).size,
      countries: new Set(active.map((course) => course.country).filter(Boolean)).size,
      newThisWeek: active.filter((course) => course.isNew).length,
      withSyllabus: active.filter((course) => course.syllabusUrl).length,
      withMaterials: active.filter((course) => (course.materials || []).length).length,
      materials: active.reduce((total, course) => total + (course.materials || []).length, 0),
      fileMaterials: active.reduce(
        (total, course) => total + (course.materials || []).filter((item) => item.format).length,
        0,
      ),
      pdfMaterials: active.reduce(
        (total, course) => total + (course.materials || []).filter((item) => item.format === 'pdf').length,
        0,
      ),
      slideMaterials: active.reduce(
        (total, course) =>
          total + (course.materials || []).filter((item) => item.format === 'pptx' || item.format === 'ppt').length,
        0,
      ),
      withVerifiedResources: active.filter((course) => (course.materials || []).some((item) => item.verified)).length,
      verifiedResources: active.reduce(
        (total, course) => total + (course.materials || []).filter((item) => item.verified).length,
        0,
      ),
      upcoming: active.filter((course) => course.status === 'upcoming').length,
      needsReview: active.filter((course) => course.needsReview).length,
      scannedUniversities: coverage.filter((row) => row.lastScannedAt).length,
      configuredUniversities: coverage.length,
    },
    facets,
    lastRun: lastRun
      ? {
          id: lastRun.id,
          startedAt: lastRun.started_at,
          finishedAt: lastRun.finished_at,
          mode: lastRun.mode,
          queries: lastRun.queries,
          pages: lastRun.pages,
          accepted: lastRun.accepted,
          rejected: lastRun.rejected,
          llmCalls: lastRun.llm_calls,
          errors: lastRun.errors,
        }
      : runSummary,
    coverage: {
      scanned: coverage.filter((row) => row.lastScannedAt).length,
      configured: coverage.length,
      withCourses: coverage.filter((row) => row.courses > 0).length,
    },
  };

  writeJson(path.join(OUTPUT_DIR, 'courses.json'), active);
  writeJson(path.join(OUTPUT_DIR, 'topics.json'), topics);
  writeJson(path.join(OUTPUT_DIR, 'meta.json'), meta);
  writeJson(path.join(OUTPUT_DIR, 'coverage.json'), coverage);
  writeJson(path.join(ROOT, 'data/last-run.json'), meta);

  const csvHeaders = [
    'university', 'country', 'region', 'rank_band', 'title', 'course_code', 'term', 'level',
    'topics', 'language', 'url', 'syllabus_url', 'credits', 'first_seen', 'last_seen',
    'confidence', 'source',
  ];

  const csvRows = [
    csvHeaders.join(','),
    ...active.map((course) => [
      course.university,
      course.country,
      course.region,
      course.rankBand || 'CSRankings',
      course.title,
      course.courseCode,
      course.termLabel,
      course.level,
      (course.topics || []).join('; '),
      course.language,
      course.url,
      course.syllabusUrl,
      course.credits,
      course.firstSeen,
      course.lastSeen,
      course.confidence,
      course.source,
    ].map(csvEscape).join(',')),
  ].join('\n');

  fs.mkdirSync(EXPORT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUTPUT_DIR, 'courses.csv'), `\uFEFF${csvRows}\n`);
  fs.writeFileSync(path.join(EXPORT_DIR, 'courses.csv'), `\uFEFF${csvRows}\n`);
  fs.writeFileSync(
    path.join(EXPORT_DIR, 'courses.jsonl'),
    `${active.map((course) => JSON.stringify(course)).join('\n')}\n`,
  );

  return meta;
}
