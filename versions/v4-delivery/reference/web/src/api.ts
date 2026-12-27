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
  id: string; number: string; project_id: string; kind: 'chat' | 'clarify' | 'code' | 'workflow'; title: string;
  requirement: { id: string; number: string } | null; runner: string; state: string; stop_reason: string | null;
  cycle_count: number; max_repairs: number; initiator: UserBrief | null; responsible: UserBrief | null;
  trace_id: string; prompt_tokens: number | null; completion_tokens: number | null; verification: Verification;
  created_at: string; started_at: string | null; finished_at: string | null;
  input?: Record<string, unknown>; output?: Record<string, unknown> | null;
  ci_status?: string | null; pr_url?: string | null; head_sha?: string | null;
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
  owner: { login: string; name: string } | null; members: number; requirements: number; runs: number;
  documents: number; specs: number; my_role: string | null };
export type Member = { login: string; name: string; role: string };
export type Requirement = {
  id: string; number: string; title: string; status: string; assignee: UserBrief | null; created_by: UserBrief | null;
  created_at: string; raw_text?: string; user_story?: string | null; acceptance_criteria?: string[];
  tasks?: { id: string; seq: number; title: string; status: string }[];
  runs?: { id: string; number: string; kind: string; state: string }[];
  board?: { stage: string; phase: number; next: BoardNext };
};
export type Session = { id: string; title: string; status: 'done' | 'running' | 'failed'; created_at: string;
  messages?: { id: string; role: 'user' | 'assistant'; content: string; run: Run | null }[] };
export type Roadmap = { current_version: string; versions: { version: string; title: string; modules: string[] }[] };
type Started = { mode: string; run: Run };

/* ---------- knowledge, evaluation, spec packages, workflow steps ---------- */
export type DocChunk = { id: string; seq: number; heading_path: string; line_start: number; line_end: number; content: string };
export type KnowledgeDoc = {
  id: string; project_id: string; slug: string; title: string; doc_type: string; version: string;
  status: string; min_role: string; source_uri: string; chunk_count: number; embedding_model: string;
  content_hash: string; created_by: UserBrief | null; created_at: string; updated_at: string;
  content?: string; chunks?: DocChunk[];
};
export type DocInput = {
  slug: string; title: string; doc_type: string; version: string; status?: string; min_role?: string;
  source_uri?: string; content?: string;
};
export type SearchHit = {
  chunk_id: string; score: number;
  document: { id: string; slug: string; title: string; doc_type: string; version: string; min_role: string };
  heading_path: string; line_start: number; line_end: number; seq: number; content: string;
};
export type SearchResult = {
  query: string; k: number; min_score: number; embedding_model: string;
  gap: boolean; gap_reason: string | null; results: SearchHit[];
};
export type EvalHit = {
  doc?: string; title?: string; version?: string; min_role?: string; heading_path?: string; line_start?: number;
  line_end?: number; score?: number; content?: string; redacted?: boolean;
};
export type EvalResultRow = {
  id: string; question: string; as_login: string; denied: boolean; gap: boolean; hits: EvalHit[];
  matched_gold: { doc?: string; heading?: string; min_role?: string; redacted?: boolean }[];
  passed: boolean; reasons: string[];
};
export type EvalRun = {
  id: string; project_id: string; k: number; embedding_model: string; metrics: Record<string, number>;
  created_by?: UserBrief | null; created_at: string; results?: EvalResultRow[];
};
export type Citation = {
  ref?: number; chunk_id?: string; document_id?: string; slug?: string; title?: string; version?: string;
  doc_type?: string; min_role?: string; heading_path?: string; line_start?: number; line_end?: number;
  seq?: number; score?: number; content?: string; redacted?: boolean;
};
export type StepAttempt = {
  attempt: number; status: string; feedback: string | null; query: string; evidence: Citation[];
  output: Record<string, unknown> | null; raw_output: string | null;
  gate: { passed: boolean; errors: { loc: unknown[]; msg: string }[] } | null;
  prompt_tokens: number | null; completion_tokens: number | null; created_at: string;
};
export type WorkflowStep = {
  step_key: 'analyze' | 'design' | 'review'; seq: number; status: string; attempt_count: number;
  attempts: StepAttempt[];
};
export type SpecField = { name: string; type: string; required: boolean; description: string };
export type SpecContract = {
  method: string; path: string; summary: string;
  request: { path_params: SpecField[]; query_params: SpecField[]; body: SpecField[] };
  response: { status: number; body: SpecField[] };
  errors: { code: string; http_status: number; when: string }[];
};
export type SpecIssue = { severity: string; area: string; description: string; evidence_refs: number[]; suggestion: string };
export type SpecContent = {
  user_story: string; acceptance_criteria: string[]; open_questions: string[]; contract: SpecContract; tasks: string[];
  review: { verdict: string; summary: string; issues: SpecIssue[] };
  citations: { analyze: number[]; design: number[]; review: number[] };
};
export type SpecPackage = {
  id: string; project_id: string; requirement: { id: string; number: string; title: string };
  version: number; status: 'draft' | 'confirmed' | 'superseded'; content_hash: string;
  workflow_run: { id: string; number: string; state: string; trace_id: string };
  created_by: UserBrief | null; created_at: string; confirmed_by: UserBrief | null; confirmed_at: string | null;
  content?: SpecContent; citations?: Citation[];
};

/* ---------- board ---------- */
export type Diff = {
  commit_hash: string; branch: string; files: string[]; patch: string;
  diff_url: string; pr_url: string | null; cycle_seq: number; created_at: string;
  rollback_command: string;
};
export type Change = Diff;

export type BoardNextTone = 'neutral' | 'info' | 'success' | 'warn' | 'error' | 'accent';
export type BoardNext = { code: string; label: string; tone: BoardNextTone; hint: string; min_role: string; actionable: boolean };
export type BoardLatestRun = { id: string; number: string; kind: string; state: string; step_index: number | null;
  step_total: number | null; cycle_count: number; max_repairs: number };
export type BoardItem = {
  requirement: { id: string; number: string; title: string; status: string; assignee: UserBrief | null };
  stage: 'decision' | 'working' | 'review' | 'delivery'; phase: number; next: BoardNext;
  latest_run: BoardLatestRun | null; latest_spec: { id: string; version: number; status: string } | null;
  updated_at: string; ci_status: string | null;
};
export type BoardSummary = { decision: number; working: number; review: number; delivery: number; actionable: number; error: number };
export type Board = { summary: BoardSummary; items: BoardItem[] };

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
  board: (key: string) => req<Board>(`/projects/${key}/board`),
  projectSpecs: (key: string) => req<SpecPackage[]>(`/projects/${key}/specs`),
  run: (id: string) => req<Run>(`/runs/${id}`),
  cycles: (id: string) => req<Cycle[]>(`/runs/${id}/cycles`),
  modelCalls: (id: string) => req<ModelCall[]>(`/runs/${id}/model-calls`),
  toolCalls: (id: string) => req<ToolCall[]>(`/runs/${id}/tool-calls`),
  startCode: (project_key: string, task: string, requirement?: string) =>
    post<Started>('/runs', { project_key, task, requirement }),
  handoff: (id: string) => post<Run>(`/runs/${id}/handoff`, { reason: '工作台手动转人工' }),
  resume: (id: string) => post<Started>(`/runs/${id}/resume`),
  retry: (id: string) => post<Started>(`/runs/${id}/retry`),
  cancel: (id: string) => post<Run>(`/runs/${id}/cancel`, { reason: '工作台手动取消' }),
  approve: (id: string, reason = '评审通过') => post<Run>(`/runs/${id}/approve`, { reason }),
  reject: (id: string, reason: string) => post<Started>(`/runs/${id}/reject`, { reason }),
  sessions: (project: string) => req<Session[]>(`/sessions?project=${project}`),
  session: (id: string) => req<Session>(`/sessions/${id}`),
  createSession: (project_key: string) => post<Session>('/sessions', { project_key }),
  sendMessage: (id: string, content: string) => post<Started>(`/sessions/${id}/messages`, { content }),
  roadmap: () => req<Roadmap>('/meta/roadmap'),
  knowledgeDocs: (key: string) => req<KnowledgeDoc[]>(`/projects/${key}/knowledge/documents`),
  knowledgeDoc: (id: string) => req<KnowledgeDoc>(`/knowledge/documents/${id}`),
  createDoc: (key: string, body: DocInput) => post<KnowledgeDoc>(`/projects/${key}/knowledge/documents`, body),
  updateDocContent: (id: string, content: string) =>
    req<KnowledgeDoc>(`/knowledge/documents/${id}`, { method: 'PUT', body: JSON.stringify({ content }) }),
  patchDoc: (id: string, body: Partial<DocInput>) =>
    req<KnowledgeDoc>(`/knowledge/documents/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteDoc: (id: string) => req<void>(`/knowledge/documents/${id}`, { method: 'DELETE' }),
  searchKnowledge: (key: string, query: string, k?: number) =>
    post<SearchResult>(`/projects/${key}/knowledge/search`, { query, k }),
  runEval: (key: string) => post<EvalRun>(`/projects/${key}/knowledge/eval`, {}),
  evalRuns: (key: string) => req<EvalRun[]>(`/projects/${key}/knowledge/eval-runs`),
  evalRun: (id: string) => req<EvalRun>(`/knowledge/eval-runs/${id}`),
  specs: (reqId: string) => req<SpecPackage[]>(`/requirements/${reqId}/specs`),
  spec: (id: string) => req<SpecPackage>(`/specs/${id}`),
  startSpecWorkflow: (reqId: string) => post<Started>(`/requirements/${reqId}/spec-workflow`),
  confirmSpec: (id: string) => post<SpecPackage>(`/specs/${id}/confirm`),
  runSteps: (runId: string) => req<WorkflowStep[]>(`/runs/${runId}/steps`),
  createCodeTask: (reqNumber: string, runner: 'harness' | 'cli-dsh' | 'cli-codex') =>
    req<{ run: Run }>(`/requirements/${reqNumber}/code-tasks`, { method: 'POST', body: JSON.stringify({ runner }) }),
  runDiff: (runId: string) => req<Diff>(`/runs/${runId}/diff`),
  runChanges: (runId: string) => req<Change[]>(`/runs/${runId}/changes`),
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
