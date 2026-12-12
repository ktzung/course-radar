const numberFormatter = new Intl.NumberFormat('vi-VN');
const dateFormatter = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Asia/Ho_Chi_Minh',
});
export function formatNumber(value: number | null | undefined): string {
  return numberFormatter.format(Number(value) || 0);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return dateFormatter.format(date);
}

const timeFormatter = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Ho_Chi_Minh',
});

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${dateFormatter.format(date)} · ${timeFormatter.format(date)} ICT`;
}

export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'chưa quét';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'chưa quét';
  const diff = now - date.getTime();
  if (diff < 0) return 'vừa xong';
  const minutes = Math.floor(diff / 60000);
  if (minutes < 5) return 'vừa xong';
  if (minutes < 60) return `${minutes} phút trước`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'hôm qua';
  if (days < 7) return `${days} ngày trước`;
  const weeks = Math.floor(days / 7);
  if (days < 30) return `${weeks} tuần trước`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} tháng trước`;
  return dateFormatter.format(date);
}

export function countdownParts(iso: string | null | undefined): { label: string; short: string } {
  if (!iso) return { label: 'Chưa có lịch cập nhật', short: '—' };
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return { label: 'Chưa có lịch cập nhật', short: '—' };
  const diff = target - Date.now();
  if (diff <= 0) return { label: 'Đang chờ lượt quét kế tiếp', short: 'đang cập nhật' };
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const minutes = Math.floor((diff % 3600000) / 60000);
  if (days > 0) {
    return {
      label: `Còn ${days} ngày ${hours} giờ tới lượt quét Chủ nhật`,
      short: `${days} ngày ${hours} giờ`,
    };
  }
  if (hours > 0) {
    return {
      label: `Còn ${hours} giờ ${minutes} phút tới lượt quét Chủ nhật`,
      short: `${hours} giờ ${minutes} phút`,
    };
  }
  return { label: `Còn ${minutes} phút tới lượt quét Chủ nhật`, short: `${minutes} phút` };
}

export const SEASON_VI: Record<string, string> = {
  spring: 'Xuân',
  summer: 'Hè',
  fall: 'Thu',
  autumn: 'Thu',
  winter: 'Đông',
  unknown: 'Không rõ',
};

export const LEVEL_VI: Record<string, string> = {
  intro: 'Nhập môn',
  core: 'Cốt lõi',
  advanced: 'Nâng cao',
  graduate: 'Sau đại học',
  unknown: 'Khác',
};

export const REGION_VI: Record<string, string> = {
  Americas: 'Châu Mỹ',
  Europe: 'Châu Âu',
  Asia: 'Châu Á',
  Oceania: 'Châu Đại Dương',
  'Middle East': 'Trung Đông',
  Africa: 'Châu Phi',
};

export const REGION_COLOR: Record<string, string> = {
  Americas: '#0f766e',
  Europe: '#2563eb',
  Asia: '#b45309',
  Oceania: '#7c3aed',
  'Middle East': '#be123c',
  Africa: '#4d7c0f',
};

export const LEVEL_COLOR: Record<string, string> = {
  intro: '#5eead4',
  core: '#0f766e',
  advanced: '#d97706',
  graduate: '#7c3aed',
  unknown: '#94a3b8',
};

export const STATUS_VI: Record<string, string> = {
  active: 'Đang mở',
  upcoming: 'Sắp mở',
  ended: 'Đã kết thúc',
  archived: 'Lưu trữ',
};

export function termVi(label: string | null | undefined): string {
  if (!label) return 'Chưa rõ học kỳ';
  const match = /^(spring|summer|fall|autumn|winter)\s+(\d{4})$/i.exec(label.trim());
  if (!match) return label;
  const season = SEASON_VI[match[1].toLowerCase()] ?? match[1];
  return `${season} ${match[2]}`;
}

export function regionLabel(region: string | null | undefined): string {
  if (!region) return 'Khác';
  return REGION_VI[region] ?? region;
}

export function levelLabel(level: string | null | undefined): string {
  if (!level) return 'Khác';
  return LEVEL_VI[level] ?? level;
}

/** Bỏ dấu tiếng Việt để tìm kiếm không phân biệt dấu. */
export function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

export function percent(part: number, total: number): number {
  if (!total) return 0;
  return Math.round((part / total) * 100);
}

export function truncate(value: string, max = 180): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max).trimEnd()}…`;
}

export function isSafeHttpUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}
