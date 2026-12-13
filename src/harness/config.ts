import path from 'path';
import { getValidEnvSecret } from './security.js';
import type {
  ApiKeySlot,
  HarnessConfig,
  ModelEndpointConfig,
  ProviderKind,
} from './types.js';

export const MODEL_PRESETS: ModelEndpointConfig[] = [
  {
    id: 'gemini-4-hydrogen-frontier',
    label: 'Gemini 4 Hydrogen (Default Frontier)',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    apiKeySlot: 'GEMINI_API_KEY',
    inputCostPerMillion: 0.15,
    outputCostPerMillion: 0.6,
    maxContextTokens: 128000,
  },
  {
    id: 'gemini-4-neon-frontier',
    label: 'Gemini 4 Neon (Paid Key Frontier)',
    provider: 'gemini',
    model: 'gemini-4-neon',
    apiKeySlot: 'GEMINI_API_KEY',
    inputCostPerMillion: 1.25,
    outputCostPerMillion: 5.0,
    maxContextTokens: 256000,
  },
  {
    id: 'gemini-4-hydrogen-structured',
    label: 'Gemini 4 Hydrogen (Structured)',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    apiKeySlot: 'GEMINI_API_KEY',
    inputCostPerMillion: 0.15,
    outputCostPerMillion: 0.6,
    maxContextTokens: 128000,
  },
  {
    id: 'gemini-3.5-flash-lite-structured',
    label: 'Gemini 3.5 Flash Lite (Fast Small Model)',
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    apiKeySlot: 'GEMINI_API_KEY',
    inputCostPerMillion: 0.075,
    outputCostPerMillion: 0.3,
    maxContextTokens: 64000,
  },
  {
    id: 'anthropic-claude-sonnet',
    label: 'Anthropic Claude Sonnet (ANTHROPIC_API_KEY)',
    provider: 'anthropic',
    model: 'claude-sonnet-4-20250514',
    baseUrl: 'https://api.anthropic.com',
    apiKeySlot: 'ANTHROPIC_API_KEY',
    inputCostPerMillion: 3.0,
    outputCostPerMillion: 15.0,
    maxContextTokens: 200000,
  },
  {
    id: 'openai-gpt-4o',
    label: 'OpenAI GPT-4o (OPENAI_API_KEY)',
    provider: 'openai-compatible',
    model: 'gpt-4o',
    baseUrl: 'https://api.openai.com/v1',
    apiKeySlot: 'OPENAI_API_KEY',
    inputCostPerMillion: 2.5,
    outputCostPerMillion: 10.0,
    maxContextTokens: 128000,
  },
  {
    id: 'openai-gpt-4o-mini',
    label: 'OpenAI GPT-4o Mini (OPENAI_API_KEY)',
    provider: 'openai-compatible',
    model: 'gpt-4o-mini',
    baseUrl: 'https://api.openai.com/v1',
    apiKeySlot: 'OPENAI_API_KEY',
    inputCostPerMillion: 0.15,
    outputCostPerMillion: 0.6,
    maxContextTokens: 128000,
  },
  {
    id: 'local-ollama-qwen',
    label: 'Offline Ollama (qwen2.5-coder:14b · localhost:11434)',
    provider: 'openai-compatible',
    model: 'qwen2.5-coder:14b',
    baseUrl: 'http://localhost:11434/v1',
    apiKeySlot: 'NONE',
    inputCostPerMillion: 0,
    outputCostPerMillion: 0,
    maxContextTokens: 32768,
  },
  {
    id: 'local-ollama-small',
    label: 'Offline Ollama Fast (qwen2.5-coder:7b · localhost:11434)',
    provider: 'openai-compatible',
    model: 'qwen2.5-coder:7b',
    baseUrl: 'http://localhost:11434/v1',
    apiKeySlot: 'NONE',
    inputCostPerMillion: 0,
    outputCostPerMillion: 0,
    maxContextTokens: 32768,
  },
  {
    id: 'local-lm-studio',
    label: 'Offline LM Studio (localhost:1234)',
    provider: 'openai-compatible',
    model: 'local-model',
    baseUrl: 'http://localhost:1234/v1',
    apiKeySlot: 'NONE',
    inputCostPerMillion: 0,
    outputCostPerMillion: 0,
    maxContextTokens: 32768,
  },
  {
    id: 'local-llama-cpp',
    label: 'Offline llama.cpp Server (localhost:8080)',
    provider: 'openai-compatible',
    model: 'local-model',
    baseUrl: 'http://localhost:8080/v1',
    apiKeySlot: 'NONE',
    inputCostPerMillion: 0,
    outputCostPerMillion: 0,
    maxContextTokens: 32768,
  },
  {
    id: 'codex-cli-subscription',
    label: 'Codex CLI (User ChatGPT Subscription)',
    provider: 'codex-cli',
    model: 'subscription-default',
    apiKeySlot: 'USER_SUBSCRIPTION',
    inputCostPerMillion: 0,
    outputCostPerMillion: 0,
    maxContextTokens: 128000,
  },
  {
    id: 'claude-cli-subscription',
    label: 'Claude Code CLI (User Claude Subscription)',
    provider: 'claude-cli',
    model: 'subscription-default',
    apiKeySlot: 'USER_SUBSCRIPTION',
    inputCostPerMillion: 0,
    outputCostPerMillion: 0,
    maxContextTokens: 200000,
  },
  {
    id: 'gemini-cli-subscription',
    label: 'Gemini CLI (User Google Login)',
    provider: 'gemini-cli',
    model: 'subscription-default',
    apiKeySlot: 'USER_SUBSCRIPTION',
    inputCostPerMillion: 0,
    outputCostPerMillion: 0,
    maxContextTokens: 128000,
  },
];

const VALID_PROVIDERS = new Set<ProviderKind>([
  'gemini',
  'openai-compatible',
  'anthropic',
  'codex-cli',
  'claude-cli',
  'gemini-cli',
]);

const VALID_KEY_SLOTS = new Set<ApiKeySlot>([
  'GEMINI_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'CUSTOM_LLM_API_KEY',
  'USER_SUBSCRIPTION',
  'NONE',
]);

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function buildModelFromEnv(
  prefix: 'FRONTIER' | 'STRUCTURED',
  fallback: ModelEndpointConfig
): ModelEndpointConfig {
  const providerRaw = process.env[`${prefix}_PROVIDER`]?.trim() as
    | ProviderKind
    | undefined;
  const modelRaw = process.env[`${prefix}_MODEL`]?.trim();
  const baseUrlRaw = process.env[`${prefix}_BASE_URL`]?.trim();
  const keySlotRaw = process.env[`${prefix}_API_KEY_SLOT`]?.trim() as
    | ApiKeySlot
    | undefined;

  const provider =
    providerRaw && VALID_PROVIDERS.has(providerRaw)
      ? providerRaw
      : fallback.provider;
  const model = modelRaw || fallback.model;
  const baseUrl = baseUrlRaw || fallback.baseUrl;
  const apiKeySlot =
    keySlotRaw && VALID_KEY_SLOTS.has(keySlotRaw)
      ? keySlotRaw
      : provider === 'codex-cli' ||
          provider === 'claude-cli' ||
          provider === 'gemini-cli'
        ? 'USER_SUBSCRIPTION'
        : provider === 'anthropic'
          ? 'ANTHROPIC_API_KEY'
          : provider === 'openai-compatible'
            ? 'OPENAI_API_KEY'
            : 'GEMINI_API_KEY';

  return {
    ...fallback,
    id: `${prefix.toLowerCase()}-env`,
    label: `${model} (${provider})`,
    provider,
    model,
    baseUrl,
    apiKeySlot,
  };
}

export function loadHarnessConfig(): HarnessConfig {
  const rawSandboxDir = process.env.SANDBOX_DIR?.trim() || './sandbox';
  const sandboxDir = path.resolve(process.cwd(), rawSandboxDir);
  const maxRetries = parsePositiveInt(process.env.MAX_RETRIES, 2);

  return {
    sandboxDir,
    maxRetries,
    freehandMaxSteps: parsePositiveInt(process.env.FREEHAND_MAX_STEPS, 14),
    structuredMaxSteps: parsePositiveInt(process.env.STRUCTURED_MAX_STEPS, 12),
    compactionThresholdTokens: parsePositiveInt(
      process.env.COMPACTION_THRESHOLD_TOKENS,
      5500
    ),
    defaultCommandTimeoutSec: parsePositiveInt(
      process.env.COMMAND_TIMEOUT_SEC,
      20
    ),
    frontierModel: buildModelFromEnv('FRONTIER', MODEL_PRESETS[0]),
    structuredModel: buildModelFromEnv('STRUCTURED', MODEL_PRESETS[2]),
  };
}

export function getConfiguredKeyStatus(): Record<ApiKeySlot, boolean> {
  return {
    GEMINI_API_KEY: Boolean(getValidEnvSecret('GEMINI_API_KEY')),
    OPENAI_API_KEY: Boolean(getValidEnvSecret('OPENAI_API_KEY')),
    ANTHROPIC_API_KEY: Boolean(getValidEnvSecret('ANTHROPIC_API_KEY')),
    CUSTOM_LLM_API_KEY: Boolean(getValidEnvSecret('CUSTOM_LLM_API_KEY')),
    USER_SUBSCRIPTION: true,
    NONE: true,
  };
}

export function sanitizeModelConfig(
  input: Partial<ModelEndpointConfig> | undefined,
  fallback: ModelEndpointConfig
): ModelEndpointConfig {
  if (!input) return fallback;
  const provider =
    input.provider && VALID_PROVIDERS.has(input.provider)
      ? input.provider
      : fallback.provider;
  const isCli =
    provider === 'codex-cli' ||
    provider === 'claude-cli' ||
    provider === 'gemini-cli';
  const apiKeySlot =
    input.apiKeySlot && VALID_KEY_SLOTS.has(input.apiKeySlot)
      ? input.apiKeySlot
      : isCli
        ? 'USER_SUBSCRIPTION'
        : fallback.apiKeySlot;
  const model =
    typeof input.model === 'string' && input.model.trim().length > 0
      ? input.model.trim().slice(0, 120)
      : fallback.model;
  const baseUrl =
    provider === 'gemini' || isCli
      ? undefined
      : typeof input.baseUrl === 'string' && input.baseUrl.trim().length > 0
        ? input.baseUrl.trim().slice(0, 300)
        : fallback.baseUrl;

  return {
    id: typeof input.id === 'string' ? input.id.slice(0, 80) : fallback.id,
    label:
      typeof input.label === 'string' && input.label.trim()
        ? input.label.trim().slice(0, 120)
        : `${model} (${provider})`,
    provider,
    model,
    baseUrl,
    apiKeySlot,
    inputCostPerMillion:
      typeof input.inputCostPerMillion === 'number' &&
      input.inputCostPerMillion >= 0
        ? input.inputCostPerMillion
        : fallback.inputCostPerMillion,
    outputCostPerMillion:
      typeof input.outputCostPerMillion === 'number' &&
      input.outputCostPerMillion >= 0
        ? input.outputCostPerMillion
        : fallback.outputCostPerMillion,
    maxContextTokens:
      typeof input.maxContextTokens === 'number' && input.maxContextTokens > 0
        ? input.maxContextTokens
        : fallback.maxContextTokens,
  };
}
