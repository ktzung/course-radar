import test from 'node:test';
import assert from 'node:assert/strict';

import { detectExperience, detectFamily, detectGeo, detectSeniority, detectSkills, parseSalaryText, pickSalary } from '../lib/roles.mjs';

test('seniority reads the title before anything else', () => {
  assert.equal(detectSeniority('Software Engineering Intern (Summer 2027)'), 'intern');
  assert.equal(detectSeniority('New Graduate Data Analyst'), 'new_grad');
  assert.equal(detectSeniority('Junior Backend Developer'), 'junior');
  assert.equal(detectSeniority('Senior Frontend Engineer'), 'senior');
  assert.equal(detectSeniority('Staff Platform Engineer'), 'staff');
  assert.equal(detectSeniority('Principal Research Scientist'), 'principal');
  assert.equal(detectSeniority('Engineering Manager, Payments'), 'manager');
  assert.equal(detectSeniority('Director of Infrastructure'), 'director');
  assert.equal(detectSeniority('CTO'), 'executive');
  assert.equal(detectSeniority('Backend Engineer'), 'unknown');
});

test('years of experience fill the gap when the title stays silent', () => {
  assert.deepEqual(detectExperience('You have 5+ years of experience building services.'), { min: 5, max: 5, hint: 'mid' });
  assert.deepEqual(detectExperience('Minimum 8 years in engineering leadership'), { min: 8, max: 8, hint: 'senior' });
  assert.equal(detectExperience('No experience required, we train you'), null);
  assert.equal(detectExperience('Founded in 2019 with 40 people'), null, 'years alone must not be read as seniority');
});

test('job families group titles for the curriculum view', () => {
  assert.equal(detectFamily('Product Designer', ''), 'design');
  assert.equal(detectFamily('Customer Success Manager', 'Support'), 'support');
  assert.equal(detectFamily('Data Scientist', ''), 'data');
  assert.equal(detectFamily('Backend Engineer', 'Platform'), 'engineering');
  assert.equal(detectFamily('Technical Writer', ''), 'content');
  assert.equal(detectFamily('Head of People Ops', 'People & Culture'), 'people');
});

test('skills weigh the title above the prose', () => {
  const [react] = detectSkills('React Developer', '');
  assert.equal(react.id, 'react');
  assert.equal(react.weight, 2);

  const ids = detectSkills('Frontend Developer', 'Requirements: strong React, TypeScript and CSS skills.').map((skill) => skill.id);
  assert.deepEqual(new Set(ids), new Set(['react', 'typescript', 'htmlcss']));
  assert.ok(ids.every((id) => id !== 'java'), 'TypeScript must not imply Java');
});

test('ambiguous technology words only count inside technical context', () => {
  assert.equal(detectSkills('Marketing Lead', 'We will go to market across EMEA in Q3.').some((s) => s.id === 'golang'), false);
  assert.equal(detectSkills('Backend Engineer', 'Our stack: Go, gRPC and Postgres.').some((s) => s.id === 'golang'), true);
  assert.equal(detectSkills('Editor', 'Migrate swiftly to the new CMS.').some((s) => s.id === 'swift'), false);
});

test('salary bands parse from structured text and prose alike', () => {
  assert.deepEqual(parseSalaryText('$120,000 - $150,000 per year'), { min: 120000, max: 150000, currency: 'USD', period: 'year', raw: '$120,000 - $150,000' });
  assert.equal(parseSalaryText('Base salary range: 80-100k').min, 80000, 'a scale written once applies to both ends');
  assert.equal(parseSalaryText('€70,000-90,000').currency, 'EUR');
  assert.equal(parseSalaryText('$75 - $120 /hr').period, 'hour');
});

test('salary parsing refuses prose and year ranges', () => {
  for (const text of ['@command', 'Work 1-2 pumps per week', '3-5 days/week on-site', 'Founded 2019 to 2021 growth', 'Level 3-4 engineer']) {
    assert.equal(parseSalaryText(text), null, `${text} is not a salary`);
  }
});

test('structured salary wins over prose and carries its source', () => {
  const posting = {
    title: 'Engineer',
    description: 'Compensation: $120,000 - $150,000 per year',
    salary: { min: 130000, max: 160000, currency: 'USD', period: 'year', raw: '$130k-$160k' },
  };
  const picked = pickSalary(posting);
  assert.equal(picked.source, 'structured');
  assert.equal(picked.min, 130000);

  const fromText = pickSalary({ title: 'Engineer', description: 'Compensation: $120,000 - $150,000 per year', salary: null });
  assert.equal(fromText.source, 'text');
  assert.equal(fromText.min, 120000);

  assert.equal(pickSalary({ title: 'Engineer', description: 'Competitive pay', salary: null }), null);
});

test('geo rules grade how open a role is to a Vietnamese applicant', () => {
  const us = detectGeo({ locations: ['Remote — US only'], department: '' }, '');
  assert.equal(us.vnFit, 'unlikely');
  assert.equal(us.primary, 'americas');

  const anywhere = detectGeo({ locations: ['Anywhere in the world'], department: '' }, '');
  assert.equal(anywhere.vnFit, 'likely');
  assert.ok(anywhere.scopes.includes('global'));

  const apac = detectGeo({ locations: ['APAC timezones'], department: '' }, '');
  assert.equal(apac.vnFit, 'possible');

  const berlin = detectGeo({ locations: ['Berlin, Germany (onsite)'], department: '' }, '');
  assert.equal(berlin.vnFit, 'unlikely');
  assert.equal(berlin.primary, 'emea');

  const silent = detectGeo({ locations: [], department: '' }, 'Our team is in Hà Nội and Singapore.');
  assert.equal(silent.vnFit, 'yes');
  assert.match(silent.reasons.join(' '), /độ tin thấp/, 'company-level guesses are labelled as guesses');

  const unknown = detectGeo({ locations: ['Remote'], department: '' }, '');
  assert.equal(unknown.vnFit, 'unknown');
});

test('department heads outrank the year-count fallback', () => {
  assert.equal(detectSeniority('Head of People - AI Platform (Mexico City)'), 'director');
  assert.equal(detectSeniority('Head of Customer Success'), 'director');
  assert.equal(detectSeniority('Chief of Staff, Engineering'), 'staff', 'chief of staff is not a department head');
});

test('accessibility needs a technical window, not an equal-opportunity paragraph', () => {
  const boilerplate = detectSkills(
    'Customer Success Manager',
    'We keep our workplace accessible to everyone and follow a reasonable accommodation policy.',
  );
  assert.ok(!boilerplate.some((skill) => skill.id === 'a11y'), 'prose about accommodation is not an accessibility skill');

  const real = detectSkills('Frontend Engineer', 'Own accessibility work across our front-end stack, React and WCAG.');
  assert.ok(real.some((skill) => skill.id === 'a11y'));
});
