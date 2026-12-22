import { DEFAULT_THEME, THEMES, THEME_SETTING } from '../platform/theme.shared.js';
import { CHAT_EFFORT, EFFORT_LEVELS } from '../platform/effort.shared.js';
import { z } from 'zod';
import { announce } from '../platform/bus.js';
import { queueChanged } from '../platform/lifecycle.js';
import { CommandError, define, leadDrafted, mayManage, type Actor } from '../platform/command.js';
import { DEFAULT_LOOPS, getConnection, getSetting, keepsForItself, setBookkeeping, setSetting } from '../db.js';
import { MAX_LOOPS } from '../shapes/pipeline.shared.js';
import { present } from '../platform/present.shared.js';
import { SERVICE_DEFAULT_MODELS, SERVICE_OFF_WHILE_EMPTY, SERVICE_ROLE_IDS, SERVICE_ROLES, serviceKeys, type ServiceRole } from './serviceRoles.shared.js';
import { m } from '../platform/i18n.js';

const HOST = 'host';
const MAX_HOST_CHARS = 200;
const MAX_MODEL_CHARS = 120;
const OWN_STEPS = 'own_step_slots';
const LEARNING = 'learning';
const LEARNING_INTERVAL = 'learning_interval';
const DEFAULT_LEARNING_INTERVAL = 10;
const IMPROVEMENT_DAYS = 'improvement_days';
const DEFAULT_IMPROVEMENT_DAYS = 7;
const MAX_IMPROVEMENT_DAYS = 365;
const MAX_LEARNING_INTERVAL = 1000;
export const EMBED_MODEL = 'knowledge_embed_model';
export const EMBED_CONNECTION = 'knowledge_embed_connection';
const PICTURES_CAP = 'knowledge_pictures_cap';
const MAX_PICTURES_CAP = 1000;
const DEFAULT_PICTURES_CAP = 20;
export const MODEL_ROLES = { lead: { model: 'chat_model', connection: 'chat_connection' } } as const;
export type ModelRole = keyof typeof MODEL_ROLES;
const REMEMBER_INTERVAL = 'chat_memory_interval';
const LEAD_RUNTIME = 'chat_runtime';
const LEAD_RUNTIMES = ['claude-code', 'codex', 'duckdock'] as const;
const DEFAULT_REMEMBER_INTERVAL = 0;
const SETUP_LATER = 'setup_later';
const UPDATE_CHECK = 'desktop_update_check';
const UPDATE_PREVIEW = 'desktop_update_preview';
export const LOCAL_ENGINE = 'local_engine';
const REQUEST_CAPTURE = 'model_request_capture';
const DEFAULT_OWN_STEPS = 4;
const AGENT_LOOPS = 'agent_max_loops';
const MAX_OWN_STEPS = 32;
const MACHINE_SLOTS = 'machine_slots';
const MACHINE_OWN_STEPS = 'machine_own_steps';
const MACHINE_CHECKS = 'machine_checks';
const DEFAULT_MACHINE_CHECKS = 1;
const MEMORY_FLOOR = 'memory_floor_mb';
const MAX_MACHINE_SLOTS = 64;
const HOLD_REPEATS = 'hold_repeat_limit';
const MODEL_PROXY_LOCAL = 'model_proxy_local';
const SANDBOX_SOCKETS = 'sandbox_sockets';
const socketLines = (value: string): string[] => value.split('\n').map((line) => line.trim()).filter(Boolean);
const DEFAULT_HOLD_REPEATS = 2;
const MAX_HOLD_REPEATS = 20;
const MAX_MACHINE_OWN_STEPS = 128;
const MAX_MACHINE_CHECKS = 64;
const MAX_MEMORY_FLOOR_MB = 1_048_576;
const countUpTo = (max: number) => z.string().trim().regex(/^\d*$/).refine((v) => v === '' || (Number(v) >= 1 && Number(v) <= max), `empty or 1 to ${max}`);
interface Setting { key: string; description: string; value: z.ZodType<string>; fallback: string; read?: () => string; write?: (value: string) => void; drafted?: true; limitsQueue?: true; bookkeeping?: true }
const SERVICE_MODEL_SET = 'serviceModel.set';
export const SERVICE_MODELS_MARK = 'service_models';
const MAIN_NAMES = { lead: 'the lead agent', run: 'the agent of the run' } as const;
const serviceSettings = (): Setting[] => SERVICE_ROLE_IDS.flatMap((role) => {
  const shape = SERVICE_ROLES[role];
  const keys = serviceKeys(role);
  const model: Setting = { key: keys.model, drafted: true, description: `Model of ${shape.does}. ${SERVICE_OFF_WHILE_EMPTY.includes(role) ? 'Empty turns it off.' : `Empty runs it on the model of ${MAIN_NAMES[shape.main]}.`} Changed with ${SERVICE_MODEL_SET}.`, value: z.string().trim().max(MAX_MODEL_CHARS), fallback: SERVICE_DEFAULT_MODELS[role] ?? '' };
  const account: Setting = { key: keys.connection, drafted: true, description: `Account (connection id) of ${shape.does}. Empty runs it on the account of ${MAIN_NAMES[shape.main]}. Changed with ${SERVICE_MODEL_SET}.`, value: z.string().trim().max(MAX_MODEL_CHARS), fallback: '' };
  return shape.account ? [model, account] : [model];
});
export const SETTINGS: Setting[] = [
  { key: THEME_SETTING, bookkeeping: true, description: 'The colour scheme of the interface for everyone of this DuckDock: system (follow the computer), dark or light.', value: z.enum(THEMES), fallback: DEFAULT_THEME },
  { key: HOST, description: 'The name or address of the machine DuckDock runs on, as people reach it: the addresses of the processes it starts for tasks are built from it.', value: z.string().trim().min(1).max(MAX_HOST_CHARS), fallback: 'localhost' },
  { key: OWN_STEPS, limitsQueue: true, description: "How many of DuckDock's own steps (checks, commands, merges) run at once in one project. Agents have their own limit: the project's slots.", value: z.string().regex(/^\d+$/).refine((v) => Number(v) >= 1 && Number(v) <= MAX_OWN_STEPS, `1 to ${MAX_OWN_STEPS}`), fallback: String(DEFAULT_OWN_STEPS) },
  { key: MACHINE_SLOTS, limitsQueue: true, description: "How many agents run at once on this whole machine, across every project, on top of each project's slots. Empty follows the memory of the machine: one agent per gigabyte, at least 2 and at most 8.", value: countUpTo(MAX_MACHINE_SLOTS), fallback: '' },
  { key: MACHINE_OWN_STEPS, limitsQueue: true, description: "How many of DuckDock's own steps (checks, commands, merges) run at once on this whole machine, on top of own_step_slots of each project. Empty is twice the agents at once on the machine.", value: countUpTo(MAX_MACHINE_OWN_STEPS), fallback: '' },
  { key: MACHINE_CHECKS, limitsQueue: true, description: `How many of DuckDock's check steps (the project check, a command step, a sync and a merge that run the project's tests and builds) run at once on this whole machine, across every project, 1 to ${MAX_MACHINE_CHECKS}. ${DEFAULT_MACHINE_CHECKS} by default, so the tests of one task do not take every core while the person works. The commands an agent runs inside its own step are not counted.`, value: z.string().regex(/^\d+$/).refine((v) => Number(v) >= 1 && Number(v) <= MAX_MACHINE_CHECKS, `1 to ${MAX_MACHINE_CHECKS}`), fallback: String(DEFAULT_MACHINE_CHECKS) },
  { key: MEMORY_FLOOR, limitsQueue: true, description: 'Free memory of the machine, in megabytes, below which no new agent or own step starts; the task waits and says so in its feed. Empty is 2048: room for one more agent, counted at 1 GB, and 1 GB left for the rest of the machine, whatever the size of its memory.', value: z.string().trim().regex(/^\d*$/).refine((v) => v === '' || Number(v) <= MAX_MEMORY_FLOOR_MB, `empty or 0 to ${MAX_MEMORY_FLOOR_MB}`), fallback: '' },
  { key: MODEL_PROXY_LOCAL, description: 'Whether agents on this machine reach their model through DuckDock\'s model proxy, so the model key stays in DuckDock and never enters the agent\'s process: on or off. Off by default: on this machine the key goes to the runtime as before. A place that is not this machine, such as a Docker container, always uses the proxy.', value: z.enum(['on', 'off']), fallback: 'off' },
  { key: SANDBOX_SOCKETS, description: 'Unix sockets a sandboxed agent may connect to, one absolute path per line, for example /var/run/docker.sock for Docker or the path in SSH_AUTH_SOCK for ssh-agent. Empty, the default, lets none: no task agent, check or command step reaches Docker, ssh-agent, gpg-agent or any other service of this machine over a socket. A socket listed here hands that service to every sandboxed run on this machine. On Linux the sandbox cannot tell sockets apart by path, so any line here opens every socket the run can see.', value: z.string().refine((v) => socketLines(v).every((line) => line.startsWith('/') && !line.includes('*')), 'absolute paths, one per line, no wildcards'), fallback: '' },
  { key: HOLD_REPEATS, description: `After how many identical stops in a row (the same step waiting for a person for the same reason, numbers and ids aside) a task waits as "same again" in For me and announces hold.repeated, 1 to ${MAX_HOLD_REPEATS}. Moving to another step starts the count again.`, value: z.string().regex(/^\d+$/).refine((v) => Number(v) >= 1 && Number(v) <= MAX_HOLD_REPEATS, `1 to ${MAX_HOLD_REPEATS}`), fallback: String(DEFAULT_HOLD_REPEATS) },
  { key: AGENT_LOOPS, description: `How many times a task with a single agent and no pipeline goes back to its agent for rework (a failed check, a return by a person) before it waits for a person to decide. The same default as a new pipeline: ${DEFAULT_LOOPS}.`, value: z.string().regex(/^\d+$/).refine((v) => Number(v) <= MAX_LOOPS, `0 to ${MAX_LOOPS}`), fallback: String(DEFAULT_LOOPS) },
  { key: LEARNING, description: 'Whether DuckDock learns from the work of its agents: after a run of an agent a background review reads the whole conversation and works what it taught into the skill library. Off by default: it is background model work the person turns on. on or off.', value: z.enum(['on', 'off']), fallback: 'off' },
  { key: LEARNING_INTERVAL, description: 'How many tool calls of the agents of one task pass between two background reviews of its work. 0 leaves only the review a person starts by hand.', value: z.string().regex(/^\d+$/).refine((v) => Number(v) <= MAX_LEARNING_INTERVAL, `0 to ${MAX_LEARNING_INTERVAL}`), fallback: String(DEFAULT_LEARNING_INTERVAL) },
  { key: IMPROVEMENT_DAYS, description: 'How many days pass between two improvement reviews of a project: an agent reads how the work went (review returns, rejections, held and failed steps, refused tools, tokens) and proposes changes to pipelines, prompts, skills and tools for a person to accept. A review runs only when tasks were worked on since the last one. 0 leaves only the review a person starts by hand.', value: z.string().regex(/^\d+$/).refine((v) => Number(v) <= MAX_IMPROVEMENT_DAYS, `0 to ${MAX_IMPROVEMENT_DAYS}`), fallback: String(DEFAULT_IMPROVEMENT_DAYS) },
  { key: REMEMBER_INTERVAL, description: 'How many messages of a person in one conversation with the lead agent pass between two background reviews of that conversation (each reads only the messages since the previous one, in one short call on the model of the memory service role, by default the small model of the knowledge terms), which keep the standing facts said in it: about the person in their notes, about the project in the project knowledge. Runs in every mode of the conversation, with the rights of the person whose conversation it is; what it writes into the project knowledge waits for a person to confirm it, and the conversation shows what was kept. 0, the default, turns it off and leaves only the review a person starts by hand: like the lessons, it is background model work the person turns on.', value: z.string().regex(/^\d+$/).refine((v) => Number(v) <= MAX_LEARNING_INTERVAL, `0 to ${MAX_LEARNING_INTERVAL}`), fallback: String(DEFAULT_REMEMBER_INTERVAL) },
  { key: PICTURES_CAP, description: `How many pictures and scanned pages of one knowledge document the pictures service model reads without asking, 0 to ${MAX_PICTURES_CAP}. A document with more waits with the estimated price until a person allows it (knowledge.document_read). Pictures already read are never read again.`, value: z.string().regex(/^\d+$/).refine((v) => Number(v) <= MAX_PICTURES_CAP, `0 to ${MAX_PICTURES_CAP}`), fallback: String(DEFAULT_PICTURES_CAP) },
  { key: EMBED_MODEL, description: 'Model that turns knowledge into vectors for search by meaning, as the connection names it (for example bge-m3, which finds a page written in another language than the question). Empty means search by words only. Changed with knowledge.vectors, which checks the model with a real request first.', value: z.string().trim().max(MAX_MODEL_CHARS), fallback: '' },
  { key: EMBED_CONNECTION, description: 'Connection (id) whose OpenAI-compatible API turns knowledge into vectors. A connection that is not on this machine sends the text of the knowledge to that service. Changed with knowledge.vectors.', value: z.string().trim().max(MAX_MODEL_CHARS), fallback: '' },
  { key: SETUP_LATER, bookkeeping: true, description: 'Whether the first-run introduction is finished or put away: off opens it (welcome, how DuckDock works, connecting a model, the first project, the first piece of work) over the interface; on leaves only the setup list in Settings → General.', value: z.enum(['on', 'off']), fallback: 'off' },
  { key: LOCAL_ENGINE, description: 'Whether the engine that runs downloaded models on this computer starts with DuckDock: on after local.start, off after local.stop, which frees all the memory the models held.', value: z.enum(['on', 'off']), fallback: 'off' },
  { key: UPDATE_CHECK, description: 'Whether the desktop app looks for a new version by itself: a short while after it starts, then every hour. on or off; off leaves only Check for updates in Settings and in the menu bar or tray menu.', value: z.enum(['on', 'off']), fallback: 'on' },
  { key: UPDATE_PREVIEW, description: 'Whether the desktop app is offered preview versions: on also offers the canary builds of main, published as pre-releases about once a day and tested less; off (the default) offers only published stable versions.', value: z.enum(['on', 'off']), fallback: 'off' },
  { key: MODEL_ROLES.lead.connection, description: 'Account (connection id) the lead agent and the writing help run on; empty picks the first working account in the order they were added, so the one connected first, usually in the first-run introduction, leads. A task agent with no connection and no model of its own runs on this account too while it works, and on the first working account in that order when it does not.', value: z.string().trim().max(MAX_MODEL_CHARS), fallback: '' },
  { key: 'chat_model', description: 'Model the lead agent in the project chat runs on; empty means the default of its runtime. A task agent with no connection and no model of its own runs on it too, on the lead\'s account.', value: z.string().max(MAX_MODEL_CHARS), fallback: '' },
  { key: LEAD_RUNTIME, description: 'Runtime the lead agent in the project chat runs on: claude-code, codex or duckdock (DuckDock\'s own); empty, the default, follows its account: DuckDock\'s own runtime when the account serves it, otherwise the runtime of the account. When its account cannot serve the runtime named or the program is missing, the lead goes the same way, so it works on any working connection.', value: z.enum(['', ...LEAD_RUNTIMES]), fallback: '' },
  ...serviceSettings(),
  { key: REQUEST_CAPTURE, description: 'For debugging the DuckDock runtime: on writes the body of every request it sends to a model over the Anthropic protocol to captures/<session>.jsonl in the DuckDock data folder, one request per line, with anything shaped like a key hidden. The files hold the conversations as sent, so keep them on this machine and delete them when done. Off by default.', value: z.enum(['on', 'off']), fallback: 'off' },
  { key: CHAT_EFFORT, description: 'How hard the lead agent in the project chat thinks and works: low, medium, high, xhigh or max; empty leaves it to the model. Higher is more thorough, slower and uses limits faster.', value: z.enum(['', ...EFFORT_LEVELS]), fallback: '' },
];
for (const setting of SETTINGS) if (setting.bookkeeping) keepsForItself(setting.key);
const find = (key: string) => { const s = SETTINGS.find((x) => x.key === key); if (!s) throw new CommandError('not_found', m().unknownSetting(key, SETTINGS.map((x) => x.key).join(', '))); return s; };
const keptOf = (s: Setting): string | null => {
  const stored = s.read ? undefined : getSetting(s.key);
  return stored === undefined || s.value.safeParse(stored).success ? null : stored;
};
const read = (s: Setting) => (s.read ? s.read() : keptOf(s) === null ? getSetting(s.key) ?? s.fallback : s.fallback);
export const settingValue = (key: string): string => read(find(key));
export const keptSettings = (): { key: string; kept: string; value: string }[] =>
  SETTINGS.flatMap((s) => { const kept = keptOf(s); return kept === null ? [] : [{ key: s.key, kept, value: s.fallback }]; });
function write(s: Setting, value: string) {
  if (s.write) s.write(value); else if (s.bookkeeping) setBookkeeping(s.key, value); else setSetting(s.key, value);
  announce({ type: 'state' });
  if (s.limitsQueue) queueChanged();
}

export const ownStepSlots = (): number => Number(read(find(OWN_STEPS))) || DEFAULT_OWN_STEPS;
const chosenNumber = (key: string): number | null => { const value = read(find(key)); return value === '' ? null : Number(value); };
export const machineSettings = (): { slots: number | null; ownSteps: number | null; checks: number; floorMb: number | null } => ({ slots: chosenNumber(MACHINE_SLOTS), ownSteps: chosenNumber(MACHINE_OWN_STEPS), checks: Number(read(find(MACHINE_CHECKS))) || DEFAULT_MACHINE_CHECKS, floorMb: chosenNumber(MEMORY_FLOOR) });
export const grantedSockets = (): string[] => socketLines(read(find(SANDBOX_SOCKETS)));
export const modelProxyHere = (): boolean => read(find(MODEL_PROXY_LOCAL)) === 'on';
export const holdRepeatLimit = (): number => Number(read(find(HOLD_REPEATS))) || DEFAULT_HOLD_REPEATS;
export const agentMaxLoops = (): number => Number(read(find(AGENT_LOOPS)));

export const setupLater = (): boolean => read(find(SETUP_LATER)) === 'on';
export const desktopUpdates = (): { automatic: boolean; preview: boolean } => ({ automatic: read(find(UPDATE_CHECK)) === 'on', preview: read(find(UPDATE_PREVIEW)) === 'on' });
export const requestCaptureOn = (): boolean => read(find(REQUEST_CAPTURE)) === 'on';
export const learningOn = (): boolean => read(find(LEARNING)) === 'on';
export const learningInterval = (): number => Number(read(find(LEARNING_INTERVAL)));
export const improvementDays = (): number => Number(read(find(IMPROVEMENT_DAYS)));

export const machineHost = (): string => read(find(HOST));

export const rememberInterval = (): number => Number(read(find(REMEMBER_INTERVAL)));
export const termsModel = (): string => read(find(serviceKeys('terms').model));
export const picturesCap = (): number => Number(read(find(PICTURES_CAP)));
export const leadRuntime = (): string => read(find(LEAD_RUNTIME));
export const roleRun = (role: ModelRole): { model: string; connectionId: string | null } => ({ model: read(find(MODEL_ROLES[role].model)), connectionId: read(find(MODEL_ROLES[role].connection)) || null });
export interface RoleRun { model: string; connectionId: string | null }
export type RunRole = { [R in ServiceRole]: (typeof SERVICE_ROLES)[R]['main'] extends 'run' ? R : never }[ServiceRole];
type AskRole = Exclude<ServiceRole, RunRole>;
export function serviceRun(role: AskRole): RoleRun;
export function serviceRun(role: RunRole, run: RoleRun): RoleRun;
export function serviceRun(role: ServiceRole, run?: RoleRun): RoleRun {
  const shape = SERVICE_ROLES[role];
  const main = shape.main === 'run' ? present(run, `the run of ${role}`) : roleRun(shape.main);
  const keys = serviceKeys(role);
  const model = read(find(keys.model));
  const connection = shape.account ? read(find(keys.connection)) : '';
  if (!model && !connection) return main;
  return { model: model || main.model, connectionId: connection || main.connectionId };
}
export function serviceChosen(role: ServiceRole): boolean {
  const keys = serviceKeys(role);
  return !!(read(find(keys.model)) || (SERVICE_ROLES[role].account && read(find(keys.connection))));
}
export const embedderSettings = (): { model: string; connectionId: string } => ({ model: read(find(EMBED_MODEL)), connectionId: read(find(EMBED_CONNECTION)) });
export function setEmbedder(connectionId: string, model: string): void {
  write(find(EMBED_CONNECTION), connectionId);
  write(find(EMBED_MODEL), model);
}

function managed(actor: Actor, key: string): Setting {
  if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage);
  const setting = find(key);
  if (setting.drafted) leadDrafted(actor, { name: SERVICE_MODEL_SET, lead: 'draft' });
  return setting;
}

export const configGet = define({
  name: 'config.get', effect: 'read', description: 'Settings of DuckDock itself with their descriptions; one of them when key is given. A stored value that fails its check is shown as kept: DuckDock keeps it untouched and uses the default until it is set again.',
  input: z.object({ key: z.string().optional() }),
  run: (input) => (input.key ? [find(input.key)] : SETTINGS).map((s) => { const kept = keptOf(s); return { key: s.key, value: read(s), description: s.description, ...(kept === null ? {} : { kept }) }; }),
});
export const configSet = define({
  name: 'config.set', lead: 'ask', grants: true, effect: 'write', description: 'Change a setting of DuckDock itself. The value is checked before it is saved.',
  input: z.object({ key: z.string(), value: z.string() }),
  run: (input, actor) => {
    const setting = managed(actor, input.key);
    const value = setting.value.safeParse(input.value);
    if (!value.success) throw new CommandError('invalid', `${input.key}: ${value.error.issues.map((i) => i.message).join('; ')}`);
    const changed = read(setting) !== value.data;
    if (changed) write(setting, value.data);
    return { key: setting.key, value: value.data, changed };
  },
});
export const configUnset = define({
  name: 'config.unset', lead: 'ask', effect: 'write', description: 'Put a setting of DuckDock back to its default.',
  input: z.object({ key: z.string() }),
  run: (input, actor) => {
    const setting = managed(actor, input.key);
    write(setting, setting.fallback);
    return { key: setting.key, value: setting.fallback, changed: true };
  },
});

export const serviceModelList = define({
  name: 'serviceModel.list', effect: 'read',
  description: 'The model for each kind of work of DuckDock: for every role what it does, the model and the account chosen for it (empty means the main model of the role, or off for the roles that are off while empty) and the default. Change one with serviceModel.set.',
  input: z.object({}),
  run: () => SERVICE_ROLE_IDS.map((role) => {
    const keys = serviceKeys(role);
    const shape = SERVICE_ROLES[role];
    return { role, does: shape.does, model: read(find(keys.model)), connection_id: shape.account ? read(find(keys.connection)) : '', default_model: SERVICE_DEFAULT_MODELS[role] ?? '', empty_means: SERVICE_OFF_WHILE_EMPTY.includes(role) ? 'off' : MAIN_NAMES[shape.main] };
  }),
});

export const serviceModelSet = define({
  name: SERVICE_MODEL_SET, lead: 'draft', effect: 'write',
  description: `Choose the model and the account of one kind of DuckDock's own background work, so it can run on a cheaper model than the agents. role: ${SERVICE_ROLE_IDS.join(', ')}; serviceModel.list says what each does. model: the model id, empty for the model of the main agent of that work; connection_id: the account, empty for its account (lessons keep the account of the run and take none).`,
  input: z.object({ role: z.enum(SERVICE_ROLE_IDS), model: z.string().trim().max(MAX_MODEL_CHARS), connection_id: z.string().trim().max(MAX_MODEL_CHARS).default('') }),
  form: () => ({ place: { view: 'settings', section: 'models', item: SERVICE_MODELS_MARK }, card: true }),
  run: (input, actor) => {
    if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage);
    if (input.connection_id && !SERVICE_ROLES[input.role].account) throw new CommandError('invalid', m().serviceRoleKeepsAccount);
    if (input.connection_id && !getConnection(input.connection_id)) throw new CommandError('not_found', m().connectionNotFound);
    const keys = serviceKeys(input.role);
    write(find(keys.model), input.model);
    if (SERVICE_ROLES[input.role].account) write(find(keys.connection), input.connection_id);
    return { role: input.role, model: input.model, connection_id: input.connection_id };
  },
});
