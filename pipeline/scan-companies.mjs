#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, ROOT, cleanText, hostOf, pLimit, sha1, slugify, truncate } from './lib/util.mjs';
import { config, envNumber } from './lib/env.mjs';
import { fetchPage } from './lib/http.mjs';
import { robotsFor } from './lib/robots.mjs';
import { extractCompanies, parseReadme } from './lib/awesome.mjs';
import { detectBoards, fetchBoardJson, providerById, slugCandidates } from './lib/ats.mjs';
import {
  detectExperience,
  detectFamily,
  detectGeo,
  detectSeniority,
  detectSkills,
  detectTimezonePolicy,
  pickSalary,
} from './lib/roles.mjs';
import { openCompanyDb } from './lib/company-db.mjs';

const args = parseArgs(process.argv.slice(2));
const cfg = config();
const SOURCE_REPO = 'lukasz-madon/awesome-remote-job';
const SOURCE_BRANCHES = ['master', 'main'];
const SOURCE_CACHE = path.join(ROOT, 'data/cache/awesome-remote-job.md');
const DRY = args.dry === true;
const API_DELAY_MS = envNumber('ATS_DELAY_MS', 250);
const REFRESH_DAYS = Number(args['refresh-days'] || cfg.refetchAfterDays);
const CONCURRENCY = Number(args.concurrency || 5);
const CHECK_SLUGS = args['no-slugs'] !== true;

const PROBE_ORDER = ['greenhouse', 'lever', 'ashby'];
const MULTI_SUFFIX = /\.(co|com|net|org|gov|edu)\.[a-z]{2}$/i;

const hostPace = new Map();
const robotsMemo = new Map();

const FETCH_REASON_VI = {
  'http-404': 'trang không còn (404)',
  'http-410': 'trang đã gỡ (410)',
  'http-403': 'máy chủ từ chối (403)',
  'http-429': 'bị giới hạn tốc độ (429)',
  'network-error': 'không kết nối được (DNS hoặc mạng)',
  timeout: 'quá thời gian chờ',
  'non-html': 'không trả về trang HTML',
  'too-large': 'trang quá lớn',
  'robots-disallowed': 'robots.txt không cho phép',
};

function registrable(host) {
  const parts = String(host || '').toLowerCase().split('.');
  if (parts.length <= 2) return parts.join('.');
  const joined = parts.slice(-2).join('.');
  return MULTI_SUFFIX.test(`x.${joined}`) ? parts.slice(-3).join('.') : joined;
}

async function pace(url) {
  const origin = new URL(url).origin;
  const wait = (hostPace.get(origin) || 0) - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  hostPace.set(origin, Date.now() + API_DELAY_MS);
}

// RFC 9309 mục 2.3.1.2: robots.txt trả 4xx nghĩa là "không hạn chế". Helper dùng chung vẫn
// giữ luật nghiêm ngặt cho cổng đăng nhập của trang đại học, nên ngoại lệ chỉ áp dụng cho
// API danh sách việc làm công khai — endpoint trả 200 mà không cần thông tin xác thực.
const PUBLIC_ATS_HOSTS = new Set(['api.ashbyhq.com', 'boards-api.greenhouse.io', 'api.lever.co', 'apply.workable.com']);
// Redirects into an ATS host are normal routing, not evidence that the company changed identity.
const ATS_SUFFIXES = [
  '.greenhouse.io', '.lever.co', '.ashbyhq.com', '.workable.com', '.breezy.hr', '.smartrecruiters.com',
  '.recruitee.com', '.personio.com', '.personio.de', '.jobs.anywhere.oa.dev', '.teamtailor.com', '.myworkdayjobs.com',
  'jobs.ashbyhq.com', 'jobs.lever.co', 'apply.workable.com', 'boards.greenhouse.io', 'job-boards.greenhouse.io',
];

function isAtsHost(host) {
  const value = String(host || '').toLowerCase();
  return ATS_SUFFIXES.some((suffix) => value === suffix || value.endsWith(suffix));
}
const atsExceptions = new Set();

async function robotsAllowed(url) {
  if (args['no-robots'] === true) return { allowed: true };
  const parsed = new URL(url);
  const origin = parsed.origin;
  if (!robotsMemo.has(origin)) {
    const entry = robotsFor(url, { userAgent: cfg.userAgent, delayMs: 0, timeoutMs: cfg.timeoutMs })
      .catch(() => ({ allowed: true, status: 0 }));
    robotsMemo.set(origin, entry);
  }
  const gate = await robotsMemo.get(origin);
  if (gate.allowed) return gate;
  if ((gate.status === 401 || gate.status === 403) && PUBLIC_ATS_HOSTS.has(parsed.hostname)) {
    atsExceptions.add(parsed.hostname);
    return { allowed: true, exception: 'public-ats-api' };
  }
  return gate;
}

async function readSource() {
  if (args.source) return { markdown: fs.readFileSync(path.resolve(String(args.source)), 'utf8'), from: 'local-file' };
  const fresh = fs.existsSync(SOURCE_CACHE)
    && Date.now() - fs.statSync(SOURCE_CACHE).mtimeMs < 7 * 86400000;
  if (fresh && args['refresh-source'] !== true) {
    return { markdown: fs.readFileSync(SOURCE_CACHE, 'utf8'), from: 'cache' };
  }
  let lastStatus = null;
  let markdown = null;
  for (const branch of SOURCE_BRANCHES) {
    const response = await fetch(`https://raw.githubusercontent.com/${SOURCE_REPO}/${branch}/README.md`, {
      headers: { 'user-agent': cfg.userAgent, accept: 'text/plain,*/*' },
    });
    lastStatus = response.status;
    if (response.ok) {
      markdown = await response.text();
      break;
    }
  }
  if (!markdown) throw new Error(`không tải được README: HTTP ${lastStatus}`);
  fs.mkdirSync(path.dirname(SOURCE_CACHE), { recursive: true });
  fs.writeFileSync(SOURCE_CACHE, markdown);
  return { markdown, from: 'github' };
}

function sentencesMatching(text, re, limit = 40) {
  return String(text || '')
    .split(/(?<=[.;:])\s+/)
    .filter((sentence) => re.test(sentence))
    .slice(0, limit)
    .join(' ');
}

function attemptDigest(attempts = []) {
  if (!attempts.length) return 'không thấy bảng nào để thử';
  return attempts
    .map((item) => `${item.key}${item.cached ? '·cache' : ''}${item.ok ? `·${item.roles} tin` : item.reason ? `·${item.reason}` : item.empty ? '·trống' : '·lỗi'}`)
    .join(', ')
    .slice(0, 300);
}

// Each ATS spells the same contract differently ("FullTime", "Full-time", "Regular - Full Time").
const COMMITMENT_VI = [
  [/^(?:regular[\s-]*)?full[\s-]*time$|^permanent/, 'Toàn thời gian'],
  [/part[\s-]*time/, 'Bán thời gian'],
  [/^(?:fixed[\s-]*term[\s-]*)?contract$|temporary/, 'Hợp đồng'],
  [/intern/, 'Thực tập'],
  [/freelance|gig/, 'Freelance'],
];

function localizeCommitment(value) {
  const raw = cleanText(value || '');
  if (!raw) return null;
  const hit = COMMITMENT_VI.find(([re]) => re.test(raw.toLowerCase().replace(/\s*employment\s*contract$/i, '')));
  return hit ? hit[1] : raw;
}

function buildRemoteRole(posting, company, cfg, runId) {
  const description = posting.description || '';
  const level = detectSeniority(posting.title);
  const experience = detectExperience(sentencesMatching(`${posting.title} ${description}`, /\b(experience|years?|yrs?)\b/i));
  const skills = detectSkills(posting.title, description);
  const geo = detectGeo(posting, `${company.blurb || ''} ${company.careersTitle || ''}`);
  const salary = pickSalary(posting);
  const resolvedLevel = level === 'unknown' && experience ? experience.hint : level;

  return {
    id: sha1(`${company.id}|${posting.url}`, 32),
    provider: posting.provider,
    providerJobId: posting.providerJobId,
    title: truncate(posting.title, 180),
    url: posting.url,
    locations: posting.locations || [],
    countries: posting.countries || [],
    department: posting.department,
    team: posting.team,
    commitment: localizeCommitment(posting.commitment),
    workplace: posting.workplace,
    remoteRaw: posting.remoteRaw,
    description,
    descriptionLength: posting.descriptionLength ?? description.length,
    level: resolvedLevel,
    levelBasis: level !== 'unknown' ? 'title' : experience ? 'years' : 'unknown',
    yearsMin: experience?.min ?? null,
    yearsMax: experience?.max ?? null,
    family: detectFamily(posting.title, posting.department),
    families: [],
    skills: skills.map((skill) => skill.id),
    skillGroups: [...new Set(skills.map((skill) => skill.group))],
    geoScopes: geo.scopes,
    geoPrimary: geo.primary,
    vnFit: geo.vnFit,
    vnReasons: geo.reasons.slice(0, 3),
    timezonePolicy: detectTimezonePolicy(`${posting.title} ${description}`).slice(0, 3),
    salary,
    postedAt: posting.postedAt,
    updatedAt: posting.updatedAt,
    runId,
  };
}

async function probeBoard(providerId, slug) {
  const provider = providerById(providerId);
  if (!provider) return { ok: false, skipped: true, reason: 'unknown-provider' };
  const url = provider.api(slug);
  const gate = await robotsAllowed(url);
  if (!gate.allowed) return { ok: false, skipped: true, reason: 'robots-disallowed', provider: providerId, slug };
  await pace(url);
  const first = await fetchBoardJson(provider, slug, globalThis.fetch, cfg.userAgent);
  // Large boards (1–2 MB of JSON) time out under concurrency; one retry avoids a false "not hiring".
  const result = first.ok || !first.error ? first : await (async () => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    await pace(url);
    return fetchBoardJson(provider, slug, globalThis.fetch, cfg.userAgent);
  })();
  return { ...result, provider: providerId, slug };
}

async function resolveBoard(company, html, db) {
  const tried = new Set();
  const attempts = [];
  let emptyFallback = null;

  const pushCandidate = async (providerId, slug, origin) => {
    const key = `${providerId}:${slug}`;
    if (!providerId || !slug || tried.has(key)) return null;
    tried.add(key);
    const apiUrl = providerById(providerId)?.api(slug) || key;
    const cached = db.getCache(apiUrl);
    const age = db.cacheAgeDays(apiUrl);
    if (cached && args.refresh !== true && age != null && age < REFRESH_DAYS) {
      attempts.push({ key, origin, cached: true, ok: !!cached.ok, roles: cached.roles });
      if (cached.ok && cached.roles > 0) return { providerId, slug, fromCache: true };
      // An empty board is weak on its own: remember it and keep probing for one with roles.
      if (cached.ok) emptyFallback = emptyFallback || { providerId, slug, emptyNoRoles: true, fromCache: true };
      return null;
    }
    const result = await probeBoard(providerId, slug);
    const failure = result.reason || (result.badShape ? 'bad-shape' : result.error) || null;
    attempts.push({ key, origin, ok: !!result.ok, roles: result.roles?.length || 0, empty: !!result.empty, reason: failure });
    db.setCache(apiUrl, {
      kind: 'board',
      status: result.status ?? 0,
      ok: !!result.ok || !!result.empty,
      roles: result.roles?.length || 0,
      error: failure || (result.empty ? 'empty-board' : null),
    });
    if (result.ok) return { providerId, slug, result };
    if (result.empty) emptyFallback = emptyFallback || { providerId, slug, emptyNoRoles: true };
    return null;
  };

  const detected = html ? detectBoards(html, company.careersUrl) : [];
  for (const board of detected.slice(0, 4)) {
    if (PROBE_ORDER.includes(board.provider) && board.readable) {
      const hit = await pushCandidate(board.provider, board.slug, 'careers-html');
      if (hit) return { ...hit, detected: true, attempts };
    }
  }

  if (CHECK_SLUGS) {
    for (const slug of slugCandidates(company).slice(0, 4)) {
      for (const providerId of PROBE_ORDER) {
        const hit = await pushCandidate(providerId, slug, 'slug-guess');
        if (hit) return { ...hit, detected: false, attempts };
      }
    }
  }

  // A board we could read but that is empty outranks a board we can only link out to.
  if (emptyFallback) return { ...emptyFallback, attempts };
  const linkOut = detected.find((board) => !PROBE_ORDER.includes(board.provider) && board.readable);
  if (linkOut) return { providerId: linkOut.provider, slug: linkOut.slug, linkOutOnly: true, detected: true, attempts };
  return { attempts };
}

async function scanCompany(company, db, runId) {
  const gate = await robotsAllowed(company.careersUrl);
  let careers = null;
  if (gate.allowed) {
    await pace(company.careersUrl);
    careers = await fetchPage(company.careersUrl, { userAgent: cfg.userAgent, timeoutMs: cfg.timeoutMs });
  } else {
    careers = { ok: false, reason: 'robots-disallowed' };
  }

  const finalHost = careers?.finalUrl ? hostOf(careers.finalUrl) : '';
  const info = {
    status: careers?.status ?? 0,
    finalUrl: careers?.finalUrl || null,
    finalHost: finalHost || null,
    title: careers?.ok ? truncate(cleanText(careers.html.match(/<title[^>]*>([^<]*)/i)?.[1] || ''), 120) || null : null,
  };
  db.setCareersCheck(company.id, info);

  const relocated = Boolean(finalHost) && !isAtsHost(finalHost) && registrable(finalHost) !== registrable(company.domain);
  const dead = !careers.ok && ['http-404', 'http-410', 'network-error', 'timeout', 'non-html'].includes(careers.reason);
  db.setCareersCheck(company.id, { ...info, relocatedTo: relocated ? finalHost : null });

  if (DRY) {
    return { id: company.id, dry: true, status: info.status, relocated, dead };
  }

  const resolution = await resolveBoard(company, careers?.ok ? careers.html : null, db);

  if (!resolution?.providerId) {
    const state = dead ? 'dead_or_renamed' : 'unverifiable';
    let reason;
    if (dead) reason = `không mở được trang tuyển dụng: ${FETCH_REASON_VI[careers.reason] || careers.reason}`;
    else if (careers?.reason === 'robots-disallowed') reason = 'robots.txt không cho phép quét';
    else if (!careers?.ok) reason = `trang tuyển dụng lỗi: ${FETCH_REASON_VI[careers?.reason] || careers?.reason || `HTTP ${info.status}`}`;
    else if (relocated) reason = `trang gốc nay trỏ tới ${finalHost}, không đọc được bảng việc làm`;
    else reason = `không đọc được bảng việc làm (${attemptDigest(resolution?.attempts)})`;
    db.setState(company.id, state, reason, {
      rolesLive: 0,
      evidence: [{ kind: 'careers', url: careers?.finalUrl || company.careersUrl, quote: `HTTP ${info.status || 0}`, at: new Date().toISOString() }],
      notes: `đã thử: ${attemptDigest(resolution?.attempts)}`,
    });
    return { id: company.id, state, reason, relocated, postings: 0 };
  }

  db.setBoard(company.id, {
    provider: resolution.providerId,
    slug: resolution.slug,
    url: providerById(resolution.providerId)?.board(resolution.slug),
    fromReadme: resolution.detected,
  });

  if (resolution.linkOutOnly) {
    db.setState(company.id, 'unverifiable', `dùng ${resolution.providerId} (chỉ có liên kết, API không đọc được)`, {
      rolesLive: 0,
      evidence: [{ kind: 'board', url: providerById(resolution.providerId)?.board(resolution.slug) || company.careersUrl, quote: 'link-out only' }],
    });
    return { id: company.id, state: 'unverifiable', reason: `link-out:${resolution.providerId}`, postings: 0 };
  }

  let liveRoles = resolution.result?.roles || [];
  const boardUrl = providerById(resolution.providerId)?.board(resolution.slug) || company.careersUrl;
  // The cache stores a verdict, not the payload, so an empty `roles` here proves nothing —
  // re-read the board before telling anyone that nobody is hiring.
  if (!liveRoles.length && resolution.fromCache) {
    const fresh = await probeBoard(resolution.providerId, resolution.slug);
    // A board that reads 200 with an empty list is a real "nobody is hiring"; only a fetch failure is inconclusive.
    if (!fresh.ok && !fresh.empty) {
      db.setState(company.id, 'unverifiable', `lần kiểm trước có bảng ${resolution.providerId}/${resolution.slug}, hôm nay không đọc lại được`, {
        rolesLive: 0,
        evidence: [{ kind: 'board', url: boardUrl, quote: truncate(String(fresh.error || fresh.status || 'lỗi'), 120) }],
      });
      return { id: company.id, state: 'unverifiable', reason: 'cached-board-unconfirmed', postings: 0 };
    }
    liveRoles = fresh.roles || [];
  }

  if (!liveRoles.length) {
    db.setState(company.id, 'no_roles', `bảng ${resolution.providerId}/${resolution.slug}${resolution.detected ? ' nối từ trang tuyển dụng' : ''} đang trống`, {
      rolesLive: 0,
      evidence: [{ kind: 'board', url: boardUrl, quote: 'HTTP 200, 0 tin' }],
    });
    return { id: company.id, state: 'no_roles', reason: resolution.emptyNoRoles ? 'empty-linked-board' : 'empty-board', postings: 0 };
  }

  const postings = liveRoles.map((role) => buildRemoteRole(role, { ...company, careersTitle: info.title }, cfg, runId));
  const result = db.replacePostings(company.id, postings);
  const hiring = postings.filter((posting) => posting.vnFit === 'yes' || posting.vnFit === 'likely').length;
  db.setState(company.id, 'hiring', `${postings.length} tin đang mở trên ${resolution.providerId}`, {
    rolesLive: postings.length,
    evidence: postings.slice(0, 3).map((posting) => ({
      kind: 'posting',
      url: posting.url,
      quote: truncate(`${posting.title}${posting.locations.length ? ` — ${posting.locations.join(', ')}` : ''}`, 200),
    })),
    notes: hiring ? `${hiring} tin mở cho ứng viên VN/APAC/toàn cầu` : null,
  });

  return {
    id: company.id,
    state: 'hiring',
    board: `${resolution.providerId}/${resolution.slug}`,
    origin: resolution.detected ? 'careers-html' : 'slug-guess',
    postings: postings.length,
    added: result.added,
    removed: result.removed,
    hiring,
  };
}

async function main() {
  const db = openCompanyDb(args.db ? path.resolve(String(args.db)) : undefined);
  const source = await readSource();
  const companies = extractCompanies(parseReadme(source.markdown));
  const only = args.company ? new Set(String(args.company).split(',').map((value) => slugify(value))) : null;
  const pool = only ? companies.filter((company) => only.has(company.id)) : companies;
  const limited = Number(args.limit) > 0 ? pool.slice(0, Number(args.limit)) : pool;

  db.upsertCompanies(companies);
  const runId = db.startRun(DRY ? 'dry' : 'scan', { source: source.from, requested: limited.length });

  console.log(`Nguồn ${source.from}: ${companies.length} công ty · quét ${limited.length}${DRY ? ' (dry-run)' : ''}`);
  if (!cfg.contactEmail) {
    console.warn('⚠ CONTACT_EMAIL trống — User-Agent không có địa chỉ liên hệ, một số site sẽ chặn. Đặt trong .env hoặc Actions vars.');
  }

  const results = [];
  let done = 0;
  const run = pLimit(Math.max(1, CONCURRENCY));

  await Promise.all(limited.map((company) => run(async () => {
    try {
      results.push(await scanCompany(company, db, runId));
    } catch (error) {
      results.push({ id: company.id, state: 'error', reason: String(error?.message || error).slice(0, 120) });
      console.warn(`  lỗi ${company.name}: ${String(error?.message || error).slice(0, 120)}`);
    } finally {
      done += 1;
      if (done % 10 === 0 || done === limited.length) {
        const counts = tally(results);
        process.stdout.write(`  ${done}/${limited.length} · hiring ${counts.hiring || 0} · trống ${counts.no_roles || 0} · không xác minh ${counts.unverifiable || 0} · chết ${counts.dead_or_renamed || 0} · lỗi ${counts.error || 0}\n`);
      }
    }
  })));

  const counts = tally(results);
  const moved = results.filter((record) => record.moved).map((record) => record.id);
  db.finishRun(runId, {
    companiesSeen: limited.length,
    careersChecked: results.filter((record) => record.status !== undefined || record.state).length,
    boardsResolved: (counts.hiring || 0) + (counts.no_roles || 0),
    postingsTotal: db.countActivePostings(),
    postingsNew: results.reduce((total, record) => total + (record.added || 0), 0),
    postingsGone: results.reduce((total, record) => total + (record.removed || 0), 0),
    errors: (counts.error || 0) + results.filter((record) => record.state === 'unverifiable').length,
    skipped: 0,
  });

  console.log('\n== Tổng kết ==');
  for (const [state, count] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${state.padEnd(16)} ${count}`);
  }
  console.log(`  tin đang mở      ${db.countActivePostings()}`);
  if (moved.length) console.log(`  đổi tên/mua lại: ${moved.join(', ')}`);
  if (atsExceptions.size) console.log(`  ngoại lệ robots.txt (401/403 trên API công khai): ${[...atsExceptions].join(', ')}`);
  db.close();
}

function tally(records) {
  const out = {};
  for (const record of records) out[record.state || 'ok'] = (out[record.state || 'ok'] || 0) + 1;
  return out;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
