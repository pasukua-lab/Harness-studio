import { loadHarnessConfig, sanitizeModelConfig } from './config.js';
import { runFreeHandMode } from './modes/freehand.js';
import { runStructuredMode } from './modes/structured.js';
import { createModelProvider } from './providers/index.js';
import { SandboxWorkspace } from './sandbox.js';
import type {
  ExecutionMode,
  HarnessConfig,
  ModelEndpointConfig,
  RoutingDecision,
  RoutingPreference,
  RunTaskOptions,
  TokenUsage,
} from './types.js';

const FREEHAND_SIGNALS: Array<{ pattern: RegExp; label: string; weight: number }> = [
  { pattern: /\b(refactor|redesign|architect|reorganize|migrate|rewrite)\b/i, label: 'multi-file refactor / architecture', weight: 3 },
  { pattern: /\b(across|all files|multiple files|entire|codebase|cross-cutting)\b/i, label: 'cross-module scope', weight: 3 },
  { pattern: /\b(investigate|explore|diagnose|root cause|mystery|flaky|intermittent|debug)\b/i, label: 'open-ended debugging / exploration', weight: 2 },
  { pattern: /\b(ambiguous|unknown|figure out|why does|profile|benchmark)\b/i, label: 'ambiguous investigation', weight: 2 },
];

const STRUCTURED_SIGNALS: Array<{ pattern: RegExp; label: string; weight: number }> = [
  { pattern: /\b(unit test|add test|write test|test case|tests for)\b/i, label: 'unit test authoring', weight: 3 },
  { pattern: /\b(single file|scoped|typo|docstring|jsdoc|comment|rename|format)\b/i, label: 'scoped edit / routine maintenance', weight: 3 },
  { pattern: /\b(add a|add support for|implement .* in src\/|fix .* in )\b/i, label: 'targeted single-module change', weight: 2 },
  { pattern: /\b(coupon|tax|discount|round|validation|edge case)\b/i, label: 'bounded logic update', weight: 1 },
];

export function classifyTaskRoute(
  task: string,
  preference: RoutingPreference = 'auto'
): RoutingDecision {
  if (preference === 'freehand') {
    return {
      selectedMode: 'freehand',
      preference,
      confidence: 1,
      reason: 'Manually pinned to FreeHand Mode (Frontier).',
      matchedSignals: ['manual override: freehand'],
    };
  }

  if (preference === 'structured') {
    return {
      selectedMode: 'structured',
      preference,
      confidence: 1,
      reason: 'Manually pinned to Structured Mode (Mid/Small).',
      matchedSignals: ['manual override: structured'],
    };
  }

  let freehandScore = 0;
  let structuredScore = 0;
  const matchedSignals: string[] = [];

  for (const sig of FREEHAND_SIGNALS) {
    if (sig.pattern.test(task)) {
      freehandScore += sig.weight;
      matchedSignals.push(`frontier: ${sig.label}`);
    }
  }

  for (const sig of STRUCTURED_SIGNALS) {
    if (sig.pattern.test(task)) {
      structuredScore += sig.weight;
      matchedSignals.push(`structured: ${sig.label}`);
    }
  }

  // Long multi-sentence prompts with multiple requirements lean toward FreeHand
  if (task.length > 260) {
    freehandScore += 2;
    matchedSignals.push('frontier: high prompt complexity');
  }

  const selectedMode: ExecutionMode =
    freehandScore > structuredScore ? 'freehand' : 'structured';
  const total = Math.max(1, freehandScore + structuredScore);
  const confidence = Number(
    Math.min(0.98, Math.max(0.55, Math.abs(freehandScore - structuredScore) / total + 0.5)).toFixed(2)
  );

  const reason =
    selectedMode === 'freehand'
      ? 'Routed to FreeHand Mode (Frontier) due to multi-file, architectural, or open-ended debugging signals.'
      : 'Routed to Structured Mode (Mid/Small) for scoped edits, unit tests, or routine task signals (with automatic escalation if blocked).';

  return {
    selectedMode,
    preference,
    confidence,
    reason,
    matchedSignals:
      matchedSignals.length > 0 ? matchedSignals : ['default: scoped structured execution'],
  };
}

export async function runHybridTask(options: RunTaskOptions): Promise<{
  success: boolean;
  finalMode: ExecutionMode;
  escalated: boolean;
  summary: string;
  totalUsage: TokenUsage;
  totalDurationMs: number;
  workspaceDiff: string;
}> {
  const baseConfig = loadHarnessConfig();
  const config: HarnessConfig = {
    ...baseConfig,
    maxRetries:
      typeof options.maxRetries === 'number' && options.maxRetries >= 1 && options.maxRetries <= 10
        ? Math.round(options.maxRetries)
        : baseConfig.maxRetries,
    frontierModel: sanitizeModelConfig(options.frontierModel, baseConfig.frontierModel),
    structuredModel: sanitizeModelConfig(options.structuredModel, baseConfig.structuredModel),
  };

  const sandbox = new SandboxWorkspace(config.sandboxDir);
  const baselineSnapshot = sandbox.snapshotTextFiles();
  const totalStart = Date.now();
  const emit = options.onEvent;

  const decision = classifyTaskRoute(options.task, options.preference ?? 'auto');
  emit?.({ type: 'routing', decision });

  const totalUsage: TokenUsage = {
    inputTokens: 0,
    outputTokens: 0,
    estimatedCostUsd: 0,
  };

  const resolveByokKey = (provider: ModelEndpointConfig['provider']): string | undefined =>
    options.byokKeys?.[provider]?.trim() || options.byokApiKey?.trim();

  try {
    if (decision.selectedMode === 'freehand') {
      const frontierProvider = createModelProvider(config.frontierModel, {
        byokApiKey: resolveByokKey(config.frontierModel.provider),
        strictByok: options.strictByok,
      });
      const res = await runFreeHandMode({
        task: options.task,
        provider: frontierProvider,
        sandbox,
        config,
        onEvent: emit,
        signal: options.signal,
      });

      const workspaceDiff = sandbox.computeDiffSince(baselineSnapshot);
      emit?.({
        type: 'complete',
        success: res.success,
        finalMode: 'freehand',
        escalated: false,
        summary: res.summary,
        totalUsage: res.usage,
        totalDurationMs: Date.now() - totalStart,
        workspaceDiff,
      });

      return {
        success: res.success,
        finalMode: 'freehand',
        escalated: false,
        summary: res.summary,
        totalUsage: res.usage,
        totalDurationMs: Date.now() - totalStart,
        workspaceDiff,
      };
    }

    // Structured Mode first
    const structuredProvider = createModelProvider(config.structuredModel, {
      byokApiKey: resolveByokKey(config.structuredModel.provider),
      strictByok: options.strictByok,
    });
    const structuredRes = await runStructuredMode({
      task: options.task,
      provider: structuredProvider,
      sandbox,
      config,
      baselineSnapshot,
      onEvent: emit,
      signal: options.signal,
    });

    totalUsage.inputTokens += structuredRes.usage.inputTokens;
    totalUsage.outputTokens += structuredRes.usage.outputTokens;
    totalUsage.estimatedCostUsd += structuredRes.usage.estimatedCostUsd;

    // Automatic escalation if MAX_RETRIES on the same error triggered
    if (structuredRes.escalation?.triggered) {
      const frontierProvider = createModelProvider(config.frontierModel, {
        byokApiKey: resolveByokKey(config.frontierModel.provider),
        strictByok: options.strictByok,
      });
      const freehandRes = await runFreeHandMode({
        task: options.task,
        provider: frontierProvider,
        sandbox,
        config,
        escalation: structuredRes.escalation,
        onEvent: emit,
        signal: options.signal,
      });

      totalUsage.inputTokens += freehandRes.usage.inputTokens;
      totalUsage.outputTokens += freehandRes.usage.outputTokens;
      totalUsage.estimatedCostUsd += freehandRes.usage.estimatedCostUsd;

      const workspaceDiff = sandbox.computeDiffSince(baselineSnapshot);
      const totalDurationMs = Date.now() - totalStart;

      emit?.({
        type: 'complete',
        success: freehandRes.success,
        finalMode: 'freehand',
        escalated: true,
        summary: freehandRes.summary,
        totalUsage,
        totalDurationMs,
        workspaceDiff,
      });

      return {
        success: freehandRes.success,
        finalMode: 'freehand',
        escalated: true,
        summary: freehandRes.summary,
        totalUsage,
        totalDurationMs,
        workspaceDiff,
      };
    }

    const workspaceDiff = sandbox.computeDiffSince(baselineSnapshot);
    const totalDurationMs = Date.now() - totalStart;

    emit?.({
      type: 'complete',
      success: structuredRes.success,
      finalMode: 'structured',
      escalated: false,
      summary: structuredRes.summary,
      blockerReport: structuredRes.blockerReport,
      totalUsage,
      totalDurationMs,
      workspaceDiff,
    });

    return {
      success: structuredRes.success,
      finalMode: 'structured',
      escalated: false,
      summary: structuredRes.summary,
      totalUsage,
      totalDurationMs,
      workspaceDiff,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    emit?.({ type: 'error', message });
    throw err;
  }
}
