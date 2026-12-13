#!/usr/bin/env node
import 'dotenv/config';
import readline from 'node:readline/promises';
import { loadHarnessConfig } from './config.js';
import { runHybridTask } from './router.js';
import { SandboxWorkspace } from './sandbox.js';
import type { PermissionMode, RoutingPreference } from './types.js';

function printHelp(): void {
  console.log(`
Harness Studio CLI — Hybrid Agentic Coding Harness & Task Router

Usage:
  npm run harness -- "<task prompt>" [options]
  npm run harness -- reset-sandbox
  npm run harness -- checkpoints
  npm run harness -- rollback <checkpoint-id>

Options:
  --mode <auto|freehand|structured>       Routing mode (default: auto)
  --permission <ask|auto-safe|strict>     Permission & safety tier (default: auto-safe)
  --yes                                   Auto-approve confirmation prompts in CLI
  --max-retries <n>                       Same-error retry threshold before escalation (default: MAX_RETRIES or 2)
  --sandbox <dir>                         Override SANDBOX_DIR
  --help                                  Show this help message

Environment Variables:
  SANDBOX_DIR                             Isolated workspace directory (default: ./sandbox)
  MAX_RETRIES                             Retry threshold before escalation (default: 2)
  GEMINI_API_KEY                          API key for Gemini provider
  OPENAI_API_KEY                          API key for OpenAI-compatible provider
  ANTHROPIC_API_KEY                       API key for Anthropic provider
  FRONTIER_PROVIDER / FRONTIER_MODEL / FRONTIER_BASE_URL
  STRUCTURED_PROVIDER / STRUCTURED_MODEL / STRUCTURED_BASE_URL
`);
}

async function promptCliApproval(request: {
  toolName: string;
  summary: string;
  reason: string;
  riskLevel: string;
}): Promise<boolean> {
  if (!process.stdin.isTTY) {
    console.log(
      `[Permission] Denied "${request.summary}" (non-interactive stdin; pass --yes to auto-approve).`
    );
    return false;
  }
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const answer = await rl.question(
      `\n[Permission Required · ${request.riskLevel}] ${request.summary}\nReason: ${request.reason}\nApprove execution? [y/N]: `
    );
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    printHelp();
    process.exit(0);
  }

  if (args[0] === 'reset-sandbox') {
    const cfg = loadHarnessConfig();
    const sandbox = new SandboxWorkspace(cfg.sandboxDir);
    sandbox.resetToStarter();
    console.log(`Sandbox reset at ${sandbox.rootDir}`);
    process.exit(0);
  }

  if (args[0] === 'checkpoints') {
    const cfg = loadHarnessConfig();
    const sandbox = new SandboxWorkspace(cfg.sandboxDir);
    const list = sandbox.checkpoints.listCheckpoints();
    if (list.length === 0) {
      console.log('No checkpoints recorded yet.');
    } else {
      for (const cp of list) {
        console.log(`${cp.id}  ${cp.createdAt}  [${cp.kind}/${cp.mode}]  ${cp.fileCount} files  ${cp.label}`);
      }
    }
    process.exit(0);
  }

  if (args[0] === 'rollback') {
    const cpId = args[1];
    if (!cpId) {
      console.error('Usage: npm run harness -- rollback <checkpoint-id>');
      process.exit(1);
    }
    const cfg = loadHarnessConfig();
    const sandbox = new SandboxWorkspace(cfg.sandboxDir);
    const result = sandbox.checkpoints.rollbackToCheckpoint(cpId);
    console.log(`Rolled back to checkpoint ${result.summary.id} (${result.restoredFiles} files restored).`);
    process.exit(0);
  }

  let preference: RoutingPreference = 'auto';
  let permissionMode: PermissionMode = 'auto-safe';
  let autoYes = false;
  let maxRetries: number | undefined;
  const positional: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--mode' && args[i + 1]) {
      const val = args[++i];
      if (val === 'auto' || val === 'freehand' || val === 'structured') {
        preference = val;
      } else {
        console.error(`Invalid --mode "${val}". Expected auto | freehand | structured.`);
        process.exit(1);
      }
    } else if (arg === '--permission' && args[i + 1]) {
      const val = args[++i];
      if (val === 'ask' || val === 'auto-safe' || val === 'strict') {
        permissionMode = val;
      } else {
        console.error(`Invalid --permission "${val}". Expected ask | auto-safe | strict.`);
        process.exit(1);
      }
    } else if (arg === '--yes' || arg === '-y') {
      autoYes = true;
    } else if (arg === '--max-retries' && args[i + 1]) {
      maxRetries = Number.parseInt(args[++i], 10);
    } else if (arg === '--sandbox' && args[i + 1]) {
      process.env.SANDBOX_DIR = args[++i];
    } else {
      positional.push(arg);
    }
  }

  const task = positional.join(' ').trim();
  if (!task) {
    console.error('Error: Please provide a task prompt.');
    printHelp();
    process.exit(1);
  }

  const cfg = loadHarnessConfig();
  console.log(`\n[Harness Studio] Sandbox: ${cfg.sandboxDir}`);
  console.log(`[Harness Studio] Permission mode: ${permissionMode}`);
  console.log(`[Harness Studio] Warning: Directory confinement is active; use Docker/gVisor/Firecracker for untrusted workloads.\n`);

  const result = await runHybridTask({
    task,
    preference,
    permissionMode,
    maxRetries,
    requestApproval: autoYes ? async () => true : promptCliApproval,
    onEvent: (event) => {
      switch (event.type) {
        case 'routing':
          console.log(
            `[Router] Selected=${event.decision.selectedMode.toUpperCase()} (confidence=${event.decision.confidence}) :: ${event.decision.reason}`
          );
          break;
        case 'repo_context':
          console.log(
            `[Repo Context] Loaded: ${event.sources.map((s) => s.filename).join(', ')}`
          );
          break;
        case 'checkpoint':
          console.log(
            `[Checkpoint] Created ${event.checkpoint.id} (${event.checkpoint.fileCount} files)`
          );
          break;
        case 'hook_blocked':
          console.log(
            `[Pre-Command Hook Blocked] ${event.toolName}: ${event.reason}`
          );
          break;
        case 'mode_start':
          console.log(
            `\n[Mode Start] ${event.mode.toUpperCase()} (${event.permissionMode}) using ${event.provider}:${event.model}`
          );
          break;
        case 'compaction':
          console.log(
            `[Compaction] Compacted context ${event.beforeTokens} -> ${event.afterTokens} tokens`
          );
          break;
        case 'step': {
          const t = event.telemetry;
          console.log(
            `  [Step ${t.step} | ${t.mode}] ${t.stepDurationMs}ms | in=${t.usage.inputTokens} out=${t.usage.outputTokens} cost=$${t.usage.estimatedCostUsd.toFixed(5)} | total=$${t.cumulativeUsage.estimatedCostUsd.toFixed(5)}`
          );
          for (const tc of t.toolCalls) {
            console.log(
              `    -> ${tc.name} [${tc.ok ? 'OK' : tc.blockedBySafety ? 'BLOCKED' : 'ERR'}] (${tc.durationMs}ms)`
            );
          }
          break;
        }
        case 'escalation':
          console.log(
            `\n[ESCALATION] ${event.payload.reason} Signature: ${event.payload.repeatedErrorSignature}`
          );
          break;
        case 'history_updated':
          console.log(`[Memory] history.md updated (${event.content.length} chars)`);
          break;
        case 'complete':
          console.log(
            `\n[Complete] success=${event.success} finalMode=${event.finalMode} escalated=${event.escalated} totalTime=${event.totalDurationMs}ms totalCost=$${event.totalUsage.estimatedCostUsd.toFixed(5)}`
          );
          console.log(`\nSummary:\n${event.summary}\n`);
          if (event.workspaceDiff && event.workspaceDiff !== '(No file modifications)') {
            console.log(`Workspace Diff:\n${event.workspaceDiff}\n`);
          }
          break;
        case 'error':
          console.error(`\n[Error] ${event.message}`);
          break;
      }
    },
  });

  process.exit(result.success ? 0 : 1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
