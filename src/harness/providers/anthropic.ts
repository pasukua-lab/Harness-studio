import { getValidEnvSecret, redactSecrets } from '../security.js';
import type {
  ChatMessage,
  ModelEndpointConfig,
  ModelProvider,
  ModelTurnResult,
  ToolCallRequest,
  ToolDefinition,
} from '../types.js';
import { validateEndpointUrl } from './openaiCompatible.js';

export class AnthropicModelProvider implements ModelProvider {
  public readonly config: ModelEndpointConfig;
  private readonly endpointUrl: string;
  private readonly apiKey: string;

  constructor(
    config: ModelEndpointConfig,
    options: { byokApiKey?: string; strictByok?: boolean } = {}
  ) {
    this.config = config;
    const base = (config.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
    validateEndpointUrl(base);
    this.endpointUrl = `${base}/v1/messages`;

    const trimmedByok = options.byokApiKey?.trim();
    const key = options.strictByok
      ? trimmedByok
      : trimmedByok ||
        getValidEnvSecret(config.apiKeySlot) ||
        getValidEnvSecret('ANTHROPIC_API_KEY');
    if (!key) {
      throw new Error(
        options.strictByok
          ? 'BYOK API key is required for Anthropic. Enter your own Anthropic API key in Harness Studio settings.'
          : `Missing ${config.apiKeySlot} in local environment for Anthropic provider.`
      );
    }
    this.apiKey = key;
  }

  async generateTurn(params: {
    systemPrompt: string;
    messages: ChatMessage[];
    tools: ToolDefinition[];
  }): Promise<ModelTurnResult> {
    const start = Date.now();
    const anthropicMessages: Array<{ role: 'user' | 'assistant'; content: unknown }> = [];
    let pendingToolResults: Array<Record<string, unknown>> = [];

    const flushToolResults = () => {
      if (pendingToolResults.length > 0) {
        anthropicMessages.push({
          role: 'user',
          content: pendingToolResults,
        });
        pendingToolResults = [];
      }
    };

    for (const msg of params.messages) {
      if (msg.role === 'tool') {
        pendingToolResults.push({
          type: 'tool_result',
          tool_use_id: msg.toolCallId || 'tool_use',
          content: msg.content,
        });
        continue;
      }

      flushToolResults();

      if (msg.role === 'user') {
        anthropicMessages.push({ role: 'user', content: msg.content });
      } else if (msg.role === 'assistant') {
        const blocks: Array<Record<string, unknown>> = [];
        if (msg.content) {
          blocks.push({ type: 'text', text: msg.content });
        }
        if (msg.toolCalls) {
          for (const tc of msg.toolCalls) {
            blocks.push({
              type: 'tool_use',
              id: tc.id,
              name: tc.name,
              input: tc.args,
            });
          }
        }
        if (blocks.length > 0) {
          anthropicMessages.push({ role: 'assistant', content: blocks });
        }
      }
    }
    flushToolResults();

    const res = await fetch(this.endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.config.model,
        max_tokens: 4096,
        system: params.systemPrompt,
        messages: anthropicMessages,
        tools: params.tools.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: t.parameters,
        })),
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        `Anthropic endpoint error (${res.status}): ${redactSecrets(errBody).slice(0, 400)}`
      );
    }

    const data = (await res.json()) as {
      content?: Array<{
        type: string;
        text?: string;
        id?: string;
        name?: string;
        input?: Record<string, unknown>;
      }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    const latencyMs = Date.now() - start;
    const textParts: string[] = [];
    const toolCalls: ToolCallRequest[] = [];

    for (const block of data.content ?? []) {
      if (block.type === 'text' && block.text) {
        textParts.push(block.text);
      } else if (block.type === 'tool_use' && block.name) {
        toolCalls.push({
          id: block.id || `ant_call_${Date.now()}_${toolCalls.length}`,
          name: block.name,
          args: block.input || {},
        });
      }
    }

    const inputTokens = data.usage?.input_tokens ?? 0;
    const outputTokens = data.usage?.output_tokens ?? 0;
    const estimatedCostUsd =
      (inputTokens / 1_000_000) * this.config.inputCostPerMillion +
      (outputTokens / 1_000_000) * this.config.outputCostPerMillion;

    return {
      text: textParts.join('\n'),
      toolCalls,
      usage: {
        inputTokens,
        outputTokens,
        estimatedCostUsd,
      },
      latencyMs,
      stopReason: toolCalls.length > 0 ? 'tool_calls' : 'stop',
    };
  }
}
