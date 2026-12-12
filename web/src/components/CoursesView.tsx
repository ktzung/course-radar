import { useEffect, useMemo, useRef, useState } from 'react';
import type { Course, Dataset, Filters, SortKey, Topic, ViewMode } from '../types';
import {
  buildFilterOptions,
  countActiveFilters,
  downloadCsv,
  filterCourses,
  isDemoCourse,
  sortCourses,
} from '../lib/data';
import { formatDate, formatNumber, levelLabel, relativeTime, termVi } from '../lib/format';
import { FiltersPanel } from './Filters';
import { CourseCard, SeasonDot, TopicTag } from './CourseBits';
import {
  ArrowUpRightIcon,
  CloseIcon,
  DownloadIcon,
  GridIcon,
  LockIcon,
  RotateIcon,
  SearchIcon,
  SlidersIcon,
  StarFilledIcon,
  StarIcon,
  TableIcon,
} from './Icons';

const PAGE_SIZE = 60;

const SORT_LABELS: { value: SortKey; label: string }[] = [
  { value: 'recent', label: 'Mới cập nhật' },
  { value: 'term', label: 'Học kỳ mới nhất' },
  { value: 'university', label: 'Tên trường A–Z' },
  { value: 'confidence', label: 'Độ tin cậy' },
  { value: 'title', label: 'Tên môn A–Z' },
];

interface CoursesViewProps {
  data: Dataset;
  topicIndex: Map<string, Topic>;
  filters: Filters;
  sort: SortKey;
  view: ViewMode;
  bookmarks: Set<string>;
  searchFocusToken: number;
  onFiltersChange: (patch: Partial<Filters>) => void;
  onFiltersReset: () => void;
  onSortChange: (sort: SortKey) => void;
  onViewChange: (view: ViewMode) => void;
  onToggleBookmark: (id: string) => void;
  onOpenCourse: (course: Course) => void;
}

function toggleInList(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export function CoursesView({
  data,
  topicIndex,
  filters,
  sort,
  view,
  bookmarks,
  searchFocusToken,
  onFiltersChange,
  onFiltersReset,
  onSortChange,
  onViewChange,
  onToggleBookmark,
  onOpenCourse,
}: CoursesViewProps) {
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [panelOpen, setPanelOpen] = useState(() => window.innerWidth > 980);
  const searchRef = useRef<HTMLInputElement>(null);
  const filtersRef = useRef<HTMLElement>(null);

  const options = useMemo(() => buildFilterOptions(data.courses, data.topics), [data.courses, data.topics]);
  const filtered = useMemo(
    () => filterCourses(data.courses, filters, topicIndex, bookmarks),
    [data.courses, filters, topicIndex, bookmarks],
  );
  const sorted = useMemo(() => sortCourses(filtered, sort), [filtered, sort]);
  const activeCount = countActiveFilters(filters);

  useEffect(() => {
    setVisible(PAGE_SIZE);
  }, [filters, sort]);

  useEffect(() => {
    if (searchFocusToken > 0) {
      searchRef.current?.focus();
      searchRef.current?.select();
    }
  }, [searchFocusToken]);

  const activeChips: { key: string; label: string; remove: () => void }[] = [];
  if (filters.q) {
    activeChips.push({ key: 'q', label: `“${filters.q}”`, remove: () => onFiltersChange({ q: '' }) });
  }
  for (const id of filters.topics) {
    const label = options.topics.find((item) => item.value === id)?.label ?? id;
    activeChips.push({
      key: `topic-${id}`,
      label,
      remove: () => onFiltersChange({ topics: filters.topics.filter((item) => item !== id) }),
    });
  }
  for (const region of filters.regions) {
    activeChips.push({
      key: `region-${region}`,
      label: options.regions.find((item) => item.value === region)?.label ?? region,
      remove: () => onFiltersChange({ regions: filters.regions.filter((item) => item !== region) }),
    });
  }
  for (const level of filters.levels) {
    activeChips.push({
      key: `level-${level}`,
      label: options.levels.find((item) => item.value === level)?.label ?? levelLabel(level),
      remove: () => onFiltersChange({ levels: filters.levels.filter((item) => item !== level) }),
    });
  }
  for (const term of filters.terms) {
    activeChips.push({
      key: `term-${term}`,
      label: options.terms.find((item) => item.value === term)?.label ?? termVi(term),
      remove: () => onFiltersChange({ terms: filters.terms.filter((item) => item !== term) }),
    });
  }
  for (const band of filters.bands) {
    activeChips.push({
      key: `band-${band}`,
      label: `QS ${band}`,
      remove: () => onFiltersChange({ bands: filters.bands.filter((item) => item !== band) }),
    });
  }
  for (const country of filters.countries) {
    activeChips.push({
      key: `country-${country}`,
      label: country,
      remove: () => onFiltersChange({ countries: filters.countries.filter((item) => item !== country) }),
    });
  }
  if (filters.onlyNew) {
    activeChips.push({ key: 'new', label: 'Mới trong 7 ngày', remove: () => onFiltersChange({ onlyNew: false }) });
  }
  if (filters.onlySyllabus) {
    activeChips.push({ key: 'syllabus', label: 'Có đề cương', remove: () => onFiltersChange({ onlySyllabus: false }) });
  }
  if (filters.onlyBookmarks) {
    activeChips.push({ key: 'saved', label: 'Đã lưu', remove: () => onFiltersChange({ onlyBookmarks: false }) });
  }

  const shown = sorted.slice(0, visible);

  return (
    <>
      <section className="wrap page-head">
        <div>
          <p className="eyebrow">Thư viện</p>
          <h1>Môn học trên radar</h1>
          <p className="page-sub">
            {formatNumber(data.meta.totals.courses)} môn trong cửa sổ từ {data.meta.minTermYear} · ảnh chụp{' '}
            {formatDate(data.meta.generatedAt)}
          </p>
        </div>
        <div className="page-head-actions">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => downloadCsv(sorted, topicIndex)}
            disabled={!sorted.length}
          >
            <DownloadIcon size={16} />
            CSV
          </button>
        </div>
      </section>

      <div className="wrap courses-layout">
        <FiltersPanel
          panelRef={filtersRef}
          options={options}
          filters={filters}
          activeCount={activeCount}
          savedCount={bookmarks.size}
          open={panelOpen}
          onOpenChange={setPanelOpen}
          onChange={onFiltersChange}
          onReset={onFiltersReset}
          onToggleTopic={(value) => onFiltersChange({ topics: toggleInList(filters.topics, value) })}
          onToggleRegion={(value) => onFiltersChange({ regions: toggleInList(filters.regions, value) })}
          onToggleLevel={(value) => onFiltersChange({ levels: toggleInList(filters.levels, value) })}
          onToggleTerm={(value) => onFiltersChange({ terms: toggleInList(filters.terms, value) })}
          onToggleBand={(value) => onFiltersChange({ bands: toggleInList(filters.bands, value) })}
        />

        <div className="results">
          <div className="results-toolbar">
            <div className="search-field">
              <SearchIcon size={18} />
              <input
                ref={searchRef}
                type="search"
                value={filters.q}
                onChange={(event) => onFiltersChange({ q: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') onFiltersChange({ q: '' });
                }}
                placeholder="Tìm môn, mã, trường, chủ đề…"
                aria-label="Tìm kiếm môn học"
              />
              {filters.q ? (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="Xoá từ khoá"
                  onClick={() => onFiltersChange({ q: '' })}
                >
                  <CloseIcon size={15} />
                </button>
              ) : (
                <kbd>/</kbd>
              )}
            </div>

            <button
              type="button"
              className="btn btn-ghost mobile-filter-btn"
              onClick={() => {
                const next = !panelOpen;
                setPanelOpen(next);
                if (next) {
                  window.requestAnimationFrame(() =>
                    filtersRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
                  );
                }
              }}
              aria-expanded={panelOpen}
            >
              <SlidersIcon size={16} />
              Bộ lọc
              {activeCount > 0 && <span className="filter-badge">{activeCount}</span>}
            </button>

            <div className="toolbar-controls">
              <label className="select-wrap sort-wrap">
                <span className="sr-only">Sắp xếp</span>
                <select
                  className="select"
                  value={sort}
                  onChange={(event) => onSortChange(event.target.value as SortKey)}
                >
                  {SORT_LABELS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="segmented" role="group" aria-label="Kiểu hiển thị">
                <button
                  type="button"
                  className={view === 'table' ? 'is-active' : ''}
                  aria-pressed={view === 'table'}
                  onClick={() => onViewChange('table')}
                  title="Dạng bảng"
                >
                  <TableIcon size={16} />
                  <span>Bảng</span>
                </button>
                <button
                  type="button"
                  className={view === 'cards' ? 'is-active' : ''}
                  aria-pressed={view === 'cards'}
                  onClick={() => onViewChange('cards')}
                  title="Dạng thẻ"
                >
                  <GridIcon size={16} />
                  <span>Thẻ</span>
                </button>
              </div>
            </div>
          </div>

          {activeChips.length > 0 && (
            <div className="active-filters">
              <span className="active-filters-label">Đang lọc</span>
              {activeChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  className="active-chip"
                  onClick={chip.remove}
                  aria-label={`Bỏ lọc ${chip.label}`}
                >
                  {chip.label}
                  <CloseIcon size={13} />
                </button>
              ))}
              <button type="button" className="text-link reset-link" onClick={onFiltersReset}>
                <RotateIcon size={14} />
                Đặt lại
              </button>
            </div>
          )}

          <div className="results-meta">
            <p aria-live="polite">
              <strong>{formatNumber(sorted.length)}</strong> môn
              {activeCount > 0 && <span> · đã lọc từ {formatNumber(data.courses.length)}</span>}
            </p>
            <span className="results-hint">
              {view === 'table' ? 'Chọn một dòng để xem bằng chứng' : 'Chọn một thẻ để xem chi tiết'}
            </span>
          </div>

          {!sorted.length ? (
            <div className="panel empty-panel empty-results">
              <SearchIcon size={26} />
              <h2>Không tìm thấy môn phù hợp</h2>
              <p>Thử bỏ vài bộ lọc hoặc dùng từ khoá ngắn hơn.</p>
              {activeCount > 0 && (
                <button type="button" className="btn btn-primary btn-sm" onClick={onFiltersReset}>
                  Xoá bộ lọc
                </button>
              )}
            </div>
          ) : view === 'table' ? (
            <div className="table-wrap panel">
              <table className="course-table">
                <caption className="sr-only">Danh sách môn học, sắp xếp theo lựa chọn hiện tại</caption>
                <thead>
                  <tr>
                    <th scope="col">Môn học</th>
                    <th scope="col">Trường</th>
                    <th scope="col">Học kỳ</th>
                    <th scope="col">Cấp độ</th>
                    <th scope="col">Kiểm chứng</th>
                    <th scope="col">
                      <span className="sr-only">Hành động</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((course) => {
                    const demo = isDemoCourse(course);
                    return (
                      <tr
                        key={course.id}
                        className="course-row"
                        onClick={() => onOpenCourse(course)}
                      >
                        <td className="td-course">
                          <button
                            type="button"
                            className="course-title-btn"
                            onClick={(event) => {
                              event.stopPropagation();
                              onOpenCourse(course);
                            }}
                          >
                            {course.title}
                          </button>
                          <div className="title-sub">
                            {course.courseCode && <code>{course.courseCode}</code>}
                            {course.isNew && <span className="tag tag-new">Mới</span>}
                            {course.status === 'upcoming' && <span className="tag tag-upcoming">Sắp mở</span>}
                            {(course.isEnded || course.status === 'ended') && (
                              <span className="tag tag-ended">Đã kết thúc</span>
                            )}
                            {course.needsReview && <span className="tag tag-review">Cần kiểm tra</span>}
                            <span className="title-topics">
                              {(course.topics ?? []).slice(0, 2).map((id) => (
                                <TopicTag key={id} id={id} topic={topicIndex.get(id)} small />
                              ))}
                              {(course.topics ?? []).length > 2 && (
                                <span className="chip chip-sm chip-more">+{(course.topics ?? []).length - 2}</span>
                              )}
                            </span>
                          </div>
                        </td>
                        <td className="td-uni">
                          <span className="uni-name">{course.university}</span>
                          <span className="uni-sub">
                            {course.country} · {course.rankBand ?? 'CSRankings'}
                          </span>
                        </td>
                        <td>
                          <span className="term-cell">
                            <SeasonDot season={course.term?.season ?? 'unknown'} />
                            {termVi(course.termLabel)}
                          </span>
                        </td>
                        <td>
                          <span className="level-pill">{levelLabel(course.level)}</span>
                        </td>
                        <td>
                          <span className="verified-cell">
                            {relativeTime(course.lastVerified)}
                            <span className={`source-dot${demo ? ' is-demo' : ''}`}>
                              {demo ? 'demo' : 'live'}
                            </span>
                          </span>
                        </td>
                        <td className="td-actions">
                          <button
                            type="button"
                            className={`icon-btn tiny bookmark${bookmarks.has(course.id) ? ' is-on' : ''}`}
                            aria-label={bookmarks.has(course.id) ? 'Bỏ lưu môn học' : 'Lưu môn học'}
                            aria-pressed={bookmarks.has(course.id)}
                            onClick={(event) => {
                              event.stopPropagation();
                              onToggleBookmark(course.id);
                            }}
                          >
                            {bookmarks.has(course.id) ? <StarFilledIcon size={16} /> : <StarIcon size={16} />}
                          </button>
                          {demo ? (
                            <span className="icon-btn tiny is-disabled" title="Dữ liệu minh hoạ — không có trang gốc">
                              <LockIcon size={15} />
                            </span>
                          ) : (
                            <a
                              className="icon-btn tiny"
                              href={course.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Mở trang gốc của ${course.title}`}
                              onClick={(event) => event.stopPropagation()}
                            >
                              <ArrowUpRightIcon size={15} />
                            </a>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="course-grid">
              {shown.map((course) => (
                <CourseCard
                  key={course.id}
                  course={course}
                  topics={topicIndex}
                  bookmarked={bookmarks.has(course.id)}
                  onToggleBookmark={onToggleBookmark}
                  onOpen={onOpenCourse}
                />
              ))}
            </div>
          )}

          {visible < sorted.length && (
            <div className="load-more">
              <button type="button" className="btn btn-ghost" onClick={() => setVisible((value) => value + PAGE_SIZE)}>
                Xem thêm {formatNumber(Math.min(PAGE_SIZE, sorted.length - visible))} môn
              </button>
              <span>
                Đang hiển thị {formatNumber(visible)} / {formatNumber(sorted.length)}
              </span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
