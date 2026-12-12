import { useEffect, useRef, useState } from 'react';
import { cachedDigestCount, dropCachedDigests, probeEndpoint } from '../lib/digest';
import {
  EMPTY_SETTINGS,
  loadAiSettings,
  maskKey,
  normalizeBaseUrl,
  saveAiSettings,
  settingsProblem,
  type AiSettings,
} from '../lib/settings';
import { AlertIcon, CheckIcon, CloseIcon, ShieldIcon, SparkIcon } from './Icons';

interface AiSettingsPanelProps {
  open: boolean;
  onClose: () => void;
  onChanged: (settings: AiSettings) => void;
}

const EXAMPLES = [
  { label: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { label: 'Groq', base: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
  { label: 'OpenRouter', base: 'https://openrouter.ai/api/v1', model: 'deepseek/deepseek-chat' },
  { label: 'Ollama cục bộ', base: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b' },
];

export function AiSettingsPanel({ open, onClose, onChanged }: AiSettingsPanelProps) {
  const [form, setForm] = useState<AiSettings>(() => loadAiSettings());
  const [showKey, setShowKey] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [cached, setCached] = useState(0);
  const firstFieldRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setForm(loadAiSettings());
    setNotice(null);
    setShowKey(false);
    setCached(cachedDigestCount());
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    firstFieldRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const patch = (part: Partial<AiSettings>) => setForm((current) => ({ ...current, ...part }));
  const problem = settingsProblem(form);

  const submit = () => {
    if (problem) {
      setNotice(problem);
      return;
    }
    const saved: AiSettings = {
      baseUrl: normalizeBaseUrl(form.baseUrl),
      model: form.model.trim(),
      apiKey: form.apiKey.trim(),
    };
    saveAiSettings(saved);
    setForm(saved);
    onChanged(saved);
    setNotice(
      `Đã lưu vào trình duyệt này. Khoá ${maskKey(saved.apiKey)} chỉ nằm ở máy thầy và chỉ được gửi tới endpoint thầy vừa khai.`,
    );
  };

  const clearAll = () => {
    saveAiSettings(EMPTY_SETTINGS);
    dropCachedDigests();
    setForm(EMPTY_SETTINGS);
    setCached(0);
    onChanged(EMPTY_SETTINGS);
    setNotice('Đã xoá khoá và các bản tóm tắt cache khỏi trình duyệt.');
  };

  const test = async () => {
    if (problem) {
      setNotice(problem);
      return;
    }
    setNotice('Đang kiểm tra endpoint…');
    const result = await probeEndpoint(form);
    setNotice(result.note);
  };

  return (
    <div className="ai-modal-root">
      <div className="ai-modal-backdrop" onClick={onClose} />
      <div className="ai-modal" role="dialog" aria-modal="true" aria-labelledby="ai-settings-title">
        <header className="ai-modal-head">
          <h2 id="ai-settings-title">
            <SparkIcon size={18} />
            Cấu hình AI tóm tắt
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Đóng cấu hình AI">
            <CloseIcon size={18} />
          </button>
        </header>

        <div className="ai-modal-body">
          <p className="ai-warning">
            <ShieldIcon size={16} />
            <span>
              Endpoint, tên model và khoá API lưu trong <strong>localStorage của trình duyệt này</strong>. Trang là site
              tĩnh, không có máy chủ trung gian: khi bấm "Tóm tắt", chính trình duyệt gửi khoá tới endpoint thầy khai.
              Không dùng máy chung, và thầy vẫn phải điền khoá CI trong Secrets nếu muốn tóm tắt sẵn cho mọi người đọc.
            </span>
          </p>

          <label className="ai-field">
            <span>Base URL (OpenAI-compatible)</span>
            <input
              ref={firstFieldRef}
              type="url"
              value={form.baseUrl}
              onChange={(event) => patch({ baseUrl: event.target.value })}
              placeholder="https://vsllm.cc/v1"
              autoComplete="off"
              spellCheck={false}
            />
            <small>Ví dụ: https://api.openai.com/v1 — không kèm /chat/completions.</small>
          </label>

          <label className="ai-field">
            <span>Tên model</span>
            <input
              type="text"
              value={form.model}
              onChange={(event) => patch({ model: event.target.value })}
              placeholder="deepseek-v4.1-flash"
              autoComplete="off"
              spellCheck={false}
            />
          </label>

          <label className="ai-field">
            <span>Khoá API</span>
            <div className="ai-key-row">
              <input
                type={showKey ? 'text' : 'password'}
                value={form.apiKey}
                onChange={(event) => patch({ apiKey: event.target.value })}
                placeholder="sk-…"
                autoComplete="off"
                spellCheck={false}
              />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowKey((value) => !value)}>
                {showKey ? 'Ẩn' : 'Hiện'}
              </button>
            </div>
            {form.apiKey && !showKey && <small>Đang lưu: {maskKey(form.apiKey)}</small>}
          </label>

          <div className="ai-presets">
            {EXAMPLES.map((item) => (
              <button
                key={item.label}
                type="button"
                className="chip-btn"
                onClick={() => patch({ baseUrl: item.base, model: item.model })}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="ai-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={submit}>
              <CheckIcon size={15} />
              Lưu cấu hình
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={test}>
              Kiểm tra endpoint
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearAll}>
              <AlertIcon size={15} />
              Xoá khoá + cache
            </button>
          </div>

          {notice && <p className="ai-notice">{notice}</p>}
          <p className="ai-fine">
            {cached} bản tóm tắt đang cache trong trình duyệt này. Bản do pipeline tạo sẵn (nếu có) hiển thị mà không
            cần khoá.
          </p>
        </div>
      </div>
    </div>
  );
}
