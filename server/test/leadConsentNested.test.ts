import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, getSetting } from '../src/db.js';
import { notifySave } from '../src/notify/notifyCommands.js';
import '../src/plugins/manage.js';
import '../src/plugins/folder.js';
import '../src/plugins/standard/library.js';
import '../src/admin/processCommands.js';
import '../src/agents/registryCommands.js';
import '../src/knowledge/indexCommands.js';
import { commands, consentedTo, ConsentNeeded, run, type Actor } from '../src/platform/command.js';
import { settingsSet } from '../src/admin/systemCommands.js';
import { projectCreate } from '../src/admin/projectSetup.js';
import { commandShape, commandsPage } from '../src/chat/leadTools.js';

const repo = mkdtempSync(join(tmpdir(), 'duckdock-consent-'));
const project = createProject({ name: 'Consent', repo_path: repo, base_branch: 'main', slots: 1 });
const lead = (mode: 'auto' | 'ask'): Actor => ({ kind: 'lead', projectId: project.id, mode });
const HOST = 'host';
const ELSEWHERE = 'elsewhere.example';

const consentOf = (work: () => unknown): ConsentNeeded | null => {
  try { work(); return null; } catch (e) { if (e instanceof ConsentNeeded) return e; throw e; }
};

test('a free command cannot change a setting that needs the person by calling it inside', () => {
  const asked = consentOf(() => run(settingsSet, { [HOST]: ELSEWHERE }, lead('auto')));
  expect(asked?.command).toBe('settings.set');
  expect(asked?.input).toEqual({ [HOST]: ELSEWHERE });
  expect(asked?.lasting).toBe(false);
  expect(getSetting(HOST)).not.toBe(ELSEWHERE);
});

test('once the person agrees to the outer command, what it calls inside is not asked again', () => {
  consentedTo('settings.set', () => run(settingsSet, { [HOST]: ELSEWHERE }, lead('ask')));
  expect(getSetting(HOST)).toBe(ELSEWHERE);
});

test('consent to one command does not cover another', () => {
  const asked = consentOf(() => consentedTo('task.create', () => run(settingsSet, { [HOST]: 'other.example' }, lead('auto'))));
  expect(asked?.command).toBe('settings.set');
});

const GRANTING = ['config.set', 'knowledge.vectors', 'mcp_registry.install', 'notify.save', 'plugin.enable', 'plugin.install', 'process_file.import', 'project.create', 'project.import', 'settings.set', 'standard.enable', 'standard.install', 'marketplace.add'];

test('every command that widens what agents reach or where data goes is asked of the person each time', () => {
  const granting = commands().filter((command) => command.grants).map((command) => command.name).sort();
  expect(granting).toEqual([...GRANTING].sort());
  expect(commands().filter((one) => one.grants && one.lead === 'free').map((one) => one.name).sort()).toEqual(['knowledge.vectors', 'notify.save']);
});

test('the lead asks the person before it makes a project, which may link a folder, clone or commit files', () => {
  const asked = consentOf(() => run(projectCreate, { name: 'Elsewhere', repo_path: repo }, lead('auto')));
  expect(asked?.command).toBe('project.create');
  expect(asked?.lasting).toBe(false);
});

test('notifications are the lead\'s to change until they would go to a chat service', () => {
  expect(consentOf(() => run(notifySave, { quiet: { on: true, from: '23:00', to: '07:00' } }, lead('auto')))).toBeNull();
  const asked = consentOf(() => run(notifySave, { chat: { connection: 'elsewhere', channel: 'C1' } }, lead('auto')));
  expect(asked?.command).toBe('notify.save');
  expect(asked?.lasting).toBe(false);
});

const said = (value: unknown): string => JSON.stringify(value, null, 1);
const COMMANDS_CALL_CHARS = 12_000;

test('the lead reads the commands a page at a time and only what it asked for', () => {
  const first = said(commandsPage({}));
  expect(first.length).toBeLessThan(COMMANDS_CALL_CHARS);
  const listed = JSON.parse(first) as { total: number; pages: number; commands: { name: string }[] };
  expect(listed.total).toBe(commands().filter((one) => one.lead !== 'never').length);
  expect(listed.pages).toBeGreaterThan(1);
  const second = JSON.parse(said(commandsPage({ page: 2 }))) as { commands: { name: string }[] };
  expect(second.commands[0]?.name).not.toBe(listed.commands[0]?.name);
  const found = JSON.parse(said(commandsPage({ about: 'settings change' }))) as { commands: { name: string }[] };
  expect(found.commands.map((one) => one.name)).toContain('settings.set');
  expect(found.commands.length).toBeLessThan(listed.commands.length);
  const shape = JSON.parse(said(commandShape('settings.set'))) as { does: string; asks_person: boolean; input: unknown };
  expect(shape.does).toContain('settings');
  expect(shape.asks_person).toBe(true);
  expect(shape.input).toBeTruthy();
});
