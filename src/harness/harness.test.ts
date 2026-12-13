import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { classifyTaskRouteOffline } from '../lib/offlineCache.js';
import {
  getModelAuthMode,
  isCliSubscriptionProvider,
  maskApiKey,
} from '../lib/byok.js';
import { getConfiguredKeyStatus, loadHarnessConfig } from './config.js';
import { runFreeHandMode } from './modes/freehand.js';
import { runStructuredMode } from './modes/structured.js';
import { buildFreeHandSystemPrompt } from './prompts.js';
import { detectCliSubscriptions } from './providers/cliSubscription.js';
import { createModelProvider } from './providers/index.js';
import { validateEndpointUrl } from './providers/openaiCompatible.js';
import { classifyTaskRoute } from './router.js';
import { SandboxWorkspace } from './sandbox.js';
import { isPlaceholderSecret, redactSecrets } from './security.js';
import type {
  ChatMessage,
  ModelEndpointConfig,
  ModelProvider,
  ModelTurnResult,
  ToolDefinition,
} from './types.js';

function createTempSandbox(): { dir: string; sandbox: SandboxWorkspace; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-studio-test-'));
  const sandbox = new SandboxWorkspace(dir);
  return {
    dir,
    sandbox,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test('FreeHand system prompt stays lean (~200 words)', () => {
  const prompt = buildFreeHandSystemPrompt('/workspace/sandbox', '');
  const words = prompt.trim().split(/\s+/).length;
  assert.ok(words >= 120 && words <= 220, `Expected ~185 words, got ${words}`);
});

test('SandboxWorkspace blocks path traversal and destructive commands', async () => {
  const { sandbox, cleanup } = createTempSandbox();
  try {
    assert.throws(() => sandbox.resolveSafePath('../../etc/passwd'), /Path traversal blocked/);

    const rmBlocked = await sandbox.runBash('rm -rf ./src', 5, { guarded: true });
    assert.equal(rmBlocked.exitCode, 126);
    assert.ok(rmBlocked.blockedReason);

    const gitBlocked = await sandbox.runBash('git reset --hard HEAD~1', 5, { guarded: true });
    assert.equal(gitBlocked.exitCode, 126);
    assert.ok(gitBlocked.blockedReason);

    const safeCheck = await sandbox.runBash('npm test', 15, { guarded: true });
    assert.equal(safeCheck.exitCode, 0);
  } finally {
    cleanup();
  }
});

test('Task router routes refactors to FreeHand and unit tests to Structured', () => {
  const refactorRoute = classifyTaskRoute(
    'Refactor pricing and inventory across all files to emit unified audit events'
  );
  assert.equal(refactorRoute.selectedMode, 'freehand');

  const testRoute = classifyTaskRoute(
    'Add unit tests in tests/pricing.test.mjs for SAVE10 discount'
  );
  assert.equal(testRoute.selectedMode, 'structured');
});

test('Structured Mode triggers escalation payload on MAX_RETRIES identical errors', async () => {
  const { sandbox, cleanup } = createTempSandbox();
  try {
    const config = { ...loadHarnessConfig(), sandboxDir: sandbox.rootDir, maxRetries: 2 };
    const baseline = sandbox.snapshotTextFiles();

    const stubConfig: ModelEndpointConfig = {
      id: 'stub-small',
      label: 'Stub Small',
      provider: 'openai-compatible',
      model: 'stub-small-v1',
      apiKeySlot: 'NONE',
      inputCostPerMillion: 0.1,
      outputCostPerMillion: 0.2,
      maxContextTokens: 8192,
    };

    let callIdx = 0;
    const failingStructuredProvider: ModelProvider = {
      config: stubConfig,
      async generateTurn(_params: {
        systemPrompt: string;
        messages: ChatMessage[];
        tools: ToolDefinition[];
      }): Promise<ModelTurnResult> {
        callIdx += 1;
        return {
          text: `Attempt ${callIdx}`,
          toolCalls: [
            {
              id: `tc_${callIdx}`,
              name: 'apply_diff',
              args: {
                path: 'src/pricing.mjs',
                search: 'NON_EXISTENT_LINE_FOR_TEST',
                replace: 'NEW_LINE',
              },
            },
          ],
          usage: { inputTokens: 100, outputTokens: 40, estimatedCostUsd: 0.000018 },
          latencyMs: 12,
          stopReason: 'tool_calls',
        };
      },
    };

    const result = await runStructuredMode({
      task: 'Update pricing logic',
      provider: failingStructuredProvider,
      sandbox,
      config,
      baselineSnapshot: baseline,
    });

    assert.equal(result.success, false);
    assert.ok(result.escalation?.triggered);
    assert.equal(result.escalation?.retryCount, 2);
    assert.equal(result.escalation?.maxRetries, 2);
  } finally {
    cleanup();
  }
});

test('FreeHand Mode executes bash with timeout_seconds and detects history.md updates', async () => {
  const { sandbox, cleanup } = createTempSandbox();
  try {
    const config = { ...loadHarnessConfig(), sandboxDir: sandbox.rootDir };
    const stubFrontier: ModelEndpointConfig = {
      id: 'stub-frontier',
      label: 'Stub Frontier',
      provider: 'gemini',
      model: 'stub-frontier-v1',
      apiKeySlot: 'NONE',
      inputCostPerMillion: 1.0,
      outputCostPerMillion: 2.0,
      maxContextTokens: 128000,
    };

    let turnCount = 0;
    let sawHistoryUpdated = false;
    const provider: ModelProvider = {
      config: stubFrontier,
      async generateTurn(): Promise<ModelTurnResult> {
        turnCount += 1;
        if (turnCount === 1) {
          return {
            text: 'Running tests and updating history.md',
            toolCalls: [
              {
                id: 'fh_1',
                name: 'bash',
                args: {
                  command: 'npm test && echo "- Verified baseline tests" >> history.md',
                  timeout_seconds: 15,
                },
              },
            ],
            usage: { inputTokens: 250, outputTokens: 60, estimatedCostUsd: 0.00037 },
            latencyMs: 25,
            stopReason: 'tool_calls',
          };
        }
        return {
          text: 'Verified tests and recorded findings in history.md.',
          toolCalls: [],
          usage: { inputTokens: 280, outputTokens: 30, estimatedCostUsd: 0.00034 },
          latencyMs: 15,
          stopReason: 'stop',
        };
      },
    };

    const result = await runFreeHandMode({
      task: 'Run tests and update history.md',
      provider,
      sandbox,
      config,
      onEvent: (ev) => {
        if (ev.type === 'history_updated') sawHistoryUpdated = true;
      },
    });

    assert.equal(result.success, true);
    assert.equal(sawHistoryUpdated, true);
    assert.ok(result.usage.inputTokens === 530);
    assert.ok(sandbox.readHistory().includes('Verified baseline tests'));
  } finally {
    cleanup();
  }
});

test('BYOK key precedence: supports env keys by default and enforces strictByok when requested', () => {
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-local-env-gemini-value';
  try {
    const geminiCfg: ModelEndpointConfig = {
      id: 'test-gemini',
      label: 'Test Gemini',
      provider: 'gemini',
      model: 'gemini-4-hydrogen',
      apiKeySlot: 'GEMINI_API_KEY',
      inputCostPerMillion: 0.15,
      outputCostPerMillion: 0.6,
      maxContextTokens: 128000,
    };

    // Default open mode (strictByok: false) loads local .env keys cleanly
    const fromEnv = createModelProvider(geminiCfg, { strictByok: false });
    assert.equal(fromEnv.config.model, 'gemini-4-hydrogen');

    // Optional strictByok mode ignores server .env keys unless browser BYOK key is passed
    assert.throws(
      () => createModelProvider(geminiCfg, { strictByok: true }),
      /BYOK API key is required/
    );

    const withUserKey = createModelProvider(geminiCfg, {
      strictByok: true,
      byokApiKey: 'test-user-supplied-gemini-value',
    });
    assert.equal(withUserKey.config.model, 'gemini-4-hydrogen');

    process.env.ANTHROPIC_API_KEY = 'test-dummy-anthropic-value';
    const anthropicCfg: ModelEndpointConfig = {
      id: 'test-ant',
      label: 'Test Anthropic',
      provider: 'anthropic',
      model: 'claude-sonnet-4-20250514',
      baseUrl: 'https://api.anthropic.com',
      apiKeySlot: 'ANTHROPIC_API_KEY',
      inputCostPerMillion: 3.0,
      outputCostPerMillion: 15.0,
      maxContextTokens: 200000,
    };
    assert.throws(
      () => createModelProvider(anthropicCfg, { strictByok: true }),
      /BYOK API key is required for Anthropic/
    );

    process.env.OPENAI_API_KEY = 'test-dummy-openai-value';
    const openaiCfg: ModelEndpointConfig = {
      id: 'test-oai',
      label: 'Test OpenAI',
      provider: 'openai-compatible',
      model: 'gpt-4o',
      baseUrl: 'https://api.openai.com/v1',
      apiKeySlot: 'OPENAI_API_KEY',
      inputCostPerMillion: 2.5,
      outputCostPerMillion: 10.0,
      maxContextTokens: 128000,
    };
    assert.throws(
      () => createModelProvider(openaiCfg, { strictByok: true }),
      /BYOK API key is required/
    );

    assert.equal(maskApiKey('tok-sample1234567890'), 'tok-••••7890');
    assert.equal(maskApiKey(''), 'Not configured');
  } finally {
    if (prevGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = prevGeminiKey;
    }
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OPENAI_API_KEY;
  }
});

test('Security hygiene: rejects placeholder env keys, redacts leaked tokens, and blocks SSRF endpoints', () => {
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'YOUR_API_KEY_HERE';
  try {
    assert.equal(isPlaceholderSecret('YOUR_API_KEY_HERE'), true);
    assert.equal(isPlaceholderSecret('YOUR_OPENAI_API_KEY_HERE'), true);
    assert.equal(isPlaceholderSecret('actual-non-placeholder-token'), false);
    assert.equal(getConfiguredKeyStatus().GEMINI_API_KEY, false);
  } finally {
    if (prevGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = prevGeminiKey;
    }
  }

  const scrubbed = redactSecrets('Authorization: Bearer super_secret_token_987654321 failed');
  assert.equal(scrubbed.includes('super_secret_token_987654321'), false);
  assert.ok(scrubbed.includes('[REDACTED]'));

  const prevNodeEnv = process.env.NODE_ENV;
  const prevAllowLocal = process.env.ALLOW_LOCAL_MODEL_ENDPOINTS;
  try {
    // Local dev mode allows loopback Ollama/LM Studio endpoints out of the box
    process.env.NODE_ENV = 'development';
    delete process.env.ALLOW_LOCAL_MODEL_ENDPOINTS;
    assert.equal(validateEndpointUrl('http://localhost:11434/v1').port, '11434');
    assert.equal(validateEndpointUrl('http://127.0.0.1:1234/v1').port, '1234');

    // Production hosting blocks loopback/private/IPv6-mapped endpoints unless explicitly opted in
    process.env.NODE_ENV = 'production';
    assert.throws(() => validateEndpointUrl('https://[::1]/v1'), /ALLOW_LOCAL_MODEL_ENDPOINTS/);
    assert.throws(() => validateEndpointUrl('https://[::ffff:127.0.0.1]/v1'), /ALLOW_LOCAL_MODEL_ENDPOINTS/);
    assert.throws(() => validateEndpointUrl('https://100.64.0.10/v1'), /ALLOW_LOCAL_MODEL_ENDPOINTS/);
    assert.throws(() => validateEndpointUrl('https://169.254.169.254/latest'), /Blocked metadata/);
    assert.throws(() => validateEndpointUrl('https://[fe80::1]/v1'), /Blocked metadata/);
    assert.equal(validateEndpointUrl('https://api.openai.com/v1').hostname, 'api.openai.com');
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevAllowLocal === undefined) delete process.env.ALLOW_LOCAL_MODEL_ENDPOINTS;
    else process.env.ALLOW_LOCAL_MODEL_ENDPOINTS = prevAllowLocal;
  }

  const offlineRoute = classifyTaskRouteOffline('Refactor pricing across all files', 'auto');
  assert.equal(offlineRoute.selectedMode, 'freehand');
});

test('CLI subscription providers resolve cleanly without BYOK keys and detectCliSubscriptions returns safe booleans', async () => {
  const codexCfg: ModelEndpointConfig = {
    id: 'codex-cli-subscription',
    label: 'Codex CLI',
    provider: 'codex-cli',
    model: 'subscription-default',
    apiKeySlot: 'USER_SUBSCRIPTION',
    inputCostPerMillion: 0,
    outputCostPerMillion: 0,
    maxContextTokens: 128000,
  };
  assert.equal(isCliSubscriptionProvider('codex-cli'), true);
  assert.equal(isCliSubscriptionProvider('claude-cli'), true);
  assert.equal(isCliSubscriptionProvider('gemini-cli'), true);
  assert.equal(isCliSubscriptionProvider('gemini'), false);
  assert.equal(getModelAuthMode(codexCfg), 'cli_subscription');

  const provider = createModelProvider(codexCfg, { strictByok: true });
  assert.equal(provider.config.provider, 'codex-cli');

  const statuses = await detectCliSubscriptions();
  assert.equal(statuses.length, 3);
  for (const s of statuses) {
    assert.equal(typeof s.installed, 'boolean');
    assert.equal(typeof s.sessionDetected, 'boolean');
  }
});

