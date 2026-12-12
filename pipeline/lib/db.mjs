import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ROOT, nowIso, sha1 } from './util.mjs';

const DB_FILE = path.join(ROOT, 'data/course-radar.db');

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS universities (
  domain TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  country TEXT,
  region TEXT,
  qs_band TEXT,
  lists TEXT,
  enabled INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  label TEXT,
  label_en TEXT,
  topic_group TEXT,
  color TEXT,
  keywords TEXT,
  queries TEXT,
  weight INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS courses (
  id TEXT PRIMARY KEY,
  university_domain TEXT NOT NULL,
  university TEXT NOT NULL,
  country TEXT,
  region TEXT,
  title TEXT NOT NULL,
  course_code TEXT,
  url TEXT NOT NULL,
  canonical_url TEXT NOT NULL UNIQUE,
  term_season TEXT,
  term_year INTEGER,
  term_label TEXT,
  level TEXT,
  language TEXT,
  description TEXT,
  instructors TEXT,
  credits INTEGER,
  syllabus_url TEXT,
  materials TEXT,
  topics TEXT,
  status TEXT,
  recency_basis TEXT,
  confidence REAL,
  needs_review INTEGER DEFAULT 0,
  evidence TEXT,
  source TEXT,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  last_verified TEXT NOT NULL,
  http_last_modified TEXT,
  content_hash TEXT,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_courses_natural
  ON courses (university_domain, course_code, term_year, term_season)
  WHERE course_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_courses_term ON courses (term_year, term_season);
CREATE INDEX IF NOT EXISTS idx_courses_seen ON courses (first_seen);
CREATE INDEX IF NOT EXISTS idx_courses_status ON courses (status);

CREATE TABLE IF NOT EXISTS course_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id TEXT,
  run_id TEXT,
  type TEXT,
  at TEXT NOT NULL,
  detail TEXT
);

CREATE TABLE IF NOT EXISTS scan_runs (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  mode TEXT,
  queries INTEGER DEFAULT 0,
  pages INTEGER DEFAULT 0,
  accepted INTEGER DEFAULT 0,
  rejected INTEGER DEFAULT 0,
  llm_calls INTEGER DEFAULT 0,
  errors INTEGER DEFAULT 0,
  summary TEXT
);

CREATE TABLE IF NOT EXISTS query_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT,
  query TEXT,
  university_domain TEXT,
  topic_id TEXT,
  provider TEXT,
  results INTEGER,
  error TEXT,
  at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS search_cache (
  hash TEXT PRIMARY KEY,
  provider TEXT,
  query TEXT,
  payload TEXT,
  fetched_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS page_seen (
  url TEXT PRIMARY KEY,
  university_domain TEXT,
  status TEXT,
  reason TEXT,
  title TEXT,
  http_last_modified TEXT,
  content_hash TEXT,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS resource_checks (
  url TEXT PRIMARY KEY,
  ok INTEGER NOT NULL,
  status INTEGER,
  content_type TEXT,
  final_url TEXT,
  checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS coverage (
  university_domain TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  last_scanned_at TEXT,
  attempts INTEGER DEFAULT 0,
  accepted INTEGER DEFAULT 0,
  PRIMARY KEY (university_domain, topic_id)
);

CREATE TABLE IF NOT EXISTS open_courses (
  source TEXT NOT NULL,
  slug TEXT NOT NULL,
  code TEXT,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  term TEXT,
  year INTEGER,
  topics TEXT,
  matched_course_id TEXT,
  match_score REAL DEFAULT 0,
  zip_url TEXT,
  document_count INTEGER DEFAULT 0,
  harvested_at TEXT,
  expanded INTEGER DEFAULT 0,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (source, slug)
);

CREATE INDEX IF NOT EXISTS idx_open_courses_harvest ON open_courses (source, harvested_at);

CREATE TABLE IF NOT EXISTS open_files (
  url TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  slug TEXT NOT NULL,
  title TEXT,
  format TEXT,
  kind TEXT,
  section_key TEXT,
  section_label TEXT,
  resource_url TEXT,
  size_bytes INTEGER,
  verified INTEGER,
  http_status INTEGER,
  checked_at TEXT,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_open_files_course ON open_files (source, slug);
CREATE INDEX IF NOT EXISTS idx_open_files_check ON open_files (verified);
`;

let instance = null;

export function openDb(file = DB_FILE) {
  if (instance) return instance;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  instance = {
    raw: db,

    upsertUniversities(list) {
      const stmt = db.prepare(`
        INSERT INTO universities (domain, name, country, region, qs_band, lists, enabled)
        VALUES (?, ?, ?, ?, ?, ?, 1)
        ON CONFLICT(domain) DO UPDATE SET
          name = excluded.name,
          country = excluded.country,
          region = excluded.region,
          qs_band = excluded.qs_band,
          lists = excluded.lists
      `);
      for (const item of list) {
        stmt.run(item.domain, item.name, item.country, item.region, item.qsBand || null, JSON.stringify(item.lists || []));
      }
    },

    upsertTopics(list) {
      const stmt = db.prepare(`
        INSERT INTO topics (id, label, label_en, topic_group, color, keywords, queries, weight)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          label = excluded.label,
          label_en = excluded.label_en,
          topic_group = excluded.topic_group,
          color = excluded.color,
          keywords = excluded.keywords,
          queries = excluded.queries,
          weight = excluded.weight
      `);
      for (const item of list) {
        stmt.run(
          item.id,
          item.label,
          item.labelEn,
          item.group,
          item.color,
          JSON.stringify(item.keywords || []),
          JSON.stringify(item.queries || []),
          item.weight || 1,
        );
      }
    },

    getUniversities() {
      return db.prepare('SELECT * FROM universities WHERE enabled = 1 ORDER BY name').all().map((row) => ({
        domain: row.domain,
        name: row.name,
        country: row.country,
        region: row.region,
        qsBand: row.qs_band,
        lists: safeJson(row.lists, []),
      }));
    },

    getTopics() {
      return db.prepare('SELECT * FROM topics ORDER BY weight DESC, label').all().map((row) => ({
        id: row.id,
        label: row.label,
        labelEn: row.label_en,
        group: row.topic_group,
        color: row.color,
        keywords: safeJson(row.keywords, []),
        queries: safeJson(row.queries, []),
        weight: row.weight || 1,
      }));
    },

    getResourceCheck(url, ttlDays = 45) {
      const row = db.prepare('SELECT * FROM resource_checks WHERE url = ?').get(url);
      if (!row) return null;
      const age = Date.now() - new Date(row.checked_at).getTime();
      if (age > ttlDays * 86400000) return null;
      return {
        ok: Boolean(row.ok),
        status: row.status,
        contentType: row.content_type,
        finalUrl: row.final_url,
        checkedAt: row.checked_at,
      };
    },

    setResourceCheck({ url, ok, status, contentType, finalUrl, now = new Date() }) {
      db.prepare(`
        INSERT INTO resource_checks (url, ok, status, content_type, final_url, checked_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(url) DO UPDATE SET
          ok = excluded.ok, status = excluded.status, content_type = excluded.content_type,
          final_url = excluded.final_url, checked_at = excluded.checked_at
      `).run(url, ok ? 1 : 0, status || 0, contentType || null, finalUrl || null, now.toISOString());
    },

    getSearchCache(hash, ttlDays = 21) {      const row = db.prepare('SELECT * FROM search_cache WHERE hash = ?').get(hash);
      if (!row) return null;
      const age = Date.now() - new Date(row.fetched_at).getTime();
      if (age > ttlDays * 86400000) return null;
      return { payload: safeJson(row.payload, null), fetchedAt: row.fetched_at, provider: row.provider };
    },

    setSearchCache(hash, provider, query, payload) {
      db.prepare(`
        INSERT INTO search_cache (hash, provider, query, payload, fetched_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(hash) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at
      `).run(hash, provider, query, JSON.stringify(payload), nowIso());
    },

    findCourseByCanonical(canonicalUrl) {
      return db.prepare('SELECT * FROM courses WHERE canonical_url = ?').get(canonicalUrl) || null;
    },

    findCourseByKey(domain, code, year, season) {
      if (!code || !year) return null;
      return db
        .prepare(
          `SELECT * FROM courses WHERE university_domain = ? AND course_code = ? AND term_year = ? AND COALESCE(term_season, 'unknown') = ?`,
        )
        .get(domain, code, year, season || 'unknown') || null;
    },

    upsertCourse(course, { runId, source = 'live', now = new Date() } = {}) {
      const timestamp = now.toISOString();
      const canonical = course.canonicalUrl;
      let existing = this.findCourseByCanonical(canonical);
      if (!existing && course.courseCode && course.term?.year) {
        existing = this.findCourseByKey(
          course.universityDomain,
          course.courseCode,
          course.term.year,
          course.term.season || 'unknown',
        );
      }

      const signature = sha1(
        JSON.stringify({
          title: course.title,
          code: course.courseCode,
          term: course.term,
          description: course.description,
          syllabus: course.syllabusUrl,
          materials: course.materials,
        }),
        16,
      );

      const materials = JSON.stringify(course.materials || []);
      const topics = JSON.stringify(course.topics || []);
      const instructors = JSON.stringify(course.instructors || []);
      const evidence = JSON.stringify(course.evidence || {});

      if (existing) {
        const changedFields = [];
        if (existing.content_hash !== signature) {
          if (existing.title !== course.title) changedFields.push('title');
          if ((existing.term_label || null) !== (course.term?.label || null)) changedFields.push('term');
          if ((existing.description || null) !== (course.description || null)) changedFields.push('description');
          if ((existing.syllabus_url || null) !== (course.syllabusUrl || null)) changedFields.push('syllabus');
        }
        const merged = {
          title: course.title || existing.title,
          courseCode: course.courseCode || existing.course_code,
          termSeason: course.term?.season || existing.term_season,
          termYear: course.term?.year || existing.term_year,
          termLabel: course.term?.label || existing.term_label,
          level: course.level || existing.level,
          language: course.language || existing.language,
          description: course.description || existing.description,
          instructors: course.instructors?.length ? instructors : existing.instructors,
          credits: course.credits ?? existing.credits,
          syllabusUrl: course.syllabusUrl || existing.syllabus_url,
          materials: course.materials?.length ? materials : existing.materials,
          topics: course.topics?.length ? topics : existing.topics,
          status: course.status || existing.status,
          confidence: Math.max(Number(existing.confidence) || 0, Number(course.confidence) || 0),
          needsReview: course.needsReview ? 1 : existing.needs_review,
          evidence,
          httpLastModified: course.evidence?.lastModified || existing.http_last_modified,
          contentHash: signature,
          source: existing.source === 'demo' && source !== 'demo' ? source : existing.source,
        };

        db.prepare(`
          UPDATE courses SET
            university = ?, country = ?, region = ?,
            title = ?, course_code = ?, term_season = ?, term_year = ?, term_label = ?,
            level = ?, language = ?, description = ?, instructors = ?, credits = ?,
            syllabus_url = ?, materials = ?, topics = ?, status = ?, confidence = ?,
            needs_review = ?, evidence = ?, last_seen = ?, last_verified = ?,
            http_last_modified = ?, content_hash = ?, updated_at = ?, source = ?
          WHERE id = ?
        `).run(
          course.university || existing.university,
          course.country || existing.country,
          course.region || existing.region,
          merged.title,
          merged.courseCode,
          merged.termSeason,
          merged.termYear,
          merged.termLabel,
          merged.level,
          merged.language,
          merged.description,
          merged.instructors,
          merged.credits,
          merged.syllabusUrl,
          merged.materials,
          merged.topics,
          merged.status,
          merged.confidence,
          merged.needsReview,
          merged.evidence,
          timestamp,
          timestamp,
          merged.httpLastModified,
          merged.contentHash,
          timestamp,
          merged.source,
          existing.id,
        );

        if (changedFields.length) {
          db.prepare('INSERT INTO course_events (course_id, run_id, type, at, detail) VALUES (?, ?, ?, ?, ?)').run(
            existing.id,
            runId || null,
            'updated',
            timestamp,
            JSON.stringify({ changedFields }),
          );
        }

        return { id: existing.id, action: changedFields.length ? 'updated' : 'unchanged', changedFields };
      }

      const id = sha1(canonical, 12);
      db.prepare(`
        INSERT INTO courses (
          id, university_domain, university, country, region, title, course_code, url, canonical_url,
          term_season, term_year, term_label, level, language, description, instructors, credits,
          syllabus_url, materials, topics, status, recency_basis, confidence, needs_review, evidence,
          source, first_seen, last_seen, last_verified, http_last_modified, content_hash, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        course.universityDomain,
        course.university,
        course.country || null,
        course.region || null,
        course.title,
        course.courseCode || null,
        course.url,
        canonical,
        course.term?.season || null,
        course.term?.year || null,
        course.term?.label || null,
        course.level || 'unknown',
        course.language || 'en',
        course.description || null,
        instructors,
        course.credits ?? null,
        course.syllabusUrl || null,
        materials,
        topics,
        course.status || 'active',
        course.recencyBasis || null,
        course.confidence || 0,
        course.needsReview ? 1 : 0,
        evidence,
        source,
        timestamp,
        timestamp,
        timestamp,
        course.evidence?.lastModified || null,
        signature,
        timestamp,
      );

      db.prepare('INSERT INTO course_events (course_id, run_id, type, at, detail) VALUES (?, ?, ?, ?, ?)').run(
        id,
        runId || null,
        'new',
        timestamp,
        JSON.stringify({ title: course.title, term: course.term?.label || null }),
      );

      return { id, action: 'new', changedFields: [] };
    },

    touchCourse(canonicalUrl, now = new Date()) {
      const result = db
        .prepare('UPDATE courses SET last_seen = ? WHERE canonical_url = ?')
        .run(now.toISOString(), canonicalUrl);
      return result.changes > 0;
    },

    markSeen({ url, universityDomain, status, reason, title, lastModified, contentHash, now = new Date() }) {
      const timestamp = now.toISOString();
      db.prepare(`
        INSERT INTO page_seen (url, university_domain, status, reason, title, http_last_modified, content_hash, first_seen, last_seen)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(url) DO UPDATE SET
          status = excluded.status, reason = excluded.reason, title = excluded.title,
          http_last_modified = excluded.http_last_modified, content_hash = excluded.content_hash,
          last_seen = excluded.last_seen
      `).run(url, universityDomain || null, status, reason || null, title || null, lastModified || null, contentHash || null, timestamp, timestamp);
    },

    seenRecently(url, days = 14) {
      const row = db.prepare('SELECT * FROM page_seen WHERE url = ?').get(url);
      if (!row) return null;
      const age = Date.now() - new Date(row.last_seen).getTime();
      return age <= days * 86400000 ? row : null;
    },

    recordQuery({ runId, query, universityDomain, topicId, provider, results, error, now = new Date() }) {
      db.prepare(`
        INSERT INTO query_log (run_id, query, university_domain, topic_id, provider, results, error, at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(runId, query, universityDomain || null, topicId || null, provider || null, results || 0, error || null, now.toISOString());
    },

    recordCoverage({ universityDomain, topicId, accepted = 0, now = new Date() }) {
      db.prepare(`
        INSERT INTO coverage (university_domain, topic_id, last_scanned_at, attempts, accepted)
        VALUES (?, ?, ?, 1, ?)
        ON CONFLICT(university_domain, topic_id) DO UPDATE SET
          last_scanned_at = excluded.last_scanned_at,
          attempts = coverage.attempts + 1,
          accepted = coverage.accepted + excluded.accepted
      `).run(universityDomain, topicId, now.toISOString(), accepted);
    },

    getCoverageMap() {
      const map = new Map();
      for (const row of db.prepare('SELECT university_domain, MAX(last_scanned_at) last_scanned FROM coverage GROUP BY university_domain').all()) {
        map.set(row.university_domain, row.last_scanned);
      }
      return map;
    },

    startRun({ mode, startedAt = nowIso() }) {
      const id = `run_${startedAt.replace(/[^0-9]/g, '').slice(0, 14)}`;
      db.prepare('INSERT INTO scan_runs (id, started_at, mode) VALUES (?, ?, ?)').run(id, startedAt, mode);
      return id;
    },

    finishRun(id, summary) {
      db.prepare(`
        UPDATE scan_runs SET finished_at = ?, queries = ?, pages = ?, accepted = ?, rejected = ?,
          llm_calls = ?, errors = ?, summary = ? WHERE id = ?
      `).run(
        nowIso(),
        summary.queries || 0,
        summary.pages || 0,
        summary.accepted || 0,
        summary.rejected || 0,
        summary.llmCalls || 0,
        summary.errors || 0,
        JSON.stringify(summary),
        id,
      );
    },

    archiveStale({ now = new Date(), minTermYear = now.getUTCFullYear() - 2 } = {}) {
      const rows = db.prepare('SELECT id, term_year, term_season, term_label FROM courses WHERE status != ?').all('archived');
      let archived = 0;
      for (const row of rows) {
        if (!row.term_year) continue;
        if (row.term_year < minTermYear) {
          db.prepare('UPDATE courses SET status = ?, updated_at = ? WHERE id = ?').run(
            'archived',
            now.toISOString(),
            row.id,
          );
          db.prepare('INSERT INTO course_events (course_id, run_id, type, at, detail) VALUES (?, ?, ?, ?, ?)').run(
            row.id,
            null,
            'archived',
            now.toISOString(),
            JSON.stringify({ term: row.term_label }),
          );
          archived += 1;
        }
      }
      return archived;
    },

    getAllCourses() {
      return db.prepare(`
        SELECT c.*, u.qs_band, u.lists, u.name AS uni_name
        FROM courses c LEFT JOIN universities u ON u.domain = c.university_domain
        ORDER BY c.first_seen DESC, c.title
      `).all().map(mapCourseRow);
    },

    updateCourseResources({ id, materials, syllabusUrl, topics, evidence, status, now = new Date() }) {
      db.prepare(`
        UPDATE courses SET materials = ?, syllabus_url = ?, topics = COALESCE(?, topics), evidence = ?,
          status = COALESCE(?, status), last_verified = ?, updated_at = ?
        WHERE id = ?
      `).run(
        JSON.stringify(materials || []),
        syllabusUrl || null,
        topics ? JSON.stringify(topics) : null,
        JSON.stringify(evidence || {}),
        status || null,
        now.toISOString(),
        now.toISOString(),
        id,
      );
    },

    getCoverageRows() {
      return db.prepare(`
        SELECT u.domain, u.name, u.country, u.region, u.qs_band, u.lists,
          (SELECT COUNT(*) FROM courses c WHERE c.university_domain = u.domain AND c.status != 'archived') AS courses,
          (SELECT MAX(last_scanned_at) FROM coverage cv WHERE cv.university_domain = u.domain) AS last_scanned,
          (SELECT COUNT(*) FROM coverage cv WHERE cv.university_domain = u.domain) AS topics_scanned
        FROM universities u WHERE u.enabled = 1 ORDER BY u.name
      `).all().map((row) => ({
        domain: row.domain,
        name: row.name,
        country: row.country,
        region: row.region,
        rankBand: row.qs_band,
        lists: safeJson(row.lists, []),
        courses: Number(row.courses) || 0,
        lastScannedAt: row.last_scanned,
        topicsScanned: Number(row.topics_scanned) || 0,
      }));
    },

    getLastRun() {
      const row = db.prepare('SELECT * FROM scan_runs ORDER BY started_at DESC LIMIT 1').get();
      if (!row) return null;
      return { ...row, summary: safeJson(row.summary, {}) };
    },

    countCourses() {
      return Number(db.prepare('SELECT COUNT(*) c FROM courses WHERE status != ?').get('archived').c) || 0;
    },

    upsertOpenCourse(course, { now = new Date() } = {}) {
      const stamp = now.toISOString();
      const first = db
        .prepare('SELECT first_seen FROM open_courses WHERE source = ? AND slug = ?')
        .get(course.source, course.slug);
      db.prepare(`
        INSERT INTO open_courses (source, slug, code, title, url, term, year, topics, matched_course_id, match_score, first_seen, last_seen, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(source, slug) DO UPDATE SET
          code = excluded.code,
          title = excluded.title,
          url = excluded.url,
          term = excluded.term,
          year = excluded.year,
          topics = excluded.topics,
          matched_course_id = excluded.matched_course_id,
          match_score = excluded.match_score,
          last_seen = excluded.last_seen,
          updated_at = excluded.updated_at
      `).run(
        course.source,
        course.slug,
        course.code || null,
        course.title,
        course.url,
        course.term || null,
        course.year || null,
        JSON.stringify(course.topics || []),
        course.matchedCourseId || null,
        Number(course.matchScore) || 0,
        first?.first_seen || stamp,
        stamp,
        stamp,
      );
    },

    // Số liệu đợt quét tệp ghi tách riêng để lượt cập nhật danh mục không xoá mất kết quả cũ.
    markOpenCourseHarvested({ source, slug, documentCount = 0, zipUrl = null, expanded = false, now = new Date() }) {
      const stamp = now.toISOString();
      db.prepare(`
        UPDATE open_courses
        SET document_count = ?, zip_url = ?, harvested_at = ?, expanded = ?, updated_at = ?
        WHERE source = ? AND slug = ?
      `).run(Number(documentCount) || 0, zipUrl, stamp, expanded ? 1 : 0, stamp, source, slug);
    },

    listOpenCourses(source) {
      return db
        .prepare('SELECT * FROM open_courses WHERE source = ? ORDER BY year DESC, code')
        .all(source)
        .map((row) => ({
          source: row.source,
          slug: row.slug,
          code: row.code,
          title: row.title,
          url: row.url,
          term: row.term,
          year: row.year,
          topics: safeJson(row.topics, []),
          matchedCourseId: row.matched_course_id,
          matchScore: Number(row.match_score) || 0,
          zipUrl: row.zip_url,
          documentCount: Number(row.document_count) || 0,
          harvestedAt: row.harvested_at,
          expanded: Boolean(row.expanded),
          lastSeen: row.last_seen,
        }));
    },

    syncOpenFiles(source, slug, files, { now = new Date() } = {}) {
      const stamp = now.toISOString();
      const keep = new Set((files || []).map((file) => file.url));
      const remove = db.prepare('DELETE FROM open_files WHERE source = ? AND slug = ? AND url = ?');
      for (const row of db.prepare('SELECT url FROM open_files WHERE source = ? AND slug = ?').all(source, slug)) {
        if (!keep.has(row.url)) remove.run(source, slug, row.url);
      }
      // ON CONFLICT không đụng cột verified: kết quả kiểm tra từ lượt trước vẫn giữ cho tới hạn cache.
      const write = db.prepare(`
        INSERT INTO open_files (url, source, slug, title, format, kind, section_key, section_label, resource_url, size_bytes, first_seen, last_seen)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(url) DO UPDATE SET
          title = excluded.title,
          format = excluded.format,
          kind = excluded.kind,
          section_key = excluded.section_key,
          section_label = excluded.section_label,
          resource_url = excluded.resource_url,
          size_bytes = excluded.size_bytes,
          last_seen = excluded.last_seen
      `);
      db.exec('BEGIN');
      try {
        for (const file of files || []) {
          write.run(
            file.url,
            source,
            slug,
            file.title || null,
            file.format || null,
            file.kind || 'other',
            file.sectionKey || null,
            file.sectionLabel || null,
            file.resourceUrl || null,
            Number(file.sizeBytes) || null,
            stamp,
            stamp,
          );
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return keep.size;
    },

    listOpenFiles(source) {
      return db
        .prepare('SELECT * FROM open_files WHERE source = ? ORDER BY slug, kind, title')
        .all(source)
        .map((row) => ({
          url: row.url,
          slug: row.slug,
          title: row.title,
          format: row.format,
          kind: row.kind || 'other',
          sectionKey: row.section_key,
          sectionLabel: row.section_label,
          resourceUrl: row.resource_url,
          sizeBytes: row.size_bytes,
          verified: row.verified == null ? null : Boolean(row.verified),
          httpStatus: row.http_status,
          checkedAt: row.checked_at,
        }));
    },

    // Ưu tiên kiểm tra tệp giáo trình của môn khớp radar và môn mới nhất — ngân sách mỗi lượt có hạn.
    pendingOpenFileChecks(source, limit = 40) {
      return db
        .prepare(`
          SELECT f.url FROM open_files f
          JOIN open_courses c ON c.source = f.source AND c.slug = f.slug
          WHERE f.source = ? AND f.verified IS NULL
            AND f.format IN ('pdf','ppt','pptx','doc','docx','epub')
          ORDER BY c.match_score DESC, c.year DESC,
            CASE f.kind WHEN 'slides' THEN 0 WHEN 'notes' THEN 1 WHEN 'exercises' THEN 2 WHEN 'exams' THEN 3 ELSE 4 END,
            f.title
          LIMIT ?
        `)
        .all(source, limit)
        .map((row) => row.url);
    },

    setOpenFileCheck({ url, ok, status = null, now = new Date() }) {
      db.prepare('UPDATE open_files SET verified = ?, http_status = ?, checked_at = ? WHERE url = ?').run(
        ok ? 1 : 0,
        Number(status) || null,
        now.toISOString(),
        url,
      );
    },

    close() {
      db.close();
      instance = null;
    },
  };
  return instance;
}

function safeJson(value, fallback) {
  if (value == null) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function mapCourseRow(row) {
  return {
    id: row.id,
    university: row.university,
    universityDomain: row.university_domain,
    country: row.country,
    region: row.region,
    rankBand: row.qs_band || null,
    lists: safeJson(row.lists, []),
    title: row.title,
    courseCode: row.course_code,
    url: row.url,
    canonicalUrl: row.canonical_url,
    term: row.term_year
      ? { season: row.term_season || 'unknown', year: row.term_year, label: row.term_label || `Năm học ${row.term_year}` }
      : null,
    level: row.level,
    language: row.language,
    description: row.description,
    instructors: safeJson(row.instructors, []),
    credits: row.credits,
    syllabusUrl: row.syllabus_url,
    materials: safeJson(row.materials, []),
    topics: safeJson(row.topics, []),
    status: row.status,
    recencyBasis: row.recency_basis,
    confidence: Number(row.confidence) || 0,
    needsReview: Boolean(row.needs_review),
    evidence: safeJson(row.evidence, {}),
    source: row.source,
    firstSeen: row.first_seen,
    lastSeen: row.last_seen,
    lastVerified: row.last_verified,
    httpLastModified: row.http_last_modified,
    updatedAt: row.updated_at,
  };
}
