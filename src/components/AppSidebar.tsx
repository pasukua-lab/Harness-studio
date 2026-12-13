import {
  FileCode2,
  Folder,
  KeyRound,
  MessageSquare,
  PanelLeftClose,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { HarnessSession } from '../lib/sessions';
import type { SandboxFileEntry } from '../types/ui';
import { PWAInstallButton } from './PWAInstallButton';

interface AppSidebarProps {
  open: boolean;
  onCloseMobile: () => void;
  onCollapseDesktop: () => void;
  sessions: HarnessSession[];
  activeSessionId: string;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onDeleteSession: (id: string) => void;
  sandboxDir: string;
  files: SandboxFileEntry[];
  selectedFilePath: string;
  onSelectFile: (filePath: string) => void;
  onRefreshSandbox: () => Promise<void>;
  onResetSandbox: () => Promise<void>;
  resettingSandbox: boolean;
  isRunning: boolean;
  isOnline: boolean;
  serverReachable: boolean;
  authSummaryLabel: string;
  onOpenByokModal: () => void;
}

export function AppSidebar({
  open,
  onCloseMobile,
  onCollapseDesktop,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  sandboxDir,
  files,
  selectedFilePath,
  onSelectFile,
  onRefreshSandbox,
  onResetSandbox,
  resettingSandbox,
  isRunning,
  isOnline,
  serverReachable,
  authSummaryLabel,
  onOpenByokModal,
}: AppSidebarProps) {
  if (!open) return null;

  return (
    <>
      {/* Mobile backdrop */}
      <div
        className="fixed inset-0 z-30 bg-zinc-950/40 lg:hidden"
        onClick={onCloseMobile}
        aria-hidden="true"
      />

      <aside className="fixed lg:static inset-y-0 left-0 z-40 w-[268px] shrink-0 bg-[#f4f3ef] dark:bg-[#17171a] border-r border-zinc-200 dark:border-zinc-800 flex flex-col h-full">
        {/* Sidebar Brand + New Session */}
        <div className="px-3.5 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
          <span className="text-sm font-bold tracking-tight text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
            Harness Studio
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={isRunning}
              onClick={onNewSession}
              title="New session"
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-zinc-800 dark:text-zinc-200 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              New
            </button>
            <button
              type="button"
              onClick={() => {
                onCollapseDesktop();
                onCloseMobile();
              }}
              aria-label="Collapse sidebar"
              className="p-1.5 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 rounded-md hover:bg-zinc-200/60 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Sessions + Sandbox Tree */}
        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
          {/* Sessions Section */}
          <div className="space-y-1.5">
            <div className="px-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Sessions
            </div>
            <div className="space-y-0.5">
              {sessions.map((session) => {
                const isActive = session.id === activeSessionId;
                return (
                  <div
                    key={session.id}
                    className={`group flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                      isActive
                        ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-medium border border-zinc-200 dark:border-zinc-700'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/50 dark:hover:bg-zinc-800/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSession(session.id);
                        onCloseMobile();
                      }}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" />
                      <span className="truncate">{session.title}</span>
                    </button>
                    {sessions.length > 1 && !isRunning && (
                      <button
                        type="button"
                        onClick={() => onDeleteSession(session.id)}
                        aria-label={`Delete ${session.title}`}
                        className="opacity-0 group-hover:opacity-100 p-0.5 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 transition-opacity cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Sandbox Workspace Tree */}
          <div className="space-y-1.5">
            <div className="px-2 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Sandbox Files
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void onRefreshSandbox()}
                  title="Refresh files"
                  aria-label="Refresh sandbox files"
                  className="p-1 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 rounded hover:bg-zinc-200/60 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  disabled={isRunning || resettingSandbox}
                  onClick={() => void onResetSandbox()}
                  title="Reset sandbox to template"
                  aria-label="Reset sandbox"
                  className="p-1 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 rounded hover:bg-zinc-200/60 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div
              className="px-2 text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate"
              title={sandboxDir}
            >
              {sandboxDir}
            </div>

            <div className="space-y-0.5">
              {files.map((entry) =>
                entry.isDirectory ? (
                  <div
                    key={entry.path}
                    className="px-2 py-1 text-xs font-mono text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5"
                  >
                    <Folder className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{entry.path}/</span>
                  </div>
                ) : (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => {
                      onSelectFile(entry.path);
                      onCloseMobile();
                    }}
                    className={`w-full px-2 py-1.5 rounded-md text-left text-xs font-mono flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      selectedFilePath === entry.path
                        ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                        : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{entry.path}</span>
                    </span>
                    <span className="text-[10px] opacity-70 tabular-nums shrink-0">
                      {entry.size}B
                    </span>
                  </button>
                )
              )}
            </div>
          </div>
        </div>

        {/* Footer: Auth + Offline + PWA Install */}
        <div className="p-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`font-medium ${
                !isOnline || !serverReachable
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {!serverReachable
                ? 'Offline PWA Cache'
                : !isOnline
                  ? 'Offline Local Mode'
                  : 'Free Public BYOK'}
            </span>
            <PWAInstallButton />
          </div>

          <button
            type="button"
            onClick={onOpenByokModal}
            className="w-full px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <KeyRound className="w-3.5 h-3.5 text-[#d97757] shrink-0" />
              <span className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300 truncate">
                {authSummaryLabel}
              </span>
            </div>
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 shrink-0">
              Auth
            </span>
          </button>
        </div>
      </aside>
    </>
  );
}
