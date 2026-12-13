import { ArrowUp, Cpu, ShieldCheck, Square } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import type {
  CliSessionStatus,
  LocalEndpointStatus,
  ModelEndpointConfig,
  PermissionMode,
  RoutingDecision,
  RoutingPreference,
} from '../types/ui';

interface PromptComposerProps {
  task: string;
  onTaskChange: (value: string) => void;
  preference: RoutingPreference;
  onPreferenceChange: (pref: RoutingPreference) => void;
  permissionMode: PermissionMode;
  onPermissionModeChange: (mode: PermissionMode) => void;
  maxRetries: number;
  onMaxRetriesChange: (n: number) => void;
  routePreview: RoutingDecision | null;
  frontierModel: ModelEndpointConfig;
  structuredModel: ModelEndpointConfig;
  presets: ModelEndpointConfig[];
  cliSessions: CliSessionStatus[];
  localEndpoints: LocalEndpointStatus[];
  onApplyPresetToTarget: (preset: ModelEndpointConfig) => void;
  onSelectLocalModel: (endpoint: LocalEndpointStatus, model?: string) => void;
  onOpenByokModal: () => void;
  isRunning: boolean;
  onRunTask: () => void;
  onStopTask: () => void;
}

export function PromptComposer({
  task,
  onTaskChange,
  preference,
  onPreferenceChange,
  permissionMode,
  onPermissionModeChange,
  maxRetries,
  onMaxRetriesChange,
  routePreview,
  frontierModel,
  structuredModel,
  presets,
  localEndpoints,
  onApplyPresetToTarget,
  onSelectLocalModel,
  onOpenByokModal,
  isRunning,
  onRunTask,
  onStopTask,
}: PromptComposerProps) {
  const targetIsFreehand = routePreview?.selectedMode === 'freehand';
  const activeModel = targetIsFreehand ? frontierModel : structuredModel;

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isRunning && task.trim()) {
        onRunTask();
      }
    }
  };

  const handleQuickModelChange = (value: string) => {
    if (value === '__open_auth__') {
      onOpenByokModal();
      return;
    }
    if (value.startsWith('local:')) {
      const epId = value.slice(6);
      const ep = localEndpoints.find((item) => item.id === epId);
      if (ep) onSelectLocalModel(ep);
      return;
    }
    const preset = presets.find((p) => p.id === value);
    if (preset) {
      onApplyPresetToTarget(preset);
    }
  };

  return (
    <div className="border-t border-zinc-200 dark:border-zinc-800 bg-[#faf9f7] dark:bg-[#111113] px-4 sm:px-8 py-4">
      <div className="max-w-3xl mx-auto space-y-2">
        <div className="rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 focus-within:border-zinc-500 dark:focus-within:border-zinc-500 transition-colors">
          <div className="px-4 pt-3 pb-2">
            <label htmlFor="claude-code-composer" className="sr-only">
              Coding task prompt
            </label>
            <textarea
              id="claude-code-composer"
              rows={3}
              value={task}
              disabled={isRunning}
              onKeyDown={handleKeyDown}
              onChange={(e) => onTaskChange(e.target.value)}
              placeholder="Ask Harness Studio to inspect files, write tests, refactor across modules, or run commands in the sandbox..."
              className="w-full resize-none bg-transparent text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none disabled:opacity-60"
            />
          </div>

          <div className="px-3 py-2 border-t border-zinc-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {/* Routing Mode Segmented Control */}
              <div
                className="inline-flex items-center p-0.5 bg-zinc-100 dark:bg-zinc-800 rounded-lg"
                role="group"
                aria-label="Execution mode routing"
              >
                {(['auto', 'structured', 'freehand'] as RoutingPreference[]).map(
                  (modeOpt) => {
                    const label =
                      modeOpt === 'auto'
                        ? 'Auto'
                        : modeOpt === 'freehand'
                          ? 'FreeHand'
                          : 'Structured';
                    const active = preference === modeOpt;
                    return (
                      <button
                        key={modeOpt}
                        type="button"
                        disabled={isRunning}
                        onClick={() => onPreferenceChange(modeOpt)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                          active
                            ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                            : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  }
                )}
              </div>

              {/* Permission Tier Selector */}
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/60 px-2 py-1">
                <ShieldCheck className="w-3 h-3 text-zinc-500 dark:text-zinc-400 shrink-0" />
                <select
                  aria-label="Permission mode"
                  disabled={isRunning}
                  value={permissionMode}
                  onChange={(e) =>
                    onPermissionModeChange(e.target.value as PermissionMode)
                  }
                  className="bg-transparent text-[11px] font-mono text-zinc-800 dark:text-zinc-200 focus:outline-none cursor-pointer"
                >
                  <option value="auto-safe" className="dark:bg-zinc-900">
                    auto-safe
                  </option>
                  <option value="ask" className="dark:bg-zinc-900">
                    ask
                  </option>
                  <option value="strict" className="dark:bg-zinc-900">
                    strict (read-only)
                  </option>
                </select>
              </div>

              {/* Active Model Quick Switcher */}
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/60 px-2 py-1">
                <Cpu className="w-3 h-3 text-zinc-500 dark:text-zinc-400 shrink-0" />
                <select
                  aria-label="Active model preset"
                  disabled={isRunning}
                  value={
                    presets.find(
                      (p) =>
                        p.provider === activeModel.provider &&
                        p.model === activeModel.model &&
                        (p.baseUrl || '') === (activeModel.baseUrl || '')
                    )?.id ?? ''
                  }
                  onChange={(e) => handleQuickModelChange(e.target.value)}
                  className="bg-transparent text-[11px] font-mono text-zinc-800 dark:text-zinc-200 focus:outline-none max-w-[170px] cursor-pointer"
                >
                  <option value="" disabled>
                    {activeModel.model}
                  </option>
                  {presets.map((p) => (
                    <option key={p.id} value={p.id} className="dark:bg-zinc-900">
                      {p.label}
                    </option>
                  ))}
                  {localEndpoints
                    .filter((ep) => ep.available)
                    .map((ep) => (
                      <option
                        key={`local:${ep.id}`}
                        value={`local:${ep.id}`}
                        className="dark:bg-zinc-900"
                      >
                        Local: {ep.label} ({ep.models[0] || 'loaded'})
                      </option>
                    ))}
                  <option value="__open_auth__" className="dark:bg-zinc-900">
                    Configure BYOK &amp; BASE_URL...
                  </option>
                </select>
              </div>

              {/* Max Retries */}
              <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400 px-1">
                <span className="whitespace-nowrap">Retries</span>
                <select
                  value={maxRetries}
                  disabled={isRunning}
                  onChange={(e) =>
                    onMaxRetriesChange(Number.parseInt(e.target.value, 10))
                  }
                  className="rounded border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-1.5 py-0.5 text-[11px] font-mono text-zinc-800 dark:text-zinc-200 focus:outline-none"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex items-center gap-2.5 ml-auto">
              <span className="hidden sm:inline text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                → {targetIsFreehand ? 'FreeHand' : 'Structured'}
                {routePreview
                  ? ` (${Math.round(routePreview.confidence * 100)}%)`
                  : ''}
              </span>

              {isRunning ? (
                <button
                  type="button"
                  onClick={onStopTask}
                  aria-label="Stop Run"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Square className="w-3 h-3" />
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!task.trim()}
                  onClick={onRunTask}
                  aria-label="Run Task"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#d97757] hover:bg-[#c56546] disabled:bg-zinc-300 dark:disabled:bg-zinc-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                  Run
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400 px-1">
          <span>
            Press <kbd className="font-mono">Enter</kbd> to run ·{' '}
            <kbd className="font-mono">Shift+Enter</kbd> for newline
          </span>
          <span className="truncate max-w-md">
            {routePreview?.reason ?? 'Ready to route'}
          </span>
        </div>
      </div>
    </div>
  );
}
