export type ExecutionMode = 'freehand' | 'structured';
export type RoutingPreference = 'auto' | 'freehand' | 'structured';
export type ProviderKind =
  | 'gemini'
  | 'openai-compatible'
  | 'anthropic'
  | 'codex-cli'
  | 'claude-cli'
  | 'gemini-cli';

export type AuthMode = 'byok' | 'cli_subscription' | 'local_none';

export type CliSubscriptionProviderKind = 'codex-cli' | 'claude-cli' | 'gemini-cli';

export interface CliSessionStatus {
  provider: CliSubscriptionProviderKind;
  binaryName: string;
  label: string;
  loginCommand: string;
  installed: boolean;
  sessionDetected: boolean;
}

export type ApiKeySlot =
  | 'GEMINI_API_KEY'
  | 'OPENAI_API_KEY'
  | 'ANTHROPIC_API_KEY'
  | 'CUSTOM_LLM_API_KEY'
  | 'USER_SUBSCRIPTION'
  | 'NONE';

export interface ModelEndpointConfig {
  id: string;
  label: string;
  provider: ProviderKind;
  model: string;
  baseUrl?: string;
  apiKeySlot: ApiKeySlot;
  inputCostPerMillion: number;
  outputCostPerMillion: number;
  maxContextTokens: number;
}

export interface HarnessConfig {
  sandboxDir: string;
  maxRetries: number;
  freehandMaxSteps: number;
  structuredMaxSteps: number;
  compactionThresholdTokens: number;
  defaultCommandTimeoutSec: number;
  frontierModel: ModelEndpointConfig;
  structuredModel: ModelEndpointConfig;
}

export interface ToolParameterSchema {
  type: 'object';
  properties: Record<
    string,
    {
      type: 'string' | 'number' | 'integer' | 'boolean';
      description: string;
      minimum?: number;
      maximum?: number;
    }
  >;
  required: string[];
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: ToolParameterSchema;
}

export interface ToolCallRequest {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolExecutionResult {
  toolCallId: string;
  name: string;
  ok: boolean;
  output: string;
  errorSignature?: string;
  blockedBySafety?: boolean;
  durationMs: number;
}

export type ChatRole = 'user' | 'assistant' | 'tool';

export interface ChatMessage {
  role: ChatRole;
  content: string;
  toolCalls?: ToolCallRequest[];
  toolCallId?: string;
  toolName?: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export interface ModelTurnResult {
  text: string;
  toolCalls: ToolCallRequest[];
  usage: TokenUsage;
  latencyMs: number;
  stopReason: 'stop' | 'tool_calls' | 'max_tokens' | 'error';
}

export interface ModelProvider {
  readonly config: ModelEndpointConfig;
  generateTurn(params: {
    systemPrompt: string;
    messages: ChatMessage[];
    tools: ToolDefinition[];
  }): Promise<ModelTurnResult>;
}

export interface RoutingDecision {
  selectedMode: ExecutionMode;
  preference: RoutingPreference;
  confidence: number;
  reason: string;
  matchedSignals: string[];
}

export interface StepTelemetry {
  step: number;
  mode: ExecutionMode;
  model: string;
  provider: ProviderKind;
  thoughtSummary: string;
  toolCalls: Array<{
    name: string;
    args: Record<string, unknown>;
    ok: boolean;
    outputPreview: string;
    durationMs: number;
    blockedBySafety?: boolean;
    errorSignature?: string;
  }>;
  usage: TokenUsage;
  cumulativeUsage: TokenUsage;
  stepDurationMs: number;
  elapsedTotalMs: number;
  contextCompacted?: boolean;
  historyFileUpdated?: boolean;
  timestamp: string;
}

export interface EscalationPayload {
  triggered: boolean;
  reason: string;
  repeatedErrorSignature: string;
  retryCount: number;
  maxRetries: number;
  workspaceDiff: string;
  errorLog: string[];
  summary: string;
}

export type HarnessEvent =
  | { type: 'routing'; decision: RoutingDecision }
  | { type: 'mode_start'; mode: ExecutionMode; model: string; provider: ProviderKind }
  | { type: 'step'; telemetry: StepTelemetry }
  | { type: 'compaction'; beforeTokens: number; afterTokens: number; summary: string }
  | { type: 'escalation'; payload: EscalationPayload }
  | { type: 'history_updated'; content: string }
  | {
      type: 'complete';
      success: boolean;
      finalMode: ExecutionMode;
      escalated: boolean;
      summary: string;
      blockerReport?: string;
      totalUsage: TokenUsage;
      totalDurationMs: number;
      workspaceDiff: string;
    }
  | { type: 'error'; message: string };

export interface RunTaskOptions {
  task: string;
  preference?: RoutingPreference;
  maxRetries?: number;
  frontierModel?: ModelEndpointConfig;
  structuredModel?: ModelEndpointConfig;
  /** User-supplied Bring-Your-Own-Key (BYOK) passed strictly in-memory for the request. */
  byokApiKey?: string;
  /** Optional per-provider BYOK keys so cross-provider escalation resolves each provider's key. */
  byokKeys?: Partial<Record<ProviderKind, string>>;
  /** When true, refuse any fallback to server/developer environment API keys. */
  strictByok?: boolean;
  onEvent?: (event: HarnessEvent) => void;
  signal?: AbortSignal;
}

export interface SandboxFileEntry {
  path: string;
  size: number;
  isDirectory: boolean;
}
