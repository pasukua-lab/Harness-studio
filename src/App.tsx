import { useCallback, useEffect, useRef, useState } from 'react';
import { ByokAuthModal } from './components/ByokAuthModal';
import { IsolationView } from './components/IsolationView';
import { ProvidersView } from './components/ProvidersView';
import { WorkbenchView } from './components/WorkbenchView';
import { WorkspaceView } from './components/WorkspaceView';
import {
  isCliSubscriptionProvider,
  loadByokKeys,
  maskApiKey,
  saveByokKeys,
  type ByokApiProvider,
  type ByokKeyMap,
} from './lib/byok';
import type {
  CliSessionStatus,
  CliSubscriptionProviderKind,
  CompactionNotice,
  EscalationPayload,
  ExecutionMode,
  HarnessEvent,
  ModelEndpointConfig,
  RoutingDecision,
  RoutingPreference,
  RunCompletionState,
  SandboxFileEntry,
  ServerConfigPayload,
  StepTelemetry,
} from './types/ui';

type ActiveTab = 'workbench' | 'workspace' | 'providers' | 'isolation';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('workbench');
  const [config, setConfig] = useState<ServerConfigPayload | null>(null);
  const [cliSessions, setCliSessions] = useState<CliSessionStatus[]>([]);
  const [frontierModel, setFrontierModel] = useState<ModelEndpointConfig | null>(null);
  const [structuredModel, setStructuredModel] = useState<ModelEndpointConfig | null>(null);
  const [maxRetries, setMaxRetries] = useState<number>(2);

  const [byokKeys, setByokKeys] = useState<ByokKeyMap>(() => loadByokKeys());
  const [byokModalOpen, setByokModalOpen] = useState<boolean>(false);

  const [task, setTask] = useState<string>(
    'Add unit tests in tests/pricing.test.mjs covering negative unitPrice validation and zero-item carts, then run tests to verify.'
  );
  const [preference, setPreference] = useState<RoutingPreference>('auto');
  const [routePreview, setRoutePreview] = useState<RoutingDecision | null>(null);

  const [isRunning, setIsRunning] = useState(false);
  const [activeMode, setActiveMode] = useState<ExecutionMode | null>(null);
  const [steps, setSteps] = useState<StepTelemetry[]>([]);
  const [compactions, setCompactions] = useState<CompactionNotice[]>([]);
  const [escalation, setEscalation] = useState<EscalationPayload | null>(null);
  const [completion, setCompletion] = useState<RunCompletionState | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const [sandboxFiles, setSandboxFiles] = useState<SandboxFileEntry[]>([]);
  const [historyContent, setHistoryContent] = useState<string>('');
  const [resettingSandbox, setResettingSandbox] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const stepsCountRef = useRef<number>(0);

  const refreshSandbox = useCallback(async () => {
    try {
      const res = await fetch('/api/sandbox/files');
      if (!res.ok) return;
      const data = (await res.json()) as {
        files: SandboxFileEntry[];
        history: string;
      };
      setSandboxFiles(data.files);
      setHistoryContent(data.history);
    } catch {
      // Ignore transient refresh failure
    }
  }, []);

  const refreshCliSessions = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/cli-status');
      if (!res.ok) return;
      const data = (await res.json()) as { cliSessions: CliSessionStatus[] };
      setCliSessions(data.cliSessions);
    } catch {
      // Ignore transient refresh failure
    }
  }, []);

  useEffect(() => {
    async function init() {
      const res = await fetch('/api/config');
      if (res.ok) {
        const data = (await res.json()) as ServerConfigPayload;
        setConfig(data);
        setCliSessions(data.cliSessions ?? []);
        setFrontierModel(data.frontierModel);
        setStructuredModel(data.structuredModel);
        setMaxRetries(data.maxRetries);
      }
      await refreshSandbox();
    }
    void init();
  }, [refreshSandbox]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/route/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ task, preference }),
        });
        if (res.ok) {
          const decision = (await res.json()) as RoutingDecision;
          setRoutePreview(decision);
        }
      } catch {
        // Ignore preview error
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [task, preference]);

  const handleSaveByokKeys = (next: ByokKeyMap) => {
    setByokKeys(next);
    saveByokKeys(next);
  };

  const handleSelectCliSubscription = (provider: CliSubscriptionProviderKind) => {
    const preset = config?.presets.find((p) => p.provider === provider);
    if (!preset) return;
    setFrontierModel({ ...preset });
    setStructuredModel({ ...preset });
  };

  const handleResetSandbox = async () => {
    setResettingSandbox(true);
    try {
      const res = await fetch('/api/sandbox/reset', { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as {
          files: SandboxFileEntry[];
          history: string;
        };
        setSandboxFiles(data.files);
        setHistoryContent(data.history);
      }
    } finally {
      setResettingSandbox(false);
    }
  };

  const handleSaveHistory = async (content: string) => {
    const res = await fetch('/api/sandbox/history', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });
    if (!res.ok) {
      throw new Error('Failed to save history.md');
    }
    setHistoryContent(content);
  };

  const handleStopTask = () => {
    abortRef.current?.abort();
    setIsRunning(false);
  };

  const targetModel =
    routePreview?.selectedMode === 'freehand' ? frontierModel : structuredModel;
  const activeProvider = targetModel?.provider ?? 'gemini';
  const activeIsCli = isCliSubscriptionProvider(activeProvider);
  const activeByokKey = !activeIsCli
    ? byokKeys[activeProvider as ByokApiProvider]?.trim() || ''
    : '';

  const activeEnvConfigured = Boolean(
    config &&
      !config.strictByok &&
      targetModel &&
      config.keyStatus[targetModel.apiKeySlot]
  );

  const handleRunTask = async () => {
    if (!task.trim() || isRunning) return;

    if (
      !activeIsCli &&
      targetModel?.apiKeySlot !== 'NONE' &&
      !activeByokKey &&
      !activeEnvConfigured
    ) {
      setRunError(
        `Please enter your own ${activeProvider} API key, configure ${targetModel?.apiKeySlot ?? 'the key'} in .env, or select a local CLI subscription before running a task.`
      );
      setByokModalOpen(true);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsRunning(true);
    setActiveMode(null);
    setSteps([]);
    stepsCountRef.current = 0;
    setCompactions([]);
    setEscalation(null);
    setCompletion(null);
    setRunError(null);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (activeByokKey) {
        headers['X-BYOK-API-Key'] = activeByokKey;
      }
      if (byokKeys.gemini?.trim()) {
        headers['X-BYOK-Gemini-Key'] = byokKeys.gemini.trim();
      }
      if (byokKeys['openai-compatible']?.trim()) {
        headers['X-BYOK-OpenAI-Key'] = byokKeys['openai-compatible'].trim();
      }
      if (byokKeys.anthropic?.trim()) {
        headers['X-BYOK-Anthropic-Key'] = byokKeys.anthropic.trim();
      }

      const res = await fetch('/api/harness/run', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          task,
          preference,
          maxRetries,
          frontierModel,
          structuredModel,
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => 'Failed to start task');
        setRunError(errText);
        setIsRunning(false);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const line = frame
            .split('\n')
            .find((l) => l.startsWith('data: '));
          if (!line) continue;
          const jsonStr = line.slice(6);
          let event: HarnessEvent;
          try {
            event = JSON.parse(jsonStr) as HarnessEvent;
          } catch {
            continue;
          }

          switch (event.type) {
            case 'routing':
              setRoutePreview(event.decision);
              break;
            case 'mode_start':
              setActiveMode(event.mode);
              break;
            case 'compaction':
              setCompactions((prev) => [
                ...prev,
                {
                  stepIndex: stepsCountRef.current,
                  beforeTokens: event.beforeTokens,
                  afterTokens: event.afterTokens,
                  summary: event.summary,
                },
              ]);
              break;
            case 'step':
              stepsCountRef.current += 1;
              setSteps((prev) => [...prev, event.telemetry]);
              break;
            case 'escalation':
              setEscalation(event.payload);
              break;
            case 'history_updated':
              setHistoryContent(event.content);
              break;
            case 'complete':
              setCompletion({
                success: event.success,
                finalMode: event.finalMode,
                escalated: event.escalated,
                summary: event.summary,
                blockerReport: event.blockerReport,
                totalUsage: event.totalUsage,
                totalDurationMs: event.totalDurationMs,
                workspaceDiff: event.workspaceDiff,
              });
              void refreshSandbox();
              break;
            case 'error':
              setRunError(event.message);
              break;
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setRunError(err instanceof Error ? err.message : 'Run interrupted');
      }
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 px-6 py-4">
        <div className="max-w-[1360px] mx-auto flex items-center justify-between gap-8">
          <a
            href="#workbench"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('workbench');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Harness Studio
          </a>

          <nav
            aria-label="Primary navigation"
            className="flex items-center gap-7 text-sm font-medium text-slate-600 overflow-x-auto"
          >
            {(
              [
                ['workbench', 'Workbench'],
                ['workspace', 'Workspace'],
                ['providers', 'Providers'],
                ['isolation', 'Isolation'],
              ] as Array<[ActiveTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                  activeTab === id
                    ? 'text-slate-900 border-slate-900'
                    : 'text-slate-600 border-transparent hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              disabled={isRunning || resettingSandbox}
              onClick={() => void handleResetSandbox()}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {resettingSandbox ? 'Resetting...' : 'Reset Sandbox'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1360px] mx-auto px-6 py-8 space-y-6">
        {/* Open-Access BYOK & CLI Subscription Auth Strip */}
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-600">
            <span className="font-semibold text-emerald-700">
              Free Public Access
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>BYOK & User Subscriptions</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="font-mono text-slate-700">
              {activeIsCli
                ? `${activeProvider} (user subscription)`
                : targetModel?.apiKeySlot === 'NONE'
                  ? 'Local endpoint (no key)'
                  : activeByokKey
                    ? `${activeProvider}: ${maskApiKey(activeByokKey)}`
                    : activeEnvConfigured
                      ? `${activeProvider}: .env (${targetModel?.apiKeySlot})`
                      : `${activeProvider}: Key or .env needed`}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setByokModalOpen(true)}
            className="text-xs font-medium text-slate-800 hover:text-slate-950 underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Configure BYOK & Subscriptions
          </button>
        </div>

        {!config || !frontierModel || !structuredModel ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-4">
            <div className="h-5 w-48 bg-slate-100 rounded animate-pulse" />
            <div className="h-4 w-96 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : activeTab === 'workbench' ? (
          <WorkbenchView
            task={task}
            onTaskChange={setTask}
            preference={preference}
            onPreferenceChange={setPreference}
            maxRetries={maxRetries}
            onMaxRetriesChange={setMaxRetries}
            routePreview={routePreview}
            frontierModel={frontierModel}
            structuredModel={structuredModel}
            byokKeys={byokKeys}
            keyStatus={config.keyStatus}
            strictByok={config.strictByok}
            onOpenByokModal={() => setByokModalOpen(true)}
            isRunning={isRunning}
            activeMode={activeMode}
            steps={steps}
            compactions={compactions}
            escalation={escalation}
            completion={completion}
            runError={runError}
            onRunTask={() => void handleRunTask()}
            onStopTask={handleStopTask}
            onOpenWorkspace={() => setActiveTab('workspace')}
          />
        ) : activeTab === 'workspace' ? (
          <WorkspaceView
            rootDir={config.sandboxDir}
            files={sandboxFiles}
            historyContent={historyContent}
            onRefresh={refreshSandbox}
            onSaveHistory={handleSaveHistory}
          />
        ) : activeTab === 'providers' ? (
          <ProvidersView
            frontierModel={frontierModel}
            structuredModel={structuredModel}
            onChangeFrontier={setFrontierModel}
            onChangeStructured={setStructuredModel}
            presets={config.presets}
            keyStatus={config.keyStatus}
            cliSessions={cliSessions}
            strictByok={config.strictByok}
            byokKeys={byokKeys}
            onOpenByokModal={() => setByokModalOpen(true)}
            freehandWordCount={config.prompts.freehandWordCount}
            freehandPrompt={config.prompts.freehandPrompt}
            structuredPrompt={config.prompts.structuredPrompt}
          />
        ) : (
          <IsolationView
            sandboxDir={config.sandboxDir}
            maxRetries={maxRetries}
          />
        )}
      </main>

      <ByokAuthModal
        open={byokModalOpen}
        onClose={() => setByokModalOpen(false)}
        byokKeys={byokKeys}
        onSaveByokKeys={handleSaveByokKeys}
        keyStatus={
          config?.keyStatus ?? {
            GEMINI_API_KEY: false,
            OPENAI_API_KEY: false,
            ANTHROPIC_API_KEY: false,
            CUSTOM_LLM_API_KEY: false,
            USER_SUBSCRIPTION: false,
            NONE: true,
          }
        }
        strictByok={config?.strictByok ?? false}
        activeProvider={activeProvider}
        cliSessions={cliSessions}
        onRefreshCliSessions={refreshCliSessions}
        onSelectCliSubscription={handleSelectCliSubscription}
      />
    </div>
  );
}
