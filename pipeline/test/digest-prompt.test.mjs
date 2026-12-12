import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DIGEST_SYSTEM as NODE_SYSTEM,
  digestUserPrompt as nodePrompt,
  parseDigest as nodeParse,
} from '../lib/digest-prompt.mjs';
import {
  DIGEST_SYSTEM as WEB_SYSTEM,
  digestUserPrompt as webPrompt,
  parseDigest as webParse,
} from '../../web/src/lib/digestPrompt.ts';

const course = {
  id: 'Stanford-CS224N',
  title: 'Natural Language Processing with Deep Learning',
  courseCode: 'CS224N',
  university: 'Stanford University',
  country: 'Hoa Kỳ',
  level: 'graduate',
  termLabel: 'Fall 2025',
  language: 'en',
  credits: 3,
  topics: ['nlp', 'deep-learning'],
  description: 'Deep learning approaches to natural language processing.',
  materials: [
    { type: 'lecture', format: 'pdf', label: 'Lecture 1', url: 'https://web.stanford.edu/lect1.pdf', verified: true },
    { type: 'video', format: null, label: 'Playlist', url: 'https://youtube.com/playlist?list=x', verified: true },
  ],
};

test('khuôn prompt CI và trình duyệt giống hệt nhau', () => {
  assert.equal(WEB_SYSTEM, NODE_SYSTEM);
  assert.equal(webPrompt(course), nodePrompt(course));
});

test('payload ưu tiên tệp và cắt mô tả dài', () => {
  const long = { ...course, description: 'x'.repeat(2000) };
  const prompt = nodePrompt(long);
  const parsed = JSON.parse(prompt.slice(prompt.indexOf('{'), prompt.lastIndexOf('}') + 1));
  assert.equal(parsed.materials[0].format, 'pdf');
  assert.equal(parsed.description.length, 900);
});

test('parseDigest chấp nhận JSON trần lẫn JSON trong fence', () => {
  const reply = JSON.stringify({
    summary: 'Môn đi qua các mô hình ngôn ngữ lớn từ gốc tới tinh chỉnh, phù hợp với bạn đã biết PyTorch cơ bản.',
    readFirst: [{ url: 'https://web.stanford.edu/lect1.pdf', why: 'Nắm khung nội dung cả khoá.' }],
    gaps: ['Chưa nêu học phí và điều kiện đăng ký.'],
  });
  for (const raw of [reply, '```json\n' + reply + '\n```']) {
    for (const parse of [nodeParse, webParse]) {
      const result = parse(raw, course);
      assert.equal(result.ok, true);
      assert.equal(result.digest.readFirst.length, 1);
      assert.equal(result.digest.gaps.length, 1);
    }
  }
});

test('đường dẫn bịa ngoài danh sách tài liệu bị loại', () => {
  const raw = JSON.stringify({
    summary: 'Môn đi qua các mô hình ngôn ngữ lớn từ gốc tới tinh chỉnh, phù hợp với bạn đã biết PyTorch cơ bản.',
    readFirst: [
      { url: 'https://web.stanford.edu/lect1.pdf', why: 'Bài mở đầu.' },
      { url: 'https://example.com/sach-mien-phi.pdf', why: 'link nghe hợp lý nhưng không tồn tại' },
    ],
    gaps: [],
  });
  for (const parse of [nodeParse, webParse]) {
    const result = parse(raw, course);
    assert.equal(result.ok, true);
    assert.deepEqual(result.digest.readFirst.map((item) => item.url), ['https://web.stanford.edu/lect1.pdf']);
  }
});

test('phản hồi hỏng phải trả lỗi thay vì digest rỗng', () => {
  for (const parse of [nodeParse, webParse]) {
    assert.equal(parse('Tôi không tóm tắt được.', course).ok, false);
    assert.equal(parse('{"summary": "Ngắn quá"}', course).error, 'summary thiếu hoặc quá ngắn');
    assert.equal(parse('{"summary": "' + 'y'.repeat(1400) + '"}', course).error, 'summary dài bất thường');
  }
});
