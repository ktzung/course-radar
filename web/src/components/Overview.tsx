import type { Course, Dataset, Filters, Page, Topic } from '../types';
import { formatDateTime, formatNumber, percent } from '../lib/format';
import { LevelSplit, RegionDonut, SparkBars, TimelineChart, TopicBars } from './Charts';
import { CourseCard } from './CourseBits';
import {
  ArrowRightIcon,
  BookIcon,
  CalendarIcon,
  GlobeIcon,
  GraduationIcon,
  LayersIcon,
  LockIcon,
  RadarIcon,
  ShieldIcon,
  SparkIcon,
} from './Icons';

interface OverviewProps {
  data: Dataset;
  topicIndex: Map<string, Topic>;
  bookmarks: Set<string>;
  onOpenCourse: (course: Course) => void;
  onToggleBookmark: (id: string) => void;
  onExplore: (patch?: Partial<Filters>) => void;
  onNavigate: (page: Page) => void;
}

function latestCourses(courses: Course[]): Course[] {
  return [...courses]
    .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen) || a.title.localeCompare(b.title, 'vi'))
    .slice(0, 6);
}

export function Overview({
  data,
  topicIndex,
  bookmarks,
  onOpenCourse,
  onToggleBookmark,
  onExplore,
  onNavigate,
}: OverviewProps) {
  const { meta, courses } = data;
  const totals = meta.totals;
  const regions = meta.facets.byRegion.length;
  const latest = latestCourses(courses);
  const topicItems = meta.facets.byTopic.slice(0, 10).map((item) => ({
    value: item.id ?? item.label,
    label: item.label,
    count: item.count,
    color: item.color,
  }));

  return (
    <>
      <section className="hero">
        <div className="wrap hero-inner">
          <div className="hero-copy">
            <span className="eyebrow">
              <span className="pulse-dot" aria-hidden />
              Cập nhật mỗi sáng 05:00 ICT · quét lại hằng ngày
            </span>
            <h1>
              Các môn học <span className="accent-word">CNTT</span> mới nhất từ những{' '}
              <span className="nowrap">đại học</span> hàng đầu.
            </h1>
            <p className="lede">
              Quét trang môn học công khai trong 2 năm gần nhất (từ {meta.minTermYear}) từ{' '}
              {formatNumber(totals.configuredUniversities)} trường thuộc QS Computer Science và CSRankings. Lọc theo chủ
              đề, khu vực, học kỳ; mỗi dòng đều có bằng chứng và liên kết về trang gốc.
            </p>
            <div className="hero-actions">
              <button type="button" className="btn btn-primary" onClick={() => onExplore()}>
                Khám phá {formatNumber(totals.courses)} môn
                <ArrowRightIcon size={17} />
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => onNavigate('library')}>
                Giáo trình mở tải về được
                <ArrowRightIcon size={17} />
              </button>
              <a className="btn btn-ghost" href="#phuong-phap">
                Cách hoạt động
              </a>
            </div>
            <dl className="hero-facts">
              <div>
                <dt>Trường trong danh sách</dt>
                <dd>{formatNumber(totals.configuredUniversities)}</dd>
              </div>
              <div>
                <dt>Cửa sổ dữ liệu</dt>
                <dd>Từ năm {meta.minTermYear}</dd>
              </div>
              <div>
                <dt>Vòng cập nhật</dt>
                <dd>7 ngày</dd>
              </div>
            </dl>
          </div>

          <div className="hero-art" aria-hidden="true">
            <div className="radar">
              <span className="radar-ring r1" />
              <span className="radar-ring r2" />
              <span className="radar-ring r3" />
              <span className="radar-axis ax" />
              <span className="radar-axis ay" />
              <span className="radar-sweep" />
              <span className="radar-blip b1" />
              <span className="radar-blip b2" />
              <span className="radar-blip b3" />
              <span className="radar-blip b4" />
              <span className="radar-blip b5" />
              <span className="radar-origin" />
              <span className="radar-label label-a">QS CS</span>
              <span className="radar-label label-b">CSRankings</span>
              <span className="radar-label label-c">robots.txt ✓</span>
              <div className="radar-caption">
                <RadarIcon size={15} />
                <span>
                  <strong>{formatNumber(totals.withVerifiedResources)}</strong> môn có tài nguyên đã kiểm tra
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="wrap stats-section" aria-label="Số liệu tổng quan">
        <div className="stats-head">
          <p>
            Ảnh chụp dữ liệu lúc <strong>{formatDateTime(meta.generatedAt)}</strong>
          </p>
          <span className={`mode-chip mode-${meta.mode}`}>
            {meta.mode === 'demo' ? 'Dữ liệu minh hoạ' : meta.mode === 'mixed' ? 'Trộn demo & thật' : meta.mode === 'empty' ? 'Chưa có dữ liệu' : 'Dữ liệu thật'}
          </span>
        </div>
        <div className="stat-grid">
          <article className="stat-card">
            <div className="stat-icon"><BookIcon size={20} /></div>
            <p className="stat-label">Môn trong cửa sổ</p>
            <p className="stat-value">{formatNumber(totals.courses)}</p>
            <p className="stat-note">
              <span className="up">+{formatNumber(totals.newThisWeek)}</span> phát hiện trong 7 ngày
            </p>
          </article>
          <article className="stat-card">
            <div className="stat-icon"><GraduationIcon size={20} /></div>
            <p className="stat-label">Đại học</p>
            <p className="stat-value">{formatNumber(totals.universities)}</p>
            <p className="stat-note">{formatNumber(totals.scannedUniversities)} trường đã quét</p>
          </article>
          <article className="stat-card">
            <div className="stat-icon"><GlobeIcon size={20} /></div>
            <p className="stat-label">Quốc gia</p>
            <p className="stat-value">{formatNumber(totals.countries)}</p>
            <p className="stat-note">{formatNumber(regions)} khu vực</p>
          </article>
          <article className="stat-card">
            <div className="stat-icon"><LayersIcon size={20} /></div>
            <p className="stat-label">Tài nguyên đã kiểm tra</p>
            <p className="stat-value">{formatNumber(totals.withVerifiedResources)}</p>
            <p className="stat-note">
              {formatNumber(totals.verifiedResources)} liên kết tải/xem được · {percent(totals.withVerifiedResources, totals.courses)}%
            </p>
          </article>
          <article className="stat-card stat-card-spark">
            <div className="stat-icon"><CalendarIcon size={20} /></div>
            <p className="stat-label">Nhịp phát hiện</p>
            <p className="stat-value">{formatNumber(totals.newThisWeek)}</p>
            <p className="stat-note">môn mới trong 8 tuần</p>
            <SparkBars data={meta.facets.timeline.slice(-8)} />
          </article>
        </div>
      </section>

      <section className="wrap section" aria-labelledby="snapshot-title">
        <div className="section-head">
          <div>
            <p className="eyebrow">Phân tích</p>
            <h2 id="snapshot-title">Bức tranh học kỳ này</h2>
            <p className="section-sub">Phân bố theo chủ đề, khu vực, cấp độ và nhịp phát hiện môn mới.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onExplore()}>
            Xem toàn bộ
            <ArrowRightIcon size={15} />
          </button>
        </div>

        <div className="chart-grid">
          <article className="panel panel-topics">
            <header className="panel-head">
              <div>
                <h3>Chủ đề nổi bật</h3>
                <p>Nhấn vào một chủ đề để lọc thư viện.</p>
              </div>
              <span className="panel-badge">{formatNumber(meta.facets.byTopic.length)} chủ đề</span>
            </header>
            <TopicBars
              items={topicItems}
              total={totals.courses}
              onToggle={(id) => onExplore({ topics: [id] })}
            />
          </article>

          <article className="panel panel-region">
            <header className="panel-head">
              <div>
                <h3>Khu vực</h3>
                <p>Nơi môn học được mở.</p>
              </div>
            </header>
            <RegionDonut
              items={meta.facets.byRegion}
              total={totals.courses}
              onSelect={(label) => onExplore({ regions: [label] })}
            />
          </article>

          <article className="panel panel-timeline">
            <header className="panel-head">
              <div>
                <h3>Nhịp phát hiện</h3>
                <p>Số môn mới theo tuần (12 tuần gần nhất).</p>
              </div>
            </header>
            <TimelineChart data={meta.facets.timeline} />
          </article>

          <article className="panel panel-level">
            <header className="panel-head">
              <div>
                <h3>Cấp độ</h3>
                <p>Tỉ lệ theo bậc học.</p>
              </div>
            </header>
            <LevelSplit items={meta.facets.byLevel} total={totals.courses} />
          </article>
        </div>
      </section>

      <section className="wrap section" aria-labelledby="latest-title">
        <div className="section-head">
          <div>
            <p className="eyebrow">Mới cập nhật</p>
            <h2 id="latest-title">Vừa xuất hiện trên radar</h2>
            <p className="section-sub">Sáu môn được xác minh gần nhất trong lượt quét.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('courses')}>
            Mở thư viện
            <ArrowRightIcon size={15} />
          </button>
        </div>
        {latest.length ? (
          <div className="course-grid">
            {latest.map((course) => (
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
        ) : (
          <div className="panel empty-panel">
            <RadarIcon size={26} />
            <p>Chưa có môn nào trong cửa sổ 2 năm. Chạy pipeline để bắt đầu quét.</p>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onExplore()}>
              Mở bộ lọc
            </button>
          </div>
        )}
      </section>

      <section className="wrap section" id="phuong-phap" aria-labelledby="method-title">
        <div className="section-head">
          <div>
            <p className="eyebrow">Phương pháp</p>
            <h2 id="method-title">Một vòng quét diễn ra thế nào?</h2>
            <p className="section-sub">
              Tự động nhưng có kỷ luật: chỉ đọc trang công khai, lưu bằng chứng, và loại bỏ khi không chứng minh được
              thời điểm môn học.
            </p>
          </div>
          <span className="method-source">
            <SparkIcon size={15} />
            Prompt + pipeline tái sử dụng
          </span>
        </div>

        <ol className="steps">
          <li>
            <span className="step-no">01</span>
            <h3>Tìm có mục tiêu</h3>
            <p>
              Truy vấn <code>site:</code> theo chủ đề, mùa và năm; xoay vòng chủ đề mỗi tuần để phủ đều{' '}
              {formatNumber(totals.configuredUniversities)} trường thay vì dồn vào vài trang nổi tiếng.
            </p>
          </li>
          <li>
            <span className="step-no">02</span>
            <h3>Thu thập có kiểm soát</h3>
            <p>
              Kiểm tra <code>robots.txt</code>, giãn nhịp 1 yêu cầu/giây/domain, bỏ qua tường đăng nhập và giới hạn
              ngân sách truy vấn mỗi tuần.
            </p>
          </li>
          <li>
            <span className="step-no">03</span>
            <h3>Xác thực thời điểm</h3>
            <p>
              Ưu tiên học kỳ ghi trên trang, sau đó ngày cập nhật và mã học kỳ trong URL. Trang không có bằng chứng
              bị loại, không suy đoán.
            </p>
          </li>
          <li>
            <span className="step-no">04</span>
            <h3>Kiểm tra chéo &amp; xuất bản</h3>
            <p>
              Luật trích xuất trước, LLM chỉ can thiệp khi phân vân; chống trùng theo URL chính tắc và khoá tự
              nhiên; lưu lịch sử mỗi lần thấy.
            </p>
          </li>
        </ol>

        <div className="guard-grid">
          <article className="guard">
            <LockIcon size={20} />
            <div>
              <h3>Chỉ nguồn công khai</h3>
              <p>Không vượt đăng nhập, không phá paywall, không thu thập dữ liệu cá nhân.</p>
            </div>
          </article>
          <article className="guard">
            <ShieldIcon size={20} />
            <div>
              <h3>Bằng chứng kèm mỗi dòng</h3>
              <p>Câu trích ngắn, học kỳ, HTTP status và thời điểm tải được lưu cùng môn học.</p>
            </div>
          </article>
          <article className="guard">
            <RadarIcon size={20} />
            <div>
              <h3>Minh bạch dữ liệu</h3>
              <p>
                Bản DEMO được dán nhãn rõ và không mở liên kết ngoài. Dữ liệu thật do pipeline tạo sau khi cấu hình
                khóa API.
              </p>
            </div>
          </article>
        </div>

        <div className="method-foot">
          <span>
            Đang xem {isDemoMode(meta.mode) ? 'bản minh hoạ giao diện' : 'dữ liệu trích xuất tự động'} · {formatNumber(courses.length)} môn ·{' '}
            {formatNumber(regions)} khu vực
          </span>
          <button type="button" className="text-link" onClick={() => onNavigate('coverage')}>
            Xem độ phủ &amp; sức khoẻ dữ liệu
            <ArrowRightIcon size={14} />
          </button>
        </div>
      </section>
    </>
  );
}

function isDemoMode(mode: string): boolean {
  return mode === 'demo' || mode === 'mixed';
}
