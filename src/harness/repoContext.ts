import fs from 'fs';
import path from 'path';
import type { RepoContextSource, RepositoryContextPayload } from './types.js';

const REPO_CONTEXT_CANDIDATES = [
  'HARNESS.md',
  'AGENTS.md',
  '.harness/HARNESS.md',
];

const MAX_FILE_CHARS = 6000;
const MAX_TOTAL_CHARS = 10000;

/**
 * Clean-room repository instruction loader.
 * Inspects workspace root for HARNESS.md and AGENTS.md without following
 * symlinks outside SANDBOX_DIR.
 */
export function loadRepositoryContext(
  rootDir: string,
  resolveSafePath: (relPath: string) => string
): RepositoryContextPayload {
  const sources: RepoContextSource[] = [];
  const sections: string[] = [];
  let totalChars = 0;

  for (const relPath of REPO_CONTEXT_CANDIDATES) {
    if (totalChars >= MAX_TOTAL_CHARS) break;

    let fullPath: string;
    try {
      fullPath = resolveSafePath(relPath);
    } catch {
      continue;
    }

    if (!fs.existsSync(fullPath)) continue;
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(fullPath);
      if (stat.isSymbolicLink()) {
        const realRoot = fs.realpathSync(rootDir);
        const realTarget = fs.realpathSync(fullPath);
        const rootSep = realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep;
        if (!realTarget.startsWith(rootSep)) {
          continue;
        }
      }
      if (!fs.statSync(fullPath).isFile()) continue;
    } catch {
      continue;
    }

    let raw = '';
    try {
      raw = fs.readFileSync(fullPath, 'utf8').trim();
    } catch {
      continue;
    }

    if (!raw) continue;
    const remainingBudget = Math.max(0, MAX_TOTAL_CHARS - totalChars);
    const sliceLimit = Math.min(MAX_FILE_CHARS, remainingBudget);
    const bounded = raw.length > sliceLimit ? `${raw.slice(0, sliceLimit)}\n... (truncated)` : raw;

    totalChars += bounded.length;
    sources.push({
      filename: relPath,
      charCount: raw.length,
      preview: raw.slice(0, 280),
    });
    sections.push(`### ${relPath}\n${bounded}`);
  }

  return {
    sources,
    combinedMarkdown: sections.join('\n\n'),
  };
}
