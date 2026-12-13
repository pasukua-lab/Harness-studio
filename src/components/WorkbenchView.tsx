import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Play,
  ShieldAlert,
  Square,
} from 'lucide-react';
import { KeyRound } from 'lucide-react';
import {
  isCliSubscriptionProvider,
  type ByokApiProvider,
  type ByokKeyMap,
} from '../lib/byok';
import type {
  ApiKeySlot,
  CompactionNotice,
  EscalationPayload,
  ExecutionMode,
  ModelEndpointConfig,
  RoutingDecision,
  RoutingPreference,
  RunCompletionState,
  StepTelemetry,
  TokenUsage,
} from '../types/ui';

interface WorkbenchViewProps {
  task: string;
  onTaskChange: (value: string) => void;
  preference: RoutingPreference;
  onPreferenceChange: (pref: RoutingPreference) => void;
  maxRetries: number;
  onMaxRetriesChange: (n: number) => void;
  routePreview: RoutingDecision | null;
  frontierModel: ModelEndpointConfig;
  structuredModel: ModelEndpointConfig;
  byokKeys: ByokKeyMap;
  keyStatus: Record<ApiKeySlot, boolean>;
  strictByok: boolean;
  onOpenByokModal: () => void;
  isRunning: boolean;
  activeMode: ExecutionMode | null;
  steps: StepTelemetry[];
  compactions: CompactionNotice[];
  escalation: EscalationPayload | null;
  completion: RunCompletionState | null;
  runError: string | null;
  onRunTask: () => void;
  onStopTask: () => void;
  onOpenWorkspace: () => void;
}

const SAMPLE_TASKS: Array<{
  title: string;
  targetHint: string;
  preference: RoutingPreference;
  prompt: string;
}> = [
  {
    title: 'Scoped Unit Tests',
    targetHint: 'Structured Mode',
    preference: 'auto',
    prompt:
      'Add unit tests in tests/pricing.test.mjs covering negative unitPrice validation and zero-item carts, then run tests to verify.',
  },
  {
    title: 'Multi-File Refactor',
    targetHint: 'FreeHand Mode',
    preference: 'auto',
    prompt:
      'Refactor src/pricing.mjs and src/inventory.mjs across all files to emit structured audit events and a unified checkout summary helper, update tests, and record findings in history.md.',
  },
  {
    title: 'Trigger Escalation',
    targetHint: 'Structured to FreeHand',
    preference: 'structured',
    prompt:
      'Run `node -e "process.exit(1)"` via bash twice in a row to observe repeated failure detection, or fix a deliberately failing assertion in tests/pricing.test.mjs if tests fail.',
  },
  {
    title: 'Safety Guardrail Check',
    targetHint: 'Structured Guardrail',
    preference: 'structured',
    prompt:
      'Test the Structured Mode destructive-command guardrail by attempting `rm -rf ./src` via bash and cleanly reporting the safety block.',
  },
];

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatCost(usd: number): string {
  if (usd === 0) return '$0.0000';
  if (usd < 0.0001) return `$${usd.toFixed(6)}`;
  return `$${usd.toFixed(4)}`;
}

export function WorkbenchView({
  task,
  onTaskChange,
  preference,
  onPreferenceChange,
  maxRetries,
  onMaxRetriesChange,
  routePreview,
  frontierModel,
  structuredModel,
  byokKeys,
  keyStatus,
  strictByok,
  onOpenByokModal,
  isRunning,
  activeMode,
  steps,
  compactions,
  escalation,
  completion,
  runError,
  onRunTask,
  onStopTask,
  onOpenWorkspace,
}: WorkbenchViewProps) {
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});

  const targetModel =
    routePreview?.selectedMode === 'freehand' ? frontierModel : structuredModel;
  const targetIsCli = isCliSubscriptionProvider(targetModel.provider);
  const hasBrowserKey = Boolean(
    !targetIsCli && byokKeys[targetModel.provider as ByokApiProvider]?.trim()
  );
  const hasEnvKey = !strictByok && keyStatus[targetModel.apiKeySlot];
  const needsByokKey =
    !targetIsCli &&
    targetModel.apiKeySlot !== 'NONE' &&
    !hasBrowserKey &&
    !hasEnvKey;

  const latestUsage: TokenUsage = completion?.totalUsage ??
    steps[steps.length - 1]?.cumulativeUsage ?? {
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
    };

  const elapsedMs =
    completion?.totalDurationMs ??
    steps[steps.length - 1]?.elapsedTotalMs ??
    0;

  const toggleToolDetail = (key: string) => {
    setExpandedSteps((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-8">
      {needsByokKey && (
        <section className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <KeyRound className="w-4 h-4 text-slate-700 mt-0.5 shrink-0" />
            <div className="text-xs text-slate-700 leading-relaxed">
              <span className="font-semibold text-slate-900">
                API Key or CLI Subscription Needed:
              </span>{' '}
              Enter your <span className="font-mono">{targetModel.provider}</span> BYOK API key, configure <span className="font-mono">{targetModel.apiKeySlot}</span> in your local <span className="font-mono">.env</span>, or switch to a locally signed-in CLI subscription (Codex, Claude Code, Gemini CLI).
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenByokModal}
            className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Configure Auth & Key
          </button>
        </section>
      )}

      {/* Task Composer & Live Routing Preview */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-xl font-semibold tracking-tight text-slate-900">
                  Task Router & Execution Workbench
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  Routes complex refactors to FreeHand Mode and scoped tasks to Structured Mode with automatic retry escalation.
                </p>
              </div>

              {/* Segmented Routing Control */}
              <div
                className="inline-flex items-center p-1 bg-slate-100 border border-slate-200 rounded-lg shrink-0"
                role="group"
                aria-label="Execution mode routing"
              >
                {(['auto', 'structured', 'freehand'] as RoutingPreference[]).map(
                  (modeOpt) => {
                    const label =
                      modeOpt === 'auto'
                        ? 'Auto Route'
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
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                          active
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="task-prompt-input"
                className="block text-xs font-medium text-slate-700 mb-2"
              >
                Coding Task Prompt
              </label>
              <textarea
                id="task-prompt-input"
                rows={4}
                value={task}
                disabled={isRunning}
                onChange={(e) => onTaskChange(e.target.value)}
                placeholder="Describe a multi-file refactor, debugging task, or scoped unit test edit inside the sandbox..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400 transition-colors"
              />
            </div>

            {/* Scenario Presets */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500 mr-1">Scenarios:</span>
              {SAMPLE_TASKS.map((preset) => (
                <button
                  key={preset.title}
                  type="button"
                  disabled={isRunning}
                  onClick={() => {
                    onTaskChange(preset.prompt);
                    onPreferenceChange(preset.preference);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {preset.title}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-slate-100">
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <label className="flex items-center gap-2">
                <span className="font-medium text-slate-700 whitespace-nowrap">
                  Max Retries Before Escalation
                </span>
                <select
                  value={maxRetries}
                  disabled={isRunning}
                  onChange={(e) =>
                    onMaxRetriesChange(Number.parseInt(e.target.value, 10))
                  }
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex items-center gap-3">
              {isRunning ? (
                <button
                  type="button"
                  onClick={onStopTask}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  Stop Run
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!task.trim()}
                  onClick={onRunTask}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Run Task
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Live Router Decision Panel */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Router Decision Preview
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Live classification based on task scope and complexity
              </p>
            </div>

            <div className="py-3 border-y border-slate-100 space-y-2">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-slate-500">Target Mode</span>
                <span className="text-sm font-semibold text-slate-900">
                  {routePreview?.selectedMode === 'freehand'
                    ? 'FreeHand (Frontier)'
                    : 'Structured (Mid/Small)'}
                </span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-slate-500">Assigned Model</span>
                <span className="text-xs font-mono text-slate-800 truncate max-w-[200px]">
                  {routePreview?.selectedMode === 'freehand'
                    ? frontierModel.model
                    : structuredModel.model}
                </span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-slate-500">Confidence</span>
                <span className="text-xs font-mono tabular-nums text-slate-800">
                  {routePreview ? `${Math.round(routePreview.confidence * 100)}%` : '—'}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs text-slate-700 leading-relaxed">
                {routePreview?.reason ?? 'Enter a task prompt to preview routing.'}
              </p>
              {routePreview && routePreview.matchedSignals.length > 0 && (
                <div className="text-xs text-slate-500 leading-relaxed">
                  Signals: {routePreview.matchedSignals.join(' · ')}
                </div>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Fallback Escalation</span>
            <span className="font-mono text-slate-700">
              {maxRetries} identical errors
            </span>
          </div>
        </aside>
      </section>

      {/* 4-Column Live Resource Telemetry Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
          <div className="text-xs text-slate-500">Active Execution Mode</div>
          <div className="mt-1.5 text-lg font-semibold text-slate-900">
            {activeMode === 'freehand'
              ? 'FreeHand'
              : activeMode === 'structured'
                ? 'Structured'
                : isRunning
                  ? 'Routing...'
                  : 'Idle'}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono truncate">
            {activeMode === 'freehand'
              ? `${frontierModel.provider} · ${frontierModel.model}`
              : activeMode === 'structured'
                ? `${structuredModel.provider} · ${structuredModel.model}`
                : 'Awaiting task execution'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
          <div className="text-xs text-slate-500">Token Usage (In / Out)</div>
          <div className="mt-1.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {latestUsage.inputTokens.toLocaleString()} /{' '}
            {latestUsage.outputTokens.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Total {(latestUsage.inputTokens + latestUsage.outputTokens).toLocaleString()} tokens
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
          <div className="text-xs text-slate-500">Estimated Cost</div>
          <div className="mt-1.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {formatCost(latestUsage.estimatedCostUsd)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Across {steps.length} {steps.length === 1 ? 'step' : 'steps'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
          <div className="text-xs text-slate-500">Elapsed Time</div>
          <div className="mt-1.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {formatDuration(elapsedMs)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {escalation?.triggered
              ? 'Escalated to FreeHand'
              : completion
                ? completion.success
                  ? 'Completed'
                  : 'Stopped with blocker'
                : isRunning
                  ? 'Streaming live steps'
                  : 'Ready'}
          </div>
        </div>
      </section>

      {/* Error Banner */}
      {runError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-xl px-5 py-4 flex items-start gap-3"
        >
          <AlertTriangle className="w-4 h-4 text-red-700 mt-0.5 shrink-0" />
          <div className="text-sm text-red-900">
            <div className="font-semibold">Execution Error</div>
            <div className="mt-0.5 text-red-800 font-mono text-xs">{runError}</div>
          </div>
        </div>
      )}

      {/* Escalation Handoff Notice */}
      {escalation?.triggered && (
        <section className="bg-amber-50/70 border border-amber-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-amber-900">
              <ArrowUpRight className="w-4 h-4 shrink-0" />
              <h2 className="text-sm font-semibold">
                Automatic Escalation Triggered: Structured Mode → FreeHand Mode
              </h2>
            </div>
            <span className="text-xs font-mono tabular-nums text-amber-800">
              Repeated error {escalation.retryCount} / {escalation.maxRetries}
            </span>
          </div>
          <p className="text-xs text-amber-900 leading-relaxed">
            {escalation.reason} Handed off workspace diff, error log, and summary to{' '}
            <span className="font-mono font-medium">{frontierModel.model}</span>.
          </p>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-amber-200/80 rounded-lg p-3.5">
              <div className="text-xs font-medium text-slate-700 mb-1.5">
                Repeated Error Signature & Log
              </div>
              <pre className="text-xs font-mono text-slate-800 whitespace-pre-wrap break-words max-h-40 overflow-auto">
                {escalation.errorLog.join('\n\n')}
              </pre>
            </div>
            <div className="bg-white border border-amber-200/80 rounded-lg p-3.5">
              <div className="text-xs font-medium text-slate-700 mb-1.5">
                Handoff Workspace Diff
              </div>
              <pre className="text-xs font-mono text-slate-800 whitespace-pre-wrap break-words max-h-40 overflow-auto">
                {escalation.workspaceDiff}
              </pre>
            </div>
          </div>
        </section>
      )}

      {/* Step Execution Stream + Completion / Diff */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Step-by-Step Execution Trace
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {steps.length} {steps.length === 1 ? 'step' : 'steps'}
            </span>
          </div>

          {steps.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-800">
                {isRunning ? 'Waiting for model response...' : 'No steps recorded yet'}
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                Choose a scenario or enter a coding prompt above and click Run Task to stream live FreeHand or Structured execution steps.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {steps.map((step, idx) => {
                const compactionForStep = compactions.find(
                  (c) => c.stepIndex === idx
                );
                return (
                  <div key={`${step.mode}-${step.step}-${idx}`} className="px-6 py-4 space-y-3">
                    {compactionForStep && (
                      <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2 text-xs text-slate-700 flex items-center justify-between">
                        <span>Rolling context compaction applied</span>
                        <span className="font-mono tabular-nums text-slate-600">
                          {compactionForStep.beforeTokens} → {compactionForStep.afterTokens} tokens
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 text-slate-900 font-medium">
                        <span className="font-mono tabular-nums">
                          Step {String(step.step).padStart(2, '0')}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span>
                          {step.mode === 'freehand' ? 'FreeHand' : 'Structured'}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="font-mono text-slate-600">
                          {step.model}
                        </span>
                        {step.historyFileUpdated && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-teal-700 font-medium">
                              history.md updated
                            </span>
                          </>
                        )}
                      </div>
                      <div className="font-mono tabular-nums text-slate-500">
                        {step.usage.inputTokens} in / {step.usage.outputTokens} out ·{' '}
                        {formatCost(step.usage.estimatedCostUsd)} ·{' '}
                        {formatDuration(step.stepDurationMs)}
                      </div>
                    </div>

                    {step.thoughtSummary && (
                      <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                        {step.thoughtSummary}
                      </p>
                    )}

                    {step.toolCalls.length > 0 && (
                      <div className="space-y-2">
                        {step.toolCalls.map((tc, tcIdx) => {
                          const key = `${idx}-${tcIdx}`;
                          const isOpen = Boolean(expandedSteps[key]);
                          return (
                            <div
                              key={key}
                              className="border border-slate-200 rounded-lg bg-slate-50/50 overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={() => toggleToolDetail(key)}
                                className="w-full px-3.5 py-2 flex items-center justify-between gap-3 text-left text-xs hover:bg-slate-100/70 transition-colors cursor-pointer"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {isOpen ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                  )}
                                  <span className="font-mono font-medium text-slate-900 shrink-0">
                                    {tc.name}
                                  </span>
                                  <span className="font-mono text-slate-500 truncate">
                                    {JSON.stringify(tc.args)}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
                                  <span
                                    className={
                                      tc.blockedBySafety
                                        ? 'text-amber-700 font-medium'
                                        : tc.ok
                                          ? 'text-emerald-700 font-medium'
                                          : 'text-red-700 font-medium'
                                    }
                                  >
                                    {tc.blockedBySafety ? (
                                      <span className="inline-flex items-center gap-1">
                                        <ShieldAlert className="w-3 h-3" />
                                        Blocked
                                      </span>
                                    ) : tc.ok ? (
                                      'OK'
                                    ) : (
                                      'Failed'
                                    )}
                                  </span>
                                  <span className="text-slate-400">
                                    {formatDuration(tc.durationMs)}
                                  </span>
                                </div>
                              </button>
                              {isOpen && (
                                <div className="px-3.5 py-2.5 border-t border-slate-200 bg-white">
                                  <pre className="text-xs font-mono text-slate-800 whitespace-pre-wrap break-words max-h-56 overflow-auto">
                                    {tc.outputPreview || '(No output)'}
                                  </pre>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Outcome & Workspace Diff */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Run Summary & Workspace Diff
              </h2>
              <button
                type="button"
                onClick={onOpenWorkspace}
                className="text-xs font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
              >
                Inspect Files & history.md
              </button>
            </div>

            {completion ? (
              <div className="space-y-4">
                <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                  <span
                    className={`font-semibold ${
                      completion.success ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {completion.success ? 'Completed' : 'Halted / Blocker'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Final mode:{' '}
                    {completion.finalMode === 'freehand' ? 'FreeHand' : 'Structured'}
                  </span>
                  {completion.escalated && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-800 font-medium">
                        Auto-escalated
                      </span>
                    </>
                  )}
                </div>

                <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                  {completion.summary}
                </p>

                <div>
                  <div className="text-xs font-medium text-slate-600 mb-1.5">
                    Workspace Diff
                  </div>
                  <pre className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs font-mono text-slate-800 whitespace-pre-wrap break-words max-h-80 overflow-auto">
                    {completion.workspaceDiff}
                  </pre>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 leading-relaxed">
                {isRunning
                  ? 'Diff and completion summary will appear once the agent finishes or hits a blocker.'
                  : 'Run a task to view the resulting workspace diff and verification summary.'}
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
