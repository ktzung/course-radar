import test from 'node:test';
import assert from 'node:assert/strict';

import { PROVIDERS, detectBoards, fetchBoardJson, htmlToText, slugCandidates } from '../lib/ats.mjs';

const byId = (id) => PROVIDERS.find((provider) => provider.id === id);

test('htmlToText drops markup and keeps words separated', () => {
  const html = '<div><h2>Who we are</h2><p>We ship <b>software</b>.</p><script>var x = "hidden";</script><style>p{color:red}</style><ul><li>Go</li><li>Python</li></ul></div>';
  const text = htmlToText(html);
  assert.match(text, /Who we are/);
  assert.match(text, /We ship software\./);
  assert.doesNotMatch(text, /hidden|color:red/);
  assert.match(text, /Go Python/, 'adjacent list items never merge into one token');
  assert.doesNotMatch(text, /\n/, 'descriptions are stored as a single line');
  assert.equal(htmlToText('a<br/>b<strong>c</strong>'), 'a b c');
});

test('greenhouse payload becomes clean postings', () => {
  const payload = {
    jobs: [
      {
        internal_job_id: 9012,
        title: 'Senior Backend Engineer',
        absolute_url: 'https://boards.greenhouse.io/acme/jobs/9012',
        location: { name: 'Remote — Americas' },
        offices: [{ name: 'Austin, TX' }, { name: 'Remote — Americas' }],
        departments: [{ name: 'Engineering' }, { name: 'Platform' }],
        type: { name: 'Full-time' },
        content: '<p>Build APIs with <a href="https://go.dev/doc">Go</a>.</p>',
        first_published: '2026-11-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
      },
    ],
  };
  const [role] = byId('greenhouse').parse(payload, 'acme');
  assert.equal(role.provider, 'greenhouse');
  assert.equal(role.providerJobId, '9012');
  assert.equal(role.title, 'Senior Backend Engineer');
  assert.equal(role.url, 'https://boards.greenhouse.io/acme/jobs/9012');
  assert.deepEqual(role.locations, ['Remote — Americas', 'Austin, TX'], 'duplicate offices collapse');
  assert.equal(role.department, 'Engineering / Platform');
  assert.equal(role.commitment, 'Full-time');
  assert.match(role.description, /Build APIs with Go\./);
  assert.equal(role.postedAt, '2026-11-01T00:00:00.000Z');
  assert.equal(role.updatedAt, '2026-12-01T00:00:00.000Z');
  assert.equal(role.descriptionLength, role.description.length);
});

test('greenhouse shape without a jobs array is not a board', () => {
  assert.equal(byId('greenhouse').parse({ error: 'nope' }, 'acme'), null);
  assert.equal(byId('greenhouse').parse(undefined, 'acme'), null);
});

test('lever payload maps salary, workplace and hosted URL', () => {
  const payload = [
    {
      id: 'abc-123',
      text: 'Staff Data Scientist',
      hostedUrl: 'https://jobs.lever.co/acme/abc-123',
      categories: { location: 'Remote (global)', department: 'Data', team: 'Insights', commitment: 'Full Time', allLocations: ['Remote (global)', 'Berlin'] },
      salaryRange: { min: 180000, max: 240000, currency: 'USD', period: 'year' },
      workplaceType: 'Remote',
      createdAt: 1764000000000,
      descriptionPlain: 'Own the metrics pipeline.',
      additionalPlain: 'We use Python and dbt.',
    },
  ];
  const [role] = byId('lever').parse(payload, 'acme');
  assert.deepEqual(role.salary, { min: 180000, max: 240000, currency: 'USD', period: 'year', raw: '' });
  assert.equal(role.workplace, 'remote');
  assert.equal(role.remoteRaw, true);
  assert.deepEqual(role.locations, ['Remote (global)', 'Berlin']);
  assert.match(role.description, /metrics pipeline/);
  assert.match(role.description, /Python and dbt/);
  assert.equal(role.postedAt, new Date(1764000000000).toISOString());
});

test('lever text-only salary keeps the raw string without invented numbers', () => {
  const [role] = byId('lever').parse([{ id: 'x', text: 'Engineer', hostedUrl: 'https://jobs.lever.co/acme/x', salaryDescriptionPlain: '$90k – $120k' }], 'acme');
  assert.deepEqual(role.salary, { min: null, max: null, currency: null, period: null, raw: '$90k – $120k' });
});

test('a posting without a title or URL is dropped', () => {
  assert.deepEqual(byId('lever').parse([{ id: 'x', text: '   ', hostedUrl: 'https://jobs.lever.co/acme/x' }], 'acme'), [null]);
});

test('slug candidates prefer the board URL token', () => {
  assert.deepEqual(
    slugCandidates({ name: 'Acme Inc', domain: 'acme.com', careersUrl: 'https://boards.greenhouse.io/acme/jobs' }).slice(0, 2),
    ['acme', 'acme-inc'],
  );
  assert.equal(slugCandidates({ name: 'Globex', domain: 'globex.com', careersUrl: 'https://globex.breezy.hr/' })[0], 'globex');
  assert.equal(slugCandidates({ name: 'Initech', domain: 'initech.com', careersUrl: 'https://jobs.initech.com/careers' })[0], 'initech');
  assert.equal(slugCandidates({ name: 'NoSuchUrl', domain: 'nowhere.dev', careersUrl: 'not a url' })[0], 'nowhere');
});

test('detected boards separate readable APIs from link-only systems', () => {
  const html = `
    <a href="https://boards.greenhouse.io/embed/job_board?for=acme">Greenhouse</a>
    <a href="https://acme.recruitee.com/">Recruitee</a>
    <iframe src="https://jobs.ashbyhq.com/acme-labs"></iframe>`;
  const found = detectBoards(html, 'https://careers.acme.com/jobs');
  const greenhouse = found.find((b) => b.provider === 'greenhouse');
  assert.equal(greenhouse.slug, 'acme', 'the ?for= token is the board, not "job_board"');
  assert.equal(greenhouse.readable, true);
  const recruitee = found.find((b) => b.provider === 'recruitee');
  assert.equal(recruitee.readable, false, 'recruitee is link-only');
  assert.ok(recruitee.url.includes('acme.recruitee.com'));
  assert.ok(found.some((b) => b.provider === 'ashby' && b.slug === 'acme-labs'));
});

test('fetchBoardJson distinguishes an empty board from an unreadable one', async () => {
  const greenhouse = byId('greenhouse');
  const skipped = await fetchBoardJson(greenhouse, 'not a slug!');
  assert.deepEqual(skipped, { ok: false, skipped: true });

  const respond = (init) => async () => ({
    status: init.status ?? 200,
    headers: { get: () => init.contentType ?? 'application/json' },
    json: async () => init.payload,
  });

  const notFound = await fetchBoardJson(greenhouse, 'acme', respond({ status: 404 }));
  assert.equal(notFound.ok, false);
  assert.equal(notFound.status, 404);

  const html = await fetchBoardJson(greenhouse, 'acme', respond({ contentType: 'text/html', payload: {} }));
  assert.equal(html.notJson, 'text/html');

  const shape = await fetchBoardJson(greenhouse, 'acme', respond({ payload: { error: 'board not found' } }));
  assert.equal(shape.badShape, true, 'a 200 with an unusable body must not read as "nobody is hiring"');

  const empty = await fetchBoardJson(greenhouse, 'acme', respond({ payload: { jobs: [] } }));
  assert.equal(empty.empty, true);

  const live = await fetchBoardJson(
    greenhouse,
    'acme',
    respond({ payload: { jobs: [{ id: 1, title: 'Engineer', absolute_url: 'https://boards.greenhouse.io/acme/jobs/1', location: { name: 'Remote' }, content: '<p>x</p>' }] } }),
  );
  assert.equal(live.ok, true);
  assert.equal(live.roles.length, 1);
  assert.equal(live.roles[0].title, 'Engineer');
});

test('fetchBoardJson reports a network failure without throwing', async () => {
  const result = await fetchBoardJson(byId('lever'), 'acme', async () => {
    throw Object.assign(new Error('boom'), { name: 'TypeError', cause: { code: 'ENOTFOUND' } });
  });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'ENOTFOUND');
});
