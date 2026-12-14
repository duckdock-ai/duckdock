import { withIdleSession } from '../agents/adapters/idleSession.js';
import { measuredOf, type Measured } from '../agents/adapters/contextUsage.js';
export type { Measured, MeasuredPart } from '../agents/adapters/contextUsage.js';
import { claudeReads, claudeSettingSources, nearRulesOnce, rulesChain, trustsRepoSettings } from '../agents/adapters/projectRules.js';
import { addedContext, toolInput } from '../agents/adapters/claude.js';
import { cache } from '../platform/cache.js';
import { enabledPluginPaths, pluginConfigsFor } from '../plugins/standard/library.js';
import { CHAT_EFFORT, effortOf } from '../platform/effort.shared.js';
import { agentEnv } from '../agents/adapters/hostEnv.js';
import { DUCKDOCK_SERVER, DUCKDOCK_TOOL } from '../platform/toolServer.js';
import type { Options, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { query } from '../agents/claudeCode.js';
import { noteLimit } from '../agents/usage.js';
import { ranByPerson } from './ran.shared.js';
import { failureOf } from '../agents/providers.shared.js';
import { runShell } from '../platform/shell.js';
import { mode, signedBy } from '../people/people.ee.js';
import { onCutOff } from '../people/people.ee.js';
import { onNudge, onWaiting, type WaitingTask } from '../people/attention.js';
import { mailbox } from './mailbox.js';
import { showSaved } from './savedPages.js';
import { randomUUID } from 'node:crypto';
import { announce } from '../platform/bus.js';
import { announce as happened } from '../platform/lifecycle.js';
import { aboutPerson } from './personNotes.js';
import { addChat, lastTurnAt, listChat, getProject, getSetting, type Project } from '../db.js';
import { connectionEnv, modelFor } from '../agents/connections.js';
import { pricedOf } from '../agents/prices.js';
import { m } from '../platform/i18n.js';
import { measureContext } from './context.js';
import { type PersonRef } from '../platform/command.js';
import { changedContext } from './turnContext.js';
import { leadOverBudget } from '../projects/budget.js';
import { toolAllowed } from '../plugins/hooks.js';
import { NOTHING_SPENT, type Spent, currentConversation, endRunRow, newId, settleRewind, RUN_KIND, startRunRow, updateConversation, type Conversation, type RunKind } from '../db.js';
import { memoryBrief } from '../knowledge/memory.js';
import { roleRun } from '../settings/config.js';
import { proseRulesText } from '../platform/prose.js';
import { Turn, saveImages } from './chatTurn.js';
import { Looking, contextLines } from './chatLooking.js';
import { asked, asking, settleQuestion } from './chatQuestions.js';
import { isLeadCommand, leadConnection } from './leadSetup.js';
import { LEAD_BUILTIN_TOOLS, dockTools } from './leadTools.js';
import { liveDraft, type LiveDraft } from './liveTurn.js';
import { turnSteps } from './turnSteps.js';
import { PLAN_TOOLS } from '../agents/plan.js';

const busy = new Map<string, AbortController>();
export const waiting = new Map<string, Turn[]>();

export const chatBusy = (projectId: string) => busy.has(projectId);

const READ_ONLY = ['Read', 'Grep', 'Glob'];
import { outsideReach } from './leadReach.js';
import { dockSkillsDir } from '../knowledge/skills.js';
import { leadCacheTtl } from '../shapes/tokens.shared.js';

export const leadSystemPrompt = (project: Pick<Project, 'name' | 'base_branch' | 'repo_path' | 'repo_settings'>): string => [m().chatPrompt(project.name, project.base_branch), m().chatMemory, m().chatAboutPerson, proseRulesText(), m().replyIn, rulesChain(project.repo_path, claudeReads(trustsRepoSettings(project)))].filter(Boolean).join('\n\n');
const leadTtlNow = (conversationId: string) => leadCacheTtl(lastTurnAt(conversationId), Date.now());
const MAX_LEAD_SESSIONS = 100;
const givenRules = cache<ReturnType<typeof nearRulesOnce>>({ name: 'chat.lead-rules', maxEntries: MAX_LEAD_SESSIONS });
function leadNearRules(project: Project, conversation: Conversation) {
  return givenRules.get(conversation.id) ?? givenRules.set(conversation.id, nearRulesOnce(project.repo_path, claudeReads(trustsRepoSettings(project))));
}
export function leadOptions(project: Project, turn: Turn, abort: AbortController, conversation: Conversation): Options {
  const near = leadNearRules(project, conversation);
  const options: Options = {
    cwd: project.repo_path,
    abortController: abort,
    settingSources: claudeSettingSources(trustsRepoSettings(project)),
    plugins: enabledPluginPaths(project.id, turn.trying).map((path) => ({ type: 'local' as const, path })),
    settings: { pluginConfigs: pluginConfigsFor(project.id, turn.trying), promptCacheTtl: leadTtlNow(conversation.id) },
    systemPrompt: { type: 'preset', preset: 'claude_code', append: leadSystemPrompt(project) },
    mcpServers: { [DUCKDOCK_SERVER]: dockTools(project, turn, abort.signal, conversation) },
    maxTurns: 40,
    env: agentEnv(connectionEnv(leadConnection())),
    canUseTool: async (name, input) => {
      await steering.get(project.id)?.();
      if (name === 'AskUserQuestion') {
        const { answers, why } = await asking(project.id, input, abort.signal);
        if (answers) addChat(project.id, 'user', Object.entries(answers).map(([q, a]) => `${q}\n→ ${a}`).join('\n\n'), { conversationId: conversation.id });
        if (answers) return { behavior: 'allow', updatedInput: { ...input, answers } };
        if (why === 'replaced') await steering.get(project.id)?.();
        return { behavior: 'deny', message: m().unanswered[why ?? 'stopped'] };
      }
      if (!(READ_ONLY.includes(name) || PLAN_TOOLS.includes(name) || name === 'ToolSearch' || name.startsWith(DUCKDOCK_TOOL))) return { behavior: 'deny', message: m().deniedByPolicy };
      const away = READ_ONLY.includes(name) ? outsideReach(name, input, [project.repo_path, dockSkillsDir()]) : null;
      if (away) return { behavior: 'deny', message: m().leadOutsideProject(away) };
      const verdict = await toolAllowed({ tool: name.replace(DUCKDOCK_TOOL, ''), input, agent: LEAD_AGENT, who: 'lead', project_id: project.id, task_id: null });
      return verdict.allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: verdict.reason };
    },
    hooks: {
      PostToolUse: [{ hooks: [async (input) => (input.hook_event_name === 'PostToolUse' && !input.agent_id ? addedContext(near.touched(toolInput(input.tool_input))) : {})] }],
      PostCompact: [{ hooks: [async () => { near.forget(); return {}; }] }],
    },
    tools: LEAD_BUILTIN_TOOLS,
    disallowedTools: ['Bash', 'Write', 'Edit', 'NotebookEdit', 'Agent', 'WebFetch', 'WebSearch'],
  };
  const model = leadModel();
  if (model) options.model = model;
  const effort = effortOf(getSetting(CHAT_EFFORT));
  if (effort) options.effort = effort;
  if (conversation.session_id) options.resume = conversation.session_id;
  if (conversation.session_id && conversation.resume_at) options.resumeSessionAt = conversation.resume_at;
  return options;
}

const LEAD_AGENT = 'Lead';
interface Sent { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null; cache_creation?: { ephemeral_1h_input_tokens: number } | null }
interface Charged { kind: RunKind; agent: string; person?: string | undefined }
const leadModel = (): string => { const model = roleRun('lead').model; return model ? modelFor(leadConnection(), model) : ''; };
function spendOf(project: Project, { kind, agent, person }: Charged) {
  const id = newId();
  let spent: Spent = NOTHING_SPENT;
  let model = leadModel();
  const hourly = leadTtlNow(currentConversation(project.id).id) === '1h';
  startRunRow({ id, kind, projectId: project.id, agent, runtime: 'claude-code', model, connectionId: leadConnection()?.id ?? null, person });
  return {
    heard(msg: SDKMessage) {
      if (msg.type === 'system' && msg.subtype === 'init') model = msg.model || model;
      if (msg.type === 'assistant' && !msg.parent_tool_use_id) model = msg.message.model || model;
    },
    result({ usage }: { usage: Sent }): number {
      const write = usage.cache_creation_input_tokens ?? 0;
      spent = pricedOf(model, { tokens_in: usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + write, tokens_out: usage.output_tokens, cache_read: usage.cache_read_input_tokens ?? 0, cache_write: write, cache_write_hour: usage.cache_creation?.ephemeral_1h_input_tokens ?? (hourly ? write : 0) });
      return spent.tokens_in + spent.tokens_out;
    },
    end(ok: boolean) { endRunRow(id, ok ? 'ok' : 'error', spent, model); announce({ type: 'state' }); },
  };
}

export async function answer(project: Project, turn: Turn, abort: AbortController) {
  const over = leadOverBudget(project);
  if (over) { addChat(project.id, 'system', over); return; }
  const spend = spendOf(project, { kind: RUN_KIND.lead, agent: LEAD_AGENT, person: signedBy(turn.sender) });
  const conversation = currentConversation(project.id);
  const started = Date.now();
  let ok = false;
  try {
    const worked = await answered(project, turn, abort, spend);
    ok = true;
    showSaved(project.id, conversation.id, 'lead', started);
    if (turn.asked) addChat(project.id, 'summary', JSON.stringify(worked), { conversationId: conversation.id });
  } finally {
    if (!ok) showSaved(project.id, conversation.id, 'lead', started);
    spend.end(ok);
  }
}

async function answered(project: Project, turn: Turn, abort: AbortController, spent: LeadSpend): Promise<Worked> {
  const conversation = currentConversation(project.id);
  const say = (role: 'agent' | 'thinking' | 'tool', text: string) => addChat(project.id, role, text, { conversationId: conversation.id });
  const options = leadOptions(project, turn, abort, conversation);
  const ran = turn.bare ? [] : ranSinceAnswer(project.id);

  const door = steerDoor();
  async function* input(): AsyncGenerator<SDKUserMessage> {
    yield userMessage(project, turn, ran);
    for (let next = await door.next(); next; next = await door.next()) {
      yield next.message;
      next.delivered();
    }
  }
  if (turn.asked) steering.set(project.id, async () => { for (const next of takeLeading(project.id, turn, true)) { shown(project.id, next); await door.send({ ...userMessage(project, next), priority: 'next' }); } });
  try { return await listened(project, { input: input(), options, say, spent, bare: turn.bare }); } finally { steering.delete(project.id); cutting.delete(project.id); door.close(); }
}

type LeadSpend = Pick<ReturnType<typeof spendOf>, 'heard' | 'result'>;
interface Listening { bare?: boolean; input: AsyncGenerator<SDKUserMessage>; options: Options; say: (role: 'agent' | 'thinking' | 'tool', text: string) => { id: number }; spent: LeadSpend }
export interface Worked { ms: number; steps: number; tokens: number }
type Steps = ReturnType<typeof turnSteps>;
interface Heard { draft: LiveDraft; steps: Steps; say: Listening['say']; ranOn: (model: string) => void }
function saidBy(content: readonly { type: string; id?: string; text?: string; thinking?: string; name?: string; input?: unknown }[], { draft, steps, say }: Heard): number {
  let count = 0;
  for (const block of content) {
    if (block.type === 'text' && block.text?.trim()) { draft.settle('text'); say('agent', block.text); }
    else if (block.type === 'thinking' && block.thinking?.trim()) { draft.settle('thinking'); say('thinking', block.thinking); }
    else if (steps.started(block)) count += 1;
  }
  return count;
}
function heard(msg: SDKMessage, heard: Heard, projectId: string): number {
  if (msg.type === 'system' && msg.subtype === 'init') heard.ranOn(msg.model);
  else if (msg.type === 'stream_event' && !msg.parent_tool_use_id) heard.draft.stream(msg.event);
  else if (msg.type === 'assistant' && !msg.parent_tool_use_id && !msg.error) { heard.ranOn(msg.message.model); return saidBy(msg.message.content, heard); }
  else if (msg.type === 'user' && !msg.parent_tool_use_id) { heard.steps.ended(msg); heard.draft.toolEnded(); }
  else if (msg.type === 'system' && msg.subtype === 'api_retry') heard.draft.retrying(msg);
  else if (msg.type === 'system' && msg.subtype === 'status') heard.draft.statused(msg);
  else if (msg.type === 'system' && msg.subtype === 'compact_boundary') addChat(projectId, 'system', m().compacted(msg.compact_metadata.pre_tokens, msg.compact_metadata.post_tokens ?? null), { conversationId: currentConversation(projectId).id });
  return 0;
}
const RAN_ON_JOIN = ' · ';
function switchedOf(was: string, now: string): [string, string] {
  const [wasModel = was, wasOn = ''] = was.split(RAN_ON_JOIN);
  const [nowModel = now, nowOn = ''] = now.split(RAN_ON_JOIN);
  return wasOn === nowOn ? [wasModel, nowModel] : [was, now];
}
function ranOnFor(conversation: Conversation) {
  let was = conversation.ran_on;
  return (model: string) => {
    const now = [model, leadConnection()?.name].filter(Boolean).join(RAN_ON_JOIN);
    if (!model || now === was) return;
    if (was) addChat(conversation.project_id, 'system', m().leadSwitched(...switchedOf(was, now)), { conversationId: conversation.id });
    updateConversation(conversation.id, { ran_on: now });
    was = now;
  };
}
async function listened(project: Project, { input, options, say, spent, bare }: Listening): Promise<Worked> {
  const conversation = currentConversation(project.id);
  const draft = liveDraft(project.id);
  const on: Heard = { draft, steps: turnSteps(project.id, conversation.id, say), say, ranOn: ranOnFor(conversation) };
  const lead = query({ prompt: input, options: { ...options, includePartialMessages: true } });
  let steps = 0;
  let cut: Cut | null = null;
  cutting.set(project.id, (why) => { cut = why; lead.interrupt().catch(() => options.abortController?.abort()); });
  try {
    for await (const msg of lead) {
      spent.heard(msg);
      if (msg.type === 'system' && msg.subtype === 'init') updateConversation(conversation.id, { session_id: msg.session_id, resume_at: null });
      if (msg.type !== 'result') { steps += heard(msg, on, project.id); continue; }
      const tokens = spent.result(msg);
      if (cut) keepCut(cut, { projectId: project.id, conversationId: conversation.id }, draft.said(), say);
      else if (msg.subtype !== 'success' || msg.is_error) throw new Error(msg.subtype === 'success' ? msg.result : msg.subtype);
      await measureContext(conversation, lead, bare ? 'kept' : 'reported');
      return { ms: msg.duration_ms, steps, tokens };
    }
  } finally { draft.end(); }
  throw new Error(m().chatEndedEarly);
}

interface Forked { prompt: string; sender?: PersonRef; charge: Charged; persist?: boolean; mayUse: (tool: string, input: Record<string, unknown>) => boolean }
async function onFork(project: Project, conversation: Conversation, { prompt, sender, charge, persist = true, mayUse }: Forked): Promise<{ text: string; tokens: number }> {
  const options = leadOptions(project, { text: prompt, images: [], sender }, new AbortController(), conversation);
  const over = leadOverBudget(project);
  if (over) throw new Error(over);
  const canUseTool: Options['canUseTool'] = async (name, input) => (mayUse(name, input) ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: m().deniedByPolicy });
  const spend = spendOf(project, { ...charge, person: signedBy(sender) });
  let tokens = 0;
  let text = '';
  let ok = false;
  try {
    for await (const msg of query({ prompt, options: { ...options, forkSession: !!conversation.session_id, persistSession: persist, canUseTool } })) {
      spend.heard(msg);
      if (msg.type !== 'result') continue;
      tokens = spend.result(msg);
      if (msg.subtype !== 'success' || msg.is_error) throw new Error(msg.subtype === 'success' ? msg.result : msg.subtype);
      text = msg.result;
    }
    ok = true;
  } finally { spend.end(ok); }
  return { text, tokens };
}
const ASIDE_AGENT = 'Aside';
export async function sideAnswer(project: Project, question: string, sender?: PersonRef): Promise<string> {
  const { text } = await onFork(project, currentConversation(project.id), { prompt: m().asidePrompt(question), sender, persist: false, charge: { kind: RUN_KIND.aside, agent: ASIDE_AGENT }, mayUse: () => false });
  return text;
}

const PERSON_COMMAND = /^!(?!\[)\s*(\S[\s\S]*)$/;
const PERSON_COMMAND_MS = 120_000;
const PERSON_OUTPUT_CHARS = 20_000;
const NOTE_OUTPUT_CHARS = 4000;

function runForPerson(project: Project, command: string, sender?: PersonRef) {
  if (mode() !== 'local' || (sender && !sender.manage)) throw new Error(m().personShellRefused);
  if (!busy.has(project.id)) settleRewind(project.id);
  addChat(project.id, 'user', `!${command}`);
  const started = Date.now();
  void runShell(command, { cwd: project.repo_path, timeoutMs: PERSON_COMMAND_MS, tail: PERSON_OUTPUT_CHARS })
    .then(({ ok, output }) => addChat(project.id, 'shell', JSON.stringify({ command, ok, output, ms: Date.now() - started })));
}

function ranSinceAnswer(projectId: string): string[] {
  const lines = listChat(projectId);
  const fresh = lines.slice(lines.findLastIndex((l) => l.role === 'agent') + 1);
  return fresh.flatMap((l) => {
    const ran = l.role === 'shell' ? ranByPerson(l.text) : undefined;
    return ran ? [m().personRan(ran.command, ran.ok, ran.output.slice(-NOTE_OUTPUT_CHARS))] : [];
  });
}

export interface ChatSent { images?: unknown; sender?: PersonRef | undefined; looking?: Looking | undefined; trying?: string[]; now?: boolean; after?: boolean }
export function sendChat(projectId: string, message: string, sent: ChatSent = {}) {
  const { images: rawImages, sender, looking: onScreen, trying, now, after } = sent;
  const project = getProject(projectId);
  if (!project) throw new Error(m().chatNoProject);
  const command = PERSON_COMMAND.exec(message)?.[1];
  if (command) { runForPerson(project, command.trim(), sender); return; }
  const { images, names } = saveImages(rawImages);
  if (!message && !images.length) throw new Error(m().emptyMessage);
  enqueue(project, { id: newId(), uuid: randomUUID(), text: message, images, names, sender, looking: onScreen, asked: true, ...(trying?.length ? { trying } : {}), ...(after && !now ? { after: true } : {}), ...(isLeadCommand(projectId, message) ? { bare: true } : {}) });
  if (now && busy.has(projectId)) deliverNow(projectId);
  else if (asked.has(projectId) && !after) settleQuestion(projectId, { answers: null, why: 'replaced' });
}
export function compactChat(projectId: string, sender?: PersonRef) {
  const project = getProject(projectId);
  if (!project) throw new Error(m().chatNoProject);
  if (busy.has(projectId)) throw new Error(m().chatBusyNow);
  if (!currentConversation(projectId).session_id) throw new Error(m().nothingToCompact);
  enqueue(project, { text: '/compact', images: [], sender, bare: true });
}
const queueChanged = (projectId: string) => announce({ type: 'chat_queue', project_id: projectId });
function enqueue(project: Project, turn: Turn) {
  if (busy.has(project.id)) { waiting.set(project.id, [...(waiting.get(project.id) ?? []), turn]); queueChanged(project.id); return; }
  settleRewind(project.id);
  shown(project.id, turn);
  void drain(project, turn);
}
export function shown(projectId: string, turn: Turn, leads = true) { if (turn.asked) addChat(projectId, 'user', turn.text, { images: turn.names, uuid: leads ? turn.uuid : undefined }); }
export const chatQueue = (projectId: string) => (waiting.get(projectId) ?? []).filter((q) => q.asked && q.id).map((q) => ({ id: q.id ?? '', text: q.text, images: q.names ?? [], sender: q.sender?.name ?? '', after: q.after === true }));
export function unqueueChat(projectId: string, id: string): Pick<Turn, 'text' | 'images'> | undefined {
  const queue = waiting.get(projectId) ?? [];
  const found = queue.find((q) => q.id === id);
  if (!found) return undefined;
  keepWaiting(projectId, queue.filter((q) => q !== found));
  return { text: found.text, images: found.images };
}
export function sendQueuedNow(projectId: string, id?: string): boolean {
  const queue = waiting.get(projectId) ?? [];
  const found = id === undefined ? queue[0] : queue.find((q) => q.id === id);
  if (!found) return false;
  keepWaiting(projectId, [found, ...queue.filter((q) => q !== found)]);
  deliverNow(projectId);
  return true;
}
function deliverNow(projectId: string) {
  if (asked.has(projectId)) settleQuestion(projectId, { answers: null, why: 'replaced' });
  else cutting.get(projectId)?.('steer');
}
function keepWaiting(projectId: string, rest: Turn[]) {
  if (rest.length) waiting.set(projectId, rest); else waiting.delete(projectId);
  queueChanged(projectId);
}
function takeLeading(projectId: string, like: Turn, steered = false): Turn[] {
  const queue = waiting.get(projectId) ?? [];
  const until = queue.findIndex((q) => q.sender?.id !== like.sender?.id || q.asked !== like.asked || (steered && q.after === true));
  const mine = until < 0 ? queue : queue.slice(0, until);
  if (mine.length) keepWaiting(projectId, until < 0 ? [] : queue.slice(until));
  return mine;
}

function turnText(project: Project, turn: Turn, before: string[]): string {
  const conversation = currentConversation(project.id);
  const context = changedContext(conversation, { person: aboutPerson(turn.sender), memory: memoryBrief(project.id) });
  return [...context, ...mailbox(project.id, conversation), ...stoppedBefore(conversation.id), ...before, ...contextLines(turn.looking, project.id), turn.text || m().chatSeeImage].join('\n\n');
}
function userMessage(project: Project, turn: Turn, before: string[] = []): SDKUserMessage {
  const content = [
    ...turn.images.map((image) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: image.type, data: image.data } })),
    { type: 'text' as const, text: turn.bare ? turn.text : turnText(project, turn, before) },
  ];
  return { type: 'user', message: { role: 'user', content }, parent_tool_use_id: null, ...(turn.uuid ? { uuid: turn.uuid } : {}) } as SDKUserMessage;
}

const steering = new Map<string, () => Promise<void>>();
type Cut = 'steer' | 'stop';
const cutting = new Map<string, (why: Cut) => void>();
const stoppedAnswers = new Map<string, { cut: Cut; partial: string }>();
const STOPPED_TAIL_CHARS = 2000;
function keepCut(cut: Cut, { projectId, conversationId }: { projectId: string; conversationId: string }, partial: string, say: Listening['say']) {
  const kept = partial.trim();
  if (kept) { say('agent', kept); stoppedAnswers.set(conversationId, { cut, partial: kept.slice(-STOPPED_TAIL_CHARS) }); }
  addChat(projectId, 'system', cut === 'stop' ? m().chatStopped : m().chatInterrupted, { conversationId });
}
function stoppedBefore(conversationId: string): string[] {
  const stopped = stoppedAnswers.get(conversationId);
  if (stopped === undefined) return [];
  stoppedAnswers.delete(conversationId);
  return [stopped.cut === 'stop' ? m().leadStoppedAt(stopped.partial) : m().leadCutAt(stopped.partial)];
}
interface Steered { message: SDKUserMessage; delivered: () => void }
function steerDoor() {
  const sent: Steered[] = [];
  let wake: (() => void) | undefined;
  let closed = false;
  return {
    send: (message: SDKUserMessage) => new Promise<void>((delivered) => { sent.push({ message, delivered }); wake?.(); }),
    async next(): Promise<Steered | undefined> {
      while (!sent.length && !closed) await new Promise<void>((resolve) => { wake = resolve; });
      return sent.shift();
    },
    close() { closed = true; wake?.(); for (const left of sent) left.delivered(); },
  };
}
export function showWaiting(projectId: string, tasks: WaitingTask[]) {
  if (tasks.length && getProject(projectId)) addChat(projectId, 'waiting', JSON.stringify({ tasks }));
}
onWaiting(showWaiting);
onNudge((projectId, text) => { const project = getProject(projectId); if (project) enqueue(project, { text, images: [] }); });

function nextTurn(projectId: string): Turn | undefined {
  const [first] = waiting.get(projectId) ?? [];
  if (!first) return undefined;
  const mine = takeLeading(projectId, first);
  mine.forEach((turn, i) => shown(projectId, turn, i === 0));
  return { ...first, text: mine.map((q) => q.text).filter(Boolean).join('\n\n'), images: mine.flatMap((q) => q.images), looking: mine.at(-1)?.looking };
}

async function drain(project: Project, first: Turn) {
  let prompt: Turn | undefined = first;
  while (prompt !== undefined) {
    const abort = new AbortController();
    busy.set(project.id, abort);
    if (prompt.sender) answering.set(project.id, prompt.sender.id); else answering.delete(project.id);
    announce({ type: 'chat_busy', project_id: project.id, busy: true });
    try {
      await answer(project, prompt, abort);
      if (prompt.asked) happened('leadAnswered', { conversationId: currentConversation(project.id).id, sender: prompt.sender });
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      const reason = failureOf(detail);
      if (abort.signal.aborted) addChat(project.id, 'system', m().chatStopped);
      else addChat(project.id, 'failure', JSON.stringify({ reason, detail }));
      const used = leadConnection();
      if (reason === 'rate_limit' && used) void noteLimit(used.id);
    }
    prompt = nextTurn(project.id);
  }
  answering.delete(project.id);
  busy.delete(project.id);
  announce({ type: 'chat_busy', project_id: project.id, busy: false });
}

export const answering = new Map<string, string>();
onCutOff((personId) => { for (const [projectId, who] of answering) if (who === personId) stopChat(projectId, personId); });

export function stopChat(projectId: string, cutOff?: string) {
  const queue = waiting.get(projectId) ?? [];
  keepWaiting(projectId, []);
  const back = new Map<string, Turn[]>();
  for (const turn of queue.filter((q) => q.asked && (cutOff === undefined || q.sender?.id !== cutOff))) back.set(turn.sender?.id ?? '', [...(back.get(turn.sender?.id ?? '') ?? []), turn]);
  for (const [person, turns] of back) announce({ type: 'chat_returned', project_id: projectId, person: person || null, items: turns.map((turn) => ({ text: turn.text, images: turn.images })) });
  if (asked.has(projectId)) settleQuestion(projectId, { answers: null, why: 'stopped' });
  const cut = cutting.get(projectId);
  if (cut) cut('stop'); else busy.get(projectId)?.abort();
}

const MEASURE_WITHIN_MS = 60_000;
export async function leadContextParts(project: Project): Promise<Measured> {
  const conversation = currentConversation(project.id);
  const options = leadOptions(project, { text: '', images: [] }, new AbortController(), conversation);
  const { resume: _resume, abortController: _abort, ...fresh } = options;
  const usage = await withIdleSession(fresh, MEASURE_WITHIN_MS, async (session) => { await session.mcpServerStatus(); return session.getContextUsage({ detail: 'full' }); });
  return measuredOf(usage);
}
