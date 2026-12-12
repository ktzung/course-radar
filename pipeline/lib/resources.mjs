import { pLimit } from './util.mjs';

const DEFAULT_HEADERS = {
  'user-agent': 'CSCourseRadar/1.0 (+course resource verification)',
  accept: '*/*',
  'accept-language': 'en-US,en;q=0.9,vi;q=0.7',
};

const FALLBACK_ON = new Set([400, 401, 403, 405, 406, 501]);

function isViewableType(contentType) {
  if (!contentType) return true;
  return !/^(application\/x-msdownload|application\/x-sharedlib|application\/x-executable|application\/vnd\.android\.package-archive)$/i.test(contentType);
}

function looksLikeSoft404(html) {
  const head = String(html || '').slice(0, 4000);
  const title = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '';
  return /\b(404|not found|page not found|does not exist|không tìm thấy)\b/i.test(title);
}

async function request(url, method, { timeoutMs, headers }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method,
      redirect: 'follow',
      signal: controller.signal,
      headers: { ...DEFAULT_HEADERS, ...headers },
    });
    return response;
  } catch (error) {
    return {
      error: error.name === 'AbortError' ? 'timeout' : 'network-error',
      status: 0,
      url,
      headers: new Headers(),
    };
  } finally {
    clearTimeout(timer);
  }
}

function resultFrom(response, method) {
  const contentType = response.headers.get('content-type') || '';
  const finalUrl = response.url || '';
  const status = response.status || 0;
  const ok = status >= 200 && status < 400 && isViewableType(contentType);
  return {
    ok,
    status,
    contentType,
    finalUrl,
    method,
    reason: ok ? null : status ? `http-${status}` : response.error || 'network-error',
  };
}

async function readProbe(response, maxBytes = 4096) {
  try {
    if (!response.body) return '';
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    await reader.cancel().catch(() => {});
    return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).subarray(0, maxBytes).toString('utf8');
  } catch {
    return '';
  }
}

export async function checkResource(url, { timeoutMs = 12000, userAgent, headers = {} } = {}) {
  const normalized = String(url || '');
  if (!/^https?:\/\//i.test(normalized)) {
    return { ok: false, status: 0, reason: 'unsupported-scheme', contentType: '', finalUrl: normalized, method: 'none' };
  }

  const baseHeaders = userAgent ? { 'user-agent': userAgent, ...headers } : headers;
  let response = await request(normalized, 'HEAD', { timeoutMs, headers: baseHeaders });
  let method = 'HEAD';

  if (response.error || FALLBACK_ON.has(response.status) || response.status === 0) {
    await response.body?.cancel().catch(() => {});
    response = await request(normalized, 'GET', {
      timeoutMs,
      headers: { ...baseHeaders, range: 'bytes=0-4095' },
    });
    method = 'GET';
  }

  if (response.error) {
    return { ok: false, status: 0, reason: response.error, contentType: '', finalUrl: normalized, method };
  }

  const result = resultFrom(response, method);
  const contentType = result.contentType;

  if (result.ok && /text\/html/i.test(contentType)) {
    let probeResponse = response;
    if (method === 'HEAD') {
      await response.body?.cancel().catch(() => {});
      probeResponse = await request(normalized, 'GET', {
        timeoutMs,
        headers: { ...baseHeaders, range: 'bytes=0-4095' },
      });
    }
    if (!probeResponse.error) {
      const html = await readProbe(probeResponse);
      if (looksLikeSoft404(html)) {
        return { ...result, ok: false, reason: 'soft-404' };
      }
    }
  } else {
    await response.body?.cancel().catch(() => {});
  }

  return result;
}

function canonical(url) {
  try {
    const parsed = new URL(url);
    if (!/^https?:$/.test(parsed.protocol)) return null;
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function verifyMaterials(materials, {
  cacheGet = () => null,
  cacheSet = () => {},
  cacheDays = 45,
  timeoutMs = 12000,
  userAgent,
  max = 6,
  concurrency = 4,
  now = new Date(),
} = {}) {
  const unique = [];
  const seen = new Set();
  for (const material of materials || []) {
    const url = canonical(material?.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    unique.push({ ...material, url });
  }

  const targets = unique.slice(0, max);
  const work = pLimit(concurrency);
  const checked = await Promise.all(
    targets.map((material) =>
      work(async () => {
        const cached = cacheGet(material.url, cacheDays);
        if (cached) {
          return {
            ...material,
            verified: Boolean(cached.ok),
            httpStatus: Number(cached.status) || 0,
            contentType: cached.contentType || '',
            checkedAt: cached.checkedAt || null,
            checkMethod: 'cache',
          };
        }
        const result = await checkResource(material.url, { timeoutMs, userAgent });
        cacheSet({
          url: material.url,
          ok: result.ok,
          status: result.status,
          contentType: result.contentType,
          finalUrl: result.finalUrl,
          now,
        });
        return {
          ...material,
          verified: result.ok,
          httpStatus: result.status,
          contentType: result.contentType,
          checkedAt: now.toISOString(),
          checkMethod: result.method,
          reason: result.reason || null,
        };
      }),
    ),
  );

  return {
    checked: checked.length,
    materials: checked.filter((material) => material.verified),
    rejected: checked.filter((material) => !material.verified),
  };
}
