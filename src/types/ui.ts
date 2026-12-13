import type {
  ApiKeySlot,
  ApprovalRequestEvent,
  AuthMode,
  CheckpointSummary,
  CliSessionStatus,
  CliSubscriptionProviderKind,
  CommandRiskLevel,
  EscalationPayload,
  ExecutionMode,
  HarnessEvent,
  ModelEndpointConfig,
  PermissionMode,
  ProviderKind,
  RepoContextSource,
  RoutingDecision,
  RoutingPreference,
  SandboxFileEntry,
  StepTelemetry,
  TokenUsage,
} from '../harness/types';

export type {
  ApiKeySlot,
  ApprovalRequestEvent,
  AuthMode,
  CheckpointSummary,
  CliSessionStatus,
  CliSubscriptionProviderKind,
  CommandRiskLevel,
  EscalationPayload,
  ExecutionMode,
  HarnessEvent,
  ModelEndpointConfig,
  PermissionMode,
  ProviderKind,
  RepoContextSource,
  RoutingDecision,
  RoutingPreference,
  SandboxFileEntry,
  StepTelemetry,
  TokenUsage,
};

export interface ServerConfigPayload {
  sandboxDir: string;
  maxRetries: number;
  freehandMaxSteps: number;
  structuredMaxSteps: number;
  compactionThresholdTokens: number;
  frontierModel: ModelEndpointConfig;
  structuredModel: ModelEndpointConfig;
  presets: ModelEndpointConfig[];
  keyStatus: Record<ApiKeySlot, boolean>;
  cliSessions: CliSessionStatus[];
  strictByok: boolean;
  repoContext?: RepoContextSource[];
  checkpoints?: CheckpointSummary[];
  prompts: {
    freehandWordCount: number;
    freehandPrompt: string;
    structuredPrompt: string;
  };
}

export interface CompactionNotice {
  stepIndex: number;
  beforeTokens: number;
  afterTokens: number;
  summary: string;
  preservedRules?: boolean;
  preservedDiff?: boolean;
}

export interface RunCompletionState {
  success: boolean;
  finalMode: ExecutionMode;
  escalated: boolean;
  summary: string;
  blockerReport?: string;
  totalUsage: TokenUsage;
  totalDurationMs: number;
  workspaceDiff: string;
  checkpointId?: string;
}

export interface LocalEndpointStatus {
  id: string;
  label: string;
  baseUrl: string;
  available: boolean;
  models: string[];
}

export type ToolCallTrace = StepTelemetry['toolCalls'][number];
