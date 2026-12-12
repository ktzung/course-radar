import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countItems,
  decodeEntities,
  extractCompanies,
  invalidCompanies,
  parseReadme,
  plainMarkdown,
} from '../lib/awesome.mjs';

const README = [
  '# Awesome Remote Job',
  '',
  '- [Table of Contents](#toc)',
  '',
  '<a name="companies"></a>',
  '## Companies with Remote DNA',
  '',
  '- [Acme Corp](https://acme.example/careers) - Nearly 20% of the eligible workforce works [remotely](https://acme.example/report.pdf).',
  '- [Beta LLC](https//broken.example/) - URL thiếu dấu hai chấm trong nguồn.',
  '- [Gamma](https://gamma.example/jobs) - Dùng **bold** và `code` trong mô tả.',
  '',
  '## Articles & Posts',
  '',
  '- [Why remote works](https://blog.example/why)',
  '- [Second article](https://blog.example/two)',
  '',
].join('\r\n');

test('normalises CRLF so sections with trailing carriage returns still parse', () => {
  const sections = parseReadme(README);
  const titles = sections.map((section) => section.title);
  assert.ok(titles.includes('Companies with Remote DNA'), titles.join('|'));
  assert.ok(titles.includes('Articles & Posts'), titles.join('|'));
  assert.equal(countItems(sections), 5);
});

test('extractCompanies keeps name, careers URL, domain and plain blurb', () => {
  const companies = extractCompanies(parseReadme(README));
  assert.equal(companies.length, 2);
  const acme = companies.find((item) => item.id === 'acme-corp');
  assert.equal(acme.careersUrl, 'https://acme.example/careers');
  assert.equal(acme.domain, 'acme.example');
  assert.equal(acme.blurb, 'Nearly 20% of the eligible workforce works remotely.');
  assert.deepEqual(acme.extraLinks, ['https://acme.example/report.pdf']);
  assert.ok(Number.isInteger(acme.sourceLine));
});

test('a malformed source URL is reported instead of silently dropped', () => {
  const sections = parseReadme(README);
  const companies = extractCompanies(sections);
  assert.equal(companies.length, 2);
  assert.ok(!companies.some((item) => item.id === 'beta-llc'));
  assert.deepEqual(invalidCompanies(sections), [{ name: 'Beta LLC', url: 'https//broken.example/', sourceLine: 9 }]);
});

test('plainMarkdown unwraps links and formatting without dropping words', () => {
  const { text, links } = plainMarkdown('We ship **fast** with [Rails](https://rails.example) and `Sidekiq`.');
  assert.equal(text, 'We ship fast with Rails and Sidekiq.');
  assert.deepEqual(links, ['https://rails.example']);
});

test('decodeEntities restores markdown punctuation', () => {
  assert.equal(decodeEntities('Tom&amp;Jerry &lt;3 &#8212; ok'), 'Tom&Jerry <3 — ok');
});

test('sections without list items are dropped', () => {
  const sections = parseReadme('# Title\n\n## Empty\n\nnothing here\n\n## Filled\n\n- [x](https://x.example)\n');
  assert.deepEqual(sections.map((section) => section.title), ['Filled']);
});
