#!/usr/bin/env node
// Endpoint OpenAI-compatible giả — để nghiệm thu luồng tóm tắt AI trong trình duyệt mà không cần khoá thật.
// Usage: node pipeline/mock-openai.mjs [port]
import http from 'node:http';

const PORT = Number(process.argv[2] || 8799);
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization,content-type',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
};

function readPayload(body) {
  try {
    const request = JSON.parse(body);
    const user = String(request.messages?.find((m) => m.role === 'user')?.content ?? '');
    return JSON.parse(user.slice(user.indexOf('{')));
  } catch {
    return null;
  }
}

http
  .createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS).end();
      return;
    }
    if (req.url.endsWith('/models')) {
      res.writeHead(200, { 'Content-Type': 'application/json', ...CORS });
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-tutor', object: 'model' }] }));
      return;
    }
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const input = readPayload(body);
      const title = input?.title || 'môn học';
      const files = (input?.materials || []).filter((item) => item.format);
      const pick = (files.length ? files : input?.materials || [])[0]?.url || null;
      const reply = {
        summary:
          `${title} giới thiệu cách một hệ thống xử lý chương trình từ mã nguồn tới lúc chạy. ` +
          'Điểm khác biệt nằm ở chuỗi bài tập tự dựng công cụ thay vì làm trắc nghiệm, nên hợp với các bạn đã quen một ngôn ngữ biên dịch. ' +
          'Lý thuyết đi nhanh, người tự học cần chừa thêm thời gian cho đồ án.',
        readFirst: pick
          ? [{ url: pick, why: 'Nên đọc trước vì các tuần sau giả định sẵn nền tảng này.' }]
          : [],
        gaps: ['Trang môn chưa nêu điều kiện tiên quyết', 'Chưa thấy lịch nộp đồ án'],
      };
      res.writeHead(200, { 'Content-Type': 'application/json', ...CORS });
      res.end(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: `\`\`\`json\n${JSON.stringify(reply)}\n\`\`\`` } }],
        }),
      );
    });
  })
  .listen(PORT, '127.0.0.1', () => {
    console.log(`mock OpenAI-compatible: http://127.0.0.1:${PORT}/v1`);
  });
