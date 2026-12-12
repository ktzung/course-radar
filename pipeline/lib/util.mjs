import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function nowIso(date = new Date()) {
  return date.toISOString();
}

export function sha1(value, length = 40) {
  return crypto.createHash('sha1').update(String(value)).digest('hex').slice(0, length);
}

export function cleanText(value) {
  return String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncate(value, max = 500) {
  const text = cleanText(value);
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

export function slugify(value) {
  return cleanText(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const TRACKING_PARAMS = /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|ref$|source$|_ga$)/i;

export function normalizeUrl(input, base) {
  try {
    const url = new URL(input, base);
    if (!/^https?:$/.test(url.protocol)) return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAMS.test(key)) url.searchParams.delete(key);
    }
    // Some ATS feeds repeat their own filter (?gh_jid=7768040&gh_jid=7768040); one copy is the same page.
    const unique = new URLSearchParams();
    const pairs = new Set();
    for (const [key, value] of url.searchParams) {
      const pair = `${key}\u0000${value}`;
      if (pairs.has(pair)) continue;
      pairs.add(pair);
      unique.append(key, value);
    }
    url.search = unique.toString();
    url.searchParams.sort();
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, '');
    if (!url.pathname) url.pathname = '/';
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
    return url.toString().replace(/\/$/, '');
  } catch {
    return null;
  }
}

export function hostOf(input) {
  try {
    return new URL(input).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function isAllowedHost(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}

export function isProbablyLogin(url) {
  return /(login|log-in|signin|sign-in|auth|sso|shibboleth|cas\/|saml|okta|duosecurity)/i.test(url);
}

const BLOCKED_URL_PATTERNS = [
  /\/admissions?\//i, /\/tuition\//i, /\/fees?\//i, /\/news\//i, /\/events?\//i,
  /\/people\//i, /\/faculty\//i, /\/alumni\//i, /\/donate\//i, /\/library\//i,
  /\/careers?\//i, /\/jobs?\//i, /\/research\/labs/i, /\/giving\//i,
  /\/publications?\//i, /\/blog\//i, /\/profile\//i, /\/programmes?\//i, /\/degrees?\//i,
  /\.(zip|exe|dmg|iso|tar|gz|rar)$/i,
];

export function isBlockedUrl(url) {
  return BLOCKED_URL_PATTERNS.some((re) => re.test(url));
}

export function pageSignals(url, title = '') {
  const text = `${url} ${title}`.toLowerCase();
  let score = 0;
  if (/\b(courses?|classes?|class|catalog|subjects?)\b/.test(text)) score += 1;
  if (/\b(cs|cse|comp|cos|csci|eecs|inf|informatik|informatique)\b/.test(text)) score += 1;
  if (/syllab|lecture|schedule|assignments?|homework|pset|seminar|studio/.test(text)) score += 2;
  if (/\b[a-z]{2,6}[\s._-]?\d{2,4}[a-z]?\b/i.test(text)) score += 2;
  if (/20(2[5-9]|3\d)/.test(text)) score += 1;
  return score;
}

export function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function pLimit(concurrency) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= concurrency || queue.length === 0) return;
    active += 1;
    const { fn, resolve, reject } = queue.shift();
    Promise.resolve()
      .then(fn)
      .then(resolve, reject)
      .finally(() => {
        active -= 1;
        next();
      });
  };
  return (fn) =>
    new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject });
      next();
    });
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

export function parseArgs(argv) {
  const out = { _: [] };
  for (const arg of argv) {
    if (!arg.startsWith('--')) {
      out._.push(arg);
      continue;
    }
    const [key, ...rest] = arg.slice(2).split('=');
    const value = rest.length ? rest.join('=') : true;
    out[key] = value;
  }
  return out;
}

export function csvEscape(value) {
  const text = value == null ? '' : String(value);
  return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function uniqueBy(list, keyFn) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const key = keyFn(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}
