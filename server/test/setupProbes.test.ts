import { afterAll, expect, test } from 'bun:test';
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { setupRead } from '../src/admin/setup.js';
import { run } from '../src/platform/command.js';
import { scratch } from './kit/temp.js';

const MACHINE_CHECKS_MS = 60_000;
const OWNER_ONLY_RUN = 0o755;
const operator = { kind: 'operator' } as const;
const bin = scratch('setup-probes');
const asked = join(bin, 'asked.log');
const PATH_BEFORE = process.env.PATH;
afterAll(() => { process.env.PATH = PATH_BEFORE; rmSync(bin, { recursive: true, force: true }); });

for (const program of ['gh', 'codex']) {
  const file = join(bin, program);
  writeFileSync(file, `#!/bin/sh\necho "${program} $*" >> "${asked}"\necho ok\n`);
  chmodSync(file, OWNER_ONLY_RUN);
}

test('rechecking the setup asks only the programs the setup shows, not the GitHub or Codex accounts', async () => {
  process.env.PATH = [bin, PATH_BEFORE].filter(Boolean).join(delimiter);
  const status = await run(setupRead, { recheck: true }, operator);
  expect(status.steps.some((step) => step.id === 'agent')).toBe(true);
  expect(existsSync(asked) ? readFileSync(asked, 'utf8') : '').toBe('');
}, MACHINE_CHECKS_MS);
