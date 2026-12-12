import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './util.mjs';

let loaded = false;

export function loadEnv() {
  if (!loaded) {
    loaded = true;
    const file = path.join(ROOT, '.env');
    if (fs.existsSync(file)) {
      for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const index = trimmed.indexOf('=');
        if (index < 1) continue;
        const key = trimmed.slice(0, index).trim();
        let value = trimmed.slice(index + 1).trim();
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
          value = value.slice(1, -1);
        }
        if (!(key in process.env)) process.env[key] = value;
      }
    }
  }
  return process.env;
}

export function envNumber(key, fallback) {
  const raw = process.env[key];
  if (raw == null || String(raw).trim() === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

export function envBool(key, fallback = false) {
  const value = process.env[key];
  if (value == null) return fallback;
  return /^(1|true|yes)$/i.test(value);
}

// robots.txt yêu cầu máy quét tự khai; bịa một địa chỉ liên hệ còn tệ hơn để trống.
function buildUserAgent(contactEmail) {
  const contact = contactEmail ? `; mailto:${contactEmail}` : '';
  return `CSCourseRadar/1.0 (+https://github.com/ktzung/course-radar${contact})`;
}

export function config() {
  loadEnv();
  return {
    timezone: process.env.TZ || 'Asia/Ho_Chi_Minh',
    contactEmail: process.env.CONTACT_EMAIL || '',
    windowDays: envNumber('WINDOW_DAYS', 730),
    minTermYear: envNumber('MIN_TERM_YEAR', new Date().getUTCFullYear() - 2),
    futureDays: envNumber('FUTURE_DAYS', 180),
    maxQueries: envNumber('MAX_QUERIES_PER_RUN', 400),
    maxPages: envNumber('MAX_PAGES_PER_RUN', 150),
    topicsPerRun: envNumber('TOPICS_PER_RUN', 2),
    maxLlmCalls: envNumber('MAX_LLM_CALLS', 25),
    llmThreshold: envNumber('LLM_THRESHOLD', 0.72),
    requestDelayMs: envNumber('REQUEST_DELAY_MS', 1200),
    timeoutMs: envNumber('FETCH_TIMEOUT_MS', 15000),
    refetchAfterDays: envNumber('REFETCH_AFTER_DAYS', 14),
    verifyResources: envBool('VERIFY_RESOURCES', true),
    resourceCacheDays: envNumber('RESOURCE_CACHE_DAYS', 45),
    resourceTimeoutMs: envNumber('RESOURCE_TIMEOUT_MS', 12000),
    maxResourcesPerCourse: envNumber('MAX_RESOURCES_PER_COURSE', 12),
    materialHops: envNumber('MATERIAL_HOPS', 1),
    searchProvider: process.env.SEARCH_PROVIDER || 'auto',
    searchCacheDays: envNumber('SEARCH_CACHE_DAYS', 21),
    serperKey: process.env.SERPER_API_KEY || '',
    tavilyKey: process.env.TAVILY_API_KEY || '',
    openaiKey: process.env.OPENAI_API_KEY || '',
    openaiBaseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
    openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    userAgent: process.env.USER_AGENT || buildUserAgent(process.env.CONTACT_EMAIL || ''),
    demo: process.env.DEMO === '1',
  };
}
