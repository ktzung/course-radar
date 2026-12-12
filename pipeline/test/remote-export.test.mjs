import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { openCompanyDb } from '../lib/company-db.mjs';
import { buildDatasets } from '../lib/remote-export.mjs';

const NOW = new Date('2026-12-12T02:00:00Z');

function seedDb(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-export-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = openCompanyDb(path.join(dir, 'radar.db'));
  t.after(() => db.close());

  db.upsertCompanies([
    { id: 'acme', name: 'Acme', domain: 'acme.com', careersUrl: 'https://careers.acme.com', blurb: 'Remote-first tools', sourceLine: 10, category: 'Companies with remote DNA', categoryId: 'companies-with-remote-dna' },
    { id: 'silent', name: 'Silent Co', domain: 'silent.dev', careersUrl: 'https://silent.dev/jobs', blurb: '', sourceLine: 11, category: 'Companies with remote DNA', categoryId: 'companies-with-remote-dna' },
    { id: 'pending', name: 'Never Scanned', domain: 'pending.app', careersUrl: 'https://pending.app', blurb: '', sourceLine: 12, category: 'Companies with remote DNA', categoryId: 'companies-with-remote-dna' },
  ]);

  db.setBoard('acme', { provider: 'greenhouse', slug: 'acme', url: 'https://boards.greenhouse.io/acme', fromReadme: true });
  db.setState('acme', 'hiring', '2 tin đang mở trên greenhouse', {
    rolesLive: 2,
    evidence: [{ kind: 'posting', url: 'https://boards.greenhouse.io/acme/jobs/9001', quote: 'Senior Backend Engineer' }],
  });
  db.replacePostings('acme', [
    {
      id: 'acme:9001',
      provider: 'greenhouse',
      title: 'Senior Backend Engineer',
      url: 'https://boards.greenhouse.io/acme/jobs/9001',
      locations: ['Remote — APAC'],
      geoPrimary: 'apac',
      vnFit: 'possible',
      vnReasons: ['địa điểm tin đăng: Remote — APAC'],
      level: 'senior',
      levelBasis: 'title',
      yearsMin: 5,
      family: 'engineering',
      skills: ['golang', 'kubernetes', 'postgres'],
      skillGroups: ['lang', 'infra', 'data'],
      commitment: 'Full-time',
      postedAt: '2026-11-20T00:00:00.000Z',
      salary: { min: 160000, max: 200000, currency: 'USD', period: 'year', raw: '$160k-$200k', source: 'structured' },
      descriptionLength: 4200,
    },
    {
      id: 'acme:9002',
      provider: 'greenhouse',
      title: 'Software Engineering Intern',
      url: 'https://boards.greenhouse.io/acme/jobs/9002',
      locations: ['Anywhere in the world'],
      geoPrimary: 'global',
      vnFit: 'likely',
      vnReasons: ['tin ghi rõ anywhere'],
      level: 'intern',
      levelBasis: 'title',
      family: 'engineering',
      skills: ['python', 'git'],
      skillGroups: ['lang', 'practice'],
      postedAt: null,
      salary: null,
      descriptionLength: 900,
    },
  ]);

  // Rows an earlier run left behind before this company's board went empty.
  db.replacePostings('silent', [
    {
      id: 'silent:1',
      provider: 'lever',
      title: 'Product Designer',
      url: 'https://jobs.lever.co/silent/1',
      level: 'mid',
      family: 'design',
      skills: ['figma'],
      locations: ['Remote'],
      geoPrimary: 'unknown',
      vnFit: 'unknown',
    },
  ]);
  db.setState('silent', 'no_roles', 'bảng greenhouse/silent trả về 0 tin', { rolesLive: 0 });
  return db;
}

test('datasets only cover companies the scanner actually looked at', (t) => {
  const datasets = buildDatasets(seedDb(t), { now: NOW });
  assert.deepEqual(datasets.companies.map((company) => company.id).sort(), ['acme', 'silent']);
  assert.equal(datasets.health.unchecked, 1, 'the unsold/unchecked company is counted but not listed');
  assert.equal(datasets.roles.length, 2);
  const byCount = datasets.companies.find((company) => company.id === 'acme').metrics.topSkills.map((skill) => skill.id);
  assert.deepEqual(new Set(byCount), new Set(['golang', 'git', 'kubernetes', 'postgres', 'python']), 'one entry per distinct skill');
  assert.equal(byCount[0], 'git', 'ties break alphabetically so the order is reproducible');
});

test('roles carry the company context the UI needs to filter', (t) => {
  const datasets = buildDatasets(seedDb(t), { now: NOW });
  const acme = datasets.companies.find((company) => company.id === 'acme');
  assert.deepEqual({ roles: acme.metrics.roles, entry: acme.metrics.entry, vnOpen: acme.metrics.vnOpen, salary: acme.metrics.salary }, { roles: 2, entry: 1, vnOpen: 1, salary: 1 });
  const intern = datasets.roles.find((role) => role.title.includes('Intern'));
  const senior = datasets.roles.find((role) => role.title.includes('Senior'));
  assert.equal(intern.company, 'Acme');
  assert.equal(intern.companyState, 'hiring');
  assert.equal(intern.vnFit, 'likely');
  assert.equal(intern.vnReason, 'tin ghi rõ anywhere');
  assert.equal(intern.salary, null);
  assert.equal(senior.salary.min, 160000);
  assert.equal(senior.yearsMin, 5);
  assert.ok(intern.firstSeen && intern.lastSeen, 'first/last seen come from the database, not the payload');
});

test('skill, family and level facets are built from real postings', (t) => {
  const datasets = buildDatasets(seedDb(t), { now: NOW });
  const kubernetes = datasets.skills.find((skill) => skill.id === 'kubernetes');
  assert.equal(kubernetes.count, 1);
  assert.equal(kubernetes.entryCount, 0, 'a senior-only skill contributes nothing to the entry path');
  assert.deepEqual(kubernetes.levels, { senior: 1 });
  assert.deepEqual(kubernetes.families, { engineering: 1 });
  assert.equal(kubernetes.samples[0].company, 'Acme');

  const python = datasets.skills.find((skill) => skill.id === 'python');
  assert.equal(python.entryCount, 1);
  assert.deepEqual(python.levels, { intern: 1 });

  const engineering = datasets.families.find((family) => family.id === 'engineering');
  assert.equal(engineering.count, 2);
  assert.equal(engineering.companies, 1);
  assert.deepEqual(engineering.levels, { intern: 1, senior: 1 });
  assert.equal(engineering.topSkills.length, 5);

  assert.deepEqual(datasets.levels.map((level) => level.id), ['intern', 'senior'], 'levels follow the career ladder, not the counts');
  assert.equal(datasets.levels[0].label, 'Thực tập');
  assert.equal(datasets.levels[0].companies, 1);

  const lang = datasets.groups.find((group) => group.id === 'lang');
  assert.deepEqual({ count: lang.count, skills: lang.skills, entry: lang.entry }, { count: 2, skills: 2, entry: 1 });
});

test('health block feeds the QA strip on the site', (t) => {
  const datasets = buildDatasets(seedDb(t), { now: NOW });
  assert.equal(datasets.health.hiring, 1);
  assert.equal(datasets.health.noRoles, 1);
  assert.equal(datasets.health.salariesDisclosed, 1);
  assert.equal(datasets.health.vnOpenRoles, 1);
  assert.deepEqual(datasets.health.boardProviders, [{ id: 'greenhouse', count: 1 }]);
  assert.deepEqual(datasets.health.noRolesList.map((row) => row.id), ['silent']);
  assert.equal(datasets.health.deadOrRenamedList.length, 0);
});
