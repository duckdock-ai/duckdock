import { z } from 'zod';
import { shown, valueAt } from '../platform/heldValue.js';
import { readJson } from '../platform/stored.js';
import { STEP_VALUE, type AnswerField } from '../shapes/stepValues.shared.js';

const MAX_FIELDS = 60;
const MAX_DEPTH = 5;
const SAMPLE_CHARS = 60;

const STEP_PLACE = new RegExp(`^${STEP_VALUE}\\.([^.]+)(?:\\.(.+))?$`);
export interface FinishedStep { name: string; note: string | null; output: string }

const kept = z.object({ output: z.string() });

const answered = (answer: string): unknown => readJson(answer.slice(answer.indexOf('\n') + 1), z.unknown(), null);
const answerOf = (output: string): string => readJson(output, kept, { output: '' }).output;
const plain = z.record(z.string(), z.unknown()).nullable();
function valueOf(output: string): unknown {
  const answer = answerOf(output);
  return answer ? answered(answer) : readJson(output, plain, null);
}
const isHeld = (value: unknown): value is object => typeof value === 'object' && value !== null;

function leaves(value: unknown, path: string, depth: number, into: AnswerField[]): void {
  if (into.length >= MAX_FIELDS) return;
  if (!isHeld(value) || depth >= MAX_DEPTH) { if (path) into.push({ path, sample: shown(value).slice(0, SAMPLE_CHARS) }); return; }
  const inside = Array.isArray(value) ? value.slice(0, 1).map((item, index): [string, unknown] => [String(index), item]) : Object.entries(value);
  for (const [key, item] of inside) leaves(item, path ? `${path}.${key}` : key, depth + 1, into);
}

export function answerFields(answer: string): AnswerField[] {
  const into: AnswerField[] = [];
  leaves(answered(answer), '', 0, into);
  return into;
}

export function storedFields(output: string): AnswerField[] {
  const into: AnswerField[] = [];
  leaves(valueOf(output), '', 0, into);
  return into;
}

export function stepValue(steps: FinishedStep[], place: string): string {
  const [, name = '', path] = STEP_PLACE.exec(place) ?? [];
  const step = steps.findLast((one) => one.name.toLowerCase() === name.trim().toLowerCase());
  if (!step) return '';
  return path ? valueAt(valueOf(step.output), path) : step.note ?? '';
}
