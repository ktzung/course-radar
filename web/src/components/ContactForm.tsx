import { useState } from 'react';
import type { FormEvent } from 'react';
import { MAX_AUTHOR, MAX_BODY, sendContact, storeReady, type StoreConfig } from '../lib/store';
import { AlertIcon, CheckIcon, SendIcon } from './Icons';

interface ContactFormProps {
  store: StoreConfig;
  onOpenSettings: () => void;
}

export function ContactForm({ store, onOpenSettings }: ContactFormProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [body, setBody] = useState('');
  const [company, setCompany] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const ready = storeReady(store);
  const over = body.length > MAX_BODY;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await sendContact(store, { name, email, body, company });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? 'Không gửi được góp ý.');
      return;
    }
    setDone(true);
    setBody('');
  };

  return (
    <section className="wrap feedback-band" id="gop-y">
      <div className="feedback-copy">
        <h2>
          <SendIcon size={19} />
          Góp ý cho radar
        </h2>
        <p>
          Thấy môn thiếu, link chết, hoặc muốn thêm đại học Việt Nam vào danh mục quét? Gửi lại đây — nội dung rơi vào
          bảng <code>contact_messages</code> trong kho Supabase của trang, thầy đọc bằng SQL Editor.
        </p>
        <p className="feedback-fine">
          Trang là site tĩnh: góp ý đi thẳng từ trình duyệt tới kho chung, không qua máy chủ trung gian của riêng ai.
          Đừng dán mã đề, thông tin cá nhân hay tài liệu có bản quyền.
        </p>
        {!ready && (
          <p className="feedback-off">
            <AlertIcon size={15} />
            Nơi nhận góp ý chưa được cấu hình cho bản đang chạy.{' '}
            <button type="button" className="text-link" onClick={onOpenSettings}>
              Cấu hình Supabase
            </button>
          </p>
        )}
      </div>

      {ready ? (
        done ? (
          <p className="feedback-done" role="status">
            <CheckIcon size={18} />
            Đã nhận góp ý. Cảm ơn bạn — phản hồi về dữ liệu thường được xử lý trong lượt quét kế tiếp.
            <button type="button" className="text-link" onClick={() => setDone(false)}>
              Gửi nữa
            </button>
          </p>
        ) : (
          <form className="feedback-form" onSubmit={submit} noValidate>
            <div className="feedback-row">
              <label>
                <span>Tên</span>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={MAX_AUTHOR}
                  placeholder="Không bắt buộc"
                  autoComplete="name"
                />
              </label>
              <label>
                <span>Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  maxLength={120}
                  placeholder="Nếu muốn được trả lời"
                  autoComplete="email"
                />
              </label>
            </div>
            <label>
              <span className="feedback-label-row">
                Nội dung
                <em className={`char-count${over ? ' is-over' : ''}`}>
                  {body.length}/{MAX_BODY}
                </em>
              </span>
              <textarea
                value={body}
                onChange={(event) => setBody(event.target.value)}
                rows={4}
                placeholder="Môn nào, trang nào, thiếu gì…"
              />
            </label>
            <label className="hp-field" aria-hidden="true">
              <span>Công ty</span>
              <input
                value={company}
                onChange={(event) => setCompany(event.target.value)}
                tabIndex={-1}
                autoComplete="off"
              />
            </label>
            <div className="feedback-submit">
              <button type="submit" className="btn btn-primary" disabled={busy || over || body.trim().length < 10}>
                {busy ? 'Đang gửi…' : 'Gửi góp ý'}
              </button>
              {error && (
                <span className="feedback-error" role="alert">
                  <AlertIcon size={15} />
                  {error}
                </span>
              )}
            </div>
          </form>
        )
      ) : null}
    </section>
  );
}
