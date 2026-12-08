import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  DashboardCircleIcon,
  Moon01Icon,
  Robot01Icon,
  Settings01Icon,
  Shield01Icon,
  Sun01Icon,
  Task01Icon,
} from '@hugeicons/core-free-icons';
import type { LocalNodeStatusSnapshot } from '@opc/local-node';
import type {
  Agent,
  Approval,
  HarnessKind,
  LiveEvent,
  PairedNode,
  RunStreamChunk,
  Task,
  TaskRun,
} from '@opc/shared';
import { GlassBadge, GlassButton, GlassTabs } from '@/components/liquid-glass';
import { GlassSearch, type GlassSearchLayer } from '@/components/liquid-glass/glass-search';
import { GlassToaster, toast } from '@/components/liquid-glass/glass-toast';
import { ControlPlaneApiClient } from '@/lib/api';
import { AgentsPage } from '@/pages/AgentsPage';
import { ApprovalsPage } from '@/pages/ApprovalsPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { TasksPage } from '@/pages/TasksPage';
import type { DesktopPublicConfig, ThemeMode } from '../electron/main/config.js';
import type { SaveSettingsPayload } from '../electron/main/ipc.js';

type NavTab = 'dashboard' | 'agents' | 'tasks' | 'approvals' | 'settings';

const NAV_OPTIONS = [
  {
    value: 'dashboard',
    label: 'Overview',
    icon: <HugeiconsIcon icon={DashboardCircleIcon} />,
  },
  {
    value: 'agents',
    label: 'Agents',
    icon: <HugeiconsIcon icon={Robot01Icon} />,
  },
  {
    value: 'tasks',
    label: 'Tasks',
    icon: <HugeiconsIcon icon={Task01Icon} />,
  },
  {
    value: 'approvals',
    label: 'Approvals',
    icon: <HugeiconsIcon icon={Shield01Icon} />,
  },
  {
    value: 'settings',
    label: 'Settings',
    icon: <HugeiconsIcon icon={Settings01Icon} />,
  },
] as const;

const FALLBACK_CONFIG: DesktopPublicConfig = {
  nodeId: 'browser-preview',
  mode: 'local-dev',
  controlPlaneUrl: 'http://127.0.0.1:3100',
  supabaseUrl: '',
  supabaseAnonKey: '',
  theme: 'system',
  customPaths: {},
  hasAuthToken: true,
};

function applyThemeToDom(theme: ThemeMode): void {
  try {
    localStorage.setItem('opc-theme', theme);
  } catch {
    // Ignore storage errors
  }
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const resolved = theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme;
  document.documentElement.dataset.theme = resolved;
}

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [config, setConfig] = useState<DesktopPublicConfig>(FALLBACK_CONFIG);
  const [nodeStatus, setNodeStatus] = useState<LocalNodeStatusSnapshot | null>(null);
  const [nodes, setNodes] = useState<PairedNode[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [runs, setRuns] = useState<TaskRun[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [runChunks, setRunChunks] = useState<Record<string, RunStreamChunk[]>>({});
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

  const apiRef = useRef(
    new ControlPlaneApiClient({
      baseUrl: FALLBACK_CONFIG.controlPlaneUrl,
      token: 'opc-local-dev-token',
    }),
  );

  const loadWorkspaceData = useCallback(async () => {
    const api = apiRef.current;
    const [nodesRes, agentsRes, tasksRes, approvalsRes] = await Promise.all([
      api.listNodes(),
      api.listAgents(),
      api.listTasks(),
      api.listApprovals(),
    ]);
    setNodes(nodesRes.nodes);
    setAgents(agentsRes.agents);
    setTasks(tasksRes.tasks);
    setRuns(tasksRes.runs);
    setApprovals(approvalsRes.approvals);
  }, []);

  const appendChunk = useCallback((chunk: RunStreamChunk) => {
    setRunChunks((prev) => {
      const existing = prev[chunk.runId] ?? [];
      if (existing.some((c) => c.seq === chunk.seq && c.timestamp === chunk.timestamp)) {
        return prev;
      }
      return {
        ...prev,
        [chunk.runId]: [...existing.slice(-1_500), chunk],
      };
    });
  }, []);

  useEffect(() => {
    let cleanupLive: (() => void) | null = null;
    let cancelled = false;

    const init = async () => {
      if (window.opc) {
        const boot = await window.opc.getBootstrap();
        if (cancelled) return;
        setConfig(boot.config);
        setNodeStatus(boot.nodeStatus);
        applyThemeToDom(boot.config.theme);
        apiRef.current.setConfig({
          baseUrl: boot.config.controlPlaneUrl,
          token: boot.authToken,
        });
      } else {
        applyThemeToDom(FALLBACK_CONFIG.theme);
      }

      await loadWorkspaceData().catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Unable to reach Control Plane');
      });

      cleanupLive = apiRef.current.connectLiveEvents((event: LiveEvent) => {
        if (event.type === 'node.updated') {
          setNodes((prev) => {
            const exists = prev.some((n) => n.id === event.node.id);
            return exists
              ? prev.map((n) => (n.id === event.node.id ? event.node : n))
              : [...prev, event.node];
          });
        } else if (event.type === 'agent.updated') {
          setAgents((prev) => {
            const exists = prev.some((a) => a.id === event.agent.id);
            return exists
              ? prev.map((a) => (a.id === event.agent.id ? event.agent : a))
              : [...prev, event.agent];
          });
        } else if (event.type === 'task.updated') {
          setTasks((prev) => {
            const exists = prev.some((t) => t.id === event.task.id);
            return exists
              ? prev.map((t) => (t.id === event.task.id ? event.task : t))
              : [event.task, ...prev];
          });
        } else if (event.type === 'run.started' || event.type === 'run.updated') {
          setRuns((prev) => {
            const exists = prev.some((r) => r.id === event.run.id);
            return exists
              ? prev.map((r) => (r.id === event.run.id ? event.run : r))
              : [event.run, ...prev];
          });
        } else if (event.type === 'run.chunk') {
          appendChunk(event.chunk);
        } else if (event.type === 'approval.updated') {
          setApprovals((prev) => {
            const exists = prev.some((a) => a.id === event.approval.id);
            return exists
              ? prev.map((a) => (a.id === event.approval.id ? event.approval : a))
              : [event.approval, ...prev];
          });
        }
      });
    };

    void init();

    const unsubNode = window.opc?.onNodeStatus((status) => setNodeStatus(status));
    const unsubChunk = window.opc?.onRunChunk((chunk) => appendChunk(chunk));
    const unsubAuth = window.opc?.onAuthCallback(({ token }) => {
      apiRef.current.setConfig({
        baseUrl: apiRef.current.getBaseUrl(),
        token,
      });
      toast.success('Signed in via Supabase OAuth');
      void loadWorkspaceData();
    });

    return () => {
      cancelled = true;
      cleanupLive?.();
      unsubNode?.();
      unsubChunk?.();
      unsubAuth?.();
    };
  }, [appendChunk, loadWorkspaceData]);

  // Listen to macOS system appearance changes when theme is set to 'system'
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (config.theme === 'system') {
        applyThemeToDom('system');
      }
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [config.theme]);

  // Load persisted logs when selecting a historical run
  useEffect(() => {
    const task = tasks.find((t) => t.id === selectedTaskId) ?? tasks[0];
    const runId = task?.latestRunId;
    if (!runId || runChunks[runId]) return;

    const loadLogs = async () => {
      const localChunks = window.opc ? await window.opc.getRunLog(runId) : [];
      if (localChunks.length > 0) {
        setRunChunks((prev) => ({ ...prev, [runId]: localChunks }));
        return;
      }
      const res = await apiRef.current.getRunLogs(runId).catch(() => null);
      if (res?.chunks?.length) {
        setRunChunks((prev) => ({ ...prev, [runId]: res.chunks }));
      }
    };
    void loadLogs();
  }, [runChunks, selectedTaskId, tasks]);

  const searchLayers: GlassSearchLayer[] = useMemo(
    () => [
      {
        value: 'views',
        label: 'Views',
        icon: <HugeiconsIcon icon={DashboardCircleIcon} />,
        items: [
          { value: 'dashboard', label: 'Overview', description: 'Mac node & harness status' },
          { value: 'agents', label: 'Agents', description: 'Codex & Antigravity profiles' },
          { value: 'tasks', label: 'Tasks', description: 'Worktree runs & live logs' },
          { value: 'approvals', label: 'Approvals', description: 'Human-in-the-loop gate' },
          { value: 'settings', label: 'Settings', description: 'Supabase & local paths' },
        ],
      },
      {
        value: 'agents',
        label: 'Agents',
        icon: <HugeiconsIcon icon={Robot01Icon} />,
        items: agents.map((a) => ({
          value: a.id,
          label: a.name,
          description: `${a.harness} · ${a.role}`,
        })),
      },
      {
        value: 'tasks',
        label: 'Tasks',
        icon: <HugeiconsIcon icon={Task01Icon} />,
        items: tasks.map((t) => ({
          value: t.id,
          label: t.title,
          description: t.status,
        })),
      },
    ],
    [agents, tasks],
  );

  const handleThemeChange = async (theme: ThemeMode) => {
    applyThemeToDom(theme);
    setConfig((prev) => ({ ...prev, theme }));
    if (window.opc) {
      await window.opc.setTheme(theme);
    }
  };

  const handleToggleLightDark = () => {
    const isCurrentlyDark = document.documentElement.dataset.theme === 'dark';
    void handleThemeChange(isCurrentlyDark ? 'light' : 'dark');
  };

  const handleSaveSettings = async (payload: SaveSettingsPayload) => {
    if (window.opc) {
      const next = await window.opc.saveSettings(payload);
      setConfig(next.config);
      setNodeStatus(next.nodeStatus);
      apiRef.current.setConfig({
        baseUrl: next.config.controlPlaneUrl,
        token: next.authToken,
      });
    } else {
      apiRef.current.setConfig({
        baseUrl: payload.controlPlaneUrl,
        token: payload.authToken ?? 'opc-local-dev-token',
      });
    }
    await loadWorkspaceData();
  };

  const pickDirectory = async () => {
    if (!window.opc) {
      toast('Folder picker requires the Electron desktop app');
      return null;
    }
    return window.opc.pickDirectory();
  };

  const isDarkActive =
    config.theme === 'dark' ||
    (config.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div className="opc-backdrop grid h-dvh grid-rows-[auto_minmax(0,1fr)] overflow-hidden">
      <GlassToaster title="OPC Studio" />

      {/* Top macOS hiddenInset titlebar & 48px Glass control row */}
      <header className="app-drag flex h-16 items-center justify-between gap-4 border-b border-[var(--border)] px-4 pl-24">
        <div className="app-no-drag flex items-center gap-3">
          <span className="text-sm font-semibold tracking-tight">OPC Studio</span>
          <GlassBadge>{nodeStatus?.connected ? 'online' : 'offline'}</GlassBadge>
        </div>

        <div className="app-no-drag flex items-center gap-3">
          <GlassTabs
            aria-label="Primary Navigation"
            size="lg"
            options={NAV_OPTIONS}
            value={activeTab}
            onValueChange={setActiveTab}
          />
        </div>

        <div className="app-no-drag flex items-center gap-2">
          <GlassSearch
            label="Command Search"
            placeholder="Search agents, tasks…"
            layers={searchLayers}
            className="w-60"
            onAction={(item, layer) => {
              if (layer.value === 'views') {
                setActiveTab(item.value as NavTab);
              } else if (layer.value === 'agents') {
                setActiveTab('agents');
              } else if (layer.value === 'tasks') {
                setSelectedTaskId(item.value);
                setActiveTab('tasks');
              }
            }}
          />
          <GlassButton
            size="lg"
            aria-label="Toggle Light or Dark Theme"
            className="w-12 !px-0"
            icon={<HugeiconsIcon icon={isDarkActive ? Sun01Icon : Moon01Icon} />}
            onClick={handleToggleLightDark}
          />
        </div>
      </header>

      {/* Main Content Stage */}
      <main className="min-h-0 p-4">
        {activeTab === 'dashboard' && (
          <DashboardPage
            mode={config.mode}
            controlPlaneUrl={config.controlPlaneUrl}
            nodeStatus={nodeStatus}
            capabilities={nodeStatus?.capabilities ?? nodes[0]?.capabilities ?? null}
            nodes={nodes}
            agents={agents}
            tasks={tasks}
            approvals={approvals}
            onRefreshEnv={async () => {
              if (window.opc) {
                const caps = await window.opc.detectEnvironment();
                setNodeStatus((prev) => (prev ? { ...prev, capabilities: caps } : prev));
                toast.success('Mac harness scan complete');
              } else {
                await loadWorkspaceData();
              }
            }}
            onReconnectNode={async () => {
              if (window.opc) {
                const next = await window.opc.reconnectNode();
                setNodeStatus(next);
                toast('Reconnecting Mac node to Control Plane');
              }
            }}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'agents' && (
          <AgentsPage
            agents={agents}
            onPickDirectory={pickDirectory}
            onCreateAgent={async (input: {
              name: string;
              role: string;
              harness: HarnessKind;
              model: string | null;
              systemPrompt: string;
              defaultRepoPath: string | null;
            }) => {
              const { agent } = await apiRef.current.createAgent(input);
              setAgents((prev) =>
                prev.some((a) => a.id === agent.id) ? prev : [...prev, agent],
              );
            }}
            onDeleteAgent={async (agentId) => {
              await apiRef.current.deleteAgent(agentId);
              setAgents((prev) => prev.filter((a) => a.id !== agentId));
            }}
          />
        )}

        {activeTab === 'tasks' && (
          <TasksPage
            agents={agents}
            tasks={tasks}
            runs={runs}
            runChunks={runChunks}
            selectedTaskId={selectedTaskId}
            onSelectTask={setSelectedTaskId}
            onPickDirectory={pickDirectory}
            onCreateTask={async (input) => {
              const res = await apiRef.current.createTask(input);
              setTasks((prev) =>
                prev.some((t) => t.id === res.task.id) ? prev : [res.task, ...prev],
              );
              const createdRun = res.run;
              if (createdRun) {
                setRuns((prev) =>
                  prev.some((r) => r.id === createdRun.id) ? prev : [createdRun, ...prev],
                );
              }
              const createdApproval = res.approval;
              if (createdApproval) {
                setApprovals((prev) =>
                  prev.some((a) => a.id === createdApproval.id)
                    ? prev
                    : [createdApproval, ...prev],
                );
              }
              return res.task;
            }}
            onRunTask={async (taskId) => {
              const { run } = await apiRef.current.runTask(taskId);
              setRuns((prev) =>
                prev.some((r) => r.id === run.id) ? prev : [run, ...prev],
              );
              setTasks((prev) =>
                prev.map((t) =>
                  t.id === taskId ? { ...t, status: 'running', latestRunId: run.id } : t,
                ),
              );
              toast.success('Run dispatched to Mac node');
            }}
            onCancelTask={async (taskId) => {
              await apiRef.current.cancelTask(taskId);
              toast('Stop signal sent');
            }}
          />
        )}

        {activeTab === 'approvals' && (
          <ApprovalsPage
            approvals={approvals}
            tasks={tasks}
            onApprove={async (approvalId) => {
              const res = await apiRef.current.approve(approvalId);
              setApprovals((prev) =>
                prev.map((a) => (a.id === approvalId ? res.approval : a)),
              );
              const dispatchedRun = res.run;
              if (dispatchedRun) {
                setRuns((prev) =>
                  prev.some((r) => r.id === dispatchedRun.id)
                    ? prev
                    : [dispatchedRun, ...prev],
                );
              }
              await loadWorkspaceData();
            }}
            onReject={async (approvalId) => {
              const res = await apiRef.current.reject(approvalId);
              setApprovals((prev) =>
                prev.map((a) => (a.id === approvalId ? res.approval : a)),
              );
              await loadWorkspaceData();
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsPage
            config={config}
            onSaveSettings={handleSaveSettings}
            onStartOAuth={async (provider) => {
              if (!window.opc) {
                throw new Error('OAuth flow requires the Electron desktop app');
              }
              await window.opc.startOAuth(provider);
            }}
            onThemeChange={handleThemeChange}
            onPickDirectory={pickDirectory}
          />
        )}
      </main>
    </div>
  );
}
