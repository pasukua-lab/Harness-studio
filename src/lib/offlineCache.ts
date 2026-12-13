import type {
  RoutingDecision,
  RoutingPreference,
  SandboxFileEntry,
  ServerConfigPayload,
} from '../types/ui';

const OFFLINE_CACHE_KEY = 'harness_studio_offline_cache_v1';

export interface OfflineWorkspaceCache {
  config?: ServerConfigPayload;
  files?: SandboxFileEntry[];
  history?: string;
  fileContents?: Record<string, string>;
}

export const OFFLINE_DEFAULT_CONFIG: ServerConfigPayload = {
  sandboxDir: './sandbox (offline cache)',
  maxRetries: 2,
  freehandMaxSteps: 14,
  structuredMaxSteps: 12,
  compactionThresholdTokens: 5500,
  strictByok: false,
  repoContext: [
    {
      filename: 'HARNESS.md',
      charCount: 280,
      preview: 'Runtime: Node.js ESM (.mjs) · Always run npm test after editing.',
    },
  ],
  checkpoints: [],
  keyStatus: {
    GEMINI_API_KEY: false,
    OPENAI_API_KEY: false,
    ANTHROPIC_API_KEY: false,
    CUSTOM_LLM_API_KEY: false,
    USER_SUBSCRIPTION: true,
    NONE: true,
  },
  cliSessions: [],
  presets: [
    {
      id: 'local-ollama-qwen',
      label: 'Offline Ollama (qwen2.5-coder:14b · localhost:11434)',
      provider: 'openai-compatible',
      model: 'qwen2.5-coder:14b',
      baseUrl: 'http://localhost:11434/v1',
      apiKeySlot: 'NONE',
      inputCostPerMillion: 0,
      outputCostPerMillion: 0,
      maxContextTokens: 32768,
    },
    {
      id: 'local-ollama-small',
      label: 'Offline Ollama Fast (qwen2.5-coder:7b · localhost:11434)',
      provider: 'openai-compatible',
      model: 'qwen2.5-coder:7b',
      baseUrl: 'http://localhost:11434/v1',
      apiKeySlot: 'NONE',
      inputCostPerMillion: 0,
      outputCostPerMillion: 0,
      maxContextTokens: 32768,
    },
    {
      id: 'local-lm-studio',
      label: 'Offline LM Studio (localhost:1234)',
      provider: 'openai-compatible',
      model: 'local-model',
      baseUrl: 'http://localhost:1234/v1',
      apiKeySlot: 'NONE',
      inputCostPerMillion: 0,
      outputCostPerMillion: 0,
      maxContextTokens: 32768,
    },
    {
      id: 'gemini-4-hydrogen-frontier',
      label: 'Gemini 4 Hydrogen (Default Frontier)',
      provider: 'gemini',
      model: 'gemini-4-hydrogen',
      apiKeySlot: 'GEMINI_API_KEY',
      inputCostPerMillion: 0.15,
      outputCostPerMillion: 0.6,
      maxContextTokens: 128000,
    },
    {
      id: 'anthropic-claude-sonnet',
      label: 'Anthropic Claude Sonnet (ANTHROPIC_API_KEY)',
      provider: 'anthropic',
      model: 'claude-sonnet-4-20250514',
      baseUrl: 'https://api.anthropic.com',
      apiKeySlot: 'ANTHROPIC_API_KEY',
      inputCostPerMillion: 3.0,
      outputCostPerMillion: 15.0,
      maxContextTokens: 200000,
    },
  ],
  frontierModel: {
    id: 'local-ollama-qwen',
    label: 'Offline Ollama (qwen2.5-coder:14b · localhost:11434)',
    provider: 'openai-compatible',
    model: 'qwen2.5-coder:14b',
    baseUrl: 'http://localhost:11434/v1',
    apiKeySlot: 'NONE',
    inputCostPerMillion: 0,
    outputCostPerMillion: 0,
    maxContextTokens: 32768,
  },
  structuredModel: {
    id: 'local-ollama-small',
    label: 'Offline Ollama Fast (qwen2.5-coder:7b · localhost:11434)',
    provider: 'openai-compatible',
    model: 'qwen2.5-coder:7b',
    baseUrl: 'http://localhost:11434/v1',
    apiKeySlot: 'NONE',
    inputCostPerMillion: 0,
    outputCostPerMillion: 0,
    maxContextTokens: 32768,
  },
  prompts: {
    freehandWordCount: 156,
    freehandPrompt:
      'You operate inside SANDBOX_DIR with a single `bash` tool (`timeout_seconds`) and editable `history.md` context memory.',
    structuredPrompt:
      '5-step workflow (Locate -> Plan -> Patch -> Verify -> Report) with read_file, apply_diff, grep_search, run_tests, and guarded bash.',
  },
};

export const OFFLINE_DEFAULT_FILES: SandboxFileEntry[] = [
  { path: 'HARNESS.md', size: 280, isDirectory: false },
  { path: 'history.md', size: 220, isDirectory: false },
  { path: 'package.json', size: 150, isDirectory: false },
  { path: 'src', size: 0, isDirectory: true },
  { path: 'src/pricing.mjs', size: 420, isDirectory: false },
  { path: 'tests', size: 0, isDirectory: true },
  { path: 'tests/pricing.test.mjs', size: 320, isDirectory: false },
];

export const OFFLINE_DEFAULT_HISTORY = `# Agent Working Memory (Offline Cache)

Use this file in FreeHand Mode to track discoveries, completed edits, test results, and pruned context across turns.
`;

export const OFFLINE_DEFAULT_FILE_CONTENTS: Record<string, string> = {
  'HARNESS.md': `# Repository Rules & Agent Guidelines

- Runtime: Node.js ESM (.mjs) with zero external runtime dependencies.
- Verification: Always run \`npm test\` after editing source or test files.
- Code style: Validate numeric inputs and keep currency math rounded via \`roundCents\`.
`,
  'history.md': OFFLINE_DEFAULT_HISTORY,
  'package.json':
    '{\n  "name": "sandbox-order-engine",\n  "version": "1.0.0",\n  "type": "module",\n  "scripts": {\n    "test": "node --test tests/*.test.mjs"\n  }\n}\n',
  'src/pricing.mjs':
    'export function calculateOrderTotal(items, options = {}) {\n  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);\n  const discount = options.couponCode === "SAVE10" ? subtotal * 0.1 : 0;\n  const taxable = Math.max(0, subtotal - discount);\n  const tax = taxable * (options.taxRate ?? 0.08);\n  return { subtotal, discount, tax, total: taxable + tax };\n}\n',
  'tests/pricing.test.mjs':
    'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { calculateOrderTotal } from "../src/pricing.mjs";\n\ntest("calculates SAVE10 discount", () => {\n  const r = calculateOrderTotal([{ sku: "W1", unitPrice: 25, qty: 2 }], { couponCode: "SAVE10", taxRate: 0.1 });\n  assert.equal(r.total, 49.5);\n});\n',
};

export function loadOfflineCache(): OfflineWorkspaceCache {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as OfflineWorkspaceCache;
  } catch {
    return {};
  }
}

export function saveOfflineCache(patch: Partial<OfflineWorkspaceCache>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const current = loadOfflineCache();
    const merged: OfflineWorkspaceCache = {
      ...current,
      ...patch,
      fileContents: {
        ...(current.fileContents ?? {}),
        ...(patch.fileContents ?? {}),
      },
    };
    window.localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
}

const FREEHAND_SIGNALS = [
  { pattern: /\b(refactor|redesign|architect|reorganize|migrate|rewrite)\b/i, label: 'multi-file refactor / architecture', weight: 3 },
  { pattern: /\b(across|all files|multiple files|entire|codebase|cross-cutting)\b/i, label: 'cross-module scope', weight: 3 },
  { pattern: /\b(investigate|explore|diagnose|root cause|mystery|flaky|intermittent|debug)\b/i, label: 'open-ended debugging / exploration', weight: 2 },
];

const STRUCTURED_SIGNALS = [
  { pattern: /\b(unit test|add test|write test|test case|tests for)\b/i, label: 'unit test authoring', weight: 3 },
  { pattern: /\b(single file|scoped|typo|docstring|jsdoc|comment|rename|format)\b/i, label: 'scoped edit / routine maintenance', weight: 3 },
  { pattern: /\b(coupon|tax|discount|round|validation|edge case)\b/i, label: 'bounded logic update', weight: 1 },
];

export function classifyTaskRouteOffline(
  task: string,
  preference: RoutingPreference = 'auto'
): RoutingDecision {
  if (preference === 'freehand') {
    return {
      selectedMode: 'freehand',
      preference,
      confidence: 1,
      reason: 'Manually pinned to FreeHand Mode (Frontier).',
      matchedSignals: ['manual override: freehand'],
    };
  }
  if (preference === 'structured') {
    return {
      selectedMode: 'structured',
      preference,
      confidence: 1,
      reason: 'Manually pinned to Structured Mode (Mid/Small).',
      matchedSignals: ['manual override: structured'],
    };
  }

  let freehandScore = 0;
  let structuredScore = 0;
  const matchedSignals: string[] = [];

  for (const sig of FREEHAND_SIGNALS) {
    if (sig.pattern.test(task)) {
      freehandScore += sig.weight;
      matchedSignals.push(`frontier: ${sig.label}`);
    }
  }
  for (const sig of STRUCTURED_SIGNALS) {
    if (sig.pattern.test(task)) {
      structuredScore += sig.weight;
      matchedSignals.push(`structured: ${sig.label}`);
    }
  }
  if (task.length > 260) {
    freehandScore += 2;
    matchedSignals.push('frontier: high prompt complexity');
  }

  const selectedMode = freehandScore > structuredScore ? 'freehand' : 'structured';
  const total = Math.max(1, freehandScore + structuredScore);
  const confidence = Number(
    Math.min(0.98, Math.max(0.55, Math.abs(freehandScore - structuredScore) / total + 0.5)).toFixed(2)
  );

  return {
    selectedMode,
    preference,
    confidence,
    reason:
      selectedMode === 'freehand'
        ? 'Routed to FreeHand Mode offline based on multi-file or open-ended debugging signals.'
        : 'Routed to Structured Mode offline for scoped edits or unit tests.',
    matchedSignals:
      matchedSignals.length > 0 ? matchedSignals : ['offline heuristic: scoped structured execution'],
  };
}
