import { spawn } from 'node:child_process';
import { confinedProgram } from '../agents/adapters/duckdock/sandbox.js';
import type { Isolation } from '../agents/adapters/types.js';
import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { holdChild } from '../platform/serverStop.js';

const ANSWER_MS = 120_000;
const HEADER_END = '\r\n\r\n';
const LENGTH = /Content-Length: (\d+)/i;
const PROGRESS = '$/progress';
const ASKS_SETTINGS = 'workspace/configuration';

const message = z.object({
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
  result: z.unknown().optional(),
  error: z.object({ message: z.string() }).optional(),
});
const progress = z.object({ token: z.union([z.string(), z.number()]), value: z.object({ kind: z.string() }) });
const settingsAsked = z.object({ items: z.array(z.unknown()) });

export interface Lsp {
  request: (method: string, params: unknown) => Promise<unknown>;
  notify: (method: string, params: unknown) => void;
  until: (method: string, holds: (params: unknown) => boolean) => Promise<void>;
  drained: () => Promise<void>;
  close: () => Promise<void>;
}

interface Waiting { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
interface Watcher { method: string; holds: (params: unknown) => boolean; resolve: () => void }

function within<T>(promise: Promise<T>, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what}: no answer`)), ANSWER_MS);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, (error: unknown) => { clearTimeout(timer); reject(error instanceof Error ? error : new Error(String(error))); });
  });
}

export function startLsp(command: string, args: string[], cwd: string, isolation: Isolation | null): Lsp {
  const how = confinedProgram(command, args, isolation);
  const child = spawn(how.file, how.args, { cwd, stdio: ['pipe', 'pipe', 'ignore'] });
  holdChild(child);
  const waiting = new Map<number, Waiting>();
  const last = new Map<string, unknown>();
  const active = new Set<string>();
  let watchers: Watcher[] = [];
  let idle: (() => void)[] = [];
  let buffer = Buffer.alloc(0);
  let next = 1;
  let stopped: Error | null = null;

  const send = (body: object) => {
    const text = JSON.stringify({ jsonrpc: '2.0', ...body });
    child.stdin.write(`Content-Length: ${Buffer.byteLength(text)}${HEADER_END}${text}`);
  };
  const fail = (error: Error) => {
    stopped = error;
    for (const one of waiting.values()) { clearTimeout(one.timer); one.reject(error); }
    waiting.clear();
  };
  const told = (method: string, params: unknown) => {
    last.set(method, params);
    const step = method === PROGRESS ? progress.safeParse(params) : null;
    if (step?.success) {
      if (step.data.value.kind === 'begin') active.add(String(step.data.token));
      if (step.data.value.kind === 'end') active.delete(String(step.data.token));
      if (!active.size) { for (const resolve of idle) resolve(); idle = []; }
    }
    const met = watchers.filter((w) => w.method === method && w.holds(params));
    watchers = watchers.filter((w) => !met.includes(w));
    for (const w of met) w.resolve();
  };
  const asked = (id: number | string, method: string, params: unknown) => {
    const items = method === ASKS_SETTINGS ? settingsAsked.safeParse(params) : null;
    send({ id, result: items?.success ? items.data.items.map(() => null) : null });
  };
  const take = (raw: string) => {
    const got = readJson(raw, message);
    if (!got) return;
    const { id, method, params, result, error } = got;
    if (method !== undefined && id !== undefined) { asked(id, method, params); return; }
    if (method !== undefined) { told(method, params); return; }
    const one = typeof id === 'number' ? waiting.get(id) : undefined;
    if (!one || typeof id !== 'number') return;
    waiting.delete(id);
    clearTimeout(one.timer);
    if (error) one.reject(new Error(error.message)); else one.resolve(result);
  };
  child.stdout.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const end = buffer.indexOf(HEADER_END);
      const length = end < 0 ? null : LENGTH.exec(buffer.subarray(0, end).toString());
      const size = Number(length?.[1] ?? NaN);
      const from = end + HEADER_END.length;
      if (end < 0 || Number.isNaN(size) || buffer.length < from + size) return;
      take(buffer.subarray(from, from + size).toString());
      buffer = buffer.subarray(from + size);
    }
  });
  child.on('error', fail);
  child.on('exit', () => fail(new Error(`${command} stopped`)));
  child.stdin.on('error', fail);

  return {
    request: (method, params) => new Promise((resolve, reject) => {
      if (stopped) { reject(stopped); return; }
      const id = next++;
      waiting.set(id, { resolve, reject, timer: setTimeout(() => { waiting.delete(id); reject(new Error(`${command} ${method}: no answer`)); }, ANSWER_MS) });
      send({ id, method, params });
    }),
    notify: (method, params) => send({ method, params }),
    until: (method, holds) => within(new Promise<void>((resolve) => { if (last.has(method) && holds(last.get(method))) resolve(); else watchers.push({ method, holds, resolve }); }), `${command} ${method}`),
    drained: () => within(new Promise<void>((resolve) => { if (active.size) idle.push(resolve); else resolve(); }), `${command} ${PROGRESS}`),
    close: async () => {
      if (stopped) return;
      const asked = new Promise<void>((resolve) => { const id = next++; waiting.set(id, { resolve: () => resolve(), reject: () => resolve(), timer: setTimeout(resolve, ANSWER_MS) }); send({ id, method: 'shutdown', params: null }); });
      await asked;
      if (!stopped) { send({ method: 'exit', params: null }); child.kill(); }
    },
  };
}
