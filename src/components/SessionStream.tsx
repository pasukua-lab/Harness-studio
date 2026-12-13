import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  FileDiff,
  FileText,
  FolderGit2,
  KeyRound,
  Search,
  ShieldAlert,
  Terminal,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { HarnessTurn, StarterScenario } from '../lib/sessions';
import { STARTER_SCENARIOS } from '../lib/sessions';
import type {
  ModelEndpointConfig,
  RepoContextSource,
  RoutingPreference,
  StepTelemetry,
  ToolCallTrace,
} from '../types/ui';

interface SessionStreamProps {
  turns: HarnessTurn[];
  isRunning: boolean;
  sandboxDir: string;
  repoContextSources: RepoContextSource[];
  frontierModel: ModelEndpointConfig;
  structuredModel: ModelEndpointConfig;
  needsAuthBanner: boolean;
  activeProviderLabel: string;
  onOpenByokModal: () => void;
  onSelectScenario: (scenario: StarterScenario) => void;
  onInspectFiles: () => void;
  onInspectDiff: () => void;
  onRespondApproval: (approvalId: string, approved: boolean) => Promise<void>;
  onRollbackCheckpoint: (checkpointId: string) => Promise<void>;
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

function getToolDisplay(tc: ToolCallTrace): {
  verb: string;
  target: string;
  Icon: typeof Terminal;
} {
  const args = tc.args ?? {};
  switch (tc.name) {
    case 'bash':
      return {
        verb: 'Bash',
        target:
          typeof args.command === 'string'
            ? `${args.command}${typeof args.timeout_seconds === 'number' ? ` (${args.timeout_seconds}s)` : ''}`
            : JSON.stringify(args),
        Icon: Terminal,
      };
    case 'read_file':
      return {
        verb: 'Read',
        target:
          typeof args.path === 'string' ? args.path : JSON.stringify(args),
        Icon: FileText,
      };
    case 'apply_diff':
      return {
        verb: 'Edit',
        target:
          typeof args.path === 'string' ? args.path : JSON.stringify(args),
        Icon: FileDiff,
      };
    case 'grep_search':
      return {
        verb: 'Grep',
        target:
          typeof args.pattern === 'string'
            ? `"${args.pattern}"${typeof args.path === 'string' ? ` in ${args.path}` : ''}`
            : JSON.stringify(args),
        Icon: Search,
      };
    case 'run_tests':
      return {
        verb: 'Test',
        target:
          typeof args.command === 'string' ? args.command : 'Run test suite',
        Icon: Wrench,
      };
    default:
      return {
        verb: tc.name,
        target: JSON.stringify(args),
        Icon: Wrench,
      };
  }
}

function formatModeLabel(pref: RoutingPreference): string {
  if (pref === 'freehand') return 'FreeHand';
  if (pref === 'structured') return 'Structured';
  return 'Auto';
}

function TurnTimelineItem({
  turn,
  isLatestTurn,
  isRunning,
  frontierModel,
  onInspectFiles,
  onInspectDiff,
  onRespondApproval,
  onRollbackCheckpoint,
}: {
  turn: HarnessTurn;
  isLatestTurn: boolean;
  isRunning: boolean;
  frontierModel: ModelEndpointConfig;
  onInspectFiles: () => void;
  onInspectDiff: () => void;
  onRespondApproval: (approvalId: string, approved: boolean) => Promise<void>;
  onRollbackCheckpoint: (checkpointId: string) => Promise<void>;
}) {
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const [showInlineDiff, setShowInlineDiff] = useState(false);

  const toggleTool = (key: string) => {
    setExpandedTools((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const turnIsRunning = isLatestTurn && isRunning;
  const activeStepUsage =
    turn.completion?.totalUsage ??
    turn.steps[turn.steps.length - 1]?.cumulativeUsage;

  return (
    <div className="space-y-4">
      {/* User Prompt Message */}
      <div className="flex justify-end">
        <div className="max-w-2xl w-full sm:w-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3 space-y-1.5">
          <div className="flex items-center justify-between gap-4 text-[11px] text-zinc-500 dark:text-zinc-400">
            <span className="font-medium text-zinc-700 dark:text-zinc-300">
              You
            </span>
            <span className="font-mono">
              Route: {formatModeLabel(turn.preference)}
              {turn.routeDecision
                ? ` → ${turn.routeDecision.selectedMode === 'freehand' ? 'FreeHand' : 'Structured'}`
                : ''}
            </span>
          </div>
          <p className="text-sm text-zinc-900 dark:text-zinc-100 leading-relaxed whitespace-pre-wrap">
            {turn.prompt}
          </p>
        </div>
      </div>

      {/* Assistant Execution Thread */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-xs bg-[#d97757] shrink-0" />
            <span className="font-medium text-zinc-900 dark:text-zinc-100">
              Harness Studio
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-zinc-700 dark:text-zinc-300">
              {turn.activeMode === 'freehand'
                ? 'FreeHand Mode'
                : turn.activeMode === 'structured'
                  ? 'Structured Mode'
                  : turnIsRunning
                    ? 'Routing task...'
                    : 'Session turn'}
            </span>
          </div>
          {activeStepUsage && (
            <div className="font-mono tabular-nums text-[11px] text-zinc-500 dark:text-zinc-400">
              {activeStepUsage.inputTokens.toLocaleString()} in /{' '}
              {activeStepUsage.outputTokens.toLocaleString()} out ·{' '}
              {formatCost(activeStepUsage.estimatedCostUsd)}
            </div>
          )}
        </div>

        {/* Waiting state */}
        {turnIsRunning && turn.steps.length === 0 && !turn.runError && (
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3 text-xs text-zinc-600 dark:text-zinc-400 font-mono">
            Preparing sandbox context and streaming first step...
          </div>
        )}

        {/* Steps & Tool Calls */}
        {turn.steps.map((step: StepTelemetry, idx: number) => {
          const compactionForStep = turn.compactions.find(
            (c) => c.stepIndex === idx
          );
          return (
            <div
              key={`${turn.id}-${step.mode}-${step.step}-${idx}`}
              className="space-y-2.5"
            >
              {compactionForStep && (
                <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100/70 dark:bg-zinc-900/80 px-3.5 py-2 text-xs text-zinc-700 dark:text-zinc-300 flex items-center justify-between">
                  <span>Rolling context compaction applied</span>
                  <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                    {compactionForStep.beforeTokens} →{' '}
                    {compactionForStep.afterTokens} tokens
                  </span>
                </div>
              )}

              {step.thoughtSummary && (
                <div className="text-sm text-zinc-800 dark:text-zinc-200 leading-relaxed whitespace-pre-wrap pl-4">
                  {step.thoughtSummary}
                </div>
              )}

              {step.toolCalls.length > 0 && (
                <div className="space-y-1.5 pl-4">
                  {step.toolCalls.map((tc, tcIdx) => {
                    const key = `${turn.id}-${idx}-${tcIdx}`;
                    const isOpen = Boolean(expandedTools[key]);
                    const { verb, target, Icon } = getToolDisplay(tc);
                    return (
                      <div
                        key={key}
                        className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => toggleTool(key)}
                          className="w-full px-3 py-2 flex items-center justify-between gap-3 text-left text-xs hover:bg-zinc-50 dark:hover:bg-zinc-800/60 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {isOpen ? (
                              <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                            )}
                            <Icon className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                            <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 shrink-0">
                              {verb}
                            </span>
                            <span className="font-mono text-zinc-600 dark:text-zinc-400 truncate">
                              {target}
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums text-[11px]">
                            <span
                              className={
                                tc.blockedBySafety
                                  ? 'text-amber-700 dark:text-amber-400 inline-flex items-center gap-1'
                                  : tc.ok
                                    ? 'text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1'
                                    : 'text-red-700 dark:text-red-400 inline-flex items-center gap-1'
                              }
                            >
                              {tc.blockedBySafety ? (
                                <>
                                  <ShieldAlert className="w-3 h-3" />
                                  Blocked
                                </>
                              ) : tc.ok ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  OK
                                </>
                              ) : (
                                <>
                                  <XCircle className="w-3 h-3" />
                                  Failed
                                </>
                              )}
                            </span>
                            <span className="text-zinc-400 dark:text-zinc-500">
                              {formatDuration(tc.durationMs)}
                            </span>
                          </div>
                        </button>
                        {isOpen && (
                          <div className="px-3.5 py-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950">
                            <pre className="text-xs font-mono text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap break-words max-h-60 overflow-auto">
                              {tc.outputPreview || '(No output)'}
                            </pre>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="pl-4 flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                <span>
                  Step {String(step.step).padStart(2, '0')} ({step.model})
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatDuration(step.stepDurationMs)}</span>
                {step.historyFileUpdated && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-700 dark:text-emerald-400">
                      history.md updated
                    </span>
                  </>
                )}
              </div>
            </div>
          );
        })}

        {/* Interactive Permission Approval Prompt */}
        {turn.pendingApproval && (
          <div className="ml-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/35 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-300">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>
                  Permission Approval Required ({turn.pendingApproval.toolName} ·{' '}
                  {turn.pendingApproval.riskLevel})
                </span>
              </div>
              <span className="font-mono text-[11px] text-amber-800 dark:text-amber-400">
                {turn.permissionMode || 'ask'}
              </span>
            </div>
            <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100 break-words">
              {turn.pendingApproval.summary}
            </div>
            <p className="text-xs text-amber-900 dark:text-amber-200/90">
              {turn.pendingApproval.reason}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void onRespondApproval(turn.pendingApproval!.approvalId, true)
                }
                className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer"
              >
                Approve
              </button>
              <button
                type="button"
                onClick={() =>
                  void onRespondApproval(turn.pendingApproval!.approvalId, false)
                }
                className="px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg transition-colors cursor-pointer"
              >
                Deny
              </button>
            </div>
          </div>
        )}

        {/* Auto-Escalation Handoff */}
        {turn.escalation?.triggered && (
          <div className="ml-4 rounded-xl border border-amber-300 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-300">
                <ArrowUpRight className="w-4 h-4 shrink-0" />
                <span>
                  Auto-Escalation: Structured Mode → FreeHand Mode (
                  {frontierModel.model})
                </span>
              </div>
              <span className="font-mono tabular-nums text-amber-800 dark:text-amber-400">
                {turn.escalation.retryCount} / {turn.escalation.maxRetries} errors
              </span>
            </div>
            <p className="text-xs text-amber-900 dark:text-amber-200/90 leading-relaxed">
              {turn.escalation.reason}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <pre className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-zinc-950 p-2.5 text-[11px] font-mono text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap break-words max-h-32 overflow-auto">
                {turn.escalation.errorLog.join('\n\n')}
              </pre>
              <pre className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-zinc-950 p-2.5 text-[11px] font-mono text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap break-words max-h-32 overflow-auto">
                {turn.escalation.workspaceDiff}
              </pre>
            </div>
          </div>
        )}

        {/* Run Error */}
        {turn.runError && (
          <div
            role="alert"
            className="ml-4 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/30 p-4 flex items-start gap-3"
          >
            <AlertTriangle className="w-4 h-4 text-red-700 dark:text-red-400 mt-0.5 shrink-0" />
            <div className="text-xs space-y-1">
              <div className="font-semibold text-red-900 dark:text-red-300">
                Execution Error
              </div>
              <div className="font-mono text-red-800 dark:text-red-300/90 whitespace-pre-wrap">
                {turn.runError}
              </div>
            </div>
          </div>
        )}

        {/* Completion Summary & Workspace Diff */}
        {turn.completion && (
          <div className="ml-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span
                  className={`font-semibold ${
                    turn.completion.success
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {turn.completion.success ? 'Completed' : 'Stopped with Blocker'}
                </span>
                <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
                  ·
                </span>
                <span className="font-mono text-zinc-600 dark:text-zinc-400">
                  {turn.completion.finalMode === 'freehand'
                    ? 'FreeHand'
                    : 'Structured'}
                  {turn.completion.escalated ? ' (Escalated)' : ''}
                </span>
                <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
                  ·
                </span>
                <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  {formatDuration(turn.completion.totalDurationMs)}
                </span>
              </div>

              <div className="flex items-center gap-3">
                {turn.completion.checkpointId &&
                  turn.completion.workspaceDiff !== '(No file modifications)' && (
                    <button
                      type="button"
                      onClick={() =>
                        void onRollbackCheckpoint(turn.completion!.checkpointId!)
                      }
                      className="text-xs font-medium text-amber-800 dark:text-amber-300 hover:underline underline-offset-2 cursor-pointer"
                    >
                      Rollback Checkpoint
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => setShowInlineDiff((v) => !v)}
                  className="text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white underline underline-offset-2 cursor-pointer"
                >
                  {showInlineDiff ? 'Hide Diff' : 'Toggle Diff'}
                </button>
                <button
                  type="button"
                  onClick={onInspectDiff}
                  className="text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white underline underline-offset-2 cursor-pointer"
                >
                  Telemetry
                </button>
                <button
                  type="button"
                  onClick={onInspectFiles}
                  className="text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white underline underline-offset-2 cursor-pointer"
                >
                  Files &amp; history.md
                </button>
              </div>
            </div>

            <p className="text-sm text-zinc-800 dark:text-zinc-200 leading-relaxed whitespace-pre-wrap">
              {turn.completion.summary}
            </p>

            {showInlineDiff && (
              <pre className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3 text-xs font-mono text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap break-words max-h-72 overflow-auto">
                {turn.completion.workspaceDiff}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function SessionStream({
  turns,
  isRunning,
  sandboxDir,
  repoContextSources,
  frontierModel,
  structuredModel,
  needsAuthBanner,
  activeProviderLabel,
  onOpenByokModal,
  onSelectScenario,
  onInspectFiles,
  onInspectDiff,
  onRespondApproval,
  onRollbackCheckpoint,
}: SessionStreamProps) {
  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
      <div className="max-w-3xl mx-auto space-y-6">
        {needsAuthBanner && (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-zinc-700 dark:text-zinc-300">
              <KeyRound className="w-4 h-4 text-[#d97757] mt-0.5 shrink-0" />
              <div>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Credentials needed for {activeProviderLabel}:
                </span>{' '}
                Add a browser BYOK key (or custom local <code className="font-mono">BASE_URL</code> with placeholder <code className="font-mono">local</code>), configure <code className="font-mono">.env</code>, or pick a local CLI subscription.
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenByokModal}
              className="px-3 py-1.5 text-xs font-medium text-white bg-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 hover:bg-zinc-800 dark:hover:bg-zinc-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Configure Auth
            </button>
          </div>
        )}

        {turns.length === 0 ? (
          <div className="py-8 sm:py-14 space-y-8">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-zinc-500 dark:text-zinc-400">
                <FolderGit2 className="w-3.5 h-3.5 text-[#d97757]" />
                <span className="truncate">{sandboxDir}</span>
                {repoContextSources.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-700 dark:text-emerald-400">
                      Context: {repoContextSources.map((s) => s.filename).join(', ')}
                    </span>
                  </>
                )}
              </div>
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                What would you like to build or debug?
              </h1>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-2xl">
                Hybrid Claude Code + FreeHand execution workspace. Scoped edits
                and unit tests run in{' '}
                <span className="font-medium text-zinc-800 dark:text-zinc-200">
                  Structured Mode
                </span>{' '}
                (<span className="font-mono text-xs">{structuredModel.model}</span>
                ); complex refactors and repeated failures auto-escalate to{' '}
                <span className="font-medium text-zinc-800 dark:text-zinc-200">
                  FreeHand Mode
                </span>{' '}
                (<span className="font-mono text-xs">{frontierModel.model}</span>
                ).
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {STARTER_SCENARIOS.map((scenario) => (
                <button
                  key={scenario.title}
                  type="button"
                  onClick={() => onSelectScenario(scenario)}
                  className="text-left rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-50/70 dark:hover:bg-zinc-800/50 p-4 space-y-1.5 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {scenario.title}
                    </span>
                    <span className="text-[11px] font-mono text-[#d97757]">
                      {scenario.targetHint}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {scenario.subtitle}
                  </p>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-8">
            {turns.map((turn, idx) => (
              <TurnTimelineItem
                key={turn.id}
                turn={turn}
                isLatestTurn={idx === turns.length - 1}
                isRunning={isRunning}
                frontierModel={frontierModel}
                onInspectFiles={onInspectFiles}
                onInspectDiff={onInspectDiff}
                onRespondApproval={onRespondApproval}
                onRollbackCheckpoint={onRollbackCheckpoint}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
