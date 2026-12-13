import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Moon,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Sun,
} from 'lucide-react';
import { AppSidebar } from './components/AppSidebar';
import { ByokAuthModal } from './components/ByokAuthModal';
import { InspectorDrawer, type InspectorTab } from './components/InspectorDrawer';
import { PromptComposer } from './components/PromptComposer';
import { SessionStream } from './components/SessionStream';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  isCliSubscriptionProvider,
  isLocalBaseUrl,
  loadByokKeys,
  loadCustomBaseUrl,
  maskApiKey,
  saveByokKeys,
  saveCustomBaseUrl,
  type ByokApiProvider,
  type ByokKeyMap,
} from './lib/byok';
import {
  classifyTaskRouteOffline,
  loadOfflineCache,
  OFFLINE_DEFAULT_CONFIG,
  OFFLINE_DEFAULT_FILE_CONTENTS,
  OFFLINE_DEFAULT_FILES,
  OFFLINE_DEFAULT_HISTORY,
  saveOfflineCache,
} from './lib/offlineCache';
import {
  createEmptySession,
  deriveSessionTitle,
  loadSavedSessions,
  persistSessions,
  type HarnessSession,
  type HarnessTurn,
  type StarterScenario,
} from './lib/sessions';
import type {
  CheckpointSummary,
  CliSessionStatus,
  CliSubscriptionProviderKind,
  ExecutionMode,
  HarnessEvent,
  LocalEndpointStatus,
  ModelEndpointConfig,
  PermissionMode,
  RepoContextSource,
  RoutingDecision,
  RoutingPreference,
  SandboxFileEntry,
  ServerConfigPayload,
} from './types/ui';

const THEME_STORAGE_KEY = 'harness_studio_theme_v1';

export default function App() {
  const isOnline = useOnlineStatus();
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
  });

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('telemetry');
  const [selectedFilePath, setSelectedFilePath] =
    useState<string>('src/pricing.mjs');

  const [serverReachable, setServerReachable] = useState<boolean>(true);
  const [config, setConfig] = useState<ServerConfigPayload | null>(null);
  const [cliSessions, setCliSessions] = useState<CliSessionStatus[]>([]);
  const [localEndpoints, setLocalEndpoints] = useState<LocalEndpointStatus[]>(
    []
  );
  const [frontierModel, setFrontierModel] =
    useState<ModelEndpointConfig | null>(null);
  const [structuredModel, setStructuredModel] =
    useState<ModelEndpointConfig | null>(null);
  const [maxRetries, setMaxRetries] = useState<number>(2);

  const [byokKeys, setByokKeys] = useState<ByokKeyMap>(() => loadByokKeys());
  const [customBaseUrl, setCustomBaseUrl] = useState<string>(() =>
    loadCustomBaseUrl()
  );
  const [byokModalOpen, setByokModalOpen] = useState<boolean>(false);

  const [sessions, setSessions] = useState<HarnessSession[]>(() =>
    loadSavedSessions()
  );
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const loaded = loadSavedSessions();
    return loaded[0]?.id ?? createEmptySession().id;
  });

  const [task, setTask] = useState<string>('');
  const [preference, setPreference] = useState<RoutingPreference>('auto');
  const [permissionMode, setPermissionMode] =
    useState<PermissionMode>('auto-safe');
  const [routePreview, setRoutePreview] = useState<RoutingDecision | null>(
    null
  );

  const [isRunning, setIsRunning] = useState(false);
  const [activeMode, setActiveMode] = useState<ExecutionMode | null>(null);

  const [sandboxFiles, setSandboxFiles] = useState<SandboxFileEntry[]>([]);
  const [historyContent, setHistoryContent] = useState<string>('');
  const [repoContextSources, setRepoContextSources] = useState<
    RepoContextSource[]
  >([]);
  const [checkpoints, setCheckpoints] = useState<CheckpointSummary[]>([]);
  const [resettingSandbox, setResettingSandbox] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const stepsCountRef = useRef<number>(0);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(
        THEME_STORAGE_KEY,
        darkMode ? 'dark' : 'light'
      );
    } catch {
      // Ignore storage errors
    }
  }, [darkMode]);

  useEffect(() => {
    persistSessions(sessions);
  }, [sessions]);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? sessions[0];
  const latestTurn =
    activeSession?.turns[activeSession.turns.length - 1] ?? null;

  const updateTurnInSession = useCallback(
    (
      sessionId: string,
      turnId: string,
      updater: (turn: HarnessTurn) => HarnessTurn
    ) => {
      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== sessionId) return s;
          return {
            ...s,
            updatedAt: new Date().toISOString(),
            turns: s.turns.map((t) => (t.id === turnId ? updater(t) : t)),
          };
        })
      );
    },
    []
  );

  const refreshSandbox = useCallback(async () => {
    try {
      const res = await fetch('/api/sandbox/files');
      if (!res.ok) throw new Error('Sandbox unavailable');
      const data = (await res.json()) as {
        files: SandboxFileEntry[];
        history: string;
        repoContext?: RepoContextSource[];
        checkpoints?: CheckpointSummary[];
      };
      setSandboxFiles(data.files);
      setHistoryContent(data.history);
      if (data.repoContext) setRepoContextSources(data.repoContext);
      if (data.checkpoints) setCheckpoints(data.checkpoints);
      setServerReachable(true);
      saveOfflineCache({ files: data.files, history: data.history });
    } catch {
      const cached = loadOfflineCache();
      setSandboxFiles(cached.files ?? OFFLINE_DEFAULT_FILES);
      setHistoryContent(cached.history ?? OFFLINE_DEFAULT_HISTORY);
      setRepoContextSources(
        cached.config?.repoContext ?? OFFLINE_DEFAULT_CONFIG.repoContext ?? []
      );
    }
  }, []);

  const refreshCliSessions = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/cli-status');
      if (!res.ok) return;
      const data = (await res.json()) as { cliSessions: CliSessionStatus[] };
      setCliSessions(data.cliSessions);
    } catch {
      // Offline / local server unavailable
    }
  }, []);

  const refreshLocalEndpoints = useCallback(async () => {
    try {
      const res = await fetch('/api/providers/local-status');
      if (!res.ok) return;
      const data = (await res.json()) as {
        localEndpoints: LocalEndpointStatus[];
      };
      setLocalEndpoints(data.localEndpoints ?? []);
    } catch {
      // Offline / local server unavailable
    }
  }, []);

  useEffect(() => {
    async function init() {
      try {
        const res = await fetch('/api/config');
        if (!res.ok) throw new Error('Server unavailable');
        const data = (await res.json()) as ServerConfigPayload;
        setConfig(data);
        setCliSessions(data.cliSessions ?? []);
        setFrontierModel(data.frontierModel);
        setStructuredModel(data.structuredModel);
        setMaxRetries(data.maxRetries);
        if (data.repoContext) setRepoContextSources(data.repoContext);
        if (data.checkpoints) setCheckpoints(data.checkpoints);
        setServerReachable(true);
        saveOfflineCache({ config: data });
      } catch {
        const cached = loadOfflineCache();
        const fallback = cached.config ?? OFFLINE_DEFAULT_CONFIG;
        setConfig(fallback);
        setCliSessions(fallback.cliSessions ?? []);
        setFrontierModel(fallback.frontierModel);
        setStructuredModel(fallback.structuredModel);
        setMaxRetries(fallback.maxRetries);
        setRepoContextSources(fallback.repoContext ?? []);
        setServerReachable(false);
      }
      await refreshSandbox();
      void refreshLocalEndpoints();
    }
    void init();
  }, [refreshSandbox, refreshLocalEndpoints, isOnline]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      if (!serverReachable) {
        setRoutePreview(classifyTaskRouteOffline(task, preference));
        return;
      }
      try {
        const res = await fetch('/api/route/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ task, preference }),
        });
        if (res.ok) {
          const decision = (await res.json()) as RoutingDecision;
          setRoutePreview(decision);
        } else {
          setRoutePreview(classifyTaskRouteOffline(task, preference));
        }
      } catch {
        setRoutePreview(classifyTaskRouteOffline(task, preference));
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [task, preference, serverReachable]);

  const handleSaveByokKeys = (next: ByokKeyMap) => {
    setByokKeys(next);
    saveByokKeys(next);
  };

  const handleSaveCustomBaseUrl = (nextBaseUrl: string) => {
    setCustomBaseUrl(nextBaseUrl);
    saveCustomBaseUrl(nextBaseUrl);
    if (!nextBaseUrl.trim()) return;
    const isLocal = isLocalBaseUrl(nextBaseUrl);
    const updateIfOpenAiCompatible = (
      cfg: ModelEndpointConfig | null
    ): ModelEndpointConfig | null => {
      if (!cfg) return cfg;
      if (cfg.provider === 'openai-compatible' || isLocal) {
        return {
          ...cfg,
          provider: 'openai-compatible',
          baseUrl: nextBaseUrl.trim(),
          apiKeySlot: isLocal ? 'NONE' : 'OPENAI_API_KEY',
          model:
            cfg.provider === 'openai-compatible'
              ? cfg.model
              : 'qwen2.5-coder:14b',
        };
      }
      return cfg;
    };
    setFrontierModel((prev) => updateIfOpenAiCompatible(prev));
    setStructuredModel((prev) => updateIfOpenAiCompatible(prev));
  };

  const handleSelectCliSubscription = (
    provider: CliSubscriptionProviderKind
  ) => {
    const preset = config?.presets.find((p) => p.provider === provider);
    if (!preset) return;
    setFrontierModel({ ...preset });
    setStructuredModel({ ...preset });
  };

  const handleSelectLocalModel = (
    endpoint: LocalEndpointStatus,
    modelOverride?: string
  ) => {
    const chosenModel =
      modelOverride ||
      endpoint.models[0] ||
      (endpoint.id === 'ollama' ? 'qwen2.5-coder:14b' : 'local-model');
    const cfg: ModelEndpointConfig = {
      id: `local-${endpoint.id}`,
      label: `Offline ${endpoint.label} (${chosenModel})`,
      provider: 'openai-compatible',
      model: chosenModel,
      baseUrl: endpoint.baseUrl,
      apiKeySlot: 'NONE',
      inputCostPerMillion: 0,
      outputCostPerMillion: 0,
      maxContextTokens: 32768,
    };
    setFrontierModel(cfg);
    setStructuredModel(cfg);
  };

  const handleApplyPresetToTarget = (preset: ModelEndpointConfig) => {
    if (routePreview?.selectedMode === 'freehand') {
      setFrontierModel({ ...preset });
    } else {
      setStructuredModel({ ...preset });
    }
  };

  const handleResetSandbox = async () => {
    setResettingSandbox(true);
    try {
      if (!serverReachable) {
        setSandboxFiles(OFFLINE_DEFAULT_FILES);
        setHistoryContent(OFFLINE_DEFAULT_HISTORY);
        saveOfflineCache({
          files: OFFLINE_DEFAULT_FILES,
          history: OFFLINE_DEFAULT_HISTORY,
          fileContents: OFFLINE_DEFAULT_FILE_CONTENTS,
        });
        return;
      }
      const res = await fetch('/api/sandbox/reset', { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as {
          files: SandboxFileEntry[];
          history: string;
          repoContext?: RepoContextSource[];
          checkpoints?: CheckpointSummary[];
        };
        setSandboxFiles(data.files);
        setHistoryContent(data.history);
        if (data.repoContext) setRepoContextSources(data.repoContext);
        if (data.checkpoints) setCheckpoints(data.checkpoints);
        saveOfflineCache({ files: data.files, history: data.history });
      }
    } finally {
      setResettingSandbox(false);
    }
  };

  const handleCreateCheckpoint = async () => {
    if (!serverReachable) return;
    const res = await fetch('/api/sandbox/checkpoints', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'Manual workspace snapshot' }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        checkpoints: CheckpointSummary[];
      };
      setCheckpoints(data.checkpoints);
    }
  };

  const handleRollbackCheckpoint = async (checkpointId: string) => {
    if (!serverReachable || isRunning) return;
    const res = await fetch(
      `/api/sandbox/checkpoints/${encodeURIComponent(checkpointId)}/rollback`,
      { method: 'POST' }
    );
    if (res.ok) {
      const data = (await res.json()) as {
        files: SandboxFileEntry[];
        history: string;
        repoContext?: RepoContextSource[];
        checkpoints?: CheckpointSummary[];
      };
      setSandboxFiles(data.files);
      setHistoryContent(data.history);
      if (data.repoContext) setRepoContextSources(data.repoContext);
      if (data.checkpoints) setCheckpoints(data.checkpoints);
      saveOfflineCache({ files: data.files, history: data.history });
    }
  };

  const handleRespondApproval = async (
    approvalId: string,
    approved: boolean
  ) => {
    if (activeSession && latestTurn) {
      updateTurnInSession(activeSession.id, latestTurn.id, (t) => ({
        ...t,
        pendingApproval: null,
      }));
    }
    await fetch('/api/harness/approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approvalId, approved }),
    });
  };

  const handleSaveHistory = async (content: string) => {
    saveOfflineCache({
      history: content,
      fileContents: { 'history.md': content },
    });
    setHistoryContent(content);
    if (!serverReachable) {
      return;
    }
    const res = await fetch('/api/sandbox/history', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });
    if (!res.ok) {
      throw new Error('Saved locally in browser cache (server sync failed)');
    }
  };

  const handleNewSession = () => {
    if (isRunning) return;
    const fresh = createEmptySession();
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setTask('');
    setMobileSidebarOpen(false);
  };

  const handleDeleteSession = (id: string) => {
    if (isRunning || sessions.length <= 1) return;
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== id);
      if (activeSessionId === id && remaining[0]) {
        setActiveSessionId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleStopTask = () => {
    abortRef.current?.abort();
    setIsRunning(false);
  };

  const resolveModelWithCustomBase = (
    cfg: ModelEndpointConfig | null
  ): ModelEndpointConfig | null => {
    if (!cfg) return null;
    if (
      cfg.provider === 'openai-compatible' &&
      customBaseUrl.trim() &&
      !isLocalBaseUrl(cfg.baseUrl)
    ) {
      return {
        ...cfg,
        baseUrl: customBaseUrl.trim(),
        apiKeySlot: isLocalBaseUrl(customBaseUrl)
          ? 'NONE'
          : cfg.apiKeySlot,
      };
    }
    return cfg;
  };

  const effectiveFrontier = resolveModelWithCustomBase(frontierModel);
  const effectiveStructured = resolveModelWithCustomBase(structuredModel);
  const targetModel =
    routePreview?.selectedMode === 'freehand'
      ? effectiveFrontier
      : effectiveStructured;
  const activeProvider = targetModel?.provider ?? 'gemini';
  const activeIsCli = isCliSubscriptionProvider(activeProvider);
  const activeIsLocal = Boolean(
    targetModel &&
      (targetModel.apiKeySlot === 'NONE' || isLocalBaseUrl(targetModel.baseUrl))
  );
  const activeByokKey = !activeIsCli
    ? byokKeys[activeProvider as ByokApiProvider]?.trim() || ''
    : '';
  const activeEnvConfigured = Boolean(
    config &&
      !config.strictByok &&
      targetModel &&
      config.keyStatus[targetModel.apiKeySlot]
  );

  const needsAuthBanner = Boolean(
    targetModel &&
      !activeIsCli &&
      !activeIsLocal &&
      !activeByokKey &&
      !activeEnvConfigured
  );

  const authSummaryLabel = activeIsCli
    ? `${activeProvider} (CLI)`
    : activeIsLocal
      ? `${targetModel?.model || 'local'} (local)`
      : activeByokKey
        ? `${activeProvider}: ${maskApiKey(activeByokKey)}`
        : activeEnvConfigured
          ? `${activeProvider}: .env`
          : `${activeProvider}: Key needed`;

  const buildSecondaryLocalFallback = (): ModelEndpointConfig | undefined => {
    const onlineLocal = localEndpoints.find((ep) => ep.available);
    if (onlineLocal) {
      const model =
        onlineLocal.models[0] ||
        (onlineLocal.id === 'ollama' ? 'qwen2.5-coder:14b' : 'local-model');
      return {
        id: `fallback-${onlineLocal.id}`,
        label: `Fallback ${onlineLocal.label}`,
        provider: 'openai-compatible',
        model,
        baseUrl: onlineLocal.baseUrl,
        apiKeySlot: 'NONE',
        inputCostPerMillion: 0,
        outputCostPerMillion: 0,
        maxContextTokens: 32768,
      };
    }
    if (customBaseUrl.trim() && isLocalBaseUrl(customBaseUrl)) {
      return {
        id: 'fallback-custom-local',
        label: 'Fallback Local Endpoint',
        provider: 'openai-compatible',
        model: effectiveStructured?.model || 'local-model',
        baseUrl: customBaseUrl.trim(),
        apiKeySlot: 'NONE',
        inputCostPerMillion: 0,
        outputCostPerMillion: 0,
        maxContextTokens: 32768,
      };
    }
    return undefined;
  };

  const executePrompt = async (
    promptText: string,
    prefToUse: RoutingPreference
  ) => {
    const trimmed = promptText.trim();
    if (!trimmed || isRunning || !activeSession) return;

    const currentTargetModel =
      prefToUse === 'freehand' ||
      (prefToUse === 'auto' && routePreview?.selectedMode === 'freehand')
        ? effectiveFrontier
        : effectiveStructured;
    const currentProvider = currentTargetModel?.provider ?? 'gemini';
    const currentIsCli = isCliSubscriptionProvider(currentProvider);
    const currentIsLocal = Boolean(
      currentTargetModel &&
        (currentTargetModel.apiKeySlot === 'NONE' ||
          isLocalBaseUrl(currentTargetModel.baseUrl))
    );
    const currentByokKey = !currentIsCli
      ? byokKeys[currentProvider as ByokApiProvider]?.trim() || ''
      : '';
    const currentEnvOk = Boolean(
      config &&
        !config.strictByok &&
        currentTargetModel &&
        config.keyStatus[currentTargetModel.apiKeySlot]
    );

    const turnId = `turn-${Date.now()}`;
    const newTurn: HarnessTurn = {
      id: turnId,
      createdAt: new Date().toISOString(),
      prompt: trimmed,
      preference: prefToUse,
      permissionMode,
      routeDecision: routePreview,
      activeMode: null,
      checkpoint: null,
      pendingApproval: null,
      steps: [],
      compactions: [],
      escalation: null,
      completion: null,
      runError: null,
    };

    const sessionId = activeSession.id;
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              title:
                s.turns.length === 0 ? deriveSessionTitle(trimmed) : s.title,
              updatedAt: new Date().toISOString(),
              turns: [...s.turns, newTurn],
            }
          : s
      )
    );
    setTask('');

    if (!serverReachable) {
      updateTurnInSession(sessionId, turnId, (t) => ({
        ...t,
        runError:
          'Offline PWA Cache Mode: start the local Harness Studio server (npm run dev) on your machine to execute bash tools or run offline models (Ollama / LM Studio / llama.cpp).',
      }));
      return;
    }

    if (!isOnline && !currentIsLocal) {
      updateTurnInSession(sessionId, turnId, (t) => ({
        ...t,
        runError:
          'Browser is offline. Configure a local BASE_URL (Ollama, LM Studio, or llama.cpp) or reconnect to reach cloud APIs.',
      }));
      setByokModalOpen(true);
      return;
    }

    if (!currentIsCli && !currentIsLocal && !currentByokKey && !currentEnvOk) {
      updateTurnInSession(sessionId, turnId, (t) => ({
        ...t,
        runError: `Please enter your own ${currentProvider} API key, configure a local BASE_URL with placeholder "local", set ${currentTargetModel?.apiKeySlot ?? 'the key'} in .env, or select a CLI subscription.`,
      }));
      setByokModalOpen(true);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsRunning(true);
    setActiveMode(null);
    stepsCountRef.current = 0;

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (currentByokKey) {
        headers['X-BYOK-API-Key'] = currentByokKey;
      } else if (currentIsLocal) {
        headers['X-BYOK-API-Key'] = 'local';
      }
      if (byokKeys.gemini?.trim()) {
        headers['X-BYOK-Gemini-Key'] = byokKeys.gemini.trim();
      }
      if (byokKeys['openai-compatible']?.trim()) {
        headers['X-BYOK-OpenAI-Key'] = byokKeys['openai-compatible'].trim();
      } else if (customBaseUrl.trim() && isLocalBaseUrl(customBaseUrl)) {
        headers['X-BYOK-OpenAI-Key'] = 'local';
      }
      if (byokKeys.anthropic?.trim()) {
        headers['X-BYOK-Anthropic-Key'] = byokKeys.anthropic.trim();
      }

      const res = await fetch('/api/harness/run', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          task: trimmed,
          preference: prefToUse,
          permissionMode,
          maxRetries,
          frontierModel: effectiveFrontier,
          structuredModel: effectiveStructured,
          fallbackLocalModel: buildSecondaryLocalFallback(),
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => 'Failed to start task');
        updateTurnInSession(sessionId, turnId, (t) => ({
          ...t,
          runError: errText,
        }));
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
              updateTurnInSession(sessionId, turnId, (t) => ({
                ...t,
                routeDecision: event.decision,
              }));
              break;
            case 'repo_context':
              setRepoContextSources(event.sources);
              break;
            case 'checkpoint':
              setCheckpoints((prev) => [event.checkpoint, ...prev].slice(0, 20));
              updateTurnInSession(sessionId, turnId, (t) => ({
                ...t,
                checkpoint: event.checkpoint,
              }));
              break;
            case 'approval_request':
              updateTurnInSession(sessionId, turnId, (t) => ({
                ...t,
                pendingApproval: event,
              }));
              break;
            case 'approval_resolved':
              updateTurnInSession(sessionId, turnId, (t) => ({
                ...t,
                pendingApproval: null,
              }));
              break;
            case 'mode_start':
              setActiveMode(event.mode);
              updateTurnInSession(sessionId, turnId, (t) => ({
                ...t,
                activeMode: event.mode,
              }));
              break;
            case 'compaction':
              updateTurnInSession(sessionId, turnId, (t) => ({
                ...t,
                compactions: [
                  ...t.compactions,
                  {
                    stepIndex: stepsCountRef.current,
                    beforeTokens: event.beforeTokens,
                    afterTokens: event.afterTokens,
                    summary: event.summary,
                    preservedRules: event.preservedRules,
                    preservedDiff: event.preservedDiff,
                  },
                ],
              }));
              break;
            case 'step':
              stepsCountRef.current += 1;
              updateTurnInSession(sessionId, turnId, (t) => ({
                ...t,
                steps: [...t.steps, event.telemetry],
              }));
              break;
            case 'escalation':
              updateTurnInSession(sessionId, turnId, (t) => ({
                ...t,
                escalation: event.payload,
              }));
              break;
            case 'history_updated':
              setHistoryContent(event.content);
              break;
            case 'complete':
              updateTurnInSession(sessionId, turnId, (t) => ({
                ...t,
                pendingApproval: null,
                completion: {
                  success: event.success,
                  finalMode: event.finalMode,
                  escalated: event.escalated,
                  summary: event.summary,
                  blockerReport: event.blockerReport,
                  totalUsage: event.totalUsage,
                  totalDurationMs: event.totalDurationMs,
                  workspaceDiff: event.workspaceDiff,
                  checkpointId: event.checkpointId,
                },
              }));
              void refreshSandbox();
              break;
            case 'error':
              updateTurnInSession(sessionId, turnId, (t) => ({
                ...t,
                pendingApproval: null,
                runError: event.message,
              }));
              break;
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const msg = err instanceof Error ? err.message : 'Run interrupted';
        updateTurnInSession(sessionId, turnId, (t) => ({
          ...t,
          pendingApproval: null,
          runError: msg,
        }));
      }
    } finally {
      setIsRunning(false);
    }
  };

  const handleSelectScenario = (scenario: StarterScenario) => {
    setTask(scenario.prompt);
    setPreference(scenario.preference);
  };

  return (
    <div className="h-screen overflow-hidden bg-[#faf9f7] dark:bg-[#111113] text-zinc-900 dark:text-zinc-100 flex">
      {/* Left Claude Code Sidebar */}
      <AppSidebar
        open={sidebarOpen || mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onCollapseDesktop={() => setSidebarOpen(false)}
        sessions={sessions}
        activeSessionId={activeSession?.id ?? ''}
        onSelectSession={setActiveSessionId}
        onNewSession={handleNewSession}
        onDeleteSession={handleDeleteSession}
        sandboxDir={config?.sandboxDir ?? 'sandbox'}
        files={sandboxFiles}
        selectedFilePath={selectedFilePath}
        onSelectFile={(filePath) => {
          setSelectedFilePath(filePath);
          setInspectorTab('files');
          setInspectorOpen(true);
        }}
        onRefreshSandbox={refreshSandbox}
        onResetSandbox={handleResetSandbox}
        resettingSandbox={resettingSandbox}
        isRunning={isRunning}
        isOnline={isOnline}
        serverReachable={serverReachable}
        authSummaryLabel={authSummaryLabel}
        onOpenByokModal={() => setByokModalOpen(true)}
      />

      {/* Center Session Viewport */}
      <div className="flex-1 min-w-0 flex flex-col h-full">
        {/* Compact Top Session Header */}
        <header className="h-12 px-4 sm:px-6 border-b border-zinc-200 dark:border-zinc-800 bg-[#faf9f7] dark:bg-[#111113] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {(!sidebarOpen || !mobileSidebarOpen) && (
              <button
                type="button"
                onClick={() => {
                  setSidebarOpen(true);
                  setMobileSidebarOpen(true);
                }}
                aria-label="Open sidebar"
                className={`p-1.5 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 rounded-md hover:bg-zinc-200/60 dark:hover:bg-zinc-800 cursor-pointer ${
                  sidebarOpen ? 'lg:hidden' : ''
                }`}
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}
            <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              {activeSession?.title || 'New Session'}
            </span>
            {routePreview && (
              <span className="hidden md:inline text-xs font-mono text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                ·{' '}
                {routePreview.selectedMode === 'freehand'
                  ? 'FreeHand'
                  : 'Structured'}{' '}
                · {permissionMode}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label={
                darkMode ? 'Switch to light mode' : 'Switch to dark mode'
              }
              className="p-1.5 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 rounded-md hover:bg-zinc-200/60 dark:hover:bg-zinc-800 cursor-pointer"
            >
              {darkMode ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setInspectorOpen((prev) => !prev)}
              aria-label={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:text-zinc-300 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {inspectorOpen ? (
                <PanelRightClose className="w-3.5 h-3.5" />
              ) : (
                <PanelRightOpen className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">Inspector</span>
            </button>
          </div>
        </header>

        {!config || !effectiveFrontier || !effectiveStructured ? (
          <div className="flex-1 p-8 max-w-3xl mx-auto w-full space-y-4">
            <div className="h-6 w-64 bg-zinc-200/70 dark:bg-zinc-800 rounded" />
            <div className="h-4 w-96 bg-zinc-200/50 dark:bg-zinc-800/70 rounded" />
          </div>
        ) : (
          <>
            <SessionStream
              turns={activeSession?.turns ?? []}
              isRunning={isRunning}
              sandboxDir={config.sandboxDir}
              repoContextSources={repoContextSources}
              frontierModel={effectiveFrontier}
              structuredModel={effectiveStructured}
              needsAuthBanner={needsAuthBanner}
              activeProviderLabel={activeProvider}
              onOpenByokModal={() => setByokModalOpen(true)}
              onSelectScenario={handleSelectScenario}
              onInspectFiles={() => {
                setInspectorTab('files');
                setInspectorOpen(true);
              }}
              onInspectDiff={() => {
                setInspectorTab('telemetry');
                setInspectorOpen(true);
              }}
              onRespondApproval={handleRespondApproval}
              onRollbackCheckpoint={handleRollbackCheckpoint}
            />

            <PromptComposer
              task={task}
              onTaskChange={setTask}
              preference={preference}
              onPreferenceChange={setPreference}
              permissionMode={permissionMode}
              onPermissionModeChange={setPermissionMode}
              maxRetries={maxRetries}
              onMaxRetriesChange={setMaxRetries}
              routePreview={routePreview}
              frontierModel={effectiveFrontier}
              structuredModel={effectiveStructured}
              presets={config.presets}
              cliSessions={cliSessions}
              localEndpoints={localEndpoints}
              onApplyPresetToTarget={handleApplyPresetToTarget}
              onSelectLocalModel={handleSelectLocalModel}
              onOpenByokModal={() => setByokModalOpen(true)}
              isRunning={isRunning}
              onRunTask={() => void executePrompt(task, preference)}
              onStopTask={handleStopTask}
            />
          </>
        )}
      </div>

      {/* Right Inspector Panel */}
      {config && effectiveFrontier && effectiveStructured && (
        <InspectorDrawer
          open={inspectorOpen}
          activeTab={inspectorTab}
          onChangeTab={setInspectorTab}
          onClose={() => setInspectorOpen(false)}
          latestTurn={latestTurn}
          isRunning={isRunning}
          activeMode={activeMode}
          routePreview={routePreview}
          maxRetries={maxRetries}
          sandboxDir={config.sandboxDir}
          repoContextSources={repoContextSources}
          checkpoints={checkpoints}
          onCreateCheckpoint={handleCreateCheckpoint}
          onRollbackCheckpoint={handleRollbackCheckpoint}
          selectedFilePath={selectedFilePath}
          onSelectFilePath={setSelectedFilePath}
          historyContent={historyContent}
          serverReachable={serverReachable}
          onSaveHistory={handleSaveHistory}
          frontierModel={effectiveFrontier}
          structuredModel={effectiveStructured}
          onChangeFrontier={setFrontierModel}
          onChangeStructured={setStructuredModel}
          presets={config.presets}
          keyStatus={config.keyStatus}
          cliSessions={cliSessions}
          localEndpoints={localEndpoints}
          onRefreshLocalEndpoints={refreshLocalEndpoints}
          onSelectLocalModel={handleSelectLocalModel}
          strictByok={config.strictByok}
          byokKeys={byokKeys}
          onOpenByokModal={() => setByokModalOpen(true)}
          freehandWordCount={config.prompts.freehandWordCount}
          freehandPrompt={config.prompts.freehandPrompt}
          structuredPrompt={config.prompts.structuredPrompt}
        />
      )}

      <ByokAuthModal
        open={byokModalOpen}
        onClose={() => setByokModalOpen(false)}
        byokKeys={byokKeys}
        onSaveByokKeys={handleSaveByokKeys}
        customBaseUrl={customBaseUrl}
        onSaveCustomBaseUrl={handleSaveCustomBaseUrl}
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
        localEndpoints={localEndpoints}
        onRefreshLocalEndpoints={refreshLocalEndpoints}
        onSelectLocalModel={handleSelectLocalModel}
      />
    </div>
  );
}
