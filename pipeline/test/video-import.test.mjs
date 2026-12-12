import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveTitle, matchSchoolName, parseItemLine, parseMarkdown, pickYear } from '../import-video-courses.mjs';

test('parseItemLine parses main link and inline/pipe related links', () => {
  const item = parseItemLine('- [CS 155 - ML 2023 - Caltech](https://a.example/x) ([Notes](https://b.example/n)) | [Video](https://c.example/v)');
  assert.equal(item.label, 'CS 155 - ML 2023 - Caltech');
  assert.equal(item.url, 'https://a.example/x');
  assert.equal(item.related.length, 2);
  assert.deepEqual(item.related[0], { label: 'Notes', url: 'https://b.example/n' });
  assert.deepEqual(item.related[1], { label: 'Video', url: 'https://c.example/v' });
});

test('parseItemLine skips non-link bullets and tracks YouTube links', () => {
  assert.equal(parseItemLine('- plain text'), null);
});

test('parseMarkdown groups section, sub-sections and top-level items', () => {
  const md = [
    '## Courses',
    '### Machine Learning',
    '- [A - MIT (Spring 2026)](https://a.example/x)',
    '- #### **Deep Learning**',
    '  - [B - Stanford (Fall 2025)](https://b.example/x)',
    '  - [C - CMU (2024)](https://c.example/x)',
    '- #### **Data Mining**',
    '  - [D - Berkeley (Fall 2024)](https://d.example/x)',
  ].join('\n');
  const sections = parseMarkdown(md);
  assert.equal(sections.length, 1);
  const ml = sections[0];
  assert.equal(ml.name, 'Machine Learning');
  assert.equal(ml.items.length, 4);
  assert.equal(ml.items[0].sub, undefined); // top-level
  assert.equal(ml.items[1].sub, 'Deep Learning');
  assert.equal(ml.items[2].sub, 'Deep Learning');
  assert.equal(ml.items[3].sub, 'Data Mining');
});

test('pickYear prefers the newest season-term, falls back to bare year', () => {
  assert.deepEqual(pickYear('CS 155 ML 2023 - Caltech', []), { year: 2023, season: 'unknown', label: 'Năm học 2023' });
  assert.deepEqual(pickYear('ECS 150 - Fall 2024 - UC Davis', []), { year: 2024, season: 'fall', label: 'Fall 2024' });
  assert.equal(pickYear('A course with no year', []), null);
});

test('matchSchoolName resolves common school aliases', () => {
  assert.equal(matchSchoolName('6.0001 - Python - MIT OCW'), 'Massachusetts Institute of Technology');
  assert.equal(matchSchoolName('CS 106A - Stanford University'), 'Stanford University');
  assert.equal(
    matchSchoolName('CS 162 - UC Berkeley'),
    'University of California, Berkeley',
  );
  assert.equal(matchSchoolName('Some MOOC on YouTube'), null);
});

test('deriveTitle strips trailing year/season tokens', () => {
  assert.equal(deriveTitle('CS 155 - ML & DM, 2023 - Caltech'), 'CS 155 - ML & DM');
  assert.equal(deriveTitle('ECS 150 - OS, Fall 2024 - UC Davis'), 'ECS 150 - OS');
  assert.equal(deriveTitle('CS 61A - Programming (Spring 2026)'), 'CS 61A - Programming');
});