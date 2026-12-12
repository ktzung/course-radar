import type { Meta, Page } from '../types';
import { formatDateTime } from '../lib/format';
import { DownloadIcon, RadarIcon } from './Icons';

interface FooterProps {
  meta: Meta;
  onNavigate: (page: Page) => void;
  onShowMethod: () => void;
}

export function Footer({ meta, onNavigate, onShowMethod }: FooterProps) {
  const dataBase = `${import.meta.env.BASE_URL}data/`;
  const demo = meta.mode === 'demo' || meta.mode === 'mixed';

  return (
    <footer className="site-footer">
      <div className="wrap footer-grid">
        <div className="footer-brand">
          <span className="brand-mark brand-mark-sm">
            <RadarIcon size={20} strokeWidth={1.6} />
          </span>
          <div>
            <strong>Course Radar</strong>
            <p>
              Radar môn học CNTT/CS công khai từ các đại học hàng đầu. Tự cập nhật mỗi sáng, 05:00 giờ
              Việt Nam, kèm thư viện giáo trình mở của trường — mỗi lượt quét kiểm thêm một phần liên kết tải.
            </p>
          </div>
        </div>

        <nav className="footer-col" aria-label="Liên kết chân trang">
          <h3>Khám phá</h3>
          <button type="button" onClick={() => onNavigate('overview')}>Tổng quan</button>
          <button type="button" onClick={() => onNavigate('courses')}>Thư viện môn học</button>
          <button type="button" onClick={() => onNavigate('coverage')}>Độ phủ dữ liệu</button>
          <button type="button" onClick={onShowMethod}>Phương pháp quét</button>
        </nav>

        <div className="footer-col">
          <h3>Tải dữ liệu</h3>
          <a href={`${dataBase}courses.csv`} download>
            <DownloadIcon size={14} />
            CSV đầy đủ
          </a>
          <a href={`${dataBase}courses.json`} download>
            <DownloadIcon size={14} />
            JSON đầy đủ
          </a>
          <a href={`${dataBase}topics.json`} download>
            <DownloadIcon size={14} />
            Danh mục chủ đề
          </a>
          <span className="footer-fine">UTF-8 · cập nhật theo tuần</span>
        </div>

        <div className="footer-col">
          <h3>Trạng thái</h3>
          <span className={`mode-chip mode-${meta.mode}`}>
            {demo ? 'Dữ liệu minh hoạ' : meta.mode === 'empty' ? 'Chưa có dữ liệu' : 'Dữ liệu thật'}
          </span>
          <p className="footer-fine">Ảnh chụp: {formatDateTime(meta.generatedAt)}</p>
          <p className="footer-fine">Kế tiếp: {formatDateTime(meta.nextUpdateAt)}</p>
        </div>
      </div>

      <div className="wrap footer-bottom">
        <p>
          Dữ liệu trích xuất tự động từ trang công khai; không thay thế thông báo chính thức của trường. Vui lòng dẫn
          nguồn khi sử dụng lại.
        </p>
        <p>
          {demo
            ? 'Bản xem trước dùng dữ liệu minh hoạ — không phải lịch giảng thật.'
            : `Cửa sổ từ ${meta.minTermYear} · ${meta.timezone}`}
        </p>
      </div>
    </footer>
  );
}
