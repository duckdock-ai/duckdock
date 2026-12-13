import { EventEmitter } from 'node:events';
import { deliver, type StreamEntities, type StreamEvent, type StreamHandlers } from './stream.shared.js';

const MAX_LISTENERS = 100;
const CHANGE = 'change';
const bus = new EventEmitter();
bus.setMaxListeners(MAX_LISTENERS);

export interface AnnouncedEntities extends StreamEntities {}
export type Announced = StreamEvent<AnnouncedEntities>;
let held: Announced[] | null = null;
export const announce = (event: Announced): void => { if (held) held.push(event); else bus.emit(CHANGE, event); };
export function afterwards<T>(work: () => T): T {
  if (held) return work();
  held = [];
  let done: T;
  try { done = work(); } catch (e) { held = null; throw e; }
  const waiting = held;
  held = null;
  for (const event of waiting) bus.emit(CHANGE, event);
  return done;
}
export function onEvery(listener: (event: Announced) => void): () => void {
  bus.on(CHANGE, listener);
  return () => { bus.off(CHANGE, listener); };
}
export const onAnnounced = (handlers: Partial<StreamHandlers<AnnouncedEntities>>): (() => void) => onEvery((event) => deliver(handlers, event));
