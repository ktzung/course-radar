import fs from 'node:fs';
import path from 'node:path';
import { ROOT, csvEscape, nowIso, writeJson } from './util.mjs';
import { nextSundayMorning } from './dates.mjs';
import { openCompanyDb } from './company-db.mjs';
import { FAMILY_LABELS, LEVEL_LABELS, SKILLS } from './roles.mjs';

const OUT_DIR = path.join(ROOT, 'web/public/remote');
const CSV_DIR = path.join(ROOT, 'data/export');
const LEVEL_ORDER = ['intern', 'new_grad', 'junior', 'mid', 'senior', 'staff', 'principal', 'lead', 'manager', 'director', 'executive', 'unknown'];
const ENTRY_LEVELS = new Set(['intern', 'new_grad', 'junior', 'mid']);
const SKILL_META = new Map(SKILLS.map((skill) => [skill.id, skill]));

function topEntries(map, limit) {
  return [...map.entries()]
    .sort((a, b) => b[1].count - a[1].count || (a[0] < b[0] ? -1 : 1))
    .slice(0, limit)
    .map(([key, value]) => ({ id: key, count: value.count, ...value.meta }));
}

function bump(map, key, meta = {}) {
  const entry = map.get(key) || { count: 0, meta };
  entry.count += 1;
  if (!entry.meta && Object.keys(meta).length) entry.meta = meta;
  map.set(key, entry);
}

function shortList(values, max) {
  return (values || []).slice(0, max);
}

function roleRecord(posting, company) {
  const salary = posting.salary;
  return {
    id: posting.id,
    companyId: company.id,
    company: company.name,
    companyState: company.state,
    title: posting.title,
    url: posting.url,
    provider: posting.provider,
    level: posting.level || 'unknown',
    levelBasis: posting.levelBasis || 'unknown',
    yearsMin: posting.yearsMin,
    family: posting.family || 'other',
    skills: shortList(posting.skills, 14),
    skillGroups: shortList(posting.skillGroups, 8),
    locations: shortList(posting.locations, 4),
    geoPrimary: posting.geoPrimary || 'unknown',
    vnFit: posting.vnFit || 'unknown',
    vnReason: shortList(posting.vnReasons, 1)[0] || null,
    salary: salary
      ? { min: salary.min, max: salary.max, currency: salary.currency, period: salary.period, raw: salary.raw, source: salary.source }
      : null,
    commitment: posting.commitment || null,
    postedAt: posting.postedAt || null,
    firstSeen: posting.firstSeen,
    lastSeen: posting.lastSeen,
    descriptionLength: posting.descriptionLength || 0,
  };
}

export function buildDatasets(db, { now = new Date() } = {}) {
  const companies = db.getCompanies();
  const postingsByCompany = db.postingsByCompany();
  const scanned = companies.filter((company) => company.state !== 'unchecked');
  const rows = [];

  // A company can keep postings from an earlier run while its state says the board is now
  // empty or unreadable; the job list should only contain what we last verified as open.
  for (const company of scanned.filter((item) => item.state === 'hiring')) {
    for (const posting of postingsByCompany.get(company.id) || []) {
      rows.push({ role: roleRecord(posting, company), raw: posting });
    }
  }
  const roles = rows.map((item) => item.role);

  const skillStats = new Map();
  const familyStats = new Map();
  const levelStats = new Map();

  for (const { raw, role } of rows) {
    for (const skillId of raw.skills || []) {
      const meta = SKILL_META.get(skillId);
      if (!meta) continue;
      if (!skillStats.has(skillId)) {
        skillStats.set(skillId, { count: 0, meta: { label: meta.label, group: meta.group, levels: {}, families: {}, entry: 0, samples: [] } });
      }
      const bucket = skillStats.get(skillId);
      bucket.count += 1;
      bucket.meta.levels[role.level] = (bucket.meta.levels[role.level] || 0) + 1;
      bucket.meta.families[role.family] = (bucket.meta.families[role.family] || 0) + 1;
      if (ENTRY_LEVELS.has(role.level)) bucket.meta.entry += 1;
      if (bucket.meta.samples.length < 3) bucket.meta.samples.push({ title: role.title, company: role.company, url: role.url });
    }
    for (const level of [role.level]) {
      if (!levelStats.has(level)) levelStats.set(level, { count: 0, meta: { label: LEVEL_LABELS[level] || level, companies: new Set(), entrySkills: new Map() } });
      const bucket = levelStats.get(level);
      bucket.count += 1;
      bucket.meta.companies.add(role.companyId);
      for (const skillId of raw.skills || []) {
        const seen = bucket.meta.entrySkills.get(skillId) || 0;
        bucket.meta.entrySkills.set(skillId, seen + 1);
      }
    }
    if (!familyStats.has(role.family)) {
      familyStats.set(role.family, { count: 0, meta: { label: FAMILY_LABELS[role.family] || role.family, levels: {}, topSkills: new Map(), companies: new Set() } });
    }
    const family = familyStats.get(role.family);
    family.count += 1;
    family.meta.levels[role.level] = (family.meta.levels[role.level] || 0) + 1;
    family.meta.companies.add(role.companyId);
    for (const skillId of raw.skills || []) {
      const seen = family.meta.topSkills.get(skillId) || 0;
      family.meta.topSkills.set(skillId, seen + 1);
    }
  }

  const skills = [...skillStats.entries()]
    .map(([id, value]) => ({
      id,
      label: value.meta.label,
      group: value.meta.group,
      count: value.count,
      entryCount: value.meta.entry,
      levels: value.meta.levels,
      families: Object.fromEntries(Object.entries(value.meta.families).sort((a, b) => b[1] - a[1]).slice(0, 4)),
      samples: value.meta.samples,
    }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));

  const families = [...familyStats.entries()]
    .map(([id, value]) => ({
      id,
      label: value.meta.label,
      count: value.count,
      companies: value.meta.companies.size,
      levels: Object.fromEntries(LEVEL_ORDER.filter((level) => value.meta.levels[level]).map((level) => [level, value.meta.levels[level]])),
      topSkills: [...value.meta.topSkills.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([id2, count]) => ({ id: id2, label: SKILL_META.get(id2)?.label || id2, group: SKILL_META.get(id2)?.group || 'other', count })),
    }))
    .sort((a, b) => b.count - a.count);

  const levels = LEVEL_ORDER.filter((level) => levelStats.has(level)).map((level) => {
    const value = levelStats.get(level);
    return {
      id: level,
      label: LEVEL_LABELS[level] || level,
      count: value.count,
      companies: value.meta.companies.size,
      topSkills: [...value.meta.entrySkills.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([id, count]) => ({ id, label: SKILL_META.get(id)?.label || id, group: SKILL_META.get(id)?.group || 'other', count })),
    };
  });

  const groupTotals = new Map();
  for (const skill of skills) {
    const key = skill.group || 'other';
    const entry = groupTotals.get(key) || { count: 0, skills: 0, entry: 0 };
    entry.count += skill.count;
    entry.skills += 1;
    entry.entry += skill.entryCount;
    groupTotals.set(key, entry);
  }

  const vnOpen = roles.filter((role) => role.vnFit === 'yes' || role.vnFit === 'likely');
  const salaryRows = roles.filter((role) => role.salary);
  const perCompany = new Map();
  for (const company of scanned) {
    const list = rows.filter((item) => item.role.companyId === company.id);
    perCompany.set(company.id, {
      roles: list.length,
      entry: list.filter((item) => ENTRY_LEVELS.has(item.role.level)).length,
      vnOpen: list.filter((item) => item.role.vnFit === 'yes' || item.role.vnFit === 'likely').length,
      salary: list.filter((item) => item.role.salary).length,
      topSkills: topEntries(list.reduce((map, item) => {
        for (const skillId of item.role.skills) bump(map, skillId, { label: SKILL_META.get(skillId)?.label || skillId, group: SKILL_META.get(skillId)?.group || 'other' });
        return map;
      }, new Map()), 8),
    });
  }

  const companyRecords = scanned.map((company) => ({
    id: company.id,
    name: company.name,
    domain: company.domain,
    careersUrl: company.careersUrl,
    blurb: company.blurb,
    state: company.state,
    stateReason: company.stateReason,
    rolesLive: company.rolesLive,
    board: company.board,
    careersStatus: company.careersStatus,
    careersFinalHost: company.careersFinalHost,
    careersTitle: company.careersTitle,
    evidence: shortList(company.evidence, 3),
    notes: company.notes,
    firstSeen: company.firstSeen,
    lastSeen: company.lastSeen,
    metrics: perCompany.get(company.id) || { roles: 0, entry: 0, vnOpen: 0, salary: 0, topSkills: [] },
  }));

  const health = {
    hiring: companyRecords.filter((company) => company.state === 'hiring').length,
    noRoles: companyRecords.filter((company) => company.state === 'no_roles').length,
    unverifiable: companyRecords.filter((company) => company.state === 'unverifiable').length,
    deadOrRenamed: companyRecords.filter((company) => company.state === 'dead_or_renamed').length,
    unchecked: companies.filter((company) => company.state === 'unchecked').length,
    deadOrRenamedList: companyRecords
      .filter((company) => company.state === 'dead_or_renamed')
      .map((company) => ({ id: company.id, name: company.name, careersUrl: company.careersUrl, finalHost: company.careersFinalHost, reason: company.stateReason, status: company.careersStatus })),
    noRolesList: companyRecords
      .filter((company) => company.state === 'no_roles')
      .map((company) => ({ id: company.id, name: company.name, board: company.board, reason: company.stateReason, lastSeen: company.lastSeen })),
    unverifiableList: companyRecords
      .filter((company) => company.state === 'unverifiable')
      .map((company) => ({ id: company.id, name: company.name, reason: company.stateReason, notes: company.notes, status: company.careersStatus, finalHost: company.careersFinalHost }))
      .slice(0, 120),
    boardProviders: [...companyRecords.reduce((map, company) => {
      if (company.board?.provider) bump(map, company.board.provider);
      return map;
    }, new Map()).entries()].map(([id, value]) => ({ id, count: value.count })).sort((a, b) => b.count - a.count),
    salariesDisclosed: salaryRows.length,
    vnOpenRoles: vnOpen.length,
  };

  return { companies: companyRecords, roles, skills, families, levels, groups: [...groupTotals.entries()].map(([id, value]) => ({ id, ...value })).sort((a, b) => b.count - a.count), health };
}

export function exportRemote(db, { outDir = OUT_DIR, now = new Date() } = {}) {
  const datasets = buildDatasets(db, { now });
  const lastRun = db.getLastRun();
  const scannedCompanies = datasets.companies.length;
  const withBoard = datasets.companies.filter((company) => company.board).length;
  const stats = db.stats();

  const meta = {
    generatedAt: nowIso(now),
    nextUpdateAt: nextSundayMorning(now).toISOString(),
    timezone: 'Asia/Ho_Chi_Minh',
    source: {
      name: 'awesome-remote-job',
      repo: 'https://github.com/lukasz-madon/awesome-remote-job',
      license: 'CC0-1.0',
      listCompanies: Object.values(stats.companies).reduce((total, value) => total + value, 0),
    },
    totals: {
      companies: scannedCompanies,
      verifiedHiring: datasets.health.hiring,
      noRoles: datasets.health.noRoles,
      unverifiable: datasets.health.unverifiable,
      deadOrRenamed: datasets.health.deadOrRenamed,
      roles: datasets.roles.length,
      rolesWithSalary: datasets.health.salariesDisclosed,
      rolesOpenToVn: datasets.health.vnOpenRoles,
      entryRoles: datasets.roles.filter((role) => ENTRY_LEVELS.has(role.level)).length,
      boardsResolved: withBoard,
    },
    facets: {
      levels: datasets.levels.map((level) => ({ id: level.id, label: level.label, count: level.count })),
      families: datasets.families.map((family) => ({ id: family.id, label: family.label, count: family.count })),
      skills: datasets.skills.slice(0, 40).map((skill) => ({ id: skill.id, label: skill.label, group: skill.group, count: skill.count })),
      providers: datasets.health.boardProviders,
    },
    lastRun: lastRun
      ? {
          id: lastRun.id,
          startedAt: lastRun.started_at,
          finishedAt: lastRun.finished_at,
          mode: lastRun.mode,
          companiesSeen: lastRun.companies_seen,
          postingsTotal: lastRun.postings_total,
          postingsNew: lastRun.postings_new,
          postingsGone: lastRun.postings_gone,
          errors: lastRun.errors,
        }
      : null,
    caveats: [
      'Danh sách công ty lấy từ awesome-remote-job (CC0). Trạng thái tuyển dụng lấy từ API công khai của bảng việc làm, kiểm tra tự động.',
      'Tin ở trạng thái "đang tuyển" nghĩa là bảng việc làm của công ty trả về danh sách có tin tại thời điểm quét — không phải cam kết của công ty.',
      'Cột "phù hợp ứng viên Việt Nam" chỉ bật khi tin đăng ghi rõ APAC / anywhere / worldwide; phần lớn tin ghi giới hạn quốc gia nên để "khó" hoặc "không rõ".',
      'Mức lương chỉ hiện khi tin đăng công khai con số; thiếu số liệu nghĩa là công ty không công bố, không phải lương thấp.',
      'Cấp bậc suy từ tiêu đề; nếu tiêu đề im lặng thì dùng số năm kinh nghiệm ghi trong mô tả và đánh dấu nguồn suy đoán.',
    ],
  };

  fs.mkdirSync(outDir, { recursive: true });
  writeJson(path.join(outDir, 'companies.json'), datasets.companies);
  writeJson(path.join(outDir, 'roles.json'), datasets.roles);
  writeJson(path.join(outDir, 'skills.json'), { skills: datasets.skills, families: datasets.families, levels: datasets.levels, groups: datasets.groups });
  writeJson(path.join(outDir, 'health.json'), datasets.health);
  writeJson(path.join(outDir, 'meta.json'), meta);
  writeJson(path.join(ROOT, 'data/last-run-remote.json'), meta);

  const headers = ['company', 'state', 'title', 'level', 'level_basis', 'years_min', 'family', 'skills', 'locations', 'vn_fit', 'salary_min', 'salary_max', 'currency', 'period', 'posted', 'url'];
  const lines = [
    headers.join(','),
    ...datasets.roles.map((role) => [
      role.company,
      role.companyState,
      role.title,
      role.level,
      role.levelBasis,
      role.yearsMin,
      role.family,
      role.skills.join('; '),
      role.locations.join('; '),
      role.vnFit,
      role.salary?.min ?? '',
      role.salary?.max ?? '',
      role.salary?.currency ?? '',
      role.salary?.period ?? '',
      role.postedAt || role.firstSeen,
      role.url,
    ].map(csvEscape).join(',')),
  ];
  fs.mkdirSync(CSV_DIR, { recursive: true });
  fs.writeFileSync(path.join(CSV_DIR, 'remote-roles.csv'), `﻿${lines.join('\n')}\n`);

  const companyLines = [
    ['company', 'domain', 'state', 'roles', 'entry_roles', 'vn_open', 'salary_disclosed', 'board', 'careers_url', 'reason'].join(','),
    ...datasets.companies.map((company) => [
      company.name,
      company.domain,
      company.state,
      company.metrics.roles,
      company.metrics.entry,
      company.metrics.vnOpen,
      company.metrics.salary,
      company.board ? `${company.board.provider}/${company.board.slug}` : '',
      company.careersUrl,
      company.stateReason || '',
    ].map(csvEscape).join(',')),
  ];
  fs.writeFileSync(path.join(CSV_DIR, 'remote-companies.csv'), `﻿${companyLines.join('\n')}\n`);

  return { meta, datasets, files: ['companies.json', 'roles.json', 'skills.json', 'health.json', 'meta.json'] };
}
