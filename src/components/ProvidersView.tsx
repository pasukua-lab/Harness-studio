import {
  isCliSubscriptionProvider,
  maskApiKey,
  type ByokApiProvider,
  type ByokKeyMap,
} from '../lib/byok';
import type {
  ApiKeySlot,
  CliSessionStatus,
  ModelEndpointConfig,
  ProviderKind,
} from '../types/ui';

interface ProvidersViewProps {
  frontierModel: ModelEndpointConfig;
  structuredModel: ModelEndpointConfig;
  onChangeFrontier: (cfg: ModelEndpointConfig) => void;
  onChangeStructured: (cfg: ModelEndpointConfig) => void;
  presets: ModelEndpointConfig[];
  keyStatus: Record<ApiKeySlot, boolean>;
  cliSessions: CliSessionStatus[];
  strictByok: boolean;
  byokKeys: ByokKeyMap;
  onOpenByokModal: () => void;
  freehandWordCount: number;
  freehandPrompt: string;
  structuredPrompt: string;
}

const KEY_SLOTS: ApiKeySlot[] = [
  'GEMINI_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'CUSTOM_LLM_API_KEY',
  'USER_SUBSCRIPTION',
  'NONE',
];

function ModelConfigCard({
  title,
  subtitle,
  value,
  onChange,
  presets,
  keyStatus,
  cliSessions,
  strictByok,
  byokKeys,
  onOpenByokModal,
}: {
  title: string;
  subtitle: string;
  value: ModelEndpointConfig;
  onChange: (cfg: ModelEndpointConfig) => void;
  presets: ModelEndpointConfig[];
  keyStatus: Record<ApiKeySlot, boolean>;
  cliSessions: CliSessionStatus[];
  strictByok: boolean;
  byokKeys: ByokKeyMap;
  onOpenByokModal: () => void;
}) {
  const isCli = isCliSubscriptionProvider(value.provider);
  const cliInfo = isCli
    ? cliSessions.find((s) => s.provider === value.provider)
    : undefined;
  const byokConfigured = !isCli
    ? Boolean(byokKeys[value.provider as ByokApiProvider]?.trim())
    : false;
  const envConfigured = !strictByok && keyStatus[value.apiKeySlot];
  const keyReady =
    isCli ||
    value.apiKeySlot === 'NONE' ||
    byokConfigured ||
    envConfigured;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div>
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1.5">
          Load Provider Preset
        </label>
        <select
          value={presets.find((p) => p.id === value.id)?.id || ''}
          onChange={(e) => {
            const match = presets.find((p) => p.id === e.target.value);
            if (match) onChange({ ...match });
          }}
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
        >
          <option value="">Custom configuration</option>
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">
            Provider Adapter
          </label>
          <select
            value={value.provider}
            onChange={(e) => {
              const nextProvider = e.target.value as ProviderKind;
              const nextIsCli = isCliSubscriptionProvider(nextProvider);
              onChange({
                ...value,
                id: 'custom',
                provider: nextProvider,
                model: nextIsCli ? 'subscription-default' : value.model,
                apiKeySlot: nextIsCli
                  ? 'USER_SUBSCRIPTION'
                  : nextProvider === 'anthropic'
                    ? 'ANTHROPIC_API_KEY'
                    : nextProvider === 'openai-compatible'
                      ? 'OPENAI_API_KEY'
                      : 'GEMINI_API_KEY',
                baseUrl:
                  nextProvider === 'gemini' || nextIsCli
                    ? undefined
                    : nextProvider === 'anthropic'
                      ? value.baseUrl || 'https://api.anthropic.com'
                      : value.baseUrl || 'https://api.openai.com/v1',
              });
            }}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          >
            <option value="gemini">gemini (BYOK @google/genai)</option>
            <option value="openai-compatible">openai-compatible (BYOK / OpenAI / vLLM / Ollama)</option>
            <option value="anthropic">anthropic (BYOK /v1/messages)</option>
            <option value="codex-cli">codex-cli (User ChatGPT Subscription)</option>
            <option value="claude-cli">claude-cli (User Claude Subscription)</option>
            <option value="gemini-cli">gemini-cli (User Google Login)</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">
            Model Identifier
          </label>
          <input
            type="text"
            value={value.model}
            onChange={(e) =>
              onChange({ ...value, id: 'custom', model: e.target.value })
            }
            placeholder={
              isCli
                ? 'subscription-default (or explicit model name)'
                : 'e.g. gemini-4-hydrogen, gpt-4o, qwen2.5-coder:14b'
            }
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
        </div>
      </div>

      {value.provider !== 'gemini' && !isCli && (
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">
            Endpoint Base URL
          </label>
          <input
            type="url"
            value={value.baseUrl || ''}
            onChange={(e) =>
              onChange({ ...value, id: 'custom', baseUrl: e.target.value })
            }
            placeholder="https://api.openai.com/v1 or http://localhost:11434/v1"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">
            Auth Mode / Key Slot
          </label>
          <select
            value={value.apiKeySlot}
            onChange={(e) =>
              onChange({
                ...value,
                id: 'custom',
                apiKeySlot: e.target.value as ApiKeySlot,
              })
            }
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          >
            {KEY_SLOTS.map((slot) => (
              <option key={slot} value={slot}>
                {slot}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">
            Input $/1M Tokens
          </label>
          <input
            type="number"
            min={0}
            step={0.01}
            value={value.inputCostPerMillion}
            onChange={(e) =>
              onChange({
                ...value,
                inputCostPerMillion: Number.parseFloat(e.target.value) || 0,
              })
            }
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">
            Output $/1M Tokens
          </label>
          <input
            type="number"
            min={0}
            step={0.01}
            value={value.outputCostPerMillion}
            onChange={(e) =>
              onChange({
                ...value,
                outputCostPerMillion: Number.parseFloat(e.target.value) || 0,
              })
            }
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
        </div>
      </div>

      <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-slate-500">
          {isCli ? (
            <>
              CLI Auth:{' '}
              <span className="font-mono text-slate-700">
                {cliInfo?.installed
                  ? `${cliInfo.binaryName} installed · ${cliInfo.sessionDetected ? 'login detected' : `run "${cliInfo.loginCommand}"`}`
                  : `${cliInfo?.binaryName ?? value.provider} binary not found`}
              </span>
            </>
          ) : (
            <>
              BYOK Status:{' '}
              <span className="font-mono text-slate-700">
                {value.apiKeySlot === 'NONE'
                  ? 'Local keyless endpoint'
                  : byokConfigured
                    ? maskApiKey(byokKeys[value.provider as ByokApiProvider] || '')
                    : envConfigured
                      ? `.env (${value.apiKeySlot})`
                      : 'Not configured'}
              </span>
            </>
          )}
        </span>
        <div className="flex items-center gap-3">
          <span
            className={`font-medium ${
              isCli
                ? cliInfo?.installed && cliInfo?.sessionDetected
                  ? 'text-emerald-700'
                  : 'text-amber-700'
                : keyReady
                  ? 'text-emerald-700'
                  : 'text-amber-700'
            }`}
          >
            {isCli
              ? cliInfo?.installed && cliInfo?.sessionDetected
                ? 'Ready (user subscription)'
                : 'Local CLI login needed'
              : value.apiKeySlot === 'NONE'
                ? 'Ready (local endpoint)'
                : byokConfigured
                  ? 'Ready (browser BYOK)'
                  : envConfigured
                    ? 'Ready (.env configured)'
                    : 'Key or .env required'}
          </span>
          <button
            type="button"
            onClick={onOpenByokModal}
            className="text-slate-800 hover:text-slate-950 font-medium underline underline-offset-2 cursor-pointer"
          >
            Manage Auth
          </button>
        </div>
      </div>
    </div>
  );
}

export function ProvidersView({
  frontierModel,
  structuredModel,
  onChangeFrontier,
  onChangeStructured,
  presets,
  keyStatus,
  cliSessions,
  strictByok,
  byokKeys,
  onOpenByokModal,
  freehandWordCount,
  freehandPrompt,
  structuredPrompt,
}: ProvidersViewProps) {
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Model Providers, Subscriptions & BYOK Setup
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Use local CLI subscriptions (Codex, Claude Code, Gemini CLI), browser-stored BYOK API keys, or environment variables configured in <code className="font-mono">.env</code>.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenByokModal}
          className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Configure Auth & Keys
        </button>
      </div>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ModelConfigCard
          title="FreeHand Mode Model (Frontier)"
          subtitle="Used for multi-file refactors, open-ended debugging, and escalated tasks"
          value={frontierModel}
          onChange={onChangeFrontier}
          presets={presets}
          keyStatus={keyStatus}
          cliSessions={cliSessions}
          strictByok={strictByok}
          byokKeys={byokKeys}
          onOpenByokModal={onOpenByokModal}
        />
        <ModelConfigCard
          title="Structured Mode Model (Mid / Small)"
          subtitle="Used for scoped edits, unit tests, and routine tasks with bounded retries"
          value={structuredModel}
          onChange={onChangeStructured}
          presets={presets}
          keyStatus={keyStatus}
          cliSessions={cliSessions}
          strictByok={strictByok}
          byokKeys={byokKeys}
          onOpenByokModal={onOpenByokModal}
        />
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              FreeHand Lean System Prompt
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {freehandWordCount} words · single bash tool
            </span>
          </div>
          <pre className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs font-mono text-slate-800 whitespace-pre-wrap leading-relaxed">
            {freehandPrompt}
          </pre>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Structured Mode Workflow Prompt
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              5-step workflow · 5 typed/guarded tools
            </span>
          </div>
          <pre className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs font-mono text-slate-800 whitespace-pre-wrap leading-relaxed">
            {structuredPrompt}
          </pre>
        </div>
      </section>
    </div>
  );
}
