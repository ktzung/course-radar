import type { CSSProperties } from 'react';
import { formatNumber, percent, regionLabel } from '../lib/format';
import type { Facet } from '../types';

interface TopicBarItem {
  value: string;
  label: string;
  count: number;
  color?: string;
}

interface TopicBarsProps {
  items: TopicBarItem[];
  total: number;
  active?: string[];
  onToggle?: (id: string) => void;
}

export function TopicBars({ items, total, active = [], onToggle }: TopicBarsProps) {
  const max = Math.max(1, ...items.map((item) => item.count));
  if (!items.length) return <EmptyChart label="Chưa có chủ đề nào được gán." />;
  return (
    <div className="topic-bars">
      {items.map((item) => {
        const isActive = active.includes(item.value);
        const className = `topic-bar${isActive ? ' is-active' : ''}${onToggle ? ' is-clickable' : ''}`;
        const content = (
          <>
            <span className="topic-bar-head">
              <span className="topic-bar-label">{item.label}</span>
              <span className="topic-bar-count">
                {formatNumber(item.count)}
                <span className="topic-bar-pct">{percent(item.count, total)}%</span>
              </span>
            </span>
            <span className="topic-bar-track">
              <span
                className="topic-bar-fill"
                style={{ width: `${Math.max(item.count ? 4 : 0, (item.count / max) * 100)}%`, background: item.color ?? 'var(--accent)' }}
              />
            </span>
          </>
        );
        return onToggle ? (
          <button
            type="button"
            key={item.value}
            className={className}
            aria-pressed={isActive}
            onClick={() => onToggle(item.value)}
          >
            {content}
          </button>
        ) : (
          <div key={item.value} className={className}>
            {content}
          </div>
        );
      })}
    </div>
  );
}

interface DonutProps {
  items: Facet[];
  total: number;
  onSelect?: (label: string) => void;
}

const DONUT_COLORS = ['#0f766e', '#2563eb', '#b45309', '#7c3aed', '#be123c', '#4d7c0f'];

export function RegionDonut({ items, total, onSelect }: DonutProps) {
  if (!items.length) return <EmptyChart label="Chưa có dữ liệu khu vực." />;
  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const segments = items.map((item, index) => {
    const fraction = total ? item.count / total : 0;
    const length = fraction * circumference;
    const segment = {
      ...item,
      color: DONUT_COLORS[index % DONUT_COLORS.length],
      length,
      offset,
    };
    offset += length;
    return segment;
  });

  return (
    <div className="donut-wrap">
      <div className="donut">
        <svg viewBox="0 0 200 200" role="img" aria-label={`Phân bố theo khu vực: ${segments.map((item) => `${regionLabel(item.label)} ${item.count}`).join(', ')}`}>
          <circle cx="100" cy="100" r={radius} className="donut-track" strokeWidth="22" fill="none" />
          {segments.map((segment) => (
            <circle
              key={segment.label}
              cx="100"
              cy="100"
              r={radius}
              fill="none"
              stroke={segment.color}
              strokeWidth="22"
              strokeDasharray={`${Math.max(segment.length - 2, 0)} ${circumference - Math.max(segment.length - 2, 0)}`}
              strokeDashoffset={-segment.offset}
              strokeLinecap="butt"
              transform="rotate(-90 100 100)"
            >
              <title>{`${regionLabel(segment.label)}: ${segment.count} môn`}</title>
            </circle>
          ))}
        </svg>
        <div className="donut-center">
          <strong>{formatNumber(total)}</strong>
          <span>môn học</span>
        </div>
      </div>
      <ul className="donut-legend">
        {segments.map((segment) => (
          <li key={segment.label}>
            <button
              type="button"
              className="donut-legend-btn"
              onClick={() => onSelect?.(segment.label)}
              disabled={!onSelect}
            >
              <span className="dot" style={{ background: segment.color }} />
              <span className="donut-legend-label">{regionLabel(segment.label)}</span>
              <span className="donut-legend-value">{formatNumber(segment.count)}</span>
              <span className="donut-legend-pct">{percent(segment.count, total)}%</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface TimelineProps {
  data: { week: string; count: number }[];
}

export function TimelineChart({ data }: TimelineProps) {
  if (!data.length) return <EmptyChart label="Chưa có dữ liệu theo tuần." />;
  const max = Math.max(1, ...data.map((item) => item.count));
  const total = data.reduce((sum, item) => sum + item.count, 0);
  const label = (iso: string) => {
    const date = new Date(`${iso}T00:00:00Z`);
    return `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  };
  return (
    <div className="timeline">
      <div className="timeline-plot" role="img" aria-label={`Số môn mới phát hiện theo tuần, tổng ${total} môn trong 12 tuần`}>
        {data.map((item, index) => (
          <div className="timeline-col" key={item.week}>
            <span className="timeline-value">{item.count > 0 ? item.count : ''}</span>
            <span
              className={`timeline-bar${index === data.length - 1 ? ' is-current' : ''}`}
              style={{ height: `${Math.max(item.count ? 6 : 1, (item.count / max) * 100)}%` }}
              title={`Tuần ${label(item.week)}: ${item.count} môn mới`}
            />
            <span className="timeline-x">{index % 3 === 0 || index === data.length - 1 ? label(item.week) : ''}</span>
          </div>
        ))}
      </div>
      <p className="chart-note">
        Tổng <strong>{formatNumber(total)}</strong> môn được phát hiện trong 12 tuần gần nhất (theo ngày thấy lần đầu).
      </p>
    </div>
  );
}

interface LevelProps {
  items: Facet[];
  total: number;
}

const LEVEL_ORDER = ['intro', 'core', 'advanced', 'graduate', 'unknown'];
const LEVEL_COLORS: Record<string, string> = {
  intro: '#5eead4',
  core: '#0f766e',
  advanced: '#d97706',
  graduate: '#7c3aed',
  unknown: '#94a3b8',
};
const LEVEL_LABELS: Record<string, string> = {
  intro: 'Nhập môn',
  core: 'Cốt lõi',
  advanced: 'Nâng cao',
  graduate: 'Sau đại học',
  unknown: 'Khác',
};

export function LevelSplit({ items, total }: LevelProps) {
  if (!items.length || !total) return <EmptyChart label="Chưa có dữ liệu cấp độ." />;
  const ordered = [...items].sort(
    (a, b) => LEVEL_ORDER.indexOf(a.label) - LEVEL_ORDER.indexOf(b.label),
  );
  return (
    <div className="level-split">
      <div className="level-track" role="img" aria-label={ordered.map((item) => `${LEVEL_LABELS[item.label] ?? item.label}: ${item.count}`).join(', ')}>
        {ordered.map((item) => (
          <span
            key={item.label}
            className="level-seg"
            style={{
              width: `${(item.count / total) * 100}%`,
              background: LEVEL_COLORS[item.label] ?? '#94a3b8',
            }}
            title={`${LEVEL_LABELS[item.label] ?? item.label}: ${item.count} môn`}
          />
        ))}
      </div>
      <ul className="level-legend">
        {ordered.map((item) => (
          <li key={item.label}>
            <span className="dot" style={{ background: LEVEL_COLORS[item.label] ?? '#94a3b8' }} />
            <span>{LEVEL_LABELS[item.label] ?? item.label}</span>
            <strong>{formatNumber(item.count)}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface SparkBarsProps {
  data: { week: string; count: number }[];
  tone?: string;
}

export function SparkBars({ data, tone = 'var(--accent)' }: SparkBarsProps) {
  const max = Math.max(1, ...data.map((item) => item.count));
  const style = { '--spark-tone': tone } as CSSProperties;
  return (
    <span className="spark-bars" style={style} aria-hidden>
      {data.map((item) => (
        <span
          key={item.week}
          style={{ height: `${Math.max(item.count ? 12 : 4, (item.count / max) * 100)}%` }}
        />
      ))}
    </span>
  );
}

function EmptyChart({ label }: { label: string }) {
  return <p className="chart-empty">{label}</p>;
}
