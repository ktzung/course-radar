import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractCourse, looksLikeProgramPage } from '../lib/extract.mjs';
import { parseRobots, isPathAllowed } from '../lib/robots.mjs';
import { classifyTopics } from '../lib/classify.mjs';
import { normalizeUrl } from '../lib/util.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const topics = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/topics.json'), 'utf8')).topics;
const now = new Date('2026-10-24T03:00:00Z');

function page({ title = '', term = 'Fall 2026', code = 'CS 61A', body = '', links = '' }) {
  return `<!doctype html><html lang="en"><head>
    <title>${title || `${code} · ${term} | EECS`}</title>
    <meta name="description" content="An introduction to programming and computer science with an emphasis on abstraction, recursion and program design for majors and non-majors.">
  </head><body>
    <header><nav>Admissions | News | Faculty</nav></header>
    <main><h1>${code} · ${term}</h1>
    <p>This course introduces students to the principles of programming and computer science. Topics include abstraction, recursion, higher-order functions, data structures and program design. Students complete weekly programming projects and a final project.</p>
    <p>Instructor: John DeNero</p>
    ${body}
    <p><a href="/syllabus">Syllabus</a> · <a href="/schedule">Weekly schedule</a> · <a href="/lectures">Lecture notes</a></p>
    ${links}
    </main><footer>Department of Computer Science</footer>
  </body></html>`;
}

test('extracts a real-looking current course page', () => {
  const result = extractCourse(page({}), {
    url: 'https://cs.example.edu/courses/cs61a/fa26/',
    finalUrl: 'https://cs.example.edu/courses/cs61a/fa26/',
    university: 'Example University',
    universityDomain: 'example.edu',
    lastModified: '2026-09-01T00:00:00Z',
    topics,
    now,
  });

  assert.equal(result.ok, true);
  assert.equal(result.course.courseCode, 'CS 61A');
  assert.equal(result.course.term.year, 2026);
  assert.equal(result.course.term.season, 'fall');
  assert.ok(result.course.topics.includes('programming'));
  assert.equal(result.course.syllabusUrl, 'https://cs.example.edu/syllabus');
  assert.equal(result.course.instructors[0], 'John DeNero');
  assert.ok(result.confidence >= 0.75);
});

test('rejects stale course pages', () => {
  const result = extractCourse(page({ term: 'Fall 2022' }), {
    url: 'https://cs.example.edu/courses/cs61a/fa22/',
    finalUrl: 'https://cs.example.edu/courses/cs61a/fa22/',
    university: 'Example University',
    universityDomain: 'example.edu',
    topics,
    now,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'stale');
});

test('rejects catalog listings even when they contain course codes', () => {
  const items = Array.from({ length: 18 }, (_, index) => `<li>CS ${100 + index} Course ${index}</li>`).join('');
  const html = `<!doctype html><html lang="en"><head><title>Computer Science Courses | EECS</title></head>
  <body><main><h1>Courses</h1>
  <p>This department offers a broad catalog of undergraduate and graduate courses across computer science. Each listing below links to a detailed page with prerequisites, credits and instructors.</p>
  <ul>${items}</ul></main></body></html>`;
  const result = extractCourse(html, {
    url: 'https://cs.example.edu/courses',
    finalUrl: 'https://cs.example.edu/courses',
    university: 'Example University',
    universityDomain: 'example.edu',
    topics,
    now,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'catalog-listing');
});

test('rejects undated pages with no recency evidence', () => {
  const html = `<!doctype html><html lang="en"><head><title>Software Construction</title></head>
  <body><h1>Software Construction</h1><p>${'A course about building reliable software. '.repeat(20)}</p>
  <a href="/syllabus">Syllabus</a></body></html>`;
  const result = extractCourse(html, {
    url: 'https://cs.example.edu/software',
    finalUrl: 'https://cs.example.edu/software',
    university: 'Example University',
    universityDomain: 'example.edu',
    topics,
    now,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'undated');
});

test('robots rules: longest match wins and allow overrides', () => {
  const parsed = parseRobots(`
    User-agent: *
    Disallow: /private
    Allow: /private/public
    Disallow: /*.pdf$
  `);
  assert.equal(isPathAllowed(parsed.rules, '/courses/cs61a'), true);
  assert.equal(isPathAllowed(parsed.rules, '/private/secret'), false);
  assert.equal(isPathAllowed(parsed.rules, '/private/public/notes'), true);
  assert.equal(isPathAllowed(parsed.rules, '/files/syllabus.pdf'), false);
});

test('classifyTopics scores matched keywords', () => {
  const result = classifyTopics('Full-stack web application development with React and Node.js. Database systems and SQL.', {
    topics,
    max: 3,
  });
  assert.ok(result.includes('web'));
  assert.ok(result.includes('databases'));
});

test('rejects department and program overview pages', () => {
  assert.equal(
    looksLikeProgramPage({ title: 'NHR Graduate School Course Week 2025', courseCode: '2.049', url: 'https://moodle.nhr.fau.de/course/view.php?id=137' }),
    true,
  );
  assert.equal(
    looksLikeProgramPage({ title: 'Winter Semester 2025/26', courseCode: '1.309', url: 'https://uni-koeln.de/studium/ws2526' }),
    true,
  );
  assert.equal(
    looksLikeProgramPage({ title: 'Machine Learning Lab', url: 'https://ml.informatik.uni-freiburg.de/teaching/summer-semester-2025' }),
    true,
  );
  assert.equal(
    looksLikeProgramPage({ title: '6.031 Software Construction', courseCode: '6.031', url: 'https://web.mit.edu/6.031/www/sp26/' }),
    false,
  );
});

test('normalizeUrl strips tracking parameters and trailing slashes', () => {
  assert.equal(
    normalizeUrl('https://www.Example.edu/courses/cs61a/?utm_source=x&week=1#top'),
    'https://example.edu/courses/cs61a?week=1',
  );
});
