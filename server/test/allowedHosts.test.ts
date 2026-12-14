import { expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOME = mkdtempSync(join(tmpdir(), 'duckdock-hosts-'));
const PLACED = { port: 4930, web_port: 4931, host: '0.0.0.0', allowed_hosts: 'dock.example.com' };

test('the service DuckDock installs answers to the host names it was given', async () => {
  writeFileSync(join(HOME, 'service.json'), JSON.stringify(PLACED));
  const was = process.env.DUCKDOCK_HOME;
  process.env.DUCKDOCK_HOME = HOME;
  try {
    const { place } = await import('../../cli/src/lib/env.js');
    const { manager } = await import('../../cli/src/lib/service.js');
    expect(place().allowed_hosts).toBe('dock.example.com');
    expect(manager().definition(place())).toContain('dock.example.com');
  } finally {
    process.env.DUCKDOCK_HOME = was;
  }
});
