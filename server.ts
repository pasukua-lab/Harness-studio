import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  getConfiguredKeyStatus,
  loadHarnessConfig,
  MODEL_PRESETS,
  sanitizeModelConfig,
} from './src/harness/config.js';
import { buildFreeHandSystemPrompt, STRUCTURED_SYSTEM_PROMPT } from './src/harness/prompts.js';
import { detectCliSubscriptions } from './src/harness/providers/cliSubscription.js';
import { classifyTaskRoute, runHybridTask } from './src/harness/router.js';
import { SandboxWorkspace } from './src/harness/sandbox.js';
import { redactSecrets } from './src/harness/security.js';
import type {
  ModelEndpointConfig,
  PermissionMode,
  RoutingPreference,
} from './src/harness/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function isStrictByokActive(): boolean {
  if (process.env.STRICT_BYOK === 'true') return true;
  if (process.env.NODE_ENV === 'production' && process.env.STRICT_BYOK !== 'false') {
    return true;
  }
  return false;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '1mb' }));

  const config = loadHarnessConfig();
  const sandbox = new SandboxWorkspace(config.sandboxDir);

  const pendingApprovals = new Map<string, (approved: boolean) => void>();

  app.get('/api/config', async (_req, res) => {
    const currentConfig = loadHarnessConfig();
    const repoContext = sandbox.loadRepoContext();
    const freehandPrompt = buildFreeHandSystemPrompt(
      currentConfig.sandboxDir,
      '',
      repoContext.combinedMarkdown
    );
    const freehandWordCount = freehandPrompt.trim().split(/\s+/).length;
    const cliSessions = await detectCliSubscriptions();

    res.json({
      sandboxDir: currentConfig.sandboxDir,
      maxRetries: currentConfig.maxRetries,
      freehandMaxSteps: currentConfig.freehandMaxSteps,
      structuredMaxSteps: currentConfig.structuredMaxSteps,
      compactionThresholdTokens: currentConfig.compactionThresholdTokens,
      frontierModel: currentConfig.frontierModel,
      structuredModel: currentConfig.structuredModel,
      presets: MODEL_PRESETS,
      keyStatus: getConfiguredKeyStatus(),
      cliSessions,
      strictByok: isStrictByokActive(),
      repoContext: repoContext.sources,
      checkpoints: sandbox.checkpoints.listCheckpoints(),
      prompts: {
        freehandWordCount,
        freehandPrompt,
        structuredPrompt: STRUCTURED_SYSTEM_PROMPT,
      },
    });
  });

  app.get('/api/auth/cli-status', async (_req, res) => {
    const cliSessions = await detectCliSubscriptions();
    res.json({ cliSessions });
  });

  app.get('/api/providers/local-status', async (_req, res) => {
    const allowLocalProbe =
      process.env.ALLOW_LOCAL_MODEL_ENDPOINTS === 'true' ||
      (process.env.NODE_ENV !== 'production' &&
        process.env.ALLOW_LOCAL_MODEL_ENDPOINTS !== 'false');

    if (!allowLocalProbe) {
      res.json({ localEndpoints: [] });
      return;
    }

    const targets = [
      {
        id: 'ollama',
        label: 'Ollama',
        baseUrl: 'http://localhost:11434/v1',
        probeUrl: 'http://127.0.0.1:11434/api/tags',
        parseModels: (data: unknown): string[] => {
          const models = (data as { models?: Array<{ name?: string }> })?.models;
          return Array.isArray(models)
            ? models.map((m) => m.name).filter((n): n is string => Boolean(n)).slice(0, 12)
            : [];
        },
      },
      {
        id: 'lm-studio',
        label: 'LM Studio',
        baseUrl: 'http://localhost:1234/v1',
        probeUrl: 'http://127.0.0.1:1234/v1/models',
        parseModels: (data: unknown): string[] => {
          const items = (data as { data?: Array<{ id?: string }> })?.data;
          return Array.isArray(items)
            ? items.map((m) => m.id).filter((n): n is string => Boolean(n)).slice(0, 12)
            : [];
        },
      },
      {
        id: 'llama-cpp',
        label: 'llama.cpp Server',
        baseUrl: 'http://localhost:8080/v1',
        probeUrl: 'http://127.0.0.1:8080/v1/models',
        parseModels: (data: unknown): string[] => {
          const items = (data as { data?: Array<{ id?: string }> })?.data;
          return Array.isArray(items)
            ? items.map((m) => m.id).filter((n): n is string => Boolean(n)).slice(0, 12)
            : [];
        },
      },
    ];

    const localEndpoints = await Promise.all(
      targets.map(async (t) => {
        try {
          const r = await fetch(t.probeUrl, {
            signal: AbortSignal.timeout(750),
          });
          if (!r.ok) {
            return { id: t.id, label: t.label, baseUrl: t.baseUrl, available: false, models: [] };
          }
          const json = (await r.json()) as unknown;
          return {
            id: t.id,
            label: t.label,
            baseUrl: t.baseUrl,
            available: true,
            models: t.parseModels(json),
          };
        } catch {
          return { id: t.id, label: t.label, baseUrl: t.baseUrl, available: false, models: [] };
        }
      })
    );

    res.json({ localEndpoints });
  });

  app.post('/api/route/preview', (req, res) => {
    const task = typeof req.body?.task === 'string' ? req.body.task : '';
    const prefRaw = req.body?.preference;
    const preference: RoutingPreference =
      prefRaw === 'freehand' || prefRaw === 'structured' ? prefRaw : 'auto';
    const decision = classifyTaskRoute(task, preference);
    res.json(decision);
  });

  app.get('/api/sandbox/files', (_req, res) => {
    try {
      sandbox.ensureInitialized();
      res.json({
        rootDir: sandbox.rootDir,
        files: sandbox.listFiles(),
        history: sandbox.readHistory(),
        repoContext: sandbox.loadRepoContext().sources,
        checkpoints: sandbox.checkpoints.listCheckpoints(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to list sandbox files',
      });
    }
  });

  app.get('/api/sandbox/file', (req, res) => {
    const relPath = typeof req.query.path === 'string' ? req.query.path : '';
    if (!relPath) {
      res.status(400).json({ error: 'Missing path query parameter' });
      return;
    }
    try {
      const content = sandbox.readFile(relPath);
      res.json({ path: relPath, content });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to read file',
      });
    }
  });

  app.put('/api/sandbox/history', (req, res) => {
    const content = typeof req.body?.content === 'string' ? req.body.content : null;
    if (content === null) {
      res.status(400).json({ error: 'Missing string content in request body' });
      return;
    }
    try {
      sandbox.writeHistory(content);
      res.json({ ok: true, content });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to update history.md',
      });
    }
  });

  app.post('/api/sandbox/reset', (_req, res) => {
    try {
      sandbox.resetToStarter();
      res.json({
        ok: true,
        files: sandbox.listFiles(),
        history: sandbox.readHistory(),
        repoContext: sandbox.loadRepoContext().sources,
        checkpoints: sandbox.checkpoints.listCheckpoints(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to reset sandbox',
      });
    }
  });

  app.get('/api/sandbox/checkpoints', (_req, res) => {
    try {
      res.json({ checkpoints: sandbox.checkpoints.listCheckpoints() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to list checkpoints',
      });
    }
  });

  app.post('/api/sandbox/checkpoints', (req, res) => {
    const label =
      typeof req.body?.label === 'string' && req.body.label.trim()
        ? req.body.label.trim()
        : 'Manual workspace checkpoint';
    try {
      const checkpoint = sandbox.checkpoints.createCheckpoint(
        label,
        'manual',
        'manual'
      );
      res.json({
        ok: true,
        checkpoint,
        checkpoints: sandbox.checkpoints.listCheckpoints(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to create checkpoint',
      });
    }
  });

  app.post('/api/sandbox/checkpoints/:id/rollback', (req, res) => {
    try {
      const result = sandbox.checkpoints.rollbackToCheckpoint(req.params.id);
      res.json({
        ok: true,
        restoredFiles: result.restoredFiles,
        summary: result.summary,
        files: sandbox.listFiles(),
        history: sandbox.readHistory(),
        repoContext: sandbox.loadRepoContext().sources,
        checkpoints: sandbox.checkpoints.listCheckpoints(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Rollback failed',
      });
    }
  });

  app.post('/api/harness/approve', (req, res) => {
    const approvalId =
      typeof req.body?.approvalId === 'string' ? req.body.approvalId : '';
    const approved = Boolean(req.body?.approved);
    const resolver = pendingApprovals.get(approvalId);
    if (!resolver) {
      res.status(404).json({ error: 'Approval request not found or expired' });
      return;
    }
    pendingApprovals.delete(approvalId);
    resolver(approved);
    res.json({ ok: true, approvalId, approved });
  });

  app.post('/api/harness/run', async (req, res) => {
    const task = typeof req.body?.task === 'string' ? req.body.task.trim() : '';
    if (!task) {
      res.status(400).json({ error: 'Task prompt is required' });
      return;
    }

    const prefRaw = req.body?.preference;
    const preference: RoutingPreference =
      prefRaw === 'freehand' || prefRaw === 'structured' ? prefRaw : 'auto';
    const permRaw = req.body?.permissionMode;
    const permissionMode: PermissionMode =
      permRaw === 'ask' || permRaw === 'strict' ? permRaw : 'auto-safe';
    const maxRetries =
      typeof req.body?.maxRetries === 'number' ? req.body.maxRetries : undefined;

    const currentConfig = loadHarnessConfig();
    const frontierModel = sanitizeModelConfig(
      req.body?.frontierModel as Partial<ModelEndpointConfig> | undefined,
      currentConfig.frontierModel
    );
    const structuredModel = sanitizeModelConfig(
      req.body?.structuredModel as Partial<ModelEndpointConfig> | undefined,
      currentConfig.structuredModel
    );
    const fallbackLocalModel = req.body?.fallbackLocalModel
      ? sanitizeModelConfig(
          req.body.fallbackLocalModel as Partial<ModelEndpointConfig>,
          structuredModel
        )
      : undefined;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const controller = new AbortController();
    const runApprovalIds = new Set<string>();
    req.on('close', () => {
      controller.abort();
      for (const id of runApprovalIds) {
        const resolver = pendingApprovals.get(id);
        if (resolver) {
          pendingApprovals.delete(id);
          resolver(false);
        }
      }
    });

    const sendEvent = (payload: unknown) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const readHeader = (name: string): string | undefined => {
      const v = req.headers[name];
      return typeof v === 'string' && v.trim() ? v.trim() : undefined;
    };
    const byokApiKey = readHeader('x-byok-api-key');
    const byokKeys = {
      gemini: readHeader('x-byok-gemini-key'),
      'openai-compatible': readHeader('x-byok-openai-key'),
      anthropic: readHeader('x-byok-anthropic-key'),
    };
    const strictByok = isStrictByokActive();

    try {
      await runHybridTask({
        task,
        preference,
        permissionMode,
        maxRetries,
        frontierModel,
        structuredModel,
        fallbackLocalModel,
        byokApiKey,
        byokKeys,
        strictByok,
        signal: controller.signal,
        requestApproval: async (request) => {
          runApprovalIds.add(request.approvalId);
          sendEvent({
            type: 'approval_request',
            ...request,
          });
          return new Promise<boolean>((resolve) => {
            const timeout = setTimeout(() => {
              pendingApprovals.delete(request.approvalId);
              runApprovalIds.delete(request.approvalId);
              resolve(false);
            }, 60_000);
            pendingApprovals.set(request.approvalId, (approved) => {
              clearTimeout(timeout);
              runApprovalIds.delete(request.approvalId);
              resolve(approved);
            });
          });
        },
        onEvent: (event) => sendEvent(event),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Execution failed';
      sendEvent({
        type: 'error',
        message: redactSecrets(message),
      });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Harness Studio running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Harness Studio server:', err);
  process.exit(1);
});
