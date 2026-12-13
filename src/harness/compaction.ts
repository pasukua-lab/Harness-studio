import { estimateMessagesTokens } from './providers/index.js';
import type { ChatMessage } from './types.js';

export interface CompactionResult {
  compacted: ChatMessage[];
  beforeTokens: number;
  afterTokens: number;
  summary: string;
  preservedRules: boolean;
  preservedDiff: boolean;
}

/**
 * Token-aware context compaction.
 * Summarizes stale intermediate tool logs while explicitly preserving:
 * 1) Original task prompt
 * 2) Repository instructions digest (HARNESS.md / AGENTS.md)
 * 3) Current active workspace diff & recent error signatures
 * 4) Recent conversation tail verbatim
 */
export function smartCompactContext(params: {
  messages: ChatMessage[];
  repoRulesSummary?: string;
  activeDiff?: string;
  recentErrors?: string[];
  keepTailCount?: number;
}): CompactionResult {
  const {
    messages,
    repoRulesSummary,
    activeDiff,
    recentErrors = [],
    keepTailCount = 4,
  } = params;

  const beforeTokens = estimateMessagesTokens(messages);
  if (messages.length <= keepTailCount + 2) {
    return {
      compacted: messages,
      beforeTokens,
      afterTokens: beforeTokens,
      summary: 'No compaction needed.',
      preservedRules: Boolean(repoRulesSummary?.trim()),
      preservedDiff: Boolean(activeDiff && activeDiff !== '(No file modifications)'),
    };
  }

  const head = messages[0];
  const splitIndex = Math.max(1, messages.length - keepTailCount);
  const staleMiddle = messages.slice(1, splitIndex);
  const recentTail = messages.slice(splitIndex);

  const staleToolLines: string[] = [];
  for (const msg of staleMiddle) {
    if (msg.role === 'assistant' && msg.toolCalls?.length) {
      const names = msg.toolCalls.map((t) => t.name).join(', ');
      staleToolLines.push(`- Assistant invoked: ${names}`);
    } else if (msg.role === 'tool') {
      const firstLine =
        msg.content
          .split('\n')
          .map((l) => l.trim())
          .find(Boolean) || '(empty)';
      staleToolLines.push(
        `- ${msg.toolName || 'tool'}: ${firstLine.slice(0, 140)}`
      );
    } else if (msg.role === 'assistant' && msg.content.trim()) {
      staleToolLines.push(`- Note: ${msg.content.trim().slice(0, 120)}`);
    }
  }

  const sections: string[] = [
    `[SMART CONTEXT COMPACTION — summarized ${staleMiddle.length} stale messages]`,
  ];

  if (staleToolLines.length > 0) {
    sections.push('Prior tool activity digest:', ...staleToolLines.slice(-12));
  }

  const hasDiff = Boolean(activeDiff && activeDiff !== '(No file modifications)');
  if (hasDiff && activeDiff) {
    sections.push(
      '',
      'Active workspace diff (preserved):',
      activeDiff.slice(0, 1800)
    );
  }

  if (recentErrors.length > 0) {
    sections.push(
      '',
      'Recent unresolved errors (preserved):',
      ...recentErrors.slice(-4).map((e) => e.slice(0, 300))
    );
  }

  const hasRules = Boolean(repoRulesSummary?.trim());
  if (hasRules && repoRulesSummary) {
    sections.push(
      '',
      'Active repository rules reminder (HARNESS.md / AGENTS.md):',
      repoRulesSummary.slice(0, 1200)
    );
  }

  const digestMessage = sections.join('\n');
  const compacted: ChatMessage[] = [
    head,
    { role: 'user', content: digestMessage },
    ...recentTail,
  ];

  const afterTokens = estimateMessagesTokens(compacted);
  return {
    compacted,
    beforeTokens,
    afterTokens,
    summary: `Compacted ${staleMiddle.length} stale messages (${beforeTokens} -> ${afterTokens} est. tokens)`,
    preservedRules: hasRules,
    preservedDiff: hasDiff,
  };
}
