import type {
  Course,
  CoverageRow,
  Dataset,
  DigestFile,
  Filters,
  Meta,
  Page,
  SortKey,
  Topic,
  ViewMode,
} from '../types';
import { EMPTY_FILTERS } from '../types';
import { levelLabel, normalizeSearch, regionLabel, termVi } from './format';

const DATA_BASE = `${import.meta.env.BASE_URL}data/`;

async function fetchJson<T>(name: string): Promise<T> {
  const response = await fetch(`${DATA_BASE}${name}`, { cache: 'no-cache' });
  if (!response.ok) {
    throw new Error(`Không tải được ${name} (HTTP ${response.status}).`);
  }
  return (await response.json()) as T;
}

// digests.json chỉ có khi pipeline đã chạy bước tóm tắt — thiếu thì site vẫn chạy bình thường.
async function fetchOptional<T>(name: string): Promise<T | null> {
  try {
    const response = await fetch(`${DATA_BASE}${name}`, { cache: 'no-cache' });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

export async function loadDataset(): Promise<Dataset> {
  const [courses, topics, meta, coverage, digests] = await Promise.all([
    fetchJson<Course[]>('courses.json'),
    fetchJson<Topic[]>('topics.json'),
    fetchJson<Meta>('meta.json'),
    fetchJson<CoverageRow[]>('coverage.json'),
    fetchOptional<DigestFile>('digests.json'),
  ]);
  return { courses, topics, meta, coverage, digests };
}

export function topicMapOf(topics: Topic[]): Map<string, Topic> {
  return new Map(topics.map((topic) => [topic.id, topic]));
}

export function isDemoCourse(course: Course): boolean {
  return course.source === 'demo' || Boolean(course.evidence?.demo);
}

export function courseTopicLabels(course: Course, topics: Map<string, Topic>): string[] {
  return (course.topics ?? []).map((id) => topics.get(id)?.label ?? id);
}

export function courseHaystack(course: Course, topics: Map<string, Topic>): string {
  return normalizeSearch(
    [
      course.title,
      course.courseCode ?? '',
      course.university,
      course.universityDomain,
      course.country,
      regionLabel(course.region),
      course.description ?? '',
      (course.instructors ?? []).join(' '),
      (course.topics ?? []).map((id) => topics.get(id)?.label ?? id).join(' '),
      course.termLabel ?? '',
      termVi(course.termLabel),
      levelLabel(course.level),
    ].join(' '),
  );
}

export function filterCourses(
  courses: Course[],
  filters: Filters,
  topics: Map<string, Topic>,
  bookmarks: Set<string>,
): Course[] {
  const query = normalizeSearch(filters.q);
  return courses.filter((course) => {
    if (filters.onlyNew && !course.isNew) return false;
    if (filters.onlySyllabus && !course.syllabusUrl) return false;
    if (filters.onlyBookmarks && !bookmarks.has(course.id)) return false;
    if (filters.topics.length && !filters.topics.some((id) => course.topics?.includes(id))) return false;
    if (filters.regions.length && !filters.regions.includes(course.region)) return false;
    if (filters.countries.length && !filters.countries.includes(course.country)) return false;
    const band = course.rankBand ?? 'CSRankings';
    if (filters.bands.length && !filters.bands.includes(band)) return false;
    if (filters.levels.length && !filters.levels.includes(course.level)) return false;
    if (filters.terms.length && !filters.terms.includes(course.termLabel ?? '—')) return false;
    if (query && !courseHaystack(course, topics).includes(query)) return false;
    return true;
  });
}

const SEASON_ORDER: Record<string, number> = {
  winter: 1,
  spring: 2,
  summer: 3,
  fall: 4,
  autumn: 4,
  unknown: 0,
};

function termRank(course: Course): number {
  if (!course.term?.year) return -1;
  return course.term.year * 10 + (SEASON_ORDER[course.term.season] ?? 0);
}

export function sortCourses(courses: Course[], sort: SortKey): Course[] {
  const list = [...courses];
  switch (sort) {
    case 'term':
      list.sort((a, b) => termRank(b) - termRank(a) || a.university.localeCompare(b.university, 'vi'));
      break;
    case 'university':
      list.sort((a, b) => a.university.localeCompare(b.university, 'vi') || a.title.localeCompare(b.title, 'vi'));
      break;
    case 'confidence':
      list.sort((a, b) => b.confidence - a.confidence || a.title.localeCompare(b.title, 'vi'));
      break;
    case 'title':
      list.sort((a, b) => a.title.localeCompare(b.title, 'vi'));
      break;
    case 'recent':
    default:
      list.sort((a, b) => b.lastSeen.localeCompare(a.lastSeen) || a.title.localeCompare(b.title, 'vi'));
      break;
  }
  return list;
}

export interface FacetOption {
  value: string;
  label: string;
  count: number;
  color?: string;
}

function countFacet(courses: Course[], getValue: (course: Course) => string | null): FacetOption[] {
  const counts = new Map<string, number>();
  for (const course of courses) {
    const value = getValue(course);
    if (!value) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, label: value, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'vi'));
}

export interface FilterOptions {
  topics: FacetOption[];
  regions: FacetOption[];
  countries: FacetOption[];
  bands: FacetOption[];
  levels: FacetOption[];
  terms: FacetOption[];
}

export function buildFilterOptions(courses: Course[], topics: Topic[]): FilterOptions {
  const topicCounts = new Map<string, number>();
  for (const course of courses) {
    for (const id of new Set(course.topics ?? [])) {
      topicCounts.set(id, (topicCounts.get(id) ?? 0) + 1);
    }
  }
  const topicOptions = [...topicCounts.entries()]
    .map(([id, count]) => {
      const topic = topics.find((item) => item.id === id);
      return { value: id, label: topic?.label ?? id, color: topic?.color, count };
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'vi'));

  return {
    topics: topicOptions,
    regions: countFacet(courses, (course) => course.region).map((item) => ({
      ...item,
      label: regionLabel(item.label),
    })),
    countries: countFacet(courses, (course) => course.country),
    bands: countFacet(courses, (course) => course.rankBand ?? 'CSRankings'),
    levels: countFacet(courses, (course) => course.level).map((item) => ({
      ...item,
      label: levelLabel(item.label),
    })),
    terms: countFacet(courses, (course) => course.termLabel ?? '—').map((item) => ({
      ...item,
      label: item.label === '—' ? 'Chưa rõ học kỳ' : termVi(item.label),
    })),
  };
}

export function countActiveFilters(filters: Filters): number {
  return (
    (filters.q ? 1 : 0) +
    filters.topics.length +
    filters.regions.length +
    filters.countries.length +
    filters.bands.length +
    filters.levels.length +
    filters.terms.length +
    (filters.onlyNew ? 1 : 0) +
    (filters.onlySyllabus ? 1 : 0) +
    (filters.onlyBookmarks ? 1 : 0)
  );
}

export function coverageSort(rows: CoverageRow[]): CoverageRow[] {
  return [...rows].sort(
    (a, b) =>
      b.courses - a.courses ||
      Number(Boolean(b.lastScannedAt)) - Number(Boolean(a.lastScannedAt)) ||
      a.name.localeCompare(b.name, 'vi'),
  );
}

function parseList(value: string | null): string[] {
  if (!value) return [];
  return [...new Set(value.split(',').map((item) => item.trim()).filter(Boolean))];
}

const SORTS: SortKey[] = ['recent', 'term', 'university', 'confidence', 'title'];
const PAGES: Page[] = ['overview', 'courses', 'library', 'coverage'];

export interface UrlState {
  page: Page;
  filters: Filters;
  sort: SortKey;
  view: ViewMode;
}

export function readUrlState(): UrlState {
  const params = new URLSearchParams(window.location.search);
  const page = params.get('page');
  const sort = params.get('sort');
  const view = params.get('view');
  const defaultView: ViewMode = window.matchMedia('(max-width: 760px)').matches ? 'cards' : 'table';
  return {
    page: PAGES.includes(page as Page) ? (page as Page) : 'overview',
    sort: SORTS.includes(sort as SortKey) ? (sort as SortKey) : 'recent',
    view: view === 'cards' || view === 'table' ? view : defaultView,
    filters: {
      ...EMPTY_FILTERS,
      q: params.get('q') ?? '',
      topics: parseList(params.get('topic')),
      regions: parseList(params.get('region')),
      countries: parseList(params.get('country')),
      bands: parseList(params.get('band')),
      levels: parseList(params.get('level')),
      terms: parseList(params.get('term')),
      onlyNew: params.get('new') === '1',
      onlySyllabus: params.get('syllabus') === '1',
      onlyBookmarks: params.get('saved') === '1',
    },
  };
}

export function writeUrlState(state: UrlState): void {
  const url = new URL(window.location.href);
  const params = new URLSearchParams();
  if (state.page !== 'overview') params.set('page', state.page);
  if (state.filters.q) params.set('q', state.filters.q);
  if (state.filters.topics.length) params.set('topic', state.filters.topics.join(','));
  if (state.filters.regions.length) params.set('region', state.filters.regions.join(','));
  if (state.filters.countries.length) params.set('country', state.filters.countries.join(','));
  if (state.filters.bands.length) params.set('band', state.filters.bands.join(','));
  if (state.filters.levels.length) params.set('level', state.filters.levels.join(','));
  if (state.filters.terms.length) params.set('term', state.filters.terms.join(','));
  if (state.filters.onlyNew) params.set('new', '1');
  if (state.filters.onlySyllabus) params.set('syllabus', '1');
  if (state.filters.onlyBookmarks) params.set('saved', '1');
  if (state.sort !== 'recent') params.set('sort', state.sort);
  if (state.view === 'cards') params.set('view', 'cards');
  url.search = params.toString();
  window.history.replaceState(null, '', url);
}

const BOOKMARK_KEY = 'ccr:bookmarks';

export function loadBookmarks(): Set<string> {
  try {
    const raw = localStorage.getItem(BOOKMARK_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((item): item is string => typeof item === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function saveBookmarks(bookmarks: Set<string>): void {
  try {
    localStorage.setItem(BOOKMARK_KEY, JSON.stringify([...bookmarks]));
  } catch {
    /* storage may be full or disabled */
  }
}

export type Theme = 'light' | 'dark';

export function loadTheme(): Theme {
  try {
    const stored = localStorage.getItem('ccr:theme');
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    /* ignore */
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem('ccr:theme', theme);
  } catch {
    /* ignore */
  }
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#0e1412' : '#f5f2e9');
}

function csvEscape(value: unknown): string {
  const text = value == null ? '' : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function downloadCsv(courses: Course[], topics: Map<string, Topic>): void {
  const headers = [
    'university',
    'country',
    'region',
    'rank_band',
    'title',
    'course_code',
    'term',
    'level',
    'topics',
    'instructors',
    'credits',
    'language',
    'url',
    'syllabus_url',
    'first_seen',
    'last_seen',
    'confidence',
    'source',
  ];
  const lines = [
    headers.join(','),
    ...courses.map((course) =>
      [
        course.university,
        course.country,
        course.region,
        course.rankBand ?? 'CSRankings',
        course.title,
        course.courseCode ?? '',
        course.termLabel ?? '',
        course.level,
        (course.topics ?? []).map((id) => topics.get(id)?.label ?? id).join('; '),
        (course.instructors ?? []).join('; '),
        course.credits ?? '',
        course.language,
        isDemoCourse(course) ? '' : course.url,
        isDemoCourse(course) ? '' : (course.syllabusUrl ?? ''),
        course.firstSeen,
        course.lastSeen,
        course.confidence,
        course.source,
      ]
        .map(csvEscape)
        .join(','),
    ),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  const today = new Date();
  const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  anchor.download = `course-radar-${stamp}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
