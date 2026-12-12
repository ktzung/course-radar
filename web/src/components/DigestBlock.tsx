import { useEffect, useRef, useState } from 'react';
import type { Course, DigestEntry, DigestFile } from '../types';
import { getCachedDigest, rememberDigest, requestDigest, type CachedDigest } from '../lib/digest';
import { aiReady, type AiSettings } from '../lib/settings';
import { formatDateTime } from '../lib/format';
import { AlertIcon, ArrowUpRightIcon, RotateIcon, SparkIcon } from './Icons';

function shortHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

interface DigestBlockProps {
  course: Course;
  demo: boolean;
  digests: DigestFile | null;
  settings: AiSettings;
  onOpenSettings: () => void;
}

export function DigestBlock({ course, demo, digests, settings, onOpenSettings }: DigestBlockProps) {
  const hosted = digests?.digests[course.id] ?? null;
  const [manual, setManual] = useState<CachedDigest | null>(() => getCachedDigest(course.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const ready = aiReady(settings);
  const digest: DigestEntry | null = manual ?? hosted;
  const origin = manual ? 'browser' : hosted ? 'hosted' : 'none';

  useEffect(() => {
    setManual(getCachedDigest(course.id));
    setError(null);
    setBusy(false);
    return () => abortRef.current?.abort();
  }, [course.id]);

  const generate = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    const result = await requestDigest(course, settings, controller.signal);
    abortRef.current = null;
    if (controller.signal.aborted) {
      setBusy(false);
      return;
    }
    if (result.ok) {
      const entry: CachedDigest = {
        ...result.digest,
        at: new Date().toISOString(),
        model: settings.model.trim(),
      };
      rememberDigest(course.id, entry);
      setManual(entry);
    } else {
      setError(result.error);
    }
    setBusy(false);
  };

  return (
    <section className="drawer-section digest-section">
      <h3>
        <SparkIcon size={17} />
        Tóm tắt môn học
        {digest && (
          <span className="digest-origin">
            {origin === 'hosted' ? `Máy tạo · quét ${formatDateTime(digests?.generatedAt ?? '')}` : 'Máy tạo · trình duyệt'}
          </span>
        )}
      </h3>

      {demo ? (
        <p className="inline-note note-amber digest-note">
          <AlertIcon size={16} />
          <span>
            Bản ghi minh hoạ không được tóm tắt bằng AI — nội dung giả sẽ kéo theo bản tổng hợp giả.
          </span>
        </p>
      ) : digest ? (
        <>
          <p className="digest-summary">{digest.summary}</p>

          {digest.readFirst.length > 0 && (
            <div className="digest-part">
              <h4>Đọc trước</h4>
              <ol className="digest-read">
                {digest.readFirst.map((item) => {
                  const material = course.materials.find((entry) => entry.url === item.url);
                  return (
                    <li key={item.url}>
                      <a href={item.url} target="_blank" rel="noopener noreferrer">
                        {material?.format && <span className="fmt-badge">{material.format.toUpperCase()}</span>}
                        {material?.label || shortHost(item.url)}
                        <ArrowUpRightIcon size={13} />
                      </a>
                      {item.why && <span className="digest-why">{item.why}</span>}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {digest.gaps.length > 0 && (
            <div className="digest-part">
              <h4>Trang môn không nêu</h4>
              <ul className="digest-gaps">
                {digest.gaps.map((gap) => (
                  <li key={gap}>{gap}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="digest-foot">
            <span>
              Do mô hình {manual ? manual.model : digests?.model || 'không rõ'} tạo từ dữ liệu đã quét — đối chiếu trang
              gốc trước khi dùng.
            </span>
            {ready && (
              <button type="button" className="text-link" onClick={generate} disabled={busy}>
                <RotateIcon size={13} />
                {busy ? 'Đang tạo lại…' : 'Tạo lại'}
              </button>
            )}
          </div>
        </>
      ) : busy ? (
        <p className="digest-loading">
          <SparkIcon size={15} />
          Đang tóm tắt bằng {settings.model.trim() || 'mô hình đã cấu hình'}…
        </p>
      ) : ready ? (
        <>
          <p className="digest-empty">Môn này chưa có bản tóm tắt sẵn.</p>
          <button type="button" className="btn btn-ghost btn-sm" onClick={generate}>
            <SparkIcon size={15} />
            Tóm tắt bằng AI
          </button>
        </>
      ) : (
        <p className="digest-empty">
          Chưa có bản tóm tắt cho môn này. Khai endpoint OpenAI-compatible của thầy để tạo ngay trong trình duyệt —
          khoá chỉ nằm ở máy thầy.{' '}
          <button type="button" className="text-link" onClick={onOpenSettings}>
            Cấu hình AI
          </button>
        </p>
      )}

      {error && (
        <p className="digest-error" role="alert">
          <AlertIcon size={15} />
          {error}
        </p>
      )}
    </section>
  );
}
