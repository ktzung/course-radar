import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ROOT, nowIso } from './util.mjs';

const DB_FILE = path.join(ROOT, 'data/remote-radar.db');

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  domain TEXT NOT NULL,
  careers_url TEXT NOT NULL,
  blurb TEXT,
  extra_links TEXT,
  category TEXT,
  category_id TEXT,
  source_line INTEGER,
  state TEXT DEFAULT 'unchecked',
  state_reason TEXT,
  board_provider TEXT,
  board_slug TEXT,
  board_url TEXT,
  board_readme INTEGER DEFAULT 0,
  roles_live INTEGER DEFAULT 0,
  careers_status INTEGER,
  careers_final_url TEXT,
  careers_final_host TEXT,
  careers_title TEXT,
  careers_checked_at TEXT,
  relocated_to TEXT,
  evidence TEXT,
  notes TEXT,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS companies_state_idx ON companies(state);
CREATE INDEX IF NOT EXISTS companies_domain_idx ON companies(domain);

CREATE TABLE IF NOT EXISTS postings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  provider TEXT,
  provider_job_id TEXT,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  locations TEXT,
  countries TEXT,
  department TEXT,
  team TEXT,
  commitment TEXT,
  workplace TEXT,
  remote_raw INTEGER,
  description TEXT,
  description_length INTEGER,
  level TEXT,
  level_basis TEXT,
  years_min INTEGER,
  years_max INTEGER,
  family TEXT,
  families TEXT,
  skills TEXT,
  skill_groups TEXT,
  geo_scopes TEXT,
  geo_primary TEXT,
  vn_fit TEXT,
  vn_reasons TEXT,
  timezone_policy TEXT,
  salary_min REAL,
  salary_max REAL,
  salary_currency TEXT,
  salary_period TEXT,
  salary_raw TEXT,
  salary_source TEXT,
  posted_at TEXT,
  updated_at TEXT,
  active INTEGER DEFAULT 1,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS postings_company_idx ON postings(company_id);
CREATE INDEX IF NOT EXISTS postings_active_idx ON postings(active);
CREATE UNIQUE INDEX IF NOT EXISTS postings_url_idx ON postings(url);

CREATE TABLE IF NOT EXISTS fetch_cache (
  url TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  status INTEGER,
  ok INTEGER DEFAULT 0,
  roles INTEGER DEFAULT 0,
  content_hash TEXT,
  error TEXT,
  checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  mode TEXT,
  companies_seen INTEGER DEFAULT 0,
  careers_checked INTEGER DEFAULT 0,
  boards_resolved INTEGER DEFAULT 0,
  postings_total INTEGER DEFAULT 0,
  postings_new INTEGER DEFAULT 0,
  postings_gone INTEGER DEFAULT 0,
  errors INTEGER DEFAULT 0,
  skipped INTEGER DEFAULT 0,
  detail TEXT
);
`;

const instances = new Map();
// Nothing on the site reads the stored body back; keep a short excerpt for spot-auditing a verdict
// without turning the working database into a 30 MB archive that CI would have to re-commit weekly.
const MAX_DESCRIPTION = 1500;

function mapCompanyRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    domain: row.domain,
    careersUrl: row.careers_url,
    blurb: row.blurb,
    extraLinks: parseJson(row.extra_links, []),
    category: row.category,
    categoryId: row.category_id,
    sourceLine: row.source_line,
    state: row.state,
    stateReason: row.state_reason,
    board: row.board_provider
      ? { provider: row.board_provider, slug: row.board_slug, url: row.board_url, detected: !row.board_readme }
      : null,
    rolesLive: row.roles_live,
    careersStatus: row.careers_status,
    careersFinalUrl: row.careers_final_url,
    careersFinalHost: row.careers_final_host,
    careersTitle: row.careers_title,
    careersCheckedAt: row.careers_checked_at,
    relocatedTo: row.relocated_to ?? null,
    evidence: parseJson(row.evidence, []),
    notes: row.notes,
    firstSeen: row.first_seen,
    lastSeen: row.last_seen,
  };
}

function mapPostingRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    companyId: row.company_id,
    provider: row.provider,
    providerJobId: row.provider_job_id,
    title: row.title,
    url: row.url,
    locations: parseJson(row.locations, []),
    countries: parseJson(row.countries, []),
    department: row.department,
    team: row.team,
    commitment: row.commitment,
    workplace: row.workplace,
    remoteRaw: row.remote_raw == null ? null : !!row.remote_raw,
    descriptionLength: row.description_length,
    level: row.level,
    levelBasis: row.level_basis,
    yearsMin: row.years_min,
    yearsMax: row.years_max,
    family: row.family,
    families: parseJson(row.families, []),
    skills: parseJson(row.skills, []),
    skillGroups: parseJson(row.skill_groups, []),
    geoScopes: parseJson(row.geo_scopes, []),
    geoPrimary: row.geo_primary,
    vnFit: row.vn_fit,
    vnReasons: parseJson(row.vn_reasons, []),
    timezonePolicy: parseJson(row.timezone_policy, null),
    salary: row.salary_min
      ? { min: row.salary_min, max: row.salary_max, currency: row.salary_currency, period: row.salary_period, raw: row.salary_raw, source: row.salary_source }
      : null,
    postedAt: row.posted_at,
    updatedAt: row.updated_at,
    active: !!row.active,
    firstSeen: row.first_seen,
    lastSeen: row.last_seen,
  };
}

export function parseJson(value, fallback) {
  if (value == null || value === '') return fallback;
  try {
    const parsed = JSON.parse(value);
    return parsed == null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

// node:sqlite refuses undefined and booleans, so optional columns arrive as NULL and flags as 0/1.
function nullish(value) {
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = item === undefined || item === null
      ? null
      : typeof item === 'boolean'
        ? Number(item)
        : item;
  }
  return out;
}

const columns = new WeakMap();

// Databases written by an earlier run keep their rows; add only the columns they lack.
function ensureColumn(db, table, column, definition) {
  let known = columns.get(db);
  if (!known) {
    known = new Map();
    columns.set(db, known);
  }
  if (!known.has(table)) {
    known.set(table, new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((info) => info.name)));
  }
  if (known.get(table).has(column)) return false;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  known.get(table).add(column);
  return true;
}

export function openCompanyDb(file = DB_FILE) {
  const resolved = path.resolve(file);
  if (instances.has(resolved)) return instances.get(resolved);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const db = new DatabaseSync(resolved);
  db.exec(SCHEMA);
  ensureColumn(db, 'companies', 'relocated_to', 'TEXT');

  const api = {
    raw: db,

    upsertCompanies(list) {
      const now = nowIso();
      const stmt = db.prepare(`
        INSERT INTO companies (
          id, name, domain, careers_url, blurb, extra_links, category, category_id, source_line,
          state, first_seen, last_seen
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'unchecked', ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          domain = excluded.domain,
          careers_url = excluded.careers_url,
          blurb = excluded.blurb,
          extra_links = excluded.extra_links,
          category = excluded.category,
          category_id = excluded.category_id,
          source_line = excluded.source_line,
          last_seen = excluded.last_seen
      `);
      for (const company of list) {
        stmt.run(
          company.id,
          company.name,
          company.domain,
          company.careersUrl,
          company.blurb || null,
          JSON.stringify(company.extraLinks || []),
          company.category || null,
          company.categoryId || null,
          company.sourceLine ?? null,
          now,
          now,
        );
      }
      return list.length;
    },

    setBoard(companyId, board) {
      db.prepare(`
        UPDATE companies SET board_provider = ?, board_slug = ?, board_url = ?, board_readme = ? WHERE id = ?
      `).run(
        board?.provider ?? null,
        board?.slug ?? null,
        board?.url ?? null,
        board?.fromReadme ? 1 : 0,
        companyId,
      );
    },

    setCareersCheck(companyId, info) {
      db.prepare(`
        UPDATE companies SET careers_status = ?, careers_final_url = ?, careers_final_host = ?,
          careers_title = ?, careers_checked_at = ?, relocated_to = ? WHERE id = ?
      `).run(
        info.status ?? null,
        info.finalUrl ?? null,
        info.finalHost ?? null,
        info.title ?? null,
        nowIso(),
        info.relocatedTo ?? null,
        companyId,
      );
    },

    setState(companyId, state, reason, extra = {}) {
      db.prepare(`
        UPDATE companies SET state = ?, state_reason = ?, roles_live = ?, evidence = ?, notes = COALESCE(?, notes)
        WHERE id = ?
      `).run(
        state,
        reason ?? null,
        extra.rolesLive ?? 0,
        JSON.stringify(extra.evidence || []),
        extra.notes ?? null,
        companyId,
      );
      // Confirming nobody is hiring makes yesterday's listings stale; the exporter also filters
      // by state, but the database should not keep rows that claim to be open.
      if (state === 'no_roles' || state === 'dead_or_renamed') {
        db.prepare('UPDATE postings SET active = 0 WHERE company_id = ?').run(companyId);
      }
    },

    getCompanies({ state } = {}) {
      const rows = state
        ? db.prepare('SELECT * FROM companies WHERE state = ? ORDER BY name').all(state)
        : db.prepare('SELECT * FROM companies ORDER BY name').all();
      return rows.map(mapCompanyRow);
    },

    getCompany(id) {
      return mapCompanyRow(db.prepare('SELECT * FROM companies WHERE id = ?').get(id));
    },

    replacePostings(companyId, postings) {
      const now = nowIso();
      const existing = new Map(
        db.prepare('SELECT url, first_seen FROM postings WHERE company_id = ?').all(companyId).map((row) => [row.url, row.first_seen]),
      );
      const seenUrls = new Set(postings.map((posting) => posting.url));
      const removed = [...existing.keys()].filter((url) => !seenUrls.has(url)).length;
      let added = 0;
      // Deactivate first: the upsert below re-marks every posting seen in this run.
      db.prepare('UPDATE postings SET active = 0 WHERE company_id = ?').run(companyId);

      const upsert = db.prepare(`
        INSERT INTO postings (
          id, company_id, provider, provider_job_id, title, url, locations, countries, department, team,
          commitment, workplace, remote_raw, description, description_length,
          level, level_basis, years_min, years_max, family, families, skills, skill_groups,
          geo_scopes, geo_primary, vn_fit, vn_reasons, timezone_policy,
          salary_min, salary_max, salary_currency, salary_period, salary_raw, salary_source,
          posted_at, updated_at, active, first_seen, last_seen
        ) VALUES (
          @id, @companyId, @provider, @providerJobId, @title, @url, @locations, @countries, @department, @team,
          @commitment, @workplace, @remoteRaw, @description, @descriptionLength,
          @level, @levelBasis, @yearsMin, @yearsMax, @family, @families, @skills, @skillGroups,
          @geoScopes, @geoPrimary, @vnFit, @vnReasons, @timezonePolicy,
          @salaryMin, @salaryMax, @salaryCurrency, @salaryPeriod, @salaryRaw, @salarySource,
          @postedAt, @updatedAt, 1, @firstSeen, @lastSeen
        )
        ON CONFLICT(url) DO UPDATE SET
          title = excluded.title,
          locations = excluded.locations,
          countries = excluded.countries,
          department = excluded.department,
          team = excluded.team,
          commitment = excluded.commitment,
          workplace = excluded.workplace,
          remote_raw = excluded.remote_raw,
          description = excluded.description,
          description_length = excluded.description_length,
          level = excluded.level,
          level_basis = excluded.level_basis,
          years_min = excluded.years_min,
          years_max = excluded.years_max,
          family = excluded.family,
          families = excluded.families,
          skills = excluded.skills,
          skill_groups = excluded.skill_groups,
          geo_scopes = excluded.geo_scopes,
          geo_primary = excluded.geo_primary,
          vn_fit = excluded.vn_fit,
          vn_reasons = excluded.vn_reasons,
          timezone_policy = excluded.timezone_policy,
          salary_min = excluded.salary_min,
          salary_max = excluded.salary_max,
          salary_currency = excluded.salary_currency,
          salary_period = excluded.salary_period,
          salary_raw = excluded.salary_raw,
          salary_source = excluded.salary_source,
          posted_at = excluded.posted_at,
          updated_at = excluded.updated_at,
          active = 1,
          last_seen = excluded.last_seen
      `);

      for (const posting of postings) {
        const firstSeen = existing.get(posting.url) || now;
        if (!existing.has(posting.url)) added += 1;
        upsert.run(nullish({
          id: posting.id,
          companyId,
          provider: posting.provider ?? null,
          providerJobId: posting.providerJobId == null ? null : String(posting.providerJobId),
          title: posting.title,
          url: posting.url,
          locations: JSON.stringify(posting.locations || []),
          countries: JSON.stringify(posting.countries || []),
          department: posting.department ?? null,
          team: posting.team ?? null,
          commitment: posting.commitment ?? null,
          workplace: posting.workplace ?? null,
          remoteRaw: posting.remoteRaw ?? null,
          description: (posting.description || '').slice(0, MAX_DESCRIPTION) || null,
          descriptionLength: posting.descriptionLength ?? (posting.description || '').length,
          level: posting.level ?? null,
          levelBasis: posting.levelBasis ?? null,
          yearsMin: posting.yearsMin ?? null,
          yearsMax: posting.yearsMax ?? null,
          family: posting.family ?? null,
          families: JSON.stringify(posting.families || []),
          skills: JSON.stringify(posting.skills || []),
          skillGroups: JSON.stringify(posting.skillGroups || []),
          geoScopes: JSON.stringify(posting.geoScopes || []),
          geoPrimary: posting.geoPrimary ?? null,
          vnFit: posting.vnFit ?? null,
          vnReasons: JSON.stringify(posting.vnReasons || []),
          timezonePolicy: posting.timezonePolicy ? JSON.stringify(posting.timezonePolicy) : null,
          salaryMin: posting.salary?.min ?? null,
          salaryMax: posting.salary?.max ?? null,
          salaryCurrency: posting.salary?.currency ?? null,
          salaryPeriod: posting.salary?.period ?? null,
          salaryRaw: posting.salary?.raw ?? null,
          salarySource: posting.salary?.source ?? null,
          postedAt: posting.postedAt ?? null,
          updatedAt: posting.updatedAt ?? null,
          firstSeen,
          lastSeen: now,
        }));
      }

      return { added, removed, total: postings.length };
    },

    getPostings({ companyId, activeOnly = true, limit } = {}) {
      const clauses = [];
      const params = [];
      if (companyId) {
        clauses.push('company_id = ?');
        params.push(companyId);
      }
      if (activeOnly) clauses.push('active = 1');
      const sql = `SELECT * FROM postings ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''} ORDER BY company_id, title`;
      const rows = limit ? db.prepare(`${sql} LIMIT ?`).all(...params, limit) : db.prepare(sql).all(...params);
      return rows.map(mapPostingRow);
    },

    postingsByCompany() {
      const map = new Map();
      for (const row of db.prepare('SELECT * FROM postings WHERE active = 1').all()) {
        const list = map.get(row.company_id) || [];
        list.push(mapPostingRow(row));
        map.set(row.company_id, list);
      }
      return map;
    },

    countActivePostings() {
      return db.prepare('SELECT COUNT(*) AS n FROM postings WHERE active = 1').get().n;
    },

    getCache(url) {
      return db.prepare('SELECT * FROM fetch_cache WHERE url = ?').get(url) || null;
    },

    setCache(url, info) {
      db.prepare(`
        INSERT INTO fetch_cache (url, kind, status, ok, roles, content_hash, error, checked_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(url) DO UPDATE SET
          kind = excluded.kind, status = excluded.status, ok = excluded.ok, roles = excluded.roles,
          content_hash = excluded.content_hash, error = excluded.error, checked_at = excluded.checked_at
      `).run(
        url,
        info.kind || 'page',
        info.status ?? null,
        info.ok ? 1 : 0,
        info.roles ?? 0,
        info.contentHash ?? null,
        info.error ? String(info.error).slice(0, 200) : null,
        nowIso(),
      );
    },

    cacheAgeDays(url) {
      const row = db.prepare('SELECT checked_at FROM fetch_cache WHERE url = ?').get(url);
      if (!row?.checked_at) return null;
      const at = new Date(row.checked_at).getTime();
      if (Number.isNaN(at)) return null;
      return (Date.now() - at) / 86400000;
    },

    startRun(mode, detail = {}) {
      const id = `run_${Date.now()}`;
      db.prepare('INSERT INTO runs (id, started_at, mode, detail) VALUES (?, ?, ?, ?)').run(
        id,
        nowIso(),
        mode,
        JSON.stringify(detail),
      );
      return id;
    },

    finishRun(id, summary) {
      db.prepare(`
        UPDATE runs SET finished_at = ?, companies_seen = ?, careers_checked = ?, boards_resolved = ?,
          postings_total = ?, postings_new = ?, postings_gone = ?, errors = ?, skipped = ?
        WHERE id = ?
      `).run(
        nowIso(),
        summary.companiesSeen ?? 0,
        summary.careersChecked ?? 0,
        summary.boardsResolved ?? 0,
        summary.postingsTotal ?? 0,
        summary.postingsNew ?? 0,
        summary.postingsGone ?? 0,
        summary.errors ?? 0,
        summary.skipped ?? 0,
        id,
      );
      return summary;
    },

    getLastRun() {
      return db.prepare('SELECT * FROM runs ORDER BY started_at DESC LIMIT 1').get() || null;
    },

    stats() {
      const companies = db.prepare('SELECT state, COUNT(*) AS n FROM companies GROUP BY state').all();
      return {
        companies: Object.fromEntries(companies.map((row) => [row.state, row.n])),
        postings: db.prepare('SELECT COUNT(*) AS n FROM postings').get().n,
        activePostings: api.countActivePostings(),
        companiesWithBoard: db.prepare('SELECT COUNT(*) AS n FROM companies WHERE board_provider IS NOT NULL').get().n,
      };
    },

    close() {
      db.close();
      instances.delete(resolved);
    },
  };

  instances.set(resolved, api);
  return api;
}
