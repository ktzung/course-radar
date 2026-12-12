import { sleep } from './util.mjs';

const HTML_TYPES = /(text\/html|application\/xhtml\+xml|text\/plain)/i;
// Sitemap của kho mở là application/xml — vẫn là tài liệu công khai, chỉ khác kiểu nội dung.
export const XML_TYPES = /(application\/xml|text\/xml)/i;

export async function fetchPage(url, {
  userAgent = 'CSCourseRadar/1.0',
  timeoutMs = 15000,
  maxBytes = 3_000_000,
  retries = 1,
  contentTypes = HTML_TYPES,
  accept,
} = {}) {
  let lastError = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'user-agent': userAgent,
          accept: accept || 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1',
          'accept-language': 'en-US,en;q=0.9,vi;q=0.7',
        },
      });

      const finalUrl = response.url || url;
      const contentType = response.headers.get('content-type') || '';
      const lastModified = response.headers.get('last-modified');
      const contentLength = Number(response.headers.get('content-length') || 0);

      if (response.status === 429 || response.status >= 500) {
        lastError = { ok: false, status: response.status, reason: `http-${response.status}`, finalUrl, retryable: true };
        if (attempt < retries) {
          await sleep(1500 * (attempt + 1));
          continue;
        }
        return lastError;
      }

      if (!response.ok) {
        return { ok: false, status: response.status, reason: `http-${response.status}`, finalUrl };
      }

      if (!contentTypes.test(contentType)) {
        return { ok: false, status: response.status, reason: 'non-html', contentType, finalUrl, lastModified };
      }

      if (contentLength > maxBytes * 2) {
        return { ok: false, status: response.status, reason: 'too-large', contentLength, finalUrl };
      }

      const buffer = await response.arrayBuffer();
      const bytes = buffer.byteLength;
      const truncated = bytes > maxBytes;
      const html = Buffer.from(buffer).subarray(0, maxBytes).toString('utf8');

      return {
        ok: true,
        status: response.status,
        finalUrl,
        html,
        contentType,
        lastModified,
        bytes,
        truncated,
      };
    } catch (error) {
      lastError = {
        ok: false,
        status: 0,
        reason: error.name === 'AbortError' ? 'timeout' : 'network-error',
        error: error.message,
        finalUrl: url,
        retryable: true,
      };
      if (attempt < retries) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  return lastError;
}
