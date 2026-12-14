import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runtimes } from '../src/agents/adapters/index.js';
import { sandboxRefusal } from '../src/flows/policy.js';
import { hereOpen } from '../src/here/hereCommands.js';
import { m } from '../src/platform/i18n.js';
import { run } from '../src/platform/command.js';
import { repository } from './instance.js';

const base = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-shuts-')));
const config = join(base, 'claude-config');
const inside = join(config, 'jobs', 'work');
const beside = `${config}-like`;
for (const folder of [inside, beside]) mkdirSync(folder, { recursive: true });
const before = process.env.CLAUDE_CONFIG_DIR;
process.env.CLAUDE_CONFIG_DIR = config;
const made: string[] = [];
afterAll(() => {
  if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = before;
  for (const one of [base, ...made]) rmSync(one, { recursive: true, force: true });
});
const claude = runtimes['claude-code'];
const operator = { kind: 'operator' } as const;

test('a runtime refuses a working folder inside a folder its sandbox keeps shut, by name and with a way out', () => {
  if (!claude) throw new Error('claude-code');
  expect(sandboxRefusal(claude, inside, {})).toBe(m().sandboxShuts(claude.label, inside, config));
  expect(sandboxRefusal(claude, beside, {})).toBeNull();
  expect(sandboxRefusal(claude, inside, { CLAUDE_CONFIG_DIR: join(base, 'elsewhere') })).toBeNull();
  const own = runtimes.duckdock;
  if (!own) throw new Error('duckdock');
  expect(sandboxRefusal(own, inside, {})).toBeNull();
});

test('a folder session is not opened where its runtime could not write, and opens anywhere else', async () => {
  const open = repository({ 'a.txt': 'a\n' });
  made.push(open);
  await expect(run(hereOpen, { folder: inside, runtime: 'claude-code' }, operator)).rejects.toThrow(m().sandboxShuts(claude?.label ?? '', inside, config));
  const opened = await run(hereOpen, { folder: open, runtime: 'claude-code' }, operator);
  expect(opened.session.folder).toBe(realpathSync(open));
});
