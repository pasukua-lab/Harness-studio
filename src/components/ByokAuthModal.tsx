import { useEffect, useState } from 'react';
import {
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import {
  isLocalBaseUrl,
  maskApiKey,
  type ByokApiProvider,
  type ByokKeyMap,
} from '../lib/byok';
import type {
  ApiKeySlot,
  CliSessionStatus,
  CliSubscriptionProviderKind,
  LocalEndpointStatus,
  ProviderKind,
} from '../types/ui';

interface ByokAuthModalProps {
  open: boolean;
  onClose: () => void;
  byokKeys: ByokKeyMap;
  onSaveByokKeys: (next: ByokKeyMap) => void;
  customBaseUrl: string;
  onSaveCustomBaseUrl: (nextBaseUrl: string) => void;
  keyStatus: Record<ApiKeySlot, boolean>;
  strictByok: boolean;
  activeProvider: ProviderKind;
  cliSessions: CliSessionStatus[];
  onRefreshCliSessions: () => Promise<void>;
  onSelectCliSubscription: (provider: CliSubscriptionProviderKind) => void;
  localEndpoints: LocalEndpointStatus[];
  onRefreshLocalEndpoints: () => Promise<void>;
  onSelectLocalModel: (endpoint: LocalEndpointStatus, modelOverride?: string) => void;
}

const PROVIDER_META: Array<{
  id: ByokApiProvider;
  envSlot: ApiKeySlot;
  label: string;
  placeholder: string;
  hint: string;
}> = [
  {
    id: 'gemini',
    envSlot: 'GEMINI_API_KEY',
    label: 'Google Gemini API Key',
    placeholder: 'AIza...',
    hint: 'Used for gemini-4-hydrogen, gemini-4-neon, gemini-3.5-flash-lite',
  },
  {
    id: 'openai-compatible',
    envSlot: 'OPENAI_API_KEY',
    label: 'OpenAI-Compatible API Key',
    placeholder: 'sk-...',
    hint: 'Used for OpenAI, OpenRouter, Together, or secured vLLM endpoints',
  },
  {
    id: 'anthropic',
    envSlot: 'ANTHROPIC_API_KEY',
    label: 'Anthropic API Key',
    placeholder: 'sk-ant-...',
    hint: 'Used for Claude Sonnet / Opus / Haiku models',
  },
];

export function ByokAuthModal({
  open,
  onClose,
  byokKeys,
  onSaveByokKeys,
  customBaseUrl,
  onSaveCustomBaseUrl,
  keyStatus,
  strictByok,
  activeProvider,
  cliSessions,
  onRefreshCliSessions,
  onSelectCliSubscription,
  localEndpoints,
  onRefreshLocalEndpoints,
  onSelectLocalModel,
}: ByokAuthModalProps) {
  const [draftKeys, setDraftKeys] = useState<ByokKeyMap>(byokKeys);
  const [draftBaseUrl, setDraftBaseUrl] = useState<string>(customBaseUrl);
  const [visible, setVisible] = useState<Record<ByokApiProvider, boolean>>({
    gemini: false,
    'openai-compatible': false,
    anthropic: false,
  });
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [refreshingCli, setRefreshingCli] = useState(false);
  const [refreshingLocal, setRefreshingLocal] = useState(false);

  useEffect(() => {
    if (open) {
      setDraftKeys(byokKeys);
      setDraftBaseUrl(customBaseUrl);
      setSavedNotice(null);
    }
  }, [open, byokKeys, customBaseUrl]);

  if (!open) return null;

  const handleSave = () => {
    const trimmedBase = draftBaseUrl.trim();
    const oaiKey = draftKeys['openai-compatible'].trim();
    onSaveByokKeys({
      gemini: draftKeys.gemini.trim(),
      'openai-compatible':
        !oaiKey && isLocalBaseUrl(trimmedBase) ? 'local' : oaiKey,
      anthropic: draftKeys.anthropic.trim(),
    });
    onSaveCustomBaseUrl(trimmedBase);
    setSavedNotice(
      trimmedBase && isLocalBaseUrl(trimmedBase)
        ? `Saved local endpoint (${trimmedBase}) with placeholder API key support.`
        : 'BYOK keys & endpoint settings saved to browser localStorage.'
    );
  };

  const handleClear = (provider: ByokApiProvider) => {
    const next = { ...draftKeys, [provider]: '' };
    setDraftKeys(next);
    onSaveByokKeys(next);
    setSavedNotice(`Cleared ${provider} browser key.`);
  };

  const handleRefreshCli = async () => {
    setRefreshingCli(true);
    try {
      await onRefreshCliSessions();
    } finally {
      setRefreshingCli(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-zinc-950/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="byok-modal-title"
    >
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-6 text-zinc-900 dark:text-zinc-100">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="byok-modal-title"
              className="text-lg font-semibold text-zinc-900 dark:text-zinc-100"
            >
              BYOK API Keys &amp; User Subscriptions
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed">
              Harness Studio is open for public use with your own credentials. Supply API keys here (stored only in browser localStorage), load them via your local <code className="font-mono">.env</code> / environment variables, or use an authenticated CLI subscription.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* User-Authenticated CLI Subscriptions */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <Terminal className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
              User-Authenticated CLI Subscriptions (Local Login)
            </h3>
            <button
              type="button"
              disabled={refreshingCli}
              onClick={() => void handleRefreshCli()}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshingCli ? 'animate-spin' : ''}`}
              />
              Refresh Status
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            {cliSessions.map((cli) => {
              const isSelected = activeProvider === cli.provider;
              return (
                <div
                  key={cli.provider}
                  className="border border-zinc-200 dark:border-zinc-800 rounded-lg px-3.5 py-2.5 bg-zinc-50/70 dark:bg-zinc-950/60 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                      {cli.label}
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 flex flex-wrap items-center gap-2">
                      <span
                        className={
                          cli.installed
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }
                      >
                        {cli.installed
                          ? `${cli.binaryName} installed`
                          : `${cli.binaryName} not on PATH`}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          cli.sessionDetected
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {cli.sessionDetected
                          ? 'Local login detected'
                          : `Sign in via "${cli.loginCommand}"`}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectCliSubscription(cli.provider);
                      setSavedNotice(
                        `Switched active execution models to ${cli.label}.`
                      );
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                        : 'bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {isSelected ? 'Active Subscription' : 'Use Subscription'}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Session tokens stay exclusively in your local CLI config (
            <code className="font-mono">~/.codex</code>,{' '}
            <code className="font-mono">~/.claude</code>,{' '}
            <code className="font-mono">~/.gemini</code>) and are never read,
            logged, or exported.
          </p>
        </section>

        {/* Offline Local Inference Servers */}
        <section className="pt-5 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
              Offline Local Models (Zero Internet &amp; Zero API Key)
            </h3>
            <button
              type="button"
              disabled={refreshingLocal}
              onClick={() => {
                setRefreshingLocal(true);
                void onRefreshLocalEndpoints().finally(() =>
                  setRefreshingLocal(false)
                );
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshingLocal ? 'animate-spin' : ''}`}
              />
              Scan Local Ports
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            {localEndpoints.map((ep) => (
              <div
                key={ep.id}
                className="border border-zinc-200 dark:border-zinc-800 rounded-lg px-3.5 py-2.5 bg-zinc-50/70 dark:bg-zinc-950/60 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                    {ep.label}{' '}
                    <span className="font-mono text-zinc-500 dark:text-zinc-400">
                      ({ep.baseUrl})
                    </span>
                  </div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">
                    <span
                      className={
                        ep.available
                          ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                          : 'text-zinc-500 dark:text-zinc-400'
                      }
                    >
                      {ep.available
                        ? ep.models.length > 0
                          ? `Online locally · ${ep.models.slice(0, 3).join(', ')}`
                          : 'Online locally'
                        : 'Not detected on localhost'}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectLocalModel(ep);
                    setSavedNotice(
                      `Switched active models to offline ${ep.label} (${ep.models[0] || 'default'}).`
                    );
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded-md bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Use Offline Model
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* BYOK Inputs */}
        <section className="pt-5 border-t border-zinc-200 dark:border-zinc-800 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
              BYOK API Keys (Browser Storage or Local .env)
            </h3>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Active provider: <span className="font-mono">{activeProvider}</span>
            </span>
          </div>

          <div className="space-y-3">
            {PROVIDER_META.map((p) => {
              const hasEnvKey = !strictByok && keyStatus[p.envSlot];
              return (
                <div
                  key={p.id}
                  className="border border-zinc-200 dark:border-zinc-800 rounded-lg p-3.5 space-y-2 bg-zinc-50/70 dark:bg-zinc-950/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`byok-input-${p.id}`}
                      className="text-xs font-medium text-zinc-800 dark:text-zinc-200"
                    >
                      {p.label}
                    </label>
                    <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                      {draftKeys[p.id].trim()
                        ? `Browser: ${maskApiKey(draftKeys[p.id])}`
                        : hasEnvKey
                          ? `Env: ${p.envSlot} configured`
                          : 'Not configured'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id={`byok-input-${p.id}`}
                      type={visible[p.id] ? 'text' : 'password'}
                      value={draftKeys[p.id]}
                      onChange={(e) =>
                        setDraftKeys((prev) => ({
                          ...prev,
                          [p.id]: e.target.value,
                        }))
                      }
                      placeholder={
                        p.id === 'openai-compatible' && isLocalBaseUrl(draftBaseUrl)
                          ? 'local (any placeholder accepted for local BASE_URL)'
                          : hasEnvKey
                            ? `Optional override (${p.envSlot} active in local env)`
                            : p.placeholder
                      }
                      autoComplete="off"
                      spellCheck={false}
                      className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setVisible((prev) => ({ ...prev, [p.id]: !prev[p.id] }))
                      }
                      aria-label={visible[p.id] ? 'Hide key' : 'Show key'}
                      className="p-2 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg cursor-pointer"
                    >
                      {visible[p.id] ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {draftKeys[p.id] && (
                      <button
                        type="button"
                        onClick={() => handleClear(p.id)}
                        aria-label={`Clear ${p.label}`}
                        className="p-2 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {p.id === 'openai-compatible' && (
                    <div className="pt-1 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="byok-custom-base-url"
                          className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300"
                        >
                          Custom BASE_URL (Optional — e.g. Ollama or llama.cpp)
                        </label>
                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => {
                              setDraftBaseUrl('http://localhost:11434/v1');
                              if (!draftKeys['openai-compatible'].trim()) {
                                setDraftKeys((prev) => ({
                                  ...prev,
                                  'openai-compatible': 'local',
                                }));
                              }
                            }}
                            className="text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 underline cursor-pointer"
                          >
                            Ollama
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDraftBaseUrl('http://127.0.0.1:8080/v1');
                              if (!draftKeys['openai-compatible'].trim()) {
                                setDraftKeys((prev) => ({
                                  ...prev,
                                  'openai-compatible': 'local',
                                }));
                              }
                            }}
                            className="text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 underline cursor-pointer"
                          >
                            llama.cpp
                          </button>
                          {draftBaseUrl && (
                            <button
                              type="button"
                              onClick={() => setDraftBaseUrl('')}
                              className="text-zinc-500 hover:text-red-600 underline cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        id="byok-custom-base-url"
                        type="url"
                        value={draftBaseUrl}
                        onChange={(e) => setDraftBaseUrl(e.target.value)}
                        placeholder="https://api.openai.com/v1 or http://localhost:11434/v1"
                        spellCheck={false}
                        className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none"
                      />
                    </div>
                  )}
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {p.hint}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              {savedNotice ||
                'Browser keys remain in localStorage and are forwarded only to your chosen provider.'}
            </span>
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-2 text-xs font-medium text-white bg-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 hover:bg-zinc-800 dark:hover:bg-zinc-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Save BYOK Keys
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
