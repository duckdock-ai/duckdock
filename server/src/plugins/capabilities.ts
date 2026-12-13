import { z } from 'zod';
import { listServiceConnections } from '../db.js';
import { stepTypes } from '../flows/stepRegistry.js';
import { commandNamed, commands, CommandError, define } from '../platform/command.js';
import { getLanguage, m } from '../platform/i18n.js';
import { services } from '../services/serviceRegistry.js';
import { wordsIn } from '../services/services.shared.js';
import { pluginProperties, taskActions, taskBadgesBy, taskFieldsBy } from '../fields/taskExtensions.js';
import { plugins } from './host.js';

export const CAPABILITY_KINDS = ['step', 'action', 'tool', 'command', 'task_field', 'task_action', 'task_badge'] as const;
type Kind = (typeof CAPABILITY_KINDS)[number];
interface Need { kind: 'connection' | 'plugin'; id: string; met: boolean }
interface Capability { kind: Kind; id: string; name: string; source: string; effect?: string; about?: string; inputs?: unknown; outputs?: unknown; needs: Need[] }

const CORE = 'core';
const MAX_WORDS_CHARS = 200;
const FIRST_SENTENCE = /^[^.!?]*[.!?]?/;
const sentence = (text: string) => FIRST_SENTENCE.exec(text)?.[0]?.trim() ?? text;
const ownerOf = (pick: (plugin: ReturnType<typeof plugins>[number]) => string[], id: string) => plugins().find((plugin) => plugin.source !== 'core' && pick(plugin).includes(id))?.id ?? CORE;

function stepCapabilities(): Capability[] {
  return stepTypes().map((type) => ({
    kind: 'step', id: type.id, name: type.words?.[getLanguage()]?.label ?? type.id, source: ownerOf((p) => p.steps, type.id),
    inputs: { type: 'object', properties: Object.fromEntries((type.settings ?? []).map((setting) => [setting.id, { type: 'string', ...(setting.pick ? { 'x-duckdock-pick': setting.pick } : {}), ...(setting.choices ? { enum: [...setting.choices] } : {}) }])), required: (type.settings ?? []).filter((one) => one.required).map((one) => one.id), ...(type.inputs ? { 'x-duckdock-inputs': type.inputs } : {}) },
    outputs: { outcomes: type.outcomes.map((one) => one.id) }, needs: [],
  }));
}

function actionCapabilities(): Capability[] {
  const connected = new Set(listServiceConnections().map((one) => one.service));
  return services().flatMap((spec) => (spec.actions ?? []).map((action): Capability => ({
    kind: 'action', id: `${spec.id}.${action.id}`, name: `${spec.name} · ${wordsIn(action.name, getLanguage())}`, source: ownerOf((p) => p.services, spec.id), effect: action.effect ?? '',
    inputs: { type: 'object', properties: Object.fromEntries(action.fields.map((field) => [field.id, { type: field.numeric ? 'number' : 'string', title: wordsIn(field.words, getLanguage()).label }])), required: action.fields.filter((one) => one.required).map((one) => one.id) },
    outputs: (action.outputs ?? []).map((output) => ({ path: output.path, title: wordsIn(output.words, getLanguage()) })),
    needs: [{ kind: 'connection', id: spec.id, met: connected.has(spec.id) }],
  })));
}

function commandCapabilities(): Capability[] {
  const tools = new Set(plugins().flatMap((plugin) => plugin.tools));
  return commands().map((command) => ({
    kind: tools.has(command.name) ? 'tool' : 'command', id: command.name, name: command.name, about: sentence(command.description), effect: command.effect,
    source: ownerOf((p) => [...p.commands, ...p.tools], command.name), needs: [],
  }));
}

function taskCapabilities(): Capability[] {
  const fields = pluginProperties();
  return [
    ...taskFieldsBy().map(({ plugin, id }): Capability => ({ kind: 'task_field', id: `${plugin}.${id}`, name: fields.find((one) => one.id === `${plugin}.${id}`)?.name ?? id, source: plugin, needs: [] })),
    ...taskActions().map((action): Capability => ({ kind: 'task_action', id: `${action.plugin}.${action.id}`, name: action.label, source: action.plugin, needs: [{ kind: 'plugin', id: action.plugin, met: true }], inputs: { command: action.command } })),
    ...taskBadgesBy().map(({ plugin, id }): Capability => ({ kind: 'task_badge', id: `${plugin}.${id}`, name: id, source: plugin, needs: [] })),
  ];
}

const everything = (): Capability[] => [...stepCapabilities(), ...actionCapabilities(), ...commandCapabilities(), ...taskCapabilities()];
const summary = ({ inputs: _inputs, outputs: _outputs, ...rest }: Capability) => rest;

export const capabilityList = define({
  name: 'capability.list',
  effect: 'read',
  description: 'What this DuckDock can do, from the core, plugins and connected services: step types for pipelines, actions of services, tools of plugins for agents, commands, and task fields, actions and badges plugins add. Each says its source, effect and what it needs (a service connection, a plugin), and whether that need is met now. Filter by kind or by words of its id and name. Ask capability.describe for the inputs and outputs of one.',
  input: z.object({ kind: z.enum(CAPABILITY_KINDS).optional(), words: z.string().max(MAX_WORDS_CHARS).optional() }),
  run: ({ kind, words }) => {
    const asked = (words ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const fits = (one: Capability) => (!kind || one.kind === kind) && asked.every((word) => `${one.id} ${one.name} ${one.about ?? ''}`.toLowerCase().includes(word));
    return { capabilities: everything().filter(fits).map(summary) };
  },
});

export const capabilityDescribe = define({
  name: 'capability.describe',
  effect: 'read',
  description: 'One capability by id with its inputs (a JSON Schema) and outputs: for a step type its settings and outcomes, for a service action its fields and answer paths, for a command or tool the shape of its input.',
  input: z.object({ id: z.string().min(1) }),
  run: ({ id }) => {
    const found = everything().find((one) => one.id === id);
    if (!found) throw new CommandError('not_found', m().capabilityMissing(id));
    const command = found.kind === 'command' || found.kind === 'tool' ? commandNamed(id) : undefined;
    return command ? { ...found, about: command.description, inputs: command.shape() } : found;
  },
});
