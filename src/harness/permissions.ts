import { redactSecrets } from './security.js';
import type {
  ApprovalDecisionHandler,
  CommandRiskLevel,
  HarnessEvent,
  PermissionMode,
} from './types.js';

export interface HookBlockRule {
  pattern: RegExp;
  reason: string;
}

/**
 * Hard pre-command safety guardrails applied across all permission tiers.
 */
export const PRE_COMMAND_BLOCK_RULES: HookBlockRule[] = [
  {
    pattern: /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|--recursive\s+--force)\s+(\/|~|\.\.\/|\.\.$)/i,
    reason: 'Recursive forced deletion outside the workspace is blocked by pre-command hook.',
  },
  {
    pattern: /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|--recursive\s+--force)\b/i,
    reason: 'Recursive forced deletion (rm -rf) is blocked by pre-command hook.',
  },
  {
    pattern: /\brm\s+-[a-zA-Z]*\s+\/($|\s)/,
    reason: 'Root directory deletion is blocked.',
  },
  {
    pattern: /\b(mkfs|fdisk|parted|dd\s+if=|wipefs)\b/i,
    reason: 'Disk and filesystem formatting commands are blocked.',
  },
  {
    pattern: /\bchmod\s+(-R\s+)?777\b/i,
    reason: 'Permissive chmod 777 is blocked by safety guardrails.',
  },
  {
    pattern: /\bgit\s+(push\s+.*(--force|-f)\b|push\s+--force-with-lease\b)/i,
    reason: 'Force-pushing git branches (git push --force) is blocked by pre-command hook.',
  },
  {
    pattern: /\bgit\s+(reset\s+--hard|clean\s+-[a-zA-Z]*f)\b/i,
    reason: 'Destructive git workspace resets (git reset --hard / git clean -f) are blocked.',
  },
  {
    pattern: /(curl|wget)\s+[^|]+\|\s*(sh|bash|zsh)\b/i,
    reason: 'Piping remote scripts directly to a shell is blocked.',
  },
  {
    pattern: /:\(\)\s*\{\s*:\|:\s*&\s*\};:/,
    reason: 'Fork bomb pattern detected and blocked.',
  },
  {
    pattern: />\s*\/dev\/(sd|nvme|hd)/i,
    reason: 'Direct block device write blocked.',
  },
  {
    pattern: /\bcd\s+\/($|\s|etc|usr|var|bin|sbin|root|home)\b/,
    reason: 'Navigating to system directories outside SANDBOX_DIR is blocked.',
  },
];

const NETWORK_COMMAND_PATTERN =
  /\b(curl|wget|npm\s+(install|i|ci|update|publish)|pnpm\s+(add|install)|yarn\s+add|pip\s+install|git\s+(fetch|pull|push|clone)|ssh|scp|rsync|nc)\b/i;

const READ_ONLY_SEGMENT_PATTERN =
  /^(ls|pwd|cat|head|tail|wc|grep|rg|find|which|echo|printf|node\s+-v|npm\s+-v|git\s+(status|diff|log|show|branch))\b/i;

const TEST_SEGMENT_PATTERN =
  /^(npm\s+test|npm\s+run\s+(test|lint|check)|node\s+--test\b|npx\s+tsc\s+--noEmit\b|npx\s+tsx\s+--test\b|pytest\b|vitest\b)/i;

const HISTORY_ONLY_REDIRECT_PATTERN =
  /^.*\s>>?\s*["']?(\.\/)?history\.md["']?\s*$/;

export function evaluatePreCommandHook(command: string): {
  allowed: boolean;
  reason?: string;
} {
  for (const rule of PRE_COMMAND_BLOCK_RULES) {
    if (rule.pattern.test(command)) {
      return { allowed: false, reason: rule.reason };
    }
  }
  return { allowed: true };
}

export function classifyShellCommandRisk(command: string): CommandRiskLevel {
  const preCheck = evaluatePreCommandHook(command);
  if (!preCheck.allowed) {
    return 'destructive';
  }

  const trimmed = command.trim();
  if (!trimmed) return 'read';

  if (NETWORK_COMMAND_PATTERN.test(trimmed)) {
    return 'network';
  }

  // Check for subshells or backticks which hide side effects
  if (/[`]|\$\(/.test(trimmed)) {
    return 'mutate';
  }

  const segments = trimmed
    .split(/\s*(?:&&|\|\||;|\|)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) return 'read';

  let sawTest = false;
  for (const seg of segments) {
    // Allow appending strictly to history.md alongside read/test commands
    if (HISTORY_ONLY_REDIRECT_PATTERN.test(seg) && !/[<>]/.test(seg.replace(/>>?\s*["']?(\.\/)?history\.md["']?\s*$/, ''))) {
      sawTest = true;
      continue;
    }

    if (/[<>]/.test(seg)) {
      return 'mutate';
    }

    if (TEST_SEGMENT_PATTERN.test(seg)) {
      sawTest = true;
      continue;
    }

    if (READ_ONLY_SEGMENT_PATTERN.test(seg)) {
      continue;
    }

    return 'mutate';
  }

  return sawTest ? 'test' : 'read';
}

export interface PermissionCheckResult {
  allowed: boolean;
  decision: 'allow' | 'block' | 'confirm';
  riskLevel: CommandRiskLevel;
  reason: string;
}

export function evaluateToolPermission(params: {
  permissionMode: PermissionMode;
  toolName: string;
  command?: string;
}): PermissionCheckResult {
  const { permissionMode, toolName, command = '' } = params;

  // Read-only tools are always safe
  if (toolName === 'read_file' || toolName === 'grep_search') {
    return {
      allowed: true,
      decision: 'allow',
      riskLevel: 'read',
      reason: 'Read-only workspace inspection.',
    };
  }

  // Write tool (apply_diff)
  if (toolName === 'apply_diff') {
    if (permissionMode === 'strict') {
      return {
        allowed: false,
        decision: 'block',
        riskLevel: 'mutate',
        reason: 'Blocked by Strict (read-only) permission mode.',
      };
    }
    if (permissionMode === 'ask') {
      return {
        allowed: false,
        decision: 'confirm',
        riskLevel: 'mutate',
        reason: 'Ask mode requires user confirmation before modifying files.',
      };
    }
    return {
      allowed: true,
      decision: 'allow',
      riskLevel: 'mutate',
      reason: 'Auto-safe mode permits scoped file edits protected by checkpoints.',
    };
  }

  // Test runner or shell tool
  const effectiveCommand =
    toolName === 'run_tests' ? command.trim() || 'npm test' : command;
  const preHook = evaluatePreCommandHook(effectiveCommand);
  if (!preHook.allowed) {
    return {
      allowed: false,
      decision: 'block',
      riskLevel: 'destructive',
      reason: preHook.reason || 'Blocked by pre-command safety hook.',
    };
  }

  const riskLevel =
    toolName === 'run_tests' && !/[;&|`$<>]/.test(effectiveCommand)
      ? 'test'
      : classifyShellCommandRisk(effectiveCommand);

  if (permissionMode === 'strict') {
    if (riskLevel === 'read') {
      return {
        allowed: true,
        decision: 'allow',
        riskLevel,
        reason: 'Read-only command allowed in Strict mode.',
      };
    }
    return {
      allowed: false,
      decision: 'block',
      riskLevel,
      reason: `Blocked "${toolName}" (${riskLevel}) in Strict read-only mode.`,
    };
  }

  if (permissionMode === 'ask') {
    if (riskLevel === 'read') {
      return {
        allowed: true,
        decision: 'allow',
        riskLevel,
        reason: 'Read-only command allowed without prompting.',
      };
    }
    return {
      allowed: false,
      decision: 'confirm',
      riskLevel,
      reason: `Ask mode requires approval for ${riskLevel} command.`,
    };
  }

  // auto-safe mode
  if (riskLevel === 'read' || riskLevel === 'test') {
    return {
      allowed: true,
      decision: 'allow',
      riskLevel,
      reason: `Auto-safe mode auto-approved ${riskLevel} command.`,
    };
  }

  return {
    allowed: false,
    decision: 'confirm',
    riskLevel,
    reason: `Auto-safe mode requires confirmation for ${riskLevel} shell action.`,
  };
}

export async function authorizeToolExecution(params: {
  permissionMode: PermissionMode;
  toolName: string;
  summary: string;
  command?: string;
  requestApproval?: ApprovalDecisionHandler;
  onEvent?: (event: HarnessEvent) => void;
}): Promise<{ approved: boolean; blockedBySafety: boolean; reason: string; riskLevel: CommandRiskLevel }> {
  const evaluation = evaluateToolPermission({
    permissionMode: params.permissionMode,
    toolName: params.toolName,
    command: params.command,
  });

  if (evaluation.decision === 'allow') {
    return {
      approved: true,
      blockedBySafety: false,
      reason: evaluation.reason,
      riskLevel: evaluation.riskLevel,
    };
  }

  if (evaluation.decision === 'block') {
    params.onEvent?.({
      type: 'hook_blocked',
      hook: 'pre-command',
      toolName: params.toolName,
      reason: evaluation.reason,
      commandPreview: (params.command || params.summary).slice(0, 140),
    });
    return {
      approved: false,
      blockedBySafety: true,
      reason: evaluation.reason,
      riskLevel: evaluation.riskLevel,
    };
  }

  // Confirmation needed
  if (!params.requestApproval) {
    return {
      approved: false,
      blockedBySafety: true,
      reason: `${evaluation.reason} (No interactive approval handler available; pass --yes in CLI or approve in UI.)`,
      riskLevel: evaluation.riskLevel,
    };
  }

  const approvalId = `apr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const approved = await params.requestApproval({
    approvalId,
    toolName: params.toolName,
    summary: params.summary,
    reason: evaluation.reason,
    riskLevel: evaluation.riskLevel,
  });

  params.onEvent?.({
    type: 'approval_resolved',
    approvalId,
    approved,
  });

  return {
    approved,
    blockedBySafety: !approved,
    reason: approved
      ? 'Approved by user.'
      : 'Execution denied by user during confirmation prompt.',
    riskLevel: evaluation.riskLevel,
  };
}

/**
 * Post-command hook: scrubs any accidental secrets from output and returns normalized text.
 */
export function runPostCommandHook(output: string): string {
  return redactSecrets(output);
}
