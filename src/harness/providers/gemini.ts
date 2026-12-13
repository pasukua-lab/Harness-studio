import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionDeclaration,
  type Part,
  type Schema,
} from '@google/genai';
import { getValidEnvSecret, redactSecrets } from '../security.js';
import type {
  ChatMessage,
  ModelEndpointConfig,
  ModelProvider,
  ModelTurnResult,
  ToolCallRequest,
  ToolDefinition,
} from '../types.js';

function mapParamType(t: string): Type {
  switch (t) {
    case 'number':
      return Type.NUMBER;
    case 'integer':
      return Type.INTEGER;
    case 'boolean':
      return Type.BOOLEAN;
    default:
      return Type.STRING;
  }
}

function toFunctionDeclaration(tool: ToolDefinition): FunctionDeclaration {
  const properties: Record<string, Schema> = {};
  for (const [key, prop] of Object.entries(tool.parameters.properties)) {
    properties[key] = {
      type: mapParamType(prop.type),
      description: prop.description,
    };
  }
  return {
    name: tool.name,
    description: tool.description,
    parameters: {
      type: Type.OBJECT,
      properties,
      required: tool.parameters.required,
    },
  };
}

function toGeminiContents(messages: ChatMessage[]): Content[] {
  const contents: Content[] = [];
  let pendingToolParts: Part[] = [];

  const flushToolParts = () => {
    if (pendingToolParts.length > 0) {
      contents.push({
        role: 'user',
        parts: pendingToolParts,
      });
      pendingToolParts = [];
    }
  };

  for (const msg of messages) {
    if (msg.role === 'tool') {
      pendingToolParts.push({
        functionResponse: {
          name: msg.toolName || 'tool',
          response: { output: msg.content },
        },
      });
      continue;
    }

    flushToolParts();

    if (msg.role === 'user') {
      contents.push({
        role: 'user',
        parts: [{ text: msg.content }],
      });
    } else if (msg.role === 'assistant') {
      const parts: Part[] = [];
      if (msg.content) {
        parts.push({ text: msg.content });
      }
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        for (const tc of msg.toolCalls) {
          parts.push({
            functionCall: {
              name: tc.name,
              args: tc.args,
            },
          });
        }
      }
      if (parts.length > 0) {
        contents.push({ role: 'model', parts });
      }
    }
  }

  flushToolParts();
  return contents;
}

export class GeminiModelProvider implements ModelProvider {
  public readonly config: ModelEndpointConfig;
  private readonly client: GoogleGenAI;

  constructor(
    config: ModelEndpointConfig,
    options: { byokApiKey?: string; strictByok?: boolean } = {}
  ) {
    this.config = config;
    const trimmedByok = options.byokApiKey?.trim();
    const apiKey = options.strictByok
      ? trimmedByok
      : trimmedByok ||
        (config.apiKeySlot === 'NONE'
          ? undefined
          : getValidEnvSecret(config.apiKeySlot) ||
            getValidEnvSecret('GEMINI_API_KEY'));

    if (!apiKey) {
      throw new Error(
        options.strictByok
          ? 'BYOK API key is required. Enter your own Gemini API key in Harness Studio settings (no developer fallback key is used).'
          : `Missing ${config.apiKeySlot} in environment. Supply a BYOK key or configure your local .env.`
      );
    }

    this.client = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  async generateTurn(params: {
    systemPrompt: string;
    messages: ChatMessage[];
    tools: ToolDefinition[];
  }): Promise<ModelTurnResult> {
    const start = Date.now();
    const functionDeclarations = params.tools.map(toFunctionDeclaration);

    let response;
    try {
      response = await this.client.models.generateContent({
        model: this.config.model,
        contents: toGeminiContents(params.messages),
        config: {
          systemInstruction: params.systemPrompt,
          tools:
            functionDeclarations.length > 0
              ? [{ functionDeclarations }]
              : undefined,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(redactSecrets(msg));
    }

    const latencyMs = Date.now() - start;
    const rawCalls = response.functionCalls ?? [];
    const toolCalls: ToolCallRequest[] = rawCalls.map((fc, index) => ({
      id: fc.id || `gem_call_${Date.now()}_${index}`,
      name: fc.name || 'unknown_tool',
      args: (fc.args as Record<string, unknown>) || {},
    }));

    const inputTokens = response.usageMetadata?.promptTokenCount ?? 0;
    const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 0;
    const estimatedCostUsd =
      (inputTokens / 1_000_000) * this.config.inputCostPerMillion +
      (outputTokens / 1_000_000) * this.config.outputCostPerMillion;

    return {
      text: response.text ?? '',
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
