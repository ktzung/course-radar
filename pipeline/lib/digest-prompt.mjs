// Khuôn prompt cho bản tóm tắt môn học. Bản chạy trong trình duyệt nằm ở
// web/src/lib/digestPrompt.ts; pipeline/test/digest-prompt.test.mjs chốt hai bản khớp nhau.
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
const FILE_FIRST = (item) => (item.format ? 0 : 1);

/** Gói gọn những gì đã kiểm chứng được về một môn học thành payload cho model. */
export function digestInput(course) {
  const materials = [...(course.materials || [])]
    .sort((a, b) => FILE_FIRST(a) - FILE_FIRST(b))
    .slice(0, MAX_MATERIALS)
    .map((item) => ({
      type: item.type,
      format: item.format || null,
      label: String(item.label || '').slice(0, 90),
      url: item.url,
      verified: Boolean(item.verified),
    }));

  return {
    title: course.title,
    courseCode: course.courseCode || null,
    university: course.university,
    country: course.country || null,
    level: course.level || null,
    term: course.termLabel || null,
    language: course.language || null,
    credits: course.credits ?? null,
    topics: course.topics || [],
    description: String(course.description || '').slice(0, 900),
    materials,
  };
}

export function digestUserPrompt(course) {
  return `Dữ liệu môn học (đã quét từ trang công khai, kèm cờ đã kiểm tra liên kết):\n${JSON.stringify(digestInput(course), null, 1)}`;
}

function stripFences(text) {
  return String(text || '').replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();
}

/**
 * Đọc hồi đáp của model và loại mọi trường bịa thêm. URL ngoài danh sách tài liệu
 * bị bỏ vì đó đúng chỗ model hay "tự nối" link nghe hợp lý nhưng không tồn tại.
 */
export function parseDigest(raw, course) {
  const body = stripFences(raw);
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return { ok: false, error: 'phản hồi không phải JSON' };

  let data;
  try {
    data = JSON.parse(body.slice(start, end + 1));
  } catch {
    return { ok: false, error: 'JSON không phân tích được' };
  }

  const summary = typeof data.summary === 'string' ? data.summary.replace(/\s+/g, ' ').trim() : '';
  if (summary.length < 60) return { ok: false, error: 'summary thiếu hoặc quá ngắn' };
  if (summary.length > 1200) return { ok: false, error: 'summary dài bất thường' };

  const allowed = new Set((course.materials || []).map((item) => item.url));
  const readFirst = (Array.isArray(data.readFirst) ? data.readFirst : [])
    .filter((item) => item && typeof item.url === 'string' && allowed.has(item.url))
    .slice(0, 4)
    .map((item) => ({
      url: item.url,
      why: String(item.why || '').replace(/\s+/g, ' ').trim().slice(0, 200),
    }));

  const gaps = (Array.isArray(data.gaps) ? data.gaps : [])
    .map((value) => String(value || '').replace(/\s+/g, ' ').trim())
    .filter((value) => value.length > 8)
    .slice(0, 4);

  return { ok: true, digest: { summary, readFirst, gaps } };
}
