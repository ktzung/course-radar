import { useEffect, useMemo, useState } from 'react';
import type { Dataset, Filters } from '../types';
import { coverageSort } from '../lib/data';
import {
  formatDateTime,
  formatNumber,
  normalizeSearch,
  percent,
  regionLabel,
  relativeTime,
} from '../lib/format';
import {
  AlertIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  GlobeIcon,
  LockIcon,
  RadarIcon,
  SearchIcon,
  ShieldIcon,
} from './Icons';

const PAGE_SIZE = 50;

interface CoverageViewProps {
  data: Dataset;
  onExplore: (patch?: Partial<Filters>) => void;
}

export function CoverageView({ data, onExplore }: CoverageViewProps) {
  const [q, setQ] = useState('');
  const [region, setRegion] = useState('');
  const [visible, setVisible] = useState(PAGE_SIZE);

  const rows = useMemo(() => coverageSort(data.coverage), [data.coverage]);
  const regions = useMemo(
    () => [...new Set(rows.map((row) => row.region))].sort((a, b) => a.localeCompare(b, 'vi')),
    [rows],
  );
  const query = normalizeSearch(q);
  const filtered = useMemo(
    () =>
      rows.filter((row) => {
        if (region && row.region !== region) return false;
        if (query && !normalizeSearch(`${row.name} ${row.domain} ${row.country}`).includes(query)) return false;
        return true;
      }),
    [rows, region, query],
  );

  useEffect(() => {
    setVisible(PAGE_SIZE);
  }, [q, region]);

  const scanned = data.meta.coverage.scanned;
  const configured = data.meta.coverage.configured;
  const withCourses = data.meta.coverage.withCourses;
  const lastRun = data.meta.lastRun;
  const acceptedRate = lastRun ? percent(lastRun.accepted ?? 0, (lastRun.accepted ?? 0) + (lastRun.rejected ?? 0)) : 0;
  const shown = filtered.slice(0, visible);

  return (
    <>
      <section className="wrap page-head">
        <div>
          <p className="eyebrow">Minh bạch</p>
          <h1>Độ phủ &amp; sức khoẻ dữ liệu</h1>
          <p className="page-sub">
            {formatNumber(scanned)} / {formatNumber(configured)} trường đã có ít nhất một lượt quét · cập nhật{' '}
            {formatDateTime(data.meta.generatedAt)}
          </p>
        </div>
        <div className="page-head-actions">
          <span className={`mode-chip mode-${data.meta.mode}`}>
            {data.meta.mode === 'demo' ? 'Dữ liệu minh hoạ' : data.meta.mode === 'empty' ? 'Chưa có dữ liệu' : 'Dữ liệu thật'}
          </span>
        </div>
      </section>

      <div className="wrap">
        <div className="coverage-top">
          <article className="panel progress-card">
            <header className="panel-head">
              <div>
                <h2>Tiến độ phủ</h2>
                <p>Mỗi tuần pipeline quét thêm một phần danh sách theo chủ đề xoay vòng.</p>
              </div>
              <span className="panel-badge">{percent(scanned, configured)}%</span>
            </header>
            <div
              className="progress-track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={configured}
              aria-valuenow={scanned}
              aria-label={`Đã quét ${scanned} trên ${configured} trường`}
            >
              <span style={{ width: `${percent(scanned, configured)}%` }} />
            </div>
            <div className="mini-stats">
              <div>
                <span>Đã quét</span>
                <strong>{formatNumber(scanned)}</strong>
              </div>
              <div>
                <span>Có môn học</span>
                <strong>{formatNumber(withCourses)}</strong>
              </div>
              <div>
                <span>Môn đang hiển thị</span>
                <strong>{formatNumber(data.meta.totals.courses)}</strong>
              </div>
              <div>
                <span>Trường đã cấu hình</span>
                <strong>{formatNumber(configured)}</strong>
              </div>
            </div>
            <p className="chart-note">
              Độ phủ tăng dần theo từng vòng quét. Trường chưa có môn có thể đã quét nhưng không tìm thấy trang đủ
              bằng chứng trong cửa sổ từ {data.meta.minTermYear}.
            </p>
          </article>

          <article className="panel run-card">
            <header className="panel-head">
              <div>
                <h2>Lượt quét gần nhất</h2>
                <p>{lastRun?.finishedAt ? `Kết thúc ${relativeTime(lastRun.finishedAt)}` : 'Chưa có lượt quét thật'}</p>
              </div>
            </header>
            {lastRun ? (
              <>
                <dl className="run-grid">
                  <div>
                    <dt>Truy vấn</dt>
                    <dd>{formatNumber(lastRun.queries)}</dd>
                  </div>
                  <div>
                    <dt>Trang tải</dt>
                    <dd>{formatNumber(lastRun.pages)}</dd>
                  </div>
                  <div>
                    <dt>Nhận</dt>
                    <dd>{formatNumber(lastRun.accepted)}</dd>
                  </div>
                  <div>
                    <dt>Loại</dt>
                    <dd>{formatNumber(lastRun.rejected)}</dd>
                  </div>
                  <div>
                    <dt>Gọi LLM</dt>
                    <dd>{formatNumber(lastRun.llmCalls)}</dd>
                  </div>
                  <div>
                    <dt>Lỗi</dt>
                    <dd>{formatNumber(lastRun.errors)}</dd>
                  </div>
                </dl>
                <div className="run-rate">
                  <span>Tỉ lệ chấp nhận</span>
                  <strong>{acceptedRate}%</strong>
                </div>
                <p className="run-time">{formatDateTime(lastRun.startedAt)} → {formatDateTime(lastRun.finishedAt)}</p>
                {data.meta.mode === 'demo' && (
                  <p className="run-time">Số liệu mô phỏng cho bản DEMO; lượt quét thật sẽ thay thế sau lần chạy đầu tiên.</p>
                )}
              </>
            ) : (
              <p className="chart-empty">
                Bản DEMO chưa chạy qua mạng. Khi cấu hình khóa tìm kiếm và chạy <code>npm run scan</code>, phần này
                hiển thị số truy vấn, trang tải và tỉ lệ chấp nhận thực tế.
              </p>
            )}
          </article>
        </div>

        <section className="panel coverage-panel" aria-labelledby="coverage-table-title">
          <div className="coverage-toolbar">
            <div>
              <h2 id="coverage-table-title">Danh sách trường</h2>
              <p>
                {formatNumber(filtered.length)} trường khớp bộ lọc · ưu tiên trường có nhiều môn
              </p>
            </div>
            <div className="coverage-controls">
              <div className="search-field search-sm">
                <SearchIcon size={16} />
                <input
                  type="search"
                  value={q}
                  onChange={(event) => setQ(event.target.value)}
                  placeholder="Tìm trường hoặc tên miền…"
                  aria-label="Tìm trường"
                />
              </div>
              <div className="select-wrap">
                <select
                  className="select"
                  value={region}
                  onChange={(event) => setRegion(event.target.value)}
                  aria-label="Lọc theo khu vực"
                >
                  <option value="">Tất cả khu vực</option>
                  {regions.map((item) => (
                    <option key={item} value={item}>
                      {regionLabel(item)}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon size={15} />
              </div>
            </div>
          </div>

          <div className="table-wrap coverage-table-wrap">
            <table className="coverage-table">
              <caption className="sr-only">Danh sách các trường đã cấu hình và số môn tìm được</caption>
              <thead>
                <tr>
                  <th scope="col">Trường</th>
                  <th scope="col">Khu vực</th>
                  <th scope="col">Danh sách</th>
                  <th scope="col">Môn</th>
                  <th scope="col">Lần quét cuối</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => {
                  const state = row.courses > 0 ? 'has' : row.lastScannedAt ? 'scanned' : 'idle';
                  return (
                    <tr key={row.domain}>
                      <td>
                        <span className="uni-name">{row.name}</span>
                        <span className="uni-sub">{row.domain}</span>
                      </td>
                      <td>
                        <span className="region-cell">
                          <GlobeIcon size={14} />
                          {regionLabel(row.region)}
                        </span>
                        <span className="uni-sub">{row.country}</span>
                      </td>
                      <td>
                        <span className="list-badges">
                          {(row.lists ?? []).map((list) => (
                            <span key={list} className={`tag tag-list${list === 'QS' ? ' is-qs' : ''}`}>
                              {list}
                            </span>
                          ))}
                          {row.rankBand && <span className="uni-sub">QS {row.rankBand}</span>}
                        </span>
                      </td>
                      <td>
                        {row.courses > 0 ? (
                          <button
                            type="button"
                            className="course-count-btn"
                            onClick={() => onExplore({ q: row.name })}
                            title={`Xem ${row.courses} môn của ${row.name}`}
                          >
                            {formatNumber(row.courses)}
                            <ArrowRightIcon size={13} />
                          </button>
                        ) : (
                          <span className="course-count zero">0</span>
                        )}
                      </td>
                      <td>
                        <span className={`coverage-state state-${state}`}>
                          <span className="dot" />
                          {row.lastScannedAt ? relativeTime(row.lastScannedAt) : 'chưa quét'}
                        </span>
                        {row.topicsScanned > 0 && (
                          <span className="uni-sub">{row.topicsScanned} chủ đề</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {!filtered.length && (
            <p className="chart-empty">Không có trường nào khớp bộ lọc.</p>
          )}

          {visible < filtered.length && (
            <div className="load-more coverage-more">
              <button type="button" className="btn btn-ghost" onClick={() => setVisible((value) => value + PAGE_SIZE)}>
                Xem thêm {formatNumber(Math.min(PAGE_SIZE, filtered.length - visible))} trường
              </button>
              <span>
                Đang hiển thị {formatNumber(visible)} / {formatNumber(filtered.length)}
              </span>
            </div>
          )}
        </section>

        <div className="coverage-notes">
          <section className="panel">
            <header className="panel-head">
              <div>
                <h2>Nguyên tắc thu thập</h2>
                <p>Áp dụng cho mọi lượt quét, kể cả khi chạy thủ công.</p>
              </div>
              <ShieldIcon size={19} />
            </header>
            <ul className="check-list">
              <li>
                <CheckIcon size={15} />
                Tôn trọng <code>robots.txt</code>, giới hạn 1 yêu cầu/giây/domain và nhận diện Crawl-delay.
              </li>
              <li>
                <CheckIcon size={15} />
                Không vượt tường đăng nhập, paywall hay trang yêu cầu quyền truy cập.
              </li>
              <li>
                <CheckIcon size={15} />
                Chỉ nhận môn có bằng chứng thời điểm rõ ràng; trang không ngày tháng bị loại.
              </li>
              <li>
                <CheckIcon size={15} />
                Không suy đoán học kỳ, mã môn hay giảng viên khi trang không nêu.
              </li>
            </ul>
          </section>

          <section className="panel">
            <header className="panel-head">
              <div>
                <h2>Giới hạn cần biết</h2>
                <p>Đọc trước khi dùng dữ liệu cho tư vấn hoặc học vụ.</p>
              </div>
              <AlertIcon size={19} />
            </header>
            <ul className="check-list check-list-warn">
              <li>
                <AlertIcon size={15} />
                Lịch giảng và liên kết có thể thay đổi sau thời điểm quét; luôn mở trang gốc.
              </li>
              <li>
                <AlertIcon size={15} />
                Tìm kiếm chỉ thấy trang được lập chỉ mục công khai, không thấy hệ thống LMS nội bộ.
              </li>
              <li>
                <AlertIcon size={15} />
                Một số trường đặt lịch trong file PDF hoặc ảnh; pipeline có thể bỏ sót.
              </li>
              <li>
                <LockIcon size={15} />
                Bản DEMO không chứa dữ liệu thật và mọi liên kết ngoài đều bị khoá.
              </li>
            </ul>
          </section>
        </div>

        <div className="method-foot coverage-foot">
          <span>
            <RadarIcon size={15} /> Cửa sổ từ {data.meta.minTermYear} · cập nhật kế tiếp{' '}
            {formatDateTime(data.meta.nextUpdateAt)}
          </span>
          <button type="button" className="text-link" onClick={() => onExplore()}>
            Về thư viện môn học
            <ArrowRightIcon size={14} />
          </button>
        </div>
      </div>
    </>
  );
}
