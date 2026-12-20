/* API client: every request carries the dev identity header (real auth replaces this later). */
const BASE = '/api/v1';
const USER_KEY = 'sc.user';

export const getUser = () => localStorage.getItem(USER_KEY) || 'daniel';
export const setUser = (login: string) => localStorage.setItem(USER_KEY, login);

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { 'Content-Type': 'application/json', 'X-Dev-User': getUser(), ...(init.headers || {}) },
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = body.error || {};
    throw new ApiError(res.status, e.code || 'HTTP_ERROR', e.message || res.statusText);
  }
  return body as T;
}
const post = <T>(path: string, data?: unknown) =>
  req<T>(path, { method: 'POST', body: data === undefined ? undefined : JSON.stringify(data) });

/* ---------- types ---------- */
export type UserBrief = { id: string; login: string; name: string };
export type Gate = { name: string; status: 'pass' | 'fail'; detail?: string; errors?: { loc: unknown[]; msg: string }[] };
export type Verification = { passed: boolean; gates: Gate[] } | null;
export type Run = {
  id: string; number: string; project_id: string; kind: 'chat' | 'clarify' | 'code'; title: string;
  requirement: { id: string; number: string } | null; runner: string; state: string; stop_reason: string | null;
  cycle_count: number; max_repairs: number; initiator: UserBrief | null; responsible: UserBrief | null;
  trace_id: string; prompt_tokens: number | null; completion_tokens: number | null; verification: Verification;
  created_at: string; started_at: string | null; finished_at: string | null;
  input?: Record<string, unknown>; output?: Record<string, unknown> | null;
};
export type Cycle = {
  seq: number; input: { task: string; feedback: string | null }; diff: string | null; harness_stop: string | null;
  rounds: number; verify_result: Verification; decision: string | null; reason: string | null;
};
export type ModelCall = { cycle: number | null; round: number; provider: string; model: string;
  prompt_tokens: number | null; completion_tokens: number | null; latency_ms: number; status: string; error: string | null };
export type ToolCall = { cycle: number | null; round: number; name: string; args: Record<string, unknown>;
  allowed: boolean; status: string; result_summary: string | null; duration_ms: number };
export type Project = { id: string; key: string; name: string; description: string;
  owner: { login: string; name: string } | null; members: number; requirements: number; runs: number; my_role: string | null };
export type Member = { login: string; name: string; role: string };
export type Requirement = {
  id: string; number: string; title: string; status: string; assignee: UserBrief | null; created_by: UserBrief | null;
  created_at: string; raw_text?: string; user_story?: string | null; acceptance_criteria?: string[];
  tasks?: { id: string; seq: number; title: string; status: string }[];
  runs?: { id: string; number: string; kind: string; state: string }[];
};
export type Session = { id: string; title: string; status: 'done' | 'running' | 'failed'; created_at: string;
  messages?: { id: string; role: 'user' | 'assistant'; content: string; run: Run | null }[] };
export type Roadmap = { current_version: string; versions: { version: string; title: string; modules: string[] }[] };
type Started = { mode: string; run: Run };

/* ---------- endpoints ---------- */
export const api = {
  projects: () => req<Project[]>('/projects'),
  project: (key: string) => req<Project>(`/projects/${key}`),
  members: (key: string) => req<Member[]>(`/projects/${key}/members`),
  requirements: (key: string) => req<Requirement[]>(`/projects/${key}/requirements`),
  createRequirement: (key: string, title: string, raw_text: string) =>
    post<Requirement>(`/projects/${key}/requirements`, { title, raw_text }),
  requirement: (id: string) => req<Requirement>(`/requirements/${id}`),
  clarify: (id: string) => post<Started>(`/requirements/${id}/clarify`),
  accept: (id: string, acceptance_criteria: number[], tasks: number[]) =>
    post<Requirement>(`/requirements/${id}/accept-clarification`, { acceptance_criteria, tasks }),
  runs: (project?: string) => req<Run[]>(`/runs${project ? `?project=${project}` : ''}`),
  run: (id: string) => req<Run>(`/runs/${id}`),
  cycles: (id: string) => req<Cycle[]>(`/runs/${id}/cycles`),
  modelCalls: (id: string) => req<ModelCall[]>(`/runs/${id}/model-calls`),
  toolCalls: (id: string) => req<ToolCall[]>(`/runs/${id}/tool-calls`),
  startCode: (project_key: string, task: string, requirement?: string) =>
    post<Started>('/runs', { project_key, task, requirement }),
  handoff: (id: string) => post<Run>(`/runs/${id}/handoff`, { reason: '工作台手动转人工' }),
  cancel: (id: string) => post<Run>(`/runs/${id}/cancel`, { reason: '工作台手动取消' }),
  sessions: (project: string) => req<Session[]>(`/sessions?project=${project}`),
  session: (id: string) => req<Session>(`/sessions/${id}`),
  createSession: (project_key: string) => post<Session>('/sessions', { project_key }),
  sendMessage: (id: string, content: string) => post<Started>(`/sessions/${id}/messages`, { content }),
  roadmap: () => req<Roadmap>('/meta/roadmap'),
};

/* ---------- SSE via fetch (EventSource cannot send the identity header) ---------- */
export function streamRunEvents(runId: string, onEvent: (type: string) => void): () => void {
  const ctrl = new AbortController();
  (async () => {
    try {
      const res = await fetch(`${BASE}/runs/${runId}/events`, { headers: { 'X-Dev-User': getUser() }, signal: ctrl.signal });
      if (!res.ok || !res.body) return;
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buf += value;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const type = block.split('\n').find(l => l.startsWith('event: '))?.slice(7);
          if (type) onEvent(type);
        }
      }
    } catch { /* aborted or network drop: caller falls back to refetch */ }
  })();
  return () => ctrl.abort();
}
