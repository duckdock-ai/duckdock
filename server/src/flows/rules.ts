import { AsyncLocalStorage } from 'node:async_hooks';
import { addEvent, getTask, rulesOf, rulesOn, type Rule, type Task } from '../db.js';
import { commandNamed, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { whenTaskEvent } from '../platform/lifecycle.js';
import { commandFields, commandInput, FieldUnread } from './commandFields.shared.js';
import { readJson } from '../platform/stored.js';
import { z } from 'zod';
import type { TaskEventName } from '../shapes/taskEvents.shared.js';
import { ruleFill, ruleHolds, type EventFields } from './ruleFill.js';

export const RULE_CHAIN_MAX = 4;
const inputShape = z.record(z.string(), z.string());
const chain = new AsyncLocalStorage<string[]>();
type AfterRules = (taskId: string) => Promise<void>;
const afterwards = new Map<TaskEventName, AfterRules[]>();

export function afterRules(name: TaskEventName, handler: AfterRules): void {
  afterwards.set(name, [...(afterwards.get(name) ?? []), handler]);
}

export const ruleActor = (rule: Rule, event: EventFields): Actor => ({ kind: 'rule', name: rule.name, ruleId: rule.id, projectId: rule.project_id ?? '', by: rule.turned_on_by, decides: rule.decides === 1, event });
export const ruleInput = (rule: Pick<Rule, 'input'>): Record<string, string> => readJson(rule.input, inputShape, {});

export function wouldRun(task: Task, command: string): string[] {
  return rulesOf(task.project_id).filter((rule) => rule.off === 0 && rule.command === command && ruleHolds(rule, task, {})).map((rule) => rule.id);
}

function inputOf(rule: Rule, task: Task, event: EventFields): Record<string, unknown> {
  const named = commandNamed(rule.command);
  if (!named) throw new Error(m().ruleCommandGone(rule.command));
  const fill = ruleFill(task, event);
  const given = ruleInput(rule);
  const asked = commandInput(commandFields(named.shape()), (id) => fill(given[id] ?? ''));
  if (asked.missing) throw new Error(m().ruleInputMissing(asked.missing));
  return asked.input;
}

const whyOf = (e: unknown): string => (e instanceof FieldUnread ? m().ruleInputUnread(e.field) : e instanceof Error ? e.message : String(e));

async function applyRule(taskId: string, rule: Rule, event: EventFields, causes: string[]): Promise<void> {
  const task = getTask(taskId);
  const named = commandNamed(rule.command);
  if (!task || !named || !ruleHolds(rule, task, event)) return;
  try {
    const input = inputOf(rule, task, event);
    await chain.run([...causes, rule.id], () => named.run(input, ruleActor(rule, event)));
    addEvent(task.id, 'system', 'dock', m().ruleRan(rule.name, rule.turned_on_by, rule.command));
  } catch (e) {
    addEvent(task.id, 'system', 'dock', m().ruleFailed(rule.name, whyOf(e)));
  }
}

export async function runRules(name: TaskEventName, taskId: string, event: EventFields, causes: string[]): Promise<void> {
  const task = getTask(taskId);
  if (!task) return;
  const rules = causes.length >= RULE_CHAIN_MAX ? [] : rulesOn(task.project_id, name);
  for (const rule of rules) {
    if (causes.includes(rule.id)) continue;
    await applyRule(taskId, rule, event, causes);
  }
  for (const after of afterwards.get(name) ?? []) await after(taskId);
}

whenTaskEvent((name, taskId, event) => {
  const causes = chain.getStore() ?? [];
  queueMicrotask(() => { void runRules(name, taskId, event, causes).catch((e: unknown) => console.error('duckdock rules failed:', e instanceof Error ? e.message : String(e))); });
});
