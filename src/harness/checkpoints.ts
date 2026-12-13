import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { CheckpointSummary, ExecutionMode } from './types.js';

interface StoredCheckpoint {
  summary: CheckpointSummary;
  files: Record<string, string>;
}

const CHECKPOINT_ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;
const MAX_CHECKPOINTS = 20;

export class CheckpointManager {
  private readonly checkpointsDir: string;

  constructor(
    private readonly sandboxRoot: string,
    private readonly resolveSafePath: (relPath: string) => string,
    private readonly snapshotTextFiles: () => Map<string, string>,
    private readonly listWorkspaceEntries: () => Array<{
      path: string;
      isDirectory: boolean;
    }>
  ) {
    this.checkpointsDir = path.join(this.sandboxRoot, '.harness', 'checkpoints');
  }

  private ensureDir(): void {
    fs.mkdirSync(this.checkpointsDir, { recursive: true });
  }

  private detectGitCommit(): string | undefined {
    const gitDir = path.join(this.sandboxRoot, '.git');
    if (!fs.existsSync(gitDir)) return undefined;
    try {
      const hash = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
        cwd: this.sandboxRoot,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .toString('utf8')
        .trim();
      return hash || undefined;
    } catch {
      return undefined;
    }
  }

  createCheckpoint(
    label: string,
    mode: ExecutionMode | 'manual',
    kind: 'auto' | 'manual'
  ): CheckpointSummary {
    this.ensureDir();
    const id = `cp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const snapshot = this.snapshotTextFiles();
    const files: Record<string, string> = {};
    for (const [relPath, content] of snapshot.entries()) {
      if (relPath.startsWith('.harness/')) continue;
      files[relPath] = content;
    }

    const summary: CheckpointSummary = {
      id,
      label: label.trim().slice(0, 100) || 'Workspace checkpoint',
      kind,
      mode,
      createdAt: new Date().toISOString(),
      fileCount: Object.keys(files).length,
      gitCommit: this.detectGitCommit(),
    };

    const payload: StoredCheckpoint = { summary, files };
    fs.writeFileSync(
      path.join(this.checkpointsDir, `${id}.json`),
      JSON.stringify(payload, null, 2),
      'utf8'
    );

    this.pruneOldCheckpoints();
    return summary;
  }

  listCheckpoints(): CheckpointSummary[] {
    if (!fs.existsSync(this.checkpointsDir)) return [];
    const entries = fs
      .readdirSync(this.checkpointsDir)
      .filter((name) => name.endsWith('.json'));

    const items: CheckpointSummary[] = [];
    for (const filename of entries) {
      try {
        const raw = fs.readFileSync(
          path.join(this.checkpointsDir, filename),
          'utf8'
        );
        const parsed = JSON.parse(raw) as StoredCheckpoint;
        if (parsed?.summary?.id) {
          items.push(parsed.summary);
        }
      } catch {
        // Ignore malformed checkpoint entries
      }
    }

    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return items;
  }

  rollbackToCheckpoint(checkpointId: string): {
    summary: CheckpointSummary;
    restoredFiles: number;
  } {
    if (!CHECKPOINT_ID_PATTERN.test(checkpointId)) {
      throw new Error('Invalid checkpoint identifier.');
    }

    const filePath = path.join(this.checkpointsDir, `${checkpointId}.json`);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Checkpoint "${checkpointId}" not found.`);
    }

    const parsed = JSON.parse(
      fs.readFileSync(filePath, 'utf8')
    ) as StoredCheckpoint;
    const expectedFiles = new Set(Object.keys(parsed.files));

    // Remove text files created after the checkpoint was taken
    for (const entry of this.listWorkspaceEntries()) {
      if (entry.isDirectory) continue;
      if (entry.path.startsWith('.harness/')) continue;
      if (!expectedFiles.has(entry.path)) {
        const target = this.resolveSafePath(entry.path);
        if (fs.existsSync(target)) {
          fs.unlinkSync(target);
        }
      }
    }

    // Restore every file from the checkpoint safely inside SANDBOX_DIR
    let restoredFiles = 0;
    for (const [relPath, content] of Object.entries(parsed.files)) {
      const target = this.resolveSafePath(relPath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content, 'utf8');
      restoredFiles += 1;
    }

    return {
      summary: parsed.summary,
      restoredFiles,
    };
  }

  private pruneOldCheckpoints(): void {
    const existing = this.listCheckpoints();
    if (existing.length <= MAX_CHECKPOINTS) return;
    for (const stale of existing.slice(MAX_CHECKPOINTS)) {
      const target = path.join(this.checkpointsDir, `${stale.id}.json`);
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
    }
  }
}
