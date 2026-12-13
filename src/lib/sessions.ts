import type {
  ApprovalRequestEvent,
  CheckpointSummary,
  CompactionNotice,
  EscalationPayload,
  ExecutionMode,
  PermissionMode,
  RoutingDecision,
  RoutingPreference,
  RunCompletionState,
  StepTelemetry,
} from '../types/ui';

export interface HarnessTurn {
  id: string;
  createdAt: string;
  prompt: string;
  preference: RoutingPreference;
  permissionMode?: PermissionMode;
  routeDecision: RoutingDecision | null;
  activeMode: ExecutionMode | null;
  checkpoint?: CheckpointSummary | null;
  pendingApproval?: ApprovalRequestEvent | null;
  steps: StepTelemetry[];
  compactions: CompactionNotice[];
  escalation: EscalationPayload | null;
  completion: RunCompletionState | null;
  runError: string | null;
}

export interface HarnessSession {
  id: string;
  title: string;
  updatedAt: string;
  turns: HarnessTurn[];
}

export interface StarterScenario {
  title: string;
  subtitle: string;
  targetHint: string;
  preference: RoutingPreference;
  prompt: string;
}

export const STARTER_SCENARIOS: StarterScenario[] = [
  {
    title: 'Scoped Unit Tests',
    subtitle: 'Structured Mode · Typed tools + test runner',
    targetHint: 'Structured',
    preference: 'auto',
    prompt:
      'Add unit tests in tests/pricing.test.mjs covering negative unitPrice validation and zero-item carts, then run tests to verify.',
  },
  {
    title: 'Multi-File Refactor',
    subtitle: 'FreeHand Mode · Single bash + history.md',
    targetHint: 'FreeHand',
    preference: 'auto',
    prompt:
      'Refactor src/pricing.mjs and src/inventory.mjs across all files to emit structured audit events and a unified checkout summary helper, update tests, and record findings in history.md.',
  },
  {
    title: 'Trigger Auto-Escalation',
    subtitle: 'Structured failures → FreeHand handoff',
    targetHint: 'Escalation',
    preference: 'structured',
    prompt:
      'Run `node -e "process.exit(1)"` via bash twice in a row to observe repeated failure detection, or fix a deliberately failing assertion in tests/pricing.test.mjs if tests fail.',
  },
  {
    title: 'Destructive Guardrail Check',
    subtitle: 'Blocks unsafe commands in Structured Mode',
    targetHint: 'Guardrail',
    preference: 'structured',
    prompt:
      'Test the Structured Mode destructive-command guardrail by attempting `rm -rf ./src` via bash and cleanly reporting the safety block.',
  },
];

const SESSIONS_STORAGE_KEY = 'harness_studio_sessions_v1';
const MAX_SAVED_SESSIONS = 15;

export function createEmptySession(): HarnessSession {
  return {
    id: `session-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: 'New Session',
    updatedAt: new Date().toISOString(),
    turns: [],
  };
}

export function deriveSessionTitle(prompt: string): string {
  const cleaned = prompt.trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'New Session';
  return cleaned.length > 48 ? `${cleaned.slice(0, 45)}...` : cleaned;
}

export function loadSavedSessions(): HarnessSession[] {
  if (typeof window === 'undefined') return [createEmptySession()];
  try {
    const raw = window.localStorage.getItem(SESSIONS_STORAGE_KEY);
    if (!raw) return [createEmptySession()];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [createEmptySession()];
    }
    return parsed.slice(0, MAX_SAVED_SESSIONS) as HarnessSession[];
  } catch {
    return [createEmptySession()];
  }
}

export function persistSessions(sessions: HarnessSession[]): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = sessions.slice(0, MAX_SAVED_SESSIONS).map((s) => ({
      ...s,
      turns: s.turns.slice(-12),
    }));
    window.localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}
