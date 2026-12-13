import { smartCompactContext } from '../compaction.js';
import { authorizeToolExecution, runPostCommandHook } from '../permissions.js';
import { buildFreeHandSystemPrompt } from '../prompts.js';
import { estimateMessagesTokens } from '../providers/index.js';
import type { SandboxWorkspace } from '../sandbox.js';
import type {
  ApprovalDecisionHandler,
  ChatMessage,
  EscalationPayload,
  HarnessConfig,
  HarnessEvent,
  ModelProvider,
  PermissionMode,
  StepTelemetry,
  TokenUsage,
  ToolDefinition,
} from '../types.js';

const FREEHAND_TOOLS: ToolDefinition[] = [
  {
    name: 'bash',
    description:
      'Execute a bash command inside SANDBOX_DIR. Always specify a per-command timeout in seconds.',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: 'Shell command to execute inside the sandbox workspace.',
        },
        timeout_seconds: {
          type: 'integer',
          description: 'Per-command timeout in seconds (1 to 120).',
          minimum: 1,
          maximum: 120,
        },
      },
      required: ['command', 'timeout_seconds'],
    },
  },
];

export interface FreeHandRunResult {
  success: boolean;
  summary: string;
  usage: TokenUsage;
  durationMs: number;
  steps: StepTelemetry[];
}

export async function runFreeHandMode(params: {
  task: string;
  provider: ModelProvider;
  sandbox: SandboxWorkspace;
  config: HarnessConfig;
  permissionMode?: PermissionMode;
  baselineSnapshot?: Map<string, string>;
  escalation?: EscalationPayload;
  requestApproval?: ApprovalDecisionHandler;
  onEvent?: (event: HarnessEvent) => void;
  signal?: AbortSignal;
}): Promise<FreeHandRunResult> {
  const {
    task,
    provider,
    sandbox,
    config,
    permissionMode = 'auto-safe',
    baselineSnapshot,
    escalation,
    requestApproval,
    onEvent,
    signal,
  } = params;
  const runStart = Date.now();
  const steps: StepTelemetry[] = [];
  const cumulative: TokenUsage = {
    inputTokens: 0,
    outputTokens: 0,
    estimatedCostUsd: 0,
  };

  const repoContext = sandbox.loadRepoContext();
  if (!escalation && repoContext.sources.length > 0) {
    onEvent?.({ type: 'repo_context', sources: repoContext.sources });
  }

  onEvent?.({
    type: 'mode_start',
    mode: 'freehand',
    model: provider.config.model,
    provider: provider.config.provider,
    permissionMode,
  });

  const initialPrompt = escalation
    ? [
        `Task: ${task}`,
        '',
        `[ESCALATION HANDOFF FROM STRUCTURED MODE]`,
        `Reason: ${escalation.reason}`,
        `Repeated error (${escalation.retryCount}/${escalation.maxRetries}): ${escalation.repeatedErrorSignature}`,
        '',
        `Summary of prior attempt:`,
        escalation.summary,
        '',
        `Error log:`,
        escalation.errorLog.join('\n'),
        '',
        `Current workspace diff:`,
        escalation.workspaceDiff,
        '',
        `Finish resolving this task cleanly and verify with tests. Update history.md if helpful.`,
      ].join('\n')
    : task;

  let messages: ChatMessage[] = [{ role: 'user', content: initialPrompt }];
  let lastHistory = sandbox.readHistory();
  let finalSummary = '';
  const recentErrors: string[] = escalation ? [...escalation.errorLog] : [];

  for (let step = 1; step <= config.freehandMaxSteps; step++) {
    if (signal?.aborted) {
      throw new Error('Task aborted by user.');
    }

    let contextCompacted = false;
    if (
      estimateMessagesTokens(messages) > config.compactionThresholdTokens &&
      messages.length > 6
    ) {
      const activeDiff = baselineSnapshot
        ? sandbox.computeDiffSince(baselineSnapshot)
        : undefined;
      const comp = smartCompactContext({
        messages,
        repoRulesSummary: repoContext.combinedMarkdown,
        activeDiff,
        recentErrors,
      });
      messages = comp.compacted;
      contextCompacted = true;
      onEvent?.({
        type: 'compaction',
        beforeTokens: comp.beforeTokens,
        afterTokens: comp.afterTokens,
        summary: comp.summary,
        preservedRules: comp.preservedRules,
        preservedDiff: comp.preservedDiff,
      });
    }

    const stepStart = Date.now();
    const currentHistory = sandbox.readHistory();
    const systemPrompt = buildFreeHandSystemPrompt(
      sandbox.rootDir,
      currentHistory,
      repoContext.combinedMarkdown
    );

    const turn = await provider.generateTurn({
      systemPrompt,
      messages,
      tools: FREEHAND_TOOLS,
    });

    cumulative.inputTokens += turn.usage.inputTokens;
    cumulative.outputTokens += turn.usage.outputTokens;
    cumulative.estimatedCostUsd += turn.usage.estimatedCostUsd;

    if (turn.toolCalls.length === 0) {
      finalSummary = turn.text.trim() || 'Task completed.';
      const stepDurationMs = Date.now() - stepStart;
      const telemetry: StepTelemetry = {
        step,
        mode: 'freehand',
        model: provider.config.model,
        provider: provider.config.provider,
        thoughtSummary: finalSummary,
        toolCalls: [],
        usage: turn.usage,
        cumulativeUsage: { ...cumulative },
        stepDurationMs,
        elapsedTotalMs: Date.now() - runStart,
        contextCompacted,
        timestamp: new Date().toISOString(),
      };
      steps.push(telemetry);
      onEvent?.({ type: 'step', telemetry });

      return {
        success: true,
        summary: finalSummary,
        usage: cumulative,
        durationMs: Date.now() - runStart,
        steps,
      };
    }

    messages.push({
      role: 'assistant',
      content: turn.text,
      toolCalls: turn.toolCalls,
    });

    const toolTelemetry: StepTelemetry['toolCalls'] = [];
    let historyUpdated = false;

    for (const tc of turn.toolCalls) {
      const tStart = Date.now();
      let ok = true;
      let output = '';
      let blockedBySafety = false;

      if (tc.name !== 'bash') {
        ok = false;
        output = `Unknown tool "${tc.name}". FreeHand Mode only exposes "bash".`;
      } else {
        const command = typeof tc.args.command === 'string' ? tc.args.command : '';
        const timeoutSec =
          typeof tc.args.timeout_seconds === 'number'
            ? tc.args.timeout_seconds
            : config.defaultCommandTimeoutSec;

        if (!command.trim()) {
          ok = false;
          output = 'Error: command cannot be empty.';
        } else {
          const auth = await authorizeToolExecution({
            permissionMode,
            toolName: 'bash',
            summary: `bash: ${command}`,
            command,
            requestApproval,
            onEvent,
          });

          if (!auth.approved) {
            ok = false;
            blockedBySafety = auth.blockedBySafety;
            output = `PERMISSION_BLOCK (${permissionMode}): ${auth.reason}`;
          } else {
            const res = await sandbox.runBash(command, timeoutSec, {
              guarded: true,
            });
            ok = res.exitCode === 0 && !res.timedOut;
            blockedBySafety = Boolean(res.blockedReason);
            output = runPostCommandHook(
              [
                `exit_code: ${res.exitCode}${res.timedOut ? ' (TIMED OUT)' : ''}`,
                res.stdout ? `stdout:\n${res.stdout}` : '',
                res.stderr ? `stderr:\n${res.stderr}` : '',
              ]
                .filter(Boolean)
                .join('\n')
            );
          }
        }
      }

      if (!ok) {
        recentErrors.push(`[Step ${step}] ${output.slice(0, 240)}`);
      }

      const nextHistory = sandbox.readHistory();
      if (nextHistory !== lastHistory) {
        lastHistory = nextHistory;
        historyUpdated = true;
        onEvent?.({ type: 'history_updated', content: nextHistory });
      }

      messages.push({
        role: 'tool',
        toolCallId: tc.id,
        toolName: tc.name,
        content: output.slice(0, 10_000),
      });

      toolTelemetry.push({
        name: tc.name,
        args: tc.args,
        ok,
        blockedBySafety,
        outputPreview: output.slice(0, 600),
        durationMs: Date.now() - tStart,
      });
    }

    const stepDurationMs = Date.now() - stepStart;
    const telemetry: StepTelemetry = {
      step,
      mode: 'freehand',
      model: provider.config.model,
      provider: provider.config.provider,
      thoughtSummary:
        turn.text.trim() ||
        `Executed ${toolTelemetry.map((t) => `${t.name}(${String(t.args.command || '').slice(0, 48)})`).join(', ')}`,
      toolCalls: toolTelemetry,
      usage: turn.usage,
      cumulativeUsage: { ...cumulative },
      stepDurationMs,
      elapsedTotalMs: Date.now() - runStart,
      contextCompacted,
      historyFileUpdated: historyUpdated,
      timestamp: new Date().toISOString(),
    };
    steps.push(telemetry);
    onEvent?.({ type: 'step', telemetry });
  }

  return {
    success: false,
    summary:
      finalSummary ||
      `FreeHand Mode reached the maximum step limit (${config.freehandMaxSteps}) without a final response.`,
    usage: cumulative,
    durationMs: Date.now() - runStart,
    steps,
  };
}
