import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatNumber, formatDate, relativeTime } from '../lib/format';
import { applyTheme as applySharedTheme, loadTheme } from '../lib/data';

type Tab = 'jobs' | 'companies' | 'skills' | 'audit';

interface Evidence {
  kind: string;
  url: string;
  quote: string;
}

interface SkillRef {
  id: string;
  label: string;
  group: string;
  count: number;
}

interface Company {
  id: string;
  name: string;
  domain: string;
  careersUrl: string;
  blurb: string | null;
  state: string;
  stateReason: string | null;
  rolesLive: number;
  board: { provider: string; slug: string; url: string } | null;
  careersStatus: number | null;
  careersFinalHost: string | null;
  careersTitle: string | null;
  evidence: Evidence[];
  notes: string | null;
  firstSeen: string;
  lastSeen: string;
  metrics: { roles: number; entry: number; vnOpen: number; salary: number; topSkills: SkillRef[] };
}

interface Salary {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: string | null;
  raw: string | null;
  source: string | null;
}

interface Role {
  id: string;
  companyId: string;
  company: string;
  companyState: string;
  title: string;
  url: string;
  provider: string | null;
  level: string;
  levelBasis: string;
  yearsMin: number | null;
  family: string;
  skills: string[];
  skillGroups: string[];
  locations: string[];
  geoPrimary: string;
  vnFit: string;
  vnReason: string | null;
  salary: Salary | null;
  commitment: string | null;
  postedAt: string | null;
  firstSeen: string;
  lastSeen: string;
  descriptionLength: number;
}

interface Skill extends SkillRef {
  entryCount: number;
  levels: Record<string, number>;
  families: Record<string, number>;
  samples: { title: string; company: string; url: string }[];
}

interface Family {
  id: string;
  label: string;
  count: number;
  companies: number;
  levels: Record<string, number>;
  topSkills: SkillRef[];
}

interface LevelFacet {
  id: string;
  label: string;
  count: number;
  companies: number;
  topSkills: SkillRef[];
}

interface SkillsFile {
  skills: Skill[];
  families: Family[];
  levels: LevelFacet[];
  groups: { id: string; count: number; skills: number; entry: number }[];
}

interface Health {
  hiring: number;
  noRoles: number;
  unverifiable: number;
  deadOrRenamed: number;
  unchecked: number;
  deadOrRenamedList: { id: string; name: string; careersUrl: string; finalHost: string | null; reason: string | null; status: number | null }[];
  noRolesList: { id: string; name: string; board: Company['board']; reason: string | null; lastSeen: string }[];
  unverifiableList: { id: string; name: string; reason: string | null; notes: string | null; status: number | null; finalHost: string | null }[];
  boardProviders: { id: string; count: number }[];
  salariesDisclosed: number;
  vnOpenRoles: number;
}

interface Meta {
  generatedAt: string;
  nextUpdateAt: string;
  timezone: string;
  source: { name: string; repo: string; license: string; listCompanies: number };
  totals: Record<string, number>;
  facets: {
    levels: { id: string; label: string; count: number }[];
    families: { id: string; label: string; count: number }[];
    skills: { id: string; label: string; group: string; count: number }[];
    providers: { id: string; count: number }[];
  };
  lastRun: { id: string; startedAt: string; finishedAt: string; mode: string; companiesSeen: number; postingsTotal: number; postingsNew: number; postingsGone: number; errors: number } | null;
  caveats: string[];
}

interface Dataset {
  companies: Company[];
  roles: Role[];
  skills: SkillsFile;
  health: Health;
  meta: Meta;
}

const BASE = typeof import.meta.env?.BASE_URL === 'string' ? import.meta.env.BASE_URL : './';
const LEVEL_ORDER = ['intern', 'new_grad', 'junior', 'mid', 'senior', 'staff', 'principal', 'lead', 'manager', 'director', 'executive', 'unknown'];
const ENTRY_LEVELS = new Set(['intern', 'new_grad', 'junior', 'mid']);
const VN_LABELS: Record<string, string> = { yes: 'Mở cho Việt Nam', likely: 'Khả năng cao', possible: 'Có thể', unlikely: 'Khó', unknown: 'Chưa rõ' };
const STATE_LABELS: Record<string, string> = { hiring: 'Đang tuyển', no_roles: 'Đang trống', unverifiable: 'Không kiểm chứng được', dead_or_renamed: 'Trang chết/đổi tên', unchecked: 'Chưa kiểm' };
const GROUP_LABELS: Record<string, string> = { lang: 'Ngôn ngữ', frontend: 'Frontend', backend: 'Backend', mobile: 'Mobile', data: 'Dữ liệu', ai: 'AI/ML', infra: 'Hạ tầng', practice: 'Kỹ năng nghề', design: 'Thiết kế', domain: 'Lĩnh vực', soft: 'Kỹ năng mềm', other: 'Khác' };
const PAGE = 40;

async function getJson<T>(file: string): Promise<T> {
  const response = await fetch(`${BASE}remote/${file}`, { cache: 'no-store' });
  if (!response.ok) throw new Error(`${file} → HTTP ${response.status}`);
  return (await response.json()) as T;
}

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function salaryValue(role: Role): number {
  return role.salary?.max ?? role.salary?.min ?? 0;
}

function formatSalary(salary: Salary | null): string {
  if (!salary) return '';
  if (salary.min == null && salary.max == null) return salary.raw || '';
  const money = (value: number | null) => (value == null ? '' : formatNumber(value));
  const unit = salary.currency || '';
  const tail = salary.period === 'hour' ? '/giờ' : salary.period ? '/năm' : '';
  const range = [money(salary.min), money(salary.max)].filter(Boolean).join(' – ');
  return `${range} ${unit}${tail}`.trim();
}

function applyTheme(theme: 'light' | 'dark') {
  applySharedTheme(theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute('content', theme === 'dark' ? '#0e1412' : '#f5f2e9');
}

export function RemoteApp() {
  const [data, setData] = useState<Dataset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('jobs');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [q, setQ] = useState('');
  const [levels, setLevels] = useState<string[]>([]);
  const [families, setFamilies] = useState<string[]>([]);
  const [skills, setSkills] = useState<string[]>([]);
  const [vn, setVn] = useState<string[]>([]);
  const [salaryOnly, setSalaryOnly] = useState(false);
  const [entryOnly, setEntryOnly] = useState(false);
  const [sort, setSort] = useState<'recent' | 'salary' | 'company'>('recent');
  const [visible, setVisible] = useState(PAGE);
  const [openRole, setOpenRole] = useState<string | null>(null);
  const [openCompany, setOpenCompany] = useState<string | null>(null);

  useEffect(() => {
    const saved = loadTheme();
    setTheme(saved);
    applyTheme(saved);
    Promise.all([
      getJson<Company[]>('companies.json'),
      getJson<Role[]>('roles.json'),
      getJson<SkillsFile>('skills.json'),
      getJson<Health>('health.json'),
      getJson<Meta>('meta.json'),
    ])
      .then(([companies, roles, skillsFile, health, meta]) => setData({ companies, roles, skills: skillsFile, health, meta }))
      .catch((loadError: unknown) => setError(String((loadError as Error)?.message || loadError)));
  }, []);

  const skillLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const skill of data?.skills.skills || []) map.set(skill.id, skill.label);
    for (const skill of data?.meta.facets.skills || []) map.set(skill.id, skill.label);
    return map;
  }, [data]);

  const familyLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const family of data?.skills.families || []) map.set(family.id, family.label);
    return map;
  }, [data]);

  const levelLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const level of data?.meta.facets.levels || []) map.set(level.id, level.label);
    return map;
  }, [data]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    const rows = data.roles.filter((role) => {
      if (levels.length && !levels.includes(role.level)) return false;
      if (families.length && !families.includes(role.family)) return false;
      if (vn.length && !vn.includes(role.vnFit)) return false;
      if (skills.length && !skills.every((id) => role.skills.includes(id))) return false;
      if (salaryOnly && !role.salary) return false;
      if (entryOnly && !ENTRY_LEVELS.has(role.level)) return false;
      if (!needle) return true;
      const hay = [
        role.title,
        role.company,
        role.locations.join(' '),
        role.skills.map((id) => skillLabels.get(id) || id).join(' '),
        role.salary?.raw || '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(needle);
    });
    return rows.sort((a, b) => {
      if (sort === 'salary') return salaryValue(b) - salaryValue(a) || a.company.localeCompare(b.company);
      if (sort === 'company') return a.company.localeCompare(b.company) || a.title.localeCompare(b.title);
      const at = (role: Role) => new Date(role.postedAt || role.firstSeen || 0).getTime();
      return at(b) - at(a);
    });
  }, [data, q, levels, families, skills, vn, salaryOnly, entryOnly, sort, skillLabels]);

  const resetFilters = useCallback(() => {
    setQ('');
    setLevels([]);
    setFamilies([]);
    setSkills([]);
    setVn([]);
    setSalaryOnly(false);
    setEntryOnly(false);
    setVisible(PAGE);
  }, []);

  const exportCsv = useCallback(() => {
    const headers = ['company', 'title', 'level', 'family', 'skills', 'locations', 'vn_fit', 'salary_min', 'salary_max', 'currency', 'period', 'posted', 'url'];
    const esc = (value: unknown) => {
      const text = value == null ? '' : String(value);
      return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = filtered.map((role) =>
      [
        role.company,
        role.title,
        levelLabels.get(role.level) || role.level,
        familyLabels.get(role.family) || role.family,
        role.skills.map((id) => skillLabels.get(id) || id).join('; '),
        role.locations.join('; '),
        VN_LABELS[role.vnFit] || role.vnFit,
        role.salary?.min ?? '',
        role.salary?.max ?? '',
        role.salary?.currency ?? '',
        role.salary?.period ?? '',
        role.postedAt || role.firstSeen,
        role.url,
      ]
        .map(esc)
        .join(','),
    );
    const blob = new Blob([`${['\ufeff', headers.join(','), ...lines].join('\n')}\n`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'viec-remote.csv';
    link.click();
    URL.revokeObjectURL(url);
  }, [filtered, levelLabels, familyLabels, skillLabels]);

  if (error) {
    return (
      <main className="wrap">
        <div className="error-state">
          <p>Chưa đọc được dữ liệu: {error}</p>
          <p className="rr-note">Chạy <code>node pipeline/scan-companies.mjs</code> rồi <code>node pipeline/export-companies.mjs</code> để tạo lại <code>web/public/remote/</code>.</p>
        </div>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="wrap">
        <p className="loading-label">Đang tải dữ liệu đã kiểm chứng…</p>
      </main>
    );
  }

  const { companies, roles, skills: skillData, health, meta } = data;
  const totals = meta.totals;
  const shown = filtered.slice(0, visible);
  const activeFilters = levels.length + families.length + skills.length + vn.length + (salaryOnly ? 1 : 0) + (entryOnly ? 1 : 0) + (q ? 1 : 0);

  return (
    <div className="app">
      <header className="wrap rr-top">
        <a className="brand" href={`${BASE}remote.html`}>
          <span className="brand-mark" aria-hidden="true">◎</span>
          <span>Việc remote · đã kiểm chứng</span>
        </a>
        <nav>
          <a className="btn btn-ghost btn-sm" href={`${BASE}index.html`}>Radar môn học</a>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              const next = theme === 'dark' ? 'light' : 'dark';
              setTheme(next);
              applyTheme(next);
            }}
          >
            {theme === 'dark' ? 'Sáng' : 'Tối'}
          </button>
        </nav>
      </header>

      <main className="wrap">
        <section className="hero">
          <div className="hero-inner">
            <div className="hero-copy">
              <p className="eyebrow">Danh mục {formatNumber(totals.companies)} công ty remote-first</p>
              <h1>Công ty remote nào <span className="accent-word">đang thật sự tuyển</span>?</h1>
              <p className="lede">
                Danh sách lấy từ awesome-remote-job, nhưng trạng thái tuyển dụng thì tự kiểm tra: đọc bảng việc làm công khai
                (Greenhouse, Lever, Ashby, Workable, Breezy) của từng công ty và ghi lại bằng chứng. {formatNumber(totals.verifiedHiring)} công ty
                đang mở {formatNumber(totals.roles)} tin, trong đó {formatNumber(totals.entryRoles)} tin cho cấp thực tập đến mid.
              </p>
              <div className="hero-actions">
                <button className="btn btn-primary" onClick={() => setTab('jobs')}>Xem tin tuyển dụng</button>
                <button className="btn btn-ghost" onClick={() => setTab('skills')}>Thiếu kỹ năng gì?</button>
                <span className="mode-chip mode-live">Kiểm tra tự động, không phải cam kết của công ty</span>
              </div>
            </div>
          </div>
        </section>

        <section className="rr-stats">
          <div className="rr-stat">
            <b>{formatNumber(health.hiring)}</b>
            <span>công ty đang mở tin ({formatNumber(totals.companies)} đã kiểm)</span>
          </div>
          <div className="rr-stat">
            <b>{formatNumber(totals.roles)}</b>
            <span>tin tuyển dụng đang đọc được</span>
          </div>
          <div className="rr-stat">
            <b>{formatNumber(health.vnOpenRoles)}</b>
            <span>tin ghi rõ anywhere / APAC / toàn cầu</span>
          </div>
          <div className="rr-stat">
            <b>{formatNumber(health.salariesDisclosed)}</b>
            <span>tin công khai mức lương</span>
          </div>
          <div className="rr-stat">
            <b>{formatNumber(health.unverifiable)}</b>
            <span>không kiểm chứng được (bảng riêng, chặn bot)</span>
          </div>
        </section>

        <nav className="rr-tabs">
          {(
            [
              ['jobs', `Tin tuyển dụng (${formatNumber(roles.length)})`],
              ['companies', `Công ty (${formatNumber(companies.length)})`],
              ['skills', 'Kỹ năng & cấp bậc'],
              ['audit', 'Nguồn & kiểm chứng'],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button key={id} className={`nav-btn${tab === id ? ' is-active' : ''}`} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </nav>

        {tab === 'jobs' && (
          <div className="rr-layout">
            <aside className="rr-side">
              <section className="panel">
                <div className="panel-head">
                  <h3>Tìm nhanh</h3>
                </div>
                <input
                  className="search"
                  type="search"
                  placeholder="chức danh, công ty, kỹ năng, địa điểm…"
                  value={q}
                  onChange={(event) => {
                    setQ(event.target.value);
                    setVisible(PAGE);
                  }}
                />
              </section>

              <section className="panel">
                <div className="panel-head">
                  <h3>Cấp bậc</h3>
                </div>
                <div className="chips">
                  {(meta.facets.levels.length ? meta.facets.levels : LEVEL_ORDER.map((id) => ({ id, label: levelLabels.get(id) || id, count: 0 }))).map((level) => (
                    <button key={level.id} className={`filter-chip${levels.includes(level.id) ? ' active-chip' : ''}`} onClick={() => { setLevels(toggle(levels, level.id)); setVisible(PAGE); }}>
                      <span className="filter-chip-label">{level.label}</span>
                      <span className="filter-chip-count">{formatNumber(level.count)}</span>
                    </button>
                  ))}
                </div>
                <label className="check-list">
                  <input type="checkbox" checked={entryOnly} onChange={() => { setEntryOnly(!entryOnly); setVisible(PAGE); }} />
                  Chỉ cấp thực tập – mid
                </label>
              </section>

              <section className="panel">
                <div className="panel-head">
                  <h3>Ngành</h3>
                </div>
                <div className="chips">
                  {meta.facets.families.map((family) => (
                    <button key={family.id} className={`filter-chip${families.includes(family.id) ? ' active-chip' : ''}`} onClick={() => { setFamilies(toggle(families, family.id)); setVisible(PAGE); }}>
                      <span className="filter-chip-label">{family.label}</span>
                      <span className="filter-chip-count">{formatNumber(family.count)}</span>
                    </button>
                  ))}
                </div>
              </section>

              <section className="panel">
                <div className="panel-head">
                  <h3>Mở cho ứng viên Việt Nam</h3>
                </div>
                <div className="chips">
                  {['yes', 'likely', 'possible', 'unlikely', 'unknown'].map((value) => (
                    <button key={value} className={`filter-chip${vn.includes(value) ? ' active-chip' : ''}`} onClick={() => { setVn(toggle(vn, value)); setVisible(PAGE); }}>
                      <span className="filter-chip-label">{VN_LABELS[value]}</span>
                    </button>
                  ))}
                </div>
                <label className="check-list">
                  <input type="checkbox" checked={salaryOnly} onChange={() => { setSalaryOnly(!salaryOnly); setVisible(PAGE); }} />
                  Chỉ tin công khai lương
                </label>
              </section>

              <section className="panel">
                <div className="panel-head">
                  <h3>Kỹ năng đang tìm nhiều</h3>
                </div>
                <div className="chips">
                  {meta.facets.skills.slice(0, 24).map((skill) => (
                    <button key={skill.id} className={`filter-chip${skills.includes(skill.id) ? ' active-chip' : ''}`} onClick={() => { setSkills(toggle(skills, skill.id)); setVisible(PAGE); }}>
                      <span className="filter-chip-label">{skill.label}</span>
                      <span className="filter-chip-count">{formatNumber(skill.count)}</span>
                    </button>
                  ))}
                </div>
              </section>

              {activeFilters > 0 && (
                <button className="btn btn-ghost btn-sm" onClick={resetFilters}>
                  Xoá {activeFilters} bộ lọc
                </button>
              )}
            </aside>

            <section className="rr-results">
              <div className="rr-results-head">
                <p className="page-sub">
                  {formatNumber(filtered.length)} / {formatNumber(roles.length)} tin khớp bộ lọc
                </p>
                <div className="chips">
                  <button className={`chip${sort === 'recent' ? ' active-chip' : ''}`} onClick={() => setSort('recent')}>Mới nhất</button>
                  <button className={`chip${sort === 'salary' ? ' active-chip' : ''}`} onClick={() => setSort('salary')}>Lương cao nhất</button>
                  <button className={`chip${sort === 'company' ? ' active-chip' : ''}`} onClick={() => setSort('company')}>Theo công ty</button>
                  <button className="chip" onClick={exportCsv}>Tải CSV</button>
                </div>
              </div>

              {shown.length === 0 && <p className="rr-empty">Không có tin nào khớp. Bỏ bớt bộ lọc hoặc thử từ khoá khác.</p>}

              {shown.map((role) => {
                const expanded = openRole === role.id;
                return (
                  <article className="rr-role" key={role.id}>
                    <div className="rr-role-top">
                      <div>
                        <a className="rr-title" href={role.url} target="_blank" rel="noreferrer noopener">
                          {role.title}
                        </a>
                        <div className="rr-role-meta">
                          <span>
                            <b>{role.company}</b>
                          </span>
                          <span>{role.locations.join(' · ') || 'không ghi địa điểm'}</span>
                          {role.commitment && <span>{role.commitment}</span>}
                          {role.postedAt && <span>{formatDate(role.postedAt)}</span>}
                        </div>
                      </div>
                      <div className="chips">
                        <span className="level-pill">{levelLabels.get(role.level) || role.level}</span>
                        <span className="rr-vnfit" data-vn={role.vnFit}>{VN_LABELS[role.vnFit] || role.vnFit}</span>
                      </div>
                    </div>

                    <div className="chips chip-sm">
                      {role.skills.slice(0, 10).map((id) => (
                        <button key={id} className="chip chip-sm" onClick={() => { setSkills(toggle(skills, id)); setVisible(PAGE); }}>
                          {skillLabels.get(id) || id}
                        </button>
                      ))}
                    </div>

                    <div className="rr-role-meta">
                      {role.salary && <span className="rr-salary">{formatSalary(role.salary)}</span>}
                      <span>{familyLabels.get(role.family) || role.family}</span>
                      {role.yearsMin != null && <span>cần từ {role.yearsMin} năm</span>}
                      <button className="btn btn-ghost btn-sm" onClick={() => setOpenRole(expanded ? null : role.id)}>
                        {expanded ? 'Ẩn' : 'Chi tiết kiểm chứng'}
                      </button>
                    </div>

                    {expanded && (
                      <div className="rr-detail">
                        <dl className="rr-kv">
                          <dt>Nguồn tin</dt>
                          <dd>
                            {role.provider || 'không rõ'} ·{' '}
                            <a href={role.url} target="_blank" rel="noreferrer noopener">mở tin gốc</a>
                          </dd>
                          <dt>Cấp bậc suy từ</dt>
                          <dd>
                            {role.levelBasis === 'title' ? 'tiêu đề tin đăng' : role.levelBasis === 'years' ? `số năm ghi trong mô tả (${role.yearsMin ?? '?'}+)` : 'chưa có dấu hiệu'}
                          </dd>
                          <dt>Đánh giá cho VN</dt>
                          <dd>{role.vnReason || 'tin không ghi phạm vi địa lý'}</dd>
                          <dt>Thấy lần đầu / cuối</dt>
                          <dd>
                            {formatDate(role.firstSeen)} · {relativeTime(role.lastSeen)}
                          </dd>
                          <dt>Độ dài mô tả</dt>
                          <dd>{formatNumber(role.descriptionLength)} ký tự</dd>
                        </dl>
                      </div>
                    )}
                  </article>
                );
              })}

              {visible < filtered.length && (
                <button className="btn btn-ghost load-more" onClick={() => setVisible(visible + PAGE)}>
                  Xem thêm {Math.min(PAGE, filtered.length - visible)} tin
                </button>
              )}
            </section>
          </div>
        )}

        {tab === 'companies' && (
          <section className="rr-results">
            <p className="page-sub">
              Trạng thái do máy kiểm tra tại lần quét {formatDate(meta.generatedAt)}.{" "}
              {formatNumber(health.hiring)} đang tuyển · {formatNumber(health.noRoles)} đang trống ·{' '}
              {formatNumber(health.unverifiable)} không đọc được · {formatNumber(health.deadOrRenamed)} chết/đổi tên
            </p>
            <table className="rr-table">
              <thead>
                <tr>
                  <th>Công ty</th>
                  <th>Trạng thái</th>
                  <th className="rr-num">Tin</th>
                  <th className="rr-num">Cấp đầu</th>
                  <th className="rr-num">Mở cho VN</th>
                  <th>Bảng việc làm</th>
                  <th>Kỹ năng tìm nhiều</th>
                </tr>
              </thead>
              <tbody>
                {companies.map((company) => {
                  const expanded = openCompany === company.id;
                  return (
                    <tr key={company.id} onClick={() => setOpenCompany(expanded ? null : company.id)} style={{ cursor: 'pointer' }}>
                      <td>
                        <a className="rr-title" href={company.careersUrl} target="_blank" rel="noreferrer noopener" onClick={(event) => event.stopPropagation()}>
                          {company.name}
                        </a>
                        <div className="rr-note">{company.domain}</div>
                        {expanded && (
                          <div className="rr-detail" style={{ marginTop: 8 }} onClick={(event) => event.stopPropagation()}>
                            {company.blurb && <p>{company.blurb}</p>}
                            <dl className="rr-kv">
                              <dt>Lý do trạng thái</dt>
                              <dd>{company.stateReason || '—'}</dd>
                              {company.notes && (
                                <>
                                  <dt>Ghi chú</dt>
                                  <dd>{company.notes}</dd>
                                </>
                              )}
                              {company.careersFinalHost && (
                                <>
                                  <dt>Trang tuyển dụng chuyển đến</dt>
                                  <dd>
                                    {company.careersFinalHost} (HTTP {company.careersStatus ?? '?'})
                                  </dd>
                                </>
                              )}
                              <dt>Thấy lần cuối</dt>
                              <dd>{formatDate(company.lastSeen)}</dd>
                              {company.evidence.length > 0 && (
                                <>
                                  <dt>Bằng chứng</dt>
                                  <dd>
                                    {company.evidence.map((item, index) => (
                                      <div key={`${item.url}-${index}`}>
                                        <a href={item.url} target="_blank" rel="noreferrer noopener">{item.quote || item.kind}</a>
                                      </div>
                                    ))}
                                  </dd>
                                </>
                              )}
                            </dl>
                          </div>
                        )}
                      </td>
                      <td>
                        <span className="rr-state" data-state={company.state}>{STATE_LABELS[company.state] || company.state}</span>
                      </td>
                      <td className="rr-num">{formatNumber(company.metrics.roles)}</td>
                      <td className="rr-num">{formatNumber(company.metrics.entry)}</td>
                      <td className="rr-num">{formatNumber(company.metrics.vnOpen)}</td>
                      <td>
                        {company.board ? (
                          <a href={company.board.url} target="_blank" rel="noreferrer noopener">
                            {company.board.provider}
                          </a>
                        ) : (
                          <span className="rr-note">không đọc được</span>
                        )}
                      </td>
                      <td>
                        <div className="chips chip-sm">
                          {company.metrics.topSkills.slice(0, 5).map((skill) => (
                            <span className="chip chip-sm" key={skill.id}>{skill.label}</span>
                          ))}
                          {!company.metrics.topSkills.length && <span className="rr-note">—</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}

        {tab === 'skills' && (
          <section className="rr-results">
            <p className="page-sub">Xếp theo số tin đang mở thật, không phải theo dự đoán thị trường.</p>

            <div className="panel">
              <div className="panel-head">
                <h3>Kỹ năng xuất hiện nhiều nhất</h3>
                <span className="rr-note">bấm để lọc tin theo kỹ năng</span>
              </div>
              <div className="rr-bars">
                {skillData.skills.slice(0, 24).map((skill) => (
                  <div className="rr-bar" key={skill.id}>
                    <button className="rr-bar-name" onClick={() => { setSkills(toggle(skills, skill.id)); setTab('jobs'); setVisible(PAGE); }}>
                      {skill.label}
                      <span className="rr-group">{GROUP_LABELS[skill.group] || skill.group}</span>
                    </button>
                    <div className="rr-bar-track">
                      <div className="rr-bar-fill" style={{ width: `${Math.max(3, (skill.count / (skillData.skills[0]?.count || 1)) * 100)}%` }} />
                    </div>
                    <b>{formatNumber(skill.count)}</b>
                  </div>
                ))}
              </div>
            </div>

            <div className="panel">
              <div className="panel-head">
                <h3>Theo nhóm kỹ năng</h3>
              </div>
              <div className="rr-bars">
                {skillData.groups.map((group) => (
                  <div className="rr-bar" key={group.id}>
                    <span className="rr-bar-name">{GROUP_LABELS[group.id] || group.id}</span>
                    <div className="rr-bar-track">
                      <div className="rr-bar-fill" style={{ width: `${Math.max(3, (group.count / (skillData.groups[0]?.count || 1)) * 100)}%` }} />
                    </div>
                    <b>{formatNumber(group.count)}</b>
                  </div>
                ))}
              </div>
              <p className="rr-note">Số tin chứa ít nhất một kỹ năng của nhóm; một tin có thể thuộc nhiều nhóm.</p>
            </div>

            <div className="panel">
              <div className="panel-head">
                <h3>Cấp bậc → kỹ năng cần</h3>
                <span className="rr-note">{formatNumber(skillData.levels.reduce((total, level) => total + level.count, 0))} tin đã gán cấp</span>
              </div>
              {skillData.levels.map((level) => (
                <div key={level.id} style={{ marginTop: 12 }}>
                  <div className="rr-list-row">
                    <strong>{level.label}</strong>
                    <span className="rr-note">
                      {formatNumber(level.count)} tin · {formatNumber(level.companies)} công ty
                    </span>
                  </div>
                  <div className="chips chip-sm">
                    {level.topSkills.slice(0, 10).map((skill) => (
                      <button className="chip chip-sm" key={skill.id} onClick={() => { setSkills([skill.id]); setLevels([level.id]); setTab('jobs'); setVisible(PAGE); }}>
                        {skill.label} · {formatNumber(skill.count)}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="panel">
              <div className="panel-head">
                <h3>Ngành nghề</h3>
              </div>
              {skillData.families.map((family) => (
                <div key={family.id} style={{ marginTop: 12 }}>
                  <div className="rr-list-row">
                    <strong>{family.label}</strong>
                    <span className="rr-note">
                      {formatNumber(family.count)} tin · {formatNumber(family.companies)} công ty
                    </span>
                  </div>
                  <div className="chips chip-sm">
                    {family.topSkills.slice(0, 12).map((skill) => (
                      <span className="chip chip-sm" key={skill.id}>
                        {skill.label} · {formatNumber(skill.count)}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === 'audit' && (
          <section className="rr-results">
            <div className="panel">
              <div className="panel-head">
                <h3>Dữ liệu này đến từ đâu</h3>
              </div>
              <dl className="rr-kv">
                <dt>Danh sách công ty</dt>
                <dd>
                  <a href={meta.source.repo} target="_blank" rel="noreferrer noopener">{meta.source.name}</a> ({meta.source.license}) —{' '}
                  {formatNumber(meta.source.listCompanies)} mục trong README
                </dd>
                <dt>Trạng thái tuyển dụng</dt>
                <dd>API công khai của bảng việc làm từng công ty; chỉ đọc trang công khai, tôn trọng robots.txt, giới hạn tốc độ theo tên miền.</dd>
                <dt>Lần quét gần nhất</dt>
                <dd>
                  {formatDate(meta.lastRun?.startedAt || meta.generatedAt)} · {formatNumber(meta.lastRun?.companiesSeen || 0)} công ty ·{' '}
                  {formatNumber(meta.lastRun?.postingsTotal || 0)} tin · {formatNumber(meta.lastRun?.errors || 0)} lỗi
                </dd>
                <dt>Cập nhật kế tiếp</dt>
                <dd>{formatDate(meta.nextUpdateAt)} ({meta.timezone})</dd>
                <dt>Bảng đọc được</dt>
                <dd>{health.boardProviders.map((provider) => `${provider.id}: ${provider.count}`).join(' · ') || '—'}</dd>
              </dl>
            </div>

            <div className="panel">
              <div className="panel-head">
                <h3>Đọc số liệu này như thế nào</h3>
              </div>
              <ul className="check-list">
                {meta.caveats.map((caveat) => (
                  <li key={caveat}>{caveat}</li>
                ))}
              </ul>
            </div>

            <div className="panel">
              <div className="panel-head">
                <h3>Công ty không còn trên danh sách ({formatNumber(health.deadOrRenamed)})</h3>
              </div>
              <div className="rr-list">
                {health.deadOrRenamedList.map((item) => (
                  <div className="rr-list-row" key={item.id}>
                    <a href={item.careersUrl} target="_blank" rel="noreferrer noopener">{item.name}</a>
                    <span className="rr-note">{item.finalHost || `HTTP ${item.status ?? '?'}`} — {item.reason}</span>
                  </div>
                ))}
                {!health.deadOrRenamedList.length && <p className="rr-note">Không có.</p>}
              </div>
            </div>

            <div className="panel">
              <div className="panel-head">
                <h3>Bảng đang trống ({formatNumber(health.noRoles)})</h3>
                <span className="rr-note">đọc trực tiếp hôm nay, không phải suy từ cache</span>
              </div>
              <div className="rr-list">
                {health.noRolesList.map((item) => (
                  <div className="rr-list-row" key={item.id}>
                    <span>{item.name}</span>
                    <span className="rr-note">{item.board ? `${item.board.provider}/${item.board.slug}` : '—'} · {formatDate(item.lastSeen)}</span>
                  </div>
                ))}
                {!health.noRolesList.length && <p className="rr-note">Không có.</p>}
              </div>
            </div>

            <div className="panel">
              <div className="panel-head">
                <h3>Không kiểm chứng được ({formatNumber(health.unverifiable)})</h3>
                <span className="rr-note">chỉ hiện {Math.min(120, health.unverifiableList.length)} mục đầu</span>
              </div>
              <div className="rr-list">
                {health.unverifiableList.map((item) => (
                  <div className="rr-list-row" key={item.id}>
                    <span>{item.name}</span>
                    <span className="rr-note">{item.reason}</span>
                  </div>
                ))}
                {!health.unverifiableList.length && <p className="rr-note">Không có.</p>}
              </div>
            </div>
          </section>
        )}
      </main>

      <footer className="footer-bottom wrap">
        <span>
          Tự quét lại mỗi tuần · dữ liệu {formatDate(meta.generatedAt)} · danh sách gốc{' '}
          <a href={meta.source.repo} target="_blank" rel="noreferrer noopener">awesome-remote-job</a> ({meta.source.license})
        </span>
        <a href={`${BASE}index.html`}>Radar môn học CNTT</a>
      </footer>
    </div>
  );
}
