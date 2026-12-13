import type {
  ApiKeySlot,
  AuthMode,
  CliSessionStatus,
  CliSubscriptionProviderKind,
  EscalationPayload,
  ExecutionMode,
  HarnessEvent,
  ModelEndpointConfig,
  ProviderKind,
  RoutingDecision,
  RoutingPreference,
  SandboxFileEntry,
  StepTelemetry,
  TokenUsage,
} from '../harness/types';

export type {
  ApiKeySlot,
  AuthMode,
  CliSessionStatus,
  CliSubscriptionProviderKind,
  EscalationPayload,
  ExecutionMode,
  HarnessEvent,
  ModelEndpointConfig,
  ProviderKind,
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
}

export interface LocalEndpointStatus {
  id: string;
  label: string;
  baseUrl: string;
  available: boolean;
  models: string[];
}

export type ToolCallTrace = StepTelemetry['toolCalls'][number];
