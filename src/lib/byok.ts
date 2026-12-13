import type { AuthMode, ModelEndpointConfig, ProviderKind } from '../harness/types';

export const BYOK_STORAGE_KEY = 'harness_studio_byok_v1';
export const BYOK_BASE_URL_STORAGE_KEY = 'harness_studio_openai_base_url_v1';

export type ByokApiProvider = 'gemini' | 'openai-compatible' | 'anthropic';
export type ByokKeyMap = Record<ByokApiProvider, string>;

export const EMPTY_BYOK_KEYS: ByokKeyMap = {
  gemini: '',
  'openai-compatible': '',
  anthropic: '',
};

export function isCliSubscriptionProvider(provider: ProviderKind): boolean {
  return (
    provider === 'codex-cli' ||
    provider === 'claude-cli' ||
    provider === 'gemini-cli'
  );
}

export function isLocalBaseUrl(url: string | undefined): boolean {
  if (!url?.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.localhost')
    );
  } catch {
    return false;
  }
}

export function getModelAuthMode(cfg: ModelEndpointConfig): AuthMode {
  if (isCliSubscriptionProvider(cfg.provider)) return 'cli_subscription';
  if (cfg.apiKeySlot === 'NONE' || isLocalBaseUrl(cfg.baseUrl)) return 'local_none';
  return 'byok';
}

export function loadByokKeys(): ByokKeyMap {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...EMPTY_BYOK_KEYS };
  }
  try {
    const raw = window.localStorage.getItem(BYOK_STORAGE_KEY);
    if (!raw) return { ...EMPTY_BYOK_KEYS };
    const parsed = JSON.parse(raw) as Partial<ByokKeyMap>;
    return {
      gemini: typeof parsed.gemini === 'string' ? parsed.gemini : '',
      'openai-compatible':
        typeof parsed['openai-compatible'] === 'string'
          ? parsed['openai-compatible']
          : '',
      anthropic: typeof parsed.anthropic === 'string' ? parsed.anthropic : '',
    };
  } catch {
    return { ...EMPTY_BYOK_KEYS };
  }
}

export function saveByokKeys(keys: ByokKeyMap): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCustomBaseUrl(): string {
  if (typeof window === 'undefined' || !window.localStorage) return '';
  try {
    return window.localStorage.getItem(BYOK_BASE_URL_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveCustomBaseUrl(baseUrl: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const trimmed = baseUrl.trim();
    if (!trimmed) {
      window.localStorage.removeItem(BYOK_BASE_URL_STORAGE_KEY);
    } else {
      window.localStorage.setItem(BYOK_BASE_URL_STORAGE_KEY, trimmed);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return 'Not configured';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}
