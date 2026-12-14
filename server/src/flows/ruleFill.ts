import { z } from 'zod';
import type { Rule, Task } from '../db.js';
import { readJson } from '../platform/stored.js';
import { checksOf, passes } from '../shapes/condition.shared.js';
import { withEvent } from './eventNews.js';
import { withTask } from './stepText.js';

const eventShape = z.record(z.string(), z.union([z.string(), z.number()]));
export type EventFields = z.infer<typeof eventShape>;
export const storedEvent = (stored: string): EventFields => readJson(stored, eventShape, {});

export const ruleFill = (task: Task, event: EventFields): ((text: string) => string) => (text) => withTask(withEvent(text, event), task);
export const ruleHolds = (rule: Pick<Rule, 'checks' | 'combine'>, task: Task, event: EventFields): boolean => passes(checksOf(rule.checks), rule.combine === 'any' ? 'any' : 'all', ruleFill(task, event));
