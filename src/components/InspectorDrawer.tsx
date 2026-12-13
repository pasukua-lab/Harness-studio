import { useEffect, useState } from 'react';
import {
  Camera,
  RotateCcw,
  Save,
  Scissors,
  ShieldAlert,
  Terminal,
  X,
} from 'lucide-react';
import {
  isCliSubscriptionProvider,
  maskApiKey,
  type ByokApiProvider,
  type ByokKeyMap,
} from '../lib/byok';
import {
  loadOfflineCache,
  OFFLINE_DEFAULT_FILE_CONTENTS,
  saveOfflineCache,
} from '../lib/offlineCache';
import type { HarnessTurn } from '../lib/sessions';
import type {
  ApiKeySlot,
  CheckpointSummary,
  CliSessionStatus,
  ExecutionMode,
  LocalEndpointStatus,
  ModelEndpointConfig,
  ProviderKind,
  RepoContextSource,
  RoutingDecision,
  TokenUsage,
} from '../types/ui';

export type InspectorTab = 'telemetry' | 'files' | 'models' | 'isolation';

interface InspectorDrawerProps {
  open: boolean;
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  onClose: () => void;
  latestTurn: HarnessTurn | null;
  isRunning: boolean;
  activeMode: ExecutionMode | null;
  routePreview: RoutingDecision | null;
  maxRetries: number;
  sandboxDir: string;
  repoContextSources: RepoContextSource[];
  checkpoints: CheckpointSummary[];
  onCreateCheckpoint: () => Promise<void>;
  onRollbackCheckpoint: (checkpointId: string) => Promise<void>;
  selectedFilePath: string;
  onSelectFilePath: (path: string) => void;
  historyContent: string;
  serverReachable: boolean;
  onSaveHistory: (content: string) => Promise<void>;
  frontierModel: ModelEndpointConfig;
  structuredModel: ModelEndpointConfig;
  onChangeFrontier: (cfg: ModelEndpointConfig) => void;
  onChangeStructured: (cfg: ModelEndpointConfig) => void;
  presets: ModelEndpointConfig[];
  keyStatus: Record<ApiKeySlot, boolean>;
  cliSessions: CliSessionStatus[];
  localEndpoints: LocalEndpointStatus[];
  onRefreshLocalEndpoints: () => Promise<void>;
  onSelectLocalModel: (endpoint: LocalEndpointStatus, model?: string) => void;
  strictByok: boolean;
  byokKeys: ByokKeyMap;
  onOpenByokModal: () => void;
  freehandWordCount: number;
  freehandPrompt: string;
  structuredPrompt: string;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatCost(usd: number): string {
  if (usd === 0) return '$0.0000';
  if (usd < 0.0001) return `$${usd.toFixed(6)}`;
  return `$${usd.toFixed(4)}`;
}

function CompactModelEditor({
  title,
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

  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
          {title}
        </span>
        <button
          type="button"
          onClick={onOpenByokModal}
          className="text-[11px] font-medium text-[#d97757] hover:underline cursor-pointer"
        >
          Manage Auth
        </button>
      </div>

      <select
        value={presets.find((p) => p.id === value.id)?.id || ''}
        onChange={(e) => {
          const match = presets.find((p) => p.id === e.target.value);
          if (match) onChange({ ...match });
        }}
        className="w-full rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none"
      >
        <option value="">Custom configuration</option>
        {presets.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>

      <div className="grid grid-cols-2 gap-2">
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
          className="rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-1.5 text-[11px] font-mono text-zinc-900 dark:text-zinc-100"
        >
          <option value="gemini">gemini</option>
          <option value="openai-compatible">openai-compatible</option>
          <option value="anthropic">anthropic</option>
          <option value="codex-cli">codex-cli</option>
          <option value="claude-cli">claude-cli</option>
          <option value="gemini-cli">gemini-cli</option>
        </select>

        <input
          type="text"
          value={value.model}
          onChange={(e) =>
            onChange({ ...value, id: 'custom', model: e.target.value })
          }
          placeholder="Model name"
          className="rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-1.5 text-[11px] font-mono text-zinc-900 dark:text-zinc-100"
        />
      </div>

      {value.provider !== 'gemini' && !isCli && (
        <input
          type="url"
          value={value.baseUrl || ''}
          onChange={(e) =>
            onChange({ ...value, id: 'custom', baseUrl: e.target.value })
          }
          placeholder="https://api.openai.com/v1 or http://localhost:11434/v1"
          className="w-full rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-1.5 text-[11px] font-mono text-zinc-900 dark:text-zinc-100"
        />
      )}

      <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
        {isCli
          ? cliInfo?.installed && cliInfo?.sessionDetected
            ? `${cliInfo.binaryName} subscription ready`
            : `Run "${cliInfo?.loginCommand ?? value.provider}" locally`
          : value.apiKeySlot === 'NONE'
            ? 'Local keyless inference'
            : byokConfigured
              ? `Browser BYOK: ${maskApiKey(byokKeys[value.provider as ByokApiProvider] || '')}`
              : envConfigured
                ? `.env (${value.apiKeySlot})`
                : 'BYOK key or .env needed'}
      </div>
    </div>
  );
}

export function InspectorDrawer({
  open,
  activeTab,
  onChangeTab,
  onClose,
  latestTurn,
  isRunning,
  activeMode,
  routePreview,
  maxRetries,
  sandboxDir,
  repoContextSources,
  checkpoints,
  onCreateCheckpoint,
  onRollbackCheckpoint,
  selectedFilePath,
  onSelectFilePath,
  historyContent,
  serverReachable,
  onSaveHistory,
  frontierModel,
  structuredModel,
  onChangeFrontier,
  onChangeStructured,
  presets,
  keyStatus,
  cliSessions,
  localEndpoints,
  onRefreshLocalEndpoints,
  onSelectLocalModel,
  strictByok,
  byokKeys,
  onOpenByokModal,
  freehandWordCount,
  freehandPrompt,
  structuredPrompt,
}: InspectorDrawerProps) {
  const [fileContent, setFileContent] = useState<string>('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [historyDraft, setHistoryDraft] = useState<string>(historyContent);
  const [savingHistory, setSavingHistory] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    setHistoryDraft(historyContent);
  }, [historyContent]);

  useEffect(() => {
    let cancelled = false;
    async function loadFile() {
      if (!open || activeTab !== 'files' || !selectedFilePath) return;
      setFileError(null);
      if (!serverReachable) {
        const cached = loadOfflineCache();
        const offlineText =
          (selectedFilePath === 'history.md' ? historyContent : undefined) ??
          cached.fileContents?.[selectedFilePath] ??
          OFFLINE_DEFAULT_FILE_CONTENTS[selectedFilePath];
        if (!cancelled) {
          if (offlineText !== undefined) {
            setFileContent(offlineText);
          } else {
            setFileError('File not yet cached for offline viewing.');
          }
        }
        return;
      }
      try {
        const res = await fetch(
          `/api/sandbox/file?path=${encodeURIComponent(selectedFilePath)}`
        );
        const data = (await res.json()) as { content?: string; error?: string };
        if (!cancelled) {
          if (!res.ok) {
            setFileError(data.error || 'Could not load file');
          } else {
            const text = data.content ?? '';
            setFileContent(text);
            saveOfflineCache({ fileContents: { [selectedFilePath]: text } });
          }
        }
      } catch {
        const cached = loadOfflineCache();
        const fallback =
          cached.fileContents?.[selectedFilePath] ??
          OFFLINE_DEFAULT_FILE_CONTENTS[selectedFilePath];
        if (!cancelled) {
          if (fallback !== undefined) {
            setFileContent(fallback);
          } else {
            setFileError('Failed to fetch file from sandbox');
          }
        }
      }
    }
    void loadFile();
    return () => {
      cancelled = true;
    };
  }, [open, activeTab, selectedFilePath, serverReachable, historyContent]);

  if (!open) return null;

  const latestUsage: TokenUsage = latestTurn?.completion?.totalUsage ??
    latestTurn?.steps[latestTurn.steps.length - 1]?.cumulativeUsage ?? {
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
    };

  const elapsedMs =
    latestTurn?.completion?.totalDurationMs ??
    latestTurn?.steps[latestTurn.steps.length - 1]?.elapsedTotalMs ??
    0;

  const handleSave = async () => {
    setSavingHistory(true);
    setSaveMessage(null);
    try {
      await onSaveHistory(historyDraft);
      setSaveMessage(
        serverReachable
          ? 'Saved history.md'
          : 'Saved history.md offline in browser cache'
      );
    } catch {
      setSaveMessage('Failed to save history.md');
    } finally {
      setSavingHistory(false);
    }
  };

  const handlePruneHistory = () => {
    const kept = historyDraft
      .split('\n')
      .filter((line) => !/^\s*-\s*\[x\]/i.test(line));
    setHistoryDraft(kept.join('\n'));
    setSaveMessage('Pruned completed checklist items (click Save)');
  };

  return (
    <aside className="fixed lg:static inset-y-0 right-0 z-40 w-full max-w-[390px] shrink-0 bg-[#f4f3ef] dark:bg-[#17171a] border-l border-zinc-200 dark:border-zinc-800 flex flex-col h-full">
      {/* Inspector Header Tabs */}
      <div className="px-3 py-2.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 overflow-x-auto">
          {(
            [
              ['telemetry', 'Telemetry'],
              ['files', 'Files'],
              ['models', 'Models'],
              ['isolation', 'Isolation'],
            ] as Array<[InspectorTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onChangeTab(id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === id
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="p-1.5 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 rounded-md hover:bg-zinc-200/60 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Inspector Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {activeTab === 'telemetry' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Active Mode
                </div>
                <div className="mt-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {activeMode === 'freehand'
                    ? 'FreeHand'
                    : activeMode === 'structured'
                      ? 'Structured'
                      : isRunning
                        ? 'Routing...'
                        : latestTurn?.completion?.finalMode === 'freehand'
                          ? 'FreeHand'
                          : latestTurn?.completion?.finalMode === 'structured'
                            ? 'Structured'
                            : 'Idle'}
                </div>
              </div>

              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Elapsed
                </div>
                <div className="mt-1 text-sm font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                  {formatDuration(elapsedMs)}
                </div>
              </div>

              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Tokens (In / Out)
                </div>
                <div className="mt-1 text-xs font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                  {latestUsage.inputTokens.toLocaleString()} /{' '}
                  {latestUsage.outputTokens.toLocaleString()}
                </div>
              </div>

              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Est. Cost
                </div>
                <div className="mt-1 text-sm font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                  {formatCost(latestUsage.estimatedCostUsd)}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 space-y-2 text-xs">
              <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                Router Decision Preview
              </div>
              <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
                {routePreview?.reason ?? 'Enter a task prompt to preview routing.'}
              </p>
              {routePreview && routePreview.matchedSignals.length > 0 && (
                <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  Signals: {routePreview.matchedSignals.join(' · ')}
                </div>
              )}
              <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                <span>Escalation threshold</span>
                <span className="font-mono tabular-nums">
                  {maxRetries} identical errors
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Workspace Diff
              </div>
              <pre className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3 text-[11px] font-mono text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap break-words max-h-80 overflow-auto">
                {latestTurn?.completion?.workspaceDiff ||
                  'Run a task to capture live git/workspace changes.'}
              </pre>
            </div>
          </div>
        )}

        {activeTab === 'files' && (
          <div className="space-y-4">
            {/* Detected HARNESS.md / AGENTS.md Repo Context */}
            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Repository Instructions
                </span>
                <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  {repoContextSources.length > 0
                    ? `${repoContextSources.length} active`
                    : 'None'}
                </span>
              </div>
              {repoContextSources.length > 0 ? (
                <div className="space-y-1">
                  {repoContextSources.map((src) => (
                    <button
                      key={src.filename}
                      type="button"
                      onClick={() => onSelectFilePath(src.filename)}
                      className="w-full text-left flex items-center justify-between gap-2 text-[11px] font-mono px-2 py-1 rounded bg-zinc-50 dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 cursor-pointer"
                    >
                      <span>{src.filename}</span>
                      <span className="text-zinc-400">{src.charCount} chars</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Add <code className="font-mono">HARNESS.md</code> or{' '}
                  <code className="font-mono">AGENTS.md</code> to inject build,
                  test, and style rules automatically.
                </p>
              )}
            </div>

            {/* Workspace Checkpoints & One-Click Rollback */}
            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Workspace Checkpoints
                </span>
                <button
                  type="button"
                  disabled={!serverReachable || isRunning}
                  onClick={() => void onCreateCheckpoint()}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded cursor-pointer disabled:opacity-50"
                >
                  <Camera className="w-3 h-3" />
                  Snapshot
                </button>
              </div>
              {checkpoints.length === 0 ? (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Checkpoints are created automatically before task edits so you can roll back cleanly in one step.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {checkpoints.slice(0, 6).map((cp) => (
                    <div
                      key={cp.id}
                      className="flex items-center justify-between gap-2 rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          {cp.label}
                        </div>
                        <div className="font-mono text-zinc-500 dark:text-zinc-400">
                          {cp.kind} · {cp.fileCount} files
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!serverReachable || isRunning}
                        onClick={() => void onRollbackCheckpoint(cp.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-amber-800 dark:text-amber-300 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Rollback
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
              <div className="px-3 py-2 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs">
                <span className="font-mono font-medium text-zinc-900 dark:text-zinc-100 truncate">
                  {selectedFilePath}
                </span>
                <span className="text-[11px] text-zinc-400 shrink-0">
                  Read-only
                </span>
              </div>
              <div className="p-3 max-h-56 overflow-auto">
                {fileError ? (
                  <div className="text-xs font-mono text-red-700 dark:text-red-400">
                    {fileError}
                  </div>
                ) : (
                  <pre className="text-[11px] font-mono text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap break-words leading-relaxed">
                    {fileContent}
                  </pre>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    history.md (FreeHand Memory)
                  </div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Editable &amp; prunable across sessions
                  </div>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  {historyDraft.length} chars
                </span>
              </div>

              <textarea
                value={historyDraft}
                onChange={(e) => setHistoryDraft(e.target.value)}
                rows={8}
                className="w-full rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 p-2.5 text-[11px] font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none"
              />

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                  {saveMessage || 'Syncs to SANDBOX_DIR/history.md'}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handlePruneHistory}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded cursor-pointer"
                  >
                    <Scissors className="w-3 h-3" />
                    Prune
                  </button>
                  <button
                    type="button"
                    disabled={savingHistory}
                    onClick={() => void handleSave()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-white bg-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 hover:bg-zinc-800 dark:hover:bg-zinc-200 rounded cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3 h-3" />
                    {savingHistory ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'models' && (
          <div className="space-y-4">
            <CompactModelEditor
              title="FreeHand Mode (Frontier)"
              value={frontierModel}
              onChange={onChangeFrontier}
              presets={presets}
              keyStatus={keyStatus}
              cliSessions={cliSessions}
              strictByok={strictByok}
              byokKeys={byokKeys}
              onOpenByokModal={onOpenByokModal}
            />

            <CompactModelEditor
              title="Structured Mode (Mid / Small)"
              value={structuredModel}
              onChange={onChangeStructured}
              presets={presets}
              keyStatus={keyStatus}
              cliSessions={cliSessions}
              strictByok={strictByok}
              byokKeys={byokKeys}
              onOpenByokModal={onOpenByokModal}
            />

            {localEndpoints.length > 0 && (
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Offline Local Inference
                  </span>
                  <button
                    type="button"
                    onClick={() => void onRefreshLocalEndpoints()}
                    className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 underline cursor-pointer"
                  >
                    Scan Ports
                  </button>
                </div>
                <div className="space-y-2">
                  {localEndpoints.map((ep) => (
                    <div
                      key={ep.id}
                      className="flex items-center justify-between gap-2 text-[11px] border border-zinc-200 dark:border-zinc-800 rounded-md px-2.5 py-2"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">
                          {ep.label}{' '}
                          <span
                            className={
                              ep.available
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-zinc-400'
                            }
                          >
                            · {ep.available ? 'Online' : 'Offline'}
                          </span>
                        </div>
                        <div className="font-mono text-zinc-500 dark:text-zinc-400 truncate">
                          {ep.models[0] || ep.baseUrl}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectLocalModel(ep)}
                        className="px-2 py-1 text-[11px] font-medium rounded border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 shrink-0 cursor-pointer"
                      >
                        Use
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  FreeHand System Prompt
                </span>
                <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  {freehandWordCount} words
                </span>
              </div>
              <pre className="text-[11px] font-mono text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap max-h-40 overflow-auto">
                {freehandPrompt}
              </pre>
            </div>

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Structured Mode Prompt
                </span>
                <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  5 typed tools
                </span>
              </div>
              <pre className="text-[11px] font-mono text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap max-h-40 overflow-auto">
                {structuredPrompt}
              </pre>
            </div>
          </div>
        )}

        {activeTab === 'isolation' && (
          <div className="space-y-4">
            <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-300">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                Container / VM Isolation Notice
              </div>
              <p className="text-xs text-amber-950 dark:text-amber-200/90 leading-relaxed">
                In-process confinement inside{' '}
                <code className="font-mono">{sandboxDir}</code> blocks path
                traversal, symlink escapes, and secret leakage, but production
                untrusted workloads should run inside Docker, gVisor, or
                Firecracker with network egress disabled.
              </p>
            </div>

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 space-y-2 text-xs">
              <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                Active In-Process Safeguards
              </div>
              <ul className="space-y-1.5 text-zinc-600 dark:text-zinc-400">
                <li>
                  · Path &amp; Symlink prefix guard via{' '}
                  <code className="font-mono">realpathSync</code>
                </li>
                <li>· Child process env credential scrubbing</li>
                <li>· Per-command FreeHand timeouts (1–120s)</li>
                <li>· Structured destructive command blocklist</li>
                <li>· Auto-escalation after {maxRetries} identical errors</li>
              </ul>
            </div>

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                <Terminal className="w-3.5 h-3.5" />
                CLI &amp; Hardened Docker
              </div>
              <pre className="text-[11px] font-mono text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap leading-relaxed">
{`npm run harness -- "Add edge-case tests"
npm run harness -- "Refactor pricing" --mode freehand

docker run --rm -it \\
  --cap-drop=ALL --security-opt=no-new-privileges \\
  --read-only -v "$(pwd)/sandbox:/workspace:rw" \\
  --network=none node:22-alpine`}
              </pre>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
