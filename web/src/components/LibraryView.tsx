import { useEffect, useMemo, useState } from 'react';
import type { Course, LibrarySort, OpenCourse, OpenDocKind, OpenLibrary, Topic } from '../types';
import {
  EMPTY_LIBRARY_FILTERS,
  buildLibraryFacets,
  courseExternalLinks,
  filterLibrary,
  formatBytes,
  formatGroup,
  type LibraryFilters,
} from '../lib/library';
import { formatNumber, isSafeHttpUrl, relativeTime } from '../lib/format';
import { TopicTag } from './CourseBits';
import {
  AlertIcon,
  ArrowRightIcon,
  BookIcon,
  CheckIcon,
  ClockIcon,
  DownloadIcon,
  ExternalIcon,
  SearchIcon,
  ShieldIcon,
} from './Icons';

const PREVIEW_DOCS = 6;
const COURSE_PAGE = 24;

interface LibraryViewProps {
  library: OpenLibrary | null;
  loading: boolean;
  topics: Map<string, Topic>;
  radarCourses: Course[];
  onOpenCourse: (course: Course) => void;
}

export function LibraryView({ library, loading, topics, radarCourses, onOpenCourse }: LibraryViewProps) {
  const [filters, setFilters] = useState<LibraryFilters>(EMPTY_LIBRARY_FILTERS);
  const [sort, setSort] = useState<LibrarySort>('size');
  const [visible, setVisible] = useState(COURSE_PAGE);

  const facets = useMemo(() => (library ? buildLibraryFacets(library) : { kinds: [], formats: [] }), [library]);
  const result = useMemo(() => (library ? filterLibrary(library, filters, sort) : null), [library, filters, sort]);

  useEffect(() => {
    setVisible(COURSE_PAGE);
  }, [filters, sort]);

  if (loading) {
    return (
      <div className="wrap loading-state" aria-live="polite">
        <div className="skeleton skeleton-hero" />
        <div className="skeleton-grid">
          {[0, 1, 2, 3].map((index) => (
            <div className="skeleton skeleton-card" key={index} />
          ))}
        </div>
        <p className="loading-label">
          <BookIcon size={16} />
          Đang tải thư viện giáo trình…
        </p>
      </div>
    );
  }

  if (!library || !result) {
    return (
      <section className="wrap page-head">
        <p className="eyebrow">Kho mở</p>
        <h1>Thư viện giáo trình</h1>
        <div className="panel empty-panel">
          <AlertIcon size={26} />
          <h2>Chưa có tệp giáo trình nào trong dữ liệu</h2>
          <p>
            Trang này đọc <code>data/open-materials.json</code> do <code>npm run scan:open</code> tạo ra từ MIT
            OpenCourseWare. Chưa chạy bước quét thì chưa có gì để hiển thị — trang không tự bịa danh sách.
          </p>
        </div>
      </section>
    );
  }

  const patch = (next: Partial<LibraryFilters>) => setFilters((current) => ({ ...current, ...next }));
  const activeCount =
    (filters.q ? 1 : 0) + filters.kinds.length + filters.formats.length + (filters.onlyVerified ? 1 : 0);
  const shown = result.courses.slice(0, visible);

  return (
    <>
      <section className="wrap page-head">
        <div>
          <p className="eyebrow">Kho mở</p>
          <h1>Thư viện giáo trình {library.source.name}</h1>
          <p className="page-sub">
            {formatNumber(library.totals.harvested)} môn đã quét · {formatNumber(result.documents)} tệp đang hiển thị
            {result.documents !== library.totals.available ? ` / ${formatNumber(library.totals.available)} tệp đã tìm thấy` : ''} ·{' '}
            {formatBytes(result.bytes)} · cập nhật {relativeTime(library.generatedAt)}
          </p>
        </div>
        <div className="page-head-actions">
          <a className="btn btn-ghost" href={library.source.home} target="_blank" rel="noopener noreferrer">
            <ExternalIcon size={15} />
            Nguồn gốc
          </a>
        </div>
      </section>

      <section className="wrap library-stats" aria-label="Số liệu thư viện">
        <div className="library-stat">
          <strong>{formatNumber(library.totals.harvested)}</strong>
          <span>môn có giáo trình / {formatNumber(library.totals.catalog)} môn trong danh mục</span>
        </div>
        <div className="library-stat">
          <strong>{formatNumber(library.totals.pdf)}</strong>
          <span>tệp PDF</span>
        </div>
        <div className="library-stat">
          <strong>{formatNumber(library.totals.slides)}</strong>
          <span>bộ slide PPTX</span>
        </div>
        <div className="library-stat">
          <strong>{formatNumber(library.totals.verified)}</strong>
          <span>tệp đã kiểm chứng còn tải được</span>
        </div>
      </section>

      <section className="wrap library-toolbar">
        <div className="search-field">
          <SearchIcon size={16} />
          <input
            type="search"
            value={filters.q}
            onChange={(event) => patch({ q: event.target.value })}
            placeholder="Tìm theo tên bài giảng, mã môn, loại tệp…"
            aria-label="Tìm trong thư viện giáo trình"
          />
          {filters.q && (
            <button type="button" className="search-clear" onClick={() => patch({ q: '' })} aria-label="Xoá từ khoá">
              ×
            </button>
          )}
        </div>
        <div className="toolbar-controls">
          <label className="select-wrap sort-wrap">
            <span className="sr-only">Sắp xếp</span>
            <select className="select" value={sort} onChange={(event) => setSort(event.target.value as LibrarySort)}>
              <option value="size">Nhiều tệp nhất</option>
              <option value="year">Học kỳ mới nhất</option>
              <option value="title">Theo mã môn</option>
            </select>
          </label>
        </div>
      </section>

      <section className="wrap library-facets" aria-label="Bộ lọc thư viện">
        <div className="filter-chips">
          {facets.kinds.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`filter-chip${filters.kinds.includes(option.value as OpenDocKind) ? ' is-on' : ''}`}
              onClick={() =>
                patch({
                  kinds: filters.kinds.includes(option.value as OpenDocKind)
                    ? filters.kinds.filter((kind) => kind !== option.value)
                    : [...filters.kinds, option.value as OpenDocKind],
                })
              }
            >
              <span className="filter-chip-label">{option.label}</span>
              <span className="filter-chip-count">{option.count}</span>
            </button>
          ))}
          {facets.formats.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`filter-chip${filters.formats.includes(option.value) ? ' is-on' : ''}`}
              onClick={() =>
                patch({
                  formats: filters.formats.includes(option.value)
                    ? filters.formats.filter((format) => format !== option.value)
                    : [...filters.formats, option.value],
                })
              }
            >
              <span className="filter-chip-label">{option.label}</span>
              <span className="filter-chip-count">{option.count}</span>
            </button>
          ))}
          <button
            type="button"
            className={`filter-chip${filters.onlyVerified ? ' is-on' : ''}`}
            onClick={() => patch({ onlyVerified: !filters.onlyVerified })}
          >
            <ShieldIcon size={13} />
            <span className="filter-chip-label">Đã kiểm chứng</span>
          </button>
          {activeCount > 0 && (
            <button type="button" className="text-link reset-link" onClick={() => setFilters(EMPTY_LIBRARY_FILTERS)}>
              Xoá {activeCount} bộ lọc
            </button>
          )}
        </div>
        <p className="results-meta">
          {formatNumber(result.documents)} tệp thuộc {formatNumber(result.courses.length)} môn
        </p>
      </section>

      {!result.courses.length ? (
        <section className="wrap">
          <div className="panel empty-panel empty-results">
            <SearchIcon size={22} />
            <h2>Không tệp nào khớp bộ lọc</h2>
            <p>Thử bỏ bớt loại tài liệu, hoặc tìm theo mã môn như “6.006”.</p>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setFilters(EMPTY_LIBRARY_FILTERS)}>
              Xoá bộ lọc
            </button>
          </div>
        </section>
      ) : (
        <section className="wrap library-list">
          {shown.map(({ course, documents }) => (
            <LibraryCourseCard
              key={course.slug}
              course={course}
              documents={documents}
              topics={topics}
              matched={radarCourses.find((item) => item.id === course.matchedCourseId) ?? null}
              onOpenCourse={onOpenCourse}
            />
          ))}
          {visible < result.courses.length && (
            <button type="button" className="btn btn-ghost library-more" onClick={() => setVisible((v) => v + COURSE_PAGE)}>
              Hiện thêm môn ({formatNumber(result.courses.length - visible)})
              <ArrowRightIcon size={14} />
            </button>
          )}
        </section>
      )}

      <section className="wrap library-note">
        <p>
          <ClockIcon size={14} />
          Quét {formatNumber(library.totals.catalog)} môn khoa {library.source.departments.join('/')} qua sitemap
          công khai và trang tải tệp của từng môn · giấy phép{' '}
          <a href={library.source.licenseUrl} target="_blank" rel="noopener noreferrer">
            {library.source.license}
          </a>
          {library.totals.dropped > 0 && (
            <>
              {' '}
              · {formatNumber(library.totals.dropped)} tệp bị loại vì không còn tải được
            </>
          )}
          .
        </p>
      </section>
    </>
  );
}

/** OCW ghi học kỳ chữ thường trong URL; giữ nguyên tên tiếng Anh vì đó là nhãn trên trang gốc. */
function termLabel(course: OpenCourse): string {
  if (!course.term) return 'Chưa rõ học kỳ';
  const term = course.term.charAt(0).toUpperCase() + course.term.slice(1);
  return course.year ? `${term} ${course.year}` : term;
}

function LibraryCourseCard({
  course,
  documents,
  topics,
  matched,
  onOpenCourse,
}: {
  course: OpenCourse;
  documents: OpenCourse['documents'];
  topics: Map<string, Topic>;
  matched: Course | null;
  onOpenCourse: (course: Course) => void;
}) {
  const [open, setOpen] = useState(false);
  const preview = open ? documents : documents.slice(0, PREVIEW_DOCS);

  return (
    <article className="panel library-course">
      <header className="library-course-head">
        <div>
          <h2>
            {course.code && <span className="library-code">{course.code}</span>}
            {course.title}
          </h2>
          <p className="library-course-meta">
            {termLabel(course)} · {formatNumber(course.totalDocuments)} tệp
            {course.totalDocuments > course.documents.length && ' (danh sách rút gọn)'} ·{' '}
            {course.checkedCount
              ? `${formatNumber(course.verifiedCount)}/${formatNumber(course.checkedCount)} tệp đã kiểm tra còn tải được`
              : 'chưa kiểm tra liên kết'}
          </p>
        </div>
        {matched && (
          <button type="button" className="text-link library-match" onClick={() => onOpenCourse(matched)}>
            Có trong radar · {matched.university}
            <ArrowRightIcon size={13} />
          </button>
        )}
      </header>

      {course.topics.length > 0 && (
        <div className="chips">
          {course.topics.map((id) => (
            <TopicTag key={id} id={id} topic={topics.get(id)} small />
          ))}
        </div>
      )}

      <ul className="library-files">
        {preview.map((doc) => (
          <li className="library-file" key={doc.url}>
            <span className={`file-badge is-${formatGroup(doc.format).toLowerCase()}`}>{formatGroup(doc.format)}</span>
            {isSafeHttpUrl(doc.url) ? (
              <a className="library-file-title" href={doc.url} target="_blank" rel="noopener noreferrer">
                {doc.title}
              </a>
            ) : (
              <span className="library-file-title">{doc.title}</span>
            )}
            <span className="library-file-meta">
              <span className="library-file-kind">{doc.kindLabel}</span>
              {doc.sizeBytes ? <span className="library-file-size">{formatBytes(doc.sizeBytes)}</span> : null}
              {doc.verified === true ? (
                <span className="library-file-ok">
                  <CheckIcon size={12} />
                  còn tải được
                </span>
              ) : (
                <span className="library-file-pending">chưa kiểm tra</span>
              )}
            </span>
          </li>
        ))}
      </ul>

      {documents.length > PREVIEW_DOCS ? (
        <button type="button" className="text-link library-expand" onClick={() => setOpen((value) => !value)}>
          {open
            ? 'Thu gọn danh sách'
            : `Hiện ${formatNumber(documents.length - PREVIEW_DOCS)} tệp đã quét tiếp theo`}
        </button>
      ) : null}

      <footer className="library-course-links">
        {courseExternalLinks(course).map((link) => (
          <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer">
            {link.label === 'Toàn bộ môn học (.zip)' ? <DownloadIcon size={13} /> : <ExternalIcon size={13} />}
            {link.label}
          </a>
        ))}
      </footer>
    </article>
  );
}
