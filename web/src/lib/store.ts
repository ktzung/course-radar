// Lớp dữ liệu chung qua Supabase REST. Site vẫn tĩnh: trình duyệt gọi thẳng PostgREST,
// chỉ dùng anon key (loại khoá công khai theo thiết kế) — quyền ghi do RLS quyết định.
export interface StoreConfig {
  url: string;
  anonKey: string;
}

export interface SharedComment {
  id: string;
  author: string;
  body: string;
  createdAt: string;
}

const STORE_KEY = 'ccr:store';
const VISITOR_KEY = 'ccr:visitor';
const SENT_KEY = 'ccr:last-post';

export const EMPTY_STORE: StoreConfig = { url: '', anonKey: '' };
export const MAX_BODY = 600;
export const MAX_AUTHOR = 60;
export const COMMENT_COOLDOWN_MS = 60_000;

// Ưu tiên cấu hình trong trình duyệt (dùng khi thử tại chỗ), rồi đến biến build
// VITE_SUPABASE_* — cách duy nhất để khách đọc cũng gửi được bình luận.
const ENV_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const ENV_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export function loadStoreConfig(): StoreConfig {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoreConfig>;
      const stored = {
        url: typeof parsed.url === 'string' ? parsed.url : '',
        anonKey: typeof parsed.anonKey === 'string' ? parsed.anonKey : '',
      };
      if (stored.url || stored.anonKey) return stored;
    }
  } catch {
    /* đọc tiếp từ env */
  }
  return { url: ENV_URL || '', anonKey: ENV_ANON_KEY || '' };
}

export function saveStoreConfig(next: StoreConfig): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(next));
  } catch {
    /* storage may be full or disabled */
  }
}

export function clearStoreConfig(): void {
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {
    /* ignore */
  }
}

export function storeProblem(config: StoreConfig): string | null {
  const url = config.url.trim().replace(/\/+$/, '');
  if (!url) return 'Thiếu Project URL của Supabase.';
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'Project URL không hợp lệ.';
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return 'Project URL phải là https://.';
  if (parsed.protocol === 'http:' && parsed.hostname !== 'localhost' && !parsed.hostname.startsWith('127.'))
    return 'URL http:// chỉ nên dùng khi chạy thử trên máy mình.';
  if (!config.anonKey.trim()) return 'Thiếu anon key.';
  return null;
}

export function storeReady(config: StoreConfig): boolean {
  return storeProblem(config) === null;
}

// Không phải cookie theo dõi: chỉ là khoá ẩn danh để một người không thích/bình luận trùng.
export function visitorId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_KEY);
    if (existing && /^[a-z0-9-]{8,}$/i.test(existing)) return existing;
    const fresh = crypto.randomUUID?.() || `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(VISITOR_KEY, fresh);
    return fresh;
  } catch {
    return 'visitor-unavailable';
  }
}

// Trần nhịp riêng cho từng loại bài gửi, khớp nhịp 60 giây trong RLS:
// gửi bình luận xong vẫn báo cáo hay góp ý được ngay.
export type PostKind = 'comment' | 'report' | 'contact';

export function secondsUntilNextPost(kind: PostKind): number {
  try {
    const last = Number(localStorage.getItem(`${SENT_KEY}:${kind}`) || 0);
    if (!last) return 0;
    return Math.max(0, Math.ceil((last + COMMENT_COOLDOWN_MS - Date.now()) / 1000));
  } catch {
    return 0;
  }
}

function markPosted(kind: PostKind): void {
  try {
    localStorage.setItem(`${SENT_KEY}:${kind}`, String(Date.now()));
  } catch {
    /* ignore */
  }
}

const NAME_KEY = 'ccr:name';

export function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function rememberName(name: string): void {
  try {
    if (name) localStorage.setItem(NAME_KEY, name.slice(0, MAX_AUTHOR));
  } catch {
    /* ignore */
  }
}

async function request(
  config: StoreConfig,
  path: string,
  init: RequestInit & { prefer?: string } = {},
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  const base = config.url.trim().replace(/\/+$/, '');
  const headers: Record<string, string> = {
    apikey: config.anonKey.trim(),
    Authorization: `Bearer ${config.anonKey.trim()}`,
    'Content-Type': 'application/json',
    ...(init.prefer ? { Prefer: init.prefer } : {}),
  };
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, { ...init, headers });
  } catch {
    return { ok: false, error: 'Không gọi được Supabase — kiểm tra URL, mạng hoặc CORS của project.' };
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    let message = detail.replace(/\s+/g, ' ').slice(0, 180);
    try {
      const parsed = JSON.parse(detail) as { message?: string; error_description?: string };
      message = parsed.message || parsed.error_description || message;
    } catch {
      /* giữ nguyên text */
    }
    if (response.status === 401 || response.status === 403)
      return { ok: false, error: `RLS chặn (HTTP ${response.status}): ${message || 'chính sách chưa cho anon'}` };
    if (response.status === 404) return { ok: false, error: 'Không tìm thấy bảng — chạy tệp supabase/shared.sql trước.' };
    return { ok: false, error: `HTTP ${response.status}: ${message || 'lỗi không rõ'}` };
  }
  if (response.status === 204) return { ok: true, data: null };
  const text = await response.text();
  return { ok: true, data: text ? JSON.parse(text) : null };
}

export async function probeStore(config: StoreConfig): Promise<{ ok: boolean; note: string }> {
  const result = await request(config, '/rest/v1/course_like_counts?select=course_id&limit=1');
  if (!result.ok) return { ok: false, note: `Kho chưa trả lời — ${result.error}` };
  return {
    ok: true,
    note: 'PostgREST trả lời và view lượt thích đọc được: anon key đúng, RLS đã mở cho dữ liệu chung.',
  };
}

export async function fetchLikeCounts(
  config: StoreConfig,
  courseIds: string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!storeReady(config) || !courseIds.length) return counts;
  const query = courseIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
  const result = await request(config, `/rest/v1/course_like_counts?select=course_id,count&course_id=in.(${query})`);
  if (!result.ok) return counts;
  for (const row of (result.data ?? []) as { course_id: string; count: number }[]) {
    counts.set(row.course_id, Number(row.count) || 0);
  }
  return counts;
}

// Anon không được đọc bảng like (sẽ lộ visitor đã thích môn nào) — máy tự nhớ lựa chọn của mình.
const LIKES_KEY = 'ccr:likes';

export function likedCourseIds(): Set<string> {
  try {
    const raw = localStorage.getItem(LIKES_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function rememberLike(courseId: string, liked: boolean): void {
  try {
    const ids = likedCourseIds();
    if (liked) ids.add(courseId);
    else ids.delete(courseId);
    localStorage.setItem(LIKES_KEY, JSON.stringify([...ids]));
  } catch {
    /* ignore */
  }
}

export async function fetchLikeState(
  config: StoreConfig,
  courseId: string,
): Promise<{ liked: boolean; count: number }> {
  const counts = await fetchLikeCounts(config, [courseId]);
  return { liked: likedCourseIds().has(courseId), count: counts.get(courseId) ?? 0 };
}

export async function setLike(config: StoreConfig, courseId: string, liked: boolean): Promise<{ ok: boolean; error?: string }> {
  if (!storeReady(config)) return { ok: false, error: 'Chưa cấu hình Supabase.' };
  const encodedCourse = encodeURIComponent(courseId);
  const encodedVisitor = encodeURIComponent(visitorId());
  if (liked) {
    const result = await request(config, '/rest/v1/course_likes', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: JSON.stringify([{ course_id: courseId, visitor: encodedVisitor }]),
    });
    if (!result.ok) return { ok: false, error: result.error };
    rememberLike(courseId, true);
    return { ok: true };
  }
  const result = await request(
    config,
    `/rest/v1/course_likes?course_id=eq.${encodedCourse}&visitor=eq.${encodedVisitor}`,
    { method: 'DELETE' },
  );
  if (!result.ok) return { ok: false, error: result.error };
  rememberLike(courseId, false);
  return { ok: true };
}

export async function listComments(
  config: StoreConfig,
  courseId: string,
  limit = 20,
): Promise<{ comments: SharedComment[]; error: string | null }> {
  if (!storeReady(config)) return { comments: [], error: 'Chưa cấu hình Supabase.' };
  const result = await request(
    config,
    `/rest/v1/course_comments?select=id,author,body,created_at&course_id=eq.${encodeURIComponent(courseId)}&order=created_at.desc&limit=${limit}`,
  );
  if (!result.ok) return { comments: [], error: result.error };
  if (!Array.isArray(result.data)) return { comments: [], error: 'Phản hồi không đúng định dạng.' };
  const comments = result.data.map((row) => {
    const item = row as { id: string; author?: string | null; body: string; created_at: string };
    return { id: item.id, author: item.author || 'Ẩn danh', body: item.body, createdAt: item.created_at };
  });
  return { comments, error: null };
}

// Báo cáo bình luận: không có hàng đợi kiểm duyệt nên đây là cách bản ghi rác tới mắt thầy.
export async function reportComment(
  config: StoreConfig,
  input: { courseId: string; commentId: string; reason?: string },
): Promise<{ ok: boolean; error?: string }> {
  if (!storeReady(config)) return { ok: false, error: 'Chưa cấu hình Supabase.' };
  const wait = secondsUntilNextPost('report');
  if (wait > 0) return { ok: false, error: `Chờ ${wait} giây trước khi gửi tiếp.` };
  const result = await request(config, '/rest/v1/comment_reports', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates',
    body: JSON.stringify([
      {
        comment_id: input.commentId,
        course_id: input.courseId,
        visitor: visitorId(),
        reason: (input.reason || '').trim().slice(0, 200),
      },
    ]),
  });
  if (!result.ok) return { ok: false, error: result.error };
  markPosted('report');
  return { ok: true };
}

export async function addComment(
  config: StoreConfig,
  input: { courseId: string; author: string; body: string },
): Promise<{ ok: boolean; error?: string }> {
  if (!storeReady(config)) return { ok: false, error: 'Chưa cấu hình Supabase.' };
  const body = input.body.trim();
  if (body.length < 4) return { ok: false, error: 'Bình luận quá ngắn.' };
  if (body.length > MAX_BODY) return { ok: false, error: `Bình luận tối đa ${MAX_BODY} ký tự.` };
  const wait = secondsUntilNextPost('comment');
  if (wait > 0) return { ok: false, error: `Chờ ${wait} giây trước khi gửi tiếp.` };
  const result = await request(config, '/rest/v1/course_comments', {
    method: 'POST',
    body: JSON.stringify([
      {
        course_id: input.courseId,
        visitor: visitorId(),
        author: input.author.trim().slice(0, MAX_AUTHOR) || null,
        body,
      },
    ]),
  });
  if (!result.ok) return { ok: false, error: result.error };
  markPosted('comment');
  return { ok: true };
}

export async function sendContact(
  config: StoreConfig,
  input: { name: string; email: string; body: string; company?: string },
): Promise<{ ok: boolean; error?: string }> {
  if (!storeReady(config)) return { ok: false, error: 'Chưa cấu hình Supabase.' };
  const body = input.body.trim();
  if (body.length < 10) return { ok: false, error: 'Nội dung góp ý quá ngắn.' };
  if (body.length > MAX_BODY) return { ok: false, error: `Nội dung tối đa ${MAX_BODY} ký tự.` };
  if (input.company) return { ok: false, error: 'Form bị từ chối.' };
  const wait = secondsUntilNextPost('contact');
  if (wait > 0) return { ok: false, error: `Chờ ${wait} giây trước khi gửi tiếp.` };
  const result = await request(config, '/rest/v1/contact_messages', {
    method: 'POST',
    body: JSON.stringify([
      {
        name: input.name.trim().slice(0, MAX_AUTHOR) || null,
        email: input.email.trim().slice(0, 120) || null,
        body,
        visitor: visitorId(),
      },
    ]),
  });
  if (!result.ok) return { ok: false, error: result.error };
  markPosted('contact');
  return { ok: true };
}
