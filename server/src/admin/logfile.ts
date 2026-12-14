import { redacted } from '../platform/redact.js';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DUCKDOCK_HOME } from '../platform/home.js';

const DIR = join(DUCKDOCK_HOME, 'logs');
const KEEP_DAYS = 14;
const PREFIX = 'duckdock-';
export const MAX_TAIL_BYTES = 250_000;
const ISO_DAY_CHARS = 10;

const day = () => new Date().toISOString().slice(0, ISO_DAY_CHARS);
export const logPath = () => join(DIR, `${PREFIX}${day()}.log`);

const logged = (part: unknown) => redacted(typeof part === 'string' ? part : part instanceof Error ? part.stack ?? part.message : JSON.stringify(part));

function write(level: string, parts: string[]) {
  const text = parts.join(' ');
  try { appendFileSync(logPath(), `${new Date().toISOString()} ${level} ${text}\n`); } catch { }
}

export function keepLog() {
  mkdirSync(DIR, { recursive: true });
  for (const f of readdirSync(DIR).filter((f) => f.startsWith(PREFIX)).sort().slice(0, -KEEP_DAYS)) rmSync(join(DIR, f));
  for (const level of ['log', 'warn', 'error'] as const) {
    const print = console[level].bind(console);
    console[level] = (...parts: unknown[]) => { const lines = parts.map(logged); print(...lines); write(level === 'log' ? 'info' : level, lines); };
  }
}

export function tailLog(cursor: number | null, limit: number, maxBytes: number): { file: string; cursor: number; lines: string[] } {
  const file = logPath();
  if (!existsSync(file)) return { file, cursor: 0, lines: [] };
  const size = statSync(file).size;
  const from = cursor !== null && cursor <= size ? cursor : Math.max(0, size - maxBytes);
  const buffer = Buffer.alloc(Math.min(size - from, maxBytes));
  const fd = openSync(file, 'r');
  try { readSync(fd, buffer, 0, buffer.length, from); } finally { closeSync(fd); }
  const text = buffer.toString('utf8');
  const end = text.lastIndexOf('\n') + 1;
  const lines = text.slice(0, end).split('\n').filter(Boolean);
  return { file, cursor: from + Buffer.byteLength(text.slice(0, end)), lines: cursor === null ? lines.slice(-limit) : lines };
}
