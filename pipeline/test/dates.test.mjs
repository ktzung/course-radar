import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateRecency,
  nextSundayMorning,
  parseTermFromUrl,
  parseTerms,
  pickTerm,
  pickTermPair,
  searchTermStrings,
  termLabel,
} from '../lib/dates.mjs';

const now = new Date('2026-10-24T03:00:00Z');

test('parseTerms reads season + year and academic years', () => {
  const spring = parseTerms('CS 61A · Spring 2026');
  assert.equal(spring[0].season, 'spring');
  assert.equal(spring[0].year, 2026);

  const autumn = parseTerms('Autumn 2025 offering');
  assert.equal(autumn[0].season, 'fall');

  const academic = parseTerms('Academic year 2025-2026');
  assert.equal(academic[0].year, 2026);
  assert.equal(academic[0].season, 'unknown');
});

test('parseTermFromUrl understands short codes', () => {
  assert.deepEqual(
    { season: parseTermFromUrl('https://web.mit.edu/6.031/www/sp22/').season, year: parseTermFromUrl('https://web.mit.edu/6.031/www/sp22/').year },
    { season: 'spring', year: 2022 },
  );
  assert.equal(parseTermFromUrl('https://cs.example.edu/courses/cs61a/fa26/').season, 'fall');
  assert.equal(parseTermFromUrl('https://cs.example.edu/courses/cs61a/fa26/').year, 2026);
});

test('pickTerm prefers the term in the title', () => {
  const candidates = parseTerms('Previous offering Fall 2024. Current offering Spring 2026.');
  const picked = pickTerm(candidates, { title: 'CS 101 — Spring 2026' });
  assert.equal(picked.season, 'spring');
  assert.equal(picked.year, 2026);
  assert.equal(termLabel(picked), 'Spring 2026');
});

test('two-year window accepts terms from the start of 2024', () => {
  const recent = evaluateRecency({ term: { season: 'fall', year: 2026 }, now, minTermYear: 2024 });
  assert.equal(recent.recent, true);

  const spring = evaluateRecency({ term: { season: 'spring', year: 2024 }, now, minTermYear: 2024 });
  assert.equal(spring.recent, true);

  const fall24 = evaluateRecency({ term: { season: 'fall', year: 2024 }, now, minTermYear: 2024 });
  assert.equal(fall24.recent, true);

  const beforeWindow = evaluateRecency({ term: { season: 'fall', year: 2023 }, now, minTermYear: 2024 });
  assert.equal(beforeWindow.recent, false);

  const ancient = evaluateRecency({ term: { season: 'spring', year: 2022 }, now, minTermYear: 2024 });
  assert.equal(ancient.recent, false);
});

test('undated pages need a date signal after the two-year cutoff', () => {
  const withDate = evaluateRecency({
    term: null,
    dateModified: '2026-09-01T00:00:00Z',
    now,
    minTermYear: 2024,
  });
  assert.equal(withDate.recent, true);
  assert.equal(withDate.basis, 'dateModified');

  const atCutoff = evaluateRecency({
    term: null,
    lastModified: '2024-01-01T00:00:00Z',
    now,
    minTermYear: 2024,
  });
  assert.equal(atCutoff.recent, true);

  const withOldDate = evaluateRecency({
    term: null,
    lastModified: '2023-12-31T00:00:00Z',
    now,
    minTermYear: 2024,
  });
  assert.equal(withOldDate.recent, false);

  const withUrlYear = evaluateRecency({
    term: null,
    url: 'https://cs.example.edu/courses/2026/web',
    pageText: 'This is the 2026 edition of the course.',
    now,
    minTermYear: 2024,
  });
  assert.equal(withUrlYear.recent, true);
  assert.equal(withUrlYear.basis, 'url-year');
});

test('search terms cover every term in the two-year window', () => {
  const terms = searchTermStrings(now, 2024);
  assert.deepEqual(terms, [
    'Spring 2027',
    'Fall 2026',
    'Spring 2026',
    'Fall 2025',
    'Spring 2025',
    'Fall 2024',
    'Spring 2024',
  ]);

  const pairs = new Set();
  for (let seed = 0; seed < terms.length; seed += 1) {
    pairs.add(pickTermPair(terms, seed).join('|'));
  }
  assert.equal(pairs.size, terms.length);
  for (const term of terms) {
    assert.ok([...pairs].some((pair) => pair.split('|').includes(term)));
  }
});

test('next weekly run is Sunday 06:00 ICT (Saturday 23:00 UTC)', () => {
  const saturdayMorningUtc = new Date('2026-10-24T03:00:00Z');
  const next = nextSundayMorning(saturdayMorningUtc);
  assert.equal(next.toISOString(), '2026-10-24T23:00:00.000Z');

  const afterRun = new Date('2026-10-25T00:30:00Z');
  const following = nextSundayMorning(afterRun);
  assert.equal(following.toISOString(), '2026-10-31T23:00:00.000Z');
});
