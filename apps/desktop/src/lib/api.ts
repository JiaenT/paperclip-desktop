import type {
  Agent,
  Approval,
  HarnessKind,
  LiveEvent,
  PairedNode,
  RunStreamChunk,
  Task,
  TaskRun,
  Workspace,
} from '@opc/shared';

export interface ApiClientConfig {
  baseUrl: string;
  token: string | null;
}

export interface HealthResponse {
  status: string;
  mode: 'local-dev' | 'supabase';
  onlineNodes: number;
  harnesses: HarnessKind[];
  timestamp: string;
}

export class ControlPlaneApiClient {
  constructor(private config: ApiClientConfig) {}

  setConfig(next: ApiClientConfig): void {
    this.config = next;
  }

  getBaseUrl(): string {
    return this.config.baseUrl.replace(/\/+$/, '');
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (this.config.token) {
      headers.set('Authorization', `Bearer ${this.config.token}`);
    }
    const res = await fetch(`${this.getBaseUrl()}${path}`, {
      ...init,
      headers,
    });
    if (!res.ok) {
      const payload = await res.json().catch(() => null) as { error?: string } | null;
      throw new Error(payload?.error || `HTTP ${res.status}`);
    }
    if (res.status === 204) {
      return undefined as T;
    }
    return (await res.json()) as T;
  }

  getHealth(): Promise<HealthResponse> {
    return this.request('/api/health');
  }

  getWorkspace(): Promise<{ workspace: Workspace }> {
    return this.request('/api/workspace');
  }

  listNodes(): Promise<{ nodes: PairedNode[] }> {
    return this.request('/api/nodes');
  }

  listAgents(): Promise<{ agents: Agent[] }> {
    return this.request('/api/agents');
  }

  createAgent(input: {
    name: string;
    role: string;
    harness: HarnessKind;
    model: string | null;
    systemPrompt: string;
    defaultRepoPath: string | null;
  }): Promise<{ agent: Agent }> {
    return this.request('/api/agents', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  deleteAgent(id: string): Promise<void> {
    return this.request(`/api/agents/${id}`, { method: 'DELETE' });
  }

  listTasks(): Promise<{ tasks: Task[]; runs: TaskRun[] }> {
    return this.request('/api/tasks');
  }

  createTask(input: {
    agentId: string;
    assignedNodeId?: string | null;
    title: string;
    prompt: string;
    repoPath: string | null;
    useWorktree: boolean;
    requiresApproval: boolean;
  }): Promise<{ task: Task; approval: Approval | null; run: TaskRun | null }> {
    return this.request('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  runTask(taskId: string): Promise<{ run: TaskRun }> {
    return this.request(`/api/tasks/${taskId}/run`, { method: 'POST' });
  }

  cancelTask(taskId: string): Promise<{ cancelled: boolean }> {
    return this.request(`/api/tasks/${taskId}/cancel`, { method: 'POST' });
  }

  getRunLogs(runId: string): Promise<{ runId: string; chunks: RunStreamChunk[] }> {
    return this.request(`/api/runs/${runId}/logs`);
  }

  listApprovals(): Promise<{ approvals: Approval[] }> {
    return this.request('/api/approvals');
  }

  approve(approvalId: string): Promise<{ approval: Approval; run: TaskRun | null }> {
    return this.request(`/api/approvals/${approvalId}/approve`, { method: 'POST' });
  }

  reject(approvalId: string): Promise<{ approval: Approval; task: Task | null }> {
    return this.request(`/api/approvals/${approvalId}/reject`, { method: 'POST' });
  }

  connectLiveEvents(onEvent: (event: LiveEvent) => void): () => void {
    const parsed = new URL(this.getBaseUrl());
    parsed.protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    parsed.pathname = '/ws/live';
    if (this.config.token) {
      parsed.searchParams.set('token', this.config.token);
    }

    let closed = false;
    let socket: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const open = () => {
      if (closed) return;
      socket = new WebSocket(parsed.toString());
      socket.onmessage = (msg) => {
        try {
          onEvent(JSON.parse(String(msg.data)) as LiveEvent);
        } catch {
          // Ignore malformed event
        }
      };
      socket.onclose = () => {
        if (!closed) {
          retryTimer = setTimeout(open, 2_000);
        }
      };
    };

    open();

    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      socket?.close();
    };
  }
}
