#!/usr/bin/env node
// Supabase PostgREST giả — nghiệm thu luồng dữ liệu chung (thích, bình luận, báo cáo, góp ý) mà không cần project thật.
// Mô phỏng cả RLS: thiếu apikey thì 401, vi phạm trần độ dài/nhịp gửi thì 403 kèm message như máy chủ thật.
// Usage: node pipeline/mock-supabase.mjs [port]
import http from 'node:http';

const PORT = Number(process.argv[2] || 8801);
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey,authorization,content-type,prefer',
  'Access-Control-Allow-Methods': 'GET,POST,DELETE,PATCH,OPTIONS',
};

const db = {
  likes: [], // { course_id, visitor, created_at }
  comments: [], // { id, course_id, visitor, author, body, created_at }
  reports: [], // { id, comment_id, course_id, visitor, reason, created_at }
  messages: [], // { id, name, email, body, visitor, created_at }
};

let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
const now = () => new Date().toISOString();
const windowMs = 60_000;

function recent(rows, visitor) {
  const cutoff = Date.now() - windowMs;
  return rows.some((row) => row.visitor === visitor && Date.parse(row.created_at) > cutoff);
}

function send(res, status, payload, headers = {}) {
  const body = payload === null ? '' : JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Range': '0-0/*',
    ...CORS,
    ...headers,
  });
  res.end(body);
}

const reject = (res, message) =>
  send(res, 403, { message, hint: 'Vi phạm chính sách RLS — xem supabase/shared.sql.', code: '42501' });

function likeCounts(url) {
  const filter = url.searchParams.get('course_id');
  const wanted = filter?.startsWith('in.')
    ? filter.slice(3).replace(/[()]/g, '').split(',').map((value) => value.replace(/^"|"$/g, ''))
    : null;
  const counts = new Map();
  for (const row of db.likes) counts.set(row.course_id, (counts.get(row.course_id) || 0) + 1);
  const rows = [...counts]
    .filter(([courseId]) => !wanted || wanted.includes(courseId))
    .map(([course_id, count]) => ({ course_id, count }));
  return rows;
}

function readComments(url) {
  const courseId = (url.searchParams.get('course_id') || '').replace(/^eq\./, '');
  const limit = Number(url.searchParams.get('limit') || 20);
  return db.comments
    .filter((row) => row.course_id === courseId)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, limit)
    .map(({ id, course_id, author, body, created_at }) => ({ id, course_id, author, body, created_at }));
}

function parseBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve(null);
      }
    });
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS).end();
    return;
  }
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname === '/_state') {
    send(res, 200, db);
    return;
  }
  if (url.pathname === '/_reset' && req.method === 'POST') {
    db.likes = [];
    db.comments = [];
    db.reports = [];
    db.messages = [];
    send(res, 200, { reset: true });
    return;
  }
  if (req.headers.apikey !== 'mock-anon-key' || req.headers.authorization !== 'Bearer mock-anon-key') {
    send(res, 401, { message: 'No API key found in request', code: 'PGRST301' });
    return;
  }

  const path = url.pathname.replace('/rest/v1/', '');

  if (req.method === 'GET' && path === 'course_like_counts') {
    send(res, 200, likeCounts(url));
    return;
  }
  if (req.method === 'GET' && path === 'course_comments') {
    send(res, 200, readComments(url));
    return;
  }

  if (req.method === 'POST') {
    const payload = await parseBody(req);
    const rows = Array.isArray(payload) ? payload : [payload];
    const row = rows[0] || {};
    if (path === 'course_likes') {
      if (String(row.visitor || '').length < 8 || String(row.course_id || '').length < 4)
        return reject(res, 'new row violates row-level security policy');
      if (!db.likes.some((item) => item.course_id === row.course_id && item.visitor === row.visitor))
        db.likes.push({ course_id: row.course_id, visitor: row.visitor, created_at: now() });
      return send(res, 201, null, { Location: `/rest/v1/course_likes?id=eq.${uuid()}` });
    }
    if (path === 'course_comments') {
      const body = String(row.body || '');
      if (body.length < 1 || body.length > 600) return reject(res, 'Bình luận vượt trần 600 ký tự của RLS');
      if (String(row.visitor || '').length < 8) return reject(res, 'visitor không hợp lệ theo RLS');
      if (recent(db.comments, row.visitor)) return reject(res, 'You are sending comments too fast (60s limit)');
      db.comments.unshift({
        id: uuid(),
        course_id: row.course_id,
        visitor: row.visitor,
        author: row.author || null,
        body,
        created_at: now(),
      });
      return send(res, 201, null, { Location: `/rest/v1/course_comments?id=eq.${seq}` });
    }
    if (path === 'comment_reports') {
      if (!db.comments.some((item) => item.id === row.comment_id))
        return send(res, 400, { message: 'insert or update on table "comment_reports" violates foreign key constraint' });
      if (recent(db.reports, row.visitor)) return reject(res, 'You are sending reports too fast (60s limit)');
      db.reports.push({
        id: uuid(),
        comment_id: row.comment_id,
        course_id: row.course_id,
        visitor: row.visitor,
        reason: String(row.reason || ''),
        created_at: now(),
      });
      return send(res, 201, null, {});
    }
    if (path === 'contact_messages') {
      const body = String(row.body || '');
      if (body.length < 1 || body.length > 600) return reject(res, 'Nội dung vượt trần 600 ký tự của RLS');
      db.messages.unshift({
        id: uuid(),
        name: row.name || null,
        email: row.email || null,
        body,
        visitor: row.visitor,
        created_at: now(),
      });
      return send(res, 201, null, {});
    }
    return send(res, 404, { message: `relation "public.${path}" does not exist`, hint: 'Chạy supabase/shared.sql trước.' });
  }

  if (req.method === 'DELETE' && path === 'course_likes') {
    const courseId = (url.searchParams.get('course_id') || '').replace(/^eq\./, '');
    const visitor = (url.searchParams.get('visitor') || '').replace(/^eq\./, '');
    db.likes = db.likes.filter((item) => !(item.course_id === courseId && item.visitor === visitor));
    return send(res, 204, null);
  }

  send(res, 404, { message: `PGRST404 not handled: ${req.method} ${url.pathname}`, code: 'PGRST404' });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mock supabase: http://127.0.0.1:${PORT}/rest/v1 (apikey=mock-anon-key)`);
});
