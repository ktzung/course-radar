import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Course, Dataset, Filters, OpenLibrary, Page, SortKey, ViewMode } from './types';
import { EMPTY_FILTERS } from './types';
import type { Theme } from './lib/data';
import { aiReady, loadAiSettings, type AiSettings } from './lib/settings';
import { loadStoreConfig, type StoreConfig } from './lib/store';
import {
  applyTheme,
  loadBookmarks,
  loadDataset,
  loadTheme,
  readUrlState,
  saveBookmarks,
  topicMapOf,
  writeUrlState,
} from './lib/data';
import { formatNumber } from './lib/format';
import { loadOpenLibrary } from './lib/library';
import { Header } from './components/Header';
import { Overview } from './components/Overview';
import { CoursesView } from './components/CoursesView';
import { LibraryView } from './components/LibraryView';
import { CoverageView } from './components/CoverageView';
import { Footer } from './components/Footer';
import { DetailDrawer } from './components/DetailDrawer';
import { AiSettingsPanel } from './components/AiSettings';
import { ContactForm } from './components/ContactForm';
import { AlertIcon, ArrowRightIcon, RadarIcon, SparkIcon } from './components/Icons';

const PAGE_TITLES: Record<Page, string> = {
  overview: 'Course Radar — Môn học CNTT từ các đại học hàng đầu',
  courses: 'Thư viện môn học · Course Radar',
  library: 'Giáo trình mở tải về được · Course Radar',
  coverage: 'Độ phủ dữ liệu · Course Radar',
};

export function App() {
  const initial = useMemo(() => readUrlState(), []);
  const [data, setData] = useState<Dataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [page, setPage] = useState<Page>(initial.page);
  const [filters, setFilters] = useState<Filters>(initial.filters);
  const [sort, setSort] = useState<SortKey>(initial.sort);
  const [view, setView] = useState<ViewMode>(initial.view);
  const [theme, setTheme] = useState<Theme>(() => loadTheme());
  const [bookmarks, setBookmarks] = useState<Set<string>>(() => loadBookmarks());
  const [selected, setSelected] = useState<Course | null>(null);
  const [searchFocusToken, setSearchFocusToken] = useState(0);
  const [ai, setAi] = useState<AiSettings>(() => loadAiSettings());
  const [store, setStore] = useState<StoreConfig>(() => loadStoreConfig());
  const [aiOpen, setAiOpen] = useState(false);
  // Kho giáo trình mở chỉ cần thiết khi mở tab đó — tải riêng để trang đầu nhẹ như cũ.
  const [library, setLibrary] = useState<OpenLibrary | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(false);

  // Không được đưa libraryLoading vào danh sách phụ thuộc: đổi cờ này làm effect chạy lại,
  // dọn dẹp lượt cũ giữa chừng, và lời gọi fetch bị cancelled đúng lúc nó vừa xong — tab kẹt trang tải.
  useEffect(() => {
    if (page !== 'library' || library) return;
    let cancelled = false;
    setLibraryLoading(true);
    loadOpenLibrary()
      .then((value) => {
        if (!cancelled) setLibrary(value);
      })
      .finally(() => {
        if (!cancelled) setLibraryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, library]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    loadDataset()
      .then((dataset) => {
        if (!cancelled) setData(dataset);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Lỗi không xác định khi tải dữ liệu.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    saveBookmarks(bookmarks);
  }, [bookmarks]);

  useEffect(() => {
    writeUrlState({ page, filters, sort, view });
  }, [page, filters, sort, view]);

  useEffect(() => {
    document.title = PAGE_TITLES[page];
  }, [page]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      setPage('courses');
      setSearchFocusToken((value) => value + 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const topicIndex = useMemo(() => (data ? topicMapOf(data.topics) : new Map()), [data]);

  const navigate = useCallback((next: Page) => {
    setPage(next);
    setSelected(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const explore = useCallback((patch?: Partial<Filters>) => {
    setFilters({ ...EMPTY_FILTERS, ...(patch ?? {}) });
    setPage('courses');
    setSelected(null);
    window.scrollTo({ top: 0 });
  }, []);

  const showMethod = useCallback(() => {
    setPage('overview');
    setSelected(null);
    window.setTimeout(() => {
      document.getElementById('phuong-phap')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }, []);

  const changeFilters = useCallback((patch: Partial<Filters>) => {
    setFilters((current) => ({ ...current, ...patch }));
  }, []);

  const resetFilters = useCallback(() => setFilters(EMPTY_FILTERS), []);

  const toggleBookmark = useCallback((id: string) => {
    setBookmarks((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const closeDrawer = useCallback(() => setSelected(null), []);
  const openAi = useCallback(() => setAiOpen(true), []);
  const closeAi = useCallback(() => setAiOpen(false), []);

  const demo = data?.meta.mode === 'demo' || data?.meta.mode === 'mixed';

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Bỏ qua điều hướng
      </a>

      <Header
        page={page}
        onNavigate={navigate}
        meta={data?.meta ?? null}
        theme={theme}
        aiOn={aiReady(ai)}
        onOpenAi={openAi}
        onToggleTheme={() => setTheme((value) => (value === 'dark' ? 'light' : 'dark'))}
      />

      {demo && data && (
        <div className="demo-banner" role="status">
          <div className="wrap demo-banner-inner">
            <span className="demo-banner-icon">
              <SparkIcon size={17} />
            </span>
            <p>
              <strong>{data.meta.mode === 'mixed' ? 'Dữ liệu trộn bản demo và bản thật.' : 'Bạn đang xem bản DEMO.'}</strong>{' '}
              {formatNumber(data.meta.totals.courses)} môn minh hoạ để kiểm tra giao diện; liên kết ngoài bị khoá và số
              liệu không phản ánh lịch giảng thật.
            </p>
            <button type="button" className="text-link" onClick={() => navigate('coverage')}>
              Cách tạo dữ liệu thật
              <ArrowRightIcon size={14} />
            </button>
          </div>
        </div>
      )}

      <main id="main" aria-busy={loading}>
        {loading ? (
          <LoadingState />
        ) : error || !data ? (
          <ErrorState message={error} onRetry={() => setReloadKey((value) => value + 1)} />
        ) : page === 'overview' ? (
          <Overview
            data={data}
            topicIndex={topicIndex}
            bookmarks={bookmarks}
            onOpenCourse={setSelected}
            onToggleBookmark={toggleBookmark}
            onExplore={explore}
            onNavigate={navigate}
          />
        ) : page === 'courses' ? (
          <CoursesView
            data={data}
            topicIndex={topicIndex}
            filters={filters}
            sort={sort}
            view={view}
            bookmarks={bookmarks}
            searchFocusToken={searchFocusToken}
            onFiltersChange={changeFilters}
            onFiltersReset={resetFilters}
            onSortChange={setSort}
            onViewChange={setView}
            onToggleBookmark={toggleBookmark}
            onOpenCourse={setSelected}
          />
        ) : page === 'library' ? (
          <LibraryView
            library={library}
            loading={libraryLoading}
            topics={topicIndex}
            radarCourses={data.courses}
            onOpenCourse={setSelected}
          />
        ) : (
          <CoverageView data={data} onExplore={explore} />
        )}
      </main>

      {data && <ContactForm store={store} onOpenSettings={openAi} />}

      {data && <Footer meta={data.meta} onNavigate={navigate} onShowMethod={showMethod} />}

      {selected && data && (
        <DetailDrawer
          course={selected}
          topics={topicIndex}
          bookmarked={bookmarks.has(selected.id)}
          digests={data.digests}
          settings={ai}
          store={store}
          onOpenSettings={openAi}
          onClose={closeDrawer}
          onToggleBookmark={toggleBookmark}
        />
      )}

      <AiSettingsPanel open={aiOpen} onClose={closeAi} onChanged={setAi} onStoreChanged={setStore} />
    </div>
  );
}

function LoadingState() {
  return (
    <div className="wrap loading-state" aria-live="polite">
      <div className="skeleton skeleton-hero" />
      <div className="skeleton-grid">
        {[0, 1, 2, 3, 4].map((index) => (
          <div className="skeleton skeleton-card" key={index} />
        ))}
      </div>
      <p className="loading-label">
        <RadarIcon size={16} />
        Đang tải dữ liệu radar…
      </p>
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <section className="wrap error-state panel">
      <span className="error-icon">
        <AlertIcon size={26} />
      </span>
      <h1>Không tải được dữ liệu</h1>
      <p>{message ?? 'Tệp dữ liệu chưa sẵn sàng.'}</p>
      <p className="error-hint">
        Chạy <code>npm run seed:demo</code> để tạo dữ liệu minh hoạ, hoặc <code>npm run scan</code> để quét dữ liệu
        thật. Trang cần được phục vụ qua HTTP (không mở trực tiếp bằng <code>file://</code>).
      </p>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        Thử lại
      </button>
    </section>
  );
}
