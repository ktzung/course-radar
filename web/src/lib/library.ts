import type { OpenCourse, OpenDocKind, OpenDocument, OpenLibrary, LibrarySort } from '../types';
import { normalizeSearch } from './format';

const DATA_BASE = `${import.meta.env.BASE_URL}data/`;
const LIBRARY_FILE = 'open-materials.json';

export interface LibraryFilters {
  q: string;
  kinds: OpenDocKind[];
  formats: string[];
  onlyVerified: boolean;
}

export const EMPTY_LIBRARY_FILTERS: LibraryFilters = { q: '', kinds: [], formats: [], onlyVerified: false };

/** Thư viện giáo trình là tệp phụ: chưa quét thì trang khác vẫn chạy, chỉ tab này báo trống. */
export async function loadOpenLibrary(): Promise<OpenLibrary | null> {
  try {
    const response = await fetch(`${DATA_BASE}${LIBRARY_FILE}`, { cache: 'no-cache' });
    if (!response.ok) return null;
    const data = (await response.json()) as OpenLibrary;
    return Array.isArray(data?.courses) ? data : null;
  } catch {
    return null;
  }
}

const BYTE_UNITS = ['B', 'kB', 'MB', 'GB'];

export function formatBytes(value: number | null): string {
  if (!value || value <= 0) return '';
  let size = value;
  let index = 0;
  while (size >= 1000 && index < BYTE_UNITS.length - 1) {
    size /= 1000;
    index += 1;
  }
  return `${size >= 10 || index === 0 ? Math.round(size) : size.toFixed(1)} ${BYTE_UNITS[index]}`;
}

export function formatLabel(format: string): string {
  return format.toUpperCase();
}

const FORMAT_ALIASES: Record<string, string> = {
  pdf: 'PDF',
  ppt: 'PPTX',
  pptx: 'PPTX',
  doc: 'DOCX',
  docx: 'DOCX',
  epub: 'EPUB',
};

export function formatGroup(format: string): string {
  return FORMAT_ALIASES[format] ?? formatLabel(format);
}

function documentHaystack(course: OpenCourse, doc: OpenDocument): string {
  return normalizeSearch([course.code ?? '', course.title, doc.title, doc.sectionLabel ?? '', doc.kindLabel, doc.format].join(' '));
}

export function courseHaystack(course: OpenCourse): string {
  return normalizeSearch([course.code ?? '', course.title, course.term ?? '', String(course.year ?? '')].join(' '));
}

/** Bộ lọc áp lên từng tệp rồi giữ lại môn còn tệp — tìm "thuật toán slide" ra đúng tệp, không ra cả môn. */
export function selectDocuments(course: OpenCourse, filters: LibraryFilters): OpenDocument[] {
  const query = normalizeSearch(filters.q);
  return course.documents.filter((doc) => {
    if (filters.kinds.length && !filters.kinds.includes(doc.kind)) return false;
    if (filters.formats.length && !filters.formats.includes(formatGroup(doc.format))) return false;
    if (filters.onlyVerified && doc.verified !== true) return false;
    if (query && !documentHaystack(course, doc).includes(query) && !courseHaystack(course).includes(query)) return false;
    return true;
  });
}

export interface LibraryResult {
  courses: { course: OpenCourse; documents: OpenDocument[] }[];
  documents: number;
  bytes: number;
}

export function filterLibrary(library: OpenLibrary, filters: LibraryFilters, sort: LibrarySort): LibraryResult {
  const courses = library.courses
    .map((course) => ({ course, documents: selectDocuments(course, filters) }))
    .filter((entry) => entry.documents.length > 0);
  sortLibraryEntries(courses, sort);
  return {
    courses,
    documents: courses.reduce((sum, entry) => sum + entry.documents.length, 0),
    bytes: courses.reduce((sum, entry) => sum + entry.documents.reduce((inner, doc) => inner + (doc.sizeBytes ?? 0), 0), 0),
  };
}

function termRank(course: OpenCourse): number {
  if (!course.year) return 0;
  const seasons: Record<string, number> = { winter: 1, spring: 2, summer: 3, fall: 4, autumn: 4 };
  return course.year * 10 + (seasons[course.term ?? ''] ?? 0);
}

export function sortLibraryEntries(entries: LibraryResult['courses'], sort: LibrarySort): void {
  entries.sort((a, b) => {
    if (sort === 'year') {
      return termRank(b.course) - termRank(a.course) || a.course.title.localeCompare(b.course.title, 'vi');
    }
    if (sort === 'title') {
      return a.course.code === null ? 1 : b.course.code === null ? -1 : String(a.course.code).localeCompare(String(b.course.code), 'en');
    }
    return (
      b.documents.length - a.documents.length ||
      b.course.totalDocuments - a.course.totalDocuments ||
      termRank(b.course) - termRank(a.course)
    );
  });
}

export interface LibraryFacet {
  value: string;
  label: string;
  count: number;
}

export function buildLibraryFacets(library: OpenLibrary): { kinds: LibraryFacet[]; formats: LibraryFacet[] } {
  const kindCounts = new Map<string, number>();
  const formatCounts = new Map<string, number>();
  for (const course of library.courses) {
    for (const doc of course.documents) {
      kindCounts.set(doc.kind, (kindCounts.get(doc.kind) ?? 0) + 1);
      const group = formatGroup(doc.format);
      formatCounts.set(group, (formatCounts.get(group) ?? 0) + 1);
    }
  }
  const order = ['notes', 'slides', 'exercises', 'solutions', 'exams', 'readings', 'projects', 'other'];
  return {
    kinds: [...kindCounts.entries()]
      .map(([value, count]) => ({ value, label: library.policy.kindLabels[value] ?? value, count }))
      .sort((a, b) => order.indexOf(a.value) - order.indexOf(b.value)),
    formats: [...formatCounts.entries()]
      .map(([value, count]) => ({ value, label: value, count }))
      // Định dạng hiếm vẫn lọc được qua ô tìm kiếm; dán 30 nhãn lên thanh lọc chỉ tổ loãng.
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, 10),
  };
}

export function libraryTopics(library: OpenLibrary): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const course of library.courses) {
    for (const id of course.topics) counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}

export function courseExternalLinks(course: OpenCourse): { label: string; url: string }[] {
  const links = [
    { label: 'Trang môn học', url: course.url },
    { label: 'Tất cả tệp', url: course.downloadUrl },
  ];
  if (course.zipUrl) links.push({ label: 'Toàn bộ môn học (.zip)', url: course.zipUrl });
  return links;
}
