import type { ReactNode, RefObject } from 'react';
import type { Filters } from '../types';
import type { FacetOption, FilterOptions } from '../lib/data';
import { ChevronDownIcon, RotateIcon, SlidersIcon } from './Icons';

interface FilterSectionProps {
  title: string;
  hint?: string;
  children: ReactNode;
}

function FilterSection({ title, hint, children }: FilterSectionProps) {
  return (
    <section className="filter-section">
      <h3>
        {title}
        {hint && <span>{hint}</span>}
      </h3>
      {children}
    </section>
  );
}

function ChipGroup({
  options,
  selected,
  onToggle,
}: {
  options: FacetOption[];
  selected: string[];
  onToggle: (value: string) => void;
}) {
  if (!options.length) return <p className="filter-empty">Chưa có lựa chọn.</p>;
  return (
    <div className="filter-chips">
      {options.map((option) => {
        const active = selected.includes(option.value);
        return (
          <button
            key={option.value}
            type="button"
            className={`filter-chip${active ? ' is-on' : ''}`}
            aria-pressed={active}
            title={option.label}
            onClick={() => onToggle(option.value)}
          >
            {option.color && <span className="dot" style={{ background: option.color }} />}
            <span className="filter-chip-label">{option.label}</span>
            <span className="filter-chip-count">{option.count}</span>
          </button>
        );
      })}
    </div>
  );
}

interface FiltersPanelProps {
  options: FilterOptions;
  filters: Filters;
  activeCount: number;
  savedCount: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (patch: Partial<Filters>) => void;
  onReset: () => void;
  onToggleTopic: (value: string) => void;
  onToggleRegion: (value: string) => void;
  onToggleLevel: (value: string) => void;
  onToggleTerm: (value: string) => void;
  onToggleBand: (value: string) => void;
  panelRef?: RefObject<HTMLElement | null>;
}

export function FiltersPanel({
  options,
  filters,
  activeCount,
  savedCount,
  open,
  onOpenChange,
  onChange,
  onReset,
  onToggleTopic,
  onToggleRegion,
  onToggleLevel,
  onToggleTerm,
  onToggleBand,
  panelRef,
}: FiltersPanelProps) {
  return (
    <aside ref={panelRef} className={`filters panel${open ? ' is-open' : ''}`} aria-label="Bộ lọc môn học">
      <div className="filters-head">
        <h2>
          <SlidersIcon size={17} />
          Bộ lọc
          {activeCount > 0 && <span className="filter-badge">{activeCount}</span>}
        </h2>
        <div className="filters-actions">
          <button type="button" className="text-link" onClick={onReset} disabled={activeCount === 0}>
            <RotateIcon size={14} />
            Xoá
          </button>
          <button
            type="button"
            className="filters-collapse"
            aria-expanded={open}
            onClick={() => onOpenChange(!open)}
          >
            <ChevronDownIcon size={16} />
          </button>
        </div>
      </div>

      <div className="filters-body">
        <FilterSection title="Chủ đề" hint="chọn nhiều">
          <ChipGroup options={options.topics} selected={filters.topics} onToggle={onToggleTopic} />
        </FilterSection>

        <FilterSection title="Khu vực">
          <ChipGroup options={options.regions} selected={filters.regions} onToggle={onToggleRegion} />
        </FilterSection>

        <FilterSection title="Học kỳ">
          <ChipGroup options={options.terms} selected={filters.terms} onToggle={onToggleTerm} />
        </FilterSection>

        <FilterSection title="Cấp độ">
          <ChipGroup options={options.levels} selected={filters.levels} onToggle={onToggleLevel} />
        </FilterSection>

        <FilterSection title="Xếp hạng QS">
          <ChipGroup options={options.bands} selected={filters.bands} onToggle={onToggleBand} />
        </FilterSection>

        <FilterSection title="Quốc gia">
          <div className="select-wrap">
            <select
              className="select"
              value={filters.countries[0] ?? ''}
              onChange={(event) => onChange({ countries: event.target.value ? [event.target.value] : [] })}
              aria-label="Lọc theo quốc gia"
            >
              <option value="">Tất cả quốc gia</option>
              {options.countries.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label} ({option.count})
                </option>
              ))}
            </select>
            <ChevronDownIcon size={15} />
          </div>
        </FilterSection>

        <FilterSection title="Trạng thái">
          <div className="switch-list">
            <label className="switch">
              <input
                type="checkbox"
                checked={filters.onlyNew}
                onChange={(event) => onChange({ onlyNew: event.target.checked })}
              />
              <span className="switch-track" aria-hidden />
              <span>Chỉ môn mới trong 7 ngày</span>
            </label>
            <label className="switch">
              <input
                type="checkbox"
                checked={filters.onlySyllabus}
                onChange={(event) => onChange({ onlySyllabus: event.target.checked })}
              />
              <span className="switch-track" aria-hidden />
              <span>Có đề cương / syllabus</span>
            </label>
            <label className="switch">
              <input
                type="checkbox"
                checked={filters.onlyBookmarks}
                onChange={(event) => onChange({ onlyBookmarks: event.target.checked })}
              />
              <span className="switch-track" aria-hidden />
              <span>Chỉ môn đã lưu ({savedCount})</span>
            </label>
          </div>
        </FilterSection>
      </div>
    </aside>
  );
}
