import { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import {
  maskApiKey,
  type ByokApiProvider,
  type ByokKeyMap,
} from '../lib/byok';
import type {
  ApiKeySlot,
  CliSessionStatus,
  CliSubscriptionProviderKind,
  ProviderKind,
} from '../types/ui';

interface ByokAuthModalProps {
  open: boolean;
  onClose: () => void;
  byokKeys: ByokKeyMap;
  onSaveByokKeys: (next: ByokKeyMap) => void;
  keyStatus: Record<ApiKeySlot, boolean>;
  strictByok: boolean;
  activeProvider: ProviderKind;
  cliSessions: CliSessionStatus[];
  onRefreshCliSessions: () => Promise<void>;
  onSelectCliSubscription: (provider: CliSubscriptionProviderKind) => void;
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
  keyStatus,
  strictByok,
  activeProvider,
  cliSessions,
  onRefreshCliSessions,
  onSelectCliSubscription,
}: ByokAuthModalProps) {
  const [draftKeys, setDraftKeys] = useState<ByokKeyMap>(byokKeys);
  const [visible, setVisible] = useState<Record<ByokApiProvider, boolean>>({
    gemini: false,
    'openai-compatible': false,
    anthropic: false,
  });
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [refreshingCli, setRefreshingCli] = useState(false);

  useEffect(() => {
    if (open) {
      setDraftKeys(byokKeys);
      setSavedNotice(null);
    }
  }, [open, byokKeys]);

  if (!open) return null;

  const handleSave = () => {
    onSaveByokKeys({
      gemini: draftKeys.gemini.trim(),
      'openai-compatible': draftKeys['openai-compatible'].trim(),
      anthropic: draftKeys.anthropic.trim(),
    });
    setSavedNotice('API keys saved to browser localStorage.');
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
      className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="byok-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="byok-modal-title"
              className="text-lg font-semibold text-slate-900"
            >
              BYOK API Keys & User Subscriptions
            </h2>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Harness Studio is open for public use with your own credentials. Supply API keys here (stored only in browser localStorage), load them via your local <code className="font-mono">.env</code> / environment variables, or use an authenticated CLI subscription.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* User-Authenticated CLI Subscriptions */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Terminal className="w-4 h-4 text-slate-700" />
              User-Authenticated CLI Subscriptions (Local Login)
            </h3>
            <button
              type="button"
              disabled={refreshingCli}
              onClick={() => void handleRefreshCli()}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-950 cursor-pointer disabled:opacity-50"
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
                  className="border border-slate-200 rounded-lg px-3.5 py-2.5 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="text-xs font-medium text-slate-900">
                      {cli.label}
                    </div>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                      <span
                        className={
                          cli.installed
                            ? 'text-emerald-700 font-medium'
                            : 'text-slate-500'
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
                            ? 'text-emerald-700 font-medium'
                            : 'text-amber-700'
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
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-800 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {isSelected ? 'Active Subscription' : 'Use Subscription'}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-slate-500">
            Session tokens stay exclusively in your local CLI config (
            <code className="font-mono">~/.codex</code>,{' '}
            <code className="font-mono">~/.claude</code>,{' '}
            <code className="font-mono">~/.gemini</code>) and are never read,
            logged, or exported.
          </p>
        </section>

        {/* BYOK Inputs */}
        <section className="pt-5 border-t border-slate-200 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-slate-700" />
              BYOK API Keys (Browser Storage or Local .env)
            </h3>
            <span className="text-xs text-slate-500">
              Active provider: <span className="font-mono">{activeProvider}</span>
            </span>
          </div>

          <div className="space-y-3">
            {PROVIDER_META.map((p) => {
              const hasEnvKey = !strictByok && keyStatus[p.envSlot];
              return (
                <div
                  key={p.id}
                  className="border border-slate-200 rounded-lg p-3.5 space-y-2 bg-slate-50/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`byok-input-${p.id}`}
                      className="text-xs font-medium text-slate-800"
                    >
                      {p.label}
                    </label>
                    <span className="text-xs font-mono text-slate-500">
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
                        hasEnvKey
                          ? `Optional override (${p.envSlot} active in local env)`
                          : p.placeholder
                      }
                      autoComplete="off"
                      spellCheck={false}
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setVisible((prev) => ({ ...prev, [p.id]: !prev[p.id] }))
                      }
                      aria-label={visible[p.id] ? 'Hide key' : 'Show key'}
                      className="p-2 text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-lg cursor-pointer"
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
                        className="p-2 text-red-700 hover:bg-red-50 bg-white border border-slate-200 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">{p.hint}</p>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500">
              {savedNotice ||
                'Browser keys remain in localStorage and are forwarded only to your chosen provider.'}
            </span>
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Save BYOK Keys
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
