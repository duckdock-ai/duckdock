import { takesTaskAgent } from '../../../server/src/shapes/steps.shared';
import type { DecisionBreak } from '../../../server/src/shapes/decisions.shared';
import { REQUEST_HEADER } from '../../../server/src/platform/request.shared';
import { MAX_REQUEST_MIB, TOO_LARGE_STATUS } from '../../../server/src/fields/uploads.shared';
import type { PluginUi } from '../../../server/src/plugins/ui.shared';
import type { ConnectionSpend } from '../../../server/src/shapes/budget.shared';
import type { Performer } from '../../../server/src/shapes/performers.shared';
import type { StepSection } from '../../../server/src/shapes/steps.shared';
import { START, PASS, STOPPED_STATUS, taskNeeds as needsOf, waitEnds, type PipelineLayout, type Stage } from '../../../server/src/shapes/pipeline.shared';
import type { StepPins } from '../../../server/src/shapes/trial.shared';
import type { PullShown } from '../../../server/src/shapes/pulls.shared';
import { shownState, type ProjectStatus, type TaskState } from '../../../server/src/shapes/taskStates.shared';
import type { WatchShown } from '../../../server/src/shapes/pullWatch.shared';
export type { StepPin, StepPins, Trial, TrialStep, Outdated } from '../../../server/src/shapes/trial.shared';
import { authorService, refOf, wordsIn, type ProductSpec, type ServiceAction, type ServiceEvent, type ServiceSpec, type Surface } from '../../../server/src/services/services.shared';
import type { Pulse } from '../../../server/src/agents/pulse.shared';
import type { ChatQuestion } from '../../../server/src/chat/question.shared';
import type { AskReason } from '../../../server/src/flows/askReason.shared';
import type { StreamEvent } from '../../../server/src/platform/stream.shared';
import type { Way } from '../../../server/src/shapes/ways.shared';
import type { Filter } from '../../../server/src/shapes/viewFilter.shared';
import type { NotifySettings } from '../../../server/src/people/notify.shared';
import { CHANGE_EVENT, CHANGE_HEADER, CHANGE_SUMMARY_HEADER, type ChangeNoted } from '../../../server/src/platform/changeNote.shared';
export { CHANGE_EVENT, type ChangeNoted };
import type { Digest, Week } from '../../../server/src/notify/report.shared';
import type { Notice } from '../../../server/src/shapes/notice.shared';
import { currentDict, type Dict } from './i18n';
import { HOUR_MS, MINUTE_MS, SECOND_MS } from './units';
import { reachServer, ServerUnreachable } from './reach';

const STALLED_AFTER_MS = 180_000;

export type Status = TaskState;
export type WaitKind = 'repeated' | 'question' | 'unfinished' | 'unreported' | 'accept' | 'conflict' | 'held' | 'stopped' | 'start';
export type ImprovementKind = 'pipeline' | 'purpose' | 'prompt' | 'skill' | 'tools' | 'missing' | 'rule';
export type ImprovementState = 'open' | 'accepted' | 'rejected' | 'failed';
export type ImprovementEval = 'none' | 'needed' | 'better' | 'same' | 'worse';
export interface ImprovementEvidence { signal: string; count: number; tasks: string[]; detail: string }
export interface ImprovementChange { command: string; input: Record<string, unknown> }
export interface Improvement {
  id: string; project_id: string; source: 'review' | 'lead' | 'person'; author: string; kind: ImprovementKind; title: string; why: string; attempted: string;
  evidence: ImprovementEvidence[]; change: ImprovementChange[]; fingerprint: string; status: ImprovementState; eval: ImprovementEval; eval_note: string;
  reason: string; result: string; decided_by: string | null; decided: number | null; run_id: string | null; created: number;
}
export type EvalCaseState = 'checking' | 'ready' | 'draft' | 'flaky';
export type EvalPathRule = 'not_called' | 'called' | 'at_most';
export interface EvalCommandCheck { kind: 'command'; name: string; info: boolean; command: string; files: string[] }
export interface EvalPathCheck { kind: 'path'; name: string; info: boolean; tool: string; rule: EvalPathRule; count: number; argument: string; equals: string }
export type EvalCaseCheck = EvalCommandCheck | EvalPathCheck;
export interface EvalCase {
  id: string; project_id: string; task_id: string | null; title: string; request: string; start_commit: string; started_at: number; checks: EvalCaseCheck[]; rubric: string[]; reference_files: string[];
  pipeline_id: string | null; agent_id: string | null; weighted: number; state: EvalCaseState; check_note: string; created: number; updated: number;
}
export type EvalRunState = 'running' | 'done' | 'stopped' | 'failed';
export interface EvalRun {
  id: string; project_id: string; improvement_id: string | null; arms: string[]; case_ids: string[]; connection_id: string | null; model: string; estimate: number; budget: number; spent: number;
  budget_hit: number; state: EvalRunState; note: string; started_by: string; started: number; ended: number | null; trials: number; dollars: { estimate: number; budget: number; spent: number } | null;
  answer: { compared: EvalCompared | null; shares: Record<string, EvalShare>; not_run: number };
}
export interface EvalReason { passed: boolean; text: string; info: boolean }
export interface EvalShownTrial { rep: number; score: number; passed: boolean; outcome: string; infra: boolean; error: string; reasons: EvalReason[]; weighted: number }
export interface EvalShare { value: number; low: number; high: number; passed: number; of: number }
export interface EvalCompared { value: number; low: number; high: number; verdict: 'better' | 'same' | 'worse' | 'unclear'; cases: number; more: number }
export interface EvalResults { run: EvalRun; cases: { id: string; title: string; arms: Record<string, EvalShownTrial[]>; differs: boolean }[]; shares: Record<string, EvalShare>; compared: EvalCompared | null; not_run: number }
export interface EvalTranscript { reasons: EvalReason[]; error: string; outcome: string; events: { kind: string; actor: string; text: string }[] }
export interface EvalEstimate { cases: number; arms: number; weighted: number; dollars: number | null; budget_weighted: number; budget_dollars: number | null; connection_id: string; model: string }
export interface ImprovementReview { summary: string; proposed: string[]; skipped: { title: string; why: string }[]; tokens: number }
export interface Project { place_id?: string | null; release?: string; notify?: string; analysis_task?: string | null; id: string; name: string; repo_path: string; base_branch: string; slots: number; pipeline_id: string | null; isolation?: string; permission_template?: string; agents_start?: string; repo_settings?: string; hosts?: string; commands?: string; carried?: string; task_budget_tokens?: number; daily_budget_tokens?: number; weekly_budget_tokens?: number; knowledge_globs?: string; process_source?: string; check_command: string; prepare_command: string; gate?: string; risk_paths?: string; icon: string; links: string; properties: string; statuses?: string; archive_days?: number; copy_days?: number; idle_steps?: string[] }
export { START, PASS, BRIEF_FIELDS, taskBrief as briefOf, taskCriteria as criteriaOf, taskNeeds as needsOf, taskReport as reportOf, type BriefField, type Criterion, type PipelineLayout, type Stage, type StageKind, type StepGroup, type TaskReport } from '../../../server/src/shapes/pipeline.shared';
export const END = '$end';
export interface StepWords { label: string; hint?: string; example?: string }
export interface StepTypeInfo { id: string; performer: Performer; section: StepSection; read_only: boolean; joins: boolean; tries: boolean; words?: StepWords | null; settings: { id: string; required?: boolean; values?: boolean; pick?: 'service' | 'method' | 'action' | 'command' | 'branch' | 'checks' | 'cases' | 'form' | 'pipeline' | 'field' | 'decider'; choices?: string[]; fallback?: string; long?: boolean; words?: StepWords | null }[]; timed: boolean; outcomes: { id: string; to: 'next' | 'author' | 'start'; rework: boolean; failure: boolean; when?: { setting: string; is: string } }[] }
let knownSteps: StepTypeInfo[] = [];
export const setStepTypes = (list: StepTypeInfo[]) => { knownSteps = list; };
export const stepTypes = () => knownSteps;
export const stepType = (kind: string) => knownSteps.find((x) => x.id === kind);
let knownServices: ServiceSpec[] = [];
export const setServices = (list: ServiceSpec[]) => { knownServices = list; };
export const services = () => knownServices;
export const serviceSpec = (id: string | undefined) => knownServices.find((x) => x.id === id);
let knownProducts: ProductSpec[] = [];
export const setProducts = (list: ProductSpec[]) => { knownProducts = list; };
export const productsOf = (serviceId: string | undefined) => knownProducts.filter((one) => one.account === serviceId);
export function surfaceFor(serviceId: string | undefined, product: string | undefined): Surface | undefined {
  return product ? productsOf(serviceId).find((one) => one.id === product) : serviceSpec(serviceId);
}
export interface Part { product: string | undefined; name: string; surface: Surface | undefined }
export const partsOf = (serviceId: string | undefined): Part[] => [{ product: undefined, name: '', surface: serviceSpec(serviceId) }, ...productsOf(serviceId).map((one) => ({ product: one.id, name: one.name, surface: one }))];
export function describedEvent(serviceId: string | undefined, value: string | undefined): ServiceEvent | undefined {
  const ref = refOf(value);
  return surfaceFor(serviceId, ref.product)?.events?.find((one) => one.id === ref.id);
}
export function describedAction(serviceId: string | undefined, value: string | undefined): ServiceAction | undefined {
  const ref = refOf(value);
  return surfaceFor(serviceId, ref.product)?.actions?.find((one) => one.id === ref.id);
}
export function actionNamed(serviceId: string | undefined, value: string | undefined): string | undefined {
  const found = describedAction(serviceId, value);
  return found && wordsIn(found.name);
}
export interface PipelineEdge { from: string; to: string; on: string }
export interface Point { x: number; y: number }
export interface PipelineGraph { stages: Stage[]; edges: PipelineEdge[]; layout: PipelineLayout }
export interface Pipeline extends PipelineGraph { id: string; name: string; purpose?: string; max_loops: number; failure_flow_id?: string | null; published_id?: string | null; changed?: boolean; inputs?: Record<string, unknown> | null; start_form?: Record<string, unknown> | null; lacks?: string[]; pins?: StepPins; ends?: PipelineEnds }
export type PipelineEnds = 'delivers' | 'keeps' | 'result';
export interface FlowVersionGraph { n: number; stages: Stage[]; edges: PipelineEdge[]; max_loops: number; layout: PipelineLayout }
export interface FlowVersionInfo { id: string; n: number; name: string; about: string; author: string; created: number; published: boolean }
export interface Agent { place_id?: string | null; id: string; name: string; about: string; read_only: number; role: string; runtime: string; model: string; prompt: string; max_turns: number; connection_id: string | null; browser: number; internet: string; effort: string; skills: string; look: string; subagents: number; seed?: string; seed_hash?: string; newer_prompt?: string | null; route?: { id: string; name: string; kind: string }[] }
export type { ProblemGroup, ProblemLine } from '../../../server/src/shapes/problems.shared';
export interface ToolServer { id: string; name: string; slug: string; kind: 'http' | 'stdio'; target: string; has_secrets: boolean; enabled: number; checked: number | null; ok: number; detail: string }
export interface Skill { name: string; description: string; scope: 'project' | 'dock' | 'user' | 'plugin' | 'bundled'; origin: string; learned: string; path: string; enabled: boolean; sourceOn: boolean; pinned: boolean; loaded: number; lastLoaded: number | null; stale: boolean; archived: boolean; unmet: { kind: 'bin' | 'env' | 'os'; name: string }[]; shadowed: string[]; installed: { source: string; ref: string; commit: string; at: number; edited: boolean } | null }
export interface SkillChange { id: number; skill: string; file: string; op: 'create' | 'edit' | 'patch' | 'rollback' | 'remove'; actor: string; task_id: string | null; project_id: string | null; why: string; created: number; undone: number | null }
export interface Artifact { name: string; ts: number }
export type AuthMode = Way;
export interface Connection {
  id: string; name: string; runtime: string; auth: AuthMode; checked: number | null; ok: number;
  detail: string; version: string; has_secret: boolean; has_admin_secret: boolean; spend: ConnectionSpend; auth_modes: AuthMode[];
  provider: string; base_url: string; models: string; reason: string; limited_until: number | null; own_account: boolean; runtimes: string[]; runs_here: number;
}
export const isEpic = (task: Pick<Task, 'kind'>) => task.kind === 'epic';
export function epicProgress(epic: Pick<Task, 'id'>, tasks: Task[]) { const own = tasks.filter((t) => t.parent_id === epic.id); return { tasks: own, done: own.filter((t) => t.status === 'done').length }; }
export const waitsFor = (task: Pick<Task, 'needs' | 'stage_id'>, tasks: Task[]): Task[] => needsOf(task).flatMap((id) => tasks.filter((t) => t.id === id && !waitEnds(task, t)));
export const isStopped = (task: Pick<Task, 'status'>): boolean => task.status === STOPPED_STATUS;
export const answersFor = (task: Pick<Task, 'called_by' | 'pipeline_id'>, tasks: Task[]): Task | undefined => (task.called_by && !task.pipeline_id ? tasks.find((one) => one.id === task.called_by) : undefined);
export interface EvidenceKind { id: string; key: string; name: string; shipped: string; applies: string; applies_combine: string; counts: string; shows: string; position: number; off: number }
export interface GateCheck { left: string; operator: 'equals' | 'not_equals' | 'contains' | 'not_contains' | 'empty' | 'not_empty' | 'greater' | 'less' | 'matches'; right: string; value: string; passed: boolean }
export interface GateHold { by: string; why: string; rule_id: string | null }
export interface TaskGate { state: 'not_applicable' | 'satisfied' | 'unsatisfied' | 'overridden'; blocks: boolean; checks: GateCheck[]; holds: GateHold[]; held: boolean }
export type EvidenceState = 'passed' | 'failed' | 'outdated' | 'missing';
export interface EvidenceShown { kind: string; name: string; state: EvidenceState; open: number | null; head: string; uncommitted: boolean; sources: string[]; shown: string; items: string[] }
export interface TaskBadge { plugin: string; id: string; text: string; tone: 'gray' | 'blue' | 'green' | 'yellow' | 'red' | 'purple' }
export interface TaskAction { plugin: string; id: string; label: string; command: string; icon: string }
export interface Task { autonomy?: '' | 'supervised' | 'autonomous'; autonomy_by?: string; place_id?: string | null; placed_on?: string | null; start_commit?: string; pages?: string; inputs?: string; called_by?: string | null; wake?: number | null; badges?: TaskBadge[];
  fields_damaged?: string[]; fields_off?: { key: string; value: string }[];
  pulse?: Pulse | null;
  steers?: boolean;
  steered?: boolean;
  id: string; project_id: string; title: string; description: string; status: Status;
  needs?: string;
  waits_on?: string;
  kind?: 'task' | 'epic';
  parent_id?: string | null;
  epic_state?: Status | null;
  criteria?: string;
  brief?: string;
  report?: string;
  status_id?: string;
  ahead?: { name: string; kind: string }[];
  release_id?: string | null;
  worktree?: string | null;
  pulls?: PullShown[];
  watch?: WatchShown | null;
  accept_label?: string;
  kept_branch?: string;
  return_label?: string;
  archived?: number | null;
  catch_up?: string; catch_up_at?: number | null;
  author?: string; author_name?: string;
  waiting?: { kind: WaitKind; people: string[]; why: string } | null;
  hosting?: boolean;
  decides?: boolean;
  evidence?: EvidenceShown[];
  gate?: TaskGate;
  breaks?: DecisionBreak[];
  skips_delivery?: boolean;
  accepting?: number | null;
  origin?: string;
  agent_id: string | null; branch: string | null; delivered?: string; conversation_id?: string | null; follow_up?: string; session_id: string | null; pending_input: string;
  activity: string; problem_id?: string | null; hold_repeats: number; turns: number; tokens_in: number; tokens_out: number; cache_read?: number; cache_write?: number; weighted?: number; run_started: number | null; heartbeat: number | null; created: number; updated: number;
  pipeline_id: string | null; stage_id: string | null; loops: number; version_id?: string | null;
  skills: string;
  props: string;
}
export interface ReadySorted { ready: { id: string; title: string }[]; accepting: { id: string; title: string }[]; single: { id: string; title: string; why: string }[] }
export interface TaskEvent { id: number; task_id: string; ts: number; kind: string; actor: string; text: string; detail?: string }
export interface Machine { load: number; cpus: number; mem_total: number; mem_free: number }
export interface Runtime { id: string; label: string; available: boolean; install: string }
export const engineLabel = (runtimes: Runtime[], id: string) => runtimes.find((r) => r.id === id)?.label ?? id;
export const agentLine = (agent: Pick<Agent, 'role' | 'runtime'>, runtimes: Runtime[]) => [agent.role, engineLabel(runtimes, agent.runtime)].filter(Boolean).join(' · ');
export interface KnowledgeProposal { id: string; task_id: string; memory_id: string | null; kind: string; title: string; body: string; reason: string; author: string; status: 'open' | 'accepted' | 'rejected'; current: string; stale: boolean }
export interface LeadGoal { id: string; project_id: string; conversation_id: string; person_id: string; text: string; epic_id: string | null; until: number | null; budget: number; status: string; started: number; spent: number; left: number }
export interface Trigger { id: string; project_id: string; name: string; cron: string; title: string; description: string; pipeline_id: string | null; agent_id: string | null; enabled: boolean; next: number | null; last_fired: number | null; last_task: string | null; connection: string; event: string; inputs: Record<string, string>; problem: string; watching: boolean }
export interface WebhookDelivery { id: number; delivery: string; received: number; outcome: string; kind: string; task_id: string | null }
export interface Webhook { id: string; project_id: string; name: string; title: string; description: string; pipeline_id: string | null; agent_id: string | null; created: number; rotated: number; path: string; deliveries: WebhookDelivery[] }
export interface ApiToken { id: string; name: string; hint: string; created: number; last_used: number | null }
export interface Environment { id: string; project_id: string; name: string; dir: string; refresh_command: string; status_command: string; stop_command: string; url: string; serves: string[]; state: 'unknown' | 'up' | 'down' | 'updating' | 'failed'; revisions: Record<string, string>; detail: string; checked: number | null; updated: number | null }
export interface TaskProcess { id: string; project_id: string; task_id: string | null; name: string; command: string; port: number | null; started: number; state: 'running' | 'stopping' | 'ended'; url: string }
export interface ServiceConnection { id: string; service: string; name: string; values: Partial<Record<string, string>>; oauth: boolean; signed_in: boolean; checked: number | null; ok: number; detail: string; reason: string; account: string; shared: boolean }
export interface AgentSpend { project_id: string; agent_name: string; runs: number; tokens_in: number; tokens_out: number; cache_read: number; cache_write: number; weighted: number }
export const connectionOf = <C extends { id: string; name: string }>(list: C[] | undefined, ref: string | undefined): C | undefined => (ref ? list?.find((c) => c.id === ref) ?? list?.find((c) => c.name.toLowerCase() === ref.toLowerCase()) : undefined);
export const serviceOfRef = (list: { id: string; name: string; service: string }[] | undefined, ref: string | undefined): string | undefined => authorService(ref) ?? connectionOf(list, ref)?.service;
export interface Described { author: string; homepage: string; repository: string; license: string; keywords: string[]; logo: string; brandColor: string; longDescription: string; screenshots: string[] }
export interface PluginShown { described?: Described; ui?: PluginUi | null; id: string; name: string; version: string; source: 'core' | 'folder' | 'part'; state: 'on' | 'off' | 'failed'; error: string; about: string; steps: string[]; performs: string[]; services: string[]; commands: string[]; tools: string[]; hooks: string[]; tasks?: string[]; formats?: string[]; needs?: { kind: 'plugin' | 'connection'; id: string; met: boolean }[]; settings: boolean; log?: { at: number; text: string }[] }
export interface DesktopUpdatePreferences { automatic: boolean; preview: boolean }
export interface KeptSetting { key: string; kept: string; value: string }
export interface LeadPlace { connection_id: string; connection: string; runtimes: string[]; model: string }
export interface State { task_actions?: TaskAction[]; spend_today: AgentSpend[]; plugins?: PluginShown[]; plugins_folder?: string; services?: ServiceSpec[]; products?: ProductSpec[]; service_connections: ServiceConnection[]; processes?: TaskProcess[]; environments?: Environment[]; triggers?: Trigger[]; goals?: LeadGoal[]; proposals?: { id: string; task_id: string }[]; notice_kinds: string[]; notice_channels: string[]; projects: Project[]; agents: Agent[]; tasks: Task[]; pipelines: Pipeline[]; flows?: Record<string, FlowVersionGraph>; runtimes: Runtime[]; theme?: string; chat_model: string; chat_effort: string; setup_later: boolean; kept_settings?: KeptSetting[]; desktop_updates: DesktopUpdatePreferences; connections: Connection[]; lead_place?: LeadPlace | null; tool_servers: ToolServer[]; step_types: StepTypeInfo[]; views?: SavedView[]; evidence_kinds?: EvidenceKind[]; places?: PlaceShown[]; system_sandbox?: boolean; opens_folders?: boolean }

export type PlaceState = 'ok' | 'unreachable' | 'unknown';
export interface PlaceShown { id: string; name: string; kind: string; settings: Record<string, unknown>; state: PlaceState; checked: number | null; detail: string | null }
export const LOCAL_PLACE = 'local';

export interface ViewSettings { layout: 'board' | 'table'; group: string; filter: Filter; sort: { property: string; desc: boolean } | null; lanes: boolean; open: 'side' | 'full' }
export interface SavedView { id: string; project_id: string; collection: string; name: string; position: number; settings: ViewSettings }

export { TASK_STATES as STATES, STATUS_COLORS, type ProjectStatus } from '../../../server/src/shapes/taskStates.shared';
export { shownState };
export function statusesOf(project: Pick<Project, 'statuses'> | undefined): ProjectStatus[] {
  try { const v: unknown = JSON.parse(project?.statuses || '[]'); return Array.isArray(v) ? (v as ProjectStatus[]) : []; } catch { return []; }
}
export const taskStatus = (task: Pick<Task, 'status' | 'status_id' | 'kind' | 'epic_state'>, list: ProjectStatus[]) => list.find((s) => s.id === task.status_id) ?? list.find((s) => s.state === shownState(task));
export const isLanding = (status: ProjectStatus, list: ProjectStatus[]) => list.find((s) => s.state === status.state)?.id === status.id;

export { REQUEST_HEADER };
const SIGNED_OUT = 401;
export const UNREACHABLE_EVENT = 'duckdock-unreachable';
function noticeChange(headers: Headers): void {
  const id = Number(headers.get(CHANGE_HEADER));
  if (!id) return;
  const noted: ChangeNoted = { id, summary: decodeURIComponent(headers.get(CHANGE_SUMMARY_HEADER) ?? '') };
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: noted }));
}

export interface TrashItem { id: number; created: number; command: string; by_name: string; label: string; what: string; rows: number }
export interface ChangeDone { id: number; summary: string }

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await reachServer(() => fetch(`/api${path}`, {
    method,
    headers: { [REQUEST_HEADER]: '1', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })).catch((error: unknown) => {
    if (error instanceof ServerUnreachable) window.dispatchEvent(new Event(UNREACHABLE_EVENT));
    throw error;
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === SIGNED_OUT) window.dispatchEvent(new Event('duckdock-signin'));
  if (!res.ok) throw new Error(data.error ?? (res.status === TOO_LARGE_STATUS ? currentDict().common.requestTooLarge(MAX_REQUEST_MIB) : currentDict().common.httpError(res.status)));
  noticeChange(res.headers);
  return data;
}

export const tellTask = (task: Pick<Task, 'id' | 'decides'>, text: string) => (task.decides ? api(`/tasks/${task.id}/reject`, 'POST', { comment: text }) : api(`/tasks/${task.id}/message`, 'POST', { text }));
export const moveTaskTo = (task: Pick<Task, 'id'>, status: Status) => api<Task>(`/tasks/${task.id}`, 'PATCH', { status });
export { AGENTS_ONLY, MOVER, personMoves, readMove, STATUS_EVENT, type StatusMove } from '../../../server/src/shapes/taskMoves.shared';

export interface ChatLine { id: number; project_id: string; conversation_id?: string | null; ts: number; role: 'user' | 'agent' | 'thinking' | 'tool' | 'plan' | 'system' | 'decision' | 'shell' | 'failure' | 'summary' | 'waiting' | 'knowledge' | 'follow_up' | 'interrupted' | 'action' | 'proposal'; text: string; images: string; uuid?: string | null; outcome: string }
export interface Decision { task_id: string; summary: string; options: { label: string; action: string; comment: string }[]; chosen: number | null; result: string | null; outdated?: boolean }
export function decisionOf(line: ChatLine): Decision | null {
  try {
    const v: unknown = JSON.parse(line.text);
    return v && typeof v === 'object' && 'options' in v && Array.isArray(v.options) ? v as Decision : null;
  } catch { return null; }
}
export interface DeliveryRow { id: number; kind: string; text: string; status: 'pending' | 'sending' | 'sent' | 'failed'; attempts: number; next_at: number | null; last_error: string | null; created: number }
export interface NotifyShown extends NotifySettings { chat_problem: string; digest_sent: number | null; chat_connections: { id: string; name: string; service: string }[] }
export type { Digest, Week, NotifySettings, Notice };
export type NoticeRules = Record<string, Record<string, boolean>>;
export const noticeRules = (project: Project): NoticeRules => { try { return JSON.parse(project.notify || '{}') as NoticeRules; } catch { return {}; } };
export interface StreamedEntities { task: Task; event: TaskEvent; message: ChatLine; notice: Notice; pipeline: Pipeline }
export type Streamed = StreamEvent<StreamedEntities>;
export type ChatSignal = Extract<Streamed, { type: 'chat' | 'chat_update' | 'chat_busy' | 'chat_queue' | 'chat_returned' | 'chat_aside' | 'chat_cleared' | 'chat_draft' | 'chat_question' }>;
export type { ChatQuestion };
type ChatListener = (s: ChatSignal) => void;
const chatListeners = new Set<ChatListener>();
export function onChat(fn: ChatListener) {
  chatListeners.add(fn);
  return () => { chatListeners.delete(fn); };
}
export const emitChat = (s: ChatSignal) => chatListeners.forEach((fn) => fn(s));

type Listener = (e: TaskEvent) => void;
const eventListeners = new Set<Listener>();
export function onTaskEvent(fn: Listener) {
  eventListeners.add(fn);
  return () => { eventListeners.delete(fn); };
}
export const emitTaskEvent = (e: TaskEvent) => eventListeners.forEach((fn) => fn(e));

export function elapsed(from: number | null, now: number, t: Dict) {
  if (!from) return '';
  const ms = Math.max(0, now - from);
  return ms < MINUTE_MS ? t.time.seconds(Math.floor(ms / SECOND_MS)) : ms < HOUR_MS ? t.time.minutes(Math.floor(ms / MINUTE_MS)) : t.time.hoursMinutes(Math.floor(ms / HOUR_MS), Math.floor((ms % HOUR_MS) / MINUTE_MS));
}
export const isStalled = (t: Task, now: number) => t.status === 'running' && !!t.heartbeat && now - t.heartbeat > STALLED_AFTER_MS;

export type BadgeTone = 'neutral' | 'info' | 'warning' | 'purple' | 'success' | 'error';
export const STATUS_TONE: Record<Status, BadgeTone> = { backlog: 'neutral', ready: 'info', running: 'warning', review: 'purple', done: 'success', blocked: 'error' };

const WAY_STEPS = 24;
export function mainWay(flow: Pick<PipelineGraph, 'stages' | 'edges'>): Stage[] {
  const way: Stage[] = [];
  for (let at = flow.edges.find((e) => e.from === START)?.to; at && way.length < WAY_STEPS; at = flow.edges.find((e) => e.from === at && e.on === PASS)?.to) {
    const stage = flow.stages.find((s) => s.id === at);
    if (!stage || way.includes(stage)) break;
    way.push(stage);
  }
  return way;
}
export function projectFlow(project: Pick<Project, 'pipeline_id'>, state: Pick<State, 'pipelines' | 'flows'>): Pick<PipelineGraph, 'stages' | 'edges'> | undefined {
  const draft = state.pipelines.find((p) => p.id === project.pipeline_id);
  return state.flows?.[draft?.published_id ?? ''] ?? draft;
}
export function taskRoute(task: Task, state: Pick<State, 'agents' | 'pipelines' | 'flows'>) {
  const draft = state.pipelines.find((p) => p.id === task.pipeline_id);
  const version = state.flows?.[task.version_id ?? draft?.published_id ?? ''];
  const pipeline = draft && version ? { ...draft, ...version } : draft;
  const startId = pipeline?.edges.find((e) => e.from === START)?.to;
  const stage = pipeline?.stages.find((s) => s.id === task.stage_id) ?? pipeline?.stages.find((s) => s.id === startId);
  const agent = state.agents.find((a) => a.id === (pipeline && stage && !takesTaskAgent(stage) ? stage.agent_id : task.agent_id));
  return { pipeline, stage, agent };
}
export const routeValue = (t: Pick<Task, 'pipeline_id' | 'agent_id'>) => (t.pipeline_id ? `p:${t.pipeline_id}` : `a:${t.agent_id ?? ''}`);
export const routeBody = (v: string) => (v.startsWith('p:') ? { pipeline_id: v.slice(2) } : { agent_id: v.slice(2) });
export const pipelineChangesFiles = (p: Pick<Pipeline, 'ends'>): boolean => p.ends !== 'result';
export function routeOptions(state: Pick<State, 'agents' | 'pipelines'>, t: Dict, changes?: boolean) {
  return [
    ...state.pipelines.filter((p) => changes === undefined || pipelineChangesFiles(p) === changes).map((p) => ({ value: `p:${p.id}`, label: t.route.pipeline(p.name) })),
    ...state.agents.filter((a) => changes === undefined || (a.read_only !== 1) === changes).map((a) => ({ value: `a:${a.id}`, label: t.route.agent(a.name, a.runtime) })),
  ];
}

export interface AskShown {
  id: string; kind: string; asker: 'task' | 'here' | 'lead'; subject: string; tool: string; risk: string; why: string; place: string; project_id: string;
  task_id: string | null; run_id: string | null; session_id: string | null; conversation_id: string | null; agent: string; person: string | null;
  status: 'open' | 'answered' | 'withdrawn'; choice: string | null; note: string; answered_by: string; answered_at: number | null; rule_id: string | null; asked_at: number;
  options: string[]; patterns: string[]; reason: AskReason;
}
export interface PermissionRule {
  id: string; kind: string; pattern: string; match: string; effect: 'allow' | 'ask' | 'deny'; place: 'any' | 'inside' | 'outside'; scope: string; scope_id: string;
  origin: 'set' | 'answer' | 'template'; template: string; category: string; risk: string; remember: number; once: number; note: string; by: string; ask_id: string | null;
  at: number; last_used: number | null; revoked_at: number | null; revoked_by: string;
}
export interface UnaskedShown extends AskShown { seen: Record<string, unknown> }
export interface PermissionList { open: AskShown[]; answered: AskShown[]; unasked: UnaskedShown[]; rules: PermissionRule[]; template: string }
export const ASKS_CHANGED = 'duckdock-asks';
export const command = <T,>(name: string, input: object = {}) => api<{ output: T }>(`/commands/${name}`, 'POST', input).then((r) => r.output);
