import { getValidEnvSecret, redactSecrets } from '../security.js';
import type {
  ChatMessage,
  ModelEndpointConfig,
  ModelProvider,
  ModelTurnResult,
  ToolCallRequest,
  ToolDefinition,
} from '../types.js';

export function validateEndpointUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid model endpoint URL: ${rawUrl}`);
  }

  let host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  // Node URL normalizes ::ffff:a.b.c.d into ::ffff:xxxy:zzzz hex form; decode back to IPv4
  const mappedHex = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (mappedHex) {
    const hi = Number.parseInt(mappedHex[1], 16);
    const lo = Number.parseInt(mappedHex[2], 16);
    host = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  } else if (host.startsWith('::ffff:')) {
    host = host.slice('::ffff:'.length);
  }

  const isLoopback =
    host === 'localhost' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.localhost') ||
    /^127\./.test(host) ||
    /^0\./.test(host);

  // Always block cloud metadata and link-local addresses (even if ALLOW_LOCAL_MODEL_ENDPOINTS=true)
  if (
    host === '169.254.169.254' ||
    host.startsWith('169.254.') ||
    host === 'metadata.google.internal' ||
    host === 'metadata' ||
    host.startsWith('fe80:') ||
    host === 'fd00:ec2::254'
  ) {
    throw new Error(`Blocked metadata/restricted endpoint host: ${host}`);
  }

  const isPrivateRange =
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
    /^fc[0-9a-f]{2}:/i.test(host) ||
    /^fd[0-9a-f]{2}:/i.test(host);

  const allowLocalExplicit = process.env.ALLOW_LOCAL_MODEL_ENDPOINTS === 'true';
  const allowLocalBlocked = process.env.ALLOW_LOCAL_MODEL_ENDPOINTS === 'false';
  const allowLoopback =
    allowLocalExplicit ||
    (process.env.NODE_ENV !== 'production' && !allowLocalBlocked);
  const allowPrivateLan = allowLocalExplicit;

  if (parsed.protocol !== 'https:') {
    if (
      parsed.protocol === 'http:' &&
      ((isLoopback && allowLoopback) || (isPrivateRange && allowPrivateLan))
    ) {
      return parsed;
    }
    throw new Error(
      `Endpoint URL must use https:// (to use local http:// endpoints like Ollama/vLLM in production, set ALLOW_LOCAL_MODEL_ENDPOINTS=true)`
    );
  }

  if ((isLoopback && !allowLoopback) || (isPrivateRange && !allowPrivateLan)) {
    throw new Error(
      `Private/local endpoint (${host}) requires ALLOW_LOCAL_MODEL_ENDPOINTS=true in server environment.`
    );
  }

  return parsed;
}

export function isLocalEndpointUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    let host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const mappedHex = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (mappedHex) {
      const hi = Number.parseInt(mappedHex[1], 16);
      const lo = Number.parseInt(mappedHex[2], 16);
      host = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }
    return (
      host === 'localhost' ||
      host === '::1' ||
      host === '::' ||
      host.endsWith('.local') ||
      host.endsWith('.localhost') ||
      /^127\./.test(host) ||
      /^0\./.test(host)
    );
  } catch {
    return false;
  }
}

export class OpenAICompatibleProvider implements ModelProvider {
  public readonly config: ModelEndpointConfig;
  private readonly endpointUrl: string;
  private readonly apiKey: string | undefined;

  constructor(
    config: ModelEndpointConfig,
    options: { byokApiKey?: string; strictByok?: boolean } = {}
  ) {
    this.config = config;
    const base = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    validateEndpointUrl(base);
    this.endpointUrl = `${base}/chat/completions`;

    const isLocal = isLocalEndpointUrl(base);
    if (isLocal) {
      // Local endpoints (Ollama, llama.cpp, LM Studio) accept any placeholder string like "local" or no key
      const candidate =
        options.byokApiKey?.trim() ||
        (options.strictByok ? undefined : getValidEnvSecret(config.apiKeySlot));
      this.apiKey = candidate || 'local';
      return;
    }

    if (config.apiKeySlot !== 'NONE') {
      const trimmedByok = options.byokApiKey?.trim();
      this.apiKey = options.strictByok
        ? trimmedByok
        : trimmedByok || getValidEnvSecret(config.apiKeySlot);
      if (!this.apiKey) {
        throw new Error(
          options.strictByok
            ? `BYOK API key is required for ${base}. Enter your own API key in Harness Studio settings (or configure a local BASE_URL like http://localhost:11434/v1).`
            : `Missing ${config.apiKeySlot} for endpoint ${base}. Supply a BYOK key or set it in your local .env.`
        );
      }
    }
  }

  async generateTurn(params: {
    systemPrompt: string;
    messages: ChatMessage[];
    tools: ToolDefinition[];
  }): Promise<ModelTurnResult> {
    const start = Date.now();
    const oaiMessages: Array<Record<string, unknown>> = [
      { role: 'system', content: params.systemPrompt },
    ];

    for (const msg of params.messages) {
      if (msg.role === 'user') {
        oaiMessages.push({ role: 'user', content: msg.content });
      } else if (msg.role === 'assistant') {
        oaiMessages.push({
          role: 'assistant',
          content: msg.content || null,
          ...(msg.toolCalls && msg.toolCalls.length > 0
            ? {
                tool_calls: msg.toolCalls.map((tc) => ({
                  id: tc.id,
                  type: 'function',
                  function: {
                    name: tc.name,
                    arguments: JSON.stringify(tc.args),
                  },
                })),
              }
            : {}),
        });
      } else if (msg.role === 'tool') {
        oaiMessages.push({
          role: 'tool',
          tool_call_id: msg.toolCallId || 'tool_call',
          content: msg.content,
        });
      }
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const res = await fetch(this.endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: this.config.model,
        messages: oaiMessages,
        tools: params.tools.map((t) => ({
          type: 'function',
          function: {
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          },
        })),
        tool_choice: params.tools.length > 0 ? 'auto' : undefined,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        `OpenAI-compatible endpoint error (${res.status}): ${redactSecrets(errBody).slice(0, 400)}`
      );
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
        finish_reason?: string;
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const latencyMs = Date.now() - start;
    const choice = data.choices?.[0];
    const message = choice?.message;
    const rawToolCalls = message?.tool_calls ?? [];

    const toolCalls: ToolCallRequest[] = rawToolCalls.map((tc, i) => {
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = tc.function?.arguments
          ? (JSON.parse(tc.function.arguments) as Record<string, unknown>)
          : {};
      } catch {
        parsedArgs = {};
      }
      return {
        id: tc.id || `oai_call_${Date.now()}_${i}`,
        name: tc.function?.name || 'unknown_tool',
        args: parsedArgs,
      };
    });

    const inputTokens = data.usage?.prompt_tokens ?? 0;
    const outputTokens = data.usage?.completion_tokens ?? 0;
    const estimatedCostUsd =
      (inputTokens / 1_000_000) * this.config.inputCostPerMillion +
      (outputTokens / 1_000_000) * this.config.outputCostPerMillion;

    return {
      text: message?.content ?? '',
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
