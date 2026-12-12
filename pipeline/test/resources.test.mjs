import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { checkResource, verifyMaterials } from '../lib/resources.mjs';

const server = http.createServer((req, res) => {
  if (req.url === '/ok.pdf') {
    res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': '8' });
    res.end(req.method === 'HEAD' ? undefined : 'PDF DATA');
    return;
  }
  if (req.url === '/head-blocked.pdf') {
    if (req.method === 'HEAD') {
      res.writeHead(405, { allow: 'GET' });
      res.end();
      return;
    }
    res.writeHead(206, { 'content-type': 'application/pdf', 'content-range': 'bytes 0-3/100' });
    res.end('PDF');
    return;
  }
  if (req.url === '/soft-404') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><title>Page not found</title></head><body>Nope</body></html>');
    return;
  }
  if (req.url === '/page') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><title>CS 101 Syllabus</title></head><body>Course materials</body></html>');
    return;
  }
  res.writeHead(404, { 'content-type': 'text/html' });
  res.end('missing');
});

const listening = new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
await listening;
const base = `http://127.0.0.1:${server.address().port}`;

test.after(() => server.close());

test('accepts a downloadable PDF', async () => {
  const result = await checkResource(`${base}/ok.pdf`, { timeoutMs: 3000 });
  assert.equal(result.ok, true);
  assert.equal(result.status, 200);
  assert.match(result.contentType, /application\/pdf/);
});

test('falls back to GET when HEAD is blocked', async () => {
  const result = await checkResource(`${base}/head-blocked.pdf`, { timeoutMs: 3000 });
  assert.equal(result.ok, true);
  assert.equal(result.method, 'GET');
  assert.equal(result.status, 206);
});

test('rejects missing and soft-404 pages', async () => {
  const missing = await checkResource(`${base}/missing`, { timeoutMs: 3000 });
  assert.equal(missing.ok, false);

  const soft = await checkResource(`${base}/soft-404`, { timeoutMs: 3000 });
  assert.equal(soft.ok, false);
  assert.equal(soft.reason, 'soft-404');

  const page = await checkResource(`${base}/page`, { timeoutMs: 3000 });
  assert.equal(page.ok, true);
});

test('verifyMaterials keeps only reachable links and respects cache', async () => {
  const cache = new Map();
  const cacheGet = (url, ttlDays) => {
    const hit = cache.get(url);
    if (!hit) return null;
    return Date.now() - new Date(hit.checkedAt).getTime() <= ttlDays * 86400000 ? hit : null;
  };
  const cacheSet = ({ url, ok, status, contentType, now }) => {
    cache.set(url, { ok, status, contentType, checkedAt: now.toISOString() });
  };

  const result = await verifyMaterials(
    [
      { type: 'syllabus', label: 'Syllabus', url: `${base}/ok.pdf` },
      { type: 'lecture', label: 'Duplicate', url: `${base}/ok.pdf` },
      { type: 'lecture', label: 'Blocked', url: `${base}/head-blocked.pdf` },
      { type: 'assignment', label: 'Missing', url: `${base}/missing` },
      { type: 'other', label: 'Unsupported', url: 'mailto:staff@example.edu' },
    ],
    { cacheGet, cacheSet, timeoutMs: 3000, max: 6 },
  );

  assert.equal(result.checked, 3);
  assert.equal(result.materials.length, 2);
  assert.deepEqual(result.materials.map((item) => item.label), ['Syllabus', 'Blocked']);
  assert.ok(result.materials.every((item) => item.verified));
  assert.equal(result.rejected.length, 1);

  const cached = await verifyMaterials([{ type: 'syllabus', label: 'Syllabus', url: `${base}/ok.pdf` }], {
    cacheGet,
    cacheSet,
    timeoutMs: 3000,
  });
  assert.equal(cached.materials[0].checkMethod, 'cache');
});
