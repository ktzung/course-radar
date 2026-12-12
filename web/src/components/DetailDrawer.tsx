import { useEffect, useRef } from 'react';
import type { Course, DigestFile, Material, Topic } from '../types';
import type { AiSettings } from '../lib/settings';
import type { StoreConfig } from '../lib/store';
import { isDemoCourse } from '../lib/data';
import {
  formatDate,
  formatDateTime,
  isSafeHttpUrl,
  levelLabel,
  regionLabel,
  termVi,
} from '../lib/format';
import { ConfidenceMeter, SeasonDot, StatusBadges, TopicTag } from './CourseBits';
import { CommunityBlock } from './CommunityBlock';
import { DigestBlock } from './DigestBlock';
import {
  AlertIcon,
  ArrowUpRightIcon,
  BookIcon,
  CheckIcon,
  CloseIcon,
  ExternalIcon,
  LayersIcon,
  LockIcon,
  ShieldIcon,
  StarFilledIcon,
  StarIcon,
} from './Icons';

const RECENCY_VI: Record<string, string> = {
  term: 'Học kỳ ghi trên trang',
  dateModified: 'Ngày sửa đổi của trang',
  lastModified: 'HTTP Last-Modified',
  urlTerm: 'Mã học kỳ trong URL',
  urlYear: 'Năm trong URL',
  pageYear: 'Năm xuất hiện trên trang',
  none: 'Không đủ bằng chứng',
};

const RESOURCE_TYPE_VI: Record<string, string> = {
  syllabus: 'Đề cương',
  schedule: 'Lịch học',
  lecture: 'Bài giảng',
  slides: 'Slide',
  video: 'Video',
  assignment: 'Bài tập',
  lab: 'Lab',
  project: 'Đồ án',
  textbook: 'Giáo trình',
  other: 'Tài nguyên',
};

const RESOURCE_ORDER: Record<string, number> = {
  syllabus: 0,
  schedule: 1,
  lecture: 2,
  slides: 2,
  video: 3,
  assignment: 4,
  lab: 5,
  project: 5,
  textbook: 6,
  other: 7,
};

function urlKey(value: string): string {
  try {
    const url = new URL(value);
    url.hash = '';
    return url.toString().replace(/\/$/, '').toLowerCase();
  } catch {
    return value.trim().toLowerCase();
  }
}

function resourceLocation(value: string): string {
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^www\./, '');
    const path = decodeURIComponent(url.pathname).replace(/\/$/, '');
    const full = `${host}${path}${url.search}`;
    if (full.length <= 68) return full;
    const segments = path.split('/').filter(Boolean);
    const tail = segments.length ? segments[segments.length - 1] : '';
    const compact = `${host}/…/${tail}${url.search}`;
    return compact.length > 68 ? `${compact.slice(0, 65)}…` : compact;
  } catch {
    return value;
  }
}

function hostOf(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./, '');
  } catch {
    return value;
  }
}

function buildResources(course: Course, syllabusUrl: string | null): Material[] {
  const resources: Material[] = [];
  const seen = new Set<string>();
  const push = (material: Material) => {
    if (!isSafeHttpUrl(material.url)) return;
    const key = urlKey(material.url);
    if (seen.has(key)) return;
    seen.add(key);
    resources.push(material);
  };

  for (const material of course.materials ?? []) push(material);
  if (syllabusUrl) push({ type: 'syllabus', label: 'Đề cương môn học', url: syllabusUrl });

  return resources.sort(
    (a, b) => (RESOURCE_ORDER[a.type] ?? RESOURCE_ORDER.other) - (RESOURCE_ORDER[b.type] ?? RESOURCE_ORDER.other),
  );
}

interface DetailDrawerProps {
  course: Course;
  topics: Map<string, Topic>;
  bookmarked: boolean;
  digests: DigestFile | null;
  settings: AiSettings;
  store: StoreConfig;
  onOpenSettings: () => void;
  onClose: () => void;
  onToggleBookmark: (id: string) => void;
}

export function DetailDrawer({
  course,
  topics,
  bookmarked,
  digests,
  settings,
  store,
  onOpenSettings,
  onClose,
  onToggleBookmark,
}: DetailDrawerProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const demo = isDemoCourse(course);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      // Hộp cấu hình AI phủ trên drawer — để nó nhận phím Escape trước, đóng cả hai cùng lúc là hỏng.
      if (document.querySelector('.ai-modal-root')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !drawerRef.current) return;
      const focusable = drawerRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const syllabusUrl = course.syllabusUrl && isSafeHttpUrl(course.syllabusUrl) ? course.syllabusUrl : null;
  const courseUrl = isSafeHttpUrl(course.url) ? course.url : null;
  const resources = buildResources(course, syllabusUrl);

  return (
    <div className="drawer-root">
      <div className="drawer-backdrop" onClick={onClose} />
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
        ref={drawerRef}
      >
        <header className="drawer-head">
          <span className="drawer-eyebrow">{course.university}</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Đóng chi tiết" ref={closeRef}>
            <CloseIcon size={18} />
          </button>
        </header>

        <div className="drawer-scroll">
          <div className="drawer-title-block">
            <StatusBadges course={course} />
            <h2 id="drawer-title">{course.title}</h2>
            <div className="drawer-meta">
              {course.courseCode && <code>{course.courseCode}</code>}
              <span className="term-cell">
                <SeasonDot season={course.term?.season ?? 'unknown'} />
                {termVi(course.termLabel)}
              </span>
              <span className="level-pill">{levelLabel(course.level)}</span>
            </div>
          </div>

          <div className="drawer-actions">
            {demo || !courseUrl ? (
              <span className="btn btn-primary is-disabled" aria-disabled="true">
                <LockIcon size={16} />
                Liên kết chỉ có ở dữ liệu thật
              </span>
            ) : (
              <a className="btn btn-primary" href={courseUrl} target="_blank" rel="noopener noreferrer">
                Mở trang môn
                <ExternalIcon size={16} />
              </a>
            )}
            {!demo && syllabusUrl && (
              <a className="btn btn-ghost" href={syllabusUrl} target="_blank" rel="noopener noreferrer">
                <BookIcon size={16} />
                Đề cương
              </a>
            )}
            <button
              type="button"
              className={`btn btn-ghost${bookmarked ? ' is-on' : ''}`}
              onClick={() => onToggleBookmark(course.id)}
              aria-pressed={bookmarked}
            >
              {bookmarked ? <StarFilledIcon size={16} /> : <StarIcon size={16} />}
              {bookmarked ? 'Đã lưu' : 'Lưu môn'}
            </button>
          </div>

          {demo && (
            <div className="inline-note note-amber">
              <AlertIcon size={17} />
              <p>
                <strong>Dữ liệu minh hoạ.</strong> Bản ghi này được tạo để trình diễn giao diện, không phải lịch giảng
                thật. Liên kết ngoài được khoá và nội dung không dùng cho quyết định học vụ.
              </p>
            </div>
          )}

          <section className="drawer-section">
            <h3>
              <LayersIcon size={17} />
              Tài nguyên khoá học
              <span className="resource-count">{resources.length} mục</span>
            </h3>
            {resources.length > 0 ? (
              <ul className="resource-list">
                {resources.map((resource) => (
                  <li className="resource-item" key={`${resource.type}-${resource.url}`}>
                    <span className="resource-type">
                      {RESOURCE_TYPE_VI[resource.type] ?? RESOURCE_TYPE_VI.other}
                    </span>
                    <div className="resource-main">
                      {demo ? (
                        <span className="resource-link is-locked" title="Liên kết chỉ có ở dữ liệu thật">
                          {resource.label}
                          <LockIcon size={12} />
                        </span>
                      ) : (
                        <a
                          className="resource-link"
                          href={resource.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {resource.format && (
                            <span className="fmt-badge" title={`Định dạng ${resource.format.toUpperCase()}`}>
                              {resource.format.toUpperCase()}
                            </span>
                          )}
                          {resource.label}
                          <ArrowUpRightIcon size={13} />
                        </a>
                      )}
                      <span className="resource-url" title={resource.url}>
                        {resourceLocation(resource.url)}
                      </span>
                      {resource.via && !demo && (
                        <span className="resource-via" title={resource.via}>
                          từ trang {hostOf(resource.via)}
                        </span>
                      )}
                      {!demo && resource.verified && (
                        <span className="resource-verified" title="Liên kết đã được kiểm tra, tải hoặc xem được">
                          <CheckIcon size={11} />
                          Đã kiểm tra
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="resource-empty">
                Chưa trích xuất được tài nguyên chi tiết từ trang môn.
                {demo ? ' Bản demo không kèm tài nguyên thật.' : ' Mở trang môn để xem đề cương và lịch học.'}
              </p>
            )}
          </section>

          <DigestBlock
            course={course}
            demo={demo}
            digests={digests}
            settings={settings}
            onOpenSettings={onOpenSettings}
          />

          <CommunityBlock course={course} demo={demo} store={store} onOpenSettings={onOpenSettings} />

          <section className="drawer-section">
            <h3>Giới thiệu</h3>
            <p className="drawer-desc">
              {course.description?.trim() || 'Chưa trích xuất được mô tả cho môn học này.'}
            </p>
          </section>

          {(course.topics ?? []).length > 0 && (
            <section className="drawer-section">
              <h3>Chủ đề</h3>
              <div className="chips">
                {(course.topics ?? []).map((id) => (
                  <TopicTag key={id} id={id} topic={topics.get(id)} />
                ))}
              </div>
            </section>
          )}

          <section className="drawer-section">
            <h3>Thông tin</h3>
            <dl className="fact-grid">
              <div>
                <dt>Đại học</dt>
                <dd>{course.university}</dd>
              </div>
              <div>
                <dt>Quốc gia</dt>
                <dd>{course.country || '—'}</dd>
              </div>
              <div>
                <dt>Khu vực</dt>
                <dd>{regionLabel(course.region)}</dd>
              </div>
              <div>
                <dt>Xếp hạng</dt>
                <dd>{course.rankBand ? `QS ${course.rankBand}` : 'CSRankings'}</dd>
              </div>
              <div>
                <dt>Học kỳ</dt>
                <dd>{course.term?.label ?? course.termLabel ?? '—'}</dd>
              </div>
              <div>
                <dt>Cấp độ</dt>
                <dd>{levelLabel(course.level)}</dd>
              </div>
              <div>
                <dt>Tín chỉ</dt>
                <dd>{course.credits ?? '—'}</dd>
              </div>
              <div>
                <dt>Ngôn ngữ</dt>
                <dd>{course.language === 'en' ? 'Tiếng Anh' : course.language || '—'}</dd>
              </div>
              <div className="fact-wide">
                <dt>Giảng viên</dt>
                <dd>{(course.instructors ?? []).length ? course.instructors.join(', ') : '—'}</dd>
              </div>
              <div>
                <dt>Thấy lần đầu</dt>
                <dd>{formatDate(course.firstSeen)}</dd>
              </div>
              <div>
                <dt>Kiểm chứng gần nhất</dt>
                <dd>{formatDate(course.lastVerified)}</dd>
              </div>
            </dl>
          </section>

          <section className="drawer-section evidence">
            <h3>
              <ShieldIcon size={17} />
              Bằng chứng trích xuất
            </h3>
            {course.evidence?.quote ? (
              <blockquote>“{course.evidence.quote}”</blockquote>
            ) : (
              <p className="drawer-desc">Không có câu trích lưu kèm.</p>
            )}
            <dl className="evidence-grid">
              <div>
                <dt>Căn cứ thời gian</dt>
                <dd>{RECENCY_VI[course.recencyBasis] ?? course.recencyBasis}</dd>
              </div>
              <div>
                <dt>Học kỳ đọc được</dt>
                <dd>{course.evidence?.termText ?? course.termLabel ?? '—'}</dd>
              </div>
              <div>
                <dt>HTTP status</dt>
                <dd>{course.evidence?.httpStatus ?? '—'}</dd>
              </div>
              <div>
                <dt>Tải lúc</dt>
                <dd>{formatDateTime(course.evidence?.fetchedAt ?? course.lastVerified)}</dd>
              </div>
              <div className="fact-wide">
                <dt>URL cuối</dt>
                <dd className="url-cell" title={course.evidence?.finalUrl ?? course.url}>
                  {course.evidence?.finalUrl ?? course.url}
                </dd>
              </div>
              <div>
                <dt>Nguồn</dt>
                <dd>{course.source === 'demo' ? 'Dữ liệu minh hoạ' : 'Pipeline tự động'}</dd>
              </div>
            </dl>
            <ConfidenceMeter value={course.confidence} />
          </section>

          <p className="drawer-foot">
            Dữ liệu được trích xuất tự động trong cửa sổ 2 năm. Luôn mở trang gốc để kiểm tra lịch giảng, điều kiện
            tiên quyết và thông tin mới nhất trước khi sử dụng.
          </p>
        </div>
      </aside>
    </div>
  );
}
