import { join } from 'node:path';
import type { Command } from 'commander';
import { home, say } from '../lib/env.js';
import { api } from '../lib/http.js';
import { Expected, printJson, table, wantsJson } from '../lib/output.js';

interface Setting { key: string; value: string; description: string }
interface Changed { key: string; value: string; changed: boolean }
const shown = (c: Changed) => console.log(c.changed ? `${c.key} = ${c.value || '(empty)'}` : 'No change');

export function registerConfig(program: Command) {
  const config = program.command('config').description("DuckDock's own settings: get, set, unset");
  config.command('get [key]').description('One setting, or all of them with their descriptions').option('--json', 'Print JSON')
    .action(async (key: string | undefined, opts: { json?: boolean }) => {
      const list = await api<Setting[]>(`/config${key ? `?key=${encodeURIComponent(key)}` : ''}`);
      if (wantsJson(opts)) { printJson(key ? list[0] : list); return; }
      if (key) { console.log(list[0]?.value ?? ''); return; }
      console.log(table(['Setting', 'Value', 'What it is'], list.map((s) => [s.key, s.value || '(empty)', s.description])));
    });
  config.command('set <key> <value>').description('Change a setting; the server checks the value').option('--json', 'Print JSON')
    .action(async (key: string, value: string, opts: { json?: boolean }) => { const out = await api<Changed>(`/config/${encodeURIComponent(key)}`, 'PUT', { value }); if (wantsJson(opts)) printJson(out); else shown(out); });
  config.command('unset <key>').description('Put a setting back to its default').option('--json', 'Print JSON')
    .action(async (key: string, opts: { json?: boolean }) => { const out = await api<Changed>(`/config/${encodeURIComponent(key)}`, 'DELETE'); if (wantsJson(opts)) printJson(out); else shown(out); });
  config.command('file').description('Where the settings are kept').option('--json', 'Print JSON')
    .action((opts: { json?: boolean }) => { const files = { database: join(home(), 'duckdock.db'), service: join(home(), 'service.json') }; if (wantsJson(opts)) printJson(files); else console.log(`${files.database}   (settings; change them with dock config set)\n${files.service}   (ports and address of the installed service)`); });
  config.action(() => { throw new Expected('Say what to do with the settings.', [say('config get'), say('config set <key> <value>')]); });
}
