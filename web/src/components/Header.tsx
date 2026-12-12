import { useEffect, useState } from 'react';
import type { Meta, Page } from '../types';
import type { Theme } from '../lib/data';
import { countdownParts, formatDateTime, formatNumber } from '../lib/format';
import { ClockIcon, MoonIcon, RadarIcon, SparkIcon, SunIcon } from './Icons';

interface HeaderProps {
  page: Page;
  onNavigate: (page: Page) => void;
  meta: Meta | null;
  theme: Theme;
  aiOn: boolean;
  onOpenAi: () => void;
  onToggleTheme: () => void;
}

const NAV: { id: Page; label: string }[] = [
  { id: 'overview', label: 'Tổng quan' },
  { id: 'courses', label: 'Môn học' },
  { id: 'library', label: 'Giáo trình mở' },
  { id: 'coverage', label: 'Độ phủ' },
];

function NextUpdate({ meta }: { meta: Meta }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), 30000);
    return () => window.clearInterval(timer);
  }, []);
  const { label, short } = countdownParts(meta.nextUpdateAt);
  return (
    <span className="update-pill" title={`${label} · ${formatDateTime(meta.nextUpdateAt)}`}>
      <span className="pulse-dot" aria-hidden />
      <ClockIcon size={14} />
      <span className="update-pill-label">Hằng ngày</span>
      <span className="update-pill-time">{short}</span>
    </span>
  );
}

export function Header({ page, onNavigate, meta, theme, aiOn, onOpenAi, onToggleTheme }: HeaderProps) {
  return (
    <header className="site-header">
      <div className="wrap header-inner">
        <button type="button" className="brand" onClick={() => onNavigate('overview')} aria-label="Course Radar — về trang tổng quan">
          <span className="brand-mark">
            <RadarIcon size={24} strokeWidth={1.6} />
          </span>
          <span className="brand-text">
            <strong>Course Radar</strong>
            <small>CS · IT · tuyển chọn</small>
          </span>
        </button>

        <nav className="nav" aria-label="Điều hướng chính">
          {NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-btn${page === item.id ? ' is-active' : ''}`}
              aria-current={page === item.id ? 'page' : undefined}
              onClick={() => onNavigate(item.id)}
            >
              {item.label}
              {item.id === 'courses' && meta ? (
                <span className="nav-count">{formatNumber(meta.totals.courses)}</span>
              ) : null}
            </button>
          ))}
        </nav>

        <div className="header-actions">
          <a className="btn btn-ghost btn-sm" href="remote.html">Việc remote</a>
          <button
            type="button"
            className={`btn btn-ghost btn-sm ai-trigger${aiOn ? ' is-on' : ''}`}
            onClick={onOpenAi}
            title={aiOn ? 'AI tóm tắt đã cấu hình trên trình duyệt này' : 'Khai endpoint AI để tóm tắt môn học ngay trong trình duyệt'}
          >
            <SparkIcon size={15} />
            <span className="ai-label">AI</span>
            <span className={`ai-dot${aiOn ? ' is-ready' : ''}`} aria-hidden />
          </button>
          {meta && <NextUpdate meta={meta} />}
          <button
            type="button"
            className="icon-btn theme-toggle"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
            title={theme === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'}
          >
            {theme === 'dark' ? <SunIcon size={18} /> : <MoonIcon size={18} />}
          </button>
        </div>
      </div>
    </header>
  );
}
