import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { CheckpointManager } from './checkpoints.js';
import { evaluatePreCommandHook } from './permissions.js';
import { loadRepositoryContext } from './repoContext.js';
import type { RepositoryContextPayload, SandboxFileEntry } from './types.js';

const STARTER_FILES: Record<string, string> = {
  'package.json': JSON.stringify(
    {
      name: 'sandbox-order-engine',
      version: '1.0.0',
      type: 'module',
      scripts: {
        test: 'node --test tests/*.test.mjs',
      },
    },
    null,
    2
  ) + '\n',

  'README.md': `# Order Pricing Sandbox

Sample Node.js workspace inside \`SANDBOX_DIR\` for testing FreeHand Mode, Structured Mode, and automatic escalation.

Run tests:
\`\`\`bash
npm test
\`\`\`
`,

  'src/pricing.mjs': `/**
 * Calculates subtotal, discount, and tax for a cart of items.
 * @param {Array<{ sku: string, unitPrice: number, qty: number }>} items
 * @param {{ couponCode?: string, taxRate?: number }} options
 */
export function calculateOrderTotal(items, options = {}) {
  if (!Array.isArray(items)) {
    throw new TypeError('items must be an array');
  }

  const subtotal = items.reduce((sum, item) => {
    if (item.qty < 0 || item.unitPrice < 0) {
      throw new RangeError('qty and unitPrice must be non-negative');
    }
    return sum + item.unitPrice * item.qty;
  }, 0);

  let discount = 0;
  if (options.couponCode === 'SAVE10') {
    discount = subtotal * 0.1;
  }

  const taxable = Math.max(0, subtotal - discount);
  const taxRate = options.taxRate ?? 0.08;
  const tax = taxable * taxRate;

  return {
    subtotal: roundCents(subtotal),
    discount: roundCents(discount),
    tax: roundCents(tax),
    total: roundCents(taxable + tax),
  };
}

export function roundCents(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
`,

  'src/inventory.mjs': `/**
 * Simple in-memory SKU reservation ledger.
 */
export class InventoryLedger {
  constructor(initialStock = {}) {
    this.stock = new Map(Object.entries(initialStock));
  }

  available(sku) {
    return this.stock.get(sku) ?? 0;
  }

  reserve(sku, qty) {
    if (!Number.isInteger(qty) || qty <= 0) {
      throw new RangeError('qty must be a positive integer');
    }
    const current = this.available(sku);
    if (current < qty) {
      throw new Error(\`Insufficient stock for \${sku}: requested \${qty}, available \${current}\`);
    }
    this.stock.set(sku, current - qty);
    return current - qty;
  }
}
`,

  'tests/pricing.test.mjs': `import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateOrderTotal } from '../src/pricing.mjs';
import { InventoryLedger } from '../src/inventory.mjs';

test('calculates order total with SAVE10 coupon', () => {
  const result = calculateOrderTotal(
    [{ sku: 'WIDGET-1', unitPrice: 25, qty: 2 }],
    { couponCode: 'SAVE10', taxRate: 0.1 }
  );
  assert.deepEqual(result, {
    subtotal: 50,
    discount: 5,
    tax: 4.5,
    total: 49.5,
  });
});

test('reserves inventory when stock is sufficient', () => {
  const ledger = new InventoryLedger({ 'WIDGET-1': 5 });
  assert.equal(ledger.reserve('WIDGET-1', 2), 3);
  assert.equal(ledger.available('WIDGET-1'), 3);
});
`,

  'history.md': `# Agent Working Memory

Use this file in FreeHand Mode to track discoveries, completed edits, test results, and pruned context across turns.

## Workspace Baseline
- Project: \`sandbox-order-engine\` (ESM Node.js + \`node --test\`)
- Key modules: \`src/pricing.mjs\`, \`src/inventory.mjs\`
- Test suite: \`tests/pricing.test.mjs\`
`,

  'HARNESS.md': `# Repository Rules & Agent Guidelines

- Runtime: Node.js ESM (\`.mjs\`) with zero external runtime dependencies.
- Verification: Always run \`npm test\` (\`node --test tests/*.test.mjs\`) after editing source or test files.
- Code style: Validate numeric inputs with \`RangeError\` / \`TypeError\` and keep currency math rounded via \`roundCents\`.
- Safety: Never commit secrets or modify files outside the workspace root.
`,
};

const DESTRUCTIVE_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|--recursive\s+--force)\b/i, reason: 'Recursive forced deletion (rm -rf) is blocked in Structured Mode' },
  { pattern: /\brm\s+-[a-zA-Z]*\s+\/($|\s)/, reason: 'Root directory deletion is blocked' },
  { pattern: /\b(mkfs|fdisk|parted|dd\s+if=|wipefs)\b/i, reason: 'Disk/filesystem formatting commands are blocked' },
  { pattern: /\bchmod\s+(-R\s+)?777\b/i, reason: 'Permissive chmod 777 is blocked by safety guardrails' },
  { pattern: /\bgit\s+(reset\s+--hard|clean\s+-[a-zA-Z]*f|push\s+--force|push\s+-f)\b/i, reason: 'Destructive git history/workspace reset is blocked in Structured Mode' },
  { pattern: /(curl|wget)\s+[^|]+\|\s*(sh|bash|zsh)\b/i, reason: 'Piping remote scripts directly to shell is blocked' },
  { pattern: /:\(\)\s*\{\s*:\|:\s*&\s*\};:/, reason: 'Fork bomb pattern detected and blocked' },
  { pattern: />\s*\/dev\/(sd|nvme|hd|null\s*<\s*\/)/i, reason: 'Direct device write blocked' },
];

const SENSITIVE_ENV_KEYS = new Set([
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
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
]);

export class SandboxWorkspace {
  public readonly rootDir: string;
  public readonly checkpoints: CheckpointManager;

  constructor(sandboxDir: string) {
    this.rootDir = path.resolve(sandboxDir);
    this.checkpoints = new CheckpointManager(
      this.rootDir,
      (rel) => this.resolveSafePath(rel),
      () => this.snapshotTextFiles(),
      () => this.listFiles()
    );
    this.ensureInitialized();
  }

  loadRepoContext(): RepositoryContextPayload {
    return loadRepositoryContext(this.rootDir, (rel) => this.resolveSafePath(rel));
  }

  ensureInitialized(): void {
    if (!fs.existsSync(this.rootDir)) {
      fs.mkdirSync(this.rootDir, { recursive: true });
    }
    const entries = fs.readdirSync(this.rootDir);
    if (entries.length === 0) {
      this.seedStarterFiles();
    } else if (!fs.existsSync(path.join(this.rootDir, 'history.md'))) {
      fs.writeFileSync(
        path.join(this.rootDir, 'history.md'),
        STARTER_FILES['history.md'],
        'utf8'
      );
    }
  }

  seedStarterFiles(): void {
    for (const [relPath, content] of Object.entries(STARTER_FILES)) {
      const target = this.resolveSafePath(relPath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content, 'utf8');
    }
  }

  resetToStarter(): void {
    if (fs.existsSync(this.rootDir)) {
      for (const entry of fs.readdirSync(this.rootDir)) {
        fs.rmSync(path.join(this.rootDir, entry), {
          recursive: true,
          force: true,
        });
      }
    }
    this.seedStarterFiles();
  }

  resolveSafePath(relativePath: string): string {
    const cleaned = relativePath.trim().replace(/^\/+/, '');
    if (cleaned.includes('\0')) {
      throw new Error('Invalid null byte in path');
    }
    const baseWithSep = this.rootDir.endsWith(path.sep)
      ? this.rootDir
      : this.rootDir + path.sep;
    const resolved = path.resolve(this.rootDir, cleaned || '.');
    if (resolved !== this.rootDir && !resolved.startsWith(baseWithSep)) {
      throw new Error(`Path traversal blocked: "${relativePath}" escapes SANDBOX_DIR`);
    }

    // Verify existing ancestor realpath does not escape via symlink
    let checkPath = resolved;
    while (!fs.existsSync(checkPath)) {
      const parent = path.dirname(checkPath);
      if (parent === checkPath) break;
      checkPath = parent;
    }
    if (fs.existsSync(checkPath) && fs.existsSync(this.rootDir)) {
      const realRoot = fs.realpathSync(this.rootDir);
      const realCheck = fs.realpathSync(checkPath);
      const realRootWithSep = realRoot.endsWith(path.sep)
        ? realRoot
        : realRoot + path.sep;
      if (realCheck !== realRoot && !realCheck.startsWith(realRootWithSep)) {
        throw new Error(`Symlink escape blocked for "${relativePath}"`);
      }
    }

    return resolved;
  }

  listFiles(): SandboxFileEntry[] {
    const results: SandboxFileEntry[] = [];
    const walk = (dir: string) => {
      const items = fs.readdirSync(dir, { withFileTypes: true });
      items.sort((a, b) => a.name.localeCompare(b.name));
      for (const item of items) {
        if (item.name === 'node_modules' || item.name === '.git' || item.name === '.harness') continue;
        const full = path.join(dir, item.name);
        const rel = path.relative(this.rootDir, full).replace(/\\/g, '/');
        if (item.isDirectory()) {
          results.push({ path: rel, size: 0, isDirectory: true });
          walk(full);
        } else if (item.isFile()) {
          const stat = fs.statSync(full);
          results.push({ path: rel, size: stat.size, isDirectory: false });
        }
      }
    };
    walk(this.rootDir);
    return results;
  }

  snapshotTextFiles(): Map<string, string> {
    const snapshot = new Map<string, string>();
    for (const entry of this.listFiles()) {
      if (entry.isDirectory || entry.size > 256_000) continue;
      const full = this.resolveSafePath(entry.path);
      try {
        snapshot.set(entry.path, fs.readFileSync(full, 'utf8'));
      } catch {
        // Ignore unreadable binary files
      }
    }
    return snapshot;
  }

  computeDiffSince(baseline: Map<string, string>): string {
    const current = this.snapshotTextFiles();
    const allPaths = new Set([...baseline.keys(), ...current.keys()]);
    const sorted = [...allPaths].sort();
    const chunks: string[] = [];

    for (const filePath of sorted) {
      if (filePath === 'history.md') continue;
      const before = baseline.get(filePath);
      const after = current.get(filePath);
      if (before === after) continue;

      if (before === undefined && after !== undefined) {
        chunks.push(`+++ NEW FILE: ${filePath}\n${formatAddedLines(after)}`);
      } else if (before !== undefined && after === undefined) {
        chunks.push(`--- DELETED FILE: ${filePath}`);
      } else if (before !== undefined && after !== undefined) {
        chunks.push(formatSimpleLineDiff(filePath, before, after));
      }
    }

    return chunks.length > 0 ? chunks.join('\n\n') : '(No file modifications)';
  }

  readFile(relPath: string, startLine?: number, endLine?: number): string {
    const full = this.resolveSafePath(relPath);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      throw new Error(`File not found: ${relPath}`);
    }
    const content = fs.readFileSync(full, 'utf8');
    if (startLine === undefined && endLine === undefined) {
      return content;
    }
    const lines = content.split('\n');
    const start = Math.max(1, startLine ?? 1);
    const end = Math.min(lines.length, endLine ?? lines.length);
    return lines
      .slice(start - 1, end)
      .map((line, idx) => `${start + idx}: ${line}`)
      .join('\n');
  }

  writeHistory(content: string): void {
    const full = this.resolveSafePath('history.md');
    fs.writeFileSync(full, content, 'utf8');
  }

  readHistory(): string {
    const full = this.resolveSafePath('history.md');
    if (!fs.existsSync(full)) return '';
    return fs.readFileSync(full, 'utf8');
  }

  applyDiff(relPath: string, search: string, replace: string): string {
    const full = this.resolveSafePath(relPath);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      throw new Error(`Cannot apply diff: file "${relPath}" does not exist.`);
    }
    const original = fs.readFileSync(full, 'utf8');
    const firstIdx = original.indexOf(search);
    if (firstIdx === -1) {
      throw new Error(
        `Diff search block not found in "${relPath}". Read the file first and match exact lines.`
      );
    }
    const secondIdx = original.indexOf(search, firstIdx + search.length);
    if (secondIdx !== -1) {
      throw new Error(
        `Diff search block matched multiple locations in "${relPath}". Provide more surrounding context lines.`
      );
    }
    const updated =
      original.slice(0, firstIdx) + replace + original.slice(firstIdx + search.length);
    fs.writeFileSync(full, updated, 'utf8');
    return `Applied diff to ${relPath} (${search.split('\n').length} lines -> ${replace.split('\n').length} lines).`;
  }

  grepSearch(pattern: string, globSubstr?: string): string {
    if (!pattern) throw new Error('grep_search requires a non-empty pattern');
    let regex: RegExp;
    try {
      regex = new RegExp(pattern, 'i');
    } catch {
      regex = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    }
    const matches: string[] = [];
    for (const entry of this.listFiles()) {
      if (entry.isDirectory) continue;
      if (globSubstr && !entry.path.includes(globSubstr.replace(/\*/g, ''))) {
        continue;
      }
      const full = this.resolveSafePath(entry.path);
      const lines = fs.readFileSync(full, 'utf8').split('\n');
      lines.forEach((line, idx) => {
        if (regex.test(line) && matches.length < 80) {
          matches.push(`${entry.path}:${idx + 1}: ${line.trimEnd()}`);
        }
      });
    }
    return matches.length > 0 ? matches.join('\n') : 'No matches found.';
  }

  checkDestructiveCommand(command: string): string | null {
    const pre = evaluatePreCommandHook(command);
    if (!pre.allowed) {
      return pre.reason || 'Command blocked by pre-command hook.';
    }
    for (const rule of DESTRUCTIVE_PATTERNS) {
      if (rule.pattern.test(command)) {
        return rule.reason;
      }
    }
    // Block escaping SANDBOX_DIR via explicit parent traversal to root system dirs
    if (/\bcd\s+\/($|\s|etc|usr|var|bin|sbin|root|home)\b/.test(command)) {
      return 'Navigating to system directories outside SANDBOX_DIR is blocked';
    }
    return null;
  }

  async runBash(
    command: string,
    timeoutSeconds: number,
    options: { guarded?: boolean } = {}
  ): Promise<{ exitCode: number; stdout: string; stderr: string; timedOut: boolean; blockedReason?: string }> {
    if (options.guarded) {
      const blocked = this.checkDestructiveCommand(command);
      if (blocked) {
        return {
          exitCode: 126,
          stdout: '',
          stderr: `SAFETY_BLOCK: ${blocked}`,
          timedOut: false,
          blockedReason: blocked,
        };
      }
    }

    const clampedTimeoutSec = Math.max(1, Math.min(120, Math.round(timeoutSeconds || 20)));
    const cleanEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined && !SENSITIVE_ENV_KEYS.has(k)) {
        cleanEnv[k] = v;
      }
    }
    cleanEnv.SANDBOX_DIR = this.rootDir;

    return new Promise((resolve) => {
      const child = spawn('bash', ['-lc', command], {
        cwd: this.rootDir,
        env: cleanEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      let timedOut = false;
      const MAX_BYTES = 24_000;

      child.stdout.on('data', (chunk: Buffer) => {
        if (stdout.length < MAX_BYTES) {
          stdout += chunk.toString('utf8');
        }
      });
      child.stderr.on('data', (chunk: Buffer) => {
        if (stderr.length < MAX_BYTES) {
          stderr += chunk.toString('utf8');
        }
      });

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 1500).unref();
      }, clampedTimeoutSec * 1000);

      child.on('error', (err) => {
        clearTimeout(timer);
        resolve({
          exitCode: 1,
          stdout,
          stderr: `${stderr}\n${err.message}`.trim(),
          timedOut,
        });
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({
          exitCode: code ?? (timedOut ? 124 : 1),
          stdout: stdout.slice(0, MAX_BYTES),
          stderr: (timedOut ? `${stderr}\nCommand timed out after ${clampedTimeoutSec}s.` : stderr).slice(0, MAX_BYTES),
          timedOut,
        });
      });
    });
  }
}

function formatAddedLines(content: string): string {
  return content
    .split('\n')
    .slice(0, 60)
    .map((line) => `+ ${line}`)
    .join('\n');
}

function formatSimpleLineDiff(filePath: string, before: string, after: string): string {
  const beforeLines = before.split('\n');
  const afterLines = after.split('\n');
  const out: string[] = [`--- a/${filePath}`, `+++ b/${filePath}`];
  const maxLen = Math.max(beforeLines.length, afterLines.length);

  for (let i = 0; i < maxLen; i++) {
    const b = beforeLines[i];
    const a = afterLines[i];
    if (b === a) continue;
    if (b !== undefined) out.push(`- ${i + 1}: ${b}`);
    if (a !== undefined) out.push(`+ ${i + 1}: ${a}`);
  }
  return out.slice(0, 120).join('\n');
}

export function normalizeErrorSignature(rawError: string): string {
  const firstMeaningful =
    rawError
      .split('\n')
      .map((l) => l.trim())
      .find((l) => /(error|fail|exception|syntaxerror|typeerror|referenceerror|assertionerror|safety_block)/i.test(l)) ||
    rawError.split('\n').map((l) => l.trim()).find(Boolean) ||
    'unknown_error';

  return firstMeaningful
    .replace(/:\d+:\d+/g, ':<line>:<col>')
    .replace(/\bline \d+\b/gi, 'line <n>')
    .replace(/\d+ms/g, '<ms>')
    .slice(0, 160);
}
