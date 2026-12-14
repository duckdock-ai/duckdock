import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DUCKDOCK_HOME, OWNER_ONLY } from '../platform/home.js';
import { redacted } from '../platform/redact.js';
import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { requestCaptureOn } from '../settings/config.js';

const CAPTURES = 'captures';
const SAFE_NAME = /[^A-Za-z0-9_-]/g;
const MESSAGES_PATH = /\/messages$/;

export const capturesDir = (): string => join(DUCKDOCK_HOME, CAPTURES);
export const captureFile = (sessionId: string): string => join(capturesDir(), `${sessionId.replace(SAFE_NAME, '_')}.jsonl`);

function kept(sessionId: string, body: string) {
  const shown = redacted(body);
  if (readJson(shown, z.looseObject({})) === undefined) return;
  mkdirSync(capturesDir(), { recursive: true });
  appendFileSync(captureFile(sessionId), `${shown}\n`, { mode: OWNER_ONLY });
}

const pathOf = (input: Parameters<typeof fetch>[0]): string => new URL(input instanceof Request ? input.url : String(input)).pathname;

export function capturing(sessionId: string): typeof fetch {
  const captured = (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    if (init?.method === 'POST' && typeof init.body === 'string' && MESSAGES_PATH.test(pathOf(input))) kept(sessionId, init.body);
    return fetch(input, init);
  };
  return Object.assign(captured, { preconnect: fetch.preconnect });
}

export const captureFor = (sessionId: string | null | undefined): typeof fetch | null => (sessionId && requestCaptureOn() ? capturing(sessionId) : null);
