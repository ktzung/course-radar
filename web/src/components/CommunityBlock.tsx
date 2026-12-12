import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Course } from '../types';
import {
  MAX_AUTHOR,
  MAX_BODY,
  addComment,
  fetchLikeCounts,
  likedCourseIds,
  listComments,
  rememberName,
  reportComment,
  savedName,
  setLike,
  storeReady,
  type SharedComment,
  type StoreConfig,
} from '../lib/store';
import { relativeTime } from '../lib/format';
import { AlertIcon, ChatIcon, CheckIcon, FlagIcon, HeartFilledIcon, HeartIcon, RotateIcon } from './Icons';

interface CommunityBlockProps {
  course: Course;
  demo: boolean;
  store: StoreConfig;
  onOpenSettings: () => void;
}

export function CommunityBlock({ course, demo, store, onOpenSettings }: CommunityBlockProps) {
  const ready = storeReady(store);
  const [liked, setLiked] = useState(() => likedCourseIds().has(course.id));
  const [count, setCount] = useState<number | null>(null);
  const [comments, setComments] = useState<SharedComment[]>([]);
  const [author, setAuthor] = useState(savedName);
  const [body, setBody] = useState('');
  const [reported, setReported] = useState<Set<string>>(() => new Set());
  const [busyLike, setBusyLike] = useState(false);
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const aliveRef = useRef(true);

  const reload = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    setError(null);
    const [counts, listed] = await Promise.all([fetchLikeCounts(store, [course.id]), listComments(store, course.id)]);
    if (!aliveRef.current) return;
    setCount(counts.get(course.id) ?? 0);
    setComments(listed.comments);
    setError(listed.error);
    setLoading(false);
  }, [course.id, ready, store]);

  useEffect(() => {
    aliveRef.current = true;
    setLiked(likedCourseIds().has(course.id));
    setReported(new Set());
    setNotice(null);
    setBody('');
    void reload();
    return () => {
      aliveRef.current = false;
    };
  }, [course.id, reload]);

  const toggleLike = async () => {
    if (!ready || busyLike) return;
    setBusyLike(true);
    const next = !liked;
    const result = await setLike(store, course.id, next);
    setBusyLike(false);
    if (!result.ok) {
      setError(result.error ?? 'Không gửi được lượt thích.');
      return;
    }
    setLiked(next);
    setCount((value) => Math.max(0, (value ?? 0) + (next ? 1 : -1)));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || sending) return;
    setSending(true);
    setError(null);
    setNotice(null);
    const result = await addComment(store, { courseId: course.id, author, body });
    if (!result.ok) {
      setError(result.error ?? 'Không gửi được bình luận.');
      setSending(false);
      return;
    }
    const listed = await listComments(store, course.id);
    rememberName(author.trim());
    setBody('');
    setComments(listed.comments);
    setNotice('Đã gửi. Bình luận hiện với mọi người ngay, chưa qua kiểm duyệt.');
    setSending(false);
  };

  const report = async (commentId: string) => {
    if (reported.has(commentId)) return;
    const result = await reportComment(store, { courseId: course.id, commentId });
    if (!result.ok) {
      setError(result.error ?? 'Không gửi được báo cáo.');
      return;
    }
    setReported((prev) => new Set(prev).add(commentId));
    setNotice('Đã báo cáo bình luận này tới người quản trị trang.');
  };

  const over = body.length > MAX_BODY;

  return (
    <section className="drawer-section community-section">
      <h3>
        <ChatIcon size={17} />
        Cộng đồng
        {ready && !demo && <span className="community-unmoderated">chưa kiểm duyệt</span>}
      </h3>

      {demo ? (
        <p className="inline-note note-amber community-note">
          <AlertIcon size={16} />
          <span>Môn minh hoạ không nhận lượt thích hay bình luận — dữ liệu chung phải gắn vào môn thật.</span>
        </p>
      ) : !ready ? (
        <p className="community-empty">
          Lượt thích và bình luận dùng một kho Supabase chung, hiện chưa được cấu hình cho site này. Thầy gắn Project
          URL + anon key để bật cho mọi người đọc.{' '}
          <button type="button" className="text-link" onClick={onOpenSettings}>
            Cấu hình dữ liệu chung
          </button>
        </p>
      ) : (
        <>
          <div className="community-actions">
            <button
              type="button"
              className={`btn btn-ghost btn-sm like-btn${liked ? ' is-on' : ''}`}
              onClick={toggleLike}
              disabled={busyLike}
              aria-pressed={liked}
            >
              {liked ? <HeartFilledIcon size={15} /> : <HeartIcon size={15} />}
              {busyLike ? 'Đang gửi…' : liked ? 'Đã thích' : 'Thích môn này'}
            </button>
            <span className="like-count">{count === null ? '—' : `${count} lượt thích`}</span>
            <button
              type="button"
              className="text-link community-refresh"
              onClick={reload}
              disabled={loading}
              title="Tải lại bình luận"
            >
              <RotateIcon size={13} />
              {loading ? 'Đang tải…' : 'Tải lại'}
            </button>
          </div>

          <ul className="community-list">
            {comments.map((comment) => (
              <li className="community-item" key={comment.id}>
                <div className="community-head">
                  <strong>{comment.author}</strong>
                  <span className="community-time">{relativeTime(comment.createdAt)}</span>
                  {reported.has(comment.id) ? (
                    <span className="community-reported">
                      <CheckIcon size={12} />
                      Đã báo cáo
                    </span>
                  ) : (
                    <button type="button" className="community-report" onClick={() => report(comment.id)}>
                      <FlagIcon size={12} />
                      Báo cáo
                    </button>
                  )}
                </div>
                <p className="community-body">{comment.body}</p>
              </li>
            ))}
            {!loading && comments.length === 0 && (
              <li className="community-none">Chưa có bình luận nào cho môn này.</li>
            )}
          </ul>

          <form className="community-form" onSubmit={submit}>
            <label className="ai-field">
              <span>Tên hiển thị (tuỳ chọn)</span>
              <input
                value={author}
                onChange={(event) => setAuthor(event.target.value)}
                maxLength={MAX_AUTHOR}
                placeholder="Để trống nếu muốn ẩn danh"
              />
            </label>
            <label className="ai-field">
              <span className="community-label-row">
                Bình luận
                <em className={`char-count${over ? ' is-over' : ''}`}>
                  {body.length}/{MAX_BODY}
                </em>
              </span>
              <textarea
                value={body}
                onChange={(event) => setBody(event.target.value)}
                rows={3}
                placeholder="Kinh nghiệm học môn này, tài liệu nên thêm, chỗ cần kiểm tra lại…"
              />
            </label>
            <div className="community-form-foot">
              <span className="community-policy">
                Nội dung gửi lên kho chung của trang, hiển thị ngay mà không qua kiểm duyệt. Không dán học liệu có bản
                quyền.
              </span>
              <button type="submit" className="btn btn-primary btn-sm" disabled={sending || over || body.trim().length < 4}>
                {sending ? 'Đang gửi…' : 'Gửi bình luận'}
              </button>
            </div>
          </form>
        </>
      )}

      {notice && !demo && (
        <p className="community-notice" role="status">
          <CheckIcon size={15} />
          {notice}
        </p>
      )}
      {error && !demo && (
        <p className="digest-error" role="alert">
          <AlertIcon size={15} />
          {error}
        </p>
      )}
    </section>
  );
}
