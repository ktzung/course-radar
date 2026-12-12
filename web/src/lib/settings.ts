export interface AiSettings {
  baseUrl: string;
  model: string;
  apiKey: string;
}

const SETTINGS_KEY = 'ccr:ai';

export const EMPTY_SETTINGS: AiSettings = { baseUrl: '', model: '', apiKey: '' };

export function normalizeBaseUrl(raw: string): string {
  return String(raw ?? '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/i, '');
}

function readStored(): AiSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return EMPTY_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AiSettings>;
    return {
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : '',
      model: typeof parsed.model === 'string' ? parsed.model : '',
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
    };
  } catch {
    return EMPTY_SETTINGS;
  }
}

export function loadAiSettings(): AiSettings {
  return readStored();
}

export function saveAiSettings(next: AiSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    /* storage may be full or disabled */
  }
}

export function clearAiSettings(): void {
  try {
    localStorage.removeItem(SETTINGS_KEY);
  } catch {
    /* ignore */
  }
}

export function aiReady(settings: AiSettings): boolean {
  return Boolean(normalizeBaseUrl(settings.baseUrl) && settings.model.trim() && settings.apiKey.trim());
}

export function settingsProblem(settings: AiSettings): string | null {
  const base = normalizeBaseUrl(settings.baseUrl);
  if (!base) return 'Thiếu URL endpoint.';
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return 'URL endpoint không hợp lệ.';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Endpoint phải là http(s)://.';
  if (url.protocol === 'http:' && url.hostname !== 'localhost' && !url.hostname.startsWith('127.'))
    return 'Endpoint http:// chỉ nên dùng khi chạy thử trên máy mình.';
  if (!settings.model.trim()) return 'Thiếu tên model.';
  if (!settings.apiKey.trim()) return 'Thiếu khoá API.';
  return null;
}

export function chatEndpoint(settings: AiSettings): string {
  return `${normalizeBaseUrl(settings.baseUrl)}/chat/completions`;
}

export function modelsEndpoint(settings: AiSettings): string {
  return `${normalizeBaseUrl(settings.baseUrl)}/models`;
}

export function maskKey(key: string): string {
  const value = key.trim();
  if (!value) return '—';
  if (value.length <= 8) return '••••';
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
}
