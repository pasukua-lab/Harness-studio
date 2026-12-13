import { useEffect, useState } from 'react';
import { FileCode2, Folder, RefreshCw, Save, Scissors } from 'lucide-react';
import type { SandboxFileEntry } from '../types/ui';

interface WorkspaceViewProps {
  rootDir: string;
  files: SandboxFileEntry[];
  historyContent: string;
  onRefresh: () => Promise<void>;
  onSaveHistory: (content: string) => Promise<void>;
}

export function WorkspaceView({
  rootDir,
  files,
  historyContent,
  onRefresh,
  onSaveHistory,
}: WorkspaceViewProps) {
  const [selectedPath, setSelectedPath] = useState<string>('src/pricing.mjs');
  const [fileContent, setFileContent] = useState<string>('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [historyDraft, setHistoryDraft] = useState<string>(historyContent);
  const [savingHistory, setSavingHistory] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    setHistoryDraft(historyContent);
  }, [historyContent]);

  useEffect(() => {
    let cancelled = false;
    async function loadFile() {
      if (!selectedPath) return;
      setFileError(null);
      try {
        const res = await fetch(
          `/api/sandbox/file?path=${encodeURIComponent(selectedPath)}`
        );
        const data = (await res.json()) as { content?: string; error?: string };
        if (!cancelled) {
          if (!res.ok) {
            setFileError(data.error || 'Could not load file');
          } else {
            setFileContent(data.content ?? '');
          }
        }
      } catch {
        if (!cancelled) setFileError('Failed to fetch file from sandbox');
      }
    }
    loadFile();
    return () => {
      cancelled = true;
    };
  }, [selectedPath, files]);

  const handleSave = async () => {
    setSavingHistory(true);
    setSaveMessage(null);
    try {
      await onSaveHistory(historyDraft);
      setSaveMessage('Saved history.md');
    } catch {
      setSaveMessage('Failed to save history.md');
    } finally {
      setSavingHistory(false);
    }
  };

  const handlePruneHistory = () => {
    const lines = historyDraft.split('\n');
    const kept = lines.filter((line) => !/^\s*-\s*\[x\]/i.test(line));
    setHistoryDraft(kept.join('\n'));
    setSaveMessage('Pruned completed checklist items (click Save to persist)');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Sandbox Workspace & Self-Managed Memory
          </h1>
          <p className="text-xs font-mono text-slate-500 mt-1">
            SANDBOX_DIR: {rootDir}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Tree
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* File Tree & Viewer */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[480px]">
          <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-slate-200 p-3 space-y-1 bg-slate-50/60">
            <div className="px-2 py-1 text-xs font-medium text-slate-500">
              Workspace Files
            </div>
            {files.map((entry) =>
              entry.isDirectory ? (
                <div
                  key={entry.path}
                  className="px-2 py-1 text-xs font-mono text-slate-500 flex items-center gap-1.5"
                >
                  <Folder className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{entry.path}/</span>
                </div>
              ) : (
                <button
                  key={entry.path}
                  type="button"
                  onClick={() => setSelectedPath(entry.path)}
                  className={`w-full px-2 py-1.5 rounded-md text-left text-xs font-mono flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    selectedPath === entry.path
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-200/60'
                  }`}
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{entry.path}</span>
                  </span>
                  <span className="text-[11px] opacity-70 tabular-nums shrink-0">
                    {entry.size}B
                  </span>
                </button>
              )
            )}
          </div>

          <div className="md:col-span-8 flex flex-col">
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between text-xs">
              <span className="font-mono font-medium text-slate-800">
                {selectedPath}
              </span>
              <span className="text-slate-400">Read-only inspector</span>
            </div>
            <div className="p-4 flex-1 overflow-auto">
              {fileError ? (
                <div className="text-xs text-red-700 font-mono">{fileError}</div>
              ) : (
                <pre className="text-xs font-mono text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                  {fileContent}
                </pre>
              )}
            </div>
          </div>
        </section>

        {/* Editable history.md Memory Editor */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2 flex-1 flex flex-col">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  history.md (FreeHand Context Memory)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Frontier models read and prune this file via bash to manage long-horizon context.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                {historyDraft.length} chars
              </span>
            </div>

            <textarea
              value={historyDraft}
              onChange={(e) => setHistoryDraft(e.target.value)}
              rows={16}
              className="w-full flex-1 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <span className="text-xs text-slate-500">
              {saveMessage || 'Changes sync directly to SANDBOX_DIR/history.md'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePruneHistory}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Scissors className="w-3.5 h-3.5" />
                Prune Done
              </button>
              <button
                type="button"
                disabled={savingHistory}
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {savingHistory ? 'Saving...' : 'Save history.md'}
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
