import type { ChatMessage, ModelEndpointConfig, ModelProvider } from '../types.js';
import { AnthropicModelProvider } from './anthropic.js';
import { CliSubscriptionProvider } from './cliSubscription.js';
import { GeminiModelProvider } from './gemini.js';
import { OpenAICompatibleProvider } from './openaiCompatible.js';

export function createModelProvider(
  config: ModelEndpointConfig,
  options: { byokApiKey?: string; strictByok?: boolean } = {}
): ModelProvider {
  switch (config.provider) {
    case 'gemini':
      return new GeminiModelProvider(config, options);
    case 'openai-compatible':
      return new OpenAICompatibleProvider(config, options);
    case 'anthropic':
      return new AnthropicModelProvider(config, options);
    case 'codex-cli':
    case 'claude-cli':
    case 'gemini-cli':
      return new CliSubscriptionProvider(config);
    default:
      throw new Error(`Unsupported provider: ${String(config.provider)}`);
  }
}

export function estimateMessagesTokens(messages: ChatMessage[]): number {
  let chars = 0;
  for (const m of messages) {
    chars += (m.content?.length ?? 0) + 24;
    if (m.toolCalls) {
      chars += JSON.stringify(m.toolCalls).length;
    }
  }
  return Math.ceil(chars / 4);
}
