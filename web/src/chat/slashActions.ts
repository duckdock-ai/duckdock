import { api, command, type PermissionList, type Task } from '../platform/api';
import type { Dict } from '../platform/i18n';
import { lookingAt, showSection, showTask, showView } from '../platform/route';
import { DIFF_TAB, showTaskTab } from '../platform/taskTab';
import { OPEN_CONVERSATIONS } from './Conversations';

const SHORTEST_ID = 4;
const ALLOW = 'once';
const REFUSE = 'refuse';
const ASIDE_WORD = '/btw ';
const EFFORT_WORD = '/effort ';

export interface SlashDeps {
  t: Dict; projectId: string; conversationId: string; path: string; tasks: Task[];
  setDraft: (text: string) => void; notify: (m: string) => void; post: (text: string) => void;
  lastAnswer: () => string; rewind: () => void; takeQueued: () => void; setMode: (word: string) => void; openPalette: () => void;
}
export type SlashAction = (args: string) => void;

const fail = (deps: SlashDeps) => (e: Error) => deps.notify(e.message);

function answerAsk(deps: SlashDeps, choice: string, note: string) {
  command<PermissionList>('permission.list', { project_id: deps.projectId })
    .then((list) => {
      const ask = list.open.find((one) => !one.task_id) ?? list.open[0];
      if (!ask) { deps.notify(deps.t.chat.slashNoAsk); return undefined; }
      return command('ask.answer', { id: ask.id, choice: ask.options.includes(choice) ? choice : (ask.options[0] ?? choice), note: choice === REFUSE ? note : '' });
    })
    .catch(fail(deps));
}

function openOrMakeTask(deps: SlashDeps, args: string) {
  const word = args.trim();
  const found = word.length >= SHORTEST_ID ? deps.tasks.filter((one) => one.id.startsWith(word)) : [];
  const [only] = found;
  if (only && found.length === 1) { showTask(deps.projectId, only.id); return; }
  command<{ id: string }>('task.create', { project_id: deps.projectId, title: word })
    .then((made) => showTask(deps.projectId, made.id))
    .catch(fail(deps));
}

function conversationActions(deps: SlashDeps): Record<string, SlashAction> {
  const call = (path: string, method: string, body?: unknown) => { api(path, method, body).catch(fail(deps)); };
  return {
    new: () => call(`/projects/${deps.projectId}/chat`, 'DELETE'),
    compact: () => call(`/projects/${deps.projectId}/chat/compact`, 'POST', { conversation_id: deps.conversationId }),
    btw: (args) => deps.post(`${ASIDE_WORD}${args}`),
    stop: () => call(`${deps.path}/stop`, 'POST'),
    retry: () => call(`${deps.path}/retry`, 'POST'),
    rewind: () => deps.rewind(),
    title: (args) => call(`/conversations/${deps.conversationId}`, 'PATCH', { title: args }),
    resume: () => window.dispatchEvent(new Event(OPEN_CONVERSATIONS)),
    queue: () => deps.takeQueued(),
    steer: (args) => deps.post(args),
    copy: () => { const text = deps.lastAnswer(); if (text) void navigator.clipboard.writeText(text).then(() => deps.notify(deps.t.chat.copied)); else deps.notify(deps.t.chat.slashNothingToCopy); },
  };
}

function placeActions(deps: SlashDeps): Record<string, SlashAction> {
  return {
    task: (args) => openOrMakeTask(deps, args),
    tasks: () => showView('board'),
    board: () => showView('board'),
    state: () => showView('state'),
    agents: () => showView('agents'),
    approve: () => answerAsk(deps, ALLOW, ''),
    deny: (args) => answerAsk(deps, REFUSE, args),
    diff: () => { const open = lookingAt().task; if (open) showTaskTab(deps.projectId, open, DIFF_TAB); else showView('code'); },
    review: () => showView('review'),
    model: () => showSection('models'),
    mode: (args) => deps.setMode(args),
    effort: () => deps.setDraft(EFFORT_WORD),
    skills: () => showSection('skills'),
    mcp: () => showSection('services'),
    memory: () => showView('memory'),
    rules: () => showSection('permissions'),
    usage: () => showView('week'),
    help: () => deps.openPalette(),
  };
}

export function slashActions(deps: SlashDeps): Record<string, SlashAction> {
  return { ...conversationActions(deps), ...placeActions(deps) };
}
