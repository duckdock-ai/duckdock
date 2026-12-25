import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ShownApp, ToolApp } from '../agents/mcpApps.shared.js';
import { DUCKDOCK_HOME } from './home.js';

const VIEW_NAME = /^[\w-]+\.html$/;
const KIB = 1024;
const MAX_PASSED_KIB = 64;
const MAX_PASSED_CHARS = MAX_PASSED_KIB * KIB;

export const appViewsDir = (): string => { const dir = join(DUCKDOCK_HOME, 'app-views'); mkdirSync(dir, { recursive: true }); return dir; };
export const isAppViewName = (name: string): boolean => VIEW_NAME.test(name);
const passed = (value: unknown): unknown => ((JSON.stringify(value) ?? '').length <= MAX_PASSED_CHARS ? value : null);

export function keptApp(app: ToolApp): ShownApp {
  const name = `${randomUUID()}.html`;
  writeFileSync(join(appViewsDir(), name), app.html);
  return { src: `/api/app-views/${name}`, uri: app.uri, csp: app.csp, input: passed(app.input), result: passed(app.result) };
}
