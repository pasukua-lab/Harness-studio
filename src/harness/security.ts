const PLACEHOLDER_EXACT = new Set([
  'YOUR_API_KEY_HERE',
  'YOUR_GEMINI_API_KEY',
  'YOUR_OPENAI_API_KEY_HERE',
  'YOUR_ANTHROPIC_API_KEY_HERE',
  'YOUR_CUSTOM_LLM_API_KEY_HERE',
  'MY_GEMINI_API_KEY',
  'REPLACE_ME',
  'CHANGE_ME',
]);

/**
 * Returns true when an env var value is empty or an example placeholder.
 */
export function isPlaceholderSecret(value: string | undefined): boolean {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return true;
  if (PLACEHOLDER_EXACT.has(trimmed.toUpperCase())) return true;
  if (/^YOUR_[A-Z0-9_]+_(HERE|KEY)$/i.test(trimmed)) return true;
  return false;
}

/**
 * Reads an environment secret only if it is populated and not a placeholder.
 */
export function getValidEnvSecret(slot: string): string | undefined {
  const raw = process.env[slot]?.trim();
  if (!raw || isPlaceholderSecret(raw)) return undefined;
  return raw;
}

/**
 * Scrubs API keys, bearer tokens, and auth headers from error strings before returning or logging.
 */
export function redactSecrets(input: string): string {
  return input
    .replace(/\bAIza[0-9A-Za-z_-]{12,}\b/g, '[REDACTED_KEY]')
    .replace(/\bsk-(?:ant-|proj-|svcacct-)?[0-9A-Za-z_-]{12,}\b/g, '[REDACTED_KEY]')
    .replace(/\bgh[pousr]_[0-9A-Za-z_]{16,}\b/g, '[REDACTED_TOKEN]')
    .replace(/(Authorization:\s*Bearer\s+)[^\s"']+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{12,}/gi, '$1[REDACTED]')
    .replace(/((?:x-api-key|x-byok-[a-z-]+-key|api[_-]?key)\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1[REDACTED]');
}
