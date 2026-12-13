import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Command } from 'commander';
import { say } from '../lib/env.js';
import { api } from '../lib/http.js';
import { Expected, hint, label, printJson, table, wantsJson } from '../lib/output.js';

interface Plugin { id: string; name: string; version: string; source: string; state: string; error: string; about: string; folder: string; steps: string[]; performs: string[]; commands: string[] }
interface Json { json?: boolean }
interface LeftData { id: string; files: boolean; state_rows: number; task_values: number; settings: number }
const PLUGIN_API = 1;
const ID = /^[a-z][a-z0-9-]{1,39}$/;
const REMOTE = /^(https:\/\/|ssh:\/\/|git@|file:\/\/)/;

const call = async <T>(name: string, input: Record<string, unknown>) => (await api<{ output: T }>(`/commands/${name}`, 'POST', input)).output;
const held = (d: LeftData) => [d.files ? 'own database' : '', d.state_rows ? `${d.state_rows} state keys` : '', d.task_values ? `${d.task_values} task values` : '', d.settings ? `${d.settings} settings` : ''].filter(Boolean).join(', ');
const adds = (p: Plugin) => [...p.steps.map((s) => `step ${s}`), ...p.performs.filter((s) => !p.steps.includes(s)).map((s) => `performer of ${s}`), ...p.commands.map((c) => `command ${c}`)].join(', ') || '—';

function show(p: Plugin, opts: Json) {
  if (wantsJson(opts)) { printJson(p); return; }
  label('Plugin', `${p.name} (${p.id}) ${p.version}`.trim());
  label('State', p.state === 'failed' ? `failed: ${p.error}` : p.state);
  if (p.about) label('About', p.about);
  if (p.folder) label('Folder', p.folder);
  label('Adds', adds(p));
}

const sample = (id: string) => `export default {
  id: '${id}',
  register(api) {
    api.step({
      id: '${id}.hello',
      performer: 'dock',
      section: 'services',
      outcomes: [{ id: 'pass', to: 'next' }],
      settings: [{ id: 'whom', required: true, words: { en: { label: 'Whom to greet' } } }],
      words: { en: { label: 'Hello', hint: 'Writes a greeting into the task feed.' } },
    }, { run: async ({ stage }) => ({ outcome: 'pass', note: 'Hello, ' + stage.settings.whom }) });
    const greeted = api.state('greeted');
    api.command({
      name: '${id}.hello',
      effect: 'write',
      description: 'Says hello and counts how many times each name was greeted.',
      input: api.z.object({ whom: api.z.string().default('world') }),
      run: ({ whom }) => {
        const times = (greeted.get(whom) ?? 0) + 1;
        greeted.set(whom, times);
        return { says: 'Hello, ' + whom, times };
      },
    });
  },
};
`;

function init(id: string, opts: { dir?: string } & Json) {
  if (!ID.test(id)) throw new Expected('A plugin id is 2 to 40 lowercase letters, digits and dashes, starting with a letter.');
  const folder = resolve(opts.dir ?? id);
  if (existsSync(join(folder, 'plugin.json'))) throw new Expected(`${folder} already holds a plugin.`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'plugin.json'), `${JSON.stringify({ id, name: id, version: '0.1.0', description: '', api: PLUGIN_API, entry: 'index.js' }, null, 2)}\n`);
  writeFileSync(join(folder, 'index.js'), sample(id));
  if (wantsJson(opts)) { printJson({ ok: true, id, folder }); return; }
  console.log(`Made a plugin in ${folder}.`);
  hint('Next', say(`plugins check ${folder}`));
  hint('Next', say(`plugins install ${folder} --link`));
}

export function registerPlugins(program: Command) {
  const plugins = program.command('plugins').description('Plugins of this DuckDock: list, install, turn on and off, update, remove, write a new one');
  plugins.command('list').description('Every plugin with its state and what it adds').option('--json', 'Print JSON')
    .action(async (opts: Json) => {
      const listed = await call<{ plugins: Plugin[]; data_without_plugin: LeftData[] }>('plugin.list', {});
      if (wantsJson(opts)) { printJson(listed); return; }
      console.log(table(['ID', 'Version', 'From', 'State', 'Adds'], listed.plugins.map((p) => [p.id, p.version || '—', p.source === 'core' ? 'built in' : 'folder', p.state === 'failed' ? `failed: ${p.error}` : p.state, adds(p)])));
      if (!listed.data_without_plugin.length) return;
      console.log('\nData without a plugin:');
      console.log(table(['ID', 'Holds'], listed.data_without_plugin.map((d) => [d.id, held(d)])));
      hint('Next', say(`plugins forget-data ${listed.data_without_plugin[0]?.id ?? '<id>'}`));
    });
  plugins.command('install <source>').description('Put a plugin into the plugins folder from a folder or a git address; it stays off until enabled')
    .option('--ref <ref>', 'Branch, tag or commit of a git address; a full commit id pins the plugin').option('--link', 'Link the folder instead of copying it, to work on the plugin in place').option('--json', 'Print JSON')
    .action(async (source: string, opts: { ref?: string; link?: boolean } & Json) => {
      const made = await call<Plugin>('plugin.install', { source: REMOTE.test(source) ? source : resolve(source), ref: opts.ref ?? '', link: opts.link === true });
      show(made, opts);
      if (!wantsJson(opts)) hint('Next', say(`plugins enable ${made.id}`));
    });
  plugins.command('enable <id>').description("Turn a plugin on: its code runs inside the DuckDock server with everything the server can reach").option('--json', 'Print JSON')
    .action(async (id: string, opts: Json) => { show(await call<Plugin>('plugin.enable', { id }), opts); });
  plugins.command('disable <id>').description('Turn a plugin off: what it added goes away at once').option('--json', 'Print JSON')
    .action(async (id: string, opts: Json) => { show(await call<Plugin>('plugin.disable', { id }), opts); });
  plugins.command('reload <id>').description('Read a plugin that is on again after its code changed').option('--json', 'Print JSON')
    .action(async (id: string, opts: Json) => { show(await call<Plugin>('plugin.reload', { id }), opts); });
  plugins.command('update <id>').description('Bring a plugin installed from git to a newer commit; a version that does not load is rolled back')
    .option('--ref <ref>', 'Branch, tag or commit to move to').option('--json', 'Print JSON')
    .action(async (id: string, opts: { ref?: string } & Json) => { show(await call<Plugin>('plugin.update', { id, ref: opts.ref ?? '' }), opts); });
  plugins.command('remove <id>').description('Turn a plugin off and delete it from the plugins folder; say whether its data goes too')
    .option('--with-data', 'Delete its database, stored state, task values and settings as well').option('--keep-data', 'Keep its data for a reinstall').option('--json', 'Print JSON')
    .action(async (id: string, opts: { withData?: boolean; keepData?: boolean } & Json) => {
      if (opts.withData === opts.keepData) throw new Expected('Say what happens to the data of the plugin: --with-data deletes it, --keep-data keeps it for a reinstall.');
      const done = await call<{ id: string }>('plugin.remove', { id, with_data: opts.withData === true });
      if (wantsJson(opts)) printJson(done); else console.log(opts.withData ? `Removed ${done.id} and its data.` : `Removed ${done.id}; its data is kept.`);
    });
  plugins.command('forget-data <id>').description('Delete the data a removed plugin left behind').option('--json', 'Print JSON')
    .action(async (id: string, opts: Json) => { const done = await call<{ id: string }>('plugin.forget_data', { id }); if (wantsJson(opts)) printJson(done); else console.log(`Deleted the data of ${done.id}.`); });
  plugins.command('check <folder>').description('Try a plugin folder without installing it').option('--json', 'Print JSON')
    .action(async (folder: string, opts: Json) => {
      const tried = await call<{ id: string; ok: boolean; error: string; steps: string[]; commands: string[] }>('plugin.check', { path: resolve(folder) });
      if (wantsJson(opts)) { printJson(tried); return; }
      if (!tried.ok) throw new Expected(`${tried.id} does not load: ${tried.error}`);
      console.log(`${tried.id} loads. It adds: ${[...tried.steps.map((s) => `step ${s}`), ...tried.commands.map((c) => `command ${c}`)].join(', ') || 'nothing'}.`);
    });
  plugins.command('init <id>').description('Write a new plugin with one step and one command to start from').option('--dir <folder>', 'Where to write it (default: a folder named by the id)').option('--json', 'Print JSON')
    .action((id: string, opts: { dir?: string } & Json) => init(id, opts));
}
