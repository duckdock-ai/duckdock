import type { ActionExample, EventExample, ListExample, Surface } from '../../services.shared.js';

export interface Examples { actions?: Record<string, ActionExample>; lists?: Record<string, ListExample>; events?: Record<string, EventExample> }

const withOne = <T extends { id: string }, E>(all: T[] | undefined, examples: Record<string, E> | undefined): (T & { example?: E })[] | undefined =>
  all?.map((one) => { const example = examples?.[one.id]; return example ? { ...one, example } : one; });

export function withExamples<T extends Surface>(spec: T, examples: Examples | undefined): T {
  const actions = withOne(spec.actions, examples?.actions);
  const lists = withOne(spec.lists, examples?.lists);
  const events = withOne(spec.events, examples?.events);
  return { ...spec, ...(actions ? { actions } : {}), ...(lists ? { lists } : {}), ...(events ? { events } : {}) };
}
