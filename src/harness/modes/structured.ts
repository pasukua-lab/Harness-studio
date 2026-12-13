import { smartCompactContext } from '../compaction.js';
import { authorizeToolExecution, runPostCommandHook } from '../permissions.js';
import { buildStructuredSystemPrompt } from '../prompts.js';
import { estimateMessagesTokens } from '../providers/index.js';
import { normalizeErrorSignature, type SandboxWorkspace } from '../sandbox.js';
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

const STRUCTURED_TOOLS: ToolDefinition[] = [
  {
    name: 'read_file',
    description: 'Read a file inside SANDBOX_DIR with optional 1-indexed line range.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path inside sandbox.' },
        start_line: { type: 'integer', description: 'Optional 1-based start line.' },
        end_line: { type: 'integer', description: 'Optional 1-based end line.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'apply_diff',
    description:
      'Replace an exact, unique text block in an existing file inside SANDBOX_DIR.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path inside sandbox.' },
        search: {
          type: 'string',
          description: 'Exact existing lines to replace (must match uniquely).',
        },
        replace: { type: 'string', description: 'Replacement lines.' },
      },
      required: ['path', 'search', 'replace'],
    },
  },
  {
    name: 'grep_search',
    description: 'Search files inside SANDBOX_DIR using a regex or substring pattern.',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Regex or literal pattern to match.' },
        glob: {
          type: 'string',
          description: 'Optional filename substring filter (e.g. ".mjs" or "tests/").',
        },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'run_tests',
    description: 'Run the workspace test suite inside SANDBOX_DIR.',
    parameters: {
      type: 'object',
      properties: {
        test_command: {
          type: 'string',
          description: 'Optional test command (defaults to "npm test").',
        },
      },
      required: [],
    },
  },
  {
    name: 'bash',
    description:
      'Guarded bash tool for safe, non-destructive workspace commands. Destructive operations are blocked.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Non-destructive shell command.' },
        timeout_seconds: {
          type: 'integer',
          description: 'Command timeout in seconds (1 to 60).',
          minimum: 1,
          maximum: 60,
        },
      },
      required: ['command'],
    },
  },
];

export interface StructuredRunResult {
  success: boolean;
  summary: string;
  blockerReport?: string;
  escalation?: EscalationPayload;
  usage: TokenUsage;
  durationMs: number;
  steps: StepTelemetry[];
}

export async function runStructuredMode(params: {
  task: string;
  provider: ModelProvider;
  sandbox: SandboxWorkspace;
  config: HarnessConfig;
  baselineSnapshot: Map<string, string>;
  permissionMode?: PermissionMode;
  requestApproval?: ApprovalDecisionHandler;
  onEvent?: (event: HarnessEvent) => void;
  signal?: AbortSignal;
}): Promise<StructuredRunResult> {
  const {
    task,
    provider,
    sandbox,
    config,
    baselineSnapshot,
    permissionMode = 'auto-safe',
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
  if (repoContext.sources.length > 0) {
    onEvent?.({ type: 'repo_context', sources: repoContext.sources });
  }
  const systemPrompt = buildStructuredSystemPrompt(repoContext.combinedMarkdown);

  onEvent?.({
    type: 'mode_start',
    mode: 'structured',
    model: provider.config.model,
    provider: provider.config.provider,
    permissionMode,
  });

  let messages: ChatMessage[] = [{ role: 'user', content: task }];
  const errorCounts = new Map<string, number>();
  const errorLog: string[] = [];

  for (let step = 1; step <= config.structuredMaxSteps; step++) {
    if (signal?.aborted) {
      throw new Error('Task aborted by user.');
    }

    let contextCompacted = false;
    const estTokens = estimateMessagesTokens(messages);
    if (estTokens > config.compactionThresholdTokens && messages.length > 6) {
      const comp = smartCompactContext({
        messages,
        repoRulesSummary: repoContext.combinedMarkdown,
        activeDiff: sandbox.computeDiffSince(baselineSnapshot),
        recentErrors: errorLog,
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
    const turn = await provider.generateTurn({
      systemPrompt,
      messages,
      tools: STRUCTURED_TOOLS,
    });

    cumulative.inputTokens += turn.usage.inputTokens;
    cumulative.outputTokens += turn.usage.outputTokens;
    cumulative.estimatedCostUsd += turn.usage.estimatedCostUsd;

    if (turn.toolCalls.length === 0) {
      const finalText = turn.text.trim() || 'Structured task complete.';
      const telemetry: StepTelemetry = {
        step,
        mode: 'structured',
        model: provider.config.model,
        provider: provider.config.provider,
        thoughtSummary: finalText,
        toolCalls: [],
        usage: turn.usage,
        cumulativeUsage: { ...cumulative },
        stepDurationMs: Date.now() - stepStart,
        elapsedTotalMs: Date.now() - runStart,
        contextCompacted,
        timestamp: new Date().toISOString(),
      };
      steps.push(telemetry);
      onEvent?.({ type: 'step', telemetry });

      const stuckMatch = /\b(blocker|cannot proceed|stuck|unable to resolve)\b/i.test(
        finalText
      );
      return {
        success: !stuckMatch,
        summary: finalText,
        blockerReport: stuckMatch ? finalText : undefined,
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
    let escalationTriggered: EscalationPayload | undefined;

    for (const tc of turn.toolCalls) {
      const tStart = Date.now();
      let ok = true;
      let output = '';
      let blockedBySafety = false;
      let errorSignature: string | undefined;

      try {
        switch (tc.name) {
          case 'read_file': {
            const rel = String(tc.args.path || '');
            const startLine =
              typeof tc.args.start_line === 'number'
                ? tc.args.start_line
                : undefined;
            const endLine =
              typeof tc.args.end_line === 'number' ? tc.args.end_line : undefined;
            output = sandbox.readFile(rel, startLine, endLine);
            break;
          }
          case 'apply_diff': {
            const rel = String(tc.args.path || '');
            const search = String(tc.args.search || '');
            const replace = String(tc.args.replace ?? '');
            const auth = await authorizeToolExecution({
              permissionMode,
              toolName: 'apply_diff',
              summary: `apply_diff: ${rel}`,
              requestApproval,
              onEvent,
            });
            if (!auth.approved) {
              ok = false;
              blockedBySafety = auth.blockedBySafety;
              output = `PERMISSION_BLOCK (${permissionMode}): ${auth.reason}`;
            } else {
              output = sandbox.applyDiff(rel, search, replace);
            }
            break;
          }
          case 'grep_search': {
            const pattern = String(tc.args.pattern || '');
            const glob =
              typeof tc.args.glob === 'string' ? tc.args.glob : undefined;
            output = sandbox.grepSearch(pattern, glob);
            break;
          }
          case 'run_tests': {
            const testCmd =
              typeof tc.args.test_command === 'string' &&
              tc.args.test_command.trim()
                ? tc.args.test_command.trim()
                : 'npm test';
            const auth = await authorizeToolExecution({
              permissionMode,
              toolName: 'run_tests',
              summary: `run_tests: ${testCmd}`,
              command: testCmd,
              requestApproval,
              onEvent,
            });
            if (!auth.approved) {
              ok = false;
              blockedBySafety = auth.blockedBySafety;
              output = `PERMISSION_BLOCK (${permissionMode}): ${auth.reason}`;
            } else {
              const res = await sandbox.runBash(testCmd, 30, { guarded: true });
              ok = res.exitCode === 0 && !res.timedOut;
              blockedBySafety = Boolean(res.blockedReason);
              output = runPostCommandHook(
                [
                  `exit_code: ${res.exitCode}${res.timedOut ? ' (TIMED OUT)' : ''}`,
                  res.stdout,
                  res.stderr,
                ]
                  .filter(Boolean)
                  .join('\n')
              );
            }
            break;
          }
          case 'bash': {
            const command = String(tc.args.command || '');
            const timeoutSec =
              typeof tc.args.timeout_seconds === 'number'
                ? tc.args.timeout_seconds
                : config.defaultCommandTimeoutSec;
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
                  res.stdout,
                  res.stderr,
                ]
                  .filter(Boolean)
                  .join('\n')
              );
            }
            break;
          }
          default: {
            ok = false;
            output = `Unknown tool "${tc.name}" in Structured Mode.`;
          }
        }
      } catch (err) {
        ok = false;
        output = runPostCommandHook(
          err instanceof Error ? err.message : String(err)
        );
      }

      if (!ok) {
        errorSignature = normalizeErrorSignature(output);
        const nextCount = (errorCounts.get(errorSignature) ?? 0) + 1;
        errorCounts.set(errorSignature, nextCount);
        errorLog.push(
          `[Step ${step} · ${tc.name}] ${errorSignature}\n${output.slice(0, 500)}`
        );

        if (nextCount >= config.maxRetries) {
          const workspaceDiff = sandbox.computeDiffSince(baselineSnapshot);
          escalationTriggered = {
            triggered: true,
            reason: `Structured Mode hit MAX_RETRIES (${config.maxRetries}) on the same error signature.`,
            repeatedErrorSignature: errorSignature,
            retryCount: nextCount,
            maxRetries: config.maxRetries,
            workspaceDiff,
            errorLog: [...errorLog],
            summary: `Structured Mode (${provider.config.model}) attempted ${step} step(s) and encountered "${errorSignature}" ${nextCount} times.`,
          };
        }
      }

      messages.push({
        role: 'tool',
        toolCallId: tc.id,
        toolName: tc.name,
        content: output.slice(0, 8_000),
      });

      toolTelemetry.push({
        name: tc.name,
        args: tc.args,
        ok,
        outputPreview: output.slice(0, 600),
        durationMs: Date.now() - tStart,
        blockedBySafety,
        errorSignature,
      });

      if (escalationTriggered) {
        break;
      }
    }

    const stepDurationMs = Date.now() - stepStart;
    const telemetry: StepTelemetry = {
      step,
      mode: 'structured',
      model: provider.config.model,
      provider: provider.config.provider,
      thoughtSummary:
        turn.text.trim() ||
        `Executed ${toolTelemetry.map((t) => t.name).join(', ')}`,
      toolCalls: toolTelemetry,
      usage: turn.usage,
      cumulativeUsage: { ...cumulative },
      stepDurationMs,
      elapsedTotalMs: Date.now() - runStart,
      contextCompacted,
      timestamp: new Date().toISOString(),
    };
    steps.push(telemetry);
    onEvent?.({ type: 'step', telemetry });

    if (escalationTriggered) {
      onEvent?.({ type: 'escalation', payload: escalationTriggered });
      return {
        success: false,
        summary: escalationTriggered.summary,
        blockerReport: escalationTriggered.reason,
        escalation: escalationTriggered,
        usage: cumulative,
        durationMs: Date.now() - runStart,
        steps,
      };
    }
  }

  const blockerReport = `Structured Mode reached max step limit (${config.structuredMaxSteps}) without completing verification.`;
  return {
    success: false,
    summary: blockerReport,
    blockerReport,
    usage: cumulative,
    durationMs: Date.now() - runStart,
    steps,
  };
}
