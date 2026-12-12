import { cleanText, hostOf, normalizeUrl, slugify } from './util.mjs';
import { decodeEntities } from './awesome.mjs';

const TIMEOUT_MS = 12000;
const MAX_ROLES_PER_BOARD = 400;
const DESC_KEEP = 6000;

export function htmlToText(value) {
  const decoded = decodeEntities(String(value ?? ''));
  return cleanText(
    decoded
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr|section|ul|ol)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      // Inline tags used to leave a gap before punctuation: "software ."
      .replace(/[ \t]+([.,;:!?)"'\]])/g, '$1')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{2,}/g, '\n')
      .trim(),
  );
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function isoDate(value) {
  if (!value) return null;
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function pushLocation(list, value) {
  const text = cleanText(typeof value === 'string' ? value : value?.name || value?.location || '');
  // Ashby boards leave unfilled geo slots as literal placeholders; showing them reads as broken data.
  if (/^(?:needs\s*mapping|tbd|n\/?a|unknown|other[\s-]*locations?)$/i.test(text)) return;
  if (text && text.length <= 120 && !list.some((item) => item.toLowerCase() === text.toLowerCase())) list.push(text);
}

function finalize(posting) {
  // Career boards hand back http links (block.xyz) that answer on 443; students should not click an insecure scheme.
  if (/^http:\/\//i.test(posting.url || '')) posting.url = posting.url.replace(/^http:/i, 'https:');
  posting.locations = [...new Set(posting.locations.filter(Boolean))];
  posting.countries = [...new Set(posting.countries.filter(Boolean))];
  posting.description = posting.description ? posting.description.slice(0, DESC_KEEP) : '';
  posting.descriptionLength = posting.description.length;
  posting.title = cleanText(posting.title);
  if (!posting.title || !posting.url) return null;
  return posting;
}

/** Boards whose listings we can read as JSON. */
export const PROVIDERS = [
  {
    id: 'greenhouse',
    label: 'Greenhouse',
    api: (slug) => `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`,
    board: (slug) => `https://boards.greenhouse.io/${slug}`,
    accepts: (url) => hostOf(url).includes('greenhouse'),
    parse(payload, slug) {
      const jobs = Array.isArray(payload?.jobs) ? payload.jobs : null;
      if (!jobs) return null;
      return jobs.slice(0, MAX_ROLES_PER_BOARD).map((job) => {
        const locations = [];
        pushLocation(locations, job.location?.name);
        for (const office of job.offices || []) pushLocation(locations, office?.name);
        return finalize({
          provider: 'greenhouse',
          providerJobId: String(job.internal_job_id ?? job.id ?? job.requisition_id ?? job.title),
          title: job.title,
          url: normalizeUrl(job.absolute_url) || providerBoard('greenhouse', slug),
          locations,
          countries: [],
          department: cleanText((job.departments || []).map((d) => d?.name).filter(Boolean).join(' / ')),
          team: '',
          commitment: cleanText(job.type?.name || ''),
          workplace: null,
          remoteRaw: null,
          description: htmlToText(job.content),
          salary: null,
          postedAt: isoDate(job.first_published),
          updatedAt: isoDate(job.updated_at),
        });
      });
    },
  },
  {
    id: 'lever',
    label: 'Lever',
    api: (slug) => `https://api.lever.co/v0/postings/${slug}?mode=json`,
    board: (slug) => `https://jobs.lever.co/${slug}`,
    accepts: (url) => hostOf(url).includes('lever.co'),
    parse(payload, slug) {
      if (!Array.isArray(payload)) return null;
      return payload.slice(0, MAX_ROLES_PER_BOARD).map((job) => {
        const cats = job.categories || {};
        const locations = [];
        pushLocation(locations, cats.location);
        for (const item of cats.allLocations || []) pushLocation(locations, item);
        const range = job.salaryRange || {};
        const salaryText = cleanText(job.salaryDescriptionPlain || '');
        return finalize({
          provider: 'lever',
          providerJobId: String(job.id || job.text),
          title: job.text,
          url: normalizeUrl(job.hostedUrl || job.applyUrl) || providerBoard('lever', slug),
          locations,
          countries: [cleanText(job.country)],
          department: cleanText(cats.department || cats.team || ''),
          team: cleanText(cats.team || ''),
          commitment: cleanText(cats.commitment || cats.category || ''),
          workplace: cleanText(job.workplaceType || '').toLowerCase() || null,
          remoteRaw: job.workplaceType ? String(job.workplaceType).toLowerCase() === 'remote' : null,
          description: htmlToText([job.descriptionPlain, job.additionalPlain].filter(Boolean).join('\n')),
          salary:
            num(range.min) || num(range.max)
              ? { min: num(range.min), max: num(range.max), currency: cleanText(range.currency || '').toUpperCase() || null, period: cleanText(range.period || '') || null, raw: salaryText }
              : salaryText
                ? { min: null, max: null, currency: null, period: null, raw: salaryText }
                : null,
          postedAt: isoDate(job.createdAt),
          updatedAt: null,
        });
      });
    },
  },
  {
    id: 'ashby',
    label: 'Ashby',
    api: (slug) => `https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`,
    board: (slug) => `https://jobs.ashbyhq.com/${slug}`,
    accepts: (url) => hostOf(url).includes('ashbyhq'),
    parse(payload, slug) {
      const jobs = Array.isArray(payload?.jobs) ? payload.jobs : null;
      if (!jobs) return null;
      return jobs.slice(0, MAX_ROLES_PER_BOARD).map((job) => {
        const locations = [];
        pushLocation(locations, job.location);
        for (const secondary of job.secondaryLocations || []) pushLocation(locations, secondary?.location);
        const tierText = cleanText(job.compensation?.compensationTierSummary || '');
        return finalize({
          provider: 'ashby',
          providerJobId: String(job.id || job.title),
          title: job.title,
          url: normalizeUrl(job.jobUrl || job.applyUrl) || providerBoard('ashby', slug),
          locations,
          countries: [],
          department: cleanText(job.department || ''),
          team: cleanText(job.team || ''),
          commitment: cleanText(job.employmentType || ''),
          workplace: cleanText(job.workplaceType || '').toLowerCase() || null,
          remoteRaw: typeof job.isRemote === 'boolean' ? job.isRemote : null,
          description: htmlToText(job.descriptionPlain || job.descriptionHtml),
          salary: tierText ? { min: null, max: null, currency: null, period: null, raw: tierText } : null,
          postedAt: isoDate(job.publishedAt),
          updatedAt: isoDate(job.updatedAt),
        });
      });
    },
  },
  {
    id: 'workable',
    label: 'Workable',
    api: (slug) => `https://apply.workable.com/api/v1/widget/accounts/${slug}`,
    board: (slug) => `https://apply.workable.com/${slug}/`,
    accepts: (url) => hostOf(url).includes('workable'),
    parse(payload, slug) {
      const jobs = Array.isArray(payload?.jobs) ? payload.jobs : null;
      if (!jobs) return null;
      return jobs.slice(0, MAX_ROLES_PER_BOARD).map((job) => {
        const locations = [];
        pushLocation(locations, [job.location?.city, job.location?.country].filter(Boolean).join(', '));
        if (job.remote) pushLocation(locations, 'Remote');
        return finalize({
          provider: 'workable',
          providerJobId: String(job.id || job.shortcode || job.title),
          title: job.title,
          url: normalizeUrl(`https://apply.workable.com/${slug}/j/${job.shortcode || job.id}/`),
          locations,
          countries: [cleanText(job.location?.country)],
          department: cleanText(job.team || ''),
          team: cleanText(job.team || ''),
          commitment: cleanText(job.employmentType || ''),
          workplace: job.remote ? 'remote' : null,
          remoteRaw: typeof job.remote === 'boolean' ? job.remote : null,
          description: '',
          salary: null,
          postedAt: isoDate(job.publishedDate),
          updatedAt: null,
        });
      });
    },
  },
  {
    id: 'breezy',
    label: 'Breezy',
    api: (slug) => `https://${slug}.breezy.hr/json`,
    board: (slug) => `https://${slug}.breezy.hr`,
    accepts: (url) => hostOf(url).includes('breezy.hr'),
    parse(payload, slug) {
      const rows = Array.isArray(payload) ? payload : Array.isArray(payload?.positions) ? payload.positions : null;
      if (!rows) return null;
      return rows.slice(0, MAX_ROLES_PER_BOARD).map((job) => {
        const locations = [];
        pushLocation(locations, job.location);
        if (job.location_type === 'remote') pushLocation(locations, 'Remote');
        return finalize({
          provider: 'breezy',
          providerJobId: String(job.id || job.name || job.title),
          title: job.name || job.title,
          url: normalizeUrl(job.url || `https://${slug}.breezy.hr/${job.id}`),
          locations,
          countries: [],
          department: cleanText(job.department || ''),
          team: cleanText(job.team || ''),
          commitment: cleanText(job.type || ''),
          workplace: job.location_type === 'remote' ? 'remote' : cleanText(job.location_type || '').toLowerCase() || null,
          remoteRaw: job.location_type ? job.location_type === 'remote' : null,
          description: htmlToText(job.description_html || job.description || ''),
          salary: null,
          postedAt: isoDate(job.published_at),
          updatedAt: null,
        });
      });
    },
  },
];

/** ATS hosts we can link to but not read as structured data. */
export const BOARD_DETECTORS = [
  { id: 'recruitee', label: 'Recruitee', re: /https?:\/\/([a-z0-9_-]+)\.recruitee\.com[^\s"'<>]*/gi },
  { id: 'smartrecruiters', label: 'SmartRecruiters', re: /https?:\/\/jobs\.smartrecruiters\.com\/[a-z0-9_-]+[^\s"'<>]*/gi },
  { id: 'teamtailor', label: 'Teamtailor', re: /https?:\/\/([a-z0-9_-]+)\.teamtailor\.com[^\s"'<>]*/gi },
  { id: 'personio', label: 'Personio', re: /https?:\/\/([a-z0-9_-]+)\.jobs\.personio\.(?:com|de)[^\s"'<>]*/gi },
  { id: 'gupy', label: 'Gupy', re: /https?:\/\/(?:boards\.)?[a-z0-9_-]+\.gupy\.(?:io|com)[^\s"'<>]*/gi },
  { id: 'bamboohr', label: 'BambooHR', re: /https?:\/\/([a-z0-9_-]+)\.bamboohr\.com\/(?:careers|jobs)[^\s"'<>]*/gi },
  { id: 'workday', label: 'Workday', re: /https?:\/\/[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com\/[a-zA-Z0-9_-]+/gi },
  { id: 'notion', label: 'Notion', re: /https?:\/\/jobs\.notion\.co\/[a-z0-9_-]+[^\s"'<>]*/gi },
  { id: 'menlo', label: 'Menlo', re: /https?:\/\/app\.menlo\.co\/[a-z0-9_-]+[^\s"'<>]*/gi },
  { id: 'eightfold', label: 'Eightfold', re: /https?:\/\/job-boards\.eightfold\.ai\/[^\s"'<>]+/gi },
  { id: 'jbcdn', label: 'Razoroo', re: /https?:\/\/jobs\.rbcdn\.com\/[^\s"'<>]+/gi },
];

export function providerBoard(providerId, slug) {
  const provider = PROVIDERS.find((item) => item.id === providerId);
  return provider ? provider.board(slug) : '';
}

export function providerById(id) {
  return PROVIDERS.find((provider) => provider.id === id) || null;
}

const NOISE_SUFFIXES = /^(the|inc|llc|ltd|co|corp|corporation|company|group|labs|io|technologies|technology|systems|media|apps|hq|gmbh|sa|sasa|sas|plc|bv|ab|oy)$/;
const STOP_SLUGS = new Set(['job', 'jobs', 'job-board', 'job_board', 'board', 'embed', 'postings', 'posting', 'api', 'www', 'boards', 'v1', 'v0', 'careers', 'career', 'apply', 'remote', 'json', 'js', 'for', 'company', 'companies', 'current', 'openings', 'position', 'positions', 'ourteam', 'view', 'search', 'all', 'list', 'openings-2']);

function addSlug(target, value) {
  const slug = slugify(String(value || '')).replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (slug.length < 2 || slug.length > 40 || STOP_SLUGS.has(slug) || target.includes(slug)) return;
  target.push(slug);
}

/** ATS board tokens ordered by how likely they match the real slug. */
export function slugCandidates(company) {
  const out = [];
  let url = null;
  try {
    url = new URL(company.careersUrl);
  } catch {
    url = null;
  }
  const host = (url?.hostname || company.domain || '').replace(/^www\./, '');
  const pathParts = url ? url.pathname.split('/').filter(Boolean) : [];

  for (const provider of PROVIDERS) {
    if (!provider.accepts(company.careersUrl)) continue;
    for (const part of pathParts) addSlug(out, part);
    addSlug(out, host.split('.')[0]);
  }

  const hostLabel = host.split('.')[0];
  addSlug(out, hostLabel);
  addSlug(out, hostLabel.replace(/(jobs|careers|apply|recruit|talent|work)$/i, ''));
  addSlug(out, slugify(company.name));
  addSlug(out, slugify(company.name).split('-').filter((part) => !NOISE_SUFFIXES.test(part)).join('-'));
  for (const part of pathParts) addSlug(out, part);

  return out.slice(0, 6);
}

/** ATS references a careers page exposes, whether or not we can read them. */
export function detectBoards(html, careerUrl) {
  const text = String(html || '');
  const found = new Map();

  for (const provider of PROVIDERS) {
    for (const match of text.matchAll(boardPattern(provider.id))) {
      const slug = slugify(match[1] || '').replace(/-+/g, '-');
      if (slug.length < 2 || slug.length > 40 || STOP_SLUGS.has(slug)) continue;
      found.set(`${provider.id}:${slug}`, { provider: provider.id, slug, readable: true, url: provider.board(slug) });
    }
  }
  for (const detector of BOARD_DETECTORS) {
    detector.re.lastIndex = 0;
    for (const match of text.matchAll(detector.re)) {
      const raw = normalizeUrl(match[0]);
      if (!raw) continue;
      found.set(`${detector.id}:${raw}`, { provider: detector.id, slug: '', readable: false, url: raw });
    }
  }
  if (careerUrl) {
    for (const provider of PROVIDERS) {
      if (!provider.accepts(careerUrl)) continue;
      for (const part of new URL(careerUrl).pathname.split('/').filter(Boolean)) {
        const slug = slugify(part);
        if (slug.length < 2 || STOP_SLUGS.has(slug)) continue;
        found.set(`${provider.id}:${slug}`, { provider: provider.id, slug, readable: true, url: provider.board(slug), fromCareersUrl: true });
      }
    }
  }
  return [...found.values()];
}

function boardPattern(providerId) {
  switch (providerId) {
    case 'greenhouse':
      return /(?:boards?|job-boards)\.greenhouse\.io\/(?:embed\/)?(?:job_board\/?(?:js)?\?for=)?([a-z0-9_-]+)/gi;
    case 'lever':
      return /(?:jobs|api)\.lever\.co\/(?:v0\/)?postings?\/?([a-z0-9_-]+)/gi;
    case 'ashby':
      return /jobs\.ashbyhq\.com\/([a-z0-9_.-]+)/gi;
    case 'workable':
      return /apply\.workable\.com\/([a-z0-9_-]+)/gi;
    case 'breezy':
      return /([a-z0-9_-]+)\.breezy\.hr/gi;
    default:
      return /$^/g;
  }
}

export async function fetchBoardJson(provider, slug, fetchImpl = globalThis.fetch, userAgent = 'Mozilla/5.0 (compatible; radar-verify/1.0)') {
  if (!/^[a-z0-9][a-z0-9_.-]{1,39}$/.test(slug)) return { ok: false, skipped: true };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(provider.api(slug), {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'user-agent': userAgent, accept: 'application/json' },
    });
    if (response.status !== 200) return { ok: false, status: response.status };
    const type = String(response.headers?.get?.('content-type') || '');
    if (type && !/json/.test(type)) return { ok: false, notJson: type.slice(0, 30) };
    const payload = await response.json();
    const roles = provider.parse(payload, slug);
    // A board that answers 200 with an unreadable shape is a failure, not proof that nobody is hiring.
    if (!Array.isArray(roles)) return { ok: false, status: 200, badShape: true };
    if (!roles.length) return { ok: false, status: 200, empty: true };
    return { ok: true, status: 200, roles: roles.filter(Boolean) };
  } catch (error) {
    return { ok: false, error: String(error?.name === 'AbortError' ? 'timeout' : error?.cause?.code || error?.message || error).slice(0, 60) };
  } finally {
    clearTimeout(timer);
  }
}
