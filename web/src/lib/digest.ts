import type { Course } from '../types';
import { DIGEST_SYSTEM, digestUserPrompt, parseDigest, type Digest } from './digestPrompt';
import { chatEndpoint, modelsEndpoint, type AiSettings } from './settings';

const CACHE_KEY = 'ccr:ai-digests';
const MAX_CACHED = 80;
const REQUEST_TIMEOUT_MS = 90_000;

export interface CachedDigest extends Digest {
  at: string;
  model: string;
}

export type DigestResult = { ok: true; digest: Digest } | { ok: false; error: string };

function readCache(): Record<string, CachedDigest> {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, CachedDigest>;
  } catch {
    return {};
  }
}

function writeCache(entries: Record<string, CachedDigest>): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(entries));
  } catch {
    /* storage may be full or disabled */
  }
}

export function getCachedDigest(id: string): CachedDigest | null {
  const entry = readCache()[id];
  if (!entry || typeof entry.summary !== 'string' || !Array.isArray(entry.readFirst)) return null;
  return entry;
}

export function rememberDigest(id: string, entry: CachedDigest): void {
  const entries = readCache();
  entries[id] = entry;
  const keep = Object.entries(entries)
    .sort((a, b) => (a[1].at < b[1].at ? 1 : -1))
    .slice(0, MAX_CACHED);
  writeCache(Object.fromEntries(keep));
}

export function dropCachedDigests(): void {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    /* ignore */
  }
}

export function cachedDigestCount(): number {
  return Object.keys(readCache()).length;
}

function messageContent(payload: unknown): string | null {
  const choice = (payload as { choices?: { message?: { content?: unknown } }[] })?.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content === 'string' && content.trim()) return content;
  if (Array.isArray(content)) {
    const text = content
      .map((part) => {
        const item = part as { text?: unknown };
        return typeof item?.text === 'string' ? item.text : '';
      })
      .join(' ');
    if (text.trim()) return text;
  }
  return null;
}

async function post(settings: AiSettings, body: Record<string, unknown>, signal?: AbortSignal) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort);
  try {
    return await fetch(chatEndpoint(settings), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey.trim()}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

function baseBody(course: Course, settings: AiSettings) {
  return {
    model: settings.model.trim(),
    temperature: 0.4,
    messages: [
      { role: 'system', content: DIGEST_SYSTEM },
      { role: 'user', content: digestUserPrompt(course) },
    ],
  };
}

export async function requestDigest(course: Course, settings: AiSettings, signal?: AbortSignal): Promise<DigestResult> {
  let response: Response;
  try {
    response = await post(settings, { ...baseBody(course, settings), response_format: { type: 'json_object' } }, signal);
    if (response.status === 400) {
      // Một số endpoint trung gian chưa nhận response_format — thử lại lần duy nhất không có khoá này.
      response = await post(settings, baseBody(course, settings), signal);
    }
  } catch (err: unknown) {
    if (signal?.aborted) return { ok: false, error: 'Đã huỷ yêu cầu.' };
    if (err instanceof Error && err.name === 'AbortError') return { ok: false, error: 'Hết thời gian chờ (90 giây).' };
    return {
      ok: false,
      error: 'Trình duyệt không gọi được endpoint — thường do máy chủ không mở CORS hoặc mạng chặn. Thử mở endpoint đó trực tiếp để kiểm tra.',
    };
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    const short = detail.replace(/\s+/g, ' ').trim().slice(0, 200);
    if (response.status === 401 || response.status === 403)
      return { ok: false, error: `Endpoint từ chối khoá API (HTTP ${response.status}).` };
    if (response.status === 404)
      return { ok: false, error: `Không tìm thấy đường dẫn chat/completions (HTTP 404). Kiểm tra lại phần đuôi URL.` };
    if (response.status === 429) return { ok: false, error: 'Endpoint báo vượt hạn mức (HTTP 429). Chờ rồi thử lại.' };
    return { ok: false, error: `HTTP ${response.status}${short ? ` — ${short}` : ''}` };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { ok: false, error: 'Phản hồi không phải JSON.' };
  }

  const content = messageContent(payload);
  if (!content) return { ok: false, error: 'Phản hồi không có nội dung trong choices[0].message.content.' };

  const parsed = parseDigest(content, course);
  if (!parsed.ok || !parsed.digest) return { ok: false, error: `Bản tóm tắt bị loại: ${parsed.error ?? 'không hợp lệ'}.` };
  return { ok: true, digest: parsed.digest };
}

export async function probeEndpoint(settings: AiSettings): Promise<{ ok: boolean; note: string }> {
  try {
    const response = await fetch(modelsEndpoint(settings), {
      headers: { Authorization: `Bearer ${settings.apiKey.trim()}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) return { ok: true, note: 'Endpoint trả lời /models — khoá API được chấp nhận.' };
    if (response.status === 401 || response.status === 403)
      return { ok: false, note: `Khoá API bị từ chối (HTTP ${response.status}).` };
    if (response.status === 404)
      return { ok: true, note: 'Endpoint không có /models nhưng vẫn có thể hỗ trợ tóm tắt.' };
    return { ok: false, note: `HTTP ${response.status} khi kiểm tra /models.` };
  } catch {
    return {
      ok: false,
      note: 'Trình duyệt không với tới endpoint — có thể máy chủ không mở CORS. Tóm tắt vẫn chạy được nếu máy chủ cho phép nguồn gốc này.',
    };
  }
}
