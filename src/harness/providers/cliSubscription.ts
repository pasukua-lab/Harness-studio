import { execFile, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { redactSecrets } from '../security.js';
import type {
  ChatMessage,
  CliSessionStatus,
  CliSubscriptionProviderKind,
  ModelEndpointConfig,
  ModelProvider,
  ModelTurnResult,
  ToolCallRequest,
  ToolDefinition,
} from '../types.js';

const execFileAsync = promisify(execFile);

const SCRUBBED_API_ENV_KEYS = new Set([
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'CUSTOM_LLM_API_KEY',
  'OPENROUTER_API_KEY',
  'API_KEY',
  'GITHUB_TOKEN',
  'GH_TOKEN',
  'NPM_TOKEN',
]);

interface CliSpec {
  binary: 'codex' | 'claude' | 'gemini';
  label: string;
  loginCommand: string;
  sessionPaths: string[];
}

const CLI_SPECS: Record<CliSubscriptionProviderKind, CliSpec> = {
  'codex-cli': {
    binary: 'codex',
    label: 'Codex CLI (ChatGPT Subscription)',
    loginCommand: 'codex login',
    sessionPaths: ['.codex/auth.json', '.codex/config.toml'],
  },
  'claude-cli': {
    binary: 'claude',
    label: 'Claude Code CLI (Claude Subscription)',
    loginCommand: 'claude login',
    sessionPaths: ['.claude/.credentials.json', '.claude.json'],
  },
  'gemini-cli': {
    binary: 'gemini',
    label: 'Gemini CLI (Google Login)',
    loginCommand: 'gemini',
    sessionPaths: ['.gemini/oauth_creds.json', '.gemini/google_accounts.json'],
  },
};

async function isBinaryInstalled(binary: 'codex' | 'claude' | 'gemini'): Promise<boolean> {
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    await execFileAsync(cmd, [binary], { timeout: 2500 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks binary availability and boolean presence of standard user login files.
 * NEVER reads, parses, logs, or exports token contents.
 */
export async function detectCliSubscriptions(): Promise<CliSessionStatus[]> {
  const home = os.homedir();
  const kinds: CliSubscriptionProviderKind[] = [
    'codex-cli',
    'claude-cli',
    'gemini-cli',
  ];

  return Promise.all(
    kinds.map(async (provider) => {
      const spec = CLI_SPECS[provider];
      const installed = await isBinaryInstalled(spec.binary);
      const sessionDetected = spec.sessionPaths.some((rel) =>
        fs.existsSync(path.join(home, rel))
      );
      return {
        provider,
        binaryName: spec.binary,
        label: spec.label,
        loginCommand: spec.loginCommand,
        installed,
        sessionDetected,
      };
    })
  );
}

function buildCliPrompt(params: {
  systemPrompt: string;
  messages: ChatMessage[];
  tools: ToolDefinition[];
}): string {
  const toolSchemaText = params.tools
    .map(
      (t) =>
        `- ${t.name}: ${t.description} | params: ${JSON.stringify(t.parameters)}`
    )
    .join('\n');

  const historyText = params.messages
    .map((m) => {
      if (m.role === 'tool') {
        return `[TOOL_RESULT ${m.toolName || 'tool'}]\n${m.content}`;
      }
      if (m.role === 'assistant' && m.toolCalls?.length) {
        return `[ASSISTANT_TOOL_CALLS]\n${m.content}\nCalls: ${JSON.stringify(m.toolCalls)}`;
      }
      return `[${m.role.toUpperCase()}]\n${m.content}`;
    })
    .join('\n\n');

  return `${params.systemPrompt}

AVAILABLE TOOLS (respond ONLY with valid JSON if calling tools):
${toolSchemaText}

Response Contract:
- To invoke tools, output strictly a JSON object:
  {"thought": "brief reasoning", "tool_calls": [{"name": "tool_name", "args": {...}}]}
- When the task is complete and no more tools are needed, output strictly:
  {"thought": "brief reasoning", "final": "concise final summary"}

CONVERSATION TRANSCRIPT:
${historyText}`;
}

function parseCliEnvelope(raw: string): {
  text: string;
  toolCalls: ToolCallRequest[];
} {
  const trimmed = raw.trim();
  const jsonMatch =
    trimmed.match(/```json\s*([\s\S]*?)```/i)?.[1] ??
    (trimmed.startsWith('{') ? trimmed : trimmed.match(/\{[\s\S]*\}$/)?.[0]);

  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch) as {
        thought?: string;
        final?: string;
        tool_calls?: Array<{ name?: string; args?: Record<string, unknown> }>;
      };
      if (Array.isArray(parsed.tool_calls) && parsed.tool_calls.length > 0) {
        return {
          text: parsed.thought || '',
          toolCalls: parsed.tool_calls
            .filter((tc) => typeof tc.name === 'string' && tc.name.trim())
            .map((tc, i) => ({
              id: `cli_call_${Date.now()}_${i}`,
              name: tc.name!.trim(),
              args: tc.args && typeof tc.args === 'object' ? tc.args : {},
            })),
        };
      }
      if (typeof parsed.final === 'string' && parsed.final.trim()) {
        return {
          text: parsed.final.trim(),
          toolCalls: [],
        };
      }
    } catch {
      // Fall back to raw text response
    }
  }

  return { text: trimmed, toolCalls: [] };
}

export class CliSubscriptionProvider implements ModelProvider {
  public readonly config: ModelEndpointConfig;

  constructor(config: ModelEndpointConfig) {
    if (
      config.provider !== 'codex-cli' &&
      config.provider !== 'claude-cli' &&
      config.provider !== 'gemini-cli'
    ) {
      throw new Error(`Invalid CLI subscription provider: ${config.provider}`);
    }
    this.config = config;
  }

  async generateTurn(params: {
    systemPrompt: string;
    messages: ChatMessage[];
    tools: ToolDefinition[];
  }): Promise<ModelTurnResult> {
    const kind = this.config.provider as CliSubscriptionProviderKind;
    const spec = CLI_SPECS[kind];
    const installed = await isBinaryInstalled(spec.binary);
    if (!installed) {
      throw new Error(
        `${spec.label} binary "${spec.binary}" was not found on PATH. Install it and sign in via "${spec.loginCommand}", or switch to BYOK API Key mode.`
      );
    }

    const prompt = buildCliPrompt(params);
    const args: string[] = [];
    const model = this.config.model.trim();
    const hasExplicitModel = model && model !== 'subscription-default';

    if (kind === 'claude-cli') {
      args.push('-p', prompt, '--output-format', 'text');
      if (hasExplicitModel) args.push('--model', model);
    } else if (kind === 'codex-cli') {
      args.push('exec', prompt);
      if (hasExplicitModel) args.push('--model', model);
    } else {
      args.push('-p', prompt);
      if (hasExplicitModel) args.push('-m', model);
    }

    // Strip API keys so the CLI strictly uses the user's local subscription session
    const cleanEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined && !SCRUBBED_API_ENV_KEYS.has(k)) {
        cleanEnv[k] = v;
      }
    }

    const start = Date.now();
    const { stdout, stderr, exitCode } = await new Promise<{
      stdout: string;
      stderr: string;
      exitCode: number;
    }>((resolve, reject) => {
      const child = spawn(spec.binary, args, {
        shell: false,
        env: cleanEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        reject(new Error(`${spec.label} timed out after 90s.`));
      }, 90_000);

      child.stdout.on('data', (c: Buffer) => {
        if (out.length < 64_000) out += c.toString('utf8');
      });
      child.stderr.on('data', (c: Buffer) => {
        if (err.length < 16_000) err += c.toString('utf8');
      });
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ stdout: out, stderr: err, exitCode: code ?? 1 });
      });
    });

    if (exitCode !== 0 && !stdout.trim()) {
      throw new Error(
        `${spec.label} exited with code ${exitCode}. Ensure you are signed in (${spec.loginCommand}). ${redactSecrets(stderr).slice(0, 300)}`
      );
    }

    const latencyMs = Date.now() - start;
    const parsed = parseCliEnvelope(stdout);
    const inputTokens = Math.ceil(prompt.length / 4);
    const outputTokens = Math.ceil(stdout.length / 4);

    return {
      text: parsed.text,
      toolCalls: parsed.toolCalls,
      usage: {
        inputTokens,
        outputTokens,
        estimatedCostUsd: 0, // Billed to user's subscription quota
      },
      latencyMs,
      stopReason: parsed.toolCalls.length > 0 ? 'tool_calls' : 'stop',
    };
  }
}
