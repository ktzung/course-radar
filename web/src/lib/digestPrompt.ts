// Bản sao của pipeline/lib/digest-prompt.mjs cho trình duyệt. Hai tệp phải cho ra chuỗi giống hệt nhau —
// pipeline/test/digest-prompt.test.mjs so trực tiếp, sửa một bên mà quên bên kia là test đỏ.
import type { Course, Material } from '../types';

export const DIGEST_SYSTEM = [
  'Bạn là biên tập học liệu cho sinh viên CNTT Việt Nam.',
  'Chỉ dùng dữ liệu người dùng cung cấp; không suy đoán điều trang môn học không nêu;',
  'không bịa tên giáo trình, số tín chỉ, học kỳ, giảng viên hay đường link.',
  'Viết tiếng Việt tự nhiên, gọi người đọc là "các bạn"; không mở đầu bằng "Môn học này cung cấp" hay "Chào mừng".',
  'Trả lời đúng một object JSON hợp lệ, không markdown fence, theo schema:',
  '{"summary": "3-4 câu: môn bàn về gì, điểm khác biệt, phù hợp với ai",',
  '"readFirst": [{"url": "đường dẫn lấy nguyên văn từ danh sách tài liệu", "why": "một câu"}],',
  '"gaps": ["điều trang môn học không nêu mà người học cần tự kiểm tra"]}.',
  'Mỗi url trong readFirst phải xuất hiện nguyên văn trong danh sách tài liệu; nếu không đủ căn cứ thì để mảng trống.',
].join(' ');

const MAX_MATERIALS = 20;
const fileFirst = (item: Material) => (item.format ? 0 : 1);

export interface DigestInput {
  title: string;
  courseCode: string | null;
  university: string;
  country: string | null;
  level: string | null;
  term: string | null;
  language: string | null;
  credits: number | null;
  topics: string[];
  description: string;
  materials: {
    type: string;
    format: string | null;
    label: string;
    url: string;
    verified: boolean;
  }[];
}

export interface Digest {
  summary: string;
  readFirst: { url: string; why: string }[];
  gaps: string[];
}

export function digestInput(course: Course): DigestInput {
  const materials = [...(course.materials ?? [])]
    .sort((a, b) => fileFirst(a) - fileFirst(b))
    .slice(0, MAX_MATERIALS)
    .map((item) => ({
      type: item.type,
      format: item.format ?? null,
      label: String(item.label ?? '').slice(0, 90),
      url: item.url,
      verified: Boolean(item.verified),
    }));

  return {
    title: course.title,
    courseCode: course.courseCode || null,
    university: course.university,
    country: course.country ?? null,
    level: course.level ?? null,
    term: course.termLabel ?? null,
    language: course.language ?? null,
    credits: course.credits ?? null,
    topics: course.topics ?? [],
    description: String(course.description ?? '').slice(0, 900),
    materials,
  };
}

export function digestUserPrompt(course: Course): string {
  return `Dữ liệu môn học (đã quét từ trang công khai, kèm cờ đã kiểm tra liên kết):\n${JSON.stringify(digestInput(course), null, 1)}`;
}

function stripFences(text: string): string {
  return String(text ?? '').replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();
}

export function parseDigest(raw: string, course: Course): { ok: boolean; digest?: Digest; error?: string } {
  const body = stripFences(raw);
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return { ok: false, error: 'phản hồi không phải JSON' };

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(body.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return { ok: false, error: 'JSON không phân tích được' };
  }

  const summary = typeof data.summary === 'string' ? data.summary.replace(/\s+/g, ' ').trim() : '';
  if (summary.length < 60) return { ok: false, error: 'summary thiếu hoặc quá ngắn' };
  if (summary.length > 1200) return { ok: false, error: 'summary dài bất thường' };

  const allowed = new Set((course.materials ?? []).map((item) => item.url));
  const readFirst = (Array.isArray(data.readFirst) ? data.readFirst : [])
    .filter((item) => item && typeof item === 'object' && typeof (item as { url?: unknown }).url === 'string' && allowed.has((item as { url: string }).url))
    .slice(0, 4)
    .map((item) => {
      const entry = item as { url: string; why?: unknown };
      return { url: entry.url, why: String(entry.why ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) };
    });

  const gaps = (Array.isArray(data.gaps) ? data.gaps : [])
    .map((value) => String(value ?? '').replace(/\s+/g, ' ').trim())
    .filter((value) => value.length > 8)
    .slice(0, 4);

  return { ok: true, digest: { summary, readFirst, gaps } };
}
