import type { CSSProperties } from 'react';
import type { Course, Topic } from '../types';
import { isDemoCourse } from '../lib/data';
import { levelLabel, termVi, truncate } from '../lib/format';
import { StarFilledIcon, StarIcon } from './Icons';

interface TopicTagProps {
  topic?: Topic;
  id: string;
  small?: boolean;
}

export function TopicTag({ topic, id, small }: TopicTagProps) {
  const color = topic?.color ?? '#64748b';
  const style = { '--tag': color } as CSSProperties;
  return (
    <span className={`chip${small ? ' chip-sm' : ''}`} style={style} title={topic?.labelEn}>
      {topic?.label ?? id}
    </span>
  );
}

export function StatusBadges({ course }: { course: Course }) {
  return (
    <span className="badges">
      {course.isNew && <span className="tag tag-new">Mới</span>}
      {course.status === 'upcoming' && <span className="tag tag-upcoming">Sắp mở</span>}
      {(course.isEnded || course.status === 'ended') && <span className="tag tag-ended">Đã kết thúc</span>}
      {course.needsReview && <span className="tag tag-review">Cần kiểm tra</span>}
      {isDemoCourse(course) && <span className="tag tag-demo">DEMO</span>}
    </span>
  );
}

export function SeasonDot({ season }: { season: string }) {
  return <span className={`season-dot season-${season}`} aria-hidden />;
}

interface CourseCardProps {
  course: Course;
  topics: Map<string, Topic>;
  bookmarked: boolean;
  onToggleBookmark: (id: string) => void;
  onOpen: (course: Course) => void;
}

export function CourseCard({ course, topics, bookmarked, onToggleBookmark, onOpen }: CourseCardProps) {
  const demo = isDemoCourse(course);
  return (
    <article className="course-card">
      <div className="course-card-top">
        <span className="uni-chip" title={course.university}>
          {course.university}
        </span>
        <button
          type="button"
          className={`icon-btn tiny bookmark${bookmarked ? ' is-on' : ''}`}
          aria-label={bookmarked ? 'Bỏ lưu môn học' : 'Lưu môn học'}
          aria-pressed={bookmarked}
          onClick={() => onToggleBookmark(course.id)}
        >
          {bookmarked ? <StarFilledIcon size={16} /> : <StarIcon size={16} />}
        </button>
      </div>
      <h3 className="course-card-title">
        <button type="button" onClick={() => onOpen(course)}>
          {course.title}
        </button>
      </h3>
      <div className="course-card-meta">
        {course.courseCode && <code>{course.courseCode}</code>}
        <span className="meta-term">
          <SeasonDot season={course.term?.season ?? 'unknown'} />
          {termVi(course.termLabel)}
        </span>
        <span>{levelLabel(course.level)}</span>
      </div>
      {course.description && <p className="course-card-desc">{truncate(course.description, 150)}</p>}
      <div className="chips">
        {(course.topics ?? []).slice(0, 3).map((id) => (
          <TopicTag key={id} id={id} topic={topics.get(id)} small />
        ))}
        {(course.topics ?? []).length > 3 && (
          <span className="chip chip-sm chip-more">+{(course.topics ?? []).length - 3}</span>
        )}
      </div>
      <div className="course-card-foot">
        <span className="foot-place">
          {course.country} · {course.rankBand ?? 'CSRankings'}
        </span>
        <span className={`foot-source${demo ? ' is-demo' : ''}`}>
          {demo ? 'Dữ liệu minh hoạ' : 'Đã trích xuất'}
        </span>
      </div>
      <StatusBadges course={course} />
    </article>
  );
}

export function ConfidenceMeter({ value }: { value: number }) {
  const pct = Math.round(Math.max(0, Math.min(1, value || 0)) * 100);
  const tone = pct >= 85 ? 'high' : pct >= 70 ? 'mid' : 'low';
  return (
    <div className={`confidence confidence-${tone}`}>
      <div className="confidence-head">
        <span>Độ tin cậy trích xuất</span>
        <strong>{pct}%</strong>
      </div>
      <div className="confidence-track">
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
