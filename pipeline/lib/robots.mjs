import { sleep } from './util.mjs';

const cache = new Map();
const lastHit = new Map();

function escapeRegex(value) {
  return value.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

function ruleToRegex(path) {
  const anchored = path.endsWith('$');
  const body = anchored ? path.slice(0, -1) : path;
  const pattern = body.split('*').map(escapeRegex).join('.*');
  return new RegExp(`^${pattern}${anchored ? '$' : ''}`);
}

export function parseRobots(text, userAgent = 'CSCourseRadar') {
  const groups = [];
  let current = null;
  let expectingAgents = true;

  for (const rawLine of String(text || '').split('\n')) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const index = line.indexOf(':');
    if (index < 0) continue;
    const key = line.slice(0, index).trim().toLowerCase();
    const value = line.slice(index + 1).trim();

    if (key === 'user-agent') {
      if (!current || !expectingAgents) {
        current = { agents: [], rules: [], crawlDelay: null };
        groups.push(current);
      }
      expectingAgents = true;
      current.agents.push(value.toLowerCase());
      continue;
    }

    if (!current) continue;
    expectingAgents = false;

    if (key === 'allow' || key === 'disallow') {
      if (key === 'disallow' && value === '') continue;
      current.rules.push({
        allow: key === 'allow',
        path: value,
        regex: ruleToRegex(value),
        length: value.replace(/\$$/, '').length,
      });
    } else if (key === 'crawl-delay') {
      const delay = Number(value);
      if (Number.isFinite(delay)) current.crawlDelay = delay * 1000;
    }
  }

  const ua = userAgent.toLowerCase();
  let best = null;
  let bestLength = -1;
  for (const group of groups) {
    for (const agent of group.agents) {
      if (agent === '*') {
        if (bestLength < 0) {
          best = group;
          bestLength = 0;
        }
        continue;
      }
      if (ua.includes(agent) && agent.length > bestLength) {
        best = group;
        bestLength = agent.length;
      }
    }
  }

  if (!best) return { rules: [], crawlDelay: 0 };

  return {
    rules: best.rules,
    crawlDelay: best.crawlDelay || 0,
  };
}

export function isPathAllowed(rules, path) {
  let winner = null;
  for (const rule of rules) {
    if (!rule.regex.test(path)) continue;
    if (
      !winner ||
      rule.length > winner.length ||
      (rule.length === winner.length && rule.allow && !winner.allow)
    ) {
      winner = rule;
    }
  }
  return winner ? winner.allow : true;
}

async function loadRobots(origin, userAgent, timeoutMs) {
  const cached = cache.get(origin);
  if (cached && Date.now() - cached.fetchedAt < 6 * 3600 * 1000) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 8000));
  let result;
  try {
    const response = await fetch(`${origin}/robots.txt`, {
      headers: { 'user-agent': userAgent, accept: 'text/plain' },
      signal: controller.signal,
      redirect: 'follow',
    });
    if (response.status === 401 || response.status === 403) {
      result = { rules: [{ allow: false, path: '/', regex: /^.*/, length: 0 }], crawlDelay: 0, status: response.status };
    } else if (!response.ok) {
      result = { rules: [], crawlDelay: 0, status: response.status };
    } else {
      const parsed = parseRobots(await response.text(), userAgent);
      result = { ...parsed, status: response.status };
    }
  } catch {
    result = { rules: [], crawlDelay: 0, status: 0 };
  } finally {
    clearTimeout(timer);
  }

  const entry = { ...result, fetchedAt: Date.now() };
  cache.set(origin, entry);
  return entry;
}

export async function robotsFor(url, { userAgent, delayMs = 1200, timeoutMs = 15000 }) {
  const parsed = new URL(url);
  const origin = parsed.origin;
  const robots = await loadRobots(origin, userAgent, timeoutMs);

  const now = Date.now();
  const previous = lastHit.get(origin) || 0;
  const hostDelay = Math.max(delayMs, robots.crawlDelay || 0);
  const wait = previous + hostDelay - now;
  if (wait > 0) await sleep(wait);
  lastHit.set(origin, Date.now());

  const allowed = isPathAllowed(robots.rules, `${parsed.pathname}${parsed.search}`);
  return {
    allowed,
    delayMs: hostDelay,
    status: robots.status,
    reason: allowed ? null : 'robots-disallowed',
  };
}

export function resetRobotsCache() {
  cache.clear();
  lastHit.clear();
}
